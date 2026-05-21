/**
 * ExpoSqliteService.ts
 * Wrapper for native Room DB - delegates all operations to native layer
 */

import { Platform } from 'react-native';
import { getSyncModule } from '@/services/NativeModuleBridge';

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

class ExpoSqliteServiceImpl {
  async init(): Promise<void> {
    console.log('[ExpoSqliteService] Delegating to native Room DB');
  }

  async insertBlePayloads(payloads: PayloadRecord[]): Promise<number> {
    const SyncModule = getSyncModule();
    if (Platform.OS !== 'android' || !SyncModule) {
      return 0;
    }
    try {
      let inserted = 0;
      for (const p of payloads) {
        const rawPacketId = `raw_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const payloadJson = JSON.stringify({
          device_id: p.device_id || '',
          device_name: p.device_name || '',
          metric_type: p.metric_type || '',
          value: typeof p.payload_json === 'string' ? JSON.parse(p.payload_json).value : 0,
          unit: p.unit || '',
          timestamp: p.timestamp || Date.now(),
        });
        await SyncModule.insertRawPacket(rawPacketId, payloadJson, 'json');
        inserted++;
      }
      return inserted;
    } catch (e) {
      console.warn('[ExpoSqliteService] insertBlePayloads failed:', e);
      return 0;
    }
  }

  async batchInsert(payloads: PayloadRecord[], _userId: string): Promise<number> {
    return this.insertBlePayloads(payloads);
  }

  async getUnsyncedPayloads(limit: number = 100): Promise<PayloadRecord[]> {
    const SyncModule = getSyncModule();
    if (Platform.OS !== 'android' || !SyncModule) {
      return [];
    }
    try {
      const result = await SyncModule.getUnsyncedRawPackets(limit);
      return (result || []).map((p: any) => {
        try {
          const parsed = JSON.parse(p.payload);
          return {
            id: p.rawPacketId,
            device_id: parsed.device_id,
            device_name: parsed.device_name,
            metric_type: parsed.metric_type,
            payload_json: JSON.stringify({ value: parsed.value, unit: parsed.unit, timestamp: parsed.timestamp }),
            unit: parsed.unit,
            timestamp: parsed.timestamp,
          };
        } catch {
          return {
            id: p.rawPacketId,
            payload_json: p.payload,
            timestamp: p.createdAt,
          };
        }
      });
    } catch (e) {
      console.warn('[ExpoSqliteService] getUnsyncedPayloads failed:', e);
      return [];
    }
  }

  async markSynced(ids: number[]): Promise<number> {
    const SyncModule = getSyncModule();
    if (Platform.OS !== 'android' || !SyncModule) {
      return 0;
    }
    try {
      const stringIds = ids.map(id => id.toString()).join(',');
      const result = await SyncModule.markRawPacketsSynced(stringIds);
      return typeof result === 'number' ? result : 0;
    } catch (e) {
      console.warn('[ExpoSqliteService] markSynced failed:', e);
      return 0;
    }
  }

  async getUnsyncedCount(): Promise<number> {
    const SyncModule = getSyncModule();
    if (Platform.OS !== 'android' || !SyncModule) {
      return 0;
    }
    try {
      const result = await SyncModule.getUnsyncedRawPacketCount();
      return typeof result === 'number' ? result : 0;
    } catch (e) {
      console.warn('[ExpoSqliteService] getUnsyncedCount failed:', e);
      return 0;
    }
  }

  async cleanupSynced(_days?: number): Promise<number> {
    return 0;
  }

  async databaseExists(): Promise<boolean> {
    return true;
  }

  async executeSql(_sql: string, _params?: any[]): Promise<any[]> {
    console.warn('[ExpoSqliteService] executeSql not supported - use native methods directly');
    return [];
  }

  getDatabase(): any {
    return null;
  }
}

export const expoSqliteService = new ExpoSqliteServiceImpl();
export default expoSqliteService;
