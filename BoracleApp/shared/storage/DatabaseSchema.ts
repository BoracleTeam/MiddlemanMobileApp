/**
 * SQLite schema definitions for Boracle payload storage.
 * Centralized schema for versioning, migration, and clarity.
 */

export const DATABASE_NAME = 'BoraclePayloads.db';
export const DATABASE_VERSION = 1;

export const PAYLOADS_TABLE = 'payloads';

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
    synced_at INTEGER,
    deleted_at INTEGER
  )
`;

export const CREATE_INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_synced ON ${PAYLOADS_TABLE}(synced_at)`,
  `CREATE INDEX IF NOT EXISTS idx_timestamp ON ${PAYLOADS_TABLE}(timestamp)`,
  `CREATE INDEX IF NOT EXISTS idx_device ON ${PAYLOADS_TABLE}(device_id)`,
];

// Query constants
export const QUERIES = {
  INSERT_PAYLOAD: `
    INSERT INTO ${PAYLOADS_TABLE} (device_id, device_name, metric_type, payload_json, unit, timestamp)
    VALUES (?, ?, ?, ?, ?, ?)
  `,

  SELECT_UNSYNCED: `
    SELECT id, device_id, device_name, metric_type, payload_json, unit, timestamp
    FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NULL AND deleted_at IS NULL
    ORDER BY timestamp ASC
    LIMIT ?
  `,

  DELETE_BY_IDS: (ids: number[]) => `
    DELETE FROM ${PAYLOADS_TABLE} WHERE id IN (${ids.map(() => '?').join(',')})
  `,

  COUNT_UNSYNCED: `
    SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NULL AND deleted_at IS NULL
  `,

  DELETE_OLD_SYNCED: `
    DELETE FROM ${PAYLOADS_TABLE}
    WHERE synced_at IS NOT NULL AND synced_at < ?
  `,
};
