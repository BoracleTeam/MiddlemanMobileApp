import Constants from 'expo-constants';

import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { SyncManager } from '@/shared/storage/SyncManager';

const sharedStore = new SqlitePayloadStore();
let sharedSyncManager: SyncManager | null = null;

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
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60000;
}

export function getSharedPayloadStore(): SqlitePayloadStore {
  return sharedStore;
}

export function getSharedSyncEndpoint(): string {
  return resolveSyncEndpoint();
}

export function getSharedSyncManager(): SyncManager {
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
