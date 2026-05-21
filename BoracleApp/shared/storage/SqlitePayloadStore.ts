/**
 * SqlitePayloadStore.ts
 * Wrapper for native Room DB - delegates all operations to native layer via TurboModule
 * Uses health_observations table for all data (BLE and Health Connect)
 */
import { NativeModules, Platform } from 'react-native';
import { getDataModule } from '@/services/NativeModuleBridge';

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
    const DataModule = getDataModule();
    if (Platform.OS !== 'android' || !DataModule) {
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
      const result = await DataModule.upsertHealthObservations(JSON.stringify(formatted));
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
    const DataModule = getDataModule();
    if (Platform.OS !== 'android' || !DataModule) {
      return [];
    }
    try {
      const result: any[] = await DataModule.getUnsyncedHealthObservations(limit);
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
    const DataModule = getDataModule();
    if (Platform.OS !== 'android' || !DataModule) {
      return 0;
    }
    try {
      const result = await DataModule.markHealthObservationsSynced(JSON.stringify(observationIds));
      return typeof result === 'number' ? result : 0;
    } catch (e) {
      console.warn('[SqlitePayloadStore] markHealthObservationsSynced failed:', e);
      return 0;
    }
  }

  async getUnsyncedCount(): Promise<number> {
    const DataModule = getDataModule();
    if (Platform.OS !== 'android' || !DataModule) {
      return 0;
    }
    try {
      const result = await DataModule.getUnsyncedHealthObservationsCount();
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
    const DataModule = getDataModule();
    if (Platform.OS !== 'android' || !DataModule) {
      return [];
    }
    try {
      const endTime = Date.now();
      const result: any[] = await DataModule.getObservationsForChart('all', metricType, since, endTime);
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

  // Get latest payload for a metric (for vitals screen)
  async latestByMetric(metricType: string): Promise<any | null> {
    const DataModule = getDataModule();
    if (Platform.OS !== 'android' || !DataModule) {
      return null;
    }
    try {
      const since = Date.now() - 7 * 24 * 60 * 60 * 1000; // Last 7 days
      const result: any[] = await DataModule.getObservationsForChart('all', metricType, since, Date.now());
      if (result.length === 0) return null;
      const latest = result[0];
      return {
        device_id: latest.deviceId,
        device_name: null,
        metric_type: latest.metricKey,
        payload: { value: parseFloat(latest.value) },
        unit: latest.unit,
        timestamp: latest.capturedAt,
      };
    } catch (e) {
      console.warn('[SqlitePayloadStore] latestByMetric failed:', e);
      return null;
    }
  }

  /**
   * Get observations grouped by source (deviceId) for comparison mode
   * Returns all raw observations without is_canonical filter
   * Each bucket contains an array of sources with their avg/min/max values
   * 
   * @param metricType - the metric key (e.g., 'HEART_RATE')
   * @param since - start timestamp in ms
   * @param until - end timestamp in ms
   * @param bucketMinutes - bucket size in minutes (60 for 1d view, 1440 for 1w view)
   */
  async getBySourceForChart(metricType: string, since: number, until: number, bucketMinutes: number = 60): Promise<any[]> {
    const DataModule = getDataModule();
    if (Platform.OS !== 'android' || !DataModule) {
      return [];
    }
    try {
      const result: any[] = await DataModule.getObservationsBySourceForChart(metricType, since, until, bucketMinutes);
      console.log(`[SqlitePayloadStore] getBySourceForChart ${metricType}: received ${result.length} buckets, since=${since}, until=${until}`);
      return result || [];
    } catch (e) {
      console.warn('[SqlitePayloadStore] getBySourceForChart failed:', e);
      return [];
    }
  }

  /**
   * Get canonical observations only (is_canonical = 1) for "Tất cả" tab
   * Returns aggregated data with only the resolved/canonical records
   */
  async getCanonicalForChart(metricType: string, since: number, until: number, bucketMinutes: number = 60): Promise<any[]> {
    const DataModule = getDataModule();
    if (Platform.OS !== 'android' || !DataModule) {
      return [];
    }
    try {
      const result: any[] = await DataModule.getCanonicalObservationsForChart(metricType, since, until, bucketMinutes);
      console.log(`[SqlitePayloadStore] getCanonicalForChart ${metricType}: received ${result.length} buckets`);
      return result || [];
    } catch (e) {
      console.warn('[SqlitePayloadStore] getCanonicalForChart failed:', e);
      return [];
    }
  }

  /**
   * Get all observations (including non-canonical) for "Theo nguồn" tab
   * Returns aggregated data from all sources without filtering by canonical
   */
  async getAllForChart(metricType: string, since: number, until: number, bucketMinutes: number = 60): Promise<any[]> {
    const DataModule = getDataModule();
    if (Platform.OS !== 'android' || !DataModule) {
      return [];
    }
    try {
      const result: any[] = await DataModule.getAllObservationsForChart(metricType, since, until, bucketMinutes);
      console.log(`[SqlitePayloadStore] getAllForChart ${metricType}: received ${result.length} buckets`);
      return result || [];
    } catch (e) {
      console.warn('[SqlitePayloadStore] getAllForChart failed:', e);
      return [];
    }
  }

  // Soft delete a payload
  async softDeletePayload(_dbId: number): Promise<void> {
    // Resolution now happens in Kotlin Native
    console.warn('[SqlitePayloadStore] softDeletePayload: not implemented - use Kotlin Native');
  }

  // Debug resolution status
  async debugResolutionStatus(daysBack: number = 7): Promise<any> {
    const DataModule = getDataModule();
    
    if (Platform.OS !== 'android' || !DataModule) {
      return null;
    }
    
    const endTime = Date.now();
    const startTime = endTime - (daysBack * 24 * 60 * 60 * 1000);
    
    try {
      const status = await DataModule.debugResolutionStatus(startTime, endTime);
      console.log('[SqlitePayloadStore] Resolution Status:', {
        pendingTotal: status.pendingCount,
        pendingInWindow: status.pendingInWindow,
        canonical: status.canonicalCount,
        total: status.totalCount,
        stats: status.stats,
      });
      return status;
    } catch (e) {
      console.warn('[SqlitePayloadStore] debugResolutionStatus failed:', e);
      return null;
    }
  }

  // Get latest canonical observation for each metric (for Vitals tab)
  // Optimized: 1 query for all metrics instead of N queries
  async latestCanonicalByAllMetrics(_metricKeys: string[]): Promise<Map<string, any>> {
    const DataModule = getDataModule();
    const result = new Map<string, any>();
    
    if (Platform.OS !== 'android' || !DataModule) {
      return result;
    }
    
    try {
      const observations: any[] = await DataModule.getLatestCanonicalObservations();
      
      observations.forEach(obs => {
        if (obs && obs.metricKey) {
          result.set(obs.metricKey, {
            device_id: obs.deviceId,
            device_name: null,
            metric_type: obs.metricKey,
            payload: { value: parseFloat(obs.value) },
            unit: obs.unit,
            timestamp: obs.timestamp,
          });
        }
      });
      
      console.log(`[SqlitePayloadStore] latestCanonicalByAllMetrics: got ${observations.length} canonical observations`);
    } catch (e) {
      console.warn('[SqlitePayloadStore] latestCanonicalByAllMetrics failed:', e);
    }
    
    return result;
  }

  // Batch insert (alias for insertBlePayloads)
  async batchInsert(payloads: any[], _options?: any): Promise<number> {
    return this.insertBlePayloads(payloads);
  }

  // Get aggregated chart data for a metric (for Vitals chart screen)
  async getChartData(metricType: string, since: number, until: number, bucketMinutes: number = 60): Promise<any[]> {
    const DataModule = getDataModule();
    if (Platform.OS !== 'android' || !DataModule) {
      return [];
    }
    try {
      const result: any[] = await DataModule.getObservationsForChart('all', metricType, since, until);
      console.log(`[SqlitePayloadStore] getChartData ${metricType}: received ${result.length} records`);
      return result || [];
    } catch (e) {
      console.warn('[SqlitePayloadStore] getChartData failed:', e);
      return [];
    }
  }

  // Get latest reading for a specific metric
  async getLatestReading(metricType: string): Promise<any | null> {
    const DataModule = getDataModule();
    if (Platform.OS !== 'android' || !DataModule) {
      return null;
    }
    try {
      const since = Date.now() - 7 * 24 * 60 * 60 * 1000; // Last 7 days
      const result: any[] = await DataModule.getObservationsForChart('all', metricType, since, Date.now());
      if (result.length === 0) return null;
      
      // Sort by timestamp descending and get the latest
      const sorted = result.sort((a, b) => {
        const aTs = a.capturedAt ?? a.timestamp;
        const bTs = b.capturedAt ?? b.timestamp;
        return bTs - aTs;
      });
      const latest = sorted[0];
      
      return {
        device_id: latest.deviceId,
        device_name: null,
        metric_type: latest.metricKey,
        payload: { value: parseFloat(latest.value) },
        unit: latest.unit,
        timestamp: latest.capturedAt ?? latest.timestamp,
      };
    } catch (e) {
      console.warn('[SqlitePayloadStore] getLatestReading failed:', e);
      return null;
    }
  }
}

export const sqlitePayloadStore = new SqlitePayloadStore();
export default sqlitePayloadStore;
