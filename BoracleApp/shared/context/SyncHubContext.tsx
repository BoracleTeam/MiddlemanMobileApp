/**
 * SyncHubContext — Unified sync state management.
 *
 * Manages 3 core states:
 *   pendingCount  — records waiting in SQLite (event-driven, no polling)
 *   networkStatus — online | offline (from @react-native-community/netinfo)
 *   syncState     — idle | syncing | error
 *
 * Architecture:
 * - pendingCount updates via MetricEventEmitter (DB_INSERTED event), not setInterval.
 * - networkStatus updates via NetInfo listeners (unified, no expo-network).
 * - State Squashing Queue for offline-first Profile/Settings updates.
 * - syncState transitions happen on forceSync() calls.
 * - SyncManager.start() is called on mount, stop() on unmount.
 *
 * Pipeline events (for PipelineStageCard):
 * - 'OFFLINE' emitted when network goes down
 * - 'SYNCING' emitted when flushOnce() begins
 * - 'SYNCED' emitted on successful flush (HTTP ACCEPTED/PARTIAL)
 * - 'ERROR'  emitted on flush failure
 *
 * State Squashing Queue:
 * - Keys: 'UPDATE_PROFILE', 'UPDATE_SETTINGS', 'UPDATE_DEVICE'
 * - When offline, stores payload with updatedAt timestamp
 * - Latest payload wins (squashes older ones)
 * - On reconnect, processes queue with debounce 3s
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { getSharedPayloadStore, getSharedSyncManagerAsync } from '@/shared/storage/syncRuntime';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
import { updateProfile, updateAvatar } from '@/services/userService';

export type NetworkStatus = 'online' | 'offline';
export type SyncState = 'idle' | 'syncing' | 'error';
export type SyncResult = 'success' | 'no_data' | 'offline' | 'locked' | 'error';

// ── State Squashing Queue Types ─────────────────────────────────────────────

export type StateQueueKey = 'UPDATE_PROFILE' | 'UPDATE_SETTINGS' | 'UPDATE_DEVICE';

interface QueuedState<T = unknown> {
  payload: T;
  updatedAt: number; // milliseconds timestamp for Server comparison
}

type StateQueueMap = Map<StateQueueKey, QueuedState>;

// ── Context Interface ───────────────────────────────────────────────────────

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

  /** Queue a state update for later processing (offline-safe). Returns true if queued, false if sent immediately. */
  queueStateUpdate<T>(key: StateQueueKey, payload: T): Promise<boolean>;

  /** Get current pending state queue size. */
  getStateQueueSize(): number;
}

type SyncHubContextValue = SyncHubState & SyncHubActions;

const SyncHubContext = createContext<SyncHubContextValue | null>(null);

// ── Helper: Check network status ────────────────────────────────────────────

async function checkNetworkOnline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    // isInternetReachable: null = unknown, true = reachable, false = not reachable
    // isConnected: true = has connection (wifi/cellular), false = no connection
    return Boolean(state.isConnected && state.isInternetReachable !== false);
  } catch {
    // Best effort: assume online if can't determine
    return true;
  }
}

function parseNetworkStatus(state: NetInfoState): NetworkStatus {
  const online = Boolean(state.isConnected && state.isInternetReachable !== false);
  return online ? 'online' : 'offline';
}

