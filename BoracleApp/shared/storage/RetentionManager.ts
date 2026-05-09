/**
 * RetentionManager.ts
 *
 * Quản lý việc dọn dẹp dữ liệu hết hạn theo chính sách retention:
 *
 * | Bảng                    | Retention      | Lý do                          |
 * |-------------------------|----------------|--------------------------------|
 * | payloads (raw)          | 7 ngày         | Đủ để sync, so sánh ngày      |
 * | local_resolved_points   | 30 ngày        | Đủ xem chi tiết offline        |
 * | health_analytics (HOUR) | 90 ngày        | Chart 1w, 1m                  |
 * | health_analytics (DAY)  | Vĩnh viễn      | Chart >1m                      |
 *
 * Usage:
 * ```typescript
 * import { RetentionManager } from '@/shared/storage/RetentionManager';
 *
 * const manager = new RetentionManager();
 *
 * // Cleanup on app resume
 * await manager.cleanupIfNeeded();
 *
 * // Manual cleanup
 * const result = await manager.cleanupExpiredData();
 * console.log('Deleted:', result);
 * ```
 */

import { expoSqliteService } from '@/services/ExpoSqliteService';

// ─── Retention Policies ─────────────────────────────────────────────────────────

export interface RetentionPolicy {
  /** Table name */
  table: string;
  /** Column to check for expiration */
  timestampColumn: string;
  /** Retention period in milliseconds */
  retentionMs: number;
  /** Optional WHERE clause condition */
  condition?: string;
}

/**
 * Retention policies for each table
 */
export const RETENTION_POLICIES: RetentionPolicy[] = [
  {
    table: 'payloads',
    timestampColumn: 'created_at',
    retentionMs: 7 * 24 * 60 * 60 * 1000, // 7 days
    condition: 'synced_at IS NOT NULL', // Only cleanup synced data
  },
  {
    table: 'local_resolved_points',
    timestampColumn: 'timestamp',
    retentionMs: 30 * 24 * 60 * 60 * 1000, // 30 days
  },
  {
    table: 'health_analytics',
    timestampColumn: 'period_start',
    retentionMs: 90 * 24 * 60 * 60 * 1000, // 90 days
    condition: "period_type = 'HOUR'", // Only cleanup HOUR analytics
  },
];

// ─── Cleanup Result ────────────────────────────────────────────────────────────

export interface CleanupResult {
  /** Number of rows deleted from each table */
  deletedCounts: Record<string, number>;
  /** Total rows deleted */
  totalDeleted: number;
  /** Time taken for cleanup in ms */
  durationMs: number;
  /** Tables that failed */
  errors: string[];
  /** Timestamp of cleanup */
  cleanedAt: number;
}

// ─── RetentionManager ─────────────────────────────────────────────────────────

export class RetentionManager {
  private lastCleanupTime: number = 0;
  private cleanupInProgress: boolean = false;
  private readonly minIntervalMs: number = 60 * 60 * 1000; // Minimum 1 hour between cleanups

  /**
   * Initialize the retention manager
   */
  async init(): Promise<void> {
    await expoSqliteService.init();
  }

  /**
   * Check if cleanup should run and execute if needed.
   * Call this on app resume or periodically.
   */
  async cleanupIfNeeded(): Promise<CleanupResult | null> {
    // Prevent concurrent cleanups
    if (this.cleanupInProgress) {
      console.log('[RetentionManager] Cleanup already in progress, skipping');
      return null;
    }

    // Check minimum interval
    const timeSinceLastCleanup = Date.now() - this.lastCleanupTime;
    if (timeSinceLastCleanup < this.minIntervalMs) {
      console.log(`[RetentionManager] Skipping cleanup, last ran ${Math.round(timeSinceLastCleanup / 1000 / 60)} minutes ago`);
      return null;
    }

    return this.cleanupExpiredData();
  }

  /**
   * Force cleanup without interval check
   */
  async forceCleanup(): Promise<CleanupResult> {
    return this.cleanupExpiredData();
  }

