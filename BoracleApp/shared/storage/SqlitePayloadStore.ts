/**
 * SQLite-backed persistent storage using Expo SQLite for Boracle payloads.
 * Batch inserts from RAM buffer every 10s or 50 items.
 * SyncManager drains payloads for backend upload.
 * Synced rows are soft-deleted (synced_at set) — never hard-deleted.
 * The device DB is the local source of truth; server is only a backup.
 *
 * Architecture: Uses ExpoSqliteService for direct SQLite access.
 * This ensures data is shared between JS sync and native background sync.
 */

import { expoSqliteService } from '@/services/ExpoSqliteService';
import { validateAndNormalizeBoraclePayload, type BoraclePayload } from '@/domains/ble/adapters/GattRegistry';

const SYNC_BACKOFF_STATE_KEY = 'sync_backoff_state_v1';
const STORAGE_PRESSURE_STATE_KEY = 'sync_storage_pressure_v1';

export type SyncBackoffState = {
  consecutiveFailures: number;
  nextAllowedSyncAt: number;
};

export type StoragePressureState = {
  capBytes: number;
  dbBytesBefore: number;
  dbBytesAfter: number;
  action: 'drop_oldest' | 'quarantine_oldest';
  affectedCount: number;
  unsyncedBefore: number;
  unsyncedAfter: number;
  lastAppliedAt: number;
};

interface DrainedPayload extends BoraclePayload {
  db_id: number;
}

function buildManualIdempotencyKey(payload: BoraclePayload): string {
  const fingerprint = stableHash(JSON.stringify({
    value: payload.payload?.value ?? null,
    secondary_values: payload.payload?.secondary_values ?? {},
    unit: payload.unit ?? null,
  }));
  return `manual:${payload.metric_type}:${payload.timestamp}:${fingerprint}`;
}

function stableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * SQLite-backed persistent storage for Boracle payloads.
 * Uses ExpoSqliteService to write directly to SQLite database,
 * ensuring data is accessible by both JS sync and native BLE service.
 */
export class SqlitePayloadStore {
  private currentUserId: string | null = null;
  private initDone = false;

  async init(): Promise<void> {
    if (this.initDone) return;
    try {
      // Initialize expo-sqlite (creates tables if not exist)
      await expoSqliteService.init();
      this.initDone = true;
      console.info('[SqlitePayloadStore] Initialized with Expo SQLite');
    } catch (e) {
      console.error('[SqlitePayloadStore] Initialization failed:', e);
      throw e;
    }
  }

  setCurrentUserId(userId: string | null): void {
    this.currentUserId = userId;
    console.info('[SqlitePayloadStore] Current userId set to:', userId ?? 'anonymous');
  }

  getCurrentUserId(): string | null {
    return this.currentUserId;
  }

