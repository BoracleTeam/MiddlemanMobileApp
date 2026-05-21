/**
 * HealthDB.ts
 *
 * Bridge layer for NativeModules.HealthDBModule (Kotlin Android)
 *
 * Provides:
 * - getTodaySummary(): Promise<TodaySummary> - Get health summary for today from Room DB
 * - getMetricSummary(metricKey: string): Promise<MetricSummary> - Get summary for specific metric
 * - getRecentObservations(limit: number): Promise<Observation[]> - Get N recent observations
 * - getDatabaseStats(): Promise<DatabaseStats> - Get DB statistics
 *
 * Also provides typed event listeners for DB_UPDATED events from:
 * - BLE Buffer Flush (50 records)
 * - Health Connect Sync
 */

import { NativeModules, NativeEventEmitter, Platform } from 'react-native';

// ============================================================================
// Types
// ============================================================================

export interface ObservationValue {
  observationId?: string;
  metricKey: string;
  value: string;
  valueType?: string;
  unit?: string;
  capturedAt: number;
  deviceId?: string;
  label?: string;
}

export interface MetricStats {
  avg: number;
  min: number;
  max: number;
  count: number;
  firstAt?: number;
  lastAt?: number;
}

export interface MetricSummary {
  latest: ObservationValue | null;
  stats: MetricStats;
}

export interface MetricData {
  latest: ObservationValue;
  stats: MetricStats;
}

export interface TodayMetrics {
  [metricKey: string]: MetricData;
}

export interface TodaySummaryResult {
  date: string;
  metrics: TodayMetrics;
  summary: {
    totalObservations: number;
    metricsAvailable: string[];
    lastUpdated: number;
    uniqueDevices?: number;
  };
}

export interface DatabaseStats {
  totalObservations: number;
  unsyncedCount: number;
  dailySummaryCount: number;
}

export interface DBUpdatedEvent {
  timestamp: number;
  source: 'ble_buffer_flush' | 'health_connect_sync' | 'manual';
  rawPacketsInserted?: number;
  observationsInserted?: number;
}

// ============================================================================
// Native Module Access
// ============================================================================

interface HealthDBModuleInterface {
  getTodaySummary(): Promise<TodaySummaryResult>;
  getMetricSummary(metricKey: string): Promise<{
    metricKey: string;
    latest: ObservationValue | null;
    stats: MetricStats;
  }>;
  getRecentObservations(limit: number): Promise<ObservationValue[]>;
  getDatabaseStats(): Promise<DatabaseStats>;
  emitDbUpdatedEvent(): void;
}

function getHealthDBModule(): HealthDBModuleInterface | undefined {
  if (Platform.OS !== 'android') {
    console.warn('[HealthDB] Only available on Android');
    return undefined;
  }

  try {
    return NativeModules.HealthDBModule as HealthDBModuleInterface;
  } catch (e) {
    console.warn('[HealthDB] NativeModules.HealthDBModule not available:', e);
    return undefined;
  }
}

// ============================================================================
// Event Emitter
// ============================================================================

let eventEmitter: NativeEventEmitter | null = null;
const DB_UPDATED_EVENT = 'com.sangquangnqs.HealthDB.DB_UPDATED';
const listeners = new Map<string, Set<(event: DBUpdatedEvent) => void>>();

function getEventEmitter(): NativeEventEmitter | null {
  if (eventEmitter) return eventEmitter;

  if (Platform.OS !== 'android') return null;

  const module = NativeModules.HealthDBModule;
  if (!module || !(module as any).addListener) return null;

  try {
    eventEmitter = new NativeEventEmitter(module);
    return eventEmitter;
  } catch (e) {
    console.log('[HealthDB] Event emitter not available - DB_UPDATED events will not be received');
    return null;
  }
}

// ============================================================================
// API Functions
// ============================================================================

/**
 * getTodaySummary()
 *
 * Main API for HomeScreen "Bức tranh hôm nay"
 * Queries Room DB for all health observations from today
 * and returns aggregated summary with stats.
 *
 * @returns Promise<TodaySummaryResult> with metrics and summary stats
 *
 * Usage:
 *   const summary = await getTodaySummary();
 *   console.log(summary.metrics.HEART_RATE.latest.value);
 */
export async function getTodaySummary(): Promise<TodaySummaryResult | null> {
  const module = getHealthDBModule();
  if (!module) return null;

  try {
    const result = await module.getTodaySummary();
    return result as TodaySummaryResult;
  } catch (e) {
    console.error('[HealthDB] getTodaySummary failed:', e);
    return null;
  }
}

