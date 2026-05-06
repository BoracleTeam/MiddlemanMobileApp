/**
 * Chart Data Service
 *
 * Fetches aggregated health metric data from the Boracle backend (storage-service)
 * for chart rendering. Designed around the spec in vitals_chart.md:
 *
 * - Online: all ranges use Backend Processed API first
 * - Offline/fallback: 1d / 1w can render from SQLite aggregate
 * - 1m / 3m / 6m / 1y stay backend-oriented because they need processed data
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

export type AggregationGranularity = 'HOURLY' | 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface ChartDataPoint {
  bucket: string;   // ISO-8601 timestamp
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  topSource: string | null;
  topQuality: string | null;
  gap: boolean;
  secondary_avg?: number | null; // for blood pressure diastolic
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

// ─── Per-Source Response Types ─────────────────────────────────────────────────

/**
 * Per-source data within a single bucket (from /by-source endpoint).
 * Each bucket may contain 1-N sources (Polar H10, HealthKit, Manual...).
 */
export interface PerSourceDataPoint {
  source: string;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  quality: string | null;
  confidenceScore: number | null;
  secondary_avg?: number | null; // for blood pressure diastolic when merged per source
}

/**
 * A single aggregated bucket from the per-source endpoint.
 * Contains both the "ALL" aggregate (avg/min/max across all sources)
 * and a per-source breakdown array.
 */
export interface PerSourceBucketPoint {
  bucket: string;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  topSource: string | null;
  topQuality: string | null;
  gap: boolean;
  secondary_avg?: number | null; // for blood pressure diastolic (BLOOD_PRESSURE uses range chart, not range-bar)
  sources: PerSourceDataPoint[] | null; // null when gap = true
}

/**
 * Full response from GET /storage/users/me/chart/{metricKey}/by-source.
 * Used for X-Ray / Comparison Mode rendering.
 */
export interface ChartSeriesPerSourceResponse {
  userId: number;
  metricKey: string;
  granularity: AggregationGranularity;
  windowStart: string;
  windowEnd: string;
  totalRawPoints: number;
  points: PerSourceBucketPoint[];
}

// Re-export for consumers that import from chartService
export { resolveChartSourceColor };

// ─── Metric Key Mapping (App → Backend) ───────────────────────────────────────

/**
 * Maps app metric keys (HEART_RATE, SPO2, etc.) to backend metric keys.
 * Backend uses snake_case: heart_rate, spo2, etc.
 */
const METRIC_KEY_TO_BACKEND: Partial<Record<MetricKey, string>> = {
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

/**
 * Maps app metric keys (HEART_RATE, SPO2, etc.) to backend metric keys.
 * Backend uses snake_case: heart_rate, spo2, etc.
 */
export function toBackendMetricKey(key: MetricKey | string): string {
  return METRIC_KEY_TO_BACKEND[key as MetricKey] ?? key.toLowerCase();
}

export function fromBackendMetricKey(key: string): MetricKey | null {
  const normalized = key.trim().toLowerCase();
  const found = (Object.entries(METRIC_KEY_TO_BACKEND) as [MetricKey, string][])
    .find(([, backendKey]) => backendKey === normalized);
  if (found) return found[0];

  const fallback = normalized.toUpperCase() as MetricKey;
  return Object.prototype.hasOwnProperty.call(METRIC_KEY_TO_BACKEND, fallback) ? fallback : null;
}

// ─── Granularity Resolution ────────────────────────────────────────────────────

export function granularityForRange(range: string): AggregationGranularity {
  switch (range) {
    case '1d':
      return 'HOURLY';
    case '1w':
      return 'DAILY';
    case '1m':
      return 'DAILY';
    case '3m':
    case '6m':
      return 'WEEKLY';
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
  // Use local time strings to avoid timezone shifting.
  // Frontend times are already in local TZ — converting to ISO would shift by local offset.
  // Backend uses @DateTimeFormat(iso = ISO.DATE_TIME) which accepts both Z and offset formats.
  const start = formatLocalISO(new Date(since));
  const end   = formatLocalISO(new Date(until));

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
  const start = formatLocalISO(new Date(since));
  const end   = formatLocalISO(new Date(until));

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
 * Formats a Date to an ISO-8601 string in the LOCAL timezone with offset.
 * This avoids the UTC shift caused by JavaScript's Date.toISOString().
 * Spring's @DateTimeFormat(iso = ISO.DATE_TIME) accepts both Z-suffix (UTC)
 * and offset formats (e.g. +07:00), so this works with the backend.
 *
 * Example (UTC+7, local time 2026-04-01 00:00):
 *   toISOString()  → "2026-03-31T17:00:00.000Z"     (WRONG — shifts to 2026-03-31 UTC)
 *   formatLocalISO  → "2026-04-01T00:00:00.000+07:00" (CORRECT — preserves local date)
 */
export function formatLocalISO(date: Date): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  const yyyy = date.getFullYear();
  const MM = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  const ms = String(date.getMilliseconds()).padStart(3, '0');

  const tzOffset = -date.getTimezoneOffset();
  const tzSign = tzOffset >= 0 ? '+' : '-';
  const tzHH = pad(Math.floor(Math.abs(tzOffset) / 60));
  const tzMM = pad(Math.abs(tzOffset) % 60);
  const tz = `${tzSign}${tzHH}:${tzMM}`;

  return `${yyyy}-${MM}-${dd}T${hh}:${mm}:${ss}.${ms}${tz}`;
}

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
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay() + offset * 7);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
      return { since: start.getTime(), until: end.getTime() };
    }
    case '1m': {
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth() + offset, 1);
      const monthEnd   = new Date(new Date().getFullYear(), new Date().getMonth() + offset + 1, 1);
      return { since: monthStart.getTime(), until: monthEnd.getTime() };
    }
    case '3m': {
      const nowDate = new Date();
      const monthStart = new Date(nowDate.getFullYear(), nowDate.getMonth() + offset * 3 - 2, 1);
      const monthEnd   = new Date(nowDate.getFullYear(), nowDate.getMonth() + offset * 3 + 1, 1);
      return { since: monthStart.getTime(), until: monthEnd.getTime() };
    }
    case '6m': {
      const nowDate = new Date();
      const monthStart = new Date(nowDate.getFullYear(), nowDate.getMonth() + offset * 6 - 5, 1);
      const monthEnd   = new Date(nowDate.getFullYear(), nowDate.getMonth() + offset * 6 + 1, 1);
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

/**
 * Fetch aggregated chart series with per-source breakdown.
 * Used for X-Ray / Comparison Mode (Range Bar overlay of multiple sources).
 *
 * @param metricKey   App metric key (e.g. 'HEART_RATE')
 * @param since       Start of window (Unix ms)
 * @param until       End of window   (Unix ms)
 * @param granularity HOURLY | DAILY | WEEKLY | MONTHLY
 */
export async function fetchChartSeriesPerSource(
  metricKey: MetricKey,
  since: number,
  until: number,
  granularity: AggregationGranularity,
): Promise<ChartSeriesPerSourceResponse> {
  const backendKey = toBackendMetricKey(metricKey);
  const start = formatLocalISO(new Date(since));
  const end   = formatLocalISO(new Date(until));

  return apiCall<ChartSeriesPerSourceResponse>(
    `/storage/users/me/chart/${encodeURIComponent(backendKey)}/by-source` +
    `?start=${encodeURIComponent(start)}` +
    `&end=${encodeURIComponent(end)}` +
    `&granularity=${granularity}`,
    { method: 'GET' },
  );
}
