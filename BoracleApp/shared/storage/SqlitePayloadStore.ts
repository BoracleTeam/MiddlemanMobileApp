import { validateAndNormalizeBoraclePayload, type BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { DatabaseMigration } from './DatabaseMigration';
import { QUERIES } from './DatabaseSchema';

export interface SqliteAggregationRow {
  bucket: number;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  topSource: string;
  secondary_avg?: number | null; // diastolic blood pressure
}

const SYNC_BACKOFF_STATE_KEY = 'sync_backoff_state_v1';
const STORAGE_PRESSURE_STATE_KEY = 'sync_storage_pressure_v1';
const DEFAULT_DB_MAX_SIZE_MB = 64;
const STORAGE_PRESSURE_REASON = 'STORAGE_PRESSURE_CAP_MB';
const STORAGE_PRESSURE_BATCH_SIZE = 250;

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
 * Batch inserts from RAM buffer every 10s or 50 items.
 * SyncManager drains payloads for backend upload.
 * Synced rows are soft-deleted (synced_at set) — never hard-deleted.
 * The device DB is the local source of truth; server is only a backup.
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

      // Cleanup synced records older than 7 days to prevent unbounded DB growth.
      // Runs once per app init; failure is non-fatal.
      void this.cleanupOldSynced(7).catch(() => {});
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
  async batchInsert(payloads: BoraclePayload[], opts?: { skipContractValidation?: boolean }): Promise<number> {
    if (payloads.length === 0) return 0;
    const skipValidation = opts?.skipContractValidation ?? false;
    const errors: unknown[] = [];
    try {
      const db = this.getDatabase();
      let insertedCount = 0;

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
          await db.runAsync(QUERIES.INSERT_PAYLOAD, [
            p.device_id,
            p.device_name ?? 'Unknown',
            p.metric_type,
            JSON.stringify(p.payload),
            p.unit ?? 'raw',
            p.timestamp,
            idempotencyKey,
          ]);
          insertedCount++;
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

        const warnings = validation.issues.filter((issue) => issue.level === 'warning');
        if (warnings.length > 0) {
          console.warn('[SqlitePayloadStore] normalized payload warnings:', {
            metric_type: p.metric_type,
            warnings,
          });
        }

        const normalized = validation.normalizedPayload;
        await db.runAsync(QUERIES.INSERT_PAYLOAD, [
          normalized.device_id,
          normalized.device_name,
          normalized.metric_type,
          JSON.stringify(normalized.payload),
          normalized.unit,
          normalized.timestamp,
          idempotencyKey,
        ]);
        insertedCount++;
      }

      console.debug(`[SqlitePayloadStore] batchInsert: received=${payloads.length}, insertedCount=${insertedCount}`);
      if (insertedCount > 0) {
        const capBytes = this.getDbMaxSizeBytes();
        const policy = this.getStoragePressurePolicy();
        const pressure = await this.enforceDatabaseSizeCap({ capBytes, policy });
        if (pressure && pressure.affectedCount > 0) {
          console.warn('[SqlitePayloadStore] storage pressure policy applied', pressure);
          await this.saveStoragePressureState(pressure);
        }
      }

      return insertedCount;
    } catch (e) {
      errors.push(e);
      console.error('[SqlitePayloadStore] batchInsert failed:', e);
      throw e;
    }
  }

  /**
   * Drain unsynced payloads for backend upload.
   * Returns rows but does NOT delete yet (wait for HTTP 200).
   */
  async drainForSync(limit: number = 100): Promise<(BoraclePayload & { db_id: number; idempotency_key?: string })[]> {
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
        retry_count: number;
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
        idempotency_key: row.idempotency_key,
      }));
    } catch (e) {
      console.error('[SqlitePayloadStore] drainForSync failed:', e);
      return [];
    }
  }

  /**
   * Mark rows as synced after backend HTTP 200.
   * Uses soft-delete (sets synced_at) so records remain readable by the UI
   * even after successful server sync. The device DB is the local source
   * of truth — server is only a backup.
   */
  async markSyncedAndDelete(dbIds: number[]): Promise<void> {
    if (dbIds.length === 0) return;
    try {
      const db = this.getDatabase();
      const now = Date.now();
      const placeholders = dbIds.map(() => '?').join(',');
      const stmt = db.prepareSync(`
        UPDATE payloads
        SET synced_at = ?
        WHERE id IN (${placeholders})
      `);
      stmt.executeSync([now, ...dbIds]);
    } catch (e) {
      console.error('[SqlitePayloadStore] markSyncedAndDelete failed:', e);
    }
  }

  async softDeletePayload(dbId: number): Promise<void> {
    try {
      const db = this.getDatabase();
      await db.runAsync('UPDATE payloads SET deleted_at = ? WHERE id = ?', [Date.now(), dbId]);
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
    if (dbIds.length === 0) {
      return { retriedCount: 0, quarantinedCount: 0 };
    }

    try {
      const db = this.getDatabase();
      const now = Date.now();
      let retriedCount = 0;
      let quarantinedCount = 0;

      for (const dbId of dbIds) {
        const incrementResult = await db.runAsync(`
          UPDATE payloads
          SET retry_count = COALESCE(retry_count, 0) + 1,
              last_error_code = ?,
              last_error_message = ?
          WHERE id = ?
            AND synced_at IS NULL
            AND deleted_at IS NULL
            AND quarantined_at IS NULL
        `, [options.errorCode ?? null, options.errorMessage ?? null, dbId]);
        const changedByRetry = Number((incrementResult as any)?.changes ?? 0);
        if (changedByRetry > 0) {
          retriedCount += 1;
        }

        const quarantineResult = await db.runAsync(`
          UPDATE payloads
          SET quarantined_at = ?,
              quarantine_reason = ?
          WHERE id = ?
            AND synced_at IS NULL
            AND deleted_at IS NULL
            AND quarantined_at IS NULL
            AND COALESCE(retry_count, 0) >= ?
        `, [now, options.quarantineReason, dbId, Math.max(1, options.maxRetryCount)]);
        const changedByQuarantine = Number((quarantineResult as any)?.changes ?? 0);
        if (changedByQuarantine > 0) {
          quarantinedCount += 1;
        }
      }

      return { retriedCount, quarantinedCount };
    } catch (e) {
      console.error('[SqlitePayloadStore] markRejectedAndMaybeQuarantine failed:', e);
      return { retriedCount: 0, quarantinedCount: 0 };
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

  async quarantinedCount(): Promise<number> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.COUNT_QUARANTINED);
      const result = stmt.executeSync<{ cnt: number }>();
      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows[0]?.cnt ?? 0;
    } catch {
      return 0;
    }
  }

  async loadSyncBackoffState(): Promise<SyncBackoffState | null> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.SELECT_SYNC_RUNTIME_STATE);
      const result = stmt.executeSync<{ value_text: string }>([SYNC_BACKOFF_STATE_KEY]);
      const rows = Array.isArray(result) ? result : Array.from(result);
      const raw = rows[0]?.value_text;
      if (!raw) return null;

      const parsed = JSON.parse(raw) as Partial<SyncBackoffState>;
      const consecutiveFailures = Number(parsed.consecutiveFailures);
      const nextAllowedSyncAt = Number(parsed.nextAllowedSyncAt);

      if (!Number.isFinite(consecutiveFailures) || !Number.isFinite(nextAllowedSyncAt)) {
        return null;
      }

      return {
        consecutiveFailures: Math.max(0, Math.floor(consecutiveFailures)),
        nextAllowedSyncAt: Math.max(0, Math.floor(nextAllowedSyncAt)),
      };
    } catch (e) {
      console.error('[SqlitePayloadStore] loadSyncBackoffState failed:', e);
      return null;
    }
  }

  async loadStoragePressureState(): Promise<StoragePressureState | null> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.SELECT_SYNC_RUNTIME_STATE);
      const result = stmt.executeSync<{ value_text: string }>([STORAGE_PRESSURE_STATE_KEY]);
      const rows = Array.isArray(result) ? result : Array.from(result);
      const raw = rows[0]?.value_text;
      if (!raw) return null;

      const parsed = JSON.parse(raw) as Partial<StoragePressureState>;
      const capBytes = Number(parsed.capBytes);
      const dbBytesBefore = Number(parsed.dbBytesBefore);
      const dbBytesAfter = Number(parsed.dbBytesAfter);
      const action = parsed.action;
      const affectedCount = Number(parsed.affectedCount);
      const unsyncedBefore = Number(parsed.unsyncedBefore);
      const unsyncedAfter = Number(parsed.unsyncedAfter);
      const lastAppliedAt = Number(parsed.lastAppliedAt);

      if (
        !Number.isFinite(capBytes) ||
        !Number.isFinite(dbBytesBefore) ||
        !Number.isFinite(dbBytesAfter) ||
        (action !== 'drop_oldest' && action !== 'quarantine_oldest') ||
        !Number.isFinite(affectedCount) ||
        !Number.isFinite(unsyncedBefore) ||
        !Number.isFinite(unsyncedAfter) ||
        !Number.isFinite(lastAppliedAt)
      ) {
        return null;
      }

      return {
        capBytes: Math.max(1, Math.floor(capBytes)),
        dbBytesBefore: Math.max(0, Math.floor(dbBytesBefore)),
        dbBytesAfter: Math.max(0, Math.floor(dbBytesAfter)),
        action,
        affectedCount: Math.max(0, Math.floor(affectedCount)),
        unsyncedBefore: Math.max(0, Math.floor(unsyncedBefore)),
        unsyncedAfter: Math.max(0, Math.floor(unsyncedAfter)),
        lastAppliedAt: Math.max(0, Math.floor(lastAppliedAt)),
      };
    } catch (e) {
      console.error('[SqlitePayloadStore] loadStoragePressureState failed:', e);
      return null;
    }
  }

  async saveSyncBackoffState(state: SyncBackoffState): Promise<void> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.UPSERT_SYNC_RUNTIME_STATE);
      stmt.executeSync([
        SYNC_BACKOFF_STATE_KEY,
        JSON.stringify({
          consecutiveFailures: Math.max(0, Math.floor(state.consecutiveFailures)),
          nextAllowedSyncAt: Math.max(0, Math.floor(state.nextAllowedSyncAt)),
        }),
        Date.now(),
      ]);
    } catch (e) {
      console.error('[SqlitePayloadStore] saveSyncBackoffState failed:', e);
    }
  }

  async clearSyncBackoffState(): Promise<void> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.DELETE_SYNC_RUNTIME_STATE);
      stmt.executeSync([SYNC_BACKOFF_STATE_KEY]);
    } catch (e) {
      console.error('[SqlitePayloadStore] clearSyncBackoffState failed:', e);
    }
  }

  async clearStoragePressureState(): Promise<void> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.DELETE_SYNC_RUNTIME_STATE);
      stmt.executeSync([STORAGE_PRESSURE_STATE_KEY]);
    } catch (e) {
      console.error('[SqlitePayloadStore] clearStoragePressureState failed:', e);
    }
  }

  getDbMaxSizeBytes(): number {
    const raw = process.env.EXPO_PUBLIC_SYNC_DB_MAX_SIZE_MB;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return DEFAULT_DB_MAX_SIZE_MB * 1024 * 1024;
    }
    return Math.max(8, Math.floor(parsed)) * 1024 * 1024;
  }

  getStoragePressurePolicy(): 'drop_oldest' | 'quarantine_oldest' {
    // Default to drop_oldest because it is the strongest protection for disk pressure.
    // quarantine_oldest keeps records for audit, but may reduce DB size more slowly.
    const policy = String(process.env.EXPO_PUBLIC_SYNC_STORAGE_PRESSURE_POLICY ?? 'drop_oldest')
      .trim()
      .toLowerCase();

    if (policy === 'quarantine_oldest') {
      return 'quarantine_oldest';
    }

    return 'drop_oldest';
  }

  async getDatabaseSizeBytes(): Promise<number> {
    try {
      const db = this.getDatabase();
      const pageCountStmt = db.prepareSync('PRAGMA page_count;');
      const pageSizeStmt = db.prepareSync('PRAGMA page_size;');
      const pageCountResult = pageCountStmt.executeSync<{ page_count: number }>();
      const pageSizeResult = pageSizeStmt.executeSync<{ page_size: number }>();
      const pageCountRows = Array.isArray(pageCountResult) ? pageCountResult : Array.from(pageCountResult);
      const pageSizeRows = Array.isArray(pageSizeResult) ? pageSizeResult : Array.from(pageSizeResult);
      const pageCount = Number(pageCountRows[0]?.page_count ?? 0);
      const pageSize = Number(pageSizeRows[0]?.page_size ?? 0);
      if (!Number.isFinite(pageCount) || !Number.isFinite(pageSize) || pageCount <= 0 || pageSize <= 0) {
        return 0;
      }
      return Math.floor(pageCount * pageSize);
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

  async recentDevices(limit: number = 5): Promise<{ deviceId: string; deviceName: string | null; lastSeen: number; samples: number }[]> {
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
    sinceMs?: number,
    untilMs?: number,
  ): Promise<(BoraclePayload & { db_id?: number })[]> {
    try {
      const db = this.getDatabase();
      const hasSince = Number.isFinite(sinceMs);
      const hasUntil = Number.isFinite(untilMs);
      const stmt = db.prepareSync(
        hasSince
          ? hasUntil
            ? `
              SELECT id, device_id, device_name, metric_type, payload_json, unit, timestamp, idempotency_key
              FROM payloads
              WHERE deleted_at IS NULL AND metric_type = ? AND timestamp >= ? AND timestamp < ?
              ORDER BY timestamp DESC
              LIMIT ?
            `
            : `
              SELECT id, device_id, device_name, metric_type, payload_json, unit, timestamp, idempotency_key
              FROM payloads
              WHERE deleted_at IS NULL AND metric_type = ? AND timestamp >= ?
              ORDER BY timestamp DESC
              LIMIT ?
            `
          : `
            SELECT id, device_id, device_name, metric_type, payload_json, unit, timestamp, idempotency_key
            FROM payloads
            WHERE deleted_at IS NULL AND metric_type = ?
            ORDER BY timestamp DESC
            LIMIT ?
          `
      );
      const result = hasSince
        ? hasUntil
          ? stmt.executeSync<{
              device_id: string;
              device_name: string | null;
              metric_type: string;
              payload_json: string;
              unit: string | null;
              timestamp: number;
              id?: number;
              idempotency_key?: string;
            }>([metricType, sinceMs as number, untilMs as number, limit])
          : stmt.executeSync<{
              device_id: string;
              device_name: string | null;
              metric_type: string;
              payload_json: string;
              unit: string | null;
              timestamp: number;
              id?: number;
              idempotency_key?: string;
            }>([metricType, sinceMs as number, limit])
        : stmt.executeSync<{
            device_id: string;
            device_name: string | null;
            metric_type: string;
            payload_json: string;
            unit: string | null;
            timestamp: number;
            id?: number;
            idempotency_key?: string;
          }>([metricType, limit]);

      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows.map((row) => ({
        db_id: row.id,
        device_id: row.device_id,
        device_name: row.device_name ?? 'Unknown',
        metric_type: row.metric_type as BoraclePayload['metric_type'],
        payload: JSON.parse(row.payload_json),
        unit: (row.unit ?? 'raw') as BoraclePayload['unit'],
        timestamp: row.timestamp,
        idempotency_key: row.idempotency_key,
      }));
    } catch {
      return [];
    }
  }

  // ─── Aggregation Queries for Chart (Spec: vitals_chart.md) ────────────────────
  // Downsample using SQL GROUP BY + AVG() directly in SQLite.
  // Avoids loading thousands of raw rows into memory on mobile.

  /**
   * Hourly aggregates — used for "Today" (24h) chart.
   * Each bucket = 1 hour. Returns AVG(payload.value).
   */
  async aggregateByHour(
    metricType: BoraclePayload['metric_type'],
    sinceMs: number,
    untilMs: number,
  ): Promise<SqliteAggregationRow[]> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(`
        SELECT
          (timestamp / 3600000) * 3600000   AS bucket,
          CASE
            WHEN metric_type IN ('STEP_COUNT','ACTIVE_ENERGY_BURNED','DISTANCE_WALKING_RUNNING','DISTANCE_CYCLING','FLIGHTS_CLIMBED','BASAL_ENERGY_BURNED','EXERCISE_TIME','CYCLING_POWER')
              THEN SUM(CAST(json_extract(payload_json, '$.value') AS REAL))
            ELSE AVG(CAST(json_extract(payload_json, '$.value') AS REAL))
          END AS avg_value,
          MIN(CAST(json_extract(payload_json, '$.value') AS REAL)) AS min_value,
          MAX(CAST(json_extract(payload_json, '$.value') AS REAL)) AS max_value,
          COUNT(*)                            AS point_count,
          AVG(CAST(json_extract(payload_json, '$.secondary_values.diastolic_mmHg') AS REAL))
                                               AS secondary_avg,
          (
            SELECT device_name
            FROM payloads p2
            WHERE p2.deleted_at IS NULL
              AND p2.metric_type = ?
              AND p2.timestamp >= ?
              AND p2.timestamp < ?
              AND (p2.timestamp / 3600000) * 3600000 = (payloads.timestamp / 3600000) * 3600000
            GROUP BY device_name
            ORDER BY COUNT(*) DESC
            LIMIT 1
          )                                   AS top_source
        FROM payloads
        WHERE deleted_at IS NULL
          AND metric_type = ?
          AND timestamp >= ?
          AND timestamp < ?
        GROUP BY (timestamp / 3600000)
        ORDER BY bucket ASC
      `);
      const result = stmt.executeSync<{
        bucket: number;
        avg_value: number | null;
        min_value: number | null;
        max_value: number | null;
        point_count: number;
        secondary_avg: number | null;
        top_source: string | null;
      }>([metricType, sinceMs, untilMs, metricType, sinceMs, untilMs]);

      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows.map((row) => ({
        bucket: row.bucket,
        avg: row.avg_value ?? null,
        min: row.min_value ?? null,
        max: row.max_value ?? null,
        count: row.point_count,
        topSource: row.top_source ?? 'UNKNOWN',
        secondary_avg: row.secondary_avg,
      }));
    } catch {
      return [];
    }
  }

  /**
   * Daily aggregates — used for "Week" (7d) chart.
   * Each bucket = 1 day. Returns AVG(payload.value).
   */
  async aggregateByDay(
    metricType: BoraclePayload['metric_type'],
    sinceMs: number,
    untilMs: number,
  ): Promise<SqliteAggregationRow[]> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(`
        SELECT
          (timestamp / 86400000) * 86400000  AS bucket,
          CASE
            WHEN metric_type IN ('STEP_COUNT','ACTIVE_ENERGY_BURNED','DISTANCE_WALKING_RUNNING','DISTANCE_CYCLING','FLIGHTS_CLIMBED','BASAL_ENERGY_BURNED','EXERCISE_TIME','CYCLING_POWER')
              THEN SUM(CAST(json_extract(payload_json, '$.value') AS REAL))
            ELSE AVG(CAST(json_extract(payload_json, '$.value') AS REAL))
          END AS avg_value,
          MIN(CAST(json_extract(payload_json, '$.value') AS REAL)) AS min_value,
          MAX(CAST(json_extract(payload_json, '$.value') AS REAL)) AS max_value,
          COUNT(*)                            AS point_count,
          AVG(CAST(json_extract(payload_json, '$.secondary_values.diastolic_mmHg') AS REAL))
                                               AS secondary_avg,
          (
            SELECT device_name
            FROM payloads p2
            WHERE p2.deleted_at IS NULL
              AND p2.metric_type = ?
              AND p2.timestamp >= ?
              AND p2.timestamp < ?
              AND (p2.timestamp / 86400000) * 86400000 = (payloads.timestamp / 86400000) * 86400000
            GROUP BY device_name
            ORDER BY COUNT(*) DESC
            LIMIT 1
          )                                   AS top_source
        FROM payloads
        WHERE deleted_at IS NULL
          AND metric_type = ?
          AND timestamp >= ?
          AND timestamp < ?
        GROUP BY (timestamp / 86400000)
        ORDER BY bucket ASC
      `);
      const result = stmt.executeSync<{
        bucket: number;
        avg_value: number | null;
        min_value: number | null;
        max_value: number | null;
        point_count: number;
        secondary_avg: number | null;
        top_source: string | null;
      }>([metricType, sinceMs, untilMs, metricType, sinceMs, untilMs]);

      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows.map((row) => ({
        bucket: row.bucket,
        avg: row.avg_value ?? null,
        min: row.min_value ?? null,
        max: row.max_value ?? null,
        count: row.point_count,
        topSource: row.top_source ?? 'UNKNOWN',
        secondary_avg: row.secondary_avg,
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
      const result = stmt.executeSync([cutoffTime]);
      const changes = (result as any)?.changes ?? 0;
      if (changes > 0) {
        console.info(`[SqlitePayloadStore] cleanupOldSynced: deleted ${changes} records older than ${olderThanDays} days`);
      }
    } catch (e) {
      console.error('[SqlitePayloadStore] cleanupOldSynced failed:', e);
    }
  }

  private async enforceDatabaseSizeCap(options: {
    capBytes: number;
    policy: 'drop_oldest' | 'quarantine_oldest';
  }): Promise<StoragePressureState | null> {
    try {
      const db = this.getDatabase();

      const countStmt = db.prepareSync(QUERIES.COUNT_UNSYNCED);
      const countBeforeResult = countStmt.executeSync<{ cnt: number }>();
      const countBeforeRows = Array.isArray(countBeforeResult) ? countBeforeResult : Array.from(countBeforeResult);
      const unsyncedBefore = Number(countBeforeRows[0]?.cnt ?? 0);

      const dbBytesBefore = await this.getDatabaseSizeBytes();
      if (dbBytesBefore <= options.capBytes) {
        return null;
      }

      // Apply policy in small chunks so we avoid long DB locks and keep UI responsive.
      // Each loop takes the oldest unsynced rows and either deletes or quarantines them
      // until the DB drops below the configured MB cap.
      let affectedCount = 0;
      let dbBytesAfter = dbBytesBefore;

      while (dbBytesAfter > options.capBytes) {
        const oldestIds = this.selectOldestUnsyncedIds(STORAGE_PRESSURE_BATCH_SIZE);
        if (oldestIds.length === 0) {
          break;
        }

        if (options.policy === 'quarantine_oldest') {
          // Quarantine path: preserve records for investigation, remove them from normal sync queue.
          affectedCount += this.quarantineByIds(oldestIds, STORAGE_PRESSURE_REASON);
        } else {
          // drop_oldest path: strongest pressure relief, physically removes oldest unsynced rows.
          const deleteStmt = db.prepareSync(QUERIES.DELETE_BY_IDS(oldestIds));
          const deleteResult = deleteStmt.executeSync(oldestIds);
          affectedCount += Number((deleteResult as any)?.changes ?? 0);
        }

        dbBytesAfter = await this.getDatabaseSizeBytes();
      }

      const countAfterResult = countStmt.executeSync<{ cnt: number }>();
      const countAfterRows = Array.isArray(countAfterResult) ? countAfterResult : Array.from(countAfterResult);
      const unsyncedAfter = Number(countAfterRows[0]?.cnt ?? 0);

      return {
        capBytes: options.capBytes,
        dbBytesBefore: Math.max(0, dbBytesBefore),
        dbBytesAfter: Math.max(0, dbBytesAfter),
        action: options.policy,
        affectedCount: Math.max(0, affectedCount),
        unsyncedBefore: Math.max(0, unsyncedBefore),
        unsyncedAfter: Math.max(0, unsyncedAfter),
        lastAppliedAt: Date.now(),
      };
    } catch (e) {
      console.error('[SqlitePayloadStore] enforceDatabaseSizeCap failed:', e);
      return null;
    }
  }

  private selectOldestUnsyncedIds(limit: number): number[] {
    // Oldest-first is deliberate: keep freshest data for next successful sync window.
    const db = this.getDatabase();
    const stmt = db.prepareSync(`
      SELECT id
      FROM payloads
      WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
      ORDER BY timestamp ASC
      LIMIT ?
    `);
    const result = stmt.executeSync<{ id: number }>([limit]);
    const rows = Array.isArray(result) ? result : Array.from(result);
    return rows
      .map((row) => Number(row.id))
      .filter((id) => Number.isFinite(id) && id > 0)
      .map((id) => Math.floor(id));
  }

  private quarantineByIds(ids: number[], reason: string): number {
    if (ids.length === 0) {
      return 0;
    }

    const db = this.getDatabase();
    const now = Date.now();
    const stmt = db.prepareSync(`
      UPDATE payloads
      SET quarantined_at = ?,
          quarantine_reason = ?,
          last_error_code = ?,
          last_error_message = ?
      WHERE id IN (${ids.map(() => '?').join(',')})
        AND synced_at IS NULL
        AND deleted_at IS NULL
        AND quarantined_at IS NULL
    `);

    const result = stmt.executeSync([
      now,
      reason,
      'STORAGE_PRESSURE',
      'Moved to quarantine due to DB max-size cap policy',
      ...ids,
    ]);
    return Number((result as any)?.changes ?? 0);
  }

  private async saveStoragePressureState(state: StoragePressureState): Promise<void> {
    try {
      const db = this.getDatabase();
      const stmt = db.prepareSync(QUERIES.UPSERT_SYNC_RUNTIME_STATE);
      stmt.executeSync([
        STORAGE_PRESSURE_STATE_KEY,
        JSON.stringify({
          capBytes: Math.max(1, Math.floor(state.capBytes)),
          dbBytesBefore: Math.max(0, Math.floor(state.dbBytesBefore)),
          dbBytesAfter: Math.max(0, Math.floor(state.dbBytesAfter)),
          action: state.action,
          affectedCount: Math.max(0, Math.floor(state.affectedCount)),
          unsyncedBefore: Math.max(0, Math.floor(state.unsyncedBefore)),
          unsyncedAfter: Math.max(0, Math.floor(state.unsyncedAfter)),
          lastAppliedAt: Math.max(0, Math.floor(state.lastAppliedAt)),
        }),
        Date.now(),
      ]);
    } catch (e) {
      console.error('[SqlitePayloadStore] saveStoragePressureState failed:', e);
    }
  }
}