/**
 * getMetricSummary(metricKey)
 *
 * Get summary for a specific metric type.
 *
 * @param metricKey - Metric key (e.g., 'HEART_RATE', 'SPO2', 'TEMPERATURE')
 * @returns Promise with latest value and stats for that metric
 *
 * Usage:
 *   const hr = await getMetricSummary('HEART_RATE');
 */
export async function getMetricSummary(
  metricKey: string
): Promise<{ metricKey: string; latest: ObservationValue | null; stats: MetricStats } | null> {
  const module = getHealthDBModule();
  if (!module) return null;

  try {
    return await module.getMetricSummary(metricKey);
  } catch (e) {
    console.error('[HealthDB] getMetricSummary failed:', e);
    return null;
  }
}

/**
 * getRecentObservations(limit)
 *
 * Get the N most recent observations (regardless of day).
 *
 * @param limit - Maximum number of observations to return
 * @returns Promise<ObservationValue[]> array of recent observations
 *
 * Usage:
 *   const recent = await getRecentObservations(10);
 */
export async function getRecentObservations(limit: number = 50): Promise<ObservationValue[]> {
  const module = getHealthDBModule();
  if (!module) return [];

  try {
    return await module.getRecentObservations(limit);
  } catch (e) {
    console.error('[HealthDB] getRecentObservations failed:', e);
    return [];
  }
}

/**
 * getDatabaseStats()
 *
 * Get database statistics (total records, unsynced count, etc.)
 *
 * @returns Promise<DatabaseStats>
 *
 * Usage:
 *   const stats = await getDatabaseStats();
 *   console.log(`Total: ${stats.totalObservations}, Unsynced: ${stats.unsyncedCount}`);
 */
export async function getDatabaseStats(): Promise<DatabaseStats | null> {
  const module = getHealthDBModule();
  if (!module) return null;

  try {
    return await module.getDatabaseStats();
  } catch (e) {
    console.error('[HealthDB] getDatabaseStats failed:', e);
    return null;
  }
}

/**
 * forceRefresh()
 *
 * Manually trigger a DB_UPDATED event to cause UI to refresh.
 * Useful for testing or manual refresh scenarios.
 *
 * Usage:
 *   forceRefresh();
 */
export function forceRefresh(): void {
  const module = getHealthDBModule();
  if (!module) return;

  try {
    module.emitDbUpdatedEvent();
  } catch (e) {
    console.error('[HealthDB] forceRefresh failed:', e);
  }
}

// ============================================================================
// Event Subscription
// ============================================================================

type DBUpdatedListener = (event: DBUpdatedEvent) => void;

let subscriptionRef: { remove: () => void } | null = null;

/**
 * subscribeToDBUpdated(callback)
 *
 * Subscribe to DB_UPDATED events.
 * This is the key mechanism for reactive UI updates:
 * - Called when BLE buffer flushes 50 records to Room DB
 * - Called when Health Connect sync completes
 * - Called when manual refresh is triggered
 *
 * Returns an unsubscribe function.
 *
 * Usage:
 *   const unsubscribe = subscribeToDBUpdated((event) => {
 *     console.log(`DB updated from ${event.source}, ${event.observationsInserted} new obs`);
 *     // Refresh your data
 *   });
 *
 *   // Later, to unsubscribe:
 *   unsubscribe();
 */
export function subscribeToDBUpdated(callback: DBUpdatedListener): () => void {
  const tag = `db_updated_${Date.now()}`;

  if (!listeners.has(DB_UPDATED_EVENT)) {
    listeners.set(DB_UPDATED_EVENT, new Set());
  }
  listeners.get(DB_UPDATED_EVENT)!.add(callback);

  // Setup native subscription only once
  if (!subscriptionRef) {
    const emitter = getEventEmitter();
    if (emitter) {
      console.info('[HealthDB] Setting up native DB_UPDATED listener');
      subscriptionRef = emitter.addListener(DB_UPDATED_EVENT, (event: DBUpdatedEvent) => {
        console.info('[HealthDB] DB_UPDATED event received from native:', event);
        const callbacks = listeners.get(DB_UPDATED_EVENT);
        if (callbacks) {
          callbacks.forEach(cb => {
            try {
              cb(event);
            } catch (e) {
              console.error('[HealthDB] DB_UPDATED listener error:', e);
            }
          });
        }
      });
    } else {
      console.warn('[HealthDB] Failed to create event emitter - DB_UPDATED events will not be received');
    }
  }

  // Return unsubscribe function
  return () => {
    const callbacks = listeners.get(DB_UPDATED_EVENT);
    if (callbacks) {
      callbacks.delete(callback);
      if (callbacks.size === 0) {
        listeners.delete(DB_UPDATED_EVENT);
        if (subscriptionRef) {
          subscriptionRef.remove();
          subscriptionRef = null;
        }
      }
    }
  };
}

