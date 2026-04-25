/**
 * SyncHubContext — Unified sync state management.
 *
 * Manages 3 core states:
 *   pendingCount  — records waiting in SQLite (event-driven, no polling)
 *   networkStatus — online | offline (from expo-network)
 *   syncState     — idle | syncing | error
 *
 * Architecture:
 * - pendingCount updates via MetricEventEmitter (DB_INSERTED event), not setInterval.
 * - networkStatus updates via expo-network listeners.
 * - syncState transitions happen on forceSync() calls.
 * - SyncManager.start() is called on mount, stop() on unmount.
 *
 * Pipeline events (for PipelineStageCard):
 * - 'OFFLINE' emitted when network goes down
 * - 'SYNCING' emitted when flushOnce() begins
 * - 'SYNCED' emitted on successful flush (HTTP ACCEPTED/PARTIAL)
 * - 'ERROR'  emitted on flush failure
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getNetworkStateAsync, addNetworkStateListener } from 'expo-network';
import { getSharedPayloadStore, getSharedSyncManagerAsync } from '@/shared/storage/syncRuntime';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';

export type NetworkStatus = 'online' | 'offline';
export type SyncState = 'idle' | 'syncing' | 'error';
export type SyncResult = 'success' | 'no_data' | 'offline' | 'locked' | 'error';

interface SyncHubState {
  pendingCount: number;
  networkStatus: NetworkStatus;
  syncState: SyncState;
  lastSyncAt: number | null;
  isSyncing: boolean;
}

interface SyncHubActions {
  /** Force an immediate sync. Returns the result. */
  forceSync(): Promise<SyncResult>;

  /** Manual refresh of pending count from SQLite. */
  refreshPendingCount(): Promise<void>;
}

type SyncHubContextValue = SyncHubState & SyncHubActions;

const SyncHubContext = createContext<SyncHubContextValue | null>(null);

