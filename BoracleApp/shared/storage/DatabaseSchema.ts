/**
 * SQLite schema definitions for Boracle payload storage.
 * Centralized schema for versioning, migration, and clarity.
 */

export const DATABASE_NAME = 'BoraclePayloads.db';
export const DATABASE_VERSION = 2; // Incremented for new tables

export const PAYLOADS_TABLE = 'payloads';
export const USER_PROFILES_TABLE = 'user_profiles';
export const SYNC_RUNTIME_STATE_TABLE = 'sync_runtime_state';

// ─── NEW TABLES FOR SYSTEM SERVICES ────────────────────────────────────────────
export const OFFLINE_QUEUE_TABLE = 'offline_queue';
export const SYNC_CONFLICTS_TABLE = 'sync_conflicts';
export const ACTION_LOGS_TABLE = 'action_logs';

// ─── HEALTH ANALYTICS TABLES FOR DOWNSAMPLING ─────────────────────────────────
export const HEALTH_ANALYTICS_TABLE = 'health_analytics';
export const ANALYTICS_DOWNSAMPLE_STATE_TABLE = 'analytics_downsample_state';

// Health Analytics Table - Lưu tóm tắt theo giờ và ngày
// period_type: 'HOUR' (giữ 90 ngày) | 'DAY' (giữ vĩnh viễn)
export const CREATE_HEALTH_ANALYTICS_TABLE = `
  CREATE TABLE IF NOT EXISTS ${HEALTH_ANALYTICS_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    metric_key TEXT NOT NULL,
    period_type TEXT NOT NULL CHECK(period_type IN ('HOUR', 'DAY')),
    period_start INTEGER NOT NULL,           -- Unix ms timestamp của period (truncated)
    avg_value REAL,
    min_value REAL,
    max_value REAL,
    count INTEGER DEFAULT 0,
    top_source TEXT,
    confidence_score REAL DEFAULT 0,
    quality TEXT,
    source_breakdown TEXT,                  -- JSON: {"POLAR": {avg, count}, "HEALTH_KIT": {...}}
    created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
    updated_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
    UNIQUE(metric_key, period_type, period_start)
  )
`;

// Downsampling State Table - Track tiến trình downsampling
export const CREATE_ANALYTICS_DOWNSAMPLE_STATE_TABLE = `
  CREATE TABLE IF NOT EXISTS ${ANALYTICS_DOWNSAMPLE_STATE_TABLE} (
    metric_key TEXT NOT NULL,
    period_type TEXT NOT NULL CHECK(period_type IN ('HOUR', 'DAY')),
    last_processed_ts INTEGER NOT NULL,      -- Timestamp cuối đã xử lý
    processed_count INTEGER DEFAULT 0,       -- Tổng số records đã xử lý
    status TEXT DEFAULT 'idle',              -- 'idle' | 'running' | 'error'
    error_message TEXT,
    updated_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
    PRIMARY KEY (metric_key, period_type)
  )
`;

export const CREATE_PAYLOADS_TABLE = `
  CREATE TABLE IF NOT EXISTS ${PAYLOADS_TABLE} (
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
`;

export const CREATE_USER_PROFILES_TABLE = `
  CREATE TABLE IF NOT EXISTS ${USER_PROFILES_TABLE} (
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
`;

export const CREATE_SYNC_RUNTIME_STATE_TABLE = `
  CREATE TABLE IF NOT EXISTS ${SYNC_RUNTIME_STATE_TABLE} (
    key TEXT PRIMARY KEY,
    value_text TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )
`;

// ─── NEW TABLES FOR SYSTEM SERVICES ────────────────────────────────────────────

export const CREATE_OFFLINE_QUEUE_TABLE = `
  CREATE TABLE IF NOT EXISTS ${OFFLINE_QUEUE_TABLE} (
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
`;

export const CREATE_SYNC_CONFLICTS_TABLE = `
  CREATE TABLE IF NOT EXISTS ${SYNC_CONFLICTS_TABLE} (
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
`;

export const CREATE_ACTION_LOGS_TABLE = `
  CREATE TABLE IF NOT EXISTS ${ACTION_LOGS_TABLE} (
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
`;