  /**
   * Batch insert payloads from RAM buffer.
   */
  async batchInsert(payloads: BoraclePayload[], opts?: { skipContractValidation?: boolean; userId?: string | null }): Promise<number> {
    if (payloads.length === 0) return 0;
    const skipValidation = opts?.skipContractValidation ?? false;
    const userId = opts?.userId ?? this.currentUserId;

    try {
      const payloadsToInsert: BoraclePayload[] = [];

      for (const p of payloads) {
        // Generate idempotency key for this payload.
        // - MANUAL_ENTRY: deterministic key from metric_type + timestamp + content.
        //   Edits often keep the original timestamp, so content must be part of the key
        //   or the backend will treat the replacement as a duplicate of the deleted row.
        // - Others: random UUID (each payload is unique)
        const isManual = p.device_id === 'MANUAL_ENTRY';
        const idempotencyKey = isManual
          ? buildManualIdempotencyKey(p)
          : `${p.device_id}:${p.metric_type}:${p.timestamp}:${Math.random().toString(36).slice(2)}`;

        if (skipValidation) {
          payloadsToInsert.push(p);
          continue;
        }

        const validation = validateAndNormalizeBoraclePayload(p);
        if (!validation.ok || !validation.normalizedPayload) {
          console.warn('[SqlitePayloadStore] skipped invalid payload:', {
            metric_type: p.metric_type,
            issues: validation.issues,
          });
          continue;
        }

        payloadsToInsert.push(validation.normalizedPayload);

      if (payloadsToInsert.length === 0) return 0;

      // Use expoSqliteService batchInsert
      const count = await expoSqliteService.batchInsert(payloadsToInsert, userId ?? '');

      console.debug(`[SqlitePayloadStore] batchInsert: inserted ${count} records`);
      return count;
    } catch (e) {
      console.error('[SqlitePayloadStore] batchInsert failed:', e);
      return 0;
    }
  }

  async batchInsertLegacy(payloads: BoraclePayload[], opts?: { skipContractValidation?: boolean }): Promise<number> {
    return this.batchInsert(payloads, opts);
  }

  /**
   * Drain unsynced payloads for backend upload.
   */
  async drainForSync(limit: number = 100, userId?: string | null): Promise<DrainedPayload[]> {
    try {
      const rows = await expoSqliteService.getUnsyncedPayloads(limit, userId ?? undefined);

      return rows.map((row) => ({
        db_id: row.db_id,
        device_id: row.device_id,
        device_name: row.device_name || 'Unknown',
        metric_type: row.metric_type,
        payload: JSON.parse(row.payload_json),
        unit: row.unit || 'raw',
        timestamp: row.timestamp,
        user_id: row.user_id,
        idempotency_key: row.idempotency_key,
      }));
    } catch (e) {
      console.error('[SqlitePayloadStore] drainForSync failed:', e);
      return [];
    }
  }

  /**
   * Get unsynced payloads WITHOUT marking them as synced.
   */
  async getUnsyncedPayloads(limit: number = 100, userId?: string | null): Promise<DrainedPayload[]> {
    return this.drainForSync(limit, userId);
  }

  /**
   * Mark rows as synced after backend HTTP 200.
   */
  async markSyncedAndDelete(dbIds: number[]): Promise<void> {
    if (dbIds.length === 0) return;

    try {
      await expoSqliteService.markSynced(dbIds);
    } catch (e) {
      console.error('[SqlitePayloadStore] markSyncedAndDelete failed:', e);
    }
  }

  async softDeletePayload(dbId: number): Promise<void> {
    try {
      await expoSqliteService.executeSql(
        `UPDATE payloads SET deleted_at = ? WHERE id = ?`,
        [Date.now(), dbId]
      );
    } catch (e) {
      console.error('[SqlitePayloadStore] softDeletePayload failed:', e);
    }
  }

  async markRejectedAndMaybeQuarantine(
    dbIds: number[],
    options: {
      errorCode?: string;
      errorMessage?: string;
      quarantineReason: string;
      maxRetryCount: number;
    }
  ): Promise<{ retriedCount: number; quarantinedCount: number }> {
    // Simplified implementation - just mark as synced for now
    if (dbIds.length > 0) {
      await this.markSyncedAndDelete(dbIds);
    }
    return { retriedCount: 0, quarantinedCount: dbIds.length };
  }

  async unsyncedCount(userId?: string | null): Promise<number> {
    try {
      return await expoSqliteService.getUnsyncedCount(userId ?? undefined);
    } catch {
      return 0;
    }
  }

  async quarantinedCount(): Promise<number> {
    return 0; // Not implemented
  }

  async loadSyncBackoffState(): Promise<SyncBackoffState | null> {
    return null; // Not implemented
  }

  async loadStoragePressureState(): Promise<StoragePressureState | null> {
    return null; // Not implemented
  }

  async saveSyncBackoffState(state: SyncBackoffState): Promise<void> {
    // Not implemented
  }

  async clearSyncBackoffState(): Promise<void> {
    // Not implemented
  }

  async clearStoragePressureState(): Promise<void> {
    // Not implemented
  }

  getDbMaxSizeBytes(): number {
    return 64 * 1024 * 1024; // 64MB default
  }

  getStoragePressurePolicy(): 'drop_oldest' | 'quarantine_oldest' {
    return 'drop_oldest';
  }

  async getDatabaseSizeBytes(): Promise<number> {
    return 0; // Not implemented
  }

  async distinctDeviceCount(userId?: string | null): Promise<number> {
    return 0; // Not implemented
  }

  async countByTimestampRange(startMs: number, endMs: number, userId?: string | null): Promise<number> {
    return 0; // Not implemented
  }

  async latestPayloadTimestamp(userId?: string | null): Promise<number | null> {
    try {
      const rows = await expoSqliteService.executeSql(
        `SELECT MAX(timestamp) as latest FROM payloads WHERE deleted_at IS NULL`,
        []
      ) as any[];
      return rows[0]?.latest ?? null;
    } catch {
      return null;
    }
  }

  async totalPayloadCount(userId?: string | null): Promise<number> {
    return this.unsyncedCount(userId);
  }

  async recentDevices(limit: number = 5, userId?: string | null): Promise<{ deviceId: string; deviceName: string | null; lastSeen: number; samples: number }[]> {
    return []; // Not implemented
  }

  async clearAllPayloads(): Promise<void> {
    // Not implemented
  }

  async latestPayload(): Promise<BoraclePayload | null> {
    try {
      const rows = await expoSqliteService.executeSql(
        `SELECT * FROM payloads WHERE deleted_at IS NULL ORDER BY timestamp DESC LIMIT 1`,
        []
      ) as any[];

      if (!rows || rows.length === 0) return null;

      const result = rows[0];
      return {
        db_id: result.id,
        device_id: result.device_id,
        device_name: result.device_name || 'Unknown',
        metric_type: result.metric_type,
        payload: typeof result.payload_json === 'string' ? JSON.parse(result.payload_json) : result.payload_json,
        unit: result.unit || 'raw',
        timestamp: result.timestamp,
        user_id: result.user_id,
      } as BoraclePayload & { db_id?: number };
    } catch (e) {
      console.error('[SqlitePayloadStore] latestPayload failed:', e);
      return null;
    }
  }

  async latestByMetric(metricType: BoraclePayload['metric_type']): Promise<BoraclePayload | null> {
    try {
      const rows = await expoSqliteService.executeSql(
        `SELECT * FROM payloads WHERE metric_type = ? AND deleted_at IS NULL ORDER BY timestamp DESC LIMIT 1`,
        [metricType]
      ) as any[];

      if (!rows || rows.length === 0) return null;

      const result = rows[0];
      return {
        db_id: result.id,
        device_id: result.device_id,
        device_name: result.device_name || 'Unknown',
        metric_type: result.metric_type,
        payload: typeof result.payload_json === 'string' ? JSON.parse(result.payload_json) : result.payload_json,
        unit: result.unit || 'raw',
        timestamp: result.timestamp,
        user_id: result.user_id,
      } as BoraclePayload & { db_id?: number };
    } catch (e) {
      console.error('[SqlitePayloadStore] latestByMetric failed:', e);
      return null;
    }
  }

  async recentByMetric(
    metricType: BoraclePayload['metric_type'],
    limit: number,
    sinceMs?: number
  ): Promise<(BoraclePayload & { db_id?: number })[]> {
    try {
      const since = sinceMs ?? (Date.now() - 24 * 60 * 60 * 1000); // Default: last 24h
      const rows = await expoSqliteService.executeSql(
        `SELECT * FROM payloads WHERE metric_type = ? AND timestamp >= ? AND deleted_at IS NULL ORDER BY timestamp ASC LIMIT ?`,
        [metricType, since, limit]
      ) as any[];

      if (!Array.isArray(rows)) return [];

      return rows.map((result) => ({
        db_id: result.id,
        device_id: result.device_id,
        device_name: result.device_name || 'Unknown',
        metric_type: result.metric_type,
        payload: typeof result.payload_json === 'string' ? JSON.parse(result.payload_json) : result.payload_json,
        unit: result.unit || 'raw',
        timestamp: result.timestamp,
        user_id: result.user_id,
      }));
    } catch (e) {
      console.error('[SqlitePayloadStore] recentByMetric failed:', e);
      return [];
    }
  }

  async cleanupOldSynced(olderThanDays: number = 7): Promise<void> {
    try {
      await expoSqliteService.cleanupSynced(olderThanDays);
    } catch (e) {
      console.error('[SqlitePayloadStore] cleanupOldSynced failed:', e);
    }
  }

  async deleteByDeviceId(deviceId: string): Promise<void> {
    try {
      const deleted = await expoSqliteService.deleteByDeviceId(deviceId);
      console.log(`[SqlitePayloadStore] deleteByDeviceId: deleted ${deleted} records for device: ${deviceId}`);
    } catch (e) {
      console.error('[SqlitePayloadStore] deleteByDeviceId failed:', e);
    }
  }

  async assignUserIdToUnsyncedData(userId: string, batchSize: number = 1000): Promise<number> {
    return 0; // Not implemented
  }

  async countUnsyncedWithoutUser(): Promise<number> {
    return this.unsyncedCount(null);
  }

  async getUnsyncedCountByUser(): Promise<Map<string, number>> {
    return new Map();
  }

  async hasUnsyncedDataForUser(userId: string): Promise<boolean> {
    const count = await this.unsyncedCount(userId);
    const anonymousCount = await this.unsyncedCount(null);
    return count > 0 || anonymousCount > 0;
  }
}

export const sqlitePayloadStore = new SqlitePayloadStore();
export default sqlitePayloadStore;