export function SyncHubProvider({ children }: { children: React.ReactNode }) {
  const [pendingCount, setPendingCount] = useState(0);
  const [networkStatus, setNetworkStatus] = useState<NetworkStatus>('online');
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);

  // Guards against concurrent flush calls in SyncManager.
  const isSyncingRef = useRef(false);
  const setIsSyncing = (v: boolean) => {
    isSyncingRef.current = v;
    setSyncState(v ? 'syncing' : pendingCount > 0 ? 'error' : 'idle');
  };

  // ── 1. Read pendingCount from SQLite ───────────────────────────────────────
  const refreshPendingCount = useCallback(async () => {
    try {
      const store = getSharedPayloadStore();
      const count = await store.unsyncedCount();
      setPendingCount(count);
      if (!isSyncingRef.current) {
        setSyncState(count > 0 ? 'error' : 'idle');
      }
    } catch {
      // best-effort
    }
  }, []);

  // ── 2. Event-Driven: listen to MetricEventEmitter ───────────────────────────
  // Every time new data lands in SQLite, the emitter fires. We re-query the
  // pending count immediately — no setInterval needed.
  useEffect(() => {
    const sub = metricEventEmitter.addListener(() => {
      void refreshPendingCount();
    });
    return () => sub.remove();
  }, [refreshPendingCount]);

  // ── 3. Network Status ───────────────────────────────────────────────────────
  useEffect(() => {
    let isMounted = true;

    void (async () => {
      try {
        const state = await getNetworkStateAsync();
        if (!isMounted) return;
        const online = Boolean(state.isConnected && state.isInternetReachable !== false);
        setNetworkStatus(online ? 'online' : 'offline');
      } catch {
        if (isMounted) setNetworkStatus('online');
      }
    })();

    let cleanup: (() => void) | undefined;
    try {
      if (
        addNetworkStateListener != null &&
        typeof addNetworkStateListener === 'function'
      ) {
        const listener = addNetworkStateListener((state: { isConnected?: boolean; isInternetReachable?: boolean | null }) => {
          if (!isMounted) return;
          const online = Boolean(state.isConnected && state.isInternetReachable !== false);
          const next = online ? 'online' : 'offline';
          setNetworkStatus((prev) => {
            if (prev === next) return prev;
            return next;
          });
        });
        cleanup = listener?.remove?.bind(listener);
      }
    } catch {
      // addNetworkStateListener unavailable on this platform
    }

    return () => {
      isMounted = false;
      if (cleanup) cleanup();
    };
  }, []);

  // ── 4. SyncManager lifecycle ───────────────────────────────────────────────
  useEffect(() => {
    void (async () => {
      const manager = await getSharedSyncManagerAsync();

      // Hydrate initial state from SQLite.
      void refreshPendingCount();
      void (async () => {
        try {
          const store = getSharedPayloadStore();
          const latestTs = await store.latestPayloadTimestamp();
          if (latestTs) setLastSyncAt(latestTs);
        } catch { /* best-effort */ }
      })();

      manager.start();
      return () => {
        manager.stop();
      };
    })();
  }, [refreshPendingCount]);

  // ── 5. Force Sync ──────────────────────────────────────────────────────────
  const forceSync = useCallback(async (): Promise<SyncResult> => {
    // Step A: Network check — if offline, reject immediately without touching SyncManager.
    try {
      const state = await getNetworkStateAsync();
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      if (!online) {
        metricEventEmitter.emitPipelineStage('OFFLINE', {
          recordsCount: pendingCount,
          message: 'No network — sync skipped',
        });
        return 'offline';
      }
    } catch {
      // Can't determine network — let SyncManager decide.
    }

    // Step B: Locking — prevent concurrent flushes.
    if (isSyncingRef.current) {
      return 'locked';
    }
    setIsSyncing(true);

    // Emit SYNCING pipeline event
    const preSyncCount = pendingCount;
    const syncStartMs = Date.now();
    metricEventEmitter.emitSyncing(preSyncCount);

    try {
      const manager = await getSharedSyncManagerAsync();
      const ok = await manager.flushOnce();

      // Refresh pending count after sync.
      await refreshPendingCount();

      const latencyMs = Date.now() - syncStartMs;
      if (ok) {
        setLastSyncAt(Date.now());
        metricEventEmitter.emitSynced(preSyncCount, latencyMs);
      } else {
        metricEventEmitter.emitPipelineStage('QUEUED', {
          recordsCount: pendingCount,
          message: 'No data to sync',
        });
      }

      // Read the fresh pending count directly from the store (not from React
      // closure) so syncState is set correctly even when refreshPendingCount's
      // setState hasn't committed yet.
      const freshCount = await getSharedPayloadStore().unsyncedCount();
      setSyncState(freshCount > 0 ? 'error' : 'idle');
      return ok ? 'success' : 'no_data';
    } catch (e: any) {
      const freshCount = await getSharedPayloadStore().unsyncedCount();
      setSyncState(freshCount > 0 ? 'error' : 'idle');
      metricEventEmitter.emitError('Sync failed', e?.message ?? String(e));
      return 'error';
    } finally {
      setIsSyncing(false);
    }
  }, [refreshPendingCount]);

  const value = useMemo<SyncHubContextValue>(
    () => ({
      pendingCount,
      networkStatus,
      syncState,
      lastSyncAt,
      isSyncing: isSyncingRef.current,
      forceSync,
      refreshPendingCount,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pendingCount, networkStatus, syncState, lastSyncAt, forceSync, refreshPendingCount]
  );

  return (
    <SyncHubContext.Provider value={value}>
      {children}
    </SyncHubContext.Provider>
  );
}

export function useSyncHub(): SyncHubContextValue {
  const ctx = useContext(SyncHubContext);
  if (!ctx) {
    throw new Error('useSyncHub must be used within <SyncHubProvider>');
  }
  return ctx;
}

/** Returns the sync state label for display. */
export function syncStateLabel(state: SyncState, pending: number): string {
  switch (state) {
    case 'syncing': return 'Syncing...';
    case 'error': return pending > 0 ? `${pending} pending` : 'Sync error';
    case 'idle':
    default: return pending > 0 ? `${pending} pending` : 'Synced';
  }
}
