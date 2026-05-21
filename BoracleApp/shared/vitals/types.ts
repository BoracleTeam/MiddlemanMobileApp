/**
 * Shared types for vitals charts
 */

import type { MaterialIcons } from '@expo/vector-icons';

// ============================================================
// RANGES
// ============================================================

export type MetricRange = '1d' | '1w' | '1m' | '3m' | '6m' | '1y';

export const RANGE_OPTIONS: MetricRange[] = ['1d', '1w', '1m', '3m', '6m', '1y'];

export const RANGE_LABELS_VI: Record<MetricRange, string> = {
  '1d': 'Hôm nay', '1w': 'Tuần', '1m': 'Tháng', '3m': '3 tháng', '6m': '6 tháng', '1y': '1 năm',
};

export const RANGE_LABELS_EN: Record<MetricRange, string> = {
  '1d': 'Today', '1w': 'Week', '1m': 'Month', '3m': '3 mo', '6m': '6 mo', '1y': '1 year',
};

// ============================================================
// METRIC CONFIG
// ============================================================

export type MetricKey =
  | 'HEART_RATE'
  | 'RESTING_HEART_RATE'
  | 'WALKING_HEART_RATE_AVERAGE'
  | 'BLOOD_PRESSURE_SYSTOLIC'
  | 'BLOOD_PRESSURE_DIASTOLIC'
  | 'SPO2'
  | 'TEMPERATURE'
  | 'HEART_RATE_VARIABILITY_SDNN'
  | 'RESPIRATION_RATE'
  | 'STEP_COUNT'
  | 'ACTIVE_ENERGY_BURNED'
  | 'BLOOD_GLUCOSE'
  | 'BODY_FAT'
  | 'HYDRATION'
  | 'SLEEP_DURATION'
  | 'STRESS_LEVEL';

export type MetricInfo = {
  key: MetricKey;
  labelKey: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  unit: string;
  normalRange?: { min: number; max: number };
  precision: number;
  aggregateType: 'avg' | 'max' | 'min' | 'sum';
};

export const METRIC_CONFIG: Record<MetricKey, MetricInfo> = {
  HEART_RATE: {
    key: 'HEART_RATE',
    labelKey: 'vitals.heartRate',
    icon: 'favorite',
    unit: 'bpm',
    normalRange: { min: 60, max: 100 },
    precision: 0,
    aggregateType: 'avg',
  },
  RESTING_HEART_RATE: {
    key: 'RESTING_HEART_RATE',
    labelKey: 'vitals.restingHeartRate',
    icon: 'favorite-border',
    unit: 'bpm',
    normalRange: { min: 50, max: 90 },
    precision: 0,
    aggregateType: 'avg',
  },
  WALKING_HEART_RATE_AVERAGE: {
    key: 'WALKING_HEART_RATE_AVERAGE',
    labelKey: 'vitals.walkingHeartRate',
    icon: 'directions-walk',
    unit: 'bpm',
    normalRange: { min: 100, max: 150 },
    precision: 0,
    aggregateType: 'avg',
  },
  BLOOD_PRESSURE_SYSTOLIC: {
    key: 'BLOOD_PRESSURE_SYSTOLIC',
    labelKey: 'vitals.systolic',
    icon: 'speed',
    unit: 'mmHg',
    normalRange: { min: 90, max: 140 },
    precision: 0,
    aggregateType: 'avg',
  },
  BLOOD_PRESSURE_DIASTOLIC: {
    key: 'BLOOD_PRESSURE_DIASTOLIC',
    labelKey: 'vitals.diastolic',
    icon: 'speed',
    unit: 'mmHg',
    normalRange: { min: 60, max: 90 },
    precision: 0,
    aggregateType: 'avg',
  },
  SPO2: {
    key: 'SPO2',
    labelKey: 'vitals.spo2',
    icon: 'air',
    unit: '%',
    normalRange: { min: 95, max: 100 },
    precision: 1,
    aggregateType: 'avg',
  },
  TEMPERATURE: {
    key: 'TEMPERATURE',
    labelKey: 'vitals.temperature',
    icon: 'thermostat',
    unit: '°C',
    normalRange: { min: 36.1, max: 37.2 },
    precision: 1,
    aggregateType: 'avg',
  },
  HEART_RATE_VARIABILITY_SDNN: {
    key: 'HEART_RATE_VARIABILITY_SDNN',
    labelKey: 'vitals.hrv',
    icon: 'show-chart',
    unit: 'ms',
    normalRange: { min: 20, max: 70 },
    precision: 0,
    aggregateType: 'avg',
  },
  RESPIRATION_RATE: {
    key: 'RESPIRATION_RATE',
    labelKey: 'vitals.respiration',
    icon: 'air',
    unit: '/min',
    normalRange: { min: 12, max: 20 },
    precision: 0,
    aggregateType: 'avg',
  },
  STEP_COUNT: {
    key: 'STEP_COUNT',
    labelKey: 'vitals.steps',
    icon: 'directions-walk',
    unit: 'steps',
    normalRange: { min: 6000, max: 10000 },
    precision: 0,
    aggregateType: 'sum',
  },
  ACTIVE_ENERGY_BURNED: {
    key: 'ACTIVE_ENERGY_BURNED',
    labelKey: 'vitals.calories',
    icon: 'local-fire-department',
    unit: 'kcal',
    normalRange: { min: 300, max: 600 },
    precision: 0,
    aggregateType: 'sum',
  },
  BLOOD_GLUCOSE: {
    key: 'BLOOD_GLUCOSE',
    labelKey: 'vitals.glucose',
    icon: 'water-drop',
    unit: 'mg/dL',
    normalRange: { min: 70, max: 140 },
    precision: 0,
    aggregateType: 'avg',
  },
  BODY_FAT: {
    key: 'BODY_FAT',
    labelKey: 'vitals.bodyFat',
    icon: 'percent',
    unit: '%',
    normalRange: { min: 10, max: 30 },
    precision: 1,
    aggregateType: 'avg',
  },
  HYDRATION: {
    key: 'HYDRATION',
    labelKey: 'vitals.hydration',
    icon: 'water-drop',
    unit: 'ml',
    normalRange: { min: 2000, max: 3000 },
    precision: 0,
    aggregateType: 'sum',
  },
  SLEEP_DURATION: {
    key: 'SLEEP_DURATION',
    labelKey: 'vitals.sleep',
    icon: 'bedtime',
    unit: 'h',
    normalRange: { min: 7, max: 9 },
    precision: 1,
    aggregateType: 'avg',
  },
  STRESS_LEVEL: {
    key: 'STRESS_LEVEL',
    labelKey: 'vitals.stress',
    icon: 'psychology',
    unit: '/10',
    normalRange: { min: 1, max: 5 },
    precision: 0,
    aggregateType: 'avg',
  },
};

