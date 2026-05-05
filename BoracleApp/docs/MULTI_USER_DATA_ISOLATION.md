# Multi-User Data Isolation & Sync Strategy

## Overview

This document describes the data isolation strategy that allows multiple users to share a single device while preserving data privacy and enabling seamless sync after logout/login cycles.

## Problem Statement

- When User A logs out and User B logs in, User B should NOT see User A's health data
- User A's unsynced data should NOT be deleted - it should sync when User A returns
- The app should handle offline-first scenarios where data is collected without network connectivity

## Architecture

### 1. Database Schema

```sql
CREATE TABLE payloads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  device_name TEXT,
  metric_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  unit TEXT,
  timestamp INTEGER NOT NULL,
  created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
  user_id TEXT,              -- NULL = anonymous (no user logged in)
  synced_at INTEGER,         -- NULL = not synced
  deleted_at INTEGER,        -- NULL = not deleted
  retry_count INTEGER DEFAULT 0,
  quarantined_at INTEGER,
  quarantine_reason TEXT,
  last_error_code TEXT,
  last_error_message TEXT
);
```

### 2. User ID Sources

| Context | User ID Source | Description |
|---------|---------------|-------------|
| Login | BE response after OTP verification | `credentials.userId` from `tokenManager.ts` |
| No user | `NULL` | Data collected when no user is logged in |
| Sync | `credentials.userId` | User ID embedded in ingest envelope |

### 3. Key Components

#### SqlitePayloadStore (`shared/storage/SqlitePayloadStore.ts`)

```typescript
class SqlitePayloadStore {
  private currentUserId: string | null = null;

  // Set the current logged-in user
  setCurrentUserId(userId: string | null): void;

  // Get current user ID
  getCurrentUserId(): string | null;

  // Insert data with current user ID (or NULL if anonymous)
  async batchInsert(payloads: BoraclePayload[], opts?: { userId?: string | null }): Promise<number>;

  // Drain unsynced data for current user (or anonymous if no user)
  async drainForSync(limit: number, userId?: string | null): Promise<(BoraclePayload & { db_id: number })[]>;

  // Assign user_id to existing anonymous data (called on login)
  async assignUserIdToUnsyncedData(userId: string, batchSize?: number): Promise<number>;

  // Check if there's pending data for a user
  async hasUnsyncedDataForUser(userId: string): Promise<boolean>;
}
```

#### SyncManager (`shared/storage/SyncManager.ts`)

```typescript
class SyncManager {
  // Set user context for sync operations
  setCurrentUserId(userId: string | null): void;

  // Sync data for a specific user (called after login)
  async syncForUser(userId: string): Promise<boolean>;

  // Check for pending data
  async hasUnsyncedDataForUser(userId: string): Promise<boolean>;
}
```

#### AuthContext (`contexts/AuthContext.tsx`)

```typescript
// On LOGIN:
const handleSetUser = (newUser: StoredAuthCredentials) => {
  // 1. Set user context
  store.setCurrentUserId(newUser.userId);
  syncManager.setCurrentUserId(newUser.userId);

  // 2. Trigger sync for this user (picks up any unsynced data)
  await syncManager.syncForUser(newUser.userId);
};

// On LOGOUT:
const handleLogout = async () => {
  // 1. Clear user context (but NOT the data!)
  store.setCurrentUserId(null);
  syncManager.setCurrentUserId(null);

  // 2. DO NOT delete payload data
  // Data stays in SQLite with user_id = NULL

  // 3. Clear auth credentials
  await clearAuthCredentials();
};
```

## Data Flow Scenarios

### Scenario 1: User A collects data offline, then logs out and User B logs in

```
Timeline:
─────────────────────────────────────────────────────────────────────
| 1. User A logs in     | user_id = "user_A"                        |
| 2. Collects data      | Stored with user_id = "user_A"             |
| 3. User A logs out    | user_id context cleared, data stays in DB   |
|                       | user_id in DB rows = "user_A"              |
─────────────────────────────────────────────────────────────────────
| 4. User B logs in     | user_id = "user_B"                        |
| 5. UI shows User B's data only (filtered by user_id="user_B")     |
| 6. User B's data collected | Stored with user_id = "user_B"       |
─────────────────────────────────────────────────────────────────────
| 7. User A logs in     | user_id = "user_A"                        |
| 8. System detects unsynced data for user_A                        |
| 9. Triggers syncForUser("user_A")                                 |
| 10. Data syncs to server with user_id = "user_A"                 |
─────────────────────────────────────────────────────────────────────
```

### Scenario 2: Data collected while anonymous (no user logged in)

