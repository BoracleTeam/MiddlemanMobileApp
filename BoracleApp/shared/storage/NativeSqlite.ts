/**
 * NativeSqlite.ts
 * Wrapper for native Room DB - delegates all operations to native layer
 */
import { NativeModules, Platform } from 'react-native';

const { BleModule } = NativeModules;

export class NativeSqlite {
  async batchInsert(_tableName: string, _records: any[]): Promise<number> {
    return 0;
  }

  async insertBlePayloads(payloads: any[]): Promise<number> {
    if (Platform.OS !== 'android' || !BleModule) {
      return 0;
    }
    try {
      const formatted = payloads.map(p => ({
        deviceId: p.device_id || p.deviceId || '',
        deviceName: p.device_name || p.deviceName,
        metricType: p.metric_type || p.metricType || '',
        value: p.value || 0,
        unit: p.unit || '',
        timestamp: p.timestamp || Date.now(),
      }));
      const result = await new Promise<number>((resolve, reject) => {
        BleModule.upsertPayloads(JSON.stringify(formatted), {
          resolve: (count: number) => resolve(count),
          reject: (err: any) => reject(err)
        });
      });
      return result;
    } catch (e) {
      console.warn('[NativeSqlite] insertBlePayloads failed:', e);
      return 0;
    }
  }

  async getUnsyncedPayloads(limit: number = 100): Promise<any[]> {
    if (Platform.OS !== 'android' || !BleModule) {
      return [];
    }
    try {
      const result = await new Promise<any[]>((resolve, reject) => {
        BleModule.getUnsyncedPayloads(limit, {
          resolve: (data: any[]) => resolve(data || []),
          reject: (err: any) => reject(err)
        });
      });
      return result;
    } catch (e) {
      console.warn('[NativeSqlite] getUnsyncedPayloads failed:', e);
      return [];
    }
  }

  async markSynced(ids: number[]): Promise<number> {
    if (Platform.OS !== 'android' || !BleModule) {
      return 0;
    }
    try {
      const result = await new Promise<number>((resolve, reject) => {
        BleModule.markPayloadsSynced(JSON.stringify(ids), {
          resolve: (count: number) => resolve(count),
          reject: (err: any) => reject(err)
        });
      });
      return result;
    } catch (e) {
      console.warn('[NativeSqlite] markSynced failed:', e);
      return 0;
    }
  }

  async cleanupSynced(_days?: number): Promise<number> {
    return 0;
  }

  async getUnsyncedCount(): Promise<number> {
    if (Platform.OS !== 'android' || !BleModule) {
      return 0;
    }
    try {
      const result = await new Promise<number>((resolve, reject) => {
        BleModule.getUnsyncedPayloadCount({
          resolve: (count: number) => resolve(count),
          reject: (err: any) => reject(err)
        });
      });
      return result;
    } catch (e) {
      console.warn('[NativeSqlite] getUnsyncedCount failed:', e);
      return 0;
    }
  }

  async databaseExists(): Promise<boolean> {
    return true;
  }

  async deleteByDeviceId(deviceId: string): Promise<number> {
    if (Platform.OS !== 'android' || !BleModule) {
      return 0;
    }
    try {
      const result = await new Promise<number>((resolve, reject) => {
        BleModule.deletePayloadsByDevice(deviceId, {
          resolve: (count: number) => resolve(count),
          reject: (err: any) => reject(err)
        });
      });
      return result;
    } catch (e) {
      console.warn('[NativeSqlite] deleteByDeviceId failed:', e);
      return 0;
    }
  }

  async executeSql(_sql: string, _params?: any[]): Promise<any[]> {
    console.warn('[NativeSqlite] executeSql not supported');
    return [];
  }

  async ensureTable(): Promise<void> {}
}

export const nativeSqlite = new NativeSqlite();
export default nativeSqlite;

export const NativeSqliteModule = nativeSqlite;
