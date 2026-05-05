/**
 * SQLite schema definitions for Boracle payload storage.
 * Centralized schema for versioning, migration, and clarity.
 */

export const DATABASE_NAME = 'BoraclePayloads.db';
export const DATABASE_VERSION = 1;

export const PAYLOADS_TABLE = 'payloads';
export const USER_PROFILES_TABLE = 'user_profiles';
export const SYNC_RUNTIME_STATE_TABLE = 'sync_runtime_state';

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

export const CREATE_INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_synced ON ${PAYLOADS_TABLE}(synced_at)`,
  `CREATE INDEX IF NOT EXISTS idx_timestamp ON ${PAYLOADS_TABLE}(timestamp)`,
  `CREATE INDEX IF NOT EXISTS idx_device ON ${PAYLOADS_TABLE}(device_id)`,
  `CREATE INDEX IF NOT EXISTS idx_quarantined ON ${PAYLOADS_TABLE}(quarantined_at)`,
  `CREATE INDEX IF NOT EXISTS idx_user_id ON ${PAYLOADS_TABLE}(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_user_synced ON ${PAYLOADS_TABLE}(user_id, synced_at)`,
  `CREATE INDEX IF NOT EXISTS idx_user_device ON ${PAYLOADS_TABLE}(user_id, device_id)`,
  `CREATE INDEX IF NOT EXISTS idx_user_profiles_scope ON ${USER_PROFILES_TABLE}(scope)`,
];

// Query constants
export const QUERIES = {
  INSERT_PAYLOAD: `
    INSERT INTO ${PAYLOADS_TABLE} (device_id, device_name, metric_type, payload_json, unit, timestamp, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `,

  SELECT_UNSYNCED: `
    SELECT id, device_id, device_name, metric_type, payload_json, unit, timestamp, retry_count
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
};