export const CREATE_INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_synced ON ${PAYLOADS_TABLE}(synced_at)`,
  `CREATE INDEX IF NOT EXISTS idx_timestamp ON ${PAYLOADS_TABLE}(timestamp)`,
  `CREATE INDEX IF NOT EXISTS idx_device ON ${PAYLOADS_TABLE}(device_id)`,
  `CREATE INDEX IF NOT EXISTS idx_quarantined ON ${PAYLOADS_TABLE}(quarantined_at)`,
  `CREATE INDEX IF NOT EXISTS idx_user_id ON ${PAYLOADS_TABLE}(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_user_synced ON ${PAYLOADS_TABLE}(user_id, synced_at)`,
  `CREATE INDEX IF NOT EXISTS idx_user_device ON ${PAYLOADS_TABLE}(user_id, device_id)`,
  `CREATE INDEX IF NOT EXISTS idx_user_profiles_scope ON ${USER_PROFILES_TABLE}(scope)`,
  // ─── NEW INDEXES FOR SYSTEM SERVICES ─────────────────────────────────────────
  `CREATE INDEX IF NOT EXISTS idx_queue_status ON ${OFFLINE_QUEUE_TABLE}(status)`,
  `CREATE INDEX IF NOT EXISTS idx_queue_timestamp ON ${OFFLINE_QUEUE_TABLE}(timestamp)`,
  `CREATE INDEX IF NOT EXISTS idx_conflicts_status ON ${SYNC_CONFLICTS_TABLE}(status)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON ${ACTION_LOGS_TABLE}(timestamp)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_level ON ${ACTION_LOGS_TABLE}(level)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_session ON ${ACTION_LOGS_TABLE}(session_id)`,
  // ─── HEALTH ANALYTICS INDEXES (for fast downsampling queries) ─────────────────
  `CREATE INDEX IF NOT EXISTS idx_analytics_lookup ON ${HEALTH_ANALYTICS_TABLE}(metric_key, period_type, period_start)`,
  `CREATE INDEX IF NOT EXISTS idx_analytics_period ON ${HEALTH_ANALYTICS_TABLE}(period_type, period_start)`,
  `CREATE INDEX IF NOT EXISTS idx_analytics_metric_period ON ${HEALTH_ANALYTICS_TABLE}(metric_key, period_start)`,
  // ─── DOWNSAMPLE STATE INDEXES ─────────────────────────────────────────────────
  `CREATE INDEX IF NOT EXISTS idx_downsample_state ON ${ANALYTICS_DOWNSAMPLE_STATE_TABLE}(metric_key, period_type)`,
];

// Query constants
export const QUERIES = {
  INSERT_PAYLOAD: `
    INSERT INTO ${PAYLOADS_TABLE} (device_id, device_name, metric_type, payload_json, unit, timestamp, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `,

  SELECT_UNSYNCED: `
    SELECT id, device_id, device_name, metric_type, payload_json, unit, timestamp, retry_count, idempotency_key
    FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
      AND (user_id IS NULL OR user_id = ?)
    ORDER BY timestamp ASC
    LIMIT ?
  `,

  SELECT_UNSYNCED_NO_USER: `
    SELECT id, device_id, device_name, metric_type, payload_json, unit, timestamp, retry_count
    FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
      AND user_id IS NULL
    ORDER BY timestamp ASC
    LIMIT ?
  `,

  SELECT_UNSYNCED_ALL: `
    SELECT id, device_id, device_name, metric_type, payload_json, unit, timestamp, retry_count
    FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
    ORDER BY timestamp ASC
    LIMIT ?
  `,

  DELETE_BY_IDS: (ids: number[]) => `
    DELETE FROM ${PAYLOADS_TABLE} WHERE id IN (${ids.map(() => '?').join(',')})
  `,

  COUNT_UNSYNCED: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
      AND (user_id IS NULL OR user_id = ?)
  `,

  COUNT_UNSYNCED_NO_USER: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
      AND user_id IS NULL
  `,

  COUNT_UNSYNCED_ALL: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
  `,

  DELETE_OLDEST_UNSYNCED_LIMIT: `
    DELETE FROM ${PAYLOADS_TABLE}
    WHERE id IN (
      SELECT id
      FROM ${PAYLOADS_TABLE}
      WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
        AND (user_id IS NULL OR user_id = ?)
      ORDER BY timestamp ASC
      LIMIT ?
    )
  `,

  DELETE_OLDEST_UNSYNCED_LIMIT_NO_USER: `
    DELETE FROM ${PAYLOADS_TABLE}
    WHERE id IN (
      SELECT id
      FROM ${PAYLOADS_TABLE}
      WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
        AND user_id IS NULL
      ORDER BY timestamp ASC
      LIMIT ?
    )
  `,

  COUNT_QUARANTINED: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE quarantined_at IS NOT NULL AND deleted_at IS NULL
  `,

  COUNT_DISTINCT_DEVICES: `
    SELECT COUNT(DISTINCT device_id) as cnt FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL
      AND (user_id IS NULL OR user_id = ?)
  `,

  COUNT_DISTINCT_DEVICES_NO_USER: `
    SELECT COUNT(DISTINCT device_id) as cnt FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL AND user_id IS NULL
  `,

  COUNT_DISTINCT_DEVICES_ALL: `
    SELECT COUNT(DISTINCT device_id) as cnt FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL
  `,

  COUNT_BY_TIMESTAMP_RANGE: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL AND timestamp >= ? AND timestamp < ?
      AND (user_id IS NULL OR user_id = ?)
  `,

  COUNT_BY_TIMESTAMP_RANGE_NO_USER: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL AND timestamp >= ? AND timestamp < ?
      AND user_id IS NULL
  `,

  COUNT_BY_TIMESTAMP_RANGE_ALL: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL AND timestamp >= ? AND timestamp < ?
  `,

  SELECT_LATEST_TIMESTAMP: `
    SELECT MAX(timestamp) as latest FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL
      AND (user_id IS NULL OR user_id = ?)
  `,

  SELECT_LATEST_TIMESTAMP_NO_USER: `
    SELECT MAX(timestamp) as latest FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL AND user_id IS NULL
  `,

  SELECT_LATEST_TIMESTAMP_ALL: `
    SELECT MAX(timestamp) as latest FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL
  `,

  COUNT_ALL_PAYLOADS: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL
      AND (user_id IS NULL OR user_id = ?)
  `,

  COUNT_ALL_PAYLOADS_NO_USER: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL AND user_id IS NULL
  `,

  COUNT_ALL_PAYLOADS_ALL: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL
  `,

  SELECT_RECENT_DEVICES: `
    SELECT
      device_id,
      MAX(device_name) as device_name,
      MAX(timestamp) as last_seen,
      COUNT(*) as samples
    FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL
      AND (user_id IS NULL OR user_id = ?)
    GROUP BY device_id
    ORDER BY last_seen DESC
    LIMIT ?
  `,

  SELECT_RECENT_DEVICES_NO_USER: `
    SELECT
      device_id,
      MAX(device_name) as device_name,
      MAX(timestamp) as last_seen,
      COUNT(*) as samples
    FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL AND user_id IS NULL
    GROUP BY device_id
    ORDER BY last_seen DESC
    LIMIT ?
  `,

  SELECT_RECENT_DEVICES_ALL: `
    SELECT
      device_id,
      MAX(device_name) as device_name,
      MAX(timestamp) as last_seen,
      COUNT(*) as samples
    FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL
    GROUP BY device_id
    ORDER BY last_seen DESC
    LIMIT ?
  `,

  DELETE_ALL_PAYLOADS: `
    DELETE FROM ${PAYLOADS_TABLE}
  `,

  UPSERT_USER_PROFILE: `
    INSERT INTO ${USER_PROFILES_TABLE} (
      scope,
      full_name,
      email,
      phone_number,
      avatar_uri,
      gender,
      date_of_birth,
      height,
      weight,
      goal,
      password_hash,
      role,
      last_sign_in_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(scope) DO UPDATE SET
      full_name = excluded.full_name,
      email = excluded.email,
      phone_number = excluded.phone_number,
      avatar_uri = excluded.avatar_uri,
      gender = excluded.gender,
      date_of_birth = excluded.date_of_birth,
      height = excluded.height,
      weight = excluded.weight,
      goal = excluded.goal,
      password_hash = excluded.password_hash,
      role = excluded.role,
      last_sign_in_at = excluded.last_sign_in_at,
      updated_at = excluded.updated_at
  `,

  SELECT_USER_PROFILE_BY_SCOPE: `
    SELECT full_name, email, phone_number, avatar_uri, gender, date_of_birth, height, weight, goal, password_hash, role, last_sign_in_at
    FROM ${USER_PROFILES_TABLE}
    WHERE scope = ?
    LIMIT 1
  `,

  DELETE_USER_PROFILE_BY_SCOPE: `
    DELETE FROM ${USER_PROFILES_TABLE}
    WHERE scope = ?
  `,

  DELETE_OLD_SYNCED: `
    DELETE FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NOT NULL AND synced_at < ?
  `,

  UPSERT_SYNC_RUNTIME_STATE: `
    INSERT INTO ${SYNC_RUNTIME_STATE_TABLE} (key, value_text, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_text = excluded.value_text,
      updated_at = excluded.updated_at
  `,

  SELECT_SYNC_RUNTIME_STATE: `
    SELECT value_text
    FROM ${SYNC_RUNTIME_STATE_TABLE}
    WHERE key = ?
    LIMIT 1
  `,

  DELETE_SYNC_RUNTIME_STATE: `
    DELETE FROM ${SYNC_RUNTIME_STATE_TABLE}
    WHERE key = ?
  `,

  // User data isolation queries
  UPDATE_PAYLOAD_USER_ID: `
    UPDATE ${PAYLOADS_TABLE}
    SET user_id = ?
    WHERE id IN (
      SELECT id FROM ${PAYLOADS_TABLE}
      WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
        AND (user_id IS NULL OR user_id = ?)
      LIMIT ?
    )
  `,

  SELECT_UNSYNCED_COUNT_BY_USER: `
    SELECT user_id, COUNT(*) as cnt
    FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
      AND user_id IS NOT NULL
    GROUP BY user_id
  `,

  SELECT_UNSYNCED_COUNT_NO_USER: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NULL AND deleted_at IS NULL AND quarantined_at IS NULL
      AND user_id IS NULL
  `,

  // Delete all payloads for a specific device
  DELETE_BY_DEVICE_ID: `
    DELETE FROM ${PAYLOADS_TABLE}
    WHERE device_id = ?
  `,

  // ─── Offline Queue Queries ────────────────────────────────────────────────────
  INSERT_OFFLINE_QUEUE: `
    INSERT INTO ${OFFLINE_QUEUE_TABLE} (id, type, data, timestamp, retry_count, max_retries, status, created_at)
    VALUES (?, ?, ?, ?, 0, ?, 'pending', ?)
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      retry_count = excluded.retry_count
  `,

  SELECT_PENDING_OFFLINE_QUEUE: `
    SELECT id, type, data, timestamp, retry_count, max_retries, status, last_error, created_at
    FROM ${OFFLINE_QUEUE_TABLE}
    WHERE status IN ('pending', 'failed')
    ORDER BY timestamp ASC
    LIMIT ?
  `,

  UPDATE_OFFLINE_QUEUE_STATUS: `
    UPDATE ${OFFLINE_QUEUE_TABLE}
    SET status = ?, last_error = ?, retry_count = retry_count + 1
    WHERE id = ?
  `,

  DELETE_OFFLINE_QUEUE_ITEM: `
    DELETE FROM ${OFFLINE_QUEUE_TABLE}
    WHERE id = ?
  `,

  DELETE_COMPLETED_OFFLINE_QUEUE: `
    DELETE FROM ${OFFLINE_QUEUE_TABLE}
    WHERE status = 'completed'
  `,

  COUNT_OFFLINE_QUEUE_BY_STATUS: `
    SELECT status, COUNT(*) as cnt
    FROM ${OFFLINE_QUEUE_TABLE}
    GROUP BY status
  `,

  // ─── Sync Conflicts Queries ───────────────────────────────────────────────────
  INSERT_SYNC_CONFLICT: `
    INSERT INTO ${SYNC_CONFLICTS_TABLE} (
      id, local_data, local_timestamp, local_version,
      server_data, server_timestamp, server_version,
      status, policy
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, 'conflict', ?)
    ON CONFLICT(id) DO UPDATE SET
      server_data = excluded.server_data,
      server_timestamp = excluded.server_timestamp,
      server_version = excluded.server_version,
      status = 'conflict'
  `,

  SELECT_PENDING_CONFLICTS: `
    SELECT * FROM ${SYNC_CONFLICTS_TABLE}
    WHERE status = 'conflict'
  `,

  UPDATE_CONFLICT_RESOLUTION: `
    UPDATE ${SYNC_CONFLICTS_TABLE}
    SET status = 'resolved', resolved_at = ?, resolved_data = ?
    WHERE id = ?
  `,

  DELETE_OLD_RESOLVED_CONFLICTS: `
    DELETE FROM ${SYNC_CONFLICTS_TABLE}
    WHERE status = 'resolved' AND resolved_at < ?
  `,

  // ─── Action Logs Queries ──────────────────────────────────────────────────────
  INSERT_ACTION_LOG: `
    INSERT INTO ${ACTION_LOGS_TABLE} (id, timestamp, level, category, action, data, duration_ms, error_message, session_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,

  SELECT_RECENT_ACTION_LOGS: `
    SELECT * FROM ${ACTION_LOGS_TABLE}
    ORDER BY timestamp DESC
    LIMIT ?
  `,

  SELECT_ACTION_LOGS_BY_LEVEL: `
    SELECT * FROM ${ACTION_LOGS_TABLE}
    WHERE level = ?
    ORDER BY timestamp DESC
    LIMIT ?
  `,

  SELECT_ACTION_LOGS_BY_CATEGORY: `
    SELECT * FROM ${ACTION_LOGS_TABLE}
    WHERE category = ?
    ORDER BY timestamp DESC
    LIMIT ?
  `,

  SELECT_ERROR_LOGS: `
    SELECT * FROM ${ACTION_LOGS_TABLE}
    WHERE level IN ('error', 'critical')
    ORDER BY timestamp DESC
    LIMIT ?
  `,

  DELETE_OLD_ACTION_LOGS: `
    DELETE FROM ${ACTION_LOGS_TABLE}
    WHERE timestamp < ?
  `,

  COUNT_ACTION_LOGS_BY_LEVEL: `
    SELECT level, COUNT(*) as cnt
    FROM ${ACTION_LOGS_TABLE}
    GROUP BY level
  `,

  // ─── Health Analytics / Downsampling Queries ───────────────────────────────────

  // Insert or update health analytics (upsert)
  UPSERT_HEALTH_ANALYTICS: `
    INSERT INTO ${HEALTH_ANALYTICS_TABLE} (
      metric_key, period_type, period_start, avg_value, min_value, max_value,
      count, top_source, confidence_score, quality, source_breakdown, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(metric_key, period_type, period_start) DO UPDATE SET
      avg_value = excluded.avg_value,
      min_value = excluded.min_value,
      max_value = excluded.max_value,
      count = excluded.count,
      top_source = excluded.top_source,
      confidence_score = excluded.confidence_score,
      quality = excluded.quality,
      source_breakdown = excluded.source_breakdown,
      updated_at = excluded.updated_at
  `,

  // Select analytics for a metric and time range (fast indexed query)
  SELECT_HEALTH_ANALYTICS_RANGE: `
    SELECT metric_key, period_type, period_start, avg_value, min_value, max_value,
           count, top_source, confidence_score, quality, source_breakdown
    FROM ${HEALTH_ANALYTICS_TABLE}
    WHERE metric_key = ?
      AND period_type = ?
      AND period_start >= ?
      AND period_start < ?
    ORDER BY period_start ASC
  `,

  // Select analytics for multiple metrics (batch query)
  SELECT_HEALTH_ANALYTICS_BATCH: `
    SELECT metric_key, period_type, period_start, avg_value, min_value, max_value,
           count, top_source, confidence_score, quality, source_breakdown
    FROM ${HEALTH_ANALYTICS_TABLE}
    WHERE metric_key IN (${new Array(100).fill('?').join(',')})
      AND period_type = ?
      AND period_start >= ?
      AND period_start < ?
    ORDER BY metric_key, period_start ASC
  `,

  // Get latest analytics timestamp for a metric/period_type
  SELECT_LATEST_ANALYTICS_TS: `
    SELECT MAX(period_start) as latest
    FROM ${HEALTH_ANALYTICS_TABLE}
    WHERE metric_key = ? AND period_type = ?
  `,

  // Delete old HOUR analytics (after 90 days)
  DELETE_OLD_HOURLY_ANALYTICS: `
    DELETE FROM ${HEALTH_ANALYTICS_TABLE}
    WHERE period_type = 'HOUR' AND period_start < ?
  `,

  // Get analytics state for downsampling tracking
  SELECT_DOWNSAMPLE_STATE: `
    SELECT metric_key, period_type, last_processed_ts, processed_count, status
    FROM ${ANALYTICS_DOWNSAMPLE_STATE_TABLE}
    WHERE metric_key = ? AND period_type = ?
  `,

  // Get all downsampling states
  SELECT_ALL_DOWNSAMPLE_STATES: `
    SELECT metric_key, period_type, last_processed_ts, processed_count, status
    FROM ${ANALYTICS_DOWNSAMPLE_STATE_TABLE}
  `,

  // Upsert downsampling state
  UPSERT_DOWNSAMPLE_STATE: `
    INSERT INTO ${ANALYTICS_DOWNSAMPLE_STATE_TABLE} (
      metric_key, period_type, last_processed_ts, processed_count, status, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(metric_key, period_type) DO UPDATE SET
      last_processed_ts = excluded.last_processed_ts,
      processed_count = excluded.processed_count,
      status = excluded.status,
      updated_at = excluded.updated_at
  `,

  // Get row count for analytics table
  COUNT_ANALYTICS: `
    SELECT period_type, COUNT(*) as cnt
    FROM ${HEALTH_ANALYTICS_TABLE}
    GROUP BY period_type
  `,

  // Check if analytics exists for a metric
  EXISTS_ANALYTICS: `
    SELECT EXISTS(
      SELECT 1 FROM ${HEALTH_ANALYTICS_TABLE}
      WHERE metric_key = ? AND period_type = ? LIMIT 1
    ) as exists
  `,
};
