/**
 * Vitals Types - Shared type definitions for Vitals feature
 */

export type MetricRange = '1d' | '1w' | '1m' | '3m' | '6m';

export type MetricKey =
  | 'HEART_RATE' | 'RESTING_HEART_RATE' | 'WALKING_HEART_RATE_AVERAGE'
  | 'BLOOD_PRESSURE' | 'BLOOD_PRESSURE_SYSTOLIC' | 'BLOOD_PRESSURE_DIASTOLIC'
  | 'SPO2' | 'TEMPERATURE'
  | 'STEP_COUNT' | 'ACTIVE_ENERGY_BURNED' | 'WEIGHT' | 'HEIGHT'
  | 'RESPIRATION_RATE' | 'HEART_RATE_VARIABILITY_SDNN' | 'BLOOD_GLUCOSE' | 'BODY_FAT_PERCENTAGE'
  | 'BODY_MASS_INDEX' | 'LEAN_BODY_MASS'
  | 'DISTANCE_WALKING_RUNNING' | 'DISTANCE_CYCLING' | 'FLIGHTS_CLIMBED'
  | 'BASAL_ENERGY_BURNED' | 'EXERCISE_TIME' | 'CYCLING_POWER';

export type ChartMode = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';

export interface ChartDataPoint {
  bucket: string;
  avg: number;
  min: number;
  max: number;
  count: number;
  topSource: string;
  topQuality: 'HIGH' | 'MEDIUM' | 'LOW';
  gap: boolean;
}

export interface SeriesPoint {
  ts: number;
  value: number;
  label: string;
  source: string;
  sourceKey: string;
  unit: string;
  secondary?: string;
  dbId?: number;
}

export interface PerSourceBucketPoint {
  timestamp: number;
  bucket: string;
  avg: number;
  min: number;
  max: number;
  count: number;
  source: string;
  sourceKey: string;
  quality: 'HIGH' | 'MEDIUM' | 'LOW';
  unit: string;
}
