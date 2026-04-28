/**
 * useHealthConnectStream — Health Connect sync via SQLite queue.
 *
 * Mirrors useHealthKitEdgeStream.ts: fetches HC data, writes BoraclePayload rows
 * to SQLite, then lets SyncManager drain to the backend. This ensures:
 * - Unified queue: BLE + HealthKit + HealthConnect all go through the same pipeline
 * - Persistent dedup via SQLite (survives app restarts)
 * - Retry / quarantine handled by SyncManager uniformly
 * - SyncHub pendingCount reflects all three sources
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, AppStateStatus } from "react-native";

import { metricEventEmitter } from "@/shared/events/MetricEventEmitter";
import { getSharedPayloadStore, getSharedSyncManagerAsync } from "@/shared/storage/syncRuntime";

import type { BoraclePayload } from "@/domains/ble/adapters/GattRegistry";
import { UniversalHealthConnectAdapter } from "../adapters/UniversalHealthConnectAdapter";
import {
  healthConnectService,
  type HealthConnectMetric,
  type SyncStatus,
} from "../services/HealthConnectService";

// ─── Scheduling constants ────────────────────────────────────────────────────

/**
 * HC data is written by health apps at human-scale intervals (minutes/hours),
 * so polling every 5 min is more than sufficient.
 */
const HC_POLL_MS_DEFAULT = 5 * 60 * 1000; // 5 min

/**
 * Minimum gap between automatic HC re-fetches on foreground resume.
 * Prevents hammering HC when the user background-switches rapidly.
 */
const MIN_FOREGROUND_REFETCH_MS = 60 * 1000; // 1 min

// ─── Types ───────────────────────────────────────────────────────────────────

export type SyncLogEntry = {
  ts: number;
  status: "success" | "error" | "skipped" | "no_data";
  count: number;
  error?: string;
};

export type HealthConnectStreamState = {
  isAuthorized: boolean;
  metrics: HealthConnectMetric[];
  lastSyncTime: number | null;
  syncStatus: SyncStatus;
  isLoading: boolean;
  error: string | null;
  requestSync: (options?: { daysBack?: number }) => Promise<void>;
  syncLog: SyncLogEntry[];
  beUploadStatus: "idle" | "uploading" | "success" | "error";
  beUploadLog: Array<{ ts: number; status: "success" | "error" | "skipped"; count: number; error?: string; retryCount?: number }>;
  lastBeUploadTime: number | null;
};

// ─── Hook ────────────────────────────────────────────────────────────────────

