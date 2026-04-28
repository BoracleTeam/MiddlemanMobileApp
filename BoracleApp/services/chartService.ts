/**
 * Chart Data Service
 *
 * Fetches aggregated health metric data from the Boracle backend (storage-service)
 * for chart rendering. Designed around the spec in vitals_chart.md:
 *
 * - 1d / 1w  → SQLite (offline-first, no loading spinner)
 * - 1d / 1w  → SQLite (offline-first, no loading spinner)
 * - 1m / 3m / 6m / 1y → Backend API (DAILY/MONTHLY buckets)
 */

import { apiCall } from './apiClient';
import { resolveChartSourceColor } from '@/shared/constants/sourceColors';

// ─── MetricKey type (mirrors app/vitals/[metricKey].tsx) ────────────────────────
type MetricKey =
  | 'HEART_RATE' | 'RESTING_HEART_RATE' | 'WALKING_HEART_RATE_AVERAGE'
  | 'BLOOD_PRESSURE' | 'BLOOD_PRESSURE_SYSTOLIC' | 'BLOOD_PRESSURE_DIASTOLIC'
  | 'SPO2' | 'TEMPERATURE'
  | 'STEP_COUNT' | 'ACTIVE_ENERGY_BURNED' | 'WEIGHT' | 'HEIGHT'
  | 'RESPIRATION_RATE' | 'HEART_RATE_VARIABILITY_SDNN' | 'BLOOD_GLUCOSE' | 'BODY_FAT_PERCENTAGE'
  | 'BODY_MASS_INDEX' | 'LEAN_BODY_MASS'
  | 'DISTANCE_WALKING_RUNNING' | 'DISTANCE_CYCLING' | 'FLIGHTS_CLIMBED'
  | 'BASAL_ENERGY_BURNED' | 'EXERCISE_TIME' | 'CYCLING_POWER';

// ─── Backend Types ─────────────────────────────────────────────────────────────

export type AggregationGranularity = 'HOURLY' | 'DAILY' | 'MONTHLY';

export interface ChartDataPoint {
  bucket: string;   // ISO-8601 timestamp
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  topSource: string | null;
  topQuality: string | null;
  gap: boolean;
}

export interface ChartSeriesResponse {
  userId: number;
  metricKey: string;
  granularity: AggregationGranularity;
  windowStart: string;
  windowEnd: string;
  totalRawPoints: number;
  points: ChartDataPoint[];
}

// Re-export for consumers that import from chartService
export { resolveChartSourceColor };

// ─── Metric Key Mapping (App → Backend) ───────────────────────────────────────

/**
 * Maps app metric keys (HEART_RATE, SPO2, etc.) to backend metric keys.
 * Backend uses snake_case: heart_rate, spo2, etc.
 */
export function toBackendMetricKey(key: MetricKey): string {
  const MAP: Partial<Record<MetricKey, string>> = {
    HEART_RATE:                    'heart_rate',
    RESTING_HEART_RATE:             'resting_heart_rate',
    WALKING_HEART_RATE_AVERAGE:     'walking_heart_rate_average',
    BLOOD_PRESSURE:                 'blood_pressure',
    BLOOD_PRESSURE_SYSTOLIC:        'systolic_bp',
    BLOOD_PRESSURE_DIASTOLIC:       'diastolic_bp',
    SPO2:                           'spo2',
    TEMPERATURE:                    'temperature',
    STEP_COUNT:                     'steps',
    ACTIVE_ENERGY_BURNED:           'active_energy_burned',
    WEIGHT:                         'weight',
    HEIGHT:                         'height',
    RESPIRATION_RATE:               'respiratory_rate',
    HEART_RATE_VARIABILITY_SDNN:    'heart_rate_variability_sdnn',
    BLOOD_GLUCOSE:                  'blood_glucose',
    BODY_FAT_PERCENTAGE:            'body_fat_percentage',
    BODY_MASS_INDEX:                'bmi',
    LEAN_BODY_MASS:                 'lean_body_mass',
    DISTANCE_WALKING_RUNNING:       'distance_walking_running',
    DISTANCE_CYCLING:               'distance_cycling',
    FLIGHTS_CLIMBED:                'flights_climbed',
    BASAL_ENERGY_BURNED:            'basal_energy_burned',
    EXERCISE_TIME:                  'exercise_time',
    CYCLING_POWER:                  'cycling_power',
  };
  return MAP[key] ?? key.toLowerCase();
}

