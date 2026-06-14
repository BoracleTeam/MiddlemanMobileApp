/**
 * SqlitePayloadStore.ts
 *
 * Platform-aware wrapper for native database storage:
 * - Android: delegates to BleModule (Kotlin Room DB via NativeModules)
 * - iOS: delegates to BoracleDBModule (Swift SQLite.swift via LocalPods)
 *
 * Uses health_observations table for all data (BLE, Health Connect, HealthKit, Manual).
 * All operations go through native modules for performance (SQLite triggers work at DB level).
 */
import { Platform } from 'react-native';
import { getBleModule, getBoracleDBModule } from '@/services/NativeModuleBridge';

export interface HealthObservationRecord {
  observationId?: string;
  deviceId?: string;
  metricType?: string;
  metricKey?: string;
  value?: number;
  unit?: string | null;
  timestamp?: number;
}

/** Returns the appropriate native DB module for the current platform */
function getNativeDBModule(): any | undefined {
  if (Platform.OS === 'android') {
    return getBleModule();
  }
  return getBoracleDBModule();
}

export class SqlitePayloadStore {
  private currentUserId: string | null = null;
  private initDone = false;

  async init(): Promise<void> {
    if (this.initDone) return;
    this.initDone = true;

    if (Platform.OS === 'ios') {
      try {
        const mod = getNativeDBModule();
        if (mod && mod.initializeDatabase) {
          await mod.initializeDatabase();
          console.log('[SqlitePayloadStore] iOS BoracleDBModule initialized');
        }
      } catch (e) {
        console.warn('[SqlitePayloadStore] iOS init failed:', e);
      }
    }
  }

  setCurrentUserId(userId: string) {
    this.currentUserId = userId;
  }

  // ═══════════════════════════════════════════════════════════════════
  // Health Observations (Core — BLE, HealthKit, Health Connect all use this)
  // ═══════════════════════════════════════════════════════════════════

  async insertBlePayloads(payloads: any[]): Promise<number> {
    return this.insertHealthObservations(payloads);
  }

  async insertHealthObservations(observations: any[]): Promise<number> {
    const mod = getNativeDBModule();
    if (!mod) return 0;

    try {
      const formatted = observations.map((obs: any) => ({
        deviceId: obs.deviceId || obs.device_id || this.getDefaultDeviceId(),
        metricKey: obs.metricKey || obs.metric_type || obs.metricType || '',
        value: typeof obs.value === 'number' ? obs.value
          : (obs.payload && obs.payload.value != null ? obs.payload.value
          : (obs.payload_json && typeof obs.payload_json === 'string'
            ? JSON.parse(obs.payload_json).value : 0)),
        unit: obs.unit || '',
        timestamp: obs.timestamp || obs.captured_at || Date.now(),
        valueType: 'NUMBER',
        rawRef: obs.rawRef || null,
      }));

      console.log('[SqlitePayloadStore] insertHealthObservations: count=' + formatted.length);

      // iOS: BoracleDBModule.upsertHealthObservations takes a Swift [[String:Any]] array
      // Android: BleModule.upsertHealthObservations takes a JSON string
      if (Platform.OS === 'android') {
        if (mod.upsertHealthObservations) {
          const jsonStr = JSON.stringify(formatted);
          const result = await mod.upsertHealthObservations(jsonStr);
          return typeof result === 'number' ? result : 0;
        }
      } else if (Platform.OS === 'ios') {
        if (mod.upsertHealthObservations) {
          const result = await mod.upsertHealthObservations(formatted);
          return typeof result === 'number' ? result : 0;
        }
      }
      return 0;
    } catch (e) {
      console.warn('[SqlitePayloadStore] insertHealthObservations failed:', e);
      return 0;
    }
  }

  async getUnsyncedPayloads(limit: number = 100): Promise<HealthObservationRecord[]> {
    return this.getUnsyncedHealthObservations(limit);
  }

  async getUnsyncedHealthObservations(limit: number = 100): Promise<HealthObservationRecord[]> {
    const mod = getNativeDBModule();
    if (!mod) return [];

    try {
      let result: any[];
      if (Platform.OS === 'android' && mod.getUnsyncedHealthObservations) {
        result = await mod.getUnsyncedHealthObservations(limit);
      } else if (Platform.OS === 'ios' && mod.getUnsyncedHealthObservations) {
        result = await mod.getUnsyncedHealthObservations(limit);
      } else {
        return [];
      }
      return this.mapObservations(result || []);
    } catch (e) {
      console.warn('[SqlitePayloadStore] getUnsyncedHealthObservations failed:', e);
      return [];
    }
  }

  async markSynced(ids: string[]): Promise<number> {
    return this.markHealthObservationsSynced(ids);
  }

  async markHealthObservationsSynced(observationIds: string[]): Promise<number> {
    const mod = getNativeDBModule();
    if (!mod) return 0;

    try {
      let result: any;
      if (Platform.OS === 'android' && mod.markHealthObservationsSynced) {
        const jsonStr = JSON.stringify(observationIds);
        result = await mod.markHealthObservationsSynced(jsonStr);
      } else if (Platform.OS === 'ios' && mod.markHealthObservationsSynced) {
        result = await mod.markHealthObservationsSynced(observationIds);
      } else {
        return 0;
      }
      return typeof result === 'number' ? result : 0;
    } catch (e) {
      console.warn('[SqlitePayloadStore] markHealthObservationsSynced failed:', e);
      return 0;
    }
  }

