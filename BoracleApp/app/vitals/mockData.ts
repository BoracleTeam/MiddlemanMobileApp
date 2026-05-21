/**
 * Static Mock Data for Vitals Chart
 * Fixed data for development/testing - no randomization
 */

import type { ChartDataPoint, SeriesPoint } from '@/services/chartService';
import type { MetricKey, MetricRange } from './types';
import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import type { PerSourceBucketPoint } from './[metricKey].tsx';

// 1-day view: 24 hourly buckets from 00:00 local (UTC+7) = 17:00 UTC previous day
// Today is 2026-05-18 local time
export const MOCK_DATA_1D_HEART_RATE: ChartDataPoint[] = [
  { bucket: '2026-05-17T17:00:00.000Z', avg: 72, min: 65, max: 78, count: 15, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-17T18:00:00.000Z', avg: 75, min: 68, max: 82, count: 18, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-17T19:00:00.000Z', avg: 78, min: 70, max: 85, count: 22, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-17T20:00:00.000Z', avg: 82, min: 75, max: 90, count: 20, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-17T21:00:00.000Z', avg: 85, min: 78, max: 92, count: 25, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-17T22:00:00.000Z', avg: 80, min: 72, max: 88, count: 19, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-17T23:00:00.000Z', avg: 76, min: 68, max: 84, count: 16, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T00:00:00.000Z', avg: 68, min: 60, max: 75, count: 14, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T01:00:00.000Z', avg: 62, min: 55, max: 70, count: 12, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T02:00:00.000Z', avg: 58, min: 52, max: 65, count: 10, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T03:00:00.000Z', avg: 56, min: 50, max: 62, count: 9, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T04:00:00.000Z', avg: 55, min: 48, max: 60, count: 8, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T05:00:00.000Z', avg: 58, min: 52, max: 65, count: 11, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T06:00:00.000Z', avg: 65, min: 58, max: 72, count: 14, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T07:00:00.000Z', avg: 78, min: 70, max: 85, count: 22, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T08:00:00.000Z', avg: 85, min: 78, max: 92, count: 28, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T09:00:00.000Z', avg: 88, min: 80, max: 95, count: 30, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T10:00:00.000Z', avg: 82, min: 75, max: 90, count: 25, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T11:00:00.000Z', avg: 80, min: 72, max: 88, count: 24, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T12:00:00.000Z', avg: 78, min: 70, max: 86, count: 22, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T13:00:00.000Z', avg: 76, min: 68, max: 84, count: 20, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T14:00:00.000Z', avg: 74, min: 66, max: 82, count: 18, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T15:00:00.000Z', avg: 72, min: 65, max: 80, count: 16, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-18T16:00:00.000Z', avg: 70, min: 62, max: 78, count: 14, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
];

// 1-week view: 7 daily buckets
export const MOCK_DATA_1W_HEART_RATE: ChartDataPoint[] = [
  { bucket: '2026-05-11T00:00:00.000Z', avg: 72, min: 55, max: 95, count: 420, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-12T00:00:00.000Z', avg: 75, min: 58, max: 98, count: 480, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-13T00:00:00.000Z', avg: 70, min: 52, max: 92, count: 390, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-14T00:00:00.000Z', avg: 78, min: 60, max: 100, count: 510, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-15T00:00:00.000Z', avg: 74, min: 56, max: 96, count: 445, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-16T00:00:00.000Z', avg: 68, min: 50, max: 88, count: 380, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
  { bucket: '2026-05-17T00:00:00.000Z', avg: 76, min: 55, max: 98, count: 460, topSource: 'MOCK', topQuality: 'HIGH', gap: false },
];

// ─── Per-Source Mock Data (for Comparison Mode) ─────────────────────────────────

// 1-day per-source data: multiple sources with different values
export const MOCK_PER_SOURCE_1D_HEART_RATE: PerSourceBucketPoint[] = [
  {
    bucket: '2026-05-17T17:00:00.000Z',
    avg: 72, min: 65, max: 78, count: 15, topSource: 'HEALTH_CONNECT', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 70, min: 65, max: 75, count: 8 },
      { source: 'WEARABLE', avg: 74, min: 68, max: 80, count: 7 },
    ],
  },
  {
    bucket: '2026-05-17T18:00:00.000Z',
    avg: 75, min: 68, max: 82, count: 18, topSource: 'WEARABLE', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 73, min: 68, max: 78, count: 10 },
      { source: 'WEARABLE', avg: 77, min: 72, max: 84, count: 8 },
    ],
  },
  {
    bucket: '2026-05-17T19:00:00.000Z',
    avg: 78, min: 70, max: 85, count: 22, topSource: 'BORACLE_BAND', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 76, min: 70, max: 82, count: 12 },
      { source: 'WEARABLE', avg: 79, min: 74, max: 86, count: 6 },
      { source: 'BORACLE_BAND', avg: 80, min: 75, max: 88, count: 4 },
    ],
  },
  {
    bucket: '2026-05-17T20:00:00.000Z',
    avg: 82, min: 75, max: 90, count: 20, topSource: 'WEARABLE', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 80, min: 75, max: 86, count: 11 },
      { source: 'WEARABLE', avg: 85, min: 78, max: 92, count: 9 },
    ],
  },
  {
    bucket: '2026-05-17T21:00:00.000Z',
    avg: 85, min: 78, max: 92, count: 25, topSource: 'BORACLE_BAND', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 82, min: 78, max: 88, count: 10 },
      { source: 'WEARABLE', avg: 86, min: 80, max: 92, count: 8 },
      { source: 'BORACLE_BAND', avg: 88, min: 82, max: 95, count: 7 },
    ],
  },
  {
    bucket: '2026-05-17T22:00:00.000Z',
    avg: 80, min: 72, max: 88, count: 19, topSource: 'HEALTH_CONNECT', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 78, min: 72, max: 84, count: 12 },
      { source: 'WEARABLE', avg: 82, min: 76, max: 90, count: 7 },
    ],
  },
  {
    bucket: '2026-05-17T23:00:00.000Z',
    avg: 76, min: 68, max: 84, count: 16, topSource: 'MANUAL', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 74, min: 68, max: 80, count: 8 },
      { source: 'MANUAL', avg: 78, min: 72, max: 84, count: 8 },
    ],
  },
  {
    bucket: '2026-05-18T00:00:00.000Z',
    avg: 68, min: 60, max: 75, count: 14, topSource: 'HEALTH_CONNECT', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 66, min: 60, max: 72, count: 10 },
      { source: 'WEARABLE', avg: 70, min: 64, max: 78, count: 4 },
    ],
  },
  {
    bucket: '2026-05-18T01:00:00.000Z',
    avg: 62, min: 55, max: 70, count: 12, topSource: 'WEARABLE', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 60, min: 55, max: 66, count: 6 },
      { source: 'WEARABLE', avg: 64, min: 58, max: 72, count: 6 },
    ],
  },
  {
    bucket: '2026-05-18T02:00:00.000Z',
    avg: 58, min: 52, max: 65, count: 10, topSource: 'HEALTH_CONNECT', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 56, min: 52, max: 62, count: 6 },
      { source: 'WEARABLE', avg: 60, min: 55, max: 68, count: 4 },
    ],
  },
  {
    bucket: '2026-05-18T03:00:00.000Z',
    avg: 56, min: 50, max: 62, count: 9, topSource: 'WEARABLE', gap: false,
    sources: [
      { source: 'WEARABLE', avg: 56, min: 50, max: 62, count: 9 },
    ],
  },
  {
    bucket: '2026-05-18T04:00:00.000Z',
    avg: 55, min: 48, max: 60, count: 8, topSource: 'WEARABLE', gap: false,
    sources: [
      { source: 'WEARABLE', avg: 55, min: 48, max: 60, count: 8 },
    ],
  },
  {
    bucket: '2026-05-18T05:00:00.000Z',
    avg: 58, min: 52, max: 65, count: 11, topSource: 'HEALTH_CONNECT', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 57, min: 52, max: 63, count: 6 },
      { source: 'WEARABLE', avg: 59, min: 54, max: 66, count: 5 },
    ],
  },
  {
    bucket: '2026-05-18T06:00:00.000Z',
    avg: 65, min: 58, max: 72, count: 14, topSource: 'WEARABLE', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 63, min: 58, max: 69, count: 7 },
      { source: 'WEARABLE', avg: 67, min: 60, max: 75, count: 7 },
    ],
  },
  {
    bucket: '2026-05-18T07:00:00.000Z',
    avg: 78, min: 70, max: 85, count: 22, topSource: 'BORACLE_BAND', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 75, min: 70, max: 82, count: 10 },
      { source: 'WEARABLE', avg: 78, min: 72, max: 85, count: 8 },
      { source: 'BORACLE_BAND', avg: 82, min: 76, max: 90, count: 4 },
    ],
  },
  {
    bucket: '2026-05-18T08:00:00.000Z',
    avg: 85, min: 78, max: 92, count: 28, topSource: 'MANUAL', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 82, min: 78, max: 88, count: 12 },
      { source: 'WEARABLE', avg: 86, min: 80, max: 92, count: 10 },
      { source: 'MANUAL', avg: 88, min: 82, max: 96, count: 6 },
    ],
  },
  {
    bucket: '2026-05-18T09:00:00.000Z',
    avg: 88, min: 80, max: 95, count: 30, topSource: 'WEARABLE', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 85, min: 80, max: 91, count: 14 },
      { source: 'WEARABLE', avg: 90, min: 84, max: 98, count: 12 },
      { source: 'MANUAL', avg: 92, min: 86, max: 100, count: 4 },
    ],
  },
  {
    bucket: '2026-05-18T10:00:00.000Z',
    avg: 82, min: 75, max: 90, count: 25, topSource: 'HEALTH_CONNECT', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 80, min: 75, max: 86, count: 15 },
      { source: 'WEARABLE', avg: 84, min: 78, max: 92, count: 10 },
    ],
  },
  {
    bucket: '2026-05-18T11:00:00.000Z',
    avg: 80, min: 72, max: 88, count: 24, topSource: 'WEARABLE', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 78, min: 72, max: 84, count: 12 },
      { source: 'WEARABLE', avg: 82, min: 76, max: 90, count: 12 },
    ],
  },
  {
    bucket: '2026-05-18T12:00:00.000Z',
    avg: 78, min: 70, max: 86, count: 22, topSource: 'BORACLE_BAND', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 76, min: 70, max: 82, count: 10 },
      { source: 'WEARABLE', avg: 79, min: 74, max: 86, count: 8 },
      { source: 'BORACLE_BAND', avg: 82, min: 76, max: 90, count: 4 },
    ],
  },
  {
    bucket: '2026-05-18T13:00:00.000Z',
    avg: 76, min: 68, max: 84, count: 20, topSource: 'HEALTH_CONNECT', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 74, min: 68, max: 80, count: 12 },
      { source: 'WEARABLE', avg: 78, min: 72, max: 86, count: 8 },
    ],
  },
  {
    bucket: '2026-05-18T14:00:00.000Z',
    avg: 74, min: 66, max: 82, count: 18, topSource: 'WEARABLE', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 72, min: 66, max: 78, count: 10 },
      { source: 'WEARABLE', avg: 76, min: 70, max: 84, count: 8 },
    ],
  },
  {
    bucket: '2026-05-18T15:00:00.000Z',
    avg: 72, min: 65, max: 80, count: 16, topSource: 'MANUAL', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 70, min: 65, max: 76, count: 8 },
      { source: 'MANUAL', avg: 74, min: 68, max: 82, count: 8 },
    ],
  },
  {
    bucket: '2026-05-18T16:00:00.000Z',
    avg: 70, min: 62, max: 78, count: 14, topSource: 'HEALTH_CONNECT', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 68, min: 62, max: 74, count: 8 },
      { source: 'WEARABLE', avg: 72, min: 66, max: 80, count: 6 },
    ],
  },
];

