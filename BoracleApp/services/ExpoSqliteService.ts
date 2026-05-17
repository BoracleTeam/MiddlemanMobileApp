/**
 * ExpoSqliteService.ts
 * Wrapper for native Room DB - delegates all operations to native layer
 */

import { NativeModules, Platform } from 'react-native';

export interface PayloadRecord {
  id?: number;
  device_id?: string;
  device_name?: string | null;
  metric_type?: string;
  payload_json?: string;
  unit?: string | null;
  timestamp?: number;
  user_id?: string | null;
  retry_count?: number;
}

export interface UnsyncedPayload {
  id: number;
  payload: any;
  timestamp: number;
}

export interface BleReading {
  deviceId: string;
  metricType: string;
  value: number;
  unit: string;
  timestamp: number;
}

const { BleModule } = NativeModules;

class ExpoSqliteServiceImpl {
  async init(): Promise<void> {
    console.log('[ExpoSqliteService] Delegating to native Room DB');
  }

  async insertBlePayloads(payloads: PayloadRecord[]): Promise<number> {
    if (Platform.OS !== 'android' || !BleModule) {
      return 0;
    }
    try {
      const formatted = payloads.map(p => ({
        deviceId: p.device_id || '',
        deviceName: p.device_name,
        metricType: p.metric_type || '',
        value: typeof p.payload_json === 'string' ? JSON.parse(p.payload_json).value : 0,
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
      console.warn('[ExpoSqliteService] insertBlePayloads failed:', e);
      return 0;
    }
  }

  async batchInsert(payloads: PayloadRecord[], _userId: string): Promise<number> {
    return this.insertBlePayloads(payloads);
  }

  async getUnsyncedPayloads(limit: number = 100): Promise<PayloadRecord[]> {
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
      return result.map(p => ({
        id: p.id,
        device_id: p.deviceId,
        device_name: p.deviceName,
        metric_type: p.metricType,
        payload_json: JSON.stringify({ value: p.value, unit: p.unit, timestamp: p.timestamp }),
        unit: p.unit,
        timestamp: p.timestamp,
      }));
    } catch (e) {
      console.warn('[ExpoSqliteService] getUnsyncedPayloads failed:', e);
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
      console.warn('[ExpoSqliteService] markSynced failed:', e);
      return 0;
    }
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
      console.warn('[ExpoSqliteService] getUnsyncedCount failed:', e);
      return 0;
    }
  }

  async cleanupSynced(_days?: number): Promise<number> {
    // Could implement if needed
    return 0;
  }

  async databaseExists(): Promise<boolean> {
    return true;
  }

  async executeSql(_sql: string, _params?: any[]): Promise<any[]> {
    // Complex queries not supported via this wrapper
    console.warn('[ExpoSqliteService] executeSql not supported - use native methods directly');
    return [];
  }

  getDatabase(): any {
    // Return null - complex queries should use native methods
    return null;
  }
}

export const expoSqliteService = new ExpoSqliteServiceImpl();
export default expoSqliteService;
