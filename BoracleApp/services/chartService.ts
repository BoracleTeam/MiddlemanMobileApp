/**
 * chartService.ts
 * Stub version - no backend calls, returns empty chart data
 */

export type AggregationGranularity = 'HOURLY' | 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface ChartDataPoint {
  bucket: string;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  topSource: string | null;
  topQuality: string | null;
  gap: boolean;
  secondary_avg?: number | null;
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

export interface PerSourceDataPoint {
  source: string;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  quality: string | null;
  confidenceScore: number | null;
  secondary_avg?: number | null;
}

export interface PerSourceBucketPoint {
  bucket: string;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  topSource: string | null;
  topQuality: string | null;
  gap: boolean;
  secondary_avg?: number | null;
  sources: PerSourceDataPoint[] | null;
}

export interface ChartSeriesPerSourceResponse {
  userId: number;
  metricKey: string;
  granularity: AggregationGranularity;
  windowStart: string;
  windowEnd: string;
  totalRawPoints: number;
  points: PerSourceBucketPoint[];
}

export type MetricKey =
  | 'HEART_RATE' | 'RESTING_HEART_RATE' | 'WALKING_HEART_RATE_AVERAGE'
  | 'BLOOD_PRESSURE' | 'BLOOD_PRESSURE_SYSTOLIC' | 'BLOOD_PRESSURE_DIASTOLIC'
  | 'SPO2' | 'TEMPERATURE'
  | 'STEP_COUNT' | 'ACTIVE_ENERGY_BURNED' | 'WEIGHT' | 'HEIGHT'
  | 'RESPIRATION_RATE' | 'HEART_RATE_VARIABILITY_SDNN' | 'BLOOD_GLUCOSE' | 'BODY_FAT_PERCENTAGE'
  | 'BODY_MASS_INDEX' | 'LEAN_BODY_MASS'
  | 'DISTANCE_WALKING_RUNNING' | 'DISTANCE_CYCLING' | 'FLIGHTS_CLIMBED'
  | 'BASAL_ENERGY_BURNED' | 'EXERCISE_TIME' | 'CYCLING_POWER';

const METRIC_KEY_TO_BACKEND: Partial<Record<MetricKey, string>> = {
  HEART_RATE: 'heart_rate',
  RESTING_HEART_RATE: 'resting_heart_rate',
  WALKING_HEART_RATE_AVERAGE: 'walking_heart_rate_average',
  BLOOD_PRESSURE: 'blood_pressure',
  BLOOD_PRESSURE_SYSTOLIC: 'systolic_bp',
  BLOOD_PRESSURE_DIASTOLIC: 'diastolic_bp',
  SPO2: 'spo2',
  TEMPERATURE: 'temperature',
  STEP_COUNT: 'steps',
  ACTIVE_ENERGY_BURNED: 'active_energy_burned',
  WEIGHT: 'weight',
  HEIGHT: 'height',
  RESPIRATION_RATE: 'respiratory_rate',
  HEART_RATE_VARIABILITY_SDNN: 'heart_rate_variability_sdnn',
  BLOOD_GLUCOSE: 'blood_glucose',
  BODY_FAT_PERCENTAGE: 'body_fat_percentage',
  BODY_MASS_INDEX: 'bmi',
  LEAN_BODY_MASS: 'lean_body_mass',
  DISTANCE_WALKING_RUNNING: 'distance_walking_running',
  DISTANCE_CYCLING: 'distance_cycling',
  FLIGHTS_CLIMBED: 'flights_climbed',
  BASAL_ENERGY_BURNED: 'basal_energy_burned',
  EXERCISE_TIME: 'exercise_time',
  CYCLING_POWER: 'cycling_power',
};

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

export function granularityForRange(_range: string): AggregationGranularity {
  return 'HOURLY';
}

export function resolveChartSourceColor(_source: string): string {
  return '#0ea5e9';
}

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
  return `${yyyy}-${MM}-${dd}T${hh}:${mm}:${ss}.${ms}${tzSign}${tzHH}:${tzMM}`;
}

export function buildWindow(
  range: string,
  offset: number = 0,
): { since: number; until: number } {
  const now = Date.now();
  const d = 86400000;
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
      const monthEnd = new Date(new Date().getFullYear(), new Date().getMonth() + offset + 1, 1);
      return { since: monthStart.getTime(), until: monthEnd.getTime() };
    }
    case '3m': {
      const nowDate = new Date();
      const monthStart = new Date(nowDate.getFullYear(), nowDate.getMonth() + offset * 3 - 2, 1);
      const monthEnd = new Date(nowDate.getFullYear(), nowDate.getMonth() + offset * 3 + 1, 1);
      return { since: monthStart.getTime(), until: monthEnd.getTime() };
    }
    case '6m': {
      const nowDate = new Date();
      const monthStart = new Date(nowDate.getFullYear(), nowDate.getMonth() + offset * 6 - 5, 1);
      const monthEnd = new Date(nowDate.getFullYear(), nowDate.getMonth() + offset * 6 + 1, 1);
      return { since: monthStart.getTime(), until: monthEnd.getTime() };
    }
    case '1y': {
      const yearStart = new Date(new Date().getFullYear() + offset, 0, 1);
      const yearEnd = new Date(new Date().getFullYear() + offset + 1, 0, 1);
      return { since: yearStart.getTime(), until: yearEnd.getTime() };
    }
    default:
      return { since: now - 30 * d, until: now };
  }
}

export async function fetchChartSeries(
  _metricKey: MetricKey,
  _since: number,
  _until: number,
  _granularity: AggregationGranularity,
): Promise<ChartSeriesResponse> {
  return { userId: 0, metricKey: '', granularity: 'HOURLY', windowStart: '', windowEnd: '', totalRawPoints: 0, points: [] };
}

export async function fetchBatchChartSeries(
  _metricKeys: MetricKey[],
  _since: number,
  _until: number,
  _granularity: AggregationGranularity,
): Promise<ChartSeriesResponse[]> {
  return [];
}

export async function fetchChartSeriesPerSource(
  _metricKey: MetricKey,
  _since: number,
  _until: number,
  _granularity: AggregationGranularity,
): Promise<ChartSeriesPerSourceResponse> {
  return { userId: 0, metricKey: '', granularity: 'HOURLY', windowStart: '', windowEnd: '', totalRawPoints: 0, points: [] };
}