export function useHealthConnectStream({
  pollEveryMs = HC_POLL_MS_DEFAULT,
  enabled = true,
  enabledRef,
}: {
  pollEveryMs?: number;
  enabled?: boolean;
  /** Optional ref — when provided, the hook reads this instead of the snapshot `enabled` prop,
   *  ensuring the polling stops immediately when the user toggles the switch off. */
  enabledRef?: React.MutableRefObject<boolean>;
} = {}) {
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [metrics, setMetrics] = useState<HealthConnectMetric[]>([]);
  const [lastSyncTime, setLastSyncTime] = useState<number | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("idle");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncLog, setSyncLog] = useState<SyncLogEntry[]>([]);
  const [beUploadStatus, setBeUploadStatus] = useState<"idle" | "uploading" | "success" | "error">("idle");
  const [beUploadLog, setBeUploadLog] = useState<Array<{ ts: number; status: "success" | "error" | "skipped"; count: number; error?: string; retryCount?: number }>>([]);
  const [lastBeUploadTime, setLastBeUploadTime] = useState<number | null>(null);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const isAuthorizedRef = useRef(false);
  const pendingSettingsReturnRef = useRef(false);
  const lastHcFetchAtRef = useRef<number>(0);
  const cancelledRef = useRef(false);
  const _internalEnabledRef = useRef(enabled);
  const effectiveEnabledRef = enabledRef ?? _internalEnabledRef;

  // Keep effectiveEnabledRef in sync with the `enabled` prop (for cases where no external ref is passed)
  useEffect(() => {
    _internalEnabledRef.current = enabled;
  }, [enabled]);

  // Keep effectiveEnabledRef in sync when an external ref is provided
  useEffect(() => {
    if (enabledRef) {
      effectiveEnabledRef.current = enabledRef.current;
    }
  }, [enabledRef]);

  /** Session-level dedup: only insert into SQLite if timestamp is newer than last inserted. */
  const insertedDedupRef = useRef<Record<string, number>>({});

  /** Updates local SQLite state shown in SyncHub UI. */
  const updateSqliteState = useCallback(async () => {
    const store = getSharedPayloadStore();
    const count = await store.unsyncedCount();
    metricEventEmitter.emitNewPayloads({ metricType: 'all', timestamp: Date.now(), source: 'healthconnect' });
  }, []);

  // ─── Core sync: fetch → SQLite → SyncManager drain ─────────────────────────

  const performHcFetch = useCallback(async (isAuto = false) => {
    if (!effectiveEnabledRef.current) return; // Skip if disabled
    if (!isAuthorizedRef.current) {
      if (!isAuto) setError("Chưa có quyền Health Connect.");
      return;
    }

    try {
      const freshMetrics = await healthConnectService.fetchLatestMetrics();
      lastHcFetchAtRef.current = Date.now();

      if (!cancelledRef.current) {
        setMetrics(freshMetrics);
        setLastSyncTime(healthConnectService.getLastSyncTime());
      }

      if (freshMetrics.length === 0) {
        setSyncLog((prev) =>
          [{ ts: Date.now(), status: "no_data" as const, count: 0 }, ...prev].slice(0, 30),
        );
        return;
      }

      // Map HC metrics → BoraclePayload (same format as HealthKit / BLE)
      const newPayloadsForSqlite: BoraclePayload[] = [];
      for (const metric of freshMetrics) {
        const payload = UniversalHealthConnectAdapter.mapMetric(metric);

        // Session-level dedup: skip if we already inserted this type+timestamp
        const typeId = metric.type;
        const prevInsertedTs = insertedDedupRef.current[typeId] ?? 0;
        if (payload.timestamp > prevInsertedTs) {
          insertedDedupRef.current[typeId] = payload.timestamp;
          newPayloadsForSqlite.push(payload);
        }
      }

      if (newPayloadsForSqlite.length === 0) {
        setSyncLog((prev) =>
          [{ ts: Date.now(), status: "skipped" as const, count: 0 }, ...prev].slice(0, 30),
        );
        return;
      }

      // ── Write to SQLite queue ─────────────────────────────────────────────
      const store = getSharedPayloadStore();
      await store.batchInsert(newPayloadsForSqlite, { skipContractValidation: true });

      // Emit so reactive UI re-queries SQLite immediately
      const metricTypesSeen = [...new Set(newPayloadsForSqlite.map((p) => p.metric_type))];
      for (const metricType of metricTypesSeen) {
        metricEventEmitter.emitNewPayloads({
          metricType,
          timestamp: Date.now(),
          source: "healthconnect",
        });
      }

      const unsyncedAfterInsert = await store.unsyncedCount();
      const quarantinedAfterInsert = await store.quarantinedCount();
      const prefix = isAuto ? "[AUTO-POLL]" : "[MANUAL]";
      console.log(
        `${prefix} [HealthConnect] flush batch → SQLite:`,
        newPayloadsForSqlite.length,
        "pending:",
        unsyncedAfterInsert,
        "quarantine:",
        quarantinedAfterInsert,
      );

      updateSqliteState();

      // ── Drain SQLite → backend via SyncManager ──────────────────────────────
      const syncManager = await getSharedSyncManagerAsync();
      setBeUploadStatus("uploading");
      const syncOk = await syncManager.flushOnce();
      setBeUploadStatus(syncOk ? "success" : "error");
      setLastBeUploadTime(Date.now());
      setBeUploadLog((prev) =>
        [
          {
            ts: Date.now(),
            status: (syncOk ? "success" : "error") as "success" | "error",
            count: newPayloadsForSqlite.length,
            error: syncOk ? undefined : `pending=${unsyncedAfterFlush}, quarantine=${quarantinedAfterFlush}`,
          },
          ...prev,
        ].slice(0, 30),
      );

      const unsyncedAfterFlush = await store.unsyncedCount();
      const quarantinedAfterFlush = await store.quarantinedCount();

      setSyncLog((prev) =>
        [
          {
            ts: Date.now(),
            status: (syncOk ? "success" : "error") as SyncLogEntry["status"],
            count: newPayloadsForSqlite.length,
            error: syncOk
              ? undefined
              : `pending=${unsyncedAfterFlush}, quarantine=${quarantinedAfterFlush}`,
          },
          ...prev,
        ].slice(0, 30),
      );
    } catch (err) {
      if (!cancelledRef.current) {
        setError(err instanceof Error ? err.message : "HC fetch failed");
        setSyncLog((prev) =>
          [
            {
              ts: Date.now(),
              status: "error" as const,
              count: 0,
              error: err instanceof Error ? err.message : "Unknown error",
            },
            ...prev,
          ].slice(0, 30),
        );
      }
    }
  }, [updateSqliteState]);

  // ─── Main effect ───────────────────────────────────────────────────────────

  useEffect(() => {
    cancelledRef.current = false;

    const init = async () => {
      try {
        setIsLoading(true);
        setError(null);

        const hasPermission = await healthConnectService.hasPermissions();
        if (cancelledRef.current) return;

        isAuthorizedRef.current = hasPermission;
        setIsAuthorized(hasPermission);

        if (hasPermission) {
          await performHcFetch(false);

          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          if (effectiveEnabledRef.current) {
            pollTimerRef.current = setInterval(() => {
              if (!cancelledRef.current && effectiveEnabledRef.current) performHcFetch(true).catch(() => {});
            }, pollEveryMs);
          }
        }

        if (!cancelledRef.current) setIsLoading(false);
      } catch (err) {
        if (!cancelledRef.current) {
          setError(err instanceof Error ? err.message : "Initialization failed");
          setIsLoading(false);
        }
      }
    };

    init().catch(() => {});

    // Foreground resume: re-check permissions + re-fetch if enough time elapsed
    const subscription = AppState.addEventListener(
      "change",
      async (nextState: AppStateStatus) => {
        if (!effectiveEnabledRef.current) return; // Skip if disabled

        const prevState = appStateRef.current;
        appStateRef.current = nextState;

        if (!prevState.match(/inactive|background/) || nextState !== "active")
          return;

        pendingSettingsReturnRef.current = false;
        const hasPermission = await healthConnectService.hasPermissions();

        // Permission granted while in settings (false → true)
        if (!isAuthorizedRef.current && hasPermission) {
          isAuthorizedRef.current = true;
          setIsAuthorized(true);
          setError(null);

          await performHcFetch(false);

          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          pollTimerRef.current = setInterval(() => {
            if (!cancelledRef.current && effectiveEnabledRef.current) performHcFetch(true).catch(() => {});
          }, pollEveryMs);
          return;
        }

        // Permission revoked while in settings (true → false)
        if (isAuthorizedRef.current && !hasPermission) {
          console.log('[useHealthConnectStream] Permission revoked (app resumed from settings)');
          isAuthorizedRef.current = false;
          setIsAuthorized(false);
          setError(null);

          // Stop polling since we no longer have permission
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          return;
        }

        if (hasPermission) {
          const elapsed = Date.now() - lastHcFetchAtRef.current;
          if (elapsed >= MIN_FOREGROUND_REFETCH_MS) {
            performHcFetch(true).catch(() => {});
          }
        }
      },
    );

    return () => {
      cancelledRef.current = true;
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      subscription.remove();
    };
  }, [pollEveryMs, performHcFetch]);

  // ─── Manual sync ─────────────────────────────────────────────────────────────

  const requestSync = useCallback(async (options?: { daysBack?: number }) => {
    try {
      const daysBack = options?.daysBack ?? 1;
      setSyncStatus("syncing");
      setError(null);

      let authorized = isAuthorized;
      if (!authorized) {
        authorized = await healthConnectService.requestPermissions();
        if (!authorized) {
          pendingSettingsReturnRef.current = true;
        }
        isAuthorizedRef.current = authorized;
        setIsAuthorized(authorized);
      }

      if (!authorized) {
        if (pendingSettingsReturnRef.current) {
          setSyncStatus("idle");
          setError(
            "Opening Health Connect settings. Please grant permissions and return to the app.",
          );
          return;
        }
        setSyncStatus("error");
        setError("Permission is required to read Health Connect data.");
        setTimeout(() => setSyncStatus("idle"), 2000);
        return;
      }

      // Fetch fresh data and sync via the standard queue pipeline
      const freshMetrics = await healthConnectService.fetchLatestMetrics(daysBack);
      lastHcFetchAtRef.current = Date.now();
      setMetrics(freshMetrics);
      setLastSyncTime(healthConnectService.getLastSyncTime());

      if (freshMetrics.length === 0) {
        setSyncStatus("success");
        setSyncLog((prev) =>
          [{ ts: Date.now(), status: "no_data" as const, count: 0 }, ...prev].slice(0, 30),
        );
        setTimeout(() => setSyncStatus("idle"), 2000);
        return;
      }

      // Map + dedup + insert
      const payloads: BoraclePayload[] = [];
      for (const metric of freshMetrics) {
        const p = UniversalHealthConnectAdapter.mapMetric(metric);
        const typeId = metric.type;
        const prevTs = insertedDedupRef.current[typeId] ?? 0;
        if (p.timestamp > prevTs) {
          insertedDedupRef.current[typeId] = p.timestamp;
          payloads.push(p);
        }
      }

      if (payloads.length > 0) {
        const store = getSharedPayloadStore();
        await store.batchInsert(payloads, { skipContractValidation: true });
        updateSqliteState();

        const syncManager = await getSharedSyncManagerAsync();
        setBeUploadStatus("uploading");
        await syncManager.flushOnce();
        setBeUploadStatus("success");
        setLastBeUploadTime(Date.now());
        setBeUploadLog((prev) =>
          [
            { ts: Date.now(), status: "success" as const, count: freshMetrics.length },
            ...prev,
          ].slice(0, 30),
        );
      }

      setSyncStatus("success");
      setSyncLog((prev) =>
        [
          { ts: Date.now(), status: "success" as const, count: freshMetrics.length },
          ...prev,
        ].slice(0, 30),
      );
      setTimeout(() => setSyncStatus("idle"), 2000);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Sync request failed";
      setSyncStatus("error");
      setBeUploadStatus("error");
      setError(message);
      setSyncLog((prev) =>
        [
          { ts: Date.now(), status: "error" as const, count: 0, error: message },
          ...prev,
        ].slice(0, 30),
      );
      setBeUploadLog((prev) =>
        [
          { ts: Date.now(), status: "error" as const, count: 0, error: message },
          ...prev,
        ].slice(0, 30),
      );
      setTimeout(() => {
        setSyncStatus("idle");
        setBeUploadStatus("idle");
      }, 2000);
    }
  }, [isAuthorized, updateSqliteState]);

  return {
    isAuthorized,
    metrics,
    lastSyncTime,
    syncStatus,
    isLoading,
    error,
    requestSync,
    syncLog,
    beUploadStatus,
    beUploadLog,
    lastBeUploadTime,
  } as HealthConnectStreamState;
}