```
Timeline:
─────────────────────────────────────────────────────────────────────
| 1. No user logged in  | currentUserId = null                      |
| 2. Collects data      | Stored with user_id = NULL (anonymous)     |
─────────────────────────────────────────────────────────────────────
| 3. User A logs in     | user_id = "user_A"                        |
| 4. syncForUser("user_A") is called                               |
| 5. assignUserIdToUnsyncedData("user_A") assigns NULL → "user_A"   |
| 6. Data syncs to server with user_id = "user_A"                  |
─────────────────────────────────────────────────────────────────────
```

### Scenario 3: Shared device with multiple users

```
User A's data: user_id = "user_A" → visible to User A
User B's data: user_id = "user_B" → visible to User B
Anonymous data: user_id = NULL   → visible to whoever is logged in

When User A is logged in:
  - Drain query: WHERE user_id = "user_A" OR user_id IS NULL
  - User A sees: their own data + anonymous data

When User B is logged in:
  - Drain query: WHERE user_id = "user_B" OR user_id IS NULL
  - User B sees: their own data + anonymous data
```

## Query Filtering Logic

### For READ operations (UI display, sync):

```sql
-- If user_id = "user_A":
SELECT ... FROM payloads
WHERE (user_id = 'user_A' OR user_id IS NULL)
  AND synced_at IS NULL
  AND deleted_at IS NULL
  AND quarantined_at IS NULL;
```

### For SYNC operations:

```sql
-- Drain data for specific user (including anonymous):
SELECT ... FROM payloads
WHERE (user_id = 'user_A' OR user_id IS NULL)
  AND synced_at IS NULL
  AND deleted_at IS NULL
  AND quarantined_at IS NULL
ORDER BY timestamp ASC
LIMIT 100;
```

### For Data Assignment (on login):

```sql
-- Assign user_id to anonymous data:
UPDATE payloads
SET user_id = 'user_A'
WHERE id IN (
  SELECT id FROM payloads
  WHERE synced_at IS NULL
    AND deleted_at IS NULL
    AND quarantined_at IS NULL
    AND user_id IS NULL
  ORDER BY timestamp ASC
  LIMIT 1000
);
```

## Security Considerations

1. **Data Isolation**: Queries filter by user_id to prevent data leakage
2. **Anonymous Data**: Should be minimized; users should log in before collecting sensitive health data
3. **Sync Credentials**: Backend must validate user_id in ingest envelope matches authenticated user
4. **Logout**: Credentials are cleared, but data remains (with user_id tag)

## Configuration

| Environment Variable | Default | Description |
|---------------------|---------|-------------|
| `EXPO_PUBLIC_SYNC_DB_MAX_SIZE_MB` | 64 | Max SQLite database size |
| `EXPO_PUBLIC_SYNC_INTERVAL_MS` | 300000 (5 min) | Sync interval |
| `EXPO_PUBLIC_SYNC_STORAGE_PRESSURE_POLICY` | drop_oldest | Policy when DB is full |

## Related Files

| File | Purpose |
|------|---------|
| `shared/storage/DatabaseSchema.ts` | Table and query definitions |
| `shared/storage/DatabaseMigration.ts` | Schema migrations |
| `shared/storage/SqlitePayloadStore.ts` | CRUD operations |
| `shared/storage/SyncManager.ts` | Sync orchestration |
| `shared/storage/syncRuntime.ts` | Singleton management |
| `contexts/AuthContext.tsx` | Login/logout logic |
| `services/tokenManager.ts` | Auth credential storage |
| `shared/ingest/*.ts` | Payload mapping for backend |

## Future Enhancements

1. **User-specific storage**: Consider separate SQLite files per user for stronger isolation
2. **Encryption**: Encrypt payload data at rest with user-specific keys
3. **Audit log**: Track when user_id is assigned to anonymous data
4. **Data migration**: Batch process to assign user_id to historical anonymous data

## Changelog

### v2.0 (2026-05-01) - Multi-User Data Isolation

#### Breaking Changes
- `payloads.user_id` column added (NULL = anonymous/anonymous data)
- `health_platforms.user_id` column added with migration support

#### New Features
- **No data deletion on logout**: Payload data persists across logout/login cycles
- **Automatic sync on login**: When user logs back in, system detects unsynced data and triggers sync
- **Legacy data migration**: Old records without user_id are shown to all users (backward compatible)

#### Key Changes
| Component | Change |
|-----------|--------|
| `SqlitePayloadStore` | Added `currentUserId` context, `assignUserIdToUnsyncedData()` |
| `SyncManager` | Added `syncForUser()`, `setCurrentUserId()` |
| `AuthContext` | Removed `clearAllPayloads()` on logout, added sync-on-login trigger |
| `DevicePersistenceService` | Legacy data migration for `health_platforms` |

#### Legacy Data Handling
- **Health Platforms**: Records with `user_id = ''` or `'__LEGACY__'` are shown to all users
- **Payloads**: Records with `user_id = NULL` are synced when any user logs in
