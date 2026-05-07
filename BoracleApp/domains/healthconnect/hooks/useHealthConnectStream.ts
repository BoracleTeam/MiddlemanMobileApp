/**
 * useHealthConnectStream — Health Connect sync via Native WorkManager.
 *
 * Architecture: All polling is handled by HealthConnectSyncWorker (WorkManager).
 * This singleton only:
 * - Manages permissions (JS side)
 * - Listens for HC_NEW_PAYLOADS broadcast from WorkManager
 * - Triggers UI refresh via metricEventEmitter
 *
 * Dev: 30 seconds | Product: 15 minutes
 *
 * The WorkManager handles:
 * - Reading Health Connect API
 * - Writing to SQLite
 * - Emitting broadcast for UI refresh
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import { AppState, AppStateStatus } from "react-native";

import { metricEventEmitter } from "@/shared/events/MetricEventEmitter";
import { getSharedSyncManagerAsync } from "@/shared/storage/syncRuntime";

import {
  scheduleHCSync,
  cancelHCSync,
  triggerHCImmediateSync,
  hasHCRequiredPermissions,
  requestPermissions,
  addHCNewPayloadsListener,
  type HCPayloadEvent,
} from "@/domains/healthconnect/core/UnifiedSyncBridge";

// ─── Types ───────────────────────────────────────────────────────────────────

export type SyncLogEntry = {
  ts: number;
  status: "success" | "error" | "skipped" | "no_data";
  count: number;
  error?: string;
};

type OnAuthorizedCb = (wasFreshGrant: boolean) => void;
type OnRevokedCb = () => void;

// ─── Logging helper ──────────────────────────────────────────────────────────

const syncLogSeqRef = { current: 0 };

function logHcSync(message: string, context?: Record<string, unknown>) {
  const timestamp = Date.now();
  const id = `${timestamp}-${syncLogSeqRef.current++}`;

  if (context) {
    console.info(`[HealthConnect][WM] ${message}`, context);
  } else {
    console.info(`[HealthConnect][WM] ${message}`);
  }

  return { id, timestamp, message, context };
}

// ─── Singleton ────────────────────────────────────────────────────────────────

class _HealthConnectStreamSingleton {
  // Public state (read by hook consumers)
  isAuthorized = false;
  metrics: Array<{ type: string; value: number; timestamp: number }> = [];
  lastSyncTime: number | null = null;
  syncStatus: "idle" | "syncing" | "success" | "error" = "idle";
  isLoading = true;
  error: string | null = null;
  syncLog: SyncLogEntry[] = [];
  beUploadStatus: "idle" | "uploading" | "success" | "error" = "idle";
  beUploadLog: Array<{ ts: number; status: "success" | "error" | "skipped"; count: number; error?: string; retryCount?: number }> = [];
  lastBeUploadTime: number | null = null;

  // ── Internal refs ────────────────────────────────────────────────────────

  private isAuthorizedRef = false;
  private appStateRef: AppStateStatus = AppState.currentState;
  private cancelledRef = false;
  private pendingSettingsReturnRef = false;
  private enabledRefObj: React.MutableRefObject<boolean> | null = null;
  private hasCheckedInitialPermissionsRef = false;
  private wmBroadcastUnsub: (() => void) | null = null;

  // Callback registries (multiple consumers can subscribe)
  private onAuthorizedCbs = new Set<OnAuthorizedCb>();
  private onRevokedCbs = new Set<OnRevokedCb>();

  // AppState listener
  private appStateSubscription: { remove: () => void } | null = null;

  // Is the singleton fully initialised
  private _initialized = false;

  /** Register a consumer callback. Returns an unsubscribe function. */
  subscribeOnAuthorized(cb: OnAuthorizedCb): () => void {
    this.onAuthorizedCbs.add(cb);
    return () => this.onAuthorizedCbs.delete(cb);
  }

  subscribeOnRevoked(cb: OnRevokedCb): () => void {
    this.onRevokedCbs.add(cb);
    return () => this.onRevokedCbs.delete(cb);
  }

  setEnabledRef(ref: React.MutableRefObject<boolean>) {
    this.enabledRefObj = ref;
  }

  private _isEnabled(): boolean {
    if (!this.enabledRefObj) return false;
    return this.enabledRefObj.current;
  }

  private _notifyAuthorized(wasFreshGrant: boolean) {
    this.onAuthorizedCbs.forEach((cb) => cb(wasFreshGrant));
  }

  private _notifyRevoked() {
    this.onRevokedCbs.forEach((cb) => cb());
  }

  /** Singleton lifecycle — call once from the first consumer that mounts. */
  start() {
    if (this._initialized) return;
    this._initialized = true;
    if (this.enabledRefObj) {
      this._init();
    } else {
      let waited = 0;
      const checkInterval = setInterval(() => {
        waited += 100;
        if (this.enabledRefObj || waited > 5000) {
          clearInterval(checkInterval);
          this._init();
        }
      }, 100);
    }
  }

  /** Singleton teardown — called when the last consumer unmounts. */
  stop() {
    this._initialized = false;
    this.cancelledRef = true;

    if (this.wmBroadcastUnsub) {
      this.wmBroadcastUnsub();
      this.wmBroadcastUnsub = null;
    }

    if (this.appStateSubscription) {
      this.appStateSubscription.remove();
      this.appStateSubscription = null;
    }

    this.isAuthorized = false;
    this.isAuthorizedRef = false;
    this.isLoading = true;
    this.error = null;
    this.syncStatus = "idle";
    this.metrics = [];
    this.lastSyncTime = null;
    this.hasCheckedInitialPermissionsRef = false;
    this.pendingSettingsReturnRef = false;
    this.enabledRefObj = null;
  }

  async requestSync() {
    if (!this._isEnabled()) {
      logHcSync("[MANUAL] Bo qua sync vi background sync dang paused (enabledRef=false)");
      return;
    }

    try {
      this.syncStatus = "syncing";
      this.error = null;
      this._update({ syncStatus: "syncing", error: null });

      // Check permissions first
      let hasPerms = await hasHCRequiredPermissions();
      if (!hasPerms) {
        logHcSync("[MANUAL] Chua co quyen, yeu cau quyen...");
        const granted = await requestPermissions();
        if (granted) {
          hasPerms = await hasHCRequiredPermissions();
        }
      }

      if (!hasPerms) {
        this.syncStatus = "error";
        this.error = "Permission denied";
        this._update({ syncStatus: "error", error: this.error });
        return;
      }

      const triggered = await triggerHCImmediateSync();
      if (triggered) {
        logHcSync("[MANUAL] Da trigger WorkManager immediate sync");
        this.syncStatus = "success";
        this._update({ syncStatus: "success" });
        setTimeout(() => {
          this.syncStatus = "idle";
          this._update({ syncStatus: "idle" });
        }, 2000);
      } else {
        this.syncStatus = "error";
        this.error = "Failed to trigger sync";
        this._update({ syncStatus: "error", error: this.error });
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : "Sync failed";
      this.error = errorMsg;
      this.syncStatus = "error";
      this._update({ error: errorMsg, syncStatus: "error" });
      logHcSync("[MANUAL] Loi dong bo", { loi: errorMsg });
      setTimeout(() => {
        this.syncStatus = "idle";
        this._update({ syncStatus: "idle" });
      }, 3000);
    }
  }

  private _update(partial: Partial<_HealthConnectStreamSingleton>) {
    Object.assign(this, partial);
    metricEventEmitter.emitNewPayloads({ metricType: "all", timestamp: Date.now(), source: "healthconnect" });
  }

  private _appendSyncLog(entry: SyncLogEntry) {
    this.syncLog = [entry, ...this.syncLog].slice(0, 30);
  }

  /** Called when WorkManager inserts new HC data to SQLite. */
  private _onWorkManagerPayloads(event: HCPayloadEvent) {
    logHcSync(`[WM BROADCAST] ${event.count} HC records inserted at ${event.timestamp}`);

    this.lastSyncTime = event.timestamp;
    this._appendSyncLog({ ts: event.timestamp, status: "success", count: event.count });
    this._triggerBeUpload();
    this._update({ lastSyncTime: event.timestamp });
  }

  private async _triggerBeUpload() {
    this.beUploadStatus = "uploading";
    this._update({ beUploadStatus: "uploading" });
    try {
      const syncManager = await getSharedSyncManagerAsync();
      await syncManager.flushOnce({ ignoreBackoff: true });
      this.beUploadStatus = "success";
      this.lastBeUploadTime = Date.now();
      this._update({ beUploadStatus: "success", lastBeUploadTime: this.lastBeUploadTime });
      this._appendBeUploadLog({ ts: Date.now(), status: "success", count: 0 });
      setTimeout(() => {
        this.beUploadStatus = "idle";
        this._update({ beUploadStatus: "idle" });
      }, 3000);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : "Upload failed";
      this.beUploadStatus = "error";
      this._update({ beUploadStatus: "error" });
      this._appendBeUploadLog({ ts: Date.now(), status: "error", count: 0, error: errorMsg });
    }
  }

  private _appendBeUploadLog(entry: { ts: number; status: "success" | "error" | "skipped"; count: number; error?: string }) {
    this.beUploadLog = [entry, ...this.beUploadLog].slice(0, 30);
    this._update({ beUploadLog: [...this.beUploadLog] });
  }

  // ─── Init ─────────────────────────────────────────────────────────────────

  private async _checkAvailability(): Promise<boolean> {
    try {
      const hasPermissions = await hasHCRequiredPermissions();
      logHcSync(`[INIT] HC available, has permissions: ${hasPermissions}`);
      return true;
    } catch (err) {
      logHcSync("[INIT] HC not available or not installed");
      return false;
    }
  }

  private _init() {
    this.cancelledRef = false;

    const init = async () => {
      try {
        logHcSync("[INIT] Bat dau khoi tao HealthConnect WorkManager");

        this.isLoading = true;
        this.error = null;
        this._update({ isLoading: true, error: null });

        this.wmBroadcastUnsub = addHCNewPayloadsListener((event) => {
          this._onWorkManagerPayloads(event);
        });
        logHcSync("[INIT] WorkManager broadcast listener registered");

        const available = await this._checkAvailability();

        if (this.cancelledRef) return;

        this.isAuthorizedRef = available;
        this.isAuthorized = available;
        this.hasCheckedInitialPermissionsRef = true;
        this._update({ isAuthorized: available });

        if (available) {
          if (this._isEnabled()) {
            logHcSync("[INIT] Scheduling WorkManager periodic sync");
            await scheduleHCSync();
          } else {
            logHcSync("[INIT] Background sync paused (enabledRef=false)");
          }
          this._notifyAuthorized(false);
        } else {
          logHcSync("[INIT] Health Connect not available");
        }

        if (!this.cancelledRef) {
          this.isLoading = false;
          this._update({ isLoading: false });
        }
        logHcSync("[INIT] Hoan tat khoi tao");
      } catch (err) {
        if (!this.cancelledRef) {
          const errorMsg = err instanceof Error ? err.message : "Initialization failed";
          this.error = errorMsg;
          this.isLoading = false;
          this._update({ error: errorMsg, isLoading: false });
          logHcSync("[INIT] Loi khoi tao", { loi: errorMsg });
        }
      }
    };

    init().catch(() => {});

    this.appStateSubscription = AppState.addEventListener(
      "change",
      async (nextState: AppStateStatus) => {
        const prevState = this.appStateRef;
        this.appStateRef = nextState;

        if (!prevState.match(/inactive|background/) || nextState !== "active") return;

        this.pendingSettingsReturnRef = false;
        logHcSync("[APP STATE] App resumed to foreground");

        const available = await this._checkAvailability();
        logHcSync(`[APP STATE] HC available=${available}, wasAuthorized=${this.isAuthorizedRef}`);

        if (available && !this.isAuthorizedRef) {
          logHcSync("[APP STATE] Fresh HC availability - notifying parent");
          this.isAuthorizedRef = true;
          this.isAuthorized = true;
          this.error = null;
          this._update({ isAuthorized: true, error: null });

          if (this._isEnabled()) {
            await scheduleHCSync();
          }
          this._notifyAuthorized(true);
        } else if (available && this.isAuthorizedRef) {
          this._notifyAuthorized(false);
        } else if (!available && this.isAuthorizedRef) {
          logHcSync("[APP STATE] HC no longer available - notifying parent");
          this.isAuthorizedRef = false;
          this.isAuthorized = false;
          this._update({ isAuthorized: false });
          await cancelHCSync();
          this._notifyRevoked();
        }
      },
    );
  }
}

