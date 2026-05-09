/**
 * ExpoSqliteService.ts
 *
 * Wrapper cho expo-sqlite với API tương thích NativeSqliteModule.
 * Cùng database file với native BLE module.
 *
 * Database: boracle.db (shared by both Expo JS and Native Kotlin)
 *
 * Usage:
 * ```typescript
 * import { expoSqliteService } from '@/services/ExpoSqliteService';
 *
 * // Batch insert
 * await expoSqliteService.batchInsert(payloads, userId);
 *
 * // Get unsynced
 * const records = await expoSqliteService.getUnsyncedPayloads(100, userId);
 *
 * // Mark synced
 * await expoSqliteService.markSynced([1, 2, 3]);
 * ```
 */

import * as SQLite from 'expo-sqlite';

export const DATABASE_NAME = 'boracle.db';

export interface PayloadRecord {
  id: number;
  device_id: string;
  device_name: string | null;
  metric_type: string;
  payload_json: string;
  unit: string | null;
  timestamp: number;
  user_id: string | null;
  retry_count: number;
}

export interface UnsyncedPayload {
  db_id: number;
  device_id: string;
  device_name: string;
  metric_type: string;
  payload_json: string;
  unit: string;
  timestamp: number;
  user_id: string;
}

export interface BleReading {
  id: number;
  device_id: string;
  type: string;
  value: number;
  timestamp: number;
  created_at: string;
  synced: number;
}

class ExpoSqliteService {
  private db: SQLite.SQLiteDatabase | null = null;
  private initPromise: Promise<void> | null = null;

