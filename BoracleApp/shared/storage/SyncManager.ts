import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { apiCall } from '@/services/apiClient';
import { mapBleBatchToUnifiedIngestPayloadV1 } from '@/shared/ingest/bleIngestMapper';

type SyncManagerOptions = {
  endpoint: string;
  store: SqlitePayloadStore;
  batchSize?: number;
  intervalMs?: number;
};

type IngestErrorItem = {
  observationId?: string;
};

type IngestResponse = {
  status?: string;
  acceptedCount?: number;
  errors?: IngestErrorItem[];
};

/**
 * Backend sync worker: drains payloads from SQLite and uploads.
 * On HTTP 200, hard-deletes from SQLite.
 * On failure, payload stays in DB for retry next cycle.
 * Default: sync every 60s, batch size 100.
 */
export class SyncManager {
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlightFlush: Promise<boolean> | null = null;
  private readonly endpoint: string;
  private readonly store: SqlitePayloadStore;
  private readonly batchSize: number;
  private readonly intervalMs: number;

  constructor(options: SyncManagerOptions) {
    this.endpoint = options.endpoint || '/processing/ingest/v1';
    this.store = options.store;
    this.batchSize = options.batchSize ?? 100;
    this.intervalMs = options.intervalMs ?? 60000; // 60s default for backend sync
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
   * ACCEPTED: hard-delete the full batch.
   * PARTIAL: delete accepted observations only if response includes rejected observation ids.
   * Failures: keep remaining rows in DB for retry.
   */
  async flushOnce(): Promise<boolean> {
    if (this.inFlightFlush) {
      return this.inFlightFlush;
    }

    this.inFlightFlush = this.flushInternal();
    try {
      return await this.inFlightFlush;
    } finally {
      this.inFlightFlush = null;
    }
  }

  private async flushInternal(): Promise<boolean> {
    const batch = await this.store.drainForSync(this.batchSize);
    if (batch.length === 0) return true;

    const dbIds = batch.map((it) => it.db_id);

    try {
      const mapped = await mapBleBatchToUnifiedIngestPayloadV1(batch);
      const response = await apiCall<IngestResponse>(this.endpoint, {
        method: 'POST',
        headers: {
          'X-Idempotency-Key': mapped.envelope.idempotencyKey,
        },
        body: JSON.stringify(mapped.envelope),
      });

      if (response.status === 'ACCEPTED') {
        await this.store.markSyncedAndDelete(dbIds);
        return true;
      }

      if (response.status === 'PARTIAL') {
        const rejectedObservationIds = new Set(
          (response.errors ?? [])
            .map((error) => error.observationId)
            .filter((observationId): observationId is string => typeof observationId === 'string' && observationId.length > 0)
        );

        if (rejectedObservationIds.size === 0) {
          if (response.acceptedCount === dbIds.length) {
            await this.store.markSyncedAndDelete(dbIds);
            return true;
          }

          console.warn('[SyncManager] PARTIAL without rejected observation ids. Keeping batch for safe retry.');
          return false;
        }

        const acceptedDbIds = mapped.envelope.observations
          .map((observation) => ({
            observationId: observation.observationId,
            dbId: mapped.observationDbIdByObservationId[observation.observationId],
          }))
          .filter(
            (entry): entry is { observationId: string; dbId: number } =>
              typeof entry.dbId === 'number' && !rejectedObservationIds.has(entry.observationId)
          )
          .map((entry) => entry.dbId);

        const dedupedAcceptedDbIds = Array.from(new Set(acceptedDbIds));
        if (dedupedAcceptedDbIds.length > 0) {
          await this.store.markSyncedAndDelete(dedupedAcceptedDbIds);
        }

        return dedupedAcceptedDbIds.length > 0;
      }

      return false;
    } catch (e) {
      console.error('[SyncManager] flushOnce failed:', e);
      // Leave in SQLite for retry
      return false;
    }
  }
}