// 1-week per-source data
export const MOCK_PER_SOURCE_1W_HEART_RATE: PerSourceBucketPoint[] = [
  {
    bucket: '2026-05-11T00:00:00.000Z',
    avg: 72, min: 55, max: 95, count: 420, topSource: 'HEALTH_CONNECT', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 70, min: 55, max: 90, count: 250 },
      { source: 'WEARABLE', avg: 74, min: 58, max: 95, count: 170 },
    ],
  },
  {
    bucket: '2026-05-12T00:00:00.000Z',
    avg: 75, min: 58, max: 98, count: 480, topSource: 'WEARABLE', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 73, min: 58, max: 92, count: 280 },
      { source: 'WEARABLE', avg: 77, min: 60, max: 98, count: 200 },
    ],
  },
  {
    bucket: '2026-05-13T00:00:00.000Z',
    avg: 70, min: 52, max: 92, count: 390, topSource: 'HEALTH_CONNECT', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 68, min: 52, max: 86, count: 240 },
      { source: 'WEARABLE', avg: 72, min: 55, max: 92, count: 150 },
    ],
  },
  {
    bucket: '2026-05-14T00:00:00.000Z',
    avg: 78, min: 60, max: 100, count: 510, topSource: 'BORACLE_BAND', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 75, min: 60, max: 92, count: 280 },
      { source: 'WEARABLE', avg: 80, min: 62, max: 98, count: 180 },
      { source: 'BORACLE_BAND', avg: 82, min: 65, max: 100, count: 50 },
    ],
  },
  {
    bucket: '2026-05-15T00:00:00.000Z',
    avg: 74, min: 56, max: 96, count: 445, topSource: 'WEARABLE', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 72, min: 56, max: 90, count: 260 },
      { source: 'WEARABLE', avg: 76, min: 58, max: 96, count: 185 },
    ],
  },
  {
    bucket: '2026-05-16T00:00:00.000Z',
    avg: 68, min: 50, max: 88, count: 380, topSource: 'HEALTH_CONNECT', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 66, min: 50, max: 82, count: 220 },
      { source: 'WEARABLE', avg: 70, min: 52, max: 88, count: 160 },
    ],
  },
  {
    bucket: '2026-05-17T00:00:00.000Z',
    avg: 76, min: 55, max: 98, count: 460, topSource: 'MANUAL', gap: false,
    sources: [
      { source: 'HEALTH_CONNECT', avg: 74, min: 55, max: 90, count: 260 },
      { source: 'WEARABLE', avg: 78, min: 58, max: 95, count: 160 },
      { source: 'MANUAL', avg: 80, min: 62, max: 98, count: 40 },
    ],
  },
];