  /**
   * Initialize database connection
   */
  async init(): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this.initInternal();
    return this.initPromise;
  }

  private async initInternal(): Promise<void> {
    try {
      this.db = await SQLite.openDatabaseSync(DATABASE_NAME);

      // Create tables if not exist
      await this.createTables();

      console.log('[ExpoSqliteService] Database initialized');
    } catch (e) {
      console.error('[ExpoSqliteService] Failed to init database:', e);
      throw e;
    }
  }

  private async createTables(): Promise<void> {
    if (!this.db) return;

    // Payloads table
    await this.db.execSync(`
      CREATE TABLE IF NOT EXISTS payloads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id TEXT NOT NULL,
        device_name TEXT,
        metric_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        unit TEXT,
        timestamp INTEGER NOT NULL,
        created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
        user_id TEXT,
        synced_at INTEGER,
        deleted_at INTEGER,
        retry_count INTEGER NOT NULL DEFAULT 0,
        quarantined_at INTEGER,
        quarantine_reason TEXT,
        last_error_code TEXT,
        last_error_message TEXT
      )
    `);

    // User profiles table
    await this.db.execSync(`
      CREATE TABLE IF NOT EXISTS user_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scope TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL,
        phone_number TEXT,
        avatar_uri TEXT,
        gender TEXT,
        date_of_birth TEXT,
        height REAL,
        weight REAL,
        goal TEXT,
        password_hash TEXT,
        role TEXT NOT NULL,
        last_sign_in_at INTEGER,
        updated_at INTEGER NOT NULL
      )
    `);

    // Sync runtime state table
    await this.db.execSync(`
      CREATE TABLE IF NOT EXISTS sync_runtime_state (
        key TEXT PRIMARY KEY,
        value_text TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);

    // Offline queue table
    await this.db.execSync(`
      CREATE TABLE IF NOT EXISTS offline_queue (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        data TEXT NOT NULL,
        timestamp REAL NOT NULL,
        retry_count INTEGER DEFAULT 0,
        max_retries INTEGER DEFAULT 5,
        status TEXT DEFAULT 'pending',
        last_error TEXT,
        created_at TEXT NOT NULL
      )
    `);

    // Sync conflicts table
    await this.db.execSync(`
      CREATE TABLE IF NOT EXISTS sync_conflicts (
        id TEXT PRIMARY KEY,
        local_data TEXT,
        local_timestamp REAL,
        local_version INTEGER,
        server_data TEXT,
        server_timestamp REAL,
        server_version INTEGER,
        status TEXT DEFAULT 'none',
        policy TEXT,
        resolved_at REAL,
        resolved_data TEXT
      )
    `);

    // Action logs table
    await this.db.execSync(`
      CREATE TABLE IF NOT EXISTS action_logs (
        id TEXT PRIMARY KEY,
        timestamp REAL NOT NULL,
        level TEXT NOT NULL,
        category TEXT NOT NULL,
        action TEXT NOT NULL,
        data TEXT,
        duration_ms INTEGER,
        error_message TEXT,
        session_id TEXT
      )
    `);

    // Create indexes (chạy sau khi tất cả bảng được tạo)
    await this.db.execSync(`
      CREATE INDEX IF NOT EXISTS idx_synced ON payloads(synced_at);
      CREATE INDEX IF NOT EXISTS idx_timestamp ON payloads(timestamp);
      CREATE INDEX IF NOT EXISTS idx_device ON payloads(device_id);
      CREATE INDEX IF NOT EXISTS idx_quarantined ON payloads(quarantined_at);
      CREATE INDEX IF NOT EXISTS idx_user_id ON payloads(user_id);
      CREATE INDEX IF NOT EXISTS idx_queue_status ON offline_queue(status);
      CREATE INDEX IF NOT EXISTS idx_queue_timestamp ON offline_queue(timestamp);
      CREATE INDEX IF NOT EXISTS idx_conflicts_status ON sync_conflicts(status);
      CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON action_logs(timestamp);
      CREATE INDEX IF NOT EXISTS idx_logs_level ON action_logs(level);
    `);

    // Ble readings table (for native BLE service) - phải tạo sau index để tránh lỗi
    await this.db.execSync(`
      CREATE TABLE IF NOT EXISTS ble_readings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id TEXT NOT NULL,
        type TEXT NOT NULL,
        value REAL NOT NULL,
        timestamp REAL NOT NULL,
        created_at TEXT NOT NULL,
        synced INTEGER DEFAULT 0
      )
    `);

    // Create indexes for ble_readings
    await this.db.execSync(`
      CREATE INDEX IF NOT EXISTS idx_ble_device ON ble_readings(device_id);
      CREATE INDEX IF NOT EXISTS idx_ble_synced ON ble_readings(synced);
      CREATE INDEX IF NOT EXISTS idx_ble_timestamp ON ble_readings(timestamp);
    `);

    // Local resolved points table (for downsampling)
    // UNIQUE constraint on (metric_key, timestamp) to prevent duplicates from re-sync
    await this.db.execSync(`
      CREATE TABLE IF NOT EXISTS local_resolved_points (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        metric_key TEXT NOT NULL,
        value REAL NOT NULL,
        source TEXT NOT NULL,
        note TEXT,
        confidence_score REAL NOT NULL DEFAULT 0,
        quality TEXT,
        resolution_reason TEXT,
        timestamp INTEGER NOT NULL,
        bucket INTEGER NOT NULL,
        created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
        UNIQUE(metric_key, timestamp)
      )
    `);

    // Create indexes for local_resolved_points
    await this.db.execSync(`
      CREATE INDEX IF NOT EXISTS idx_resolved_metric_ts ON local_resolved_points(metric_key, timestamp);
      CREATE INDEX IF NOT EXISTS idx_resolved_bucket ON local_resolved_points(metric_key, bucket);
    `);

    // Migration: Add UNIQUE constraint to prevent duplicates
    // For existing databases, recreate table and preserve data
    try {
      await this.db.execSync(`
        -- Create temp table with unique constraint
        CREATE TABLE IF NOT EXISTS local_resolved_points_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          metric_key TEXT NOT NULL,
          value REAL NOT NULL,
          source TEXT NOT NULL,
          note TEXT,
          confidence_score REAL NOT NULL DEFAULT 0,
          quality TEXT,
          resolution_reason TEXT,
          timestamp INTEGER NOT NULL,
          bucket INTEGER NOT NULL,
          created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
          UNIQUE(metric_key, timestamp)
        );
        
        -- Copy unique records from old table
        INSERT OR IGNORE INTO local_resolved_points_new 
          (id, metric_key, value, source, note, confidence_score, quality, resolution_reason, timestamp, bucket, created_at)
        SELECT id, metric_key, value, source, note, confidence_score, quality, resolution_reason, timestamp, bucket, created_at
        FROM local_resolved_points;
        
        -- Drop old table and rename new one
        DROP TABLE IF EXISTS local_resolved_points;
        ALTER TABLE local_resolved_points_new RENAME TO local_resolved_points;
        
        -- Recreate indexes
        CREATE INDEX IF NOT EXISTS idx_resolved_metric_ts ON local_resolved_points(metric_key, timestamp);
        CREATE INDEX IF NOT EXISTS idx_resolved_bucket ON local_resolved_points(metric_key, bucket);
      `);
      console.log('[ExpoSqliteService] Migration: Added UNIQUE constraint to local_resolved_points');
    } catch (e) {
      // Constraint might already exist or table doesn't exist, ignore
    }

    // Migration: Add note column if not exists (for existing databases)
    try {
      await this.db.execSync(`ALTER TABLE local_resolved_points ADD COLUMN note TEXT;`);
    } catch (e) {
      // Column might already exist, ignore
    }

    // ══════════════════════════════════════════════════════════════════════════════
    // MIGRATION v3: 3-Rank Resolution System
    // Adds resolution_rank, source_ids, and updated_at columns to local_resolved_points
    // ══════════════════════════════════════════════════════════════════════════════

    // Migration: Add resolution_rank column if not exists
    // Rank 1 = Local (BLE/HC/HK), Rank 2 = Server (BE), Rank 3 = Manual (User)
    try {
      await this.db.execSync(`
        ALTER TABLE local_resolved_points ADD COLUMN resolution_rank INTEGER NOT NULL DEFAULT 1;
      `);
      console.log('[ExpoSqliteService] Migration: Added resolution_rank column');
    } catch (e) {
      // Column might already exist, ignore
    }

    // Migration: Add source_ids column if not exists
    // JSON array of raw point IDs that contributed to this resolved point
    try {
      await this.db.execSync(`
        ALTER TABLE local_resolved_points ADD COLUMN source_ids TEXT;
      `);
      console.log('[ExpoSqliteService] Migration: Added source_ids column');
    } catch (e) {
      // Column might already exist, ignore
    }

    // Migration: Add updated_at column if not exists
    try {
      await this.db.execSync(`
        ALTER TABLE local_resolved_points ADD COLUMN updated_at INTEGER DEFAULT (strftime('%s', 'now') * 1000);
      `);
      console.log('[ExpoSqliteService] Migration: Added updated_at column');
    } catch (e) {
      // Column might already exist, ignore
    }

    // ══════════════════════════════════════════════════════════════════════════════
    // MIGRATION v4: health_analytics_source table for Compare Mode
    // Stores per-source aggregates to support source comparison in charts
    // ══════════════════════════════════════════════════════════════════════════════

    await this.db.execSync(`
      CREATE TABLE IF NOT EXISTS health_analytics_source (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        period_start INTEGER NOT NULL,
        period_type TEXT NOT NULL CHECK(period_type IN ('HOUR', 'DAY')),
        metric_type TEXT NOT NULL,
        source_id TEXT NOT NULL,
        avg_value REAL,
        min_value REAL,
        max_value REAL,
        count INTEGER DEFAULT 0,
        confidence_score REAL DEFAULT 0,
        quality TEXT,
        updated_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
        UNIQUE(period_start, period_type, metric_type, source_id)
      )
    `);

    // Create index for fast lookups
    await this.db.execSync(`
      CREATE INDEX IF NOT EXISTS idx_analytics_source_lookup
        ON health_analytics_source(metric_type, period_type, period_start, source_id);
      CREATE INDEX IF NOT EXISTS idx_analytics_source_period
        ON health_analytics_source(period_type, period_start);
    `);

    console.log('[ExpoSqliteService] Migration: Created health_analytics_source table');

    // Health analytics table (hourly/daily aggregates)
    await this.db.execSync(`
      CREATE TABLE IF NOT EXISTS health_analytics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        metric_key TEXT NOT NULL,
        period_type TEXT NOT NULL CHECK(period_type IN ('HOUR', 'DAY')),
        period_start INTEGER NOT NULL,
        avg_value REAL,
        min_value REAL,
        max_value REAL,
        count INTEGER DEFAULT 0,
        top_source TEXT,
        confidence_score REAL,
        quality TEXT,
        source_breakdown TEXT,
        updated_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
        UNIQUE(metric_key, period_type, period_start)
      )
    `);

    // Analytics downsample state table
    await this.db.execSync(`
      CREATE TABLE IF NOT EXISTS analytics_downsample_state (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        metric_key TEXT NOT NULL,
        period_type TEXT NOT NULL CHECK(period_type IN ('HOUR', 'DAY')),
        last_processed_ts INTEGER NOT NULL,
        processed_count INTEGER DEFAULT 0,
        status TEXT DEFAULT 'idle',
        updated_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
        UNIQUE(metric_key, period_type)
      )
    `);

    // Create indexes for health_analytics
    await this.db.execSync(`
      CREATE INDEX IF NOT EXISTS idx_analytics_lookup ON health_analytics(metric_key, period_type, period_start);
      CREATE INDEX IF NOT EXISTS idx_analytics_period ON health_analytics(period_type, period_start);
      CREATE INDEX IF NOT EXISTS idx_analytics_metric_period ON health_analytics(metric_key, period_start);
    `);
  }

  /**
   * Get database instance
   */
  getDatabase(): SQLite.SQLiteDatabase | null {
    return this.db;
  }

  /**
   * Check if database is ready
   */
  isReady(): boolean {
    return this.db !== null;
  }

  /**
   * Batch insert payloads with transaction for atomicity and performance
   */
  async batchInsert(
    payloads: Array<{
      device_id: string;
      device_name?: string;
      metric_type: string;
      payload: object;
      unit?: string;
      timestamp: number;
    }>,
    userId: string
  ): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    // Use transaction for atomic insert and better performance
    await this.db!.execSync('BEGIN TRANSACTION');

    try {
      let count = 0;

      for (const p of payloads) {
        await this.db!.runSync(
          `INSERT INTO payloads (device_id, device_name, metric_type, payload_json, unit, timestamp, user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            p.device_id,
            p.device_name || null,
            p.metric_type,
            JSON.stringify(p.payload),
            p.unit || null,
            p.timestamp,
            userId || null,
          ]
        );
        count++;
      }

      await this.db!.execSync('COMMIT');
      return count;
    } catch (err) {
      // Rollback on error
      await this.db!.execSync('ROLLBACK');
      console.error('[ExpoSqliteService] batchInsert failed, rolled back:', err);
      throw err;
    }
  }

  /**
   * Insert BLE payloads (alias for batchInsert)
   */
  async insertBlePayloads(
    payloads: Array<{
      device_id: string;
      device_name?: string;
      metric_type: string;
      payload: object;
      unit?: string;
      timestamp: number;
    }>,
    userId?: string
  ): Promise<number> {
    return this.batchInsert(payloads, userId || '');
  }

  /**
   * Get unsynced payloads
   */
  async getUnsyncedPayloads(
    limit: number = 100,
    userId?: string
  ): Promise<UnsyncedPayload[]> {
    if (!this.db) {
      await this.init();
    }

    let query: string;
    let params: any[];

    if (userId) {
      query = `
        SELECT id as db_id, device_id, COALESCE(device_name, '') as device_name,
               metric_type, payload_json, COALESCE(unit, '') as unit,
               timestamp, COALESCE(user_id, '') as user_id
        FROM payloads
        WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
          AND (user_id IS NULL OR user_id = ?)
        ORDER BY timestamp ASC
        LIMIT ?
      `;
      params = [userId, limit];
    } else {
      query = `
        SELECT id as db_id, device_id, COALESCE(device_name, '') as device_name,
               metric_type, payload_json, COALESCE(unit, '') as unit,
               timestamp, COALESCE(user_id, '') as user_id
        FROM payloads
        WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
          AND user_id IS NULL
        ORDER BY timestamp ASC
        LIMIT ?
      `;
      params = [limit];
    }

    const rows = await this.db!.getAllSync<UnsyncedPayload>(query, params);
    return rows;
  }

  /**
   * Mark payloads as synced (transactional)
   */
  async markSynced(dbIds: number[]): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    if (dbIds.length === 0) return 0;

    await this.db!.execSync('BEGIN TRANSACTION');

    try {
      const now = Date.now();
      const placeholders = dbIds.map(() => '?').join(',');

      await this.db!.runSync(
        `UPDATE payloads SET synced_at = ? WHERE id IN (${placeholders})`,
        [now, ...dbIds]
      );

      await this.db!.execSync('COMMIT');
      return dbIds.length;
    } catch (err) {
      await this.db!.execSync('ROLLBACK');
      console.error('[ExpoSqliteService] markSynced failed:', err);
      throw err;
    }
  }

  /**
   * Get unsynced count
   */
  async getUnsyncedCount(userId?: string): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    let query: string;
    let params: any[];

    if (userId) {
      query = `
        SELECT COUNT(*) as cnt FROM payloads
        WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
          AND (user_id IS NULL OR user_id = ?)
      `;
      params = [userId];
    } else {
      query = `
        SELECT COUNT(*) as cnt FROM payloads
        WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
          AND user_id IS NULL
      `;
      params = [];
    }

    const result = await this.db!.getFirstSync<{ cnt: number }>(query, params);
    return result?.cnt ?? 0;
  }

  /**
   * Cleanup old synced records
   */
  async cleanupSynced(daysOld: number = 7): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    const cutoff = Date.now() - daysOld * 24 * 60 * 60 * 1000;

    const result = await this.db!.runSync(
      `DELETE FROM payloads WHERE synced_at IS NOT NULL AND synced_at < ?`,
      [cutoff]
    );

    return result.changes;
  }

  /**
   * Delete all records for a device
   */
  async deleteByDeviceId(deviceId: string): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    const result = await this.db!.runSync(
      `DELETE FROM payloads WHERE device_id = ?`,
      [deviceId]
    );

    return result.changes;
  }

  /**
   * Execute raw SQL
   */
  async executeSql(sql: string, params: any[] = []): Promise<any> {
    if (!this.db) {
      await this.init();
    }

    try {
      const upperSql = sql.trim().toUpperCase();

      // Check if it's a SELECT query
      if (upperSql.startsWith('SELECT')) {
        const rows = await this.db!.getAllSync(sql, params);
        return rows;
      }

      // For INSERT, UPDATE, DELETE - use runSync
      if (upperSql.startsWith('INSERT') || upperSql.startsWith('UPDATE') || upperSql.startsWith('DELETE')) {
        const result = await this.db!.runSync(sql, params);
        return result.changes;
      }

      // Fallback - try execSync for other statements
      await this.db!.execSync(sql);
      return { changes: 0 };
    } catch (e) {
      console.error('[ExpoSqliteService] executeSql failed:', e);
      throw e;
    }
  }

  /**
   * Check database exists
   */
  async databaseExists(): Promise<boolean> {
    try {
      await this.init();
      return this.db !== null;
    } catch (e) {
      return false;
    }
  }

  /**
   * Get payloads since timestamp
   */
  async getPayloadsSince(
    sinceTimestamp: number,
    limit: number = 1000,
    userId?: string
  ): Promise<PayloadRecord[]> {
    if (!this.db) {
      await this.init();
    }

    let query: string;
    let params: any[];

    if (userId) {
      query = `
        SELECT * FROM payloads
        WHERE timestamp >= ? AND deleted_at IS NULL
          AND (user_id IS NULL OR user_id = ?)
        ORDER BY timestamp ASC
        LIMIT ?
      `;
      params = [sinceTimestamp, userId, limit];
    } else {
      query = `
        SELECT * FROM payloads
        WHERE timestamp >= ? AND deleted_at IS NULL
          AND user_id IS NULL
        ORDER BY timestamp ASC
        LIMIT ?
      `;
      params = [sinceTimestamp, limit];
    }

    return await this.db!.getAllSync<PayloadRecord>(query, params);
  }

  /**
   * Delete old synced records
   */
  async deleteOldSynced(daysOld: number = 30): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    const cutoff = Date.now() - daysOld * 24 * 60 * 60 * 1000;

    const result = await this.db!.runSync(
      `DELETE FROM payloads WHERE synced_at IS NOT NULL AND synced_at < ?`,
      [cutoff]
    );

    return result.changes;
  }

  // ─── BLE Readings Methods (from Native BLE Service) ─────────────────────────────

  /**
   * Get BLE readings since timestamp
   */
  async getBleReadingsSince(sinceTimestamp: number, limit: number = 1000): Promise<BleReading[]> {
    if (!this.db) {
      await this.init();
    }

    const rows = await this.db!.getAllSync<BleReading>(
      `SELECT * FROM ble_readings WHERE timestamp >= ? ORDER BY timestamp ASC LIMIT ?`,
      [sinceTimestamp, limit]
    );
    return rows;
  }

  /**
   * Get unsynced BLE readings
   */
  async getUnsyncedBleReadings(limit: number = 100): Promise<BleReading[]> {
    if (!this.db) {
      await this.init();
    }

    const rows = await this.db!.getAllSync<BleReading>(
      `SELECT * FROM ble_readings WHERE synced = 0 ORDER BY timestamp ASC LIMIT ?`,
      [limit]
    );
    return rows;
  }

  /**
   * Mark BLE readings as synced
   */
  async markBleReadingsSynced(ids: number[]): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    if (ids.length === 0) return 0;

    const placeholders = ids.map(() => '?').join(',');
    const result = await this.db!.runSync(
      `UPDATE ble_readings SET synced = 1 WHERE id IN (${placeholders})`,
      ids
    );

    return result.changes;
  }

  /**
   * Get BLE readings count
   */
  async getBleReadingCount(): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    const result = await this.db!.getFirstSync<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM ble_readings`
    );
    return result?.cnt ?? 0;
  }

  /**
   * Get unsynced BLE readings count
   */
  async getUnsyncedBleReadingsCount(): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    const result = await this.db!.getFirstSync<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM ble_readings WHERE synced = 0`
    );
    return result?.cnt ?? 0;
  }

  /**
   * Delete old BLE readings
   */
  async deleteOldBleReadings(daysOld: number = 7, onlySynced: boolean = true): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    const cutoff = Date.now() - daysOld * 24 * 60 * 60 * 1000;
    let sql = `DELETE FROM ble_readings WHERE timestamp < ?`;
    if (onlySynced) {
      sql += ` AND synced = 1`;
    }

    const result = await this.db!.runSync(sql, [cutoff]);

    return result.changes;
  }

  /**
   * Clear all BLE payloads (including quarantined)
   */
  async clearUnsyncedBlePayloads(): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    // Clear ALL BLE payloads - both unsynced AND quarantined
    // Match device_id that don't start with healthconnect: or healthkit:
    const result = await this.db!.runSync(
      `DELETE FROM payloads WHERE device_id NOT LIKE 'healthconnect:%' AND device_id NOT LIKE 'healthkit:%'`
    );

    console.log(`[ExpoSqliteService] Cleared ${result.changes} BLE payloads`);
    return result.changes;
  }

  /**
   * Force clear ALL payloads (emergency reset)
   */
  async clearAllPayloads(): Promise<number> {
    if (!this.db) {
      await this.init();
    }

    const result = await this.db!.runSync(`DELETE FROM payloads`);
    console.log(`[ExpoSqliteService] Cleared ALL ${result.changes} payloads`);
    return result.changes;
  }

  /**
   * Clear all data from tables (preserve schema)
   */
  async nukeDatabase(): Promise<void> {
    if (!this.db) {
      await this.init();
    }

    await this.db!.execSync(`DELETE FROM payloads`);
    await this.db!.execSync(`DELETE FROM ble_readings`);
    await this.db!.execSync(`DELETE FROM resolved_devices`);
    await this.db!.execSync(`DELETE FROM sync_state`);
    
    // Trigger UI refresh by emitting an event
    try {
      const { metricEventEmitter } = await import('@/shared/events/MetricEventEmitter');
      metricEventEmitter.emitPipelineStage('QUEUED', {
        recordsCount: 0,
        message: 'Database nuked - 0 records pending',
      });
    } catch (e) {
      console.log('[ExpoSqliteService] Could not trigger refresh:', e);
    }
    
    console.log(`[ExpoSqliteService] All tables cleared`);
  }
}

export const expoSqliteService = new ExpoSqliteService();

export default expoSqliteService;
