/**
 * SystemServicesStore.ts
 *
 * SQLite-backed storage cho system services.
 * Cung cấp persistence cho:
 * - OfflineQueueManager
 * - ConflictResolutionService
 * - ActionLogger
 *
 * Sử dụng ExpoSqliteService để lưu trữ data.
 */

import { expoSqliteService } from '@/services/ExpoSqliteService';

interface DbOfflineQueueItem {
  id: string;
  type: string;
  data: string;
  timestamp: number;
  retry_count: number;
  max_retries: number;
  status: string;
  last_error: string | null;
  created_at: string;
}

interface DbSyncConflict {
  id: string;
  local_data: string | null;
  local_timestamp: number | null;
  local_version: number | null;
  server_data: string | null;
  server_timestamp: number | null;
  server_version: number | null;
  status: string;
  policy: string | null;
  resolved_at: number | null;
  resolved_data: string | null;
}

interface DbActionLog {
  id: string;
  timestamp: number;
  level: string;
  category: string;
  action: string;
  data: string | null;
  duration_ms: number | null;
  error_message: string | null;
  session_id: string | null;
}

class SystemServicesStore {
  private isAvailable: boolean = true;

  constructor() {
    if (!expoSqliteService.isReady()) {
      console.warn('[SystemServicesStore] ExpoSqliteService not ready yet');
    }
  }

  // ─── Offline Queue Methods ───────────────────────────────────────────────────

  async saveOfflineQueueItem(item: {
    id: string;
    type: string;
    data: any;
    timestamp: number;
    maxRetries: number;
    status: string;
    lastError?: string;
  }): Promise<void> {
    try {
      await expoSqliteService.executeSql(
        `INSERT OR REPLACE INTO offline_queue (id, type, data, timestamp, retry_count, max_retries, status, last_error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          item.id,
          item.type,
          JSON.stringify(item.data),
          item.timestamp,
          0,
          item.maxRetries,
          item.status === 'pending' ? 'pending' : item.status,
          item.lastError || null,
          new Date().toISOString(),
        ]
      );
    } catch (e) {
      console.error('[SystemServicesStore] saveOfflineQueueItem failed:', e);
    }
  }

  async getPendingOfflineQueueItems(limit: number = 100): Promise<DbOfflineQueueItem[]> {
    try {
      const result = await expoSqliteService.executeSql(
        `SELECT id, type, data, timestamp, retry_count, max_retries, status, last_error, created_at
         FROM offline_queue
         WHERE status IN ('pending', 'failed')
         ORDER BY timestamp ASC
         LIMIT ?`,
        [limit]
      );

      if (Array.isArray(result)) {
        return result as DbOfflineQueueItem[];
      }
      return [];
    } catch (e) {
      console.error('[SystemServicesStore] getPendingOfflineQueueItems failed:', e);
      return [];
    }
  }

  async updateOfflineQueueItemStatus(
    id: string,
    status: string,
    lastError?: string
  ): Promise<void> {
    try {
      await expoSqliteService.executeSql(
        `UPDATE offline_queue SET status = ?, last_error = ?, retry_count = retry_count + 1 WHERE id = ?`,
        [status, lastError || null, id]
      );
    } catch (e) {
      console.error('[SystemServicesStore] updateOfflineQueueItemStatus failed:', e);
    }
  }

  async deleteOfflineQueueItem(id: string): Promise<void> {
    try {
      await expoSqliteService.executeSql(
        `DELETE FROM offline_queue WHERE id = ?`,
        [id]
      );
    } catch (e) {
      console.error('[SystemServicesStore] deleteOfflineQueueItem failed:', e);
    }
  }

  async clearCompletedOfflineQueueItems(): Promise<void> {
    try {
      await expoSqliteService.executeSql(
        `DELETE FROM offline_queue WHERE status = 'completed'`
      );
    } catch (e) {
      console.error('[SystemServicesStore] clearCompletedOfflineQueueItems failed:', e);
    }
  }

  async getOfflineQueueCounts(): Promise<{ pending: number; failed: number; completed: number }> {
    try {
      const result = await expoSqliteService.executeSql(
        `SELECT status, COUNT(*) as cnt FROM offline_queue GROUP BY status`,
        []
      );

      const counts = { pending: 0, failed: 0, completed: 0 };

      if (Array.isArray(result)) {
        for (const row of result as any[]) {
          if (row.status === 'pending' || row.status === 'in_progress') {
            counts.pending += row.cnt;
          } else if (row.status === 'failed') {
            counts.failed += row.cnt;
          } else if (row.status === 'completed') {
            counts.completed += row.cnt;
          }
        }
      }

      return counts;
    } catch (e) {
      console.error('[SystemServicesStore] getOfflineQueueCounts failed:', e);
      return { pending: 0, failed: 0, completed: 0 };
    }
  }

  // ─── Sync Conflicts Methods ─────────────────────────────────────────────────

  async saveSyncConflict(conflict: {
    id: string;
    localData: any;
    localTimestamp: number;
    localVersion: number;
    serverData?: any;
    serverTimestamp?: number;
    serverVersion?: number;
    policy: string;
  }): Promise<void> {
    try {
      await expoSqliteService.executeSql(
        `INSERT OR REPLACE INTO sync_conflicts (
          id, local_data, local_timestamp, local_version,
          server_data, server_timestamp, server_version,
          status, policy
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'conflict', ?)`,
        [
          conflict.id,
          JSON.stringify(conflict.localData),
          conflict.localTimestamp,
          conflict.localVersion,
          conflict.serverData ? JSON.stringify(conflict.serverData) : null,
          conflict.serverTimestamp || null,
          conflict.serverVersion || null,
          conflict.policy,
        ]
      );
    } catch (e) {
      console.error('[SystemServicesStore] saveSyncConflict failed:', e);
    }
  }

  async getPendingConflicts(): Promise<DbSyncConflict[]> {
    try {
      const result = await expoSqliteService.executeSql(
        `SELECT * FROM sync_conflicts WHERE status = 'conflict'`,
        []
      );

      if (Array.isArray(result)) {
        return result as DbSyncConflict[];
      }
      return [];
    } catch (e) {
      console.error('[SystemServicesStore] getPendingConflicts failed:', e);
      return [];
    }
  }

  async resolveConflict(
    id: string,
    resolvedData: any,
    resolvedAt: number = Date.now()
  ): Promise<void> {
    try {
      await expoSqliteService.executeSql(
        `UPDATE sync_conflicts SET status = 'resolved', resolved_at = ?, resolved_data = ? WHERE id = ?`,
        [resolvedAt, JSON.stringify(resolvedData), id]
      );
    } catch (e) {
      console.error('[SystemServicesStore] resolveConflict failed:', e);
    }
  }

  async clearOldResolvedConflicts(olderThanMs: number = 24 * 60 * 60 * 1000): Promise<void> {
    const cutoff = Date.now() - olderThanMs;
    try {
      await expoSqliteService.executeSql(
        `DELETE FROM sync_conflicts WHERE status = 'resolved' AND resolved_at < ?`,
        [cutoff]
      );
    } catch (e) {
      console.error('[SystemServicesStore] clearOldResolvedConflicts failed:', e);
    }
  }

  // ─── Action Logs Methods ────────────────────────────────────────────────────

  async saveActionLog(log: {
    id: string;
    timestamp: number;
    level: string;
    category: string;
    action: string;
    data?: any;
    durationMs?: number;
    errorMessage?: string;
    sessionId?: string;
  }): Promise<void> {
    try {
      await expoSqliteService.executeSql(
        `INSERT INTO action_logs (id, timestamp, level, category, action, data, duration_ms, error_message, session_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          log.id,
          log.timestamp,
          log.level,
          log.category,
          log.action,
          log.data ? JSON.stringify(log.data) : null,
          log.durationMs || null,
          log.errorMessage || null,
          log.sessionId || null,
        ]
      );
    } catch (e) {
      console.error('[SystemServicesStore] saveActionLog failed:', e);
    }
  }