/**
 * unsubscribeAll()
 *
 * Remove all DB_UPDATED listeners.
 * Useful for cleanup in useEffect cleanup functions.
 *
 * Usage:
 *   useEffect(() => {
 *     subscribeToDBUpdated(handler);
 *     return () => unsubscribeAll();
 *   }, []);
 */
export function unsubscribeAll(): void {
  listeners.clear();
  if (subscriptionRef) {
    subscriptionRef.remove();
    subscriptionRef = null;
  }
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Metric key mapping constants for use in components
 */
export const METRIC_KEYS = {
  HEART_RATE: 'HEART_RATE',
  BLOOD_PRESSURE: 'BLOOD_PRESSURE',
  BLOOD_PRESSURE_SYSTOLIC: 'BLOOD_PRESSURE_SYSTOLIC',
  BLOOD_PRESSURE_DIASTOLIC: 'BLOOD_PRESSURE_DIASTOLIC',
  SPO2: 'SPO2',
  TEMPERATURE: 'TEMPERATURE',
  STEP_COUNT: 'STEP_COUNT',
  ACTIVE_ENERGY_BURNED: 'ACTIVE_ENERGY_BURNED',
  HEART_RATE_VARIABILITY_SDNN: 'HEART_RATE_VARIABILITY_SDNN',
  RESPIRATION_RATE: 'RESPIRATION_RATE',
  BODY_MASS_INDEX: 'BODY_MASS_INDEX',
  BODY_FAT_PERCENTAGE: 'BODY_FAT_PERCENTAGE',
  VO2_MAX: 'VO2_MAX',
} as const;

/**
 * Metric display labels
 */
export const METRIC_LABELS: Record<string, string> = {
  'HEART_RATE': 'Heart Rate',
  'BLOOD_PRESSURE_SYSTOLIC': 'Blood Pressure (Sys)',
  'BLOOD_PRESSURE_DIASTOLIC': 'Blood Pressure (Dia)',
  'SPO2': 'SpO2',
  'TEMPERATURE': 'Temperature',
  'STEP_COUNT': 'Steps',
  'ACTIVE_ENERGY_BURNED': 'Calories',
  'HEART_RATE_VARIABILITY_SDNN': 'HRV',
  'RESPIRATION_RATE': 'Respiratory Rate',
  'BODY_MASS_INDEX': 'BMI',
  'BODY_FAT_PERCENTAGE': 'Body Fat',
  'VO2_MAX': 'VO2 Max',
};

/**
 * Metric units mapping
 */
export const METRIC_UNITS: Record<string, string> = {
  'HEART_RATE': 'bpm',
  'BLOOD_PRESSURE_SYSTOLIC': 'mmHg',
  'BLOOD_PRESSURE_DIASTOLIC': 'mmHg',
  'SPO2': '%',
  'TEMPERATURE': '°C',
  'STEP_COUNT': 'steps',
  'ACTIVE_ENERGY_BURNED': 'kcal',
  'HEART_RATE_VARIABILITY_SDNN': 'ms',
  'RESPIRATION_RATE': 'breaths/min',
  'BODY_MASS_INDEX': 'kg/m²',
  'BODY_FAT_PERCENTAGE': '%',
  'VO2_MAX': 'ml/kg/min',
};

/**
 * Get human-readable metric label
 */
export function getMetricLabel(key: string): string {
  return METRIC_LABELS[key] || key;
}

/**
 * Get metric unit
 */
export function getMetricUnit(key: string): string {
  return METRIC_UNITS[key] || '';
}

/**
 * Format metric value with unit
 */
export function formatMetricValue(value: string | number, metricKey: string): string {
  const numValue = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(numValue)) return String(value);

  const unit = getMetricUnit(metricKey);
  const decimals = metricKey === 'TEMPERATURE' ? 1 : 0;

  return `${numValue.toFixed(decimals)} ${unit}`;
}
