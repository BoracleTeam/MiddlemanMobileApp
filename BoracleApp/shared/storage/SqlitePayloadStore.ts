/**
 * SqlitePayloadStore.ts
 * Wrapper for native Room DB - delegates all operations to native layer via TurboModule
 * Uses health_observations table for all data (BLE and Health Connect)
 */
import { NativeModules, Platform } from 'react-native';

const { BleModule } = NativeModules;

export interface HealthObservationRecord {
  observationId?: string;
  deviceId?: string;
  metricType?: string;
  metricKey?: string;
  value?: number;
  unit?: string | null;
  timestamp?: number;
}

export class SqlitePayloadStore {
  private currentUserId: string | null = null;
  private initDone = false;

  async init(): Promise<void> {
    if (this.initDone) return;
    this.initDone = true;
  }

  setCurrentUserId(userId: string) {
    this.currentUserId = userId;
  }

  // Insert observations (used by both BLE and Health Connect)
  async insertBlePayloads(payloads: any[]): Promise<number> {
    return this.insertHealthObservations(payloads);
  }

  async insertHealthObservations(observations: any[]): Promise<number> {
    if (Platform.OS !== 'android' || !BleModule) {
      return 0;
    }
    try {
      const formatted = observations.map(obs => ({
        deviceId: obs.deviceId || obs.device_id || 'healthconnect:android',
        metricKey: obs.metricType || obs.metric_type || obs.metricKey || obs.metric_type || '',
        value: typeof obs.value === 'number' ? obs.value :
               (obs.payload?.value != null ? obs.payload.value :
               (obs.payload_json && typeof obs.payload_json === 'string' ? JSON.parse(obs.payload_json).value : 0)),
        unit: obs.unit || '',
        timestamp: obs.timestamp || obs.captured_at || Date.now(),
      }));
      console.log('[SqlitePayloadStore] insertHealthObservations: count=' + formatted.length + ', first=' + JSON.stringify(formatted[0]));
      const result = await BleModule.upsertHealthObservations(JSON.stringify(formatted));
      return typeof result === 'number' ? result : 0;
    } catch (e) {
      console.warn('[SqlitePayloadStore] insertHealthObservations failed:', e);
      return 0;
    }
  }

  async getUnsyncedPayloads(limit: number = 100): Promise<HealthObservationRecord[]> {
    return this.getUnsyncedHealthObservations(limit);
  }

  async getUnsyncedHealthObservations(limit: number = 100): Promise<HealthObservationRecord[]> {
    if (Platform.OS !== 'android' || !BleModule) {
      return [];
    }
    try {
      const result: any[] = await BleModule.getUnsyncedHealthObservations(limit);
      return (result || []).map(obs => ({
        observationId: obs.observationId,
        deviceId: obs.deviceId,
        metricKey: obs.metricKey,
        value: parseFloat(obs.value),
        unit: obs.unit,
        timestamp: obs.capturedAt,
      }));
    } catch (e) {
      console.warn('[SqlitePayloadStore] getUnsyncedHealthObservations failed:', e);
      return [];
    }
  }

  async markSynced(ids: string[]): Promise<number> {
    return this.markHealthObservationsSynced(ids);
  }

  async markHealthObservationsSynced(observationIds: string[]): Promise<number> {
    if (Platform.OS !== 'android' || !BleModule) {
      return 0;
    }
    try {
      const result = await BleModule.markHealthObservationsSynced(JSON.stringify(observationIds));
      return typeof result === 'number' ? result : 0;
    } catch (e) {
      console.warn('[SqlitePayloadStore] markHealthObservationsSynced failed:', e);
      return 0;
    }
  }

  async getUnsyncedCount(): Promise<number> {
    if (Platform.OS !== 'android' || !BleModule) {
      return 0;
    }
    try {
      const result = await BleModule.getUnsyncedHealthObservationsCount();
      return typeof result === 'number' ? result : 0;
    } catch (e) {
      console.warn('[SqlitePayloadStore] getUnsyncedCount failed:', e);
      return 0;
    }
  }

  async cleanupSynced(_daysOld?: number): Promise<number> {
    return 0;
  }

  async databaseExists(): Promise<boolean> {
    return true;
  }

  async deleteByDeviceId(deviceId: string): Promise<number> {
    return 0;
  }

  async executeSql(_sql: string, _params?: any[]): Promise<any> {
    console.warn('[SqlitePayloadStore] executeSql not supported');
    return [];
  }

  async ensureTable(): Promise<void> {}

  async getDatabaseSizeBytes(): Promise<number> {
    return 0;
  }

  // Read observations for charts (used by HomeScreen)
  async recentByMetric(metricType: string, limit: number, since: number): Promise<any[]> {
    if (Platform.OS !== 'android' || !BleModule) {
      return [];
    }
    try {
      const endTime = Date.now();
      // Get all observations (synced + unsynced) for this metric since the given time
      const result: any[] = await BleModule.getObservationsForChart('all', metricType, since, endTime);
      console.log(`[SqlitePayloadStore] recentByMetric ${metricType}: received ${result.length} records, since=${since} (${new Date(since).toISOString()}), end=${endTime} (${new Date(endTime).toISOString()})`);
      if (result.length > 0) {
        console.log(`[SqlitePayloadStore] first record keys: ${Object.keys(result[0]).join(', ')}, metricKey=${result[0].metricKey}`);
      }
      return (result || [])
        .filter(obs => {
          const ts = obs.capturedAt ?? obs.timestamp;
          return obs.metricKey === metricType && ts >= since;
        })
        .sort((a, b) => {
          const aTs = a.capturedAt ?? a.timestamp;
          const bTs = b.capturedAt ?? b.timestamp;
          return bTs - aTs;
        })
        .slice(0, limit)
        .map(obs => ({
          timestamp: obs.capturedAt ?? obs.timestamp,
          value: obs.value,
          unit: obs.unit,
          device_id: obs.deviceId,
        }));
    } catch (e) {
      console.warn('[SqlitePayloadStore] recentByMetric failed:', e);
      return [];
    }
  }

  async totalPayloadCount(): Promise<number> {
    return 0;
  }

  async quarantinedCount(): Promise<number> {
    return 0;
  }

  async latestPayloadTimestamp(): Promise<number | null> {
    return null;
  }

  async distinctDeviceCount(): Promise<number> {
    return 0;
  }

  async countByTimestampRange(start: number, end: number): Promise<number> {
    return 0;
  }
}

export const sqlitePayloadStore = new SqlitePayloadStore();
export default sqlitePayloadStore;