  /**
   * Execute cleanup for all tables based on retention policy
   */
  async cleanupExpiredData(): Promise<CleanupResult> {
    this.cleanupInProgress = true;
    const startTime = Date.now();
    const deletedCounts: Record<string, number> = {};
    const errors: string[] = [];

    try {
      await this.init();
      console.log('[RetentionManager] Starting cleanup...');

      for (const policy of RETENTION_POLICIES) {
        try {
          const cutoffTime = Date.now() - policy.retentionMs;
          const count = await this.cleanupTable(policy, cutoffTime);
          deletedCounts[policy.table] = count;
          console.log(`[RetentionManager] ${policy.table}: deleted ${count} rows`);
        } catch (e) {
          const errorMsg = e instanceof Error ? e.message : String(e);
          errors.push(`${policy.table}: ${errorMsg}`);
          console.error(`[RetentionManager] Failed to cleanup ${policy.table}:`, e);
        }
      }

      const totalDeleted = Object.values(deletedCounts).reduce((sum, count) => sum + count, 0);
      this.lastCleanupTime = Date.now();

      const result: CleanupResult = {
        deletedCounts,
        totalDeleted,
        durationMs: Date.now() - startTime,
        errors,
        cleanedAt: this.lastCleanupTime,
      };

      console.log(`[RetentionManager] Cleanup complete: ${totalDeleted} rows deleted in ${result.durationMs}ms`);

      return result;
    } finally {
      this.cleanupInProgress = false;
    }
  }

  /**
   * Cleanup a single table based on policy
   */
  private async cleanupTable(policy: RetentionPolicy, cutoffTime: number): Promise<number> {
    // Build DELETE query
    let query = `DELETE FROM ${policy.table} WHERE ${policy.timestampColumn} < ?`;
    const params: any[] = [cutoffTime];

    // Add optional condition
    if (policy.condition) {
      query += ` AND ${policy.condition}`;
    }

    // Execute
    const result = await expoSqliteService.executeSql(query, params);

    if (result && typeof result === 'object' && 'rowsAffected' in result) {
      return result.rowsAffected;
    }

    return 0;
  }

  /**
   * Get storage statistics for monitoring
   */
  async getStorageStats(): Promise<{
    tableStats: Record<string, { rowCount: number; oldestTimestamp: number | null; newestTimestamp: number | null }>;
    retentionInfo: RetentionPolicy[];
  }> {
    await this.init();

    const tableStats: Record<string, { rowCount: number; oldestTimestamp: number | null; newestTimestamp: number | null }> = {};

    for (const policy of RETENTION_POLICIES) {
      try {
        const countResult = await expoSqliteService.executeSql(
          `SELECT COUNT(*) as count FROM ${policy.table}`,
          []
        ) as any[];

        const oldestResult = await expoSqliteService.executeSql(
          `SELECT MIN(${policy.timestampColumn}) as oldest FROM ${policy.table}`,
          []
        ) as any[];

        const newestResult = await expoSqliteService.executeSql(
          `SELECT MAX(${policy.timestampColumn}) as newest FROM ${policy.table}`,
          []
        ) as any[];

        tableStats[policy.table] = {
          rowCount: countResult?.[0]?.count ?? 0,
          oldestTimestamp: oldestResult?.[0]?.oldest ?? null,
          newestTimestamp: newestResult?.[0]?.newest ?? null,
        };
      } catch (e) {
        tableStats[policy.table] = {
          rowCount: -1,
          oldestTimestamp: null,
          newestTimestamp: null,
        };
      }
    }

    return {
      tableStats,
      retentionInfo: RETENTION_POLICIES,
    };
  }

  /**
   * Check if data is within retention period
   */
  isWithinRetention(timestamp: number, retentionMs: number): boolean {
    return Date.now() - timestamp < retentionMs;
  }

  /**
   * Get time until data expires
   */
  getTimeUntilExpiry(timestamp: number, retentionMs: number): number {
    const expiryTime = timestamp + retentionMs;
    return Math.max(0, expiryTime - Date.now());
  }

  /**
   * Get last cleanup timestamp
   */
  getLastCleanupTime(): number {
    return this.lastCleanupTime;
  }
}

// ─── Singleton Export ───────────────────────────────────────────────────────────

let _manager: RetentionManager | null = null;

export function getRetentionManager(): RetentionManager {
  if (!_manager) {
    _manager = new RetentionManager();
  }
  return _manager;
}

export default RetentionManager;
