/**
 * NativeDatabaseBridge - TypeScript wrapper cho Room Database Bridge
 * 
 * Architecture:
 * Native (Room) → Bridge → JS (display only)
 * 
 * - Native nhận BLE data → Insert vào Room
 * - JS gọi Bridge methods để lấy data hiển thị
 * - JS KHÔNG insert trực tiếp (trừ trường hợp Expo Go)
 */

import { Platform } from 'react-native';
import { getBleModule, getBoracleDBModule } from '@/services/NativeModuleBridge';

export interface ObservationDTO {
  id: string;
  deviceId: string;
  metricKey: string;
  value: number;
  unit?: string;
  timestamp: number;
  createdAt?: number;
  synced?: boolean;
  rawRef?: string;
}

export interface ChartObservation extends ObservationDTO {
  value: number;
}

class NativeDatabaseBridge {
  /**
   * Get observations for chart rendering
   */
  async getObservationsForChart(
    deviceId: string,
    metricKey: string,
    startTime: number,
    endTime: number
  ): Promise<ChartObservation[]> {
    const mod = Platform.OS === 'android' ? getBleModule() : getBoracleDBModule();
    if (!mod) return [];

    try {
      let results: any[];
      if (Platform.OS === 'android') {
        results = await mod.getObservationsForChart(deviceId, metricKey, startTime, endTime);
      } else {
        // iOS: use getObservationsForChartAllDevices — deviceId param ignored
        results = await mod.getObservationsForChartAllDevices(metricKey, startTime, endTime);
      }

      return (results || []).map((obs: any) => ({
        id: obs.observationId,
        deviceId: obs.deviceId,
        metricKey: obs.metricKey || obs.metricType,
        value: obs.value || 0,
        unit: obs.unit || '',
        timestamp: obs.capturedAt,
        createdAt: obs.createdAt,
        synced: obs.syncStatus === 1,
        rawRef: obs.rawRef,
      }));
    } catch (e) {
      console.error('[NativeDatabaseBridge] getObservationsForChart failed:', e);
      return [];
    }
  }

  /**
   * Get latest observation for a metric
   */
  async getLatestObservation(deviceId: string, metricKey: string): Promise<ObservationDTO | null> {
    if (Platform.OS !== 'android') return null;

    try {
      const result = await getBleModule().getLatestObservation(deviceId, metricKey);
      if (!result) return null;

      return {
        id: result.id || result.observationId,
        deviceId: result.deviceId,
        metricKey: result.metricKey || result.metricType,
        value: result.value || 0,
        unit: result.unit || '',
        timestamp: result.timestamp || result.capturedAt,
        synced: result.synced || result.syncStatus === 1,
      };
    } catch (e) {
      console.error('[NativeDatabaseBridge] getLatestObservation failed:', e);
      return null;
    }
  }

  /**
   * Get unsynced observations for upload
   */
  async getUnsyncedObservations(limit: number = 100): Promise<ObservationDTO[]> {
    const mod = Platform.OS === 'android' ? getBleModule() : getBoracleDBModule();
    if (!mod) return [];

    try {
      const results: any[] = await mod.getUnsyncedHealthObservations(limit);
      return (results || []).map((obs: any) => ({
        id: obs.observationId,
        deviceId: obs.deviceId,
        metricKey: obs.metricKey,
        value: obs.value || 0,
        unit: obs.unit || '',
        timestamp: obs.capturedAt,
        synced: obs.syncStatus === 1,
        rawRef: obs.rawRef,
      }));
    } catch (e) {
      console.error('[NativeDatabaseBridge] getUnsyncedObservations failed:', e);
      return [];
    }
  }

  /**
   * Mark observations as synced
   */
  async markObservationsSynced(ids: string[]): Promise<number> {
    const mod = Platform.OS === 'android' ? getBleModule() : getBoracleDBModule();
    if (!mod) return 0;

    try {
      if (Platform.OS === 'android') {
        return await mod.markObservationsSynced(ids.join(','));
      } else {
        return await mod.markHealthObservationsSynced(ids);
      }
    } catch (e) {
      console.error('[NativeDatabaseBridge] markObservationsSynced failed:', e);
      return 0;
    }
  }

  /**
   * Get observations in time range (all devices)
   */
  async getObservationsInRange(startTime: number, endTime: number): Promise<ObservationDTO[]> {
    const mod = Platform.OS === 'android' ? getBleModule() : getBoracleDBModule();
    if (!mod) return [];

    try {
      let results: any[];
      if (Platform.OS === 'android') {
        results = await mod.getObservationsInRange(startTime, endTime);
      } else {
        results = await mod.getObservationsInRange(startTime, endTime);
      }
      return (results || []).map((obs: any) => ({
        id: obs.observationId,
        deviceId: obs.deviceId,
        metricKey: obs.metricKey,
        value: obs.value || 0,
        unit: obs.unit || '',
        timestamp: obs.capturedAt,
        synced: obs.syncStatus === 1,
      }));
    } catch (e) {
      console.error('[NativeDatabaseBridge] getObservationsInRange failed:', e);
      return [];
    }
  }

  /**
   * Get unsynced count
   */
  async getUnsyncedCount(): Promise<number> {
    const mod = Platform.OS === 'android' ? getBleModule() : getBoracleDBModule();
    if (!mod) return 0;

    try {
      if (Platform.OS === 'android') {
        return await mod.getUnsyncedCount();
      } else {
        return await mod.getUnsyncedHealthObservationsCount();
      }
    } catch (e) {
      console.error('[NativeDatabaseBridge] getUnsyncedCount failed:', e);
      return 0;
    }
  }

  /**
   * Get total observation count
   */
  async getTotalObservationCount(): Promise<number> {
    const mod = Platform.OS === 'android' ? getBleModule() : getBoracleDBModule();
    if (!mod) return 0;

    try {
      return await mod.getTotalObservationCount();
    } catch (e) {
      console.error('[NativeDatabaseBridge] getTotalObservationCount failed:', e);
      return 0;
    }
  }
}

export const nativeDatabaseBridge = new NativeDatabaseBridge();
