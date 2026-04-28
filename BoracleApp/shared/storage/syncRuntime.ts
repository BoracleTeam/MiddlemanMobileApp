import Constants from 'expo-constants';

import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { SyncManager } from '@/shared/storage/SyncManager';

const sharedStore = new SqlitePayloadStore();
let sharedSyncManager: SyncManager | null = null;
let storeInitPromise: Promise<void> | null = null;

async function ensureStoreInitialized(): Promise<void> {
  if (storeInitPromise) return storeInitPromise;
  storeInitPromise = sharedStore.init();
  return storeInitPromise;
}

function resolveSyncEndpoint(): string {
  return (
    (Constants.expoConfig?.extra as { syncEndpoint?: string } | undefined)?.syncEndpoint ??
    process.env.EXPO_PUBLIC_SYNC_ENDPOINT ??
    '/processing/ingest/v1'
  );
}

function resolveSyncIntervalMs(): number {
  const rawValue = process.env.EXPO_PUBLIC_SYNC_INTERVAL_MS;
  const parsed = Number(rawValue);
  // TEMPORARY: Increased from 60000ms (1 min) to 300000ms (5 min) for testing
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 300000;
}

export async function initSyncRuntime(): Promise<void> {
  await ensureStoreInitialized();
}

export function getSharedPayloadStore(): SqlitePayloadStore {
  return sharedStore;
}

export function getSharedSyncEndpoint(): string {
  return resolveSyncEndpoint();
}

export async function getSharedSyncManagerAsync(): Promise<SyncManager> {
  await ensureStoreInitialized();
  if (!sharedSyncManager) {
    sharedSyncManager = new SyncManager({
      endpoint: resolveSyncEndpoint(),
      store: sharedStore,
      batchSize: 100,
      intervalMs: resolveSyncIntervalMs(),
    });
  }

  return sharedSyncManager;
}

/** Synchronous access — creates the manager and fires store init in the background. Safe for React effects. */
export function getSharedSyncManager(): SyncManager {
  if (!sharedSyncManager) {
    sharedSyncManager = new SyncManager({
      endpoint: resolveSyncEndpoint(),
      store: sharedStore,
      batchSize: 100,
      intervalMs: resolveSyncIntervalMs(),
    });
    void ensureStoreInitialized();
  }
  return sharedSyncManager;
}
