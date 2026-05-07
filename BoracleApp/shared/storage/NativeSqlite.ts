/**
 * NativeSqlite.ts
 *
 * TypeScript wrapper cho SQLite - giờ dùng ExpoSqliteService.
 * Giữ API cũ để tương thích ngược với code hiện có.
 *
 * Nếu cần native module cũ, chuyển sang dùng ExpoSqliteService trực tiếp.
 */

import { expoSqliteService } from '@/services/ExpoSqliteService';

export interface NativePayloadRecord {
  db_id: number;
  device_id: string;
  device_name: string;
  metric_type: string;
  payload_json: string;
  unit: string;
  timestamp: number;
  user_id: string;
}

class NativeSqlite {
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
    try {
      const result = await expoSqliteService.batchInsert(payloads, userId);
      return result;
    } catch (e) {
      console.error('[NativeSqlite] batchInsert failed:', e);
      return 0;
    }
  }

  /**
   * Insert BLE payloads - accepts payloads with nested payload object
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
    try {
      const result = await expoSqliteService.insertBlePayloads(payloads, userId ?? undefined);
      console.log('[NativeSqlite] insertBlePayloads:', result, 'records inserted');
      return result;
    } catch (e) {
      console.error('[NativeSqlite] insertBlePayloads failed:', e);
      return 0;
    }
  }

  async getUnsyncedPayloads(
    limit: number = 100,
    userId?: string
  ): Promise<NativePayloadRecord[]> {
    try {
      const result = await expoSqliteService.getUnsyncedPayloads(limit, userId || undefined);
      return result;
    } catch (e) {
      console.error('[NativeSqlite] getUnsyncedPayloads failed:', e);
      return [];
    }
  }

  async markSynced(dbIds: number[]): Promise<number> {
    try {
      const result = await expoSqliteService.markSynced(dbIds);
      return result;
    } catch (e) {
      console.error('[NativeSqlite] markSynced failed:', e);
      return 0;
    }
  }

  async cleanupSynced(daysOld: number = 7): Promise<number> {
    try {
      const result = await expoSqliteService.cleanupSynced(daysOld);
      return result;
    } catch (e) {
      console.error('[NativeSqlite] cleanupSynced failed:', e);
      return 0;
    }
  }

  async getUnsyncedCount(userId?: string): Promise<number> {
    try {
      const result = await expoSqliteService.getUnsyncedCount(userId || undefined);
      return result;
    } catch (e) {
      console.error('[NativeSqlite] getUnsyncedCount failed:', e);
      return 0;
    }
  }

  async databaseExists(): Promise<boolean> {
    try {
      return await expoSqliteService.databaseExists();
    } catch (e) {
      return false;
    }
  }

  async deleteByDeviceId(deviceId: string): Promise<number> {
    try {
      const result = await expoSqliteService.deleteByDeviceId(deviceId);
      return result;
    } catch (e) {
      console.error('[NativeSqlite] deleteByDeviceId failed:', e);
      return 0;
    }
  }

  // ─── Legacy methods for backward compatibility ─────────────────────────────────

  /**
   * Execute raw SQL (legacy - uses expo-sqlite now)
   */
  async executeSql(sql: string, params: any[] = []): Promise<any> {
    try {
      return await expoSqliteService.executeSql(sql, params);
    } catch (e) {
      console.error('[NativeSqlite] executeSql failed:', e);
      throw e;
    }
  }

  /**
   * Ensure table exists (no-op, tables created in ExpoSqliteService.init)
   */
  async ensureTable(): Promise<void> {
    await expoSqliteService.init();
  }
}

export const nativeSqlite = new NativeSqlite();

// Alias for compatibility
export const NativeSqliteModule = {
  batchInsert: (payloads: string, userId: string) =>
    nativeSqlite.batchInsert(JSON.parse(payloads), userId),
  insertBlePayloads: (payloads: string, userId: string | null) =>
    nativeSqlite.insertBlePayloads(JSON.parse(payloads), userId || undefined),
  getUnsyncedPayloads: (limit: number, userId: string | null) =>
    nativeSqlite.getUnsyncedPayloads(limit, userId || undefined),
  markSynced: (ids: string) => nativeSqlite.markSynced(JSON.parse(ids)),
  cleanupSynced: (daysOld: number) => nativeSqlite.cleanupSynced(daysOld),
  getUnsyncedCount: (userId: string | null) =>
    nativeSqlite.getUnsyncedCount(userId || undefined),
  databaseExists: () => nativeSqlite.databaseExists(),
  deleteByDeviceId: (deviceId: string) => nativeSqlite.deleteByDeviceId(deviceId),
  executeSql: (sql: string, params: any[]) => nativeSqlite.executeSql(sql, params),
  ensureTable: () => nativeSqlite.ensureTable(),
};

export default nativeSqlite;
