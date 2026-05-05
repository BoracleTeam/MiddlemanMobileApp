/**
 * NativeSqlite.ts
 * 
 * TypeScript wrapper for native SQLite module.
 * All SQLite operations now go directly to native code.
 */

import { NativeModules, Platform } from 'react-native';

const { NativeSqliteModule } = NativeModules;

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
    if (Platform.OS !== 'android') {
      console.warn('NativeSqlite only works on Android');
      return 0;
    }
    
    try {
      const result = await NativeSqliteModule.batchInsert(
        JSON.stringify(payloads),
        userId
      );
      return result as number;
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
    if (Platform.OS !== 'android') {
      console.warn('NativeSqlite only works on Android');
      return 0;
    }
    
    try {
      const result = await NativeSqliteModule.insertBlePayloads(
        JSON.stringify(payloads),
        userId ?? null
      );
      console.log('[NativeSqlite] insertBlePayloads:', result, 'records inserted');
      return result as number;
    } catch (e) {
      console.error('[NativeSqlite] insertBlePayloads failed:', e);
      return 0;
    }
  }

  async getUnsyncedPayloads(
    limit: number = 100,
    userId?: string
  ): Promise<NativePayloadRecord[]> {
    if (Platform.OS !== 'android') {
      console.warn('NativeSqlite only works on Android');
      return [];
    }
    
    try {
      const result = await NativeSqliteModule.getUnsyncedPayloads(limit, userId || null);
      const jsonStr = result as string;
      return JSON.parse(jsonStr || '[]');
    } catch (e) {
      console.error('[NativeSqlite] getUnsyncedPayloads failed:', e);
      return [];
    }
  }

  async markSynced(dbIds: number[]): Promise<number> {
    if (Platform.OS !== 'android') {
      console.warn('NativeSqlite only works on Android');
      return 0;
    }
    
    try {
      const result = await NativeSqliteModule.markSynced(JSON.stringify(dbIds));
      return result as number;
    } catch (e) {
      console.error('[NativeSqlite] markSynced failed:', e);
      return 0;
    }
  }

  async cleanupSynced(daysOld: number = 7): Promise<number> {
    if (Platform.OS !== 'android') {
      console.warn('NativeSqlite only works on Android');
      return 0;
    }
    
    try {
      const result = await NativeSqliteModule.cleanupSynced(daysOld);
      return result as number;
    } catch (e) {
      console.error('[NativeSqlite] cleanupSynced failed:', e);
      return 0;
    }
  }

  async getUnsyncedCount(userId?: string): Promise<number> {
    if (Platform.OS !== 'android') {
      console.warn('NativeSqlite only works on Android');
      return 0;
    }
    
    try {
      const result = await NativeSqliteModule.getUnsyncedCount(userId || null);
      return result as number;
    } catch (e) {
      console.error('[NativeSqlite] getUnsyncedCount failed:', e);
      return 0;
    }
  }

  async databaseExists(): Promise<boolean> {
    if (Platform.OS !== 'android') {
      return false;
    }

    try {
      const result = await NativeSqliteModule.databaseExists();
      return result as boolean;
    } catch (e) {
      return false;
    }
  }

  async deleteByDeviceId(deviceId: string): Promise<number> {
    if (Platform.OS !== 'android') {
      console.warn('NativeSqlite only works on Android');
      return 0;
    }

    try {
      const result = await NativeSqliteModule.deleteByDeviceId(deviceId);
      return result as number;
    } catch (e) {
      console.error('[NativeSqlite] deleteByDeviceId failed:', e);
      return 0;
    }
  }
}

export const nativeSqlite = new NativeSqlite();