// ─── Granularity Resolution ────────────────────────────────────────────────────

export function granularityForRange(range: string): AggregationGranularity {
  switch (range) {
    case '1d':
    case '1w':
      return 'HOURLY';
    case '1m':
    case '3m':
    case '6m':
      return 'DAILY';
    case '1y':
    default:
      return 'MONTHLY';
  }
}

// ─── API Calls ─────────────────────────────────────────────────────────────────

/**
 * Fetch aggregated chart series for a single metric from the backend.
 *
 * @param metricKey   App metric key (e.g. 'HEART_RATE')
 * @param since       Start of window (Unix ms)
 * @param until       End of window   (Unix ms)
 * @param granularity HOURLY | DAILY | MONTHLY
 */
export async function fetchChartSeries(
  metricKey: MetricKey,
  since: number,
  until: number,
  granularity: AggregationGranularity,
): Promise<ChartSeriesResponse> {
  const backendKey = toBackendMetricKey(metricKey);
  const start = new Date(since).toISOString();
  const end   = new Date(until).toISOString();

  return apiCall<ChartSeriesResponse>(
    `/storage/users/me/chart/${encodeURIComponent(backendKey)}` +
    `?start=${encodeURIComponent(start)}` +
    `&end=${encodeURIComponent(end)}` +
    `&granularity=${granularity}`,
    { method: 'GET' },
  );
}

/**
 * Fetch aggregated chart series for multiple metrics in one batch request.
 *
 * @param metricKeys  Array of app metric keys
 * @param since       Start of window (Unix ms)
 * @param until       End of window   (Unix ms)
 * @param granularity HOURLY | DAILY | MONTHLY
 */
export async function fetchBatchChartSeries(
  metricKeys: MetricKey[],
  since: number,
  until: number,
  granularity: AggregationGranularity,
): Promise<ChartSeriesResponse[]> {
  if (metricKeys.length === 0) return [];

  const backendKeys = metricKeys.map(toBackendMetricKey);
  const start = new Date(since).toISOString();
  const end   = new Date(until).toISOString();

  const metricsParam = backendKeys.map(encodeURIComponent).join(',');

  return apiCall<ChartSeriesResponse[]>(
    `/storage/users/me/chart` +
    `?metrics=${metricsParam}` +
    `&start=${encodeURIComponent(start)}` +
    `&end=${encodeURIComponent(end)}` +
    `&granularity=${granularity}`,
    { method: 'GET' },
  );
}

// ─── Time Window Helpers ───────────────────────────────────────────────────────

/**
 * Build a { since, until } window from a range key and optional period offset.
 * Mirrors the logic already in [metricKey].tsx:windowForRange().
 */
export function buildWindow(
  range: string,
  offset: number = 0,
): { since: number; until: number } {
  const now = Date.now();
  const d   = 86400000;

  switch (range) {
    case '1d': {
      const day = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + offset);
      return { since: day.getTime(), until: day.getTime() + d };
    }
    case '1w': {
      const today = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
      const weekStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay() + offset * 7);
      return { since: weekStart.getTime(), until: weekStart.getTime() + 7 * d };
    }
    case '1m': {
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth() + offset, 1);
      const monthEnd   = new Date(new Date().getFullYear(), new Date().getMonth() + offset + 1, 1);
      return { since: monthStart.getTime(), until: monthEnd.getTime() };
    }
    case '3m': {
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth() + offset * 3, 1);
      const monthEnd   = new Date(new Date().getFullYear(), new Date().getMonth() + offset * 3 + 3, 1);
      return { since: monthStart.getTime(), until: monthEnd.getTime() };
    }
    case '6m': {
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth() + offset * 6, 1);
      const monthEnd   = new Date(new Date().getFullYear(), new Date().getMonth() + offset * 6 + 6, 1);
      return { since: monthStart.getTime(), until: monthEnd.getTime() };
    }
    case '1y': {
      const yearStart = new Date(new Date().getFullYear() + offset, 0, 1);
      const yearEnd   = new Date(new Date().getFullYear() + offset + 1, 0, 1);
      return { since: yearStart.getTime(), until: yearEnd.getTime() };
    }
    default:
      return { since: now - 30 * d, until: now };
  }
}