export const PRIMARY_METRICS: MetricKey[] = [
  'HEART_RATE',
  'BLOOD_PRESSURE_SYSTOLIC',
  'BLOOD_PRESSURE_DIASTOLIC',
  'SPO2',
  'TEMPERATURE',
  'STEP_COUNT',
];

export const SECONDARY_METRICS: MetricKey[] = [
  'RESTING_HEART_RATE',
  'WALKING_HEART_RATE_AVERAGE',
  'HEART_RATE_VARIABILITY_SDNN',
  'RESPIRATION_RATE',
  'ACTIVE_ENERGY_BURNED',
  'BLOOD_GLUCOSE',
  'BODY_FAT',
  'HYDRATION',
  'SLEEP_DURATION',
  'STRESS_LEVEL',
];

export const ALL_METRICS: MetricKey[] = [...PRIMARY_METRICS, ...SECONDARY_METRICS];

// ============================================================
// AGGREGATE HELPERS
// ============================================================

export function aggregate(values: number[], type: MetricInfo['aggregateType']): number {
  if (values.length === 0) return 0;
  switch (type) {
    case 'avg':
      return values.reduce((a, b) => a + b, 0) / values.length;
    case 'max':
      return Math.max(...values);
    case 'min':
      return Math.min(...values);
    case 'sum':
      return values.reduce((a, b) => a + b, 0);
    default:
      return values[0];
  }
}

export function formatValue(value: number, precision: number): string {
  return value.toFixed(precision);
}

export function getRangeMs(range: MetricRange): number {
  switch (range) {
    case '1d': return 24 * 60 * 60 * 1000;
    case '1w': return 7 * 24 * 60 * 60 * 1000;
    case '1m': return 30 * 24 * 60 * 60 * 1000;
    case '3m': return 90 * 24 * 60 * 60 * 1000;
    case '6m': return 180 * 24 * 60 * 60 * 1000;
    case '1y': return 365 * 24 * 60 * 60 * 1000;
    default: return 24 * 60 * 60 * 1000;
  }
}
