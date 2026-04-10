import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';

type SyncManagerOptions = {
  endpoint: string;
  store: SqlitePayloadStore;
  batchSize?: number;
  intervalMs?: number;
  fetcher?: typeof fetch;
};

/**
 * Backend sync worker: drains payloads from SQLite and uploads.
 * On HTTP 200, hard-deletes from SQLite.
 * On failure, payload stays in DB for retry next cycle.
 * Default: sync every 60s, batch size 100.
 */
export class SyncManager {
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly endpoint: string;
  private readonly store: SqlitePayloadStore;
  private readonly batchSize: number;
  private readonly intervalMs: number;
  private readonly fetcher: typeof fetch;

  constructor(options: SyncManagerOptions) {
    this.endpoint = options.endpoint;
    this.store = options.store;
    this.batchSize = options.batchSize ?? 100;
    this.intervalMs = options.intervalMs ?? 60000; // 60s default for backend sync
    this.fetcher = options.fetcher ?? fetch;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.flushOnce();
    }, this.intervalMs);
  }

  stop() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Drain unsynced payloads from SQLite, POST to backend.
   * If HTTP 200, hard-delete from SQLite and return true.
   * If fail, leave in DB and return false (retry next cycle).
   */
  async flushOnce(): Promise<boolean> {
    const batch = await this.store.drainForSync(this.batchSize);
    if (batch.length === 0) return true;

    const dbIds = batch.map((it) => it.db_id);
    const itemsForBackend = batch.map(({ db_id, ...rest }) => rest);

    try {
      const res = await this.fetcher(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: itemsForBackend }),
      });
      if (!res.ok) throw new Error(`sync-failed: ${res.status}`);
      // HTTP 200: hard delete from SQLite
      await this.store.markSyncedAndDelete(dbIds);
      return true;
    } catch (e) {
      console.error('[SyncManager] flushOnce failed:', e);
      // Leave in SQLite for retry
      return false;
    }
  }
}