  async getUnsyncedCount(): Promise<number> {
    const mod = getNativeDBModule();
    if (!mod) return 0;

    try {
      let result: any;
      if (Platform.OS === 'android' && mod.getUnsyncedHealthObservationsCount) {
        result = await mod.getUnsyncedHealthObservationsCount();
      } else if (Platform.OS === 'ios' && mod.getUnsyncedHealthObservationsCount) {
        result = await mod.getUnsyncedHealthObservationsCount();
      } else {
        return 0;
      }
      return typeof result === 'number' ? result : 0;
    } catch (e) {
      console.warn('[SqlitePayloadStore] getUnsyncedCount failed:', e);
      return 0;
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // Chart queries
  // ═══════════════════════════════════════════════════════════════════

  async recentByMetric(metricType: string, limit: number, since: number): Promise<any[]> {
    const mod = getNativeDBModule();
    if (!mod) return [];

    try {
      const endTime = Date.now();
      let result: any[];

      if (Platform.OS === 'android' && mod.getObservationsForChart) {
        result = await mod.getObservationsForChart('all', metricType, since, endTime);
      } else if (Platform.OS === 'ios' && mod.getObservationsForChartAllDevices) {
        result = await mod.getObservationsForChartAllDevices(metricType, since, endTime);
      } else {
        return [];
      }

      console.log('[SqlitePayloadStore] recentByMetric ' + metricType + ': received ' + result.length + ' records');

      return (result || [])
        .filter((obs: any) => {
          const ts = obs.capturedAt ?? obs.timestamp;
          return obs.metricKey === metricType && ts >= since;
        })
        .sort((a: any, b: any) => {
          const aTs = a.capturedAt ?? a.timestamp;
          const bTs = b.capturedAt ?? b.timestamp;
          return bTs - aTs;
        })
        .slice(0, limit)
        .map((obs: any) => ({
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

  // ═══════════════════════════════════════════════════════════════════
  // Database stats
  // ═══════════════════════════════════════════════════════════════════

  async cleanupSynced(_daysOld?: number): Promise<number> {
    return 0;
  }

  async databaseExists(): Promise<boolean> {
    const mod = getNativeDBModule();
    if (!mod) return false;
    try {
      if (Platform.OS === 'android' && mod.getTotalObservationCount) {
        const r = await mod.getTotalObservationCount();
        return typeof r === 'number';
      } else if (Platform.OS === 'ios' && mod.getTotalObservationCount) {
        const r = await mod.getTotalObservationCount();
        return typeof r === 'number';
      }
      return false;
    } catch {
      return false;
    }
  }

  async deleteByDeviceId(_deviceId: string): Promise<number> {
    return 0;
  }

  async executeSql(_sql: string, _params?: any[]): Promise<any> {
    console.warn('[SqlitePayloadStore] executeSql not supported - use native methods');
    return [];
  }

  async ensureTable(): Promise<void> {}

  async getDatabaseSizeBytes(): Promise<number> {
    return 0;
  }

  async totalPayloadCount(): Promise<number> {
    const mod = getNativeDBModule();
    if (!mod) return 0;
    try {
      let result: any;
      if (Platform.OS === 'android' && mod.getTotalObservationCount) {
        result = await mod.getTotalObservationCount();
      } else if (Platform.OS === 'ios' && mod.getTotalObservationCount) {
        result = await mod.getTotalObservationCount();
      } else {
        return 0;
      }
      return typeof result === 'number' ? result : 0;
    } catch {
      return 0;
    }
  }

  async quarantinedCount(): Promise<number> { return 0; }
  async latestPayloadTimestamp(): Promise<number | null> { return null; }
  async distinctDeviceCount(): Promise<number> { return 0; }
  async countByTimestampRange(_start: number, _end: number): Promise<number> { return 0; }

  // Aliases for places that call unsyncedCount() instead of getUnsyncedCount()
  async unsyncedCount(): Promise<number> { return this.getUnsyncedCount(); }

  // Alias for batch insert (called from healthkit/healthconnect/ble hooks)
  async batchInsert(payloads: any[], _options?: { skipContractValidation?: boolean }): Promise<number> {
    return this.insertHealthObservations(payloads);
  }

  // ═══════════════════════════════════════════════════════════════════
  // Helpers
  // ═══════════════════════════════════════════════════════════════════

  private mapObservations(result: any[]): HealthObservationRecord[] {
    return (result || []).map((obs: any) => ({
      observationId: obs.observationId,
      deviceId: obs.deviceId,
      metricKey: obs.metricKey,
      value: parseFloat(obs.value),
      unit: obs.unit,
      timestamp: obs.capturedAt,
    }));
  }

  private getDefaultDeviceId(): string {
    if (Platform.OS === 'ios') {
      return 'VIRTUAL_HEALTH_KIT';
    }
    return 'healthconnect:android';
  }
}

export const sqlitePayloadStore = new SqlitePayloadStore();
export default sqlitePayloadStore;
