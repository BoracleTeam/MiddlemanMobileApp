/**
 * NativeSqlite.ts
 * Wrapper for native Room DB - delegates all operations to native layer
 */
import { Platform } from 'react-native';
import { getSyncModule } from '@/services/NativeModuleBridge';

export class NativeSqlite {
  async batchInsert(_tableName: string, _records: any[]): Promise<number> {
    return 0;
  }

  async insertBlePayloads(payloads: any[]): Promise<number> {
    const SyncModule = getSyncModule();
    if (Platform.OS !== 'android' || !SyncModule) {
      return 0;
    }
    try {
      let inserted = 0;
      for (const p of payloads) {
        const rawPacketId = `raw_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const payloadJson = JSON.stringify({
          device_id: p.device_id || p.deviceId || '',
          device_name: p.device_name || p.deviceName || '',
          metric_type: p.metric_type || p.metricType || '',
          value: p.value || 0,
          unit: p.unit || '',
          timestamp: p.timestamp || Date.now(),
        });
        await SyncModule.insertRawPacket(rawPacketId, payloadJson, 'json');
        inserted++;
      }
      return inserted;
    } catch (e) {
      console.warn('[NativeSqlite] insertBlePayloads failed:', e);
      return 0;
    }
  }

  async getUnsyncedPayloads(limit: number = 100): Promise<any[]> {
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
            deviceId: parsed.device_id || parsed.deviceId,
            deviceName: parsed.device_name || parsed.deviceName,
            metricType: parsed.metric_type || parsed.metricType,
            value: parsed.value,
            unit: parsed.unit,
            timestamp: parsed.timestamp,
          };
        } catch {
          return {
            id: p.rawPacketId,
            payload: p.payload,
          };
        }
      });
    } catch (e) {
      console.warn('[NativeSqlite] getUnsyncedPayloads failed:', e);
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
      console.warn('[NativeSqlite] markSynced failed:', e);
      return 0;
    }
  }

  async cleanupSynced(_days?: number): Promise<number> {
    return 0;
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
      console.warn('[NativeSqlite] getUnsyncedCount failed:', e);
      return 0;
    }
  }

  async databaseExists(): Promise<boolean> {
    return true;
  }

  async deleteByDeviceId(_deviceId: string): Promise<number> {
    // Not directly supported - would need custom implementation
    return 0;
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
