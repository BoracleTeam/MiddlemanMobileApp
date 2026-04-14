import { validateAndNormalizeBoraclePayload, type BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { DatabaseMigration } from './DatabaseMigration';
import { QUERIES } from './DatabaseSchema';

/**
 * SQLite-backed persistent storage for Boracle payloads.
 * Batch inserts from RAM buffer every 10s or 50 items.
 * SyncManager drains payloads for backend upload, hard-deletes on HTTP 200.
 *
 * Architecture: Delegates schema/migration to DatabaseMigration.
 * Focuses purely on CRUD operations.
 */
export class SqlitePayloadStore {
  private db: ReturnType<typeof DatabaseMigration.prototype.getDatabase> | null = null;
  private migration: DatabaseMigration | null = null;

  async init(): Promise<void> {
    if (this.db && this.migration?.isInitialized()) return;

    try {
      this.migration = new DatabaseMigration();
      await this.migration.init();
      this.db = this.migration.getDatabase();
    } catch (e) {
      console.error('[SqlitePayloadStore] Initialization failed:', e);
      throw e;
    }
  }

  private getDatabase() {
    if (!this.db) {
      throw new Error('[SqlitePayloadStore] Database not initialized. Call init() first.');
    }
    return this.db;
  }

  /**
   * Batch insert payloads from RAM buffer.
   * Validate against the metric contract first so DB only stores clean payloads.
   * Unsupported keys are dropped; invalid records are skipped.
   */
  async batchInsert(payloads: BoraclePayload[]): Promise<number> {
    if (payloads.length === 0) return 0;
    try {
      const db = this.getDatabase();
      const result = db.withTransactionSync(() => {
        let inserted = 0;
        for (const p of payloads) {
          const validation = validateAndNormalizeBoraclePayload(p);
          if (!validation.ok || !validation.normalizedPayload) {
            console.warn('[SqlitePayloadStore] skipped invalid payload:', {
              metric_type: p.metric_type,
              issues: validation.issues,
            });
            continue;
          }

          const warnings = validation.issues.filter((issue) => issue.level === 'warning');
          if (warnings.length > 0) {
            console.warn('[SqlitePayloadStore] normalized payload warnings:', {
              metric_type: p.metric_type,
              warnings,
            });
          }

          const normalized = validation.normalizedPayload;
          const stmt = db.prepareSync(QUERIES.INSERT_PAYLOAD);
          stmt.executeSync([
            normalized.device_id,
            normalized.device_name,
            normalized.metric_type,
            JSON.stringify(normalized.payload),
            normalized.unit,
            normalized.timestamp,
          ]);
          inserted++;
        }
        return inserted;
      });
      return result ?? 0;
    } catch (e) {
      console.error('[SqlitePayloadStore] batchInsert failed:', e);
      return 0;
    }
  }

  /**
   * Drain unsynced payloads for backend upload.
   * Returns rows but does NOT delete yet (wait for HTTP 200).
   */
  async drainForSync(limit: number = 100): Promise<(BoraclePayload & { db_id: number })[]> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.SELECT_UNSYNCED);
      const result = stmt.executeSync<{
        id: number;
        device_id: string;
        device_name: string | null;
        metric_type: string;
        payload_json: string;
        unit: string | null;
        timestamp: number;
      }>([limit]);
      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows.map((row: any) => ({
        db_id: row.id,
        device_id: row.device_id,
        device_name: row.device_name,
        metric_type: row.metric_type,
        payload: JSON.parse(row.payload_json),
        unit: row.unit,
        timestamp: row.timestamp,
      }));
    } catch (e) {
      console.error('[SqlitePayloadStore] drainForSync failed:', e);
      return [];
    }
  }

  /**
   * Mark rows as synced after backend HTTP 200.
   * Hard-delete from DB.
   */
  async markSyncedAndDelete(dbIds: number[]): Promise<void> {
    if (dbIds.length === 0) return;
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.DELETE_BY_IDS(dbIds));
      stmt.executeSync(dbIds);
    } catch (e) {
      console.error('[SqlitePayloadStore] markSyncedAndDelete failed:', e);
    }
  }

  /**
   * Count unsynced payloads.
   */
  async unsyncedCount(): Promise<number> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.COUNT_UNSYNCED);
      const result = stmt.executeSync<{ cnt: number }>();
      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows[0]?.cnt ?? 0;
    } catch {
      return 0;
    }
  }

  async distinctDeviceCount(): Promise<number> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.COUNT_DISTINCT_DEVICES);
      const result = stmt.executeSync<{ cnt: number }>();
      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows[0]?.cnt ?? 0;
    } catch {
      return 0;
    }
  }

  async countByTimestampRange(startMs: number, endMs: number): Promise<number> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.COUNT_BY_TIMESTAMP_RANGE);
      const result = stmt.executeSync<{ cnt: number }>([startMs, endMs]);
      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows[0]?.cnt ?? 0;
    } catch {
      return 0;
    }
  }

  async latestPayloadTimestamp(): Promise<number | null> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.SELECT_LATEST_TIMESTAMP);
      const result = stmt.executeSync<{ latest: number | null }>();
      const rows = Array.isArray(result) ? result : Array.from(result);
      const latest = rows[0]?.latest;
      return Number.isFinite(latest) ? (latest as number) : null;
    } catch {
      return null;
    }
  }

  async totalPayloadCount(): Promise<number> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.COUNT_ALL_PAYLOADS);
      const result = stmt.executeSync<{ cnt: number }>();
      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows[0]?.cnt ?? 0;
    } catch {
      return 0;
    }
  }

  async recentDevices(limit: number = 5): Promise<Array<{ deviceId: string; deviceName: string | null; lastSeen: number; samples: number }>> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.SELECT_RECENT_DEVICES);
      const result = stmt.executeSync<{
        device_id: string;
        device_name: string | null;
        last_seen: number;
        samples: number;
      }>([limit]);
      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows.map((row) => ({
        deviceId: row.device_id,
        deviceName: row.device_name,
        lastSeen: row.last_seen,
        samples: row.samples,
      }));
    } catch {
      return [];
    }
  }

  async clearAllPayloads(): Promise<void> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.DELETE_ALL_PAYLOADS);
      stmt.executeSync();
    } catch (e) {
      console.error('[SqlitePayloadStore] clearAllPayloads failed:', e);
    }
  }

  async latestPayload(): Promise<BoraclePayload | null> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(`
        SELECT device_id, device_name, metric_type, payload_json, unit, timestamp
        FROM payloads
        WHERE deleted_at IS NULL
        ORDER BY timestamp DESC
        LIMIT 1
      `);
      const result = stmt.executeSync<{
        device_id: string;
        device_name: string | null;
        metric_type: string;
        payload_json: string;
        unit: string | null;
        timestamp: number;
      }>();
      const rows = Array.isArray(result) ? result : Array.from(result);
      const row = rows[0];
      if (!row) return null;
      return {
        device_id: row.device_id,
        device_name: row.device_name ?? 'Unknown',
        metric_type: row.metric_type as BoraclePayload['metric_type'],
        payload: JSON.parse(row.payload_json),
        unit: (row.unit ?? 'raw') as BoraclePayload['unit'],
        timestamp: row.timestamp,
      };
    } catch {
      return null;
    }
  }

  async latestByMetric(metricType: BoraclePayload['metric_type']): Promise<BoraclePayload | null> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(`
        SELECT device_id, device_name, metric_type, payload_json, unit, timestamp
        FROM payloads
        WHERE deleted_at IS NULL AND metric_type = ?
        ORDER BY timestamp DESC
        LIMIT 1
      `);
      const result = stmt.executeSync<{
        device_id: string;
        device_name: string | null;
        metric_type: string;
        payload_json: string;
        unit: string | null;
        timestamp: number;
      }>([metricType]);
      const rows = Array.isArray(result) ? result : Array.from(result);
      const row = rows[0];
      if (!row) return null;
      return {
        device_id: row.device_id,
        device_name: row.device_name ?? 'Unknown',
        metric_type: row.metric_type as BoraclePayload['metric_type'],
        payload: JSON.parse(row.payload_json),
        unit: (row.unit ?? 'raw') as BoraclePayload['unit'],
        timestamp: row.timestamp,
      };
    } catch {
      return null;
    }
  }

  async recentByMetric(
    metricType: BoraclePayload['metric_type'],
    limit: number,
    sinceMs?: number
  ): Promise<BoraclePayload[]> {
    try {
      const db = this.getDatabase();
      const hasSince = Number.isFinite(sinceMs);
      const stmt = db.prepareSync(
        hasSince
          ? `
            SELECT device_id, device_name, metric_type, payload_json, unit, timestamp
            FROM payloads
            WHERE deleted_at IS NULL AND metric_type = ? AND timestamp >= ?
            ORDER BY timestamp DESC
            LIMIT ?
          `
          : `
            SELECT device_id, device_name, metric_type, payload_json, unit, timestamp
            FROM payloads
            WHERE deleted_at IS NULL AND metric_type = ?
            ORDER BY timestamp DESC
            LIMIT ?
          `
      );
      const result = hasSince
        ? stmt.executeSync<{
            device_id: string;
            device_name: string | null;
            metric_type: string;
            payload_json: string;
            unit: string | null;
            timestamp: number;
          }>([metricType, sinceMs as number, limit])
        : stmt.executeSync<{
            device_id: string;
            device_name: string | null;
            metric_type: string;
            payload_json: string;
            unit: string | null;
            timestamp: number;
          }>([metricType, limit]);

      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows.map((row) => ({
        device_id: row.device_id,
        device_name: row.device_name ?? 'Unknown',
        metric_type: row.metric_type as BoraclePayload['metric_type'],
        payload: JSON.parse(row.payload_json),
        unit: (row.unit ?? 'raw') as BoraclePayload['unit'],
        timestamp: row.timestamp,
      }));
    } catch {
      return [];
    }
  }

  /**
   * Cleanup old synced records (optional).
   */
  async cleanupOldSynced(olderThanDays: number = 7): Promise<void> {
    try {
      const db = this.getDatabase();
      const oneDayMs = 24 * 60 * 60 * 1000;
      const cutoffTime = Date.now() - olderThanDays * oneDayMs;
      const stmt = db.prepareSync(QUERIES.DELETE_OLD_SYNCED);
      stmt.executeSync([cutoffTime]);
    } catch (e) {
      console.error('[SqlitePayloadStore] cleanupOldSynced failed:', e);
    }
  }
}
