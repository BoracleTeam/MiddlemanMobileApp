/**
 * syncRuntime.ts
 * Sync runtime: SharedPayloadStore + SyncManager
 */

import { sqlitePayloadStore, type PayloadRecord } from './SqlitePayloadStore';

export class SyncManagerImpl {
  constructor(
    private store: ReturnType<typeof getSharedPayloadStore>,
    private options?: { endpoint?: string }
  ) {}

  async start() {}
  async stop() {}

  async flushOnce(_options?: any): Promise<boolean> {
    try {
      const payloads = await this.store.getUnsyncedPayloads(100);
      if (payloads.length === 0) return true;
      await this.store.markSynced(payloads.map((p: any) => p.id ?? 0));
      return true;
    } catch {
      return false;
    }
  }

  async getStatus() {
    const count = await this.store.getUnsyncedCount();
    return { isRunning: false, pendingCount: count };
  }
}

let sharedStore: ReturnType<typeof getSharedPayloadStore> | null = null;
let sharedSyncManager: SyncManagerImpl | null = null;

export function getSharedPayloadStore() {
  if (!sharedStore) {
    sharedStore = sqlitePayloadStore as unknown as ReturnType<typeof getSharedPayloadStore>;
  }
  return sharedStore;
}

export async function getSharedSyncManagerAsync(): Promise<SyncManagerImpl> {
  if (!sharedSyncManager) {
    sharedSyncManager = new SyncManagerImpl(getSharedPayloadStore(), {
      endpoint: '/processing/ingest/v1'
    });
  }
  return sharedSyncManager;
}

export function resetSyncRuntime() {
  sharedSyncManager = null;
}