// Module-level singleton
const _hcSingleton = new _HealthConnectStreamSingleton();

// ─── Hook ────────────────────────────────────────────────────────────────────

export type HealthConnectStreamState = {
  isAuthorized: boolean;
  metrics: Array<{ type: string; value: number; timestamp: number; source?: string; unit?: string }>;
  lastSyncTime: number | null;
  syncStatus: "idle" | "syncing" | "success" | "error";
  isLoading: boolean;
  error: string | null;
  requestSync: () => Promise<void>;
  syncLog: SyncLogEntry[];
  beUploadStatus: "idle" | "uploading" | "success" | "error";
  beUploadLog: Array<{ ts: number; status: "success" | "error" | "skipped"; count: number; error?: string; retryCount?: number }>;
  lastBeUploadTime: number | null;
};

let _consumerCount = 0;

export function useHealthConnectStream({
  enabled = true,
  enabledRef,
  onAuthorized,
  onRevoked,
}: {
  enabled?: boolean;
  enabledRef?: React.MutableRefObject<boolean>;
  onAuthorized?: (wasFreshGrant: boolean) => void;
  onRevoked?: () => void;
} = {}) {
  const [snapshot, setSnapshot] = useState<HealthConnectStreamState>({
    isAuthorized: _hcSingleton.isAuthorized,
    metrics: _hcSingleton.metrics,
    lastSyncTime: _hcSingleton.lastSyncTime,
    syncStatus: _hcSingleton.syncStatus,
    isLoading: _hcSingleton.isLoading,
    error: _hcSingleton.error,
    requestSync: () => _hcSingleton.requestSync(),
    syncLog: _hcSingleton.syncLog,
    beUploadStatus: _hcSingleton.beUploadStatus,
    beUploadLog: _hcSingleton.beUploadLog,
    lastBeUploadTime: _hcSingleton.lastBeUploadTime,
  });

  useEffect(() => {
    const handler = () => {
      setSnapshot({
        isAuthorized: _hcSingleton.isAuthorized,
        metrics: _hcSingleton.metrics,
        lastSyncTime: _hcSingleton.lastSyncTime,
        syncStatus: _hcSingleton.syncStatus,
        isLoading: _hcSingleton.isLoading,
        error: _hcSingleton.error,
        requestSync: _hcSingleton.requestSync.bind(_hcSingleton),
        syncLog: _hcSingleton.syncLog,
        beUploadStatus: _hcSingleton.beUploadStatus,
        beUploadLog: _hcSingleton.beUploadLog,
        lastBeUploadTime: _hcSingleton.lastBeUploadTime,
      });
    };

    const subscription = metricEventEmitter.addListener(handler);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (enabledRef) {
      _hcSingleton.setEnabledRef(enabledRef);
    }
  }, [enabledRef]);

  useEffect(() => {
    _consumerCount++;
    const wasFirst = _consumerCount === 1;
    const unsubsOnAuthorized = onAuthorized
      ? _hcSingleton.subscribeOnAuthorized(onAuthorized)
      : () => {};
    const unsubsOnRevoked = onRevoked
      ? _hcSingleton.subscribeOnRevoked(onRevoked)
      : () => {};

    if (wasFirst) {
      _hcSingleton.start();
    }

    return () => {
      _consumerCount--;
      unsubsOnAuthorized();
      unsubsOnRevoked();

      if (_consumerCount === 0) {
        _hcSingleton.stop();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    ...snapshot,
    requestSync: _hcSingleton.requestSync.bind(_hcSingleton),
  };
}