  async getRecentActionLogs(limit: number = 100): Promise<DbActionLog[]> {
    try {
      const result = await expoSqliteService.executeSql(
        `SELECT * FROM action_logs ORDER BY timestamp DESC LIMIT ?`,
        [limit]
      );

      if (Array.isArray(result)) {
        return result as DbActionLog[];
      }
      return [];
    } catch (e) {
      console.error('[SystemServicesStore] getRecentActionLogs failed:', e);
      return [];
    }
  }

  async getErrorLogs(limit: number = 50): Promise<DbActionLog[]> {
    try {
      const result = await expoSqliteService.executeSql(
        `SELECT * FROM action_logs WHERE level IN ('error', 'critical') ORDER BY timestamp DESC LIMIT ?`,
        [limit]
      );

      if (Array.isArray(result)) {
        return result as DbActionLog[];
      }
      return [];
    } catch (e) {
      console.error('[SystemServicesStore] getErrorLogs failed:', e);
      return [];
    }
  }

  async clearOldActionLogs(olderThanMs: number = 7 * 24 * 60 * 60 * 1000): Promise<number> {
    const cutoff = Date.now() - olderThanMs;
    try {
      const countsResult = await expoSqliteService.executeSql(
        `SELECT COUNT(*) as cnt FROM action_logs WHERE timestamp < ?`,
        [cutoff]
      );

      const counts = Array.isArray(countsResult) ? countsResult : [];
      const countToDelete = (counts[0] as any)?.cnt || 0;

      await expoSqliteService.executeSql(
        `DELETE FROM action_logs WHERE timestamp < ?`,
        [cutoff]
      );

      return countToDelete;
    } catch (e) {
      console.error('[SystemServicesStore] clearOldActionLogs failed:', e);
      return 0;
    }
  }

  async getActionLogCountsByLevel(): Promise<Record<string, number>> {
    try {
      const result = await expoSqliteService.executeSql(
        `SELECT level, COUNT(*) as cnt FROM action_logs GROUP BY level`,
        []
      );

      const counts: Record<string, number> = {};

      if (Array.isArray(result)) {
        for (const row of result as any[]) {
          counts[row.level] = row.cnt;
        }
      }

      return counts;
    } catch (e) {
      console.error('[SystemServicesStore] getActionLogCountsByLevel failed:', e);
      return {};
    }
  }
}

// ─── Export Singleton ─────────────────────────────────────────────────────────

export const systemServicesStore = new SystemServicesStore();

export default systemServicesStore;