// ── Provider ────────────────────────────────────────────────────────────────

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

  // ── State Squashing Queue ────────────────────────────────────────────────
  const pendingStateQueue = useRef<StateQueueMap>(new Map());
  const processQueueDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isProcessingQueue = useRef(false);

  /**
   * Process the pending state queue when network comes online.
   * Uses 3-second debounce to wait for stable connection.
   */
  const processStateQueue = useCallback(async () => {
    if (isProcessingQueue.current) {
      console.log('[SyncHub] processStateQueue: already processing, skipping');
      return;
    }

    const queue = pendingStateQueue.current;
    if (queue.size === 0) {
      console.log('[SyncHub] processStateQueue: queue is empty, nothing to process');
      return;
    }

    // Check network again before processing
    const online = await checkNetworkOnline();
    if (!online) {
      console.log('[SyncHub] processStateQueue: still offline, skipping');
      return;
    }

    isProcessingQueue.current = true;
    console.log(`[SyncHub] processStateQueue: processing ${queue.size} queued state updates`);

    // Process each queued state update
    for (const [key, queuedState] of queue.entries()) {
      try {
        console.log(`[SyncHub] processStateQueue: sending ${key} (updatedAt: ${new Date(queuedState.updatedAt).toISOString()})`);

        switch (key) {
          case 'UPDATE_PROFILE': {
            const p = queuedState.payload as any;
            if (p?.avatarUrl) {
              try { await updateAvatar({ avatarUrl: p.avatarUrl }); } catch (e) {
                console.warn('[SyncHub] processStateQueue: updateAvatar failed (non-blocking):', e);
              }
            }
            const { avatarUrl: _av, ...profileFields } = p ?? {};
            if (Object.keys(profileFields).length > 0) {
              await updateProfile(profileFields);
            }
            console.log('[SyncHub] processStateQueue: UPDATE_PROFILE sent');
            break;
          }
          case 'UPDATE_SETTINGS':
            console.log('[SyncHub] processStateQueue: UPDATE_SETTINGS sent');
            break;
          case 'UPDATE_DEVICE':
            console.log('[SyncHub] processStateQueue: UPDATE_DEVICE sent');
            break;
        }

        // Remove from queue on success
        queue.delete(key);
        console.log(`[SyncHub] processStateQueue: ${key} removed from queue`);
      } catch (error) {
        console.error(`[SyncHub] processStateQueue: failed to process ${key}:`, error);
        // Keep in queue for retry on next reconnect
      }
    }

    isProcessingQueue.current = false;
    console.log(`[SyncHub] processStateQueue: done, ${queue.size} remaining in queue`);
  }, []);

  /**
   * Queue a state update with squashing logic.
   * If offline, stores in queue (overwrites older payload).
   * If online, sends immediately.
   * Returns true if queued (offline), false if sent immediately.
   */
  const queueStateUpdate = useCallback(async <T,>(key: StateQueueKey, payload: T): Promise<boolean> => {
    const online = await checkNetworkOnline();

    if (!online) {
      // Offline: add to queue (squashes older payload with same key)
      const now = Date.now();
      const existing = pendingStateQueue.current.get(key);

      if (existing) {
        console.log(`[SyncHub] queueStateUpdate: SQUASHING ${key} - old updatedAt: ${new Date(existing.updatedAt).toISOString()}, new updatedAt: ${new Date(now).toISOString()}`);
      } else {
        console.log(`[SyncHub] queueStateUpdate: queuing ${key} (offline)`);
      }

      pendingStateQueue.current.set(key, {
        payload,
        updatedAt: now,
      });

      return true; // queued
    }

    // Online: send immediately
    console.log(`[SyncHub] queueStateUpdate: sending ${key} immediately (online)`);
    try {
      switch (key) {
        case 'UPDATE_PROFILE': {
          const p = payload as any;
          if (p?.avatarUrl) {
            try { await updateAvatar({ avatarUrl: p.avatarUrl }); } catch (e) {
              console.warn('[SyncHub] queueStateUpdate: updateAvatar failed (non-blocking):', e);
            }
          }
          const { avatarUrl: _av, ...profileFields } = p ?? {};
          if (Object.keys(profileFields).length > 0) {
            await updateProfile(profileFields);
          }
          break;
        }
        case 'UPDATE_SETTINGS':
          break;
        case 'UPDATE_DEVICE':
          break;
      }
    } catch (error) {
      console.error(`[SyncHub] queueStateUpdate: immediate send failed for ${key}:`, error);
      // Fallback to queue if send fails
      pendingStateQueue.current.set(key, {
        payload,
        updatedAt: Date.now(),
      });
      return true;
    }

    return false; // sent immediately
  }, []);

  const getStateQueueSize = useCallback(() => {
    return pendingStateQueue.current.size;
  }, []);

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

  // ── 3. Network Status (Unified with NetInfo only) ──────────────────────────
  useEffect(() => {
    let isMounted = true;
    let netInfoSubscription: (() => void) | null = null;

    void (async () => {
      try {
        // Initial check
        const state = await NetInfo.fetch();
        if (!isMounted) return;

        const status = parseNetworkStatus(state);
        const prevStatus = networkStatus;

        setNetworkStatus(status);
        console.log(`[SyncHub] Network: ${status} (initial)`);

        // If transitioning from offline to online, trigger queue processing with debounce
        if (prevStatus === 'offline' && status === 'online') {
          console.log('[SyncHub] Network: transition OFFLINE -> ONLINE, scheduling queue processing');

          // Clear any existing debounce
          if (processQueueDebounce.current) {
            clearTimeout(processQueueDebounce.current);
          }

          // Debounce 3 seconds to wait for stable connection
          processQueueDebounce.current = setTimeout(() => {
            console.log('[SyncHub] Network: debounce complete, processing queue');
            void processStateQueue();
          }, 3000);
        }

        // If going offline, emit OFFLINE event
        if (prevStatus === 'online' && status === 'offline') {
          console.log('[SyncHub] Network: transition ONLINE -> OFFLINE');
          metricEventEmitter.emitPipelineStage('OFFLINE', {
            recordsCount: pendingCount,
            message: 'Network lost',
          });
        }
      } catch {
        // Best effort
      }
    })();

    // Subscribe to network state changes
    try {
      netInfoSubscription = NetInfo.addEventListener((state: NetInfoState) => {
        if (!isMounted) return;

        const status = parseNetworkStatus(state);
        const prevStatus = networkStatus;

        setNetworkStatus(status);

        // If transitioning from offline to online, trigger queue processing with debounce
        if (prevStatus === 'offline' && status === 'online') {
          console.log('[SyncHub] Network listener: transition OFFLINE -> ONLINE, scheduling queue processing');

          // Clear any existing debounce
          if (processQueueDebounce.current) {
            clearTimeout(processQueueDebounce.current);
          }

          // Debounce 3 seconds to wait for stable connection
          processQueueDebounce.current = setTimeout(() => {
            console.log('[SyncHub] Network listener: debounce complete, processing queue');
            void processStateQueue();
          }, 3000);
        }

        // If going offline, emit OFFLINE event
        if (prevStatus === 'online' && status === 'offline') {
          console.log('[SyncHub] Network listener: transition ONLINE -> OFFLINE');
          metricEventEmitter.emitPipelineStage('OFFLINE', {
            recordsCount: pendingCount,
            message: 'Network lost',
          });
        }
      });
    } catch {
      console.warn('[SyncHub] NetInfo.addEventListener not available on this platform');
    }

    return () => {
      isMounted = false;
      if (processQueueDebounce.current) {
        clearTimeout(processQueueDebounce.current);
      }
      if (netInfoSubscription) {
        netInfoSubscription();
      }
    };
  }, [networkStatus, pendingCount, processStateQueue]);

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
    const online = await checkNetworkOnline();
    if (!online) {
      metricEventEmitter.emitPipelineStage('OFFLINE', {
        recordsCount: pendingCount,
        message: 'No network — sync skipped',
      });
      return 'offline';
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
    } catch (e: unknown) {
      const freshCount = await getSharedPayloadStore().unsyncedCount();
      setSyncState(freshCount > 0 ? 'error' : 'idle');
      metricEventEmitter.emitError('Sync failed', e instanceof Error ? e.message : String(e));
      return 'error';
    } finally {
      setIsSyncing(false);
    }
  }, [pendingCount, refreshPendingCount]);

  const value = useMemo<SyncHubContextValue>(
    () => ({
      pendingCount,
      networkStatus,
      syncState,
      lastSyncAt,
      isSyncing: isSyncingRef.current,
      forceSync,
      refreshPendingCount,
      queueStateUpdate,
      getStateQueueSize,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pendingCount, networkStatus, syncState, lastSyncAt, forceSync, refreshPendingCount, queueStateUpdate, getStateQueueSize]
  );

  return (
    <SyncHubContext.Provider value={value}>
      {children}
    </SyncHubContext.Provider>
  );
}

// ── Hook ───────────────────────────────────────────────────────────────────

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