// Get mock data for a specific metric and range
export function getMockChartData(key: MetricKey, range: MetricRange): ChartDataPoint[] {
  // Return fixed data for HEART_RATE, return empty array for others
  if (key === 'HEART_RATE') {
    if (range === '1d') return MOCK_DATA_1D_HEART_RATE;
    if (range === '1w') return MOCK_DATA_1W_HEART_RATE;
    // For other ranges, return 1w data as fallback
    return MOCK_DATA_1W_HEART_RATE;
  }
  return [];
}

// Get mock per-source data for comparison mode
export function getMockPerSourceData(key: MetricKey, range: MetricRange): PerSourceBucketPoint[] {
  if (key === 'HEART_RATE') {
    if (range === '1d') return MOCK_PER_SOURCE_1D_HEART_RATE;
    if (range === '1w') return MOCK_PER_SOURCE_1W_HEART_RATE;
    return MOCK_PER_SOURCE_1W_HEART_RATE;
  }
  return [];
}

// Get mock latest reading
export function getMockLatestReading(key: MetricKey): BoraclePayload | null {
  const mockReadings: Record<string, BoraclePayload> = {
    HEART_RATE: {
      device_id: 'MOCK_DEVICE',
      device_name: 'Mock Device',
      timestamp: new Date().toISOString(),
      metric_type: 'HEART_RATE',
      payload: { value: 72, unit: 'bpm' },
    },
    SPO2: {
      device_id: 'MOCK_DEVICE',
      device_name: 'Mock Device',
      timestamp: new Date().toISOString(),
      metric_type: 'SPO2',
      payload: { value: 98, unit: '%' },
    },
    BLOOD_PRESSURE: {
      device_id: 'MOCK_DEVICE',
      device_name: 'Mock Device',
      timestamp: new Date().toISOString(),
      metric_type: 'BLOOD_PRESSURE',
      payload: { value: 120, unit: 'mmHg' },
      secondary_values: { systolic_mmHg: 120, diastolic_mmHg: 80 },
    },
    TEMPERATURE: {
      device_id: 'MOCK_DEVICE',
      device_name: 'Mock Device',
      timestamp: new Date().toISOString(),
      metric_type: 'TEMPERATURE',
      payload: { value: 36.6, unit: 'C' },
    },
    STEPS: {
      device_id: 'MOCK_DEVICE',
      device_name: 'Mock Device',
      timestamp: new Date().toISOString(),
      metric_type: 'STEPS',
      payload: { value: 8500, unit: 'steps' },
    },
  };
  return mockReadings[key] ?? null;
}

// Get mock series data
export function getMockSeriesData(key: MetricKey, range: MetricRange): SeriesPoint[] {
  const chartData = getMockChartData(key, range);
  if (!chartData) return [];

  return chartData.map((pt) => ({
    ts: new Date(pt.bucket).getTime(),
    value: pt.avg ?? 0,
    label: '',
    source: 'MOCK',
    sourceKey: 'MOCK',
    unit: 'bpm',
    count: pt.count,
    min: pt.min ?? undefined,
    max: pt.max ?? undefined,
    dbId: undefined,
  }));
}
