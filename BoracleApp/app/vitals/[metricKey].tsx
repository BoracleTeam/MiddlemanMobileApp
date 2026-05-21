/**
 * VitalsScreen — "Cuốn Sổ Tay Sức Khỏe"
 * Philosophy: Health tracking for everyday people. No jargon, just clarity.
 * Features: hero metric summary, sectioned cards, interactive chart,
 * manual entry sheet, swipe-to-delete, color-coded sources.
 */
/* eslint-disable @typescript-eslint/no-unused-vars */
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Modal,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, ClipPath, Defs, G, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';

import { LineChartBackgroundBands } from '@/components/charts/LineChartBackgroundBands';
import { useAuth } from '@/contexts/AuthContext';
import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { useColorScheme } from '@/hooks/use-color-scheme';
import {
  resolveChartSourceColor,
  type ChartDataPoint,
  type ChartSeriesPerSourceResponse,
  type PerSourceBucketPoint,
  type PerSourceDataPoint
} from '@/services/chartService';
import {
  getOrCreateSourceConfig,
  resolveSourceKey
} from '@/shared/constants/sourceColors';
import { useSyncHub } from '@/shared/context/SyncHubContext';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
// SqlitePayloadStore removed - using native module via useHealthData hook
import { ExportReportModal } from './ExportReportModal';
import { deleteManualEntry, insertManualEntry, useHealthData } from './native/useHealthData';
import type { ChartMode } from './native/VitalsChartModule';
// Storage stub - no native dependencies

type MetricRange = '1d' | '1w' | '1m' | '3m' | '6m' | '1y';
type MetricKey =
  | 'HEART_RATE' | 'RESTING_HEART_RATE' | 'WALKING_HEART_RATE_AVERAGE'
  | 'BLOOD_PRESSURE' | 'BLOOD_PRESSURE_SYSTOLIC' | 'BLOOD_PRESSURE_DIASTOLIC'
  | 'SPO2' | 'TEMPERATURE'
  | 'STEP_COUNT' | 'ACTIVE_ENERGY_BURNED' | 'WEIGHT' | 'HEIGHT'
  | 'RESPIRATION_RATE' | 'HEART_RATE_VARIABILITY_SDNN' | 'BLOOD_GLUCOSE' | 'BODY_FAT_PERCENTAGE'
  | 'BODY_MASS_INDEX' | 'LEAN_BODY_MASS'
  | 'DISTANCE_WALKING_RUNNING' | 'DISTANCE_CYCLING' | 'FLIGHTS_CLIMBED'
  | 'BASAL_ENERGY_BURNED' | 'EXERCISE_TIME' | 'CYCLING_POWER';

type SeriesPoint = {
  ts: number;
  value: number;
  label: string;
  source: string;
  sourceKey: string;
  unit: string;
  secondary?: string | number;
  note?: string;
  dbId?: number | string;
  idempotencyKey?: string;
  // Range bar data (for bucket aggregations: 1w / 1m / 3m / 6m / 1y)
  min?: number;
  max?: number;
  count?: number;
  topSource?: string;
  isRangeBar?: boolean;
};

// ─── Source Color Palette ──────────────────────────────────────────────────────

// Source colors are now centralized in @/shared/constants/sourceColors
// ─── Metric Config ────────────────────────────────────────────────────────────

type MetricConfig = {
  key: MetricKey;
  labelVi: string;
  labelEn: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  accent: string;
  accentLight: string;
  unitVi: string;
  unitEn: string;
  sectionKey: string;
  hasSecondary?: boolean;
  range?: [number, number];
  hero?: boolean;
};

const METRICS: MetricConfig[] = [
  { key: 'HEART_RATE',        labelVi: 'Nhịp tim',       labelEn: 'Heart Rate',       icon: 'favorite',              accent: '#ef4444', accentLight: '#fff1f2', unitVi: 'nhịp/phút', unitEn: 'bpm',    sectionKey: 'cardio', hero: true, range: [40, 200] },
  { key: 'RESTING_HEART_RATE', labelVi: 'Nhịp tim nghỉ', labelEn: 'Resting Heart Rate', icon: 'hotel',               accent: '#fb7185', accentLight: '#fff1f2', unitVi: 'nhịp/phút', unitEn: 'bpm',    sectionKey: 'cardio', range: [35, 140] },
  { key: 'WALKING_HEART_RATE_AVERAGE', labelVi: 'Nhịp tim khi đi bộ', labelEn: 'Walking Heart Rate', icon: 'directions-walk', accent: '#f43f5e', accentLight: '#fff1f2', unitVi: 'nhịp/phút', unitEn: 'bpm', sectionKey: 'cardio', range: [50, 190] },
  { key: 'BLOOD_PRESSURE',    labelVi: 'Huyết áp',       labelEn: 'Blood Pressure',   icon: 'monitor-heart',         accent: '#f97316', accentLight: '#fff7ed', unitVi: 'mmHg',      unitEn: 'mmHg',   sectionKey: 'cardio', hero: true, hasSecondary: true, range: [70, 220] },
  { key: 'BLOOD_PRESSURE_SYSTOLIC', labelVi: 'Huyết áp số trên', labelEn: 'Systolic Pressure', icon: 'water-drop',     accent: '#f97316', accentLight: '#fff7ed', unitVi: 'mmHg',      unitEn: 'mmHg',   sectionKey: 'cardio', range: [70, 220] },
  { key: 'BLOOD_PRESSURE_DIASTOLIC', labelVi: 'Huyết áp số dưới', labelEn: 'Diastolic Pressure', icon: 'water-drop',   accent: '#fb923c', accentLight: '#fff7ed', unitVi: 'mmHg',      unitEn: 'mmHg',   sectionKey: 'cardio', range: [40, 140] },
  { key: 'SPO2',              labelVi: 'Oxy trong máu',  labelEn: 'Blood Oxygen',     icon: 'air',                   accent: '#0ea5e9', accentLight: '#f0f9ff', unitVi: '%',         unitEn: '%',      sectionKey: 'cardio', hero: true, range: [70, 100] },
  { key: 'WEIGHT',            labelVi: 'Cân nặng',       labelEn: 'Weight',           icon: 'fitness-center',        accent: '#84cc16', accentLight: '#f7fee7', unitVi: 'kg',        unitEn: 'kg',     sectionKey: 'body', hero: true, range: [30, 200] },
  { key: 'HEIGHT',            labelVi: 'Chiều cao',       labelEn: 'Height',           icon: 'height',               accent: '#22c55e', accentLight: '#f0fdf4', unitVi: 'cm',     unitEn: 'cm',     sectionKey: 'body' },
  { key: 'BODY_MASS_INDEX',   labelVi: 'BMI',            labelEn: 'BMI',              icon: 'straighten',            accent: '#64748b', accentLight: '#f8fafc', unitVi: '',          unitEn: '',       sectionKey: 'body', range: [10, 60] },
  { key: 'LEAN_BODY_MASS',    labelVi: 'Khối lượng nạc', labelEn: 'Lean Body Mass',   icon: 'accessibility-new',     accent: '#16a34a', accentLight: '#f0fdf4', unitVi: 'kg',        unitEn: 'kg',     sectionKey: 'body', range: [20, 120] },
  { key: 'BODY_FAT_PERCENTAGE', labelVi: 'Mỡ cơ thể',     labelEn: 'Body Fat',        icon: 'percent',               accent: '#f59e0b', accentLight: '#fffbeb', unitVi: '%',         unitEn: '%',      sectionKey: 'body' },
  { key: 'STEP_COUNT',        labelVi: 'Số bước chân',    labelEn: 'Steps',           icon: 'directions-walk',       accent: '#14b8a6', accentLight: '#f0fdfa', unitVi: 'bước',      unitEn: 'steps',  sectionKey: 'activity', hero: true },
  { key: 'DISTANCE_WALKING_RUNNING', labelVi: 'Quãng đường đi/chạy', labelEn: 'Walking/Running Distance', icon: 'route', accent: '#0d9488', accentLight: '#f0fdfa', unitVi: 'm', unitEn: 'm', sectionKey: 'activity' },
  { key: 'DISTANCE_CYCLING',  labelVi: 'Quãng đường đạp xe', labelEn: 'Cycling Distance', icon: 'directions-bike',      accent: '#0284c7', accentLight: '#f0f9ff', unitVi: 'm',         unitEn: 'm',      sectionKey: 'activity' },
  { key: 'CYCLING_POWER',     labelVi: 'Công suất đạp xe', labelEn: 'Cycling Power', icon: 'speed',                    accent: '#2563eb', accentLight: '#eff6ff', unitVi: 'W',         unitEn: 'W',      sectionKey: 'activity', range: [0, 1500] },
  { key: 'FLIGHTS_CLIMBED',   labelVi: 'Số tầng đã leo', labelEn: 'Flights Climbed',  icon: 'stairs',                 accent: '#7c3aed', accentLight: '#f5f3ff', unitVi: 'tầng',      unitEn: 'flights', sectionKey: 'activity' },
  { key: 'TEMPERATURE',       labelVi: 'Nhiệt độ',       labelEn: 'Temperature',      icon: 'device-thermostat',     accent: '#f59e0b', accentLight: '#fffbeb', unitVi: '°C',        unitEn: '°C',     sectionKey: 'extra', range: [34, 42] },
  { key: 'RESPIRATION_RATE',  labelVi: 'Nhịp thở',       labelEn: 'Breathing Rate',   icon: 'waves',                 accent: '#06b6d4', accentLight: '#ecfeff', unitVi: 'lần/phút',  unitEn: '/min',   sectionKey: 'extra' },
  { key: 'HEART_RATE_VARIABILITY_SDNN', labelVi: 'Độ đều nhịp tim', labelEn: 'Heart Rhythm', icon: 'show-chart',       accent: '#a855f7', accentLight: '#faf5ff', unitVi: 'ms',        unitEn: 'ms',     sectionKey: 'extra', range: [10, 150] },
  { key: 'ACTIVE_ENERGY_BURNED', labelVi: 'Năng lượng đốt', labelEn: 'Calories',       icon: 'local-fire-department', accent: '#ef4444', accentLight: '#fef2f2', unitVi: 'kcal',      unitEn: 'kcal',   sectionKey: 'activity' },
  { key: 'BASAL_ENERGY_BURNED', labelVi: 'Năng lượng nền', labelEn: 'Resting Calories', icon: 'bedtime',              accent: '#f97316', accentLight: '#fff7ed', unitVi: 'kcal',      unitEn: 'kcal',   sectionKey: 'activity' },
  { key: 'EXERCISE_TIME',     labelVi: 'Thời gian vận động', labelEn: 'Exercise Time', icon: 'timer',                 accent: '#22c55e', accentLight: '#f0fdf4', unitVi: 'phút',      unitEn: 'min',    sectionKey: 'activity' },
  { key: 'BLOOD_GLUCOSE',     labelVi: 'Đường huyết',     labelEn: 'Blood Sugar',     icon: 'bloodtype',             accent: '#ec4899', accentLight: '#fdf2f8', unitVi: 'mg/dL',    unitEn: 'mg/dL',  sectionKey: 'extra' },
];

const SECTIONS: { key: string; icon: keyof typeof MaterialIcons.glyphMap; labelVi: string; labelEn: string }[] = [
  { key: 'cardio',    icon: 'favorite',          labelVi: 'Tim mạch',   labelEn: 'Heart' },
  { key: 'body',      icon: 'accessibility-new', labelVi: 'Thể chất',   labelEn: 'Body' },
  { key: 'activity',  icon: 'directions-run',    labelVi: 'Vận động',   labelEn: 'Activity' },
  { key: 'extra',     icon: 'more-horiz',        labelVi: 'Khác',       labelEn: 'More' },
];

const RANGE_OPTIONS: MetricRange[] = ['1d', '1w', '1m', '3m', '6m', '1y'];
const RANGE_LABELS_VI: Record<MetricRange, string> = { '1d': 'Hôm nay', '1w': 'Tuần', '1m': 'Tháng', '3m': '3 tháng', '6m': '6 tháng', '1y': 'Năm' };
const RANGE_LABELS_EN: Record<MetricRange, string> = { '1d': 'Today', '1w': 'Week', '1m': 'Month', '3m': '3 mo', '6m': '6 mo', '1y': 'Year' };

// ─── Chart Type Helpers ───────────────────────────────────────────────────────

/** Cumulative / activity metrics → always bar chart */
const CUMULATIVE_METRICS = new Set([
  'STEP_COUNT', 'ACTIVE_ENERGY_BURNED', 'DISTANCE_WALKING_RUNNING',
  'DISTANCE_CYCLING', 'FLIGHTS_CLIMBED', 'EXERCISE_TIME',
  'BASAL_ENERGY_BURNED', 'CYCLING_POWER',
] as const);

/** Body composition metrics → (kept for future use) */
const BODY_METRICS = new Set([
] as const);

/** Continuous vitals → line + scatter + safe zone */
const CONTINUOUS_METRICS = new Set([
  'HEART_RATE', 'RESTING_HEART_RATE', 'WALKING_HEART_RATE_AVERAGE',
  'SPO2', 'TEMPERATURE', 'RESPIRATION_RATE',
  'HEART_RATE_VARIABILITY_SDNN', 'BLOOD_GLUCOSE',
  'BLOOD_PRESSURE', 'BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC',
  'WEIGHT', 'HEIGHT', 'BODY_MASS_INDEX',
  'LEAN_BODY_MASS', 'BODY_FAT_PERCENTAGE',
] as const);

/** Range vitals → blood pressure dual-line (kept for future use) */
const RANGE_METRICS = new Set([
] as const);

type ChartStyle = 'line' | 'bar' | 'area' | 'range' | 'range-bar';

/**
 * Determines chart style based on metric type and time range.
 *
 * Continuous vitals (HR, SpO2, etc.):
 *   1d   → line + scatter (show rhythm throughout the day)
 *   1w+  → range bar (MIN/MAX per bucket — catch spikes & anomalies)
 *
 * Cumulative metrics (steps, calories) → always bar
 * Body metrics (weight, BMI) → area
 * Blood pressure → dual-line range
 */
function chartStyleFor(key: MetricKey, range: MetricRange): ChartStyle {
  if ((CUMULATIVE_METRICS as ReadonlySet<string>).has(key)) return 'bar';
  if ((BODY_METRICS as ReadonlySet<string>).has(key)) return 'area';
  if ((RANGE_METRICS as ReadonlySet<string>).has(key)) return 'range';
  if ((CONTINUOUS_METRICS as ReadonlySet<string>).has(key) && range !== '1d') return 'range-bar';
  return 'line';
}

/** Returns the range options available for a given metric. Body metrics hide Today. */
function rangeOptionsForMetric(key: MetricKey): MetricRange[] {
  const all: MetricRange[] = ['1d', '1w', '1m', '1y']; // Ẩn tạm: '3m', '6m'
  if ((BODY_METRICS as ReadonlySet<string>).has(key)) return all.filter((r) => r !== '1d');
  return all;
}

// ─── Safe Zone definitions (healthy ranges per metric) ───────────────────────

type SafeZone = { label: string; lo: number; hi: number; color: string };

const SAFE_ZONES: Partial<Record<MetricKey, SafeZone[]>> = {
  HEART_RATE: [
    { label: 'Bình thường', lo: 60, hi: 100, color: 'rgba(16,185,129,0.12)' },
    { label: 'Cao', lo: 100, hi: 150, color: 'rgba(251,191,36,0.10)' },
  ],
  RESTING_HEART_RATE: [
    { label: 'Bình thường', lo: 40, hi: 80, color: 'rgba(16,185,129,0.12)' },
  ],
  SPO2: [
    { label: 'Bình thường', lo: 95, hi: 100, color: 'rgba(16,185,129,0.12)' },
    { label: 'Thấp', lo: 90, hi: 95, color: 'rgba(251,191,36,0.10)' },
  ],
  TEMPERATURE: [
    { label: 'Bình thường', lo: 36.1, hi: 37.2, color: 'rgba(16,185,129,0.12)' },
    { label: 'Sốt nhẹ', lo: 37.2, hi: 38.0, color: 'rgba(251,191,36,0.10)' },
    { label: 'Sốt cao', lo: 38.0, hi: 42, color: 'rgba(239,68,68,0.10)' },
  ],
  RESPIRATION_RATE: [
    { label: 'Bình thường', lo: 12, hi: 20, color: 'rgba(16,185,129,0.12)' },
  ],
  BLOOD_GLUCOSE: [
    { label: 'Bình thường', lo: 70, hi: 100, color: 'rgba(16,185,129,0.12)' },
    { label: 'Cao', lo: 100, hi: 126, color: 'rgba(251,191,36,0.10)' },
  ],
  STEP_COUNT: [
    { label: 'Mục tiêu', lo: 8000, hi: 12000, color: 'rgba(16,185,129,0.12)' },
  ],
  BLOOD_PRESSURE: [
    { label: 'Bình thường', lo: 90, hi: 120, color: 'rgba(16,185,129,0.12)' },
    { label: 'Cao', lo: 120, hi: 140, color: 'rgba(251,191,36,0.10)' },
    { label: 'Nguy hiểm', lo: 140, hi: 220, color: 'rgba(239,68,68,0.10)' },
  ],
};

// ─── Goal Lines per metric ────────────────────────────────────────────────────

const GOAL_LINES: Partial<Record<MetricKey, number>> = {
  STEP_COUNT: 10000,
  ACTIVE_ENERGY_BURNED: 500,
  FLIGHTS_CLIMBED: 10,
  EXERCISE_TIME: 30,
  SPO2: 95,
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function startForRange(range: MetricRange): number | undefined {
  const now = Date.now();
  const d = 86400000;
  switch (range) {
    case '1d': return now - d;
    case '1w': return now - 7 * d;
    case '1m': return now - 30 * d;
    case '1y': return now - 365 * d;
  }
};

function windowForRange(range: MetricRange, offset: number): { since: number; until: number } {
  const now = new Date();
  const d = 86400000;
  if (range === '1d') {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    // until = cuối ngày (23:59:59.999)
    return { since: day.getTime(), until: day.getTime() + d - 1 };
  }
  if (range === '1w') {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate() - day.getDay() + offset * 7);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
    return { since: start.getTime(), until: end.getTime() - 1 };
  }
  if (range === '1m') {
    // offset=0 → previous month; offset=-1 → 2 months ago; offset=1 → current month
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
    return { since: start.getTime(), until: end.getTime() - 1 };
  }
  if (range === '1y') {
    const start = new Date(now.getFullYear() + offset, 0, 1);
    const end = new Date(now.getFullYear() + offset + 1, 0, 1);
    return { since: start.getTime(), until: end.getTime() - 1 };
  }
  const since = startForRange(range) ?? 0;
  return { since, until: Date.now() };
}

function getMetricValue(metric: MetricKey, payload: BoraclePayload) {
  const val = payload.payload?.value;
  if (metric === 'BLOOD_PRESSURE') {
    const sec = payload.payload?.secondary_values as Record<string, unknown> | undefined;
    const sys = typeof sec?.systolic_mmHg === 'number' ? sec.systolic_mmHg : null;
    const dia = typeof sec?.diastolic_mmHg === 'number' ? sec.diastolic_mmHg : null;
    return {
      value: typeof val === 'number' ? val : null,
      secondary: sys != null && dia != null ? `${Math.round(sys)}/${Math.round(dia)}` : null,
    };
  }
  if (metric === 'HEIGHT' && typeof val === 'number') {
    return { value: val > 3 ? val : val * 100, secondary: null };
  }
  if ((metric === 'DISTANCE_WALKING_RUNNING' || metric === 'DISTANCE_CYCLING') && typeof val === 'number') {
    return { value: val >= 1000 ? val / 1000 : val, secondary: val >= 1000 ? 'km' : null };
  }
  return { value: typeof val === 'number' ? val : null, secondary: null };
}

function formatValue(metric: MetricKey, value: number, secondary: string | null, config: MetricConfig, lang: 'vi' | 'en') {
  if (metric === 'BLOOD_PRESSURE') return secondary ?? `${value} ${config.unitVi}`;
  const frac = ['TEMPERATURE', 'WEIGHT', 'BLOOD_GLUCOSE', 'BODY_MASS_INDEX', 'LEAN_BODY_MASS'].includes(metric) || secondary === 'km' ? 1 : 0;
  const unit = secondary === 'km' ? 'km' : lang === 'vi' ? config.unitVi : config.unitEn;
  return `${value.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US', { minimumFractionDigits: frac, maximumFractionDigits: frac })}${unit ? ` ${unit}` : ''}`;
}

function formatTime(ts: number, lang: 'vi' | 'en') {
  return new Date(ts).toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
}

function editSecondaryInputValue(point: SeriesPoint | null | undefined): string {
  if (!point?.secondary) return '';
  if (typeof point.secondary === 'number') return String(point.secondary);
  const parts = point.secondary.split('/');
  const candidate = parts.length > 1 ? parts[1] : point.secondary;
  const parsed = parseFloat(candidate);
  return Number.isFinite(parsed) ? String(parsed) : '';
}

function secondaryAsString(value: SeriesPoint['secondary']): string | undefined {
  if (value == null) return undefined;
  return String(value);
}

function formatDate(ts: number, lang: 'vi' | 'en') {
  return new Date(ts).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { day: '2-digit', month: 'short', year: '2-digit' });
}

function formatAgo(ts: number | null, lang: 'vi' | 'en') {
  if (!ts) return '—';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60)  return lang === 'vi' ? 'vừa cập nhật' : 'just now';
  if (s < 3600) return lang === 'vi' ? `${Math.floor(s / 60)}p trước` : `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return lang === 'vi' ? `${Math.floor(s / 3600)}g trước` : `${Math.floor(s / 3600)}h ago`;
  return lang === 'vi' ? `${Math.floor(s / 86400)}ngày trước` : `${Math.floor(s / 86400)}d ago`;
}

function getNumericPayloadValue(payload: BoraclePayload | null): number | null {
  const value = payload?.payload?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeHeightMeters(height: number): number | null {
  if (!Number.isFinite(height) || height <= 0) return null;
  return height > 3 ? height / 100 : height;
}

function calculateBmi(weightKg: number, heightValue: number): number | null {
  const heightM = normalizeHeightMeters(heightValue);
  if (heightM == null) return null;

  const bmi = Number((weightKg / (heightM * heightM)).toFixed(1));
  return Number.isFinite(bmi) ? bmi : null;
}

function buildDerivedBmiPayload(
  weightPayload: BoraclePayload | null,
  heightPayload: BoraclePayload | null
): BoraclePayload | null {
  const weightKg = getNumericPayloadValue(weightPayload);
  const rawHeight = getNumericPayloadValue(heightPayload);
  const heightM = rawHeight == null ? null : normalizeHeightMeters(rawHeight);
  if (weightKg == null || heightM == null) return null;

  const bmi = Number((weightKg / (heightM * heightM)).toFixed(1));
  if (!Number.isFinite(bmi)) return null;

  return {
    device_id: 'derived:bmi',
    metric_type: 'BODY_MASS_INDEX' as BoraclePayload['metric_type'],
    payload: {
      value: bmi,
      secondary_values: {
        derived_from: ['WEIGHT', 'HEIGHT'],
        weight_kg: weightKg,
        height_m: heightM,
      },
    },
    unit: 'raw' as BoraclePayload['unit'],
    timestamp: Math.max(weightPayload?.timestamp ?? 0, heightPayload?.timestamp ?? 0),
  };
}

function buildDerivedBloodPressurePayload(
  systolicPayload: BoraclePayload | null,
  diastolicPayload: BoraclePayload | null
): BoraclePayload | null {
  const systolic = getNumericPayloadValue(systolicPayload);
  const diastolic = getNumericPayloadValue(diastolicPayload);
  if (systolic == null || diastolic == null) return null;
  if (!Number.isFinite(systolic) || !Number.isFinite(diastolic)) return null;

  return {
    device_id: 'derived:blood_pressure',
    metric_type: 'BLOOD_PRESSURE' as BoraclePayload['metric_type'],
    payload: {
      value: Math.round((systolic + diastolic) / 2),
      secondary_values: {
        derived_from: ['BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC'],
        systolic_mmHg: systolic,
        diastolic_mmHg: diastolic,
      },
    },
    unit: 'mmHg' as BoraclePayload['unit'],
    timestamp: Math.max(systolicPayload?.timestamp ?? 0, diastolicPayload?.timestamp ?? 0),
  };
}

function sortAsc<T>(arr: T[], key: (t: T) => number): T[] {
  return [...arr].sort((a, b) => key(a) - key(b));
}

function buildSmoothPath(points: SeriesPoint[], w: number, h: number, pad = 16) {
  if (points.length === 0) return { line: '', area: '', dots: [] as { x: number; y: number; i: number }[] };
  const vals = points.map((p) => p.value);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = Math.max(1, hi - lo);
  const uw = Math.max(1, w - pad * 2);
  const uh = Math.max(1, h - pad * 2);

  const dots = points.map((_, i) => ({
    x: pad + i * (uw / Math.max(1, points.length - 1)),
    y: pad + (1 - (points[i].value - lo) / span) * uh,
    i,
  }));

  if (dots.length === 1) {
    return { line: '', area: '', dots };
  }

  let line = `M${dots[0].x.toFixed(1)},${dots[0].y.toFixed(1)}`;
  for (let i = 0; i < dots.length - 1; i++) {
    const p0 = i > 0 ? dots[i - 1] : dots[0];
    const p1 = dots[i];
    const p2 = dots[i + 1];
    const p3 = i < dots.length - 2 ? dots[i + 2] : p2;
    const tension = 0.35;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;
    line += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }

  const area = `${line} L${(pad + uw).toFixed(1)},${(pad + uh).toFixed(1)} L${pad},${(pad + uh).toFixed(1)} Z`;
  return { line, area, dots };
}

/** Build segmented paths from ChartDataPoint[] without connecting across gaps. */
function buildSegmentedPathFromChart(
  points: ChartDataPoint[],
  w: number,
  h: number,
  pad = 16,
  yBounds?: { lo: number; hi: number },
  chartWindow?: { since: number; until: number },
) {
  const valid = points.filter((p) => !p.gap && p.avg != null);
  if (points.length === 0 || valid.length === 0) {
    return { lines: [] as string[], areas: [] as string[], dots: [] as { x: number; y: number; i: number; pointIndex: number }[] };
  }
  const vals = valid.map((p) => p.avg!);
  const lo = yBounds?.lo ?? Math.min(...vals);
  const hi = yBounds?.hi ?? Math.max(...vals);
  const span = Math.max(1, hi - lo);
  const uw = Math.max(1, w - pad * 2);
  const uh = Math.max(1, h - pad * 2);
  const clampY = (y: number) => Math.max(pad, Math.min(pad + uh, y));

  // Time-based x positioning if chartWindow provided, otherwise even by count
  const getX = (i: number, ts: number) => {
    if (chartWindow && chartWindow.until > chartWindow.since) {
      const t = Math.max(0, Math.min(1, (ts - chartWindow.since) / (chartWindow.until - chartWindow.since)));
      return pad + t * uw;
    }
    return pad + i * (uw / Math.max(1, points.length - 1));
  };

  const allDots = points.map((p, i) => ({
    x: getX(i, new Date(p.bucket).getTime()),
    y: p.avg == null ? null : clampY(pad + (1 - (p.avg! - lo) / span) * uh),
    i,
  }));

  const dots = allDots
    .filter((dot) => dot.y != null && !points[dot.i].gap)
    .map((dot, pointIndex) => ({ x: dot.x, y: dot.y!, i: dot.i, pointIndex }));

  const makePath = (segment: typeof dots): string => {
    if (segment.length === 0) return '';
    if (segment.length === 1) return `M${segment[0].x.toFixed(1)},${segment[0].y.toFixed(1)}`;

    let path = `M${segment[0].x.toFixed(1)},${segment[0].y.toFixed(1)}`;
    for (let i = 0; i < segment.length - 1; i++) {
      const p0 = i > 0 ? segment[i - 1] : segment[0];
      const p1 = segment[i];
      const p2 = segment[i + 1];
      const p3 = i < segment.length - 2 ? segment[i + 2] : p2;
      const tension = 0.35;
      const cp1x = p1.x + (p2.x - p0.x) * tension;
      const cp1y = p1.y + (p2.y - p0.y) * tension;
      const cp2x = p2.x - (p3.x - p1.x) * tension;
      const cp2y = p2.y - (p3.y - p1.y) * tension;
      path += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
    }
    return path;
  };

  const lines: string[] = [];
  const areas: string[] = [];
  let segment: typeof dots = [];

  points.forEach((point, i) => {
    const dot = dots.find((d) => d.i === i);
    if (!dot || point.gap || point.avg == null) {
      if (segment.length > 0) {
        const line = makePath(segment);
        lines.push(line);
        areas.push(`${line} L${segment[segment.length - 1].x.toFixed(1)},${(pad + uh).toFixed(1)} L${segment[0].x.toFixed(1)},${(pad + uh).toFixed(1)} Z`);
        segment = [];
      }
      return;
    }
    segment.push(dot);
  });
  if (segment.length > 0) {
    const line = makePath(segment);
    lines.push(line);
    areas.push(`${line} L${segment[segment.length - 1].x.toFixed(1)},${(pad + uh).toFixed(1)} L${segment[0].x.toFixed(1)},${(pad + uh).toFixed(1)} Z`);
  }

  return { lines, areas, dots };
}

/** Build a smooth path from dots array (reusable helper). */
function buildPathFromDots(dots: { x: number; y: number }[]): string {
  if (dots.length === 0) return '';
  if (dots.length === 1) return `M${dots[0].x.toFixed(1)},${dots[0].y.toFixed(1)}`;

  let path = `M${dots[0].x.toFixed(1)},${dots[0].y.toFixed(1)}`;
  const tension = 0.35;
  for (let i = 0; i < dots.length - 1; i++) {
    const p0 = i > 0 ? dots[i - 1] : dots[0];
    const p1 = dots[i];
    const p2 = dots[i + 1];
    const p3 = i < dots.length - 2 ? dots[i + 2] : p2;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;
    path += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return path;
}

// ─── Notebook Metric Row

function VitalChart({
  points,
  config,
  selectedPoint,
  onSelectPoint,
  width,
  height,
  lang,
  range,
  periodOffset,
  onSwipeLeft,
  onSwipeRight,
  perSourceForKey,
  allAggregate,
  sourceFilter,
  viewMode,
  chartFadeAnim,
}: {
  points: ChartDataPoint[];
  config: MetricConfig;
  selectedPoint: SeriesPoint | null;
  onSelectPoint: (p: SeriesPoint | null) => void;
  width: number;
  height: number;
  lang: 'vi' | 'en';
  range: MetricRange;
  periodOffset: number;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  perSourceForKey?: ChartSeriesPerSourceResponse | null;
  /** The unfiltered ALL/combined aggregate for rendering ALL bar. */
  allAggregate?: ChartDataPoint[] | null;
  sourceFilter?: string;
  /** View mode: 'ALL' = combined, 'BY_SOURCE' = per-source separate view */
  viewMode?: 'ALL' | 'BY_SOURCE';
  chartFadeAnim?: Animated.Value;
}) {
  const isDark = useColorScheme() === 'dark';
  const effectiveViewMode = viewMode ?? 'ALL';
  const chartStyle = chartStyleFor(config.key, range);
  const isBarChart = chartStyle === 'bar';
  const isRangeBarChart = chartStyle === 'range-bar';
  const isAreaChart = chartStyle === 'area';
  const isRangeChart = chartStyle === 'range';
  const swipeThreshold = width * 0.15;
  const swipeFiredRef = useRef(false);

  const panResponder = useMemo(
    () => PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8,
      onPanResponderGrant: () => { swipeFiredRef.current = false; },
      onPanResponderMove: (_, g) => {
        if (!swipeFiredRef.current && g.dx < -swipeThreshold) {
          swipeFiredRef.current = true;
          onSwipeLeft?.();
        } else if (!swipeFiredRef.current && g.dx > swipeThreshold) {
          swipeFiredRef.current = true;
          onSwipeRight?.();
        }
      },
    }),
    [onSwipeLeft, onSwipeRight, swipeThreshold],
  );

  const validPoints = points.filter((p) => !p.gap && p.avg != null);
  const vals = validPoints.flatMap((p) =>
    isRangeChart && p.secondary_avg != null ? [p.avg!, p.secondary_avg] : [p.avg!]
  );
  const lo = vals.length > 0 ? Math.min(...vals) : 0;
  const hi = vals.length > 0 ? Math.max(...vals) : 100;
  const rawSpan = Math.max(1, hi - lo);
  const span = rawSpan;

  const pad = 16;
  const expandedWidth = range === '1d' ? width * 2.5 : range === '1w' ? width * 1.0 : range === '1m' ? width * 2 : range === '1y' ? width * 1.0 : width * 2;
  const expandedUw = expandedWidth - pad * 2;

  // Fixed Y-axis bounds for range-bar charts (consistent, not data-driven)
  const FIXED_Y: Record<string, { lo: number; hi: number }> = {
    // Cumulative metrics (bar chart): always start from 0
    STEP_COUNT: { lo: 0, hi: 10000 },
    ACTIVE_ENERGY_BURNED: { lo: 0, hi: 1000 },
    DISTANCE_WALKING_RUNNING: { lo: 0, hi: 15000 },
    DISTANCE_CYCLING: { lo: 0, hi: 50000 },
    FLIGHTS_CLIMBED: { lo: 0, hi: 50 },
    EXERCISE_TIME: { lo: 0, hi: 120 },
    BASAL_ENERGY_BURNED: { lo: 0, hi: 3000 },
    CYCLING_POWER: { lo: 0, hi: 1500 },
    // Continuous metrics
    HEART_RATE: { lo: 0, hi: 200 },
    RESTING_HEART_RATE: { lo: 0, hi: 200 },
    WALKING_HEART_RATE_AVERAGE: { lo: 0, hi: 200 },
    SPO2: { lo: 80, hi: 100 },
    BLOOD_PRESSURE: { lo: 40, hi: 200 },
    BLOOD_PRESSURE_SYSTOLIC: { lo: 70, hi: 200 },
    BLOOD_PRESSURE_DIASTOLIC: { lo: 40, hi: 140 },
    TEMPERATURE: { lo: 35, hi: 42 },
    RESPIRATION_RATE: { lo: 0, hi: 60 },
    HEART_RATE_VARIABILITY_SDNN: { lo: 0, hi: 200 },
    BLOOD_GLUCOSE: { lo: 20, hi: 400 },
    WEIGHT: { lo: 30, hi: 200 },
    HEIGHT: { lo: 100, hi: 220 },
    BODY_MASS_INDEX: { lo: 10, hi: 60 },
    LEAN_BODY_MASS: { lo: 20, hi: 120 },
    BODY_FAT_PERCENTAGE: { lo: 0, hi: 60 },
  };
  const fixed = FIXED_Y[config.key] ?? { lo, hi };
  const yLo = fixed.lo;
  const yHi = fixed.hi;
  const ySpan = Math.max(1, yHi - yLo);
  const yMid = (yLo + yHi) / 2;

  const calcY = (val: number) => {
    const y = pad + (1 - (val - yLo) / ySpan) * (height - pad * 2);
    return Math.max(pad, Math.min(height - pad, y));
  };
  const midY = calcY(yMid);
  const topY = pad;
  const botY = height - pad;

  const labelTop = yHi.toLocaleString('vi-VN', { maximumFractionDigits: 0 });
  const labelMid = Math.round(yMid).toLocaleString('vi-VN');
  const labelBot = yLo.toLocaleString('vi-VN', { maximumFractionDigits: 0 });

  const scrollRef = useRef<ScrollView>(null);

  const chartWindow = useMemo(() => windowForRange(range, periodOffset), [range, periodOffset]);

  const { lines, areas, dots } = useMemo(
    () => buildSegmentedPathFromChart(points, expandedWidth, height, pad, { lo: yLo, hi: yHi }, chartWindow),
    [points, expandedWidth, height, pad, yLo, yHi, chartWindow]
  );

  // Auto-scroll to "now" when chart loads or range changes
  useEffect(() => {
    if (!scrollRef.current) return;
    const now = Date.now();
    const { since, until } = chartWindow;
    if (now < since || now > until) return;
    const t = Math.max(0, Math.min(1, (now - since) / (until - since)));
    const targetScrollX = t * expandedWidth - width * 0.6;
    setTimeout(() => {
      scrollRef.current?.scrollTo({ x: Math.max(0, targetScrollX), animated: false });
    }, 100);
  }, [chartWindow, expandedWidth, width]);
  const xForTime = useCallback((ts: number) => {
    const spanMs = Math.max(1, chartWindow.until - chartWindow.since);
    const t = Math.max(0, Math.min(1, (ts - chartWindow.since) / spanMs));
    return pad + t * expandedUw;
  }, [chartWindow, pad, expandedUw]);
  const displayTimeForBucket = useCallback((bucket: string) => {
    const ts = new Date(bucket).getTime();
    return Math.max(chartWindow.since, Math.min(chartWindow.until - 1, ts));
  }, [chartWindow]);
  const xForBucket = useCallback((bucket: string) => xForTime(displayTimeForBucket(bucket)), [displayTimeForBucket, xForTime]);

  const xLabels = useMemo((): { x: number; text: string; isFirst: boolean; isLast: boolean }[] => {
    if (points.length === 0) return [];
    const sinceMs = chartWindow.since;
    const untilMs = chartWindow.until;
    const periodMs = untilMs - sinceMs;
    if (periodMs <= 0) return [];

    const makeLabel = (ms: number): string => {
      const d = new Date(ms);
      if (range === '1d') {
        return d.toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
      } else if (range === '1w') {
        return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { day: 'numeric', month: 'short' });
      } else if (range === '1m') {
        return lang === 'vi' ? `${d.getDate()}` : `${d.getDate()}`;
      } else if (range === '1y') {
        return lang === 'vi' ? `${d.getMonth() + 1}` : `${d.getMonth() + 1}`;
      } else if (range === '3m' || range === '6m') {
        return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short' });
      } else {
        return lang === 'vi' ? `Thg ${d.getMonth() + 1}` : d.toLocaleDateString('en-US', { month: 'short' });
      }
    };

    // For bar/range-bar charts: align labels with actual bucket positions
    // For line charts: evenly-spaced across the time window
    const isBarOrRange = isBarChart || isRangeBarChart;
    const validPoints = points.filter((p) => !p.gap && p.avg != null);
    
    const labels: { x: number; text: string; isFirst: boolean; isLast: boolean }[] = [];
    
    if (isBarOrRange && validPoints.length > 0) {
      // For weekly chart: only use last 7 days, monthly: 31 days
      const isWeekly = range === '1w';
      const isMonthly = range === '1m';
      const isYearly = range === '1y';
      const maxDays = isMonthly ? 31 : isWeekly ? 7 : isYearly ? 12 : 6;
      const weeklyValidPoints = isWeekly ? validPoints.slice(-7)
        : isMonthly ? validPoints.slice(-31)
        : validPoints;
      const sampleCount = Math.min(maxDays, weeklyValidPoints.length);

      if (isMonthly) {
        // Monthly: show day labels in blocks (1,2,3...hide...28,29,30,31)
        const showEvery = 5; // Show every 5th day (1,6,11,16,21,26,31)
        for (let day = 1; day <= Math.min(31, sampleCount); day += showEvery) {
          const idx = day - 1;
          if (idx < weeklyValidPoints.length) {
            const pt = weeklyValidPoints[idx];
            const ptTs = new Date(pt.bucket).getTime();
            const x = xForBucket(pt.bucket);
            labels.push({
              x,
              text: makeLabel(ptTs),
              isFirst: day === 1,
              isLast: day >= 26, // Show 26, 31
            });
          }
        }
        // Always add last day (31) if not already added
        const lastIdx = weeklyValidPoints.length - 1;
        if (lastIdx >= 0 && labels.length > 0 && !labels[labels.length - 1].isLast) {
          const pt = weeklyValidPoints[lastIdx];
          const ptTs = new Date(pt.bucket).getTime();
          const x = xForBucket(pt.bucket);
          labels[labels.length - 1].isLast = true;
          labels.push({
            x,
            text: makeLabel(ptTs),
            isFirst: false,
            isLast: true,
          });
        }
      } else if (isYearly) {
        // Yearly: show 12 months
        for (let month = 0; month < 12; month++) {
          const idx = month;
          if (idx < weeklyValidPoints.length) {
            const pt = weeklyValidPoints[idx];
            const ptTs = new Date(pt.bucket).getTime();
            const x = xForBucket(pt.bucket);
            labels.push({
              x,
              text: makeLabel(ptTs),
              isFirst: month === 0,
              isLast: month === 11,
            });
          }
        }
      } else if (isWeekly) {
        // Weekly: show 7 days
        for (let day = 0; day < 7; day++) {
          const idx = day;
          if (idx < weeklyValidPoints.length) {
            const pt = weeklyValidPoints[idx];
            const ptTs = new Date(pt.bucket).getTime();
            const x = xForBucket(pt.bucket);
            labels.push({
              x,
              text: makeLabel(ptTs),
              isFirst: day === 0,
              isLast: day === 6,
            });
          }
        }
      } else {
        // 1d or other ranges: use xForBucket like bars
        const step = Math.max(1, Math.floor(weeklyValidPoints.length / sampleCount));
        for (let i = 0; i < weeklyValidPoints.length && labels.length < sampleCount; i += step) {
          const pt = weeklyValidPoints[i];
          const ptTs = new Date(pt.bucket).getTime();
          const x = xForBucket(pt.bucket);
          labels.push({
            x,
            text: makeLabel(ptTs),
            isFirst: i === 0,
            isLast: i >= weeklyValidPoints.length - step || labels.length === sampleCount - 1,
          });
        }
      }
    } else {
      // Line/area chart: use hour-aligned labels to match bands (show every 4 hours)
      const showEvery = 4; // Show label every 4 hours
      const totalHours = Math.ceil(periodMs / (60 * 60 * 1000));
      const labelCount = Math.max(2, Math.floor(totalHours / showEvery));
      for (let i = 0; i <= labelCount; i++) {
        let ms: number;
        let xPos: number;
        if (range === '1d') {
          // Align with hourly bands
          const hourMs = 60 * 60 * 1000;
          const startHour = Math.ceil(sinceMs / hourMs) * hourMs;
          ms = startHour + (i * showEvery * hourMs);
          ms = Math.min(ms, untilMs - 1);
          const t = Math.max(0, Math.min(1, (ms - sinceMs) / periodMs));
          xPos = pad + t * expandedUw;
        } else {
          ms = sinceMs + (i / labelCount) * periodMs;
          xPos = pad + (i / labelCount) * expandedUw;
        }
        labels.push({
          x: xPos,
          text: makeLabel(ms),
          isFirst: i === 0,
          isLast: i === labelCount,
        });
      }
    }
    return labels;
  }, [points, lang, range, chartWindow, expandedUw, pad, isBarChart, isRangeBarChart]);

  const gridColor = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
  const gridColorMid = isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)';
  const labelColor = isDark ? '#4b5563' : '#9ca3af';
  const selectedIdx = selectedPoint ? points.findIndex((p) => !p.gap && new Date(p.bucket).getTime() === selectedPoint.ts) : -1;
  // For bar charts: only show 7 days max for weekly view
  const isWeeklyBar = isBarChart && range === '1w';
  // For dots: cap based on range (24 for 1d, 7 for 1w)
  const dotsMaxCount = range === '1d' ? 24 : range === '1w' ? 7 : undefined;
  const weeklyFilteredPoints = isWeeklyBar ? points.slice(-7) : points;
  const dotsFilteredPoints = dotsMaxCount ? points.slice(-dotsMaxCount) : points;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'stretch' }}
      onTouchEnd={(e) => {
        // Dismiss tooltip when tapping outside chart area
        const { locationX, locationY } = e.nativeEvent;
        // Check if tap is outside chart area (pad area or Y-axis area)
        if (locationX < 48 || locationX > 48 + expandedWidth ||
            locationY < 0 || locationY > height + 20) {
          onSelectPoint(null);
        }
        // Stop propagation so inner touch handlers aren't also called
        e.stopPropagation();
      }}
    >
      {/* ─── Fixed Y-axis (stays in place when scrolling) ─────────────── */}
      <View style={{ width: 48, height: height + 20, justifyContent: 'space-between', paddingVertical: pad - 4 }}>
        <Text style={[styles.yAxisLabel, { color: labelColor }]}>{labelTop}</Text>
        <Text style={[styles.yAxisLabel, { color: labelColor }]}>{labelMid}</Text>
        <Text style={[styles.yAxisLabel, { color: labelColor }]}>{labelBot}</Text>
      </View>

      {/* ─── Scrollable Chart Area ───────────────────────────────────── */}
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEnabled={true}
        decelerationRate="fast"
        contentContainerStyle={{ width: expandedWidth, paddingRight: 20 }}
        snapToInterval={50}
        bounces={true}
        alwaysBounceHorizontal={true}
        scrollEventThrottle={16}
        onTouchEnd={(e) => {
          const { locationX } = e.nativeEvent;
          if (locationX < pad || locationX > pad + expandedUw) return;
          if (points.length === 0) return;
          const validPts = points.filter((p) => !p.gap && p.avg != null);
          if (validPts.length === 0) return;

          // Map touch X position to timestamp
          const t = Math.max(0, Math.min(1, (locationX - pad) / expandedUw));
          const touchTs = chartWindow.since + t * (chartWindow.until - chartWindow.since);

          // Find the closest data point to the touched timestamp
          let closestPt = validPts[0];
          let closestIdx = 0;
          let minDiff = Math.abs(new Date(closestPt.bucket).getTime() - touchTs);

          points.forEach((pt, i) => {
            if (pt.gap || pt.avg == null) return;
            const diff = Math.abs(new Date(pt.bucket).getTime() - touchTs);
            if (diff < minDiff) {
              minDiff = diff;
              closestPt = pt;
              closestIdx = i;
            }
          });

          const ptTs = new Date(closestPt.bucket).getTime();
          const ptDate = new Date(ptTs);
          const ptDay = ptDate.getDate();
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

          onSelectPoint({
            ts: ptTs,
            value: closestPt.avg!,
            label: `${ptDay} ${ptDate.toLocaleDateString('vi-VN', { month: 'short' })}`,
            source: closestPt.topSource ?? '?',
            sourceKey: closestPt.topSource ?? 'DEFAULT',
            unit: config.unitVi,
            secondary: undefined,
            count: closestPt.count,
            min: closestPt.min ?? undefined,
            max: closestPt.max ?? undefined,
            isRangeBar: isRangeBarChart,
          });
        }}
      >
      <Animated.View style={{ opacity: chartFadeAnim ?? 1, width: expandedWidth, height: height + 20 }}>
      <Pressable
        style={{ width: expandedWidth, height: height + 20 }}
        onPress={(e) => {
          const { locationX, locationY } = e.nativeEvent;
          if (locationX < pad || locationX > pad + expandedUw ||
              locationY < pad || locationY > height - pad) {
            onSelectPoint(null);
          }
        }}
      >
          <Svg width={expandedWidth} height={height + 20} viewBox={`0 0 ${expandedWidth} ${height + 20}`}>
          <Defs>
            <LinearGradient id="areaGradLight" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={config.accent} stopOpacity={0.25} />
              <Stop offset="60%" stopColor={config.accent} stopOpacity={0.06} />
              <Stop offset="100%" stopColor={config.accent} stopOpacity={0.01} />
            </LinearGradient>
            <LinearGradient id="areaGradDark" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={config.accent} stopOpacity={0.3} />
              <Stop offset="60%" stopColor={config.accent} stopOpacity={0.08} />
              <Stop offset="100%" stopColor={config.accent} stopOpacity={0.02} />
            </LinearGradient>
            <ClipPath id="chartYClip">
              <Rect x={pad} y={pad} width={expandedUw} height={height - pad * 2} />
            </ClipPath>
          </Defs>

          {/* Background */}
          <Rect x={pad} y={topY} width={expandedUw} height={height - pad * 2} fill={isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.015)'} rx={4} />

          {/* DEBUG: 12 month bands for 1y range - DISABLED */}
          {false && (() => {
          })()}

          {/* Grid lines */}
          <Line x1={pad} y1={topY} x2={pad + expandedUw} y2={topY} stroke={gridColor} strokeWidth={1} />
          <Line x1={pad} y1={midY} x2={pad + expandedUw} y2={midY} stroke={gridColorMid} strokeWidth={1} strokeDasharray="4 4" />
          <Line x1={pad} y1={botY} x2={pad + expandedUw} y2={botY} stroke={gridColor} strokeWidth={1} />

          {/* ─── Safe Zone bands (continuous vitals) ─────────────────────────── */}
          {!isBarChart && SAFE_ZONES[config.key]?.map((zone, zi) => {
            const zoneTop = calcY(zone.hi);
            const zoneBot = calcY(zone.lo);
            const zoneH = Math.max(0, zoneTop - zoneBot);
            if (zoneBot < pad || zoneTop > height - pad) return null;
            return (
              <Rect
                key={zi}
                x={pad}
                y={Math.max(pad, zoneBot)}
                width={expandedUw}
                height={Math.min(zoneH, height - pad * 2 - (Math.max(pad, zoneBot) - pad))}
                fill={zone.color}
              />
            );
          })}

          {/* ─── Goal line (cumulative + SpO2 continuous + range-bar) ──────── */}
          {(isBarChart || (config.key === 'SPO2')) && GOAL_LINES[config.key] != null && (() => {
            const goal = GOAL_LINES[config.key]!;
            if (goal < yLo || goal > yHi) return null;
            const goalY = calcY(goal);
            return (
              <>
                <Line
                  x1={pad} y1={goalY} x2={pad + expandedUw} y2={goalY}
                  stroke={config.accent} strokeWidth={1.5} strokeDasharray="6 3" opacity={0.6}
                />
                <SvgText
                  x={pad + expandedUw - 2} y={goalY - 3}
                  fontSize={8} fill={config.accent} textAnchor="end" fontWeight="600" opacity={0.8}
                >
                  {goal.toLocaleString()}
                </SvgText>
              </>
            );
          })()}

          {/* ─── Line / Area Chart ─────────────────────────────────────────── */}
          {!isBarChart && !isRangeBarChart && ((): React.ReactNode => {
            const perSrcBuckets = perSourceForKey?.points ?? [] as PerSourceBucketPoint[];
            const hasPerSource = !!(perSourceForKey?.points?.some((pt) => pt.sources && pt.sources.length > 0));
            // Hiển thị per-source lines khi:
            // 1. user chọn 1 source cụ thể (sourceFilter !== 'ALL'), HOẶC
            // 2. đang ở chế độ BY_SOURCE (effectiveViewMode='BY_SOURCE') và có per-source data
            const showPerSourceLines = hasPerSource && (sourceFilter !== 'ALL' || effectiveViewMode === 'BY_SOURCE');
            const uh = height - pad * 2;

            // Chỉ render per-source lines khi user chọn source cụ thể hoặc ở BY_SOURCE mode
            if (showPerSourceLines) {
              const allSources = new Map<string, { bucket: string; avg: number | null; gap: boolean }[]>();
              for (const bucketPt of perSrcBuckets) {
                if (!bucketPt.sources) continue;
                for (const srcPt of bucketPt.sources) {
                  const srcKey = srcPt.source;
                  if (!allSources.has(srcKey)) allSources.set(srcKey, []);
                  allSources.get(srcKey)!.push({ bucket: bucketPt.bucket, avg: srcPt.avg, gap: bucketPt.gap });
                }
              }

              return (
                <>
                  {Array.from(allSources.entries()).map(([srcKey, srcPoints]) => {
                    const srcColor = resolveChartSourceColor(srcKey);
                    const srcDots = srcPoints
                      .filter((pt) => !pt.gap && pt.avg != null)
                      .map((pt) => {
                        const x = xForBucket(pt.bucket);
                        const y = calcY(pt.avg!);
                        return { x, y };
                      });
                    if (srcDots.length < 2) return null;
                    const srcLinePath = buildPathFromDots(srcDots);
                    const srcAreaPath = `${srcLinePath} L${srcDots[srcDots.length - 1].x.toFixed(1)},${(pad + uh).toFixed(1)} L${srcDots[0].x.toFixed(1)},${(pad + uh).toFixed(1)} Z`;
                    const opacity = 0.85; // Always show with full opacity
                    return (
                      <Fragment key={`src-line-${srcKey}`}>
                        <Path d={srcAreaPath} fill={srcColor} opacity={opacity * 0.12} clipPath="url(#chartYClip)" />
                        <Path d={srcLinePath} fill="none" stroke={srcColor} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" opacity={0.15 * opacity} clipPath="url(#chartYClip)" />
                        <Path d={srcLinePath} fill="none" stroke={srcColor} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" opacity={opacity} clipPath="url(#chartYClip)" />
                      </Fragment>
                    );
                  })}
                </>
              );
            }

            // Non-comparison or no per-source data: single line with config color
            return (
              <>
                {/* Area fill */}
                {areas.map((areaPath, i) => (
                  <Path key={`area-${i}`} d={areaPath} fill={isDark ? 'url(#areaGradDark)' : 'url(#areaGradLight)'} clipPath="url(#chartYClip)" />
                ))}

                {/* Line with glow */}
                {lines.map((linePath, i) => (
                  <Fragment key={`line-${i}`}>
                    <Path d={linePath} fill="none" stroke={config.accent} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" opacity={0.12} clipPath="url(#chartYClip)" />
                    <Path d={linePath} fill="none" stroke={config.accent} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" clipPath="url(#chartYClip)" />
                  </Fragment>
                ))}
              </>
            );
          })()}

          {/* ─── Range Bar Chart (1w / 1m / 3m / 6m / 1y — continuous vitals) ────────── */}
          {/* Spec: vitals_heart_rate.md §2.2 — MIN→MAX vertical bar with AVG marker */}
          {isRangeBarChart && ((): React.ReactNode => {
            // Use per-source data for overlay bars
            const perSrcBuckets = perSourceForKey?.points ?? [] as PerSourceBucketPoint[];
            const hasPerSource = !!(perSourceForKey?.points?.some((pt) => pt.sources && pt.sources.length > 0));

            const allData: ChartDataPoint[] = allAggregate ?? points as ChartDataPoint[];
            const validAll = allData.filter((pt) => !pt.gap);
            if (validAll.length === 0) return null;

            return validAll.map((pt, i) => {
              const totalLen = allData.length;
              // Max items per range
              const maxItems = range === '1y' ? 12 : range === '1m' ? 31 : range === '1w' ? 7 : totalLen;
              // Bar width = band width = expandedUw / maxItems, with small gap
              const bandW = expandedUw / maxItems;
              const barGap = bandW * 0.1; // 10% gap
              const slotW = Math.max(8, bandW - barGap);
              const centerX = xForBucket(pt.bucket);
              const cellX = centerX - slotW / 2;
              const chartTop = pad;
              const chartBottom = height - pad;
              const chartH = chartBottom - chartTop;

              const allMin: number | null = pt.min ?? pt.avg ?? null;
              const allMax: number | null = pt.max ?? pt.avg ?? null;
              if (allMin == null || allMax == null) return null;

              const minY = calcY(allMin);
              const maxY = calcY(allMax);
              const barH = Math.max(4, minY - maxY);
              const barW = slotW * 0.8;
              const barX = cellX + (slotW - barW) / 2;
              const isRange = allMin !== allMax;
              const bucketDisplayTs = displayTimeForBucket(pt.bucket);
              const bucketTs = new Date(pt.bucket).getTime();
              // Selection threshold: 1 hour for 1w, 1 day for 1m+
              const selectionThreshold = range === '1m' ? 86400000 : range === '1y' ? 30 * 86400000 : 3600000;
              const isSelected = selectedPoint != null &&
                Math.abs(bucketTs - selectedPoint.ts) < selectionThreshold;

              // BY_SOURCE mode: filter by sourceFilter
              const topSrcKey = pt.topSource ?? 'DEFAULT';
              // Khi sourceFilter='ALL': hiển thị tất cả bars; khi chọn device cụ thể: chỉ hiển thị device đó
              const matchesSource = sourceFilter === 'ALL' || topSrcKey === sourceFilter;
              // Always show bars (opacity doesn't need to hide bars since other sources won't be in data)
              const allOpacity = isSelected ? 0.95 : 0.88;
              // Bar color: use source color if source matches filter
              const allBarColor = sourceFilter === 'ALL'
                ? (pt.topSource ? resolveChartSourceColor(pt.topSource) : config.accent)
                : (matchesSource ? resolveChartSourceColor(sourceFilter) : config.accent);

              const allSeriesPt: SeriesPoint = {
                ts: bucketTs,
                value: pt.avg ?? ((allMin + allMax) / 2),
                label: '',
                source: pt.topSource ?? 'ALL',
                sourceKey: pt.topSource ?? 'DEFAULT',
                unit: lang === 'vi' ? config.unitVi : config.unitEn,
                min: allMin,
                max: allMax,
                count: pt.count,
                topSource: pt.topSource ?? undefined,
                isRangeBar: true,
              };

              const rawPt: PerSourceBucketPoint | null = perSrcBuckets.find((b) => b.bucket === pt.bucket) ?? null;

              const handlePress = () => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                if (isSelected) {
                  onSelectPoint(null);
                } else {
                  onSelectPoint(allSeriesPt);
                }
              };

              return (
                <Fragment key={`rb-${i}`}>
                  {/* Full-height invisible tap cell */}
                  <Rect
                    x={cellX} y={chartTop}
                    width={slotW} height={chartH}
                    fill="transparent"
                    onPress={handlePress}
                  />

                  {/* Selection highlight */}
                  {isSelected && (
                    <Rect
                      x={cellX} y={chartTop}
                      width={slotW} height={chartH}
                      fill={isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)'}
                    />
                  )}

                  {/* Vertical selection line */}
                  {isSelected && (
                    <Line
                      x1={centerX} y1={pad}
                      x2={centerX} y2={height - pad}
                      stroke={isDark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.12)'}
                      strokeWidth={1}
                      strokeDasharray="4 3"
                    />
                  )}

                  {/* ALL bar */}
                  {isRange ? (
                    <Rect
                      x={barX} y={maxY} width={barW} height={Math.max(2, barH)}
                      fill={allBarColor}
                      opacity={allOpacity}
                      rx={3}
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        if (isSelected) {
                          onSelectPoint(null);
                        } else {
                          onSelectPoint(allSeriesPt);
                        }
                      }}
                    />
                  ) : (
                    <G>
                      <Circle
                        cx={cellX + slotW / 2} cy={calcY(allMax)} r={slotW * 0.5}
                        fill="transparent"
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                          if (isSelected) {
                            onSelectPoint(null);
                          } else {
                            onSelectPoint(allSeriesPt);
                          }
                        }}
                      />
                      <Circle
                        cx={cellX + slotW / 2}
                        cy={calcY(allMax)}
                        r={Math.max(2, Math.min(slotW * 0.22, 4))}
                        fill={allBarColor}
                        opacity={allOpacity}
                      />
                    </G>
                  )}

                  {/* Per-source overlay bars */}
                  {hasPerSource && rawPt?.sources && sourceFilter !== 'DEFAULT'
                    ? ((): React.ReactNode => {
                        const srcs = [...rawPt.sources].filter((s) => {
                          return sourceFilter === 'ALL' || s.source === sourceFilter;
                        });
                        if (srcs.length === 0) return null;
                        const numSources = srcs.length;
                        return srcs.map((src: PerSourceDataPoint, si: number) => {
                          const sMin = src.min ?? src.avg;
                          const sMax = src.max ?? src.avg;
                          if (sMin == null || sMax == null) return null;
                          const sMinY = calcY(sMin);
                          const sMaxY = calcY(sMax);
                          const sBarH = Math.max(2, sMinY - sMaxY);
                          const normalizedSrc = src.source;
                          
                          // Distribute bars evenly across slot width
                          const totalGap = slotW * 0.08; // 8% total gap
                          const barAreaW = slotW - totalGap;
                          const sBarW = barAreaW / numSources;
                          const sBarX = cellX + (si * sBarW) + (totalGap / 2);
                          
                          const sColor = resolveChartSourceColor(normalizedSrc);
                          const opacity = sourceFilter !== 'ALL' ? 0.88 : 0.85;
                          const isSrcSelected = selectedPoint != null &&
                            selectedPoint.source === normalizedSrc &&
                            Math.abs(bucketTs - selectedPoint.ts) < (range === '1m' ? 86400000 : range === '1y' ? 30 * 86400000 : 3600000);
                          const srcPt: SeriesPoint = {
                            ts: bucketTs,
                            value: src.avg ?? sMin,
                            label: '',
                            source: normalizedSrc,
                            sourceKey: normalizedSrc,
                            unit: lang === 'vi' ? config.unitVi : config.unitEn,
                            min: sMin,
                            max: sMax,
                            count: src.count ?? 0,
                            topSource: normalizedSrc,
                            isRangeBar: true,
                          };

                          return (
                            <Fragment key={`src-${si}`}>
                              {sMin !== sMax ? (
                                <Rect
                                  x={sBarX} y={sMaxY} width={sBarW} height={sBarH}
                                  fill={sColor} opacity={opacity} rx={2}
                                  onPress={() => {
                                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                    if (isSrcSelected) {
                                      onSelectPoint(null);
                                    } else {
                                      onSelectPoint(srcPt);
                                    }
                                  }}
                                />
                              ) : (
                                <G>
                                  <Circle
                                    cx={centerX} cy={sMinY} r={slotW * 0.4}
                                    fill="transparent"
                                    onPress={() => {
                                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                      if (isSrcSelected) {
                                        onSelectPoint(null);
                                      } else {
                                        onSelectPoint(srcPt);
                                      }
                                    }}
                                  />
                                  <Circle
                                    cx={centerX}
                                    cy={sMinY}
                                    r={3.5}
                                    fill={sColor}
                                    opacity={opacity}
                                  />
                                </G>
                              )}
                            </Fragment>
                          );
                        });
                      })()
                    : null}

                </Fragment>
              );
            });
          })()}

          {/* ─── Cumulative Bar Chart (steps, calories — always avg bar) ───────────────── */}
          {isBarChart && (() => {
            // For weekly view: only show 7 days, monthly: 31 days, yearly: 12 months
            const isWeekly = range === '1w';
            const isMonthly = range === '1m';
            const isYearly = range === '1y';
            const expectedSlots = isWeekly ? 7 : isMonthly ? 31 : isYearly ? 12 : 24;
            const filteredPoints = range === '1w' ? points.slice(-7) : range === '1m' ? points.slice(-31) : range === '1y' ? points.slice(-12) : points;
            const totalBars = filteredPoints.length;
            // Cap bar width based on expected slots to prevent overlap
            const maxBarWidth = 36;
            const minBarWidth = 10;
            const barSlotW = Math.max(minBarWidth, Math.min(maxBarWidth, (expandedUw / expectedSlots) - 6));
            return filteredPoints.map((pt, i) => {
              if (pt.gap || pt.avg == null) return null;
              // Position bars at their actual time positions using xForBucket
              const centerX = xForBucket(pt.bucket);
              const x = centerX - barSlotW / 2;
              const chartTop = pad;
              const chartH = height - pad * 2;
              const barH = Math.max(1, ((pt.avg - yLo) / ySpan) * (height - pad * 2));
              const barY = pad + (height - pad * 2) - barH;
              const barColor = pt.topSource ? resolveChartSourceColor(pt.topSource) : config.accent;
              const bucketTs = new Date(pt.bucket).getTime();
              const isSelected = selectedPoint && bucketTs === selectedPoint.ts;
              const barSeriesPt = {
                ts: bucketTs,
                value: pt.avg!,
                label: '',
                source: pt.topSource ?? '?',
                sourceKey: pt.topSource ?? 'DEFAULT',
                unit: config.unitVi,
                count: pt.count ?? 1,
                min: pt.min ?? undefined,
                max: pt.max ?? undefined,
              };
              return (
                <Fragment key={i}>
                  {/* Full-height invisible tap cell */}
                  <Rect
                    x={x} y={chartTop}
                    width={barSlotW} height={chartH}
                    fill="transparent"
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      if (isSelected) {
                        onSelectPoint(null);
                      } else {
                        onSelectPoint(barSeriesPt);
                      }
                    }}
                  />

                  {/* Selection highlight */}
                  {isSelected && (
                    <Rect
                      x={x} y={chartTop}
                      width={barSlotW} height={chartH}
                      fill={isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)'}
                    />
                  )}

                  {/* Vertical selection line */}
                  {isSelected && (
                    <Line
                      x1={centerX} y1={pad}
                      x2={centerX} y2={height - pad}
                      stroke={isDark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.12)'}
                      strokeWidth={1}
                      strokeDasharray="4 3"
                    />
                  )}

                  {/* Bar */}
                  <Rect
                    x={x} y={barY}
                    width={barSlotW}
                    height={barH}
                    fill={barColor}
                    opacity={0.8}
                    rx={3}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      if (isSelected) {
                        onSelectPoint(null);
                      } else {
                        onSelectPoint(barSeriesPt);
                      }
                    }}
                  />
                </Fragment>
              );
            });
          })()}

          {/* Dots */}
          {/* ─── Blood Pressure Range Chart ───────────────────────────────── */}
          {isRangeChart && points.map((pt, i) => {
            if (pt.avg == null && pt.secondary_avg == null) return null;
            const x = xForBucket(pt.bucket);
            const sysY = pt.avg != null ? calcY(pt.avg) : null;
            const diaY = pt.secondary_avg != null ? calcY(pt.secondary_avg) : null;
            const srcColor = pt.topSource ? resolveChartSourceColor(pt.topSource) : config.accent;
            const bucketDisplayTs = displayTimeForBucket(pt.bucket);
            const bucketTs = new Date(pt.bucket).getTime();
            const isSelected = selectedPoint && bucketTs === selectedPoint.ts;
            return (
              <Fragment key={i}>
                {/* Vertical connector */}
                {sysY != null && diaY != null && (
                  <Line
                    x1={x} y1={sysY} x2={x} y2={diaY}
                    stroke={srcColor} strokeWidth={2} opacity={0.6}
                  />
                )}
                {/* Systolic dot */}
                {sysY != null && (
                  <Circle
                    cx={x} cy={sysY} r={isSelected ? 7 : 4}
                    fill={srcColor} stroke="#fff" strokeWidth={1.5}
                    onPress={() => {
                      onSelectPoint({
                        ts: bucketTs,
                        value: pt.avg!,
                        label: '',
                        source: pt.topSource ?? '?',
                        sourceKey: pt.topSource ?? 'DEFAULT',
                        unit: config.unitVi,
                        secondary: pt.secondary_avg != null ? `${Math.round(pt.avg!)}/${Math.round(pt.secondary_avg)}` : undefined,
                      });
                    }}
                  />
                )}
                {/* Diastolic dot */}
                {diaY != null && (
                  <Circle
                    cx={x} cy={diaY} r={isSelected ? 7 : 4}
                    fill={srcColor} stroke="#fff" strokeWidth={1.5}
                    opacity={0.7}
                    onPress={() => {
                      onSelectPoint({
                        ts: bucketTs,
                        value: pt.secondary_avg!,
                        label: '',
                        source: pt.topSource ?? '?',
                        sourceKey: pt.topSource ?? 'DEFAULT',
                        unit: config.unitVi,
                        secondary: pt.avg != null ? `${Math.round(pt.avg)}/${Math.round(pt.secondary_avg!)}` : undefined,
                      });
                    }}
                  />
                )}
              </Fragment>
            );
          })}

          {/* ─── Line Chart Background Bands ───────────────────────────────── */}
          {/* 1d: 24 hourly bands | 1w: 7 daily bands | 1m: 31 daily bands */}
          {/* Show for line/area charts and range bar charts when viewing 1d, 1w, or 1m */}
          {(range === '1d' || range === '1w' || range === '1m') && (isAreaChart || isRangeChart || isRangeBarChart) && (
            <LineChartBackgroundBands
              since={chartWindow.since}
              until={chartWindow.until}
              pad={pad}
              expandedUw={expandedUw}
              height={height}
              range={range}
              bucketTimestamps={isRangeBarChart ? validPoints.map(p => new Date(p.bucket).getTime()) : []}
            />
          )}
          {!isBarChart && !isRangeBarChart && (isWeeklyBar ? weeklyFilteredPoints : dotsFilteredPoints).filter(p => !p.gap && p.avg != null).map((pt, idx) => {
            const realIdx = points.findIndex((p) => p === pt);
            if (realIdx < 0) return null;
            // Position dot based on actual time (not evenly by count)
            const ptTs = new Date(pt.bucket).getTime();
            const totalSlots = isWeeklyBar ? 7 : (dotsMaxCount ?? 24);
            const ptT = Math.max(0, Math.min(1, (ptTs - chartWindow.since) / (chartWindow.until - chartWindow.since)));
            const x = pad + ptT * expandedUw;
            const y = calcY(pt.avg!);
            const ptSrc = pt.topSource ?? 'DEFAULT';
            const ptSrcKey = ptSrc;
            const srcColor = pt.topSource ? resolveChartSourceColor(pt.topSource) : config.accent;
            const isSelected = selectedPoint && new Date(pt.bucket).getTime() === selectedPoint.ts;
            const r = isSelected ? 7 : 4;
            const slotWidth = expandedUw / totalSlots;
            return (
              <Fragment key={`dot-${realIdx}`}>
                {/* Invisible full-slot touch rect for easy tapping */}
                <Rect
                  x={x - slotWidth / 2}
                  y={pad}
                  width={slotWidth}
                  height={height - pad * 2}
                  fill="transparent"
                />
                {/* Background glow */}
                <Circle cx={x} cy={y} r={r + 4} fill={srcColor} opacity={isSelected ? 0.25 : 0.12} />
                {/* White border */}
                <Circle cx={x} cy={y} r={r + 2} fill="#fff" />
                {/* Main dot */}
                <Circle cx={x} cy={y} r={r} fill={srcColor} />
                {/* Inner highlight */}
                <Circle cx={x - r * 0.2} cy={y - r * 0.2} r={r * 0.35} fill="#fff" opacity={0.5} />
              </Fragment>
            );
          })}

          {/* X-axis labels */}
          {xLabels.map((lbl, i) => (
            <SvgText
              key={i} x={lbl.x} y={height + 14}
              fontSize={9} fill={labelColor}
              textAnchor={lbl.isFirst ? 'start' : lbl.isLast ? 'end' : 'middle'}
              fontWeight="500"
            >
              {lbl.text}
            </SvgText>
          ))}

          {/* Gap / break markers */}
          {points.filter((p) => p.gap).map((gp, gi) => {
            const x = xForBucket(gp.bucket);
            return (
              <Fragment key={`gap-${gi}`}>
                <Line x1={x} y1={pad} x2={x} y2={height - pad} stroke={labelColor} strokeWidth={1} strokeDasharray="4 4" opacity={0.5} />
                <SvgText x={x} y={height + 14} fontSize={7} fill={labelColor} textAnchor="middle" opacity={0.5}>–</SvgText>
              </Fragment>
            );
          })}
        </Svg>

        {/* Tooltip */}
        {selectedPoint && (() => {
          const isRange = selectedPoint.isRangeBar;
          const srcColor = selectedPoint.sourceKey !== 'DEFAULT'
            ? resolveChartSourceColor(selectedPoint.sourceKey)
            : config.accent;
          const srcInfo = selectedPoint.sourceKey !== 'DEFAULT'
            ? getOrCreateSourceConfig(selectedPoint.sourceKey)
            : { color: config.accent, bgColor: 'transparent', labelVi: 'Mặc định', labelEn: 'Default', hue: 0 };

          if (isRange) {
            // Range bar: find the bucket index and compute bar x position
            const barX = xForTime(selectedPoint.ts);
            const tooltipX = Math.max(8, Math.min(barX - 80, expandedWidth - 170));

            // Day-based time block for week view and above
            const date = new Date(selectedPoint.ts);
            const dateStr = date.toLocaleDateString('vi-VN', {
              weekday: 'short', day: '2-digit', month: 'short',
            });

            // Full date for tooltip
            const fullDateStr = date.toLocaleDateString('vi-VN', {
              day: '2-digit', month: 'long', year: 'numeric',
            });

            const hasRange = selectedPoint.min != null && selectedPoint.max != null &&
              selectedPoint.min !== selectedPoint.max;

            return (
              <View style={[styles.tooltip, { left: tooltipX, top: 4, minWidth: 160 }]}>
                {/* Full date header */}
                <Text style={[styles.tooltipTime, { marginBottom: 4 }]}>{fullDateStr}</Text>
                {/* Main value (avg) */}
                <Text style={[styles.tooltipValue, { color: srcColor, fontSize: 16 }]}>
                  {selectedPoint.value.toFixed(1)} {selectedPoint.unit}
                </Text>
                {/* Range (min/max) */}
                {hasRange ? (
                  <Text style={[styles.tooltipRange, { color: isDark ? '#64748b' : '#94a3af' }]}>
                    Min: {selectedPoint.min!.toFixed(0)} · Max: {selectedPoint.max!.toFixed(0)}
                  </Text>
                ) : (
                  <Text style={[styles.tooltipRange, { color: isDark ? '#64748b' : '#94a3af' }]}>
                    {lang === 'vi' ? 'Chỉ 1 lần đo' : '1 reading only'}
                  </Text>
                )}
                {/* Count */}
                {selectedPoint.count != null && selectedPoint.count > 0 && (
                  <Text style={[styles.tooltipCount, { color: isDark ? '#475569' : '#b0b7c3' }]}>
                    {selectedPoint.count} {lang === 'vi' ? 'lần đo' : 'readings'}
                  </Text>
                )}
                {/* Source */}
                <View style={[styles.tooltipSrc, { marginTop: 4 }]}>
                  <View style={[styles.srcDotSm, { backgroundColor: srcColor }]} />
                  <Text style={[styles.tooltipSrcText, { color: srcColor }]}>
                    {lang === 'vi' ? srcInfo.labelVi : srcInfo.labelEn}
                  </Text>
                </View>
              </View>
            );
          }

          // Line/area chart tooltip
          // Find the point by timestamp, use hour-based x position
          const tappedPt = points.find((p) => !p.gap && new Date(p.bucket).getTime() === selectedPoint.ts);
          if (!tappedPt) return null;
          const ptTs = new Date(tappedPt.bucket).getTime();
          const ptT = Math.max(0, Math.min(1, (ptTs - chartWindow.since) / (chartWindow.until - chartWindow.since)));
          const dotX = pad + ptT * expandedUw;
          const tooltipX = Math.max(8, Math.min(dotX - 72, expandedWidth - 160));
          // Compute tooltip Y from the selected value directly (consistent with dot Y calculation)
          const tooltipY = Math.max(0, calcY(selectedPoint.value) - 105);

          // Count > 1: show aggregated min/max for this block
          const count = tappedPt.count ?? 1;
          const isAggregated = count > 1;
          const hasRange = tappedPt.min != null && tappedPt.max != null;
          const rangeText = isAggregated && hasRange && tappedPt.min !== tappedPt.max
            ? (lang === 'vi'
                ? `Min: ${tappedPt.min!.toFixed(0)} · Max: ${tappedPt.max!.toFixed(0)}`
                : `Min: ${tappedPt.min!.toFixed(0)} · Max: ${tappedPt.max!.toFixed(0)}`)
            : null;
          const countText = isAggregated
            ? `${count} ${lang === 'vi' ? 'lần đo' : 'readings'}`
            : null;

          // Calculate block time range
          const blockHourMs = 60 * 60 * 1000;
          const blockStart = Math.floor(ptTs / blockHourMs) * blockHourMs;
          const blockEnd = blockStart + blockHourMs;
          const timeRangeText = isAggregated
            ? `${formatTime(blockStart, lang)} - ${formatTime(blockEnd, lang)}`
            : null;

          return (
            <View style={[styles.tooltip, { left: tooltipX, top: tooltipY }]}>
              <Text style={[styles.tooltipValue, { color: srcColor }]}>
                {formatValue(config.key, selectedPoint.value, secondaryAsString(selectedPoint.secondary) ?? null, config, lang)}
              </Text>
              {isAggregated ? (
                <>
                  {rangeText ? (
                    <Text style={[styles.tooltipRange, { color: isDark ? '#94a3af' : '#64748b' }]}>
                      {rangeText}
                    </Text>
                  ) : null}
                  {timeRangeText ? (
                    <Text style={[styles.tooltipTime, { color: isDark ? '#94a3af' : '#64748b' }]}>
                      {timeRangeText}
                    </Text>
                  ) : null}
                  <Text style={[styles.tooltipRange, { color: isDark ? '#94a3af' : '#64748b' }]}>
                    {countText}
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.tooltipTime}>
                    {formatDate(selectedPoint.ts, lang)} · {formatTime(selectedPoint.ts, lang)}
                  </Text>
                </>
              )}
              <View style={styles.tooltipSrc}>
                <View style={[styles.srcDotSm, { backgroundColor: srcColor }]} />
                <Text style={[styles.tooltipSrcText, { color: srcColor }]}>
                  {lang === 'vi' ? srcInfo.labelVi : srcInfo.labelEn}
                </Text>
              </View>
            </View>
          );
        })()}
      </Pressable>
      </Animated.View>
    </ScrollView>
    </View>
  );
}

// ─── Notebook Metric Row ─────────────────────────────────────────────────────

function MetricNotebookRow({
  config,
  payload,
  lang,
  onPress,
}: {
  config: MetricConfig;
  payload: BoraclePayload | null;
  lang: 'vi' | 'en';
  onPress: () => void;
}) {
  const isDark = useColorScheme() === 'dark';
  const extracted = payload ? getMetricValue(config.key, payload) : null;
  const hasData = extracted?.value != null;
  const srcInfo = payload ? getOrCreateSourceConfig(resolveSourceKey(payload)) : null;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.metricRow,
        { backgroundColor: isDark ? '#111827' : '#ffffff', borderColor: isDark ? '#1f2937' : '#eef2f7' },
        pressed && { opacity: 0.88, transform: [{ scale: 0.99 }] },
      ]}
    >
      <View style={[styles.metricIcon, { backgroundColor: config.accentLight }]}>
        <MaterialIcons name={config.icon} size={22} color={config.accent} />
      </View>
      <View style={styles.metricMain}>
        <View style={styles.metricTopLine}>
          <Text style={[styles.metricLabel, { color: isDark ? '#f8fafc' : '#0f172a' }]}>
            {lang === 'vi' ? config.labelVi : config.labelEn}
          </Text>
          <Text style={[styles.metricValue, { color: hasData ? config.accent : '#94a3af' }]}>
            {hasData
              ? formatValue(config.key, extracted!.value!, extracted!.secondary, config, lang)
              : lang === 'vi' ? 'Chưa có' : 'No data'}
          </Text>
        </View>
        <View style={styles.metricNoteLine}>
          <Text style={styles.metricNote}>
            {payload
              ? `${lang === 'vi' ? 'Cập nhật' : 'Updated'} ${formatAgo(payload.timestamp, lang)}`
              : lang === 'vi' ? 'Bấm vào để xem hoặc nhập số mới' : 'Tap to view or add a number'}
          </Text>
          {srcInfo && (
            <View style={[styles.sourceTinyBadge, { backgroundColor: srcInfo.bgColor }]}>
              <View style={[styles.srcDotSm, { backgroundColor: srcInfo.color }]} />
              <Text style={[styles.sourceTinyText, { color: srcInfo.color }]}>
                {lang === 'vi' ? srcInfo.labelVi : srcInfo.labelEn}
              </Text>
            </View>
          )}
        </View>
      </View>
      <MaterialIcons name="chevron-right" size={20} color={isDark ? '#334155' : '#cbd5e1'} />
    </Pressable>
  );
}

// ─── Manual Entry Sheet ───────────────────────────────────────────────────────

function ManualEntrySheet({
  visible,
  config,
  onClose,
  onSave,
  lang,
  editPoint,
}: {
  visible: boolean;
  config: MetricConfig;
  onClose: () => void;
  onSave: (value: number, secondary: number | null, timestamp: number, note: string) => void;
  lang: 'vi' | 'en';
  editPoint?: SeriesPoint | null;
}) {
  const isDark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const [v, setV] = useState('');
  const [v2, setV2] = useState('');
  const [note, setNote] = useState('');
  const [ts, setTs] = useState(() => {
    const now = new Date();
    now.setSeconds(0, 0);
    return now.getTime();
  });
  const [warning, setWarning] = useState<string | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const slideY = useRef(new Animated.Value(500)).current;
  const backdrop = useRef(new Animated.Value(0)).current;

  // Reset form whenever sheet opens; pre-fill when editing
  useEffect(() => {
    if (visible) {
      const now = new Date();
      now.setSeconds(0, 0);
      if (editPoint) {
        // Pre-fill form with existing point values
        setV(String(editPoint.value));
        setV2(editSecondaryInputValue(editPoint));
        setNote(editPoint.note ?? '');
        setTs(editPoint.ts);
      } else {
        setV('');
        setV2('');
        setNote('');
        setTs(now.getTime());
      }
      setWarning(null);
      setSaving(false);
      setSaved(false);
      setShowConfirm(false);
      Animated.parallel([
        Animated.spring(slideY, { toValue: 0, friction: 9, tension: 65, useNativeDriver: true }),
        Animated.timing(backdrop, { toValue: 1, duration: 250, useNativeDriver: true }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(slideY, { toValue: 500, duration: 220, useNativeDriver: true }),
        Animated.timing(backdrop, { toValue: 0, duration: 220, useNativeDriver: true }),
      ]).start();
    }
  }, [visible, slideY, backdrop, editPoint]);

  const pickDate = (date: Date) => {
    const current = new Date(ts);
    const newDate = new Date(date);
    newDate.setHours(current.getHours(), current.getMinutes(), 0, 0);
    setTs(newDate.getTime());
    setShowDatePicker(false);
  };

  const pickTime = (date: Date) => {
    const current = new Date(ts);
    const newDate = new Date(ts);
    newDate.setHours(date.getHours(), date.getMinutes(), 0, 0);
    setTs(newDate.getTime());
    setShowTimePicker(false);
  };

  const validate = (): boolean => {
    const num = parseFloat(v);
    if (ts > Date.now() + 60 * 1000) {
      setWarning(lang === 'vi' ? 'Thời điểm đo không được ở tương lai' : 'Measurement time cannot be in the future');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return false;
    }
    if (isNaN(num) || v.trim() === '') {
      setWarning(lang === 'vi' ? 'Vui lòng nhập giá trị' : 'Please enter a value');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return false;
    }
    if (config.range && (num < config.range[0] || num > config.range[1])) {
      setWarning(
        lang === 'vi'
          ? `Giá trị nên từ ${config.range[0]}–${config.range[1]} ${lang === 'vi' ? config.unitVi : config.unitEn}`
          : `Value should be between ${config.range[0]}–${config.range[1]} ${config.unitEn}`
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return false;
    }
    if (config.hasSecondary) {
      const num2 = parseFloat(v2);
      if (isNaN(num2) || v2.trim() === '') {
        setWarning(lang === 'vi' ? 'Vui lòng nhập tâm trương' : 'Please enter diastolic value');
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        return false;
      }
    }
    setWarning(null);
    return true;
  };

  const handleSave = async () => {
    if (!validate()) return;
    setShowConfirm(true);
  };

  const confirmSave = async () => {
    setShowConfirm(false);
    setSaving(true);
    try {
      const num = parseFloat(v);
      const num2 = v2 ? parseFloat(v2) : null;
      await onSave(num, num2, ts, note);
      setSaved(true);
      setTimeout(() => {
        setSaved(false);
        onClose();
      }, 1200);
    } finally {
      setSaving(false);
    }
  };

  const displayDate = (() => {
    const d = new Date(ts);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (d.toDateString() === today.toDateString()) {
      return lang === 'vi' ? 'Hôm nay' : 'Today';
    }
    if (d.toDateString() === yesterday.toDateString()) {
      return lang === 'vi' ? 'Hôm qua' : 'Yesterday';
    }
    return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  })();

  const displayTime = (() => {
    return new Date(ts).toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  })();

  if (!visible) return null;

  return (
    <Modal transparent visible={visible} animationType="none" statusBarTranslucent>
      <View style={[styles.sheetWrap, { backgroundColor: isDark ? 'rgba(0,0,0,0.6)' : 'rgba(0,0,0,0.35)' }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <Animated.View
          style={[
            styles.sheet,
            {
              backgroundColor: isDark ? '#0f172a' : '#ffffff',
              transform: [{ translateY: slideY }],
            },
          ]}
        >
          {/* Pull handle */}
          <View style={styles.sheetHandle} />

          {/* Header */}
          <View style={styles.sheetHeader}>
            <View style={[styles.sheetIconWrap, { backgroundColor: `${config.accent}18` }]}>
              <MaterialIcons name={config.icon} size={20} color={config.accent} />
            </View>
            <View style={styles.sheetHeaderText}>
              <Text style={[styles.sheetTitle, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>
                {editPoint
                  ? (lang === 'vi' ? 'Sửa chỉ số' : 'Edit Measurement')
                  : (lang === 'vi' ? 'Ghi nhận chỉ số' : 'Record Measurement')}
              </Text>
              <Text style={[styles.sheetSubtitle, { color: isDark ? '#64748b' : '#64748b' }]}>
                {lang === 'vi' ? config.labelVi : config.labelEn}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.sheetClose} hitSlop={8}>
              <MaterialIcons name="close" size={20} color={isDark ? '#475569' : '#94a3af'} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheetScrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Warning banner */}
            {warning && (
              <View style={[styles.warningBox, { backgroundColor: isDark ? '#78350f33' : '#fffbeb' }]}>
                <MaterialIcons name="info-outline" size={16} color={isDark ? '#fbbf24' : '#d97706'} />
                <Text style={[styles.warningText, { color: isDark ? '#fbbf24' : '#d97706' }]}>{warning}</Text>
              </View>
            )}

            {/* ── Giá trị ── */}
            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionLabel, { color: isDark ? '#475569' : '#94a3af' }]}>
                {lang === 'vi' ? 'Giá trị đo được' : 'Measured Value'}
              </Text>

              <View style={styles.valueInputsRow}>
                {config.hasSecondary ? (
                  <>
                    <View style={styles.valueInputWrap}>
                      <Text style={[styles.inputSubLabel, { color: isDark ? '#64748b' : '#64748b' }]}>
                        {lang === 'vi' ? 'Tâm thu' : 'Systolic'}
                      </Text>
                      <View style={styles.valueRow}>
                        <TextInput
                          style={[
                            styles.valueInput,
                            {
                              borderColor: warning ? '#ef4444' : (isDark ? '#1e293b' : '#e2e8f0'),
                              color: isDark ? '#f1f5f9' : '#0f172a',
                              backgroundColor: isDark ? '#1e293b' : '#f8fafc',
                            },
                          ]}
                          keyboardType="numeric"
                          value={v}
                          onChangeText={(text) => { setV(text); setWarning(null); }}
                          placeholder="120"
                          placeholderTextColor={isDark ? '#475569' : '#cbd5e1'}
                          autoFocus
                        />
                        <Text style={[styles.unitBadge, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9', color: isDark ? '#94a3b8' : '#64748b' }]}>
                          mmHg
                        </Text>
                      </View>
                    </View>
                    <View style={[styles.valueInputWrap, { flex: 0.15 }]}>
                      <Text style={[styles.inputSubLabel, { color: 'transparent' }]}>×</Text>
                      <View style={[styles.slashSep, { backgroundColor: isDark ? '#1e293b' : '#e2e8f0' }]}>
                        <Text style={[styles.slashText, { color: isDark ? '#475569' : '#cbd5e1' }]}>×</Text>
                      </View>
                    </View>
                    <View style={styles.valueInputWrap}>
                      <Text style={[styles.inputSubLabel, { color: isDark ? '#64748b' : '#64748b' }]}>
                        {lang === 'vi' ? 'Tâm trương' : 'Diastolic'}
                      </Text>
                      <View style={styles.valueRow}>
                        <TextInput
                          style={[
                            styles.valueInput,
                            {
                              borderColor: isDark ? '#1e293b' : '#e2e8f0',
                              color: isDark ? '#f1f5f9' : '#0f172a',
                              backgroundColor: isDark ? '#1e293b' : '#f8fafc',
                            },
                          ]}
                          keyboardType="numeric"
                          value={v2}
                          onChangeText={setV2}
                          placeholder="80"
                          placeholderTextColor={isDark ? '#475569' : '#cbd5e1'}
                        />
                      </View>
                    </View>
                  </>
                ) : (
                  <View style={styles.valueRow}>
                    <TextInput
                      style={[
                        styles.valueInput,
                        styles.valueInputLarge,
                        {
                          borderColor: warning ? '#ef4444' : (isDark ? '#1e293b' : '#e2e8f0'),
                          color: isDark ? '#f1f5f9' : '#0f172a',
                          backgroundColor: isDark ? '#1e293b' : '#f8fafc',
                        },
                      ]}
                      keyboardType="numeric"
                      value={v}
                      onChangeText={(text) => { setV(text); setWarning(null); }}
                      placeholder={config.range ? `${config.range[0]}` : '0'}
                      placeholderTextColor={isDark ? '#475569' : '#cbd5e1'}
                      autoFocus
                    />
                    <Text style={[styles.unitBadge, styles.unitBadgeLarge, { backgroundColor: `${config.accent}18`, color: config.accent }]}>
                      {lang === 'vi' ? config.unitVi : config.unitEn}
                    </Text>
                  </View>
                )}
              </View>
            </View>

            {/* ── Thời điểm đo (trong ngày) ── */}
            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionLabel, { color: isDark ? '#475569' : '#94a3af' }]}>
                {lang === 'vi' ? 'Thời điểm đo' : 'When was this measured?'}
              </Text>

              <View style={styles.dateTimeRow}>
                {/* Date picker */}
                <Pressable
                  style={[styles.pickerBtn, { backgroundColor: isDark ? '#1e293b' : '#f8fafc', borderColor: isDark ? '#27344a' : '#e2e8f0' }]}
                  onPress={() => setShowDatePicker(true)}
                >
                  <MaterialIcons name="event" size={18} color={config.accent} />
                  <Text style={[styles.pickerBtnText, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>
                    {displayDate}
                  </Text>
                  <MaterialIcons name="keyboard-arrow-down" size={16} color={isDark ? '#475569' : '#94a3af'} />
                </Pressable>

                {/* Time picker */}
                <Pressable
                  style={[styles.pickerBtn, styles.pickerBtnTime, { backgroundColor: isDark ? '#1e293b' : '#f8fafc', borderColor: isDark ? '#27344a' : '#e2e8f0' }]}
                  onPress={() => setShowTimePicker(true)}
                >
                  <MaterialIcons name="schedule" size={18} color={config.accent} />
                  <Text style={[styles.pickerBtnText, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>
                    {displayTime}
                  </Text>
                  <MaterialIcons name="keyboard-arrow-down" size={16} color={isDark ? '#475569' : '#94a3af'} />
                </Pressable>
              </View>

              {/* Quick time adjustments */}
              <View style={styles.quickTimeRow}>
                {[
                  { label: '-15', suffix: lang === 'vi' ? 'phút' : 'min', delta: -15 },
                  { label: '-1', suffix: lang === 'vi' ? 'giờ' : 'hour', delta: -60 },
                  { label: '+15', suffix: lang === 'vi' ? 'phút' : 'min', delta: 15 },
                  { label: '+1', suffix: lang === 'vi' ? 'giờ' : 'hour', delta: 60 },
                ].map((item) => (
                  <Pressable
                    key={`${item.label}${item.suffix}`}
                    style={[styles.quickTimeBtn, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9', borderColor: isDark ? '#27344a' : '#e2e8f0' }]}
                    onPress={() => setTs((prev) => prev + item.delta * 60 * 1000)}
                  >
                    <Text style={[styles.quickTimeText, { color: isDark ? '#cbd5e1' : '#475569' }]}>
                      {item.label} {item.suffix}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {/* ── Ghi chú ── */}
            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionLabel, { color: isDark ? '#475569' : '#94a3af' }]}>
                {lang === 'vi' ? 'Ghi chú (tùy chọn)' : 'Note (optional)'}
              </Text>
              <TextInput
                style={[
                  styles.noteInput,
                  {
                    borderColor: isDark ? '#1e293b' : '#e2e8f0',
                    color: isDark ? '#f1f5f9' : '#0f172a',
                    backgroundColor: isDark ? '#1e293b' : '#f8fafc',
                  },
                ]}
                value={note}
                onChangeText={setNote}
                placeholder={lang === 'vi' ? 'VD: Sau khi tập thể dục, lúc ăn sáng...' : 'e.g. After a walk, during breakfast...'}
                placeholderTextColor={isDark ? '#475569' : '#cbd5e1'}
                multiline
                textAlignVertical="top"
              />
            </View>

            {/* Source indicator */}
            <View style={styles.sheetSourceRow}>
              <View style={[styles.srcDotSm, { backgroundColor: getOrCreateSourceConfig('MANUAL_ENTRY').color }]} />
              <Text style={[styles.sheetSourceText, { color: isDark ? '#475569' : '#94a3af' }]}>
                {lang === 'vi' ? 'Nguồn: Nhập tay' : 'Source: Manual Entry'}
              </Text>
            </View>
          </ScrollView>

          {/* Actions */}
          <View
            style={[
              styles.sheetActions,
              {
                borderTopColor: isDark ? '#1e293b' : '#e2e8f0',
                paddingBottom: Math.max(insets.bottom + 28, 44),
              },
            ]}
          >
            <Pressable
              style={[styles.btnCancel, { borderColor: isDark ? '#1e293b' : '#e2e8f0' }]}
              onPress={onClose}
            >
              <Text style={[styles.btnCancelText, { color: isDark ? '#94a3b8' : '#64748b' }]}>
                {lang === 'vi' ? 'Hủy' : 'Cancel'}
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.btnSave,
                { backgroundColor: saving ? `${config.accent}80` : config.accent },
              ]}
              onPress={handleSave}
              disabled={saving || saved}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : saved ? (
                <>
                  <MaterialIcons name="check" size={18} color="#fff" />
                  <Text style={styles.btnSaveText}>{lang === 'vi' ? 'Đã lưu' : 'Saved'}</Text>
                </>
              ) : (
                <>
                  <MaterialIcons name="check" size={18} color="#fff" />
                  <Text style={styles.btnSaveText}>{lang === 'vi' ? 'Lưu' : 'Save'}</Text>
                </>
              )}
            </Pressable>
          </View>
        </Animated.View>

        {/* Date Picker Modal */}
        {showDatePicker && (
          <Modal transparent visible animationType="fade">
            <Pressable
              style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center' }}
              onPress={() => setShowDatePicker(false)}
            >
              <View style={[styles.pickerModal, { backgroundColor: isDark ? '#1e293b' : '#fff' }]}>
                <View style={[styles.pickerModalHeader, { borderBottomColor: isDark ? '#27344a' : '#e2e8f0' }]}>
                  <Text style={[styles.pickerModalTitle, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>
                    {lang === 'vi' ? 'Chọn ngày' : 'Select date'}
                  </Text>
                  <Pressable onPress={() => setShowDatePicker(false)}>
                    <MaterialIcons name="close" size={20} color={isDark ? '#94a3b8' : '#64748b'} />
                  </Pressable>
                </View>
                <DateTimePicker
                  value={new Date(ts)}
                  mode="date"
                  display="spinner"
                  onChange={(event: unknown, date: Date | undefined) => { if (date) pickDate(date); }}
                  maximumDate={new Date()}
                  minimumDate={(() => {
                    const d = new Date();
                    d.setDate(d.getDate() - 365);
                    return d;
                  })()}
                  themeVariant={isDark ? 'dark' : 'light'}
                  style={{ height: 200 }}
                />
              </View>
            </Pressable>
          </Modal>
        )}

        {/* Time Picker Modal */}
        {showTimePicker && (
          <Modal transparent visible animationType="fade">
            <Pressable
              style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center' }}
              onPress={() => setShowTimePicker(false)}
            >
              <View style={[styles.pickerModal, { backgroundColor: isDark ? '#1e293b' : '#fff' }]}>
                <View style={[styles.pickerModalHeader, { borderBottomColor: isDark ? '#27344a' : '#e2e8f0' }]}>
                  <Text style={[styles.pickerModalTitle, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>
                    {lang === 'vi' ? 'Chọn giờ' : 'Select time'}
                  </Text>
                  <Pressable onPress={() => setShowTimePicker(false)}>
                    <MaterialIcons name="close" size={20} color={isDark ? '#94a3b8' : '#64748b'} />
                  </Pressable>
                </View>
                <DateTimePicker
                  value={new Date(ts)}
                  mode="time"
                  display="spinner"
                  onChange={(event: unknown, date: Date | undefined) => { if (date) pickTime(date); }}
                  minuteInterval={5}
                  themeVariant={isDark ? 'dark' : 'light'}
                  style={{ height: 200 }}
                />
              </View>
            </Pressable>
          </Modal>
        )}

        {/* Save Confirmation Modal */}
        {showConfirm && (
          <Modal transparent visible animationType="fade">
            <Pressable
              style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center' }}
              onPress={() => setShowConfirm(false)}
            >
              <View style={[styles.confirmModal, { backgroundColor: isDark ? '#1e293b' : '#ffffff' }]}>
                <View style={[styles.confirmModalIcon, { backgroundColor: `${config.accent}18` }]}>
                  <MaterialIcons name="edit-note" size={28} color={config.accent} />
                </View>
                <Text style={[styles.confirmModalTitle, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>
                  {lang === 'vi' ? 'Xác nhận lưu?' : 'Confirm save?'}
                </Text>
                <Text style={[styles.confirmModalBody, { color: isDark ? '#94a3b8' : '#64748b' }]}>
                  {lang === 'vi'
                    ? `Lưu ${v}${config.unitVi} ${v2 ? `/${v2}${config.unitVi} ` : ''}lúc ${displayDate}, ${displayTime}?`
                    : `Save ${v}${config.unitEn}${v2 ? `/${v2}${config.unitEn} ` : ''}at ${displayDate}, ${displayTime}?`}
                </Text>
                <View style={styles.confirmModalActions}>
                  <Pressable
                    style={[styles.confirmBtnCancel, { borderColor: isDark ? '#334155' : '#e2e8f0' }]}
                    onPress={() => setShowConfirm(false)}
                  >
                    <Text style={[styles.confirmBtnCancelText, { color: isDark ? '#94a3b8' : '#64748b' }]}>
                      {lang === 'vi' ? 'Hủy' : 'Cancel'}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[styles.confirmBtnSave, { backgroundColor: config.accent }]}
                    onPress={confirmSave}
                  >
                    <Text style={styles.confirmBtnSaveText}>{lang === 'vi' ? 'Lưu' : 'Save'}</Text>
                  </Pressable>
                </View>
              </View>
            </Pressable>
          </Modal>
        )}
      </View>
    </Modal>
  );
}

// ─── Stats Row ────────────────────────────────────────────────────────────────

function StatsRow({ chartPoints, config, lang }: { chartPoints: ChartDataPoint[] | null; config: MetricConfig; lang: 'vi' | 'en' }) {
  const isDark = useColorScheme() === 'dark';
  if (!chartPoints || chartPoints.length === 0) return null;
  const vals = chartPoints.filter((p) => !p.gap && p.avg != null).map((p) => p.avg!);
  if (vals.length === 0) return null;

  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);

  const pills = [
    { label: lang === 'vi' ? 'TB' : 'Avg', value: avg, color: config.accent },
    { label: lang === 'vi' ? 'Thấp' : 'Min', value: lo,  color: '#10b981' },
    { label: lang === 'vi' ? 'Cao' : 'Max',  value: hi,  color: '#f59e0b' },
  ];

  const frac = ['TEMPERATURE', 'WEIGHT', 'BLOOD_GLUCOSE', 'BODY_MASS_INDEX', 'LEAN_BODY_MASS'].includes(config.key) ? 1 : 0;
  const unit = lang === 'vi' ? config.unitVi : config.unitEn;

  return (
    <View style={styles.statsRow}>
      {pills.map((p) => (
        <View key={p.label} style={[styles.statPill, { backgroundColor: isDark ? '#172033' : '#ffffff', borderColor: isDark ? '#27344a' : '#e2e8f0' }]}>
          <Text style={[styles.statLabel, { color: isDark ? '#475569' : '#94a3af' }]}>{p.label}</Text>
          <Text style={[styles.statValue, { color: p.color }]}>
            {p.value.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US', { minimumFractionDigits: frac, maximumFractionDigits: frac })}
          </Text>
          <Text style={[styles.statUnit, { color: p.color }]}>{unit}</Text>
        </View>
      ))}
    </View>
  );
}

// ─── Source Filter (Clickable) ─────────────────────────────────────────────────

function SourceFilterChips({
  sourcesWithInfo,
  selectedFilter,
  onFilterChange,
  lang,
  includeAll = true,
}: {
  sourcesWithInfo: Array<{ deviceId: string; name: string; deviceType: string | null }>;
  selectedFilter: string;
  onFilterChange: (filter: string) => void;
  lang: 'vi' | 'en';
  includeAll?: boolean;
}) {
  const isDark = useColorScheme() === 'dark';
  if (sourcesWithInfo.length === 0) return null;

  // Build filter list: ALL + sources from database
  const filters = includeAll
    ? [{ deviceId: 'ALL', name: lang === 'vi' ? 'Tất cả' : 'All', deviceType: null }, ...sourcesWithInfo]
    : sourcesWithInfo;

  return (
    <View style={styles.sourceFilterWrap}>
      <Text style={[styles.sourceFilterLabel, { color: isDark ? '#64748b' : '#64748b' }]}>
        {lang === 'vi' ? 'Lọc theo thiết bị:' : 'Filter by device:'}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sourceFilterRow}>
        {filters.map((filter) => {
          const isSelected = filter.deviceId === selectedFilter;
          const src = filter.deviceId !== 'ALL' ? getOrCreateSourceConfig(filter.deviceId) : null;
          const displayName = filter.deviceId === 'ALL'
            ? (lang === 'vi' ? 'Tất cả' : 'All')
            : (filter.name || filter.deviceId);
          return (
            <Pressable
              key={filter.deviceId}
              onPress={() => onFilterChange(filter.deviceId)}
              style={[
                styles.sourceFilterChip,
                {
                  backgroundColor: isSelected
                    ? (src?.color ?? (isDark ? '#3b82f6' : '#2563eb'))
                    : (isDark ? '#1e293b' : '#f1f5f9'),
                  borderColor: isSelected
                    ? (src?.color ?? (isDark ? '#3b82f6' : '#2563eb'))
                    : (isDark ? '#334155' : '#e2e8f0'),
                },
              ]}
            >
              {src && (
                <View style={[styles.srcDotSm, { backgroundColor: src.color, marginRight: 6 }]} />
              )}
              <Text
                style={[
                  styles.sourceFilterText,
                  {
                    color: isSelected
                      ? '#ffffff'
                      : (isDark ? '#94a3b8' : '#64748b'),
                  },
                ]}
              >
                {displayName}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

// ─── Period Navigator ─────────────────────────────────────────────────────────

function PeriodNav({
  range,
  offset,
  lang,
  onPrev,
  onNext,
  accent,
}: {
  range: MetricRange;
  offset: number;
  lang: 'vi' | 'en';
  onPrev: () => void;
  onNext: () => void;
  accent: string;
}) {
  const isDark = useColorScheme() === 'dark';
  const label = useMemo(() => {
    const now = new Date();
    if (range === '1d') {
      const d = new Date(now.getTime() + offset * 86400000);
      const today = new Date().toDateString() === d.toDateString();
      return today ? (lang === 'vi' ? 'Hôm nay' : 'Today') : formatDate(d.getTime(), lang);
    }
    if (range === '1w') {
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay() + offset * 7);
      const endInclusive = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
      return `${formatDate(start.getTime(), lang)} – ${formatDate(endInclusive.getTime(), lang)}`;
    }
    if (range === '1m') {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'long', year: 'numeric' });
    }
    if (range === '3m') {
      const start = new Date(now.getFullYear(), now.getMonth() + offset * 3 - 2, 1);
      const end = new Date(now.getFullYear(), now.getMonth() + offset * 3 + 1, 0);
      const startStr = start.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short' });
      const endStr = end.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short', year: 'numeric' });
      return `${startStr} – ${endStr}`;
    }
    if (range === '6m') {
      const start = new Date(now.getFullYear(), now.getMonth() + offset * 6 - 5, 1);
      const end = new Date(now.getFullYear(), now.getMonth() + offset * 6 + 1, 0);
      const startStr = start.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short' });
      const endStr = end.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short', year: 'numeric' });
      return `${startStr} – ${endStr}`;
    }
    if (range === '1y') {
      const d = new Date(now.getFullYear() + offset, 0, 1);
      return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { year: 'numeric' });
    }
    return '';
  }, [range, offset, lang]);

  return (
    <View style={[styles.periodNav, { borderBottomColor: isDark ? '#1e293b' : '#f1f5f9' }]}>
      <Pressable
        style={[styles.periodBtn, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }]}
        onPress={onPrev}
      >
        <MaterialIcons name="chevron-left" size={20} color={isDark ? '#94a3b8' : '#475569'} />
      </Pressable>
      <View style={styles.periodLabel}>
        <Text style={[styles.periodText, { color: isDark ? '#e2e8f0' : '#1e293b' }]}>{label}</Text>
      </View>
      <Pressable
        style={[
          styles.periodBtn,
          { backgroundColor: offset === 0 ? 'transparent' : `${accent}18` },
          offset === 0 && { borderWidth: 1, borderColor: isDark ? '#1e293b' : '#e2e8f0' },
        ]}
        onPress={onNext}
        disabled={offset === 0}
      >
        <MaterialIcons name="chevron-right" size={20} color={offset === 0 ? (isDark ? '#334155' : '#e2e8f0') : accent} />
      </Pressable>
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

const { width: SCREEN_W } = Dimensions.get('window');

export default function VitalsScreen() {
  const { language } = useAppPreferences();
  useAuth(); // Keep auth context alive
  const { networkStatus, forceSync } = useSyncHub();
  const params = useLocalSearchParams<{ metricKey?: string }>();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const lang: 'vi' | 'en' = language === 'vi' ? 'vi' : 'en';
  const insets = useSafeAreaInsets();

  const engine = null;
  const routeMetricKey = typeof params.metricKey === 'string' ? params.metricKey : 'HEART_RATE';
  const selectedKey = METRICS.some((m) => m.key === routeMetricKey)
    ? (routeMetricKey as MetricKey)
    : 'HEART_RATE';

  const [range, setRange] = useState<MetricRange>('1d');
  const [periodOffset, setPeriodOffset] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [editingPoint, setEditingPoint] = useState<SeriesPoint | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<SeriesPoint | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [showExportModal, setShowExportModal] = useState(false);
  // View mode: 'ALL' = combined view, 'BY_SOURCE' = per-source separate view
  const [viewMode, setViewMode] = useState<'ALL' | 'BY_SOURCE'>('ALL');
  // Debug state
  const [showDebugPanel, setShowDebugPanel] = useState(false);
  const [debugTapCount, setDebugTapCount] = useState(0);

  // Fade animation for range/filter transitions
  const chartFadeAnim = useRef(new Animated.Value(1)).current;
  const prevChartDepsRef = useRef({ range, sourceFilter });
  useEffect(() => {
    const prev = prevChartDepsRef.current;
    if (prev.range !== range || prev.sourceFilter !== sourceFilter) {
      prevChartDepsRef.current = { range, sourceFilter };
      chartFadeAnim.setValue(0.3);
      Animated.timing(chartFadeAnim, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }).start();
    }
  }, [range, sourceFilter, chartFadeAnim]);

  // Convert MetricRange → ChartMode for native module
  const chartMode: ChartMode = (() => {
    if (range === '1d') return 'DAY';
    if (range === '1w') return 'WEEK';
    if (range === '1m' || range === '3m' || range === '6m') return 'MONTH';
    if (range === '1y') return 'YEAR';
    return 'DAY';
  })();

  // Compute timestamp for native module (apply periodOffset)
  const windowTimestamp = useMemo(() => {
    const { since, until } = windowForRange(range, periodOffset);
    // For non-DAY modes, use the center of the window
    if (range === '1d') return since;
    return Math.floor((since + until) / 2);
  }, [range, periodOffset]);

  // Metric config — declared before useHealthData to avoid temporal dead zone
  const config = METRICS.find((m) => m.key === selectedKey) ?? METRICS[0];

  // Native Module data loading - thay thế hoàn toàn loadLocalAggregatedChart + loadHistoryData
  const {
    isLoadingChart,
    isLoadingHistory,
    isLoadingSources,
    chartError,
    historyError,
    sourcesError,
    chartData,
    chartResult,
    activeSources,
    activeSourcesWithInfo,
    historySummary,
    historyDetail,
    selectedBlock,
    refresh,
    loadHistoryDetail,
    clearHistoryDetail,
  } = useHealthData({
    metricKey: selectedKey,
    mode: chartMode,
    timestamp: windowTimestamp,
    deviceId: sourceFilter === 'ALL' ? null : sourceFilter,
  });

  const localAggForKey = useMemo(() => chartData, [chartData]);

  // History display data - derived from historySummary
  const historyData = useMemo((): SeriesPoint[] => {
    return historySummary.map((block) => ({
      ts: block.timestamp,
      value: block.avg,
      label: '',
      source: '',
      sourceKey: '',
      unit: lang === 'vi' ? config.unitVi : config.unitEn,
      min: block.min,
      max: block.max,
      count: block.count,
    }));
  }, [historySummary, lang, config]);

  const chartW = Math.min(SCREEN_W - 64, 480);
  const chartH = 280;

  // Load chart + history data when screen focuses or deps change
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  // Manual save — handles both create and edit
  const handleSave = useCallback(
    async (value: number, secondary: number | null, timestamp: number, note: string) => {
      // If editing, delete old entry first via native module
      if (editingPoint?.sourceKey === 'MANUAL_ENTRY' && editingPoint.dbId != null) {
        await deleteManualEntry(String(editingPoint.dbId));
        setEditingPoint(null);
      }

      // Insert new manual entry via native module (Room DB directly)
      try {
        await insertManualEntry(
          selectedKey,
          String(value),
          (lang === 'vi' ? config.unitVi : config.unitEn) as string,
          timestamp
        );
      } catch (e) {
        console.warn('[handleSave] Failed to insert manual entry:', e);
      }

      void refresh();
    },
    [config, selectedKey, refresh, lang, editingPoint]
  );

  const deleteManualPoint = useCallback(
    async (point: SeriesPoint) => {
      if (point.sourceKey !== 'MANUAL_ENTRY') return;
      if (point.dbId != null) {
        await deleteManualEntry(String(point.dbId));
      }
      void refresh();
    },
    [refresh]
  );

  // Delete — only for manual entries. Ask first, then delete both BE and local via idempotency key.
  const handleDelete = useCallback(
    (point: SeriesPoint) => {
      if (point.sourceKey !== 'MANUAL_ENTRY') return;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      Alert.alert(
        lang === 'vi' ? 'Xóa bản ghi này?' : 'Delete this entry?',
        lang === 'vi'
          ? 'Bản ghi nhập tay sẽ bị xóa khỏi máy và Boracle Platform nếu đã đồng bộ.'
          : 'This manual entry will be removed from this device and Boracle Platform if synced.',
        [
          {
            text: lang === 'vi' ? 'Hủy' : 'Cancel',
            style: 'cancel',
          },
          {
            text: lang === 'vi' ? 'Xóa' : 'Delete',
            style: 'destructive',
            onPress: () => {
              void deleteManualPoint(point);
            },
          },
        ]
      );
    },
    [deleteManualPoint, lang]
  );

  // Edit — pre-fill form with existing manual entry values
  const handleEdit = useCallback(
    (point: SeriesPoint) => {
      if (point.sourceKey !== 'MANUAL_ENTRY') return;
      setEditingPoint(point);
      setShowManual(true);
    },
    []
  );

  // rawHistoryDisplayData - use historyData from native module (no per-source drill-down in native module yet)
  const rawHistoryDisplayData = historyData;

  const localHasRealData = useMemo(
    () => !!localAggForKey?.some((p) => !p.gap && p.avg != null),
    [localAggForKey]
  );

  // Chart display points - use native module data (per-source drill-down via deviceId filter)
  const chartDisplayPoints = useMemo((): ChartDataPoint[] | null => {
    if (!localAggForKey || localAggForKey.length === 0) {
      return null;
    }
    return localAggForKey;
  }, [localAggForKey]);

  // chartLoading: only show loading if we have no data
  const chartLoading = isLoadingChart && !localHasRealData;

  // Reset source filter if selected source no longer has data
  useEffect(() => {
    if (sourceFilter !== 'ALL' && activeSources.length > 0 && !activeSources.includes(sourceFilter)) {
      setSourceFilter('ALL');
    }
  }, [activeSources, sourceFilter]);

  useEffect(() => {
    setSelectedPoint(null);
  }, [sourceFilter, selectedKey, range, periodOffset]);

  const bg = isDark ? '#0a0e1a' : '#f0f2f8';
  const cardBg = isDark ? '#101827' : '#ffffff';
  const textPrimary = isDark ? '#f1f5f9' : '#0f172a';
  const textSecondary = isDark ? '#64748b' : '#64748b';
  const borderColor = isDark ? '#27344a' : '#e2e8f0';
  const historyBg = isDark ? '#101827' : '#ffffff';
  const historyTextPrimary = isDark ? '#f8fafc' : '#0f172a';
  const historyTextSecondary = isDark ? '#a5b4c7' : '#64748b';
  const historyLine = isDark ? '#27344a' : '#e2e8f0';
  const historyEmptyIcon = isDark ? '#334155' : '#cbd5e1';

  // Chart data from local SQLite only
  // ── Self Insight: derives the same data points the chart uses so the insight is always in sync
  const chartAllSourcePoints = localAggForKey;

  const selfInsight = useMemo(() => {
    const displayPoints = chartAllSourcePoints;
    if (!displayPoints) return null;

    const realPoints = displayPoints.filter((p) => !p.gap && p.avg != null);
    if (realPoints.length < 1) return null;
    if (realPoints.length === 1) {
      return {
        icon: 'info' as keyof typeof MaterialIcons.glyphMap,
        color: '#94a3b8',
        title: lang === 'vi' ? 'Cần thêm dữ liệu' : 'Need more data',
        text: lang === 'vi'
          ? 'Thêm ít nhất 1 chỉ số nữa để so sánh với chính mình.'
          : 'Add at least 1 more reading to compare with yourself.',
      };
    }
    const latestPoint = realPoints[realPoints.length - 1];
    const previous = realPoints.slice(0, -1);
    const average = previous.reduce((sum, point) => sum + (point.avg ?? 0), 0) / previous.length;
    const delta = (latestPoint.avg ?? 0) - average;
    const threshold = Math.max(0.5, Math.abs(average) * 0.03);
    const deltaText = formatValue(config.key, Math.abs(delta), null, config, lang);

    if (Math.abs(delta) < threshold) {
      return {
        icon: 'check-circle' as keyof typeof MaterialIcons.glyphMap,
        color: '#10b981',
        title: lang === 'vi' ? 'Khá ổn định' : 'Fairly steady',
        text: lang === 'vi'
          ? 'Số mới nhất gần với mức thường thấy của bạn trong khoảng đang xem.'
          : 'The latest number is close to your usual level in this view.',
      };
    }

    return {
      icon: delta > 0 ? 'trending-up' as const : 'trending-down' as const,
      color: delta > 0 ? '#f59e0b' : '#0ea5e9',
      title: delta > 0
        ? (lang === 'vi' ? 'Cao hơn thường lệ' : 'Above your usual')
        : (lang === 'vi' ? 'Thấp hơn thường lệ' : 'Below your usual'),
      text: delta > 0
        ? (lang === 'vi'
          ? `Số mới nhất cao hơn trung bình gần đây khoảng ${deltaText}.`
          : `The latest number is about ${deltaText} above your recent average.`)
        : (lang === 'vi'
          ? `Số mới nhất thấp hơn trung bình gần đây khoảng ${deltaText}.`
          : `The latest number is about ${deltaText} below your recent average.`),
    };
  }, [chartAllSourcePoints, config, lang]);

  return (
    <View style={{ flex: 1, backgroundColor: bg, paddingTop: insets.top }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.detailPageHeader, { backgroundColor: 'transparent' }]}>
          <Pressable
            style={[styles.backButton, { backgroundColor: cardBg, borderColor }]}
            onPress={() => router.back()}
          >
            <MaterialIcons name="arrow-back-ios-new" size={18} color={textPrimary} />
          </Pressable>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={[styles.pageTitle, { color: textPrimary, fontSize: 18 }]}>
              {lang === 'vi' ? 'Biểu đồ và nhật ký đo' : 'Chart and history log'}
            </Text>
          </View>
          <Pressable
            onPress={() => setShowExportModal(true)}
            style={[styles.exportBtn, { backgroundColor: `${config.accent}20` }]}
            hitSlop={8}
          >
            <MaterialIcons name="file-download" size={20} color={config.accent} />
          </Pressable>
        </View>

        <View>
          {/* Detail Card */}
          <View style={[styles.detailCard, { backgroundColor: cardBg }]}>
            {/* Header with metric info */}
            <View style={[styles.detailHeader, { backgroundColor: isDark ? '#111c2d' : '#ffffff', borderBottomColor: borderColor }]}>
              <View style={[styles.detailIconWrap, { backgroundColor: config.accent }]}>
                <MaterialIcons name={config.icon} size={20} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.detailName, { color: config.accent }]}>
                  {lang === 'vi' ? config.labelVi : config.labelEn}
                </Text>
              </View>
              {historyData.length > 0 && (() => {
                const latestPt = historyData[historyData.length - 1];
                if (!latestPt) return null;
                return latestPt.value != null ? (
                  <View style={styles.detailValueWrap}>
                    <Text style={[styles.detailValue, { color: config.accent }]}>
                      {formatValue(config.key, latestPt.value, typeof latestPt.secondary === 'string' ? latestPt.secondary : null, config, lang)}
                    </Text>
                    <Text style={styles.detailValueTime}>{formatAgo(latestPt.ts, lang)}</Text>
                  </View>
                ) : null;
              })()}
            </View>

            {/* Range chips — body metrics (weight, BMI, etc.) hide Today */}
            {/* Horizontal scroll to view all filters */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingTop: 8, paddingRight: 16, paddingHorizontal: 4, justifyContent: 'center' }}
            >
              {rangeOptionsForMetric(selectedKey).map((r) => (
                <Pressable
                  key={r}
                  onPress={() => { setRange(r); setPeriodOffset(0); }}
                  style={[
                    styles.rangeChip,
                    { minWidth: 60 },
                    r === range
                      ? {
                          backgroundColor: isDark ? config.accent : '#ffffff',
                          borderColor: config.accent,
                        }
                      : {
                          backgroundColor: isDark ? '#172033' : '#ffffff',
                          borderColor,
                        },
                  ]}
                >
                  <Text
                    style={[
                      styles.rangeChipText,
                      { color: r === range ? (isDark ? '#fff' : config.accent) : (isDark ? '#94a3b8' : '#64748b'), textAlign: 'center' },
                    ]}
                  >
                    {lang === 'vi' ? RANGE_LABELS_VI[r] : RANGE_LABELS_EN[r]}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {/* Period nav */}
            <PeriodNav
              range={range}
              offset={periodOffset}
              lang={lang}
              accent={config.accent}
              onPrev={() => setPeriodOffset((p) => p - 1)}
              onNext={() => setPeriodOffset((p) => Math.max(0, p + 1))}
            />

            {/* View mode tabs */}
            <View style={styles.viewModeTabs}>
              <Pressable
                onPress={() => {
                  setViewMode('ALL');
                  setSourceFilter('ALL');
                }}
                style={[
                  styles.viewModeTab,
                  viewMode === 'ALL'
                    ? { backgroundColor: config.accent }
                    : { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' },
                ]}
              >
                <Text style={[
                  styles.viewModeTabText,
                  { color: viewMode === 'ALL' ? '#fff' : (isDark ? '#94a3b8' : '#64748b') },
                ]}>
                  {lang === 'vi' ? 'Tất cả' : 'All'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setViewMode('BY_SOURCE');
                  // Ở BY_SOURCE mode: hiển thị tất cả nguồn (sourceFilter='ALL' để chart vẽ per-source)
                  setSourceFilter('ALL');
                }}
                style={[
                  styles.viewModeTab,
                  viewMode === 'BY_SOURCE'
                    ? { backgroundColor: config.accent }
                    : { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' },
                ]}
              >
                <Text style={[
                  styles.viewModeTabText,
                  { color: viewMode === 'BY_SOURCE' ? '#fff' : (isDark ? '#94a3b8' : '#64748b') },
                ]}>
                  {lang === 'vi' ? 'Theo nguồn' : 'By source'}
                </Text>
              </Pressable>
            </View>

            {selfInsight && (
              <View style={[styles.insightCard, { backgroundColor: isDark ? '#111827' : '#ffffff', borderColor }]}>
                <View style={[styles.insightIcon, { backgroundColor: isDark ? `${selfInsight.color}22` : '#ffffff', borderColor: `${selfInsight.color}44` }]}>
                  <MaterialIcons name={selfInsight.icon} size={18} color={selfInsight.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.insightTitle, { color: textPrimary }]}>{selfInsight.title}</Text>
                  <Text style={[styles.insightText, { color: textSecondary }]}>{selfInsight.text}</Text>
                </View>
              </View>
            )}

            {/* Chart */}
            <View style={[styles.chartWrap, { backgroundColor: isDark ? '#0c1724' : '#ffffff', borderColor }]}>
              {chartLoading && !localHasRealData ? (
                <View style={styles.chartLoading}>
                  <ActivityIndicator size="large" color={isDark ? '#60a5fa' : '#2563eb'} />
                  <Text style={[styles.chartLoadingText, { color: textSecondary }]}>
                    {lang === 'vi' ? 'Đang tải dữ liệu...' : 'Loading data...'}
                  </Text>
                </View>
              ) : (
                <>
                  {chartDisplayPoints != null && chartDisplayPoints.length > 0 ? (
                    <>
                      {/* Chỉ hiển thị bộ lọc nguồn khi đang xem theo nguồn cụ thể (viewMode='BY_SOURCE' hoặc đã chọn filter) */}
                      {(viewMode === 'BY_SOURCE' || sourceFilter !== 'ALL') && (
                        <SourceFilterChips
                          sourcesWithInfo={activeSourcesWithInfo}
                          selectedFilter={sourceFilter}
                          onFilterChange={setSourceFilter}
                          lang={lang}
                          includeAll={true}
                        />
                      )}
                      <VitalChart
                        points={chartDisplayPoints}
                        config={config}
                        selectedPoint={selectedPoint}
                        onSelectPoint={setSelectedPoint}
                        width={chartW}
                        height={chartH}
                        lang={lang}
                        range={range}
                        periodOffset={periodOffset}
                        onSwipeLeft={() => setPeriodOffset((p) => p - 1)}
                        onSwipeRight={() => setPeriodOffset((p) => Math.max(0, p + 1))}
                        perSourceForKey={null}
                        allAggregate={localAggForKey}
                        sourceFilter={sourceFilter}
                        viewMode={viewMode}
                        chartFadeAnim={chartFadeAnim}
                      />
                    </>
                  ) : (
                    <View style={styles.chartEmpty}>
                      <MaterialIcons name="show-chart" size={36} color={isDark ? '#1e293b' : '#e2e8f0'} />
                      <Text style={[styles.chartEmptyText, { color: textSecondary }]}>
                        {lang === 'vi' ? 'Chưa có dữ liệu trong khoảng này' : 'No data available in this range'}
                      </Text>
                    </View>
                  )}
                </>
              )}
            </View>

            {/* ── Debug Panel (tap 5x to toggle) ─────────────────────── */}
            {__DEV__ && (
              <Pressable
                onPress={() => {
                  const newCount = debugTapCount + 1;
                  setDebugTapCount(newCount);
                  if (newCount >= 5) {
                    setShowDebugPanel(v => !v);
                    setDebugTapCount(0);
                  }
                }}
              >
                <View style={[styles.debugPanelHeader, { opacity: 0.35, paddingVertical: 2 }]}>
                  <MaterialIcons name="more-horiz" size={12} color={isDark ? '#60a5fa' : '#3b82f6'} />
                </View>
              </Pressable>
            )}

            {/* Debug content */}
            {__DEV__ && showDebugPanel && (
              <View>

              {/* Window info */}
              {(() => {
                const win = windowForRange(range, periodOffset);
                const since = new Date(win.since);
                const until = new Date(win.until);
                return (
                  <View style={styles.debugSection}>
                    <Text style={[styles.debugLabel, { color: isDark ? '#10b981' : '#059669' }]}>
                      🔍 Native Module Debug
                    </Text>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      Window: {since.toLocaleDateString('vi-VN')} → {until.toLocaleDateString('vi-VN')}
                    </Text>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      chartMode: {chartMode} | windowTimestamp: {windowTimestamp}
                    </Text>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      sourceFilter: {sourceFilter} | deviceId: {sourceFilter === 'ALL' ? 'null' : sourceFilter}
                    </Text>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      activeSourcesWithInfo: {JSON.stringify(activeSourcesWithInfo)}
                    </Text>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      chartData from hook: {chartData.length} points | chartResult: {chartResult ? 'exists' : 'null'}
                    </Text>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      localAgg: {localAggForKey?.length ?? 0} | chartDisplayPoints: {chartDisplayPoints?.length ?? 0}
                    </Text>
                    {chartResult && (
                      <Text style={[styles.debugLabel, { color: isDark ? '#f59e0b' : '#d97706' }]}>
                        buckets in chartResult: {chartResult.buckets.length}
                      </Text>
                    )}
                  </View>
                );
              })()}

              {/* Bucket data table */}
              {(chartDisplayPoints ?? []).map((pt, i) => {
                const win = windowForRange(range, periodOffset);
                const rawTs = new Date(pt.bucket).getTime();
                const d = new Date(Math.max(win.since, Math.min(win.until - 1, rawTs)));
                const dateStr = `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}`;
                const srcColor = pt.topSource ? resolveChartSourceColor(pt.topSource) : config.accent;
                const isRange = pt.min != null && pt.max != null && (pt.min !== pt.max);

                return (
                  <View key={`dbg-${i}`} style={[styles.debugRow, { borderBottomColor: isDark ? '#1e293b' : '#f1f5f9' }]}>
                    {/* Date */}
                    <Text style={[styles.debugDate, { color: isDark ? '#94a3b8' : '#64748b' }]}>{dateStr}</Text>

                    {/* Bar visual (tiny range bar) */}
                    <View style={styles.debugBarVisual}>
                      {isRange ? (
                        <View style={styles.debugBarContainer}>
                          <View style={[styles.debugBarFill, {
                            backgroundColor: srcColor,
                            height: 6,
                            width: `${Math.min(100, Math.max(4, ((pt.max! - pt.min!) / 200) * 100))}%`,
                            marginLeft: `${Math.min(90, Math.max(0, (pt.min! / 200) * 100))}%`,
                          }]} />
                          <View style={[styles.debugBarMinDot, { backgroundColor: srcColor }]} />
                        </View>
                      ) : (
                        <View style={[styles.debugDot, { backgroundColor: srcColor }]} />
                      )}
                    </View>

                    {/* Values */}
                    <View style={styles.debugValues}>
                      <Text style={[styles.debugAvg, { color: isDark ? '#e2e8f0' : '#1e293b' }]}>
                        {pt.avg != null ? pt.avg.toFixed(1) : '—'}
                      </Text>
                      {isRange && (
                        <Text style={[styles.debugMinMax, { color: isDark ? '#64748b' : '#94a3af' }]}>
                          [{pt.min!.toFixed(0)} – {pt.max!.toFixed(0)}]
                        </Text>
                      )}
                    </View>

                    {/* Source badge */}
                    <View style={[styles.debugSrcBadge, { backgroundColor: `${srcColor}22` }]}>
                      <Text style={[styles.debugSrcText, { color: srcColor }]}>
                        {pt.topSource?.replace(/_/g, ' ').slice(0, 8) ?? '?'}
                      </Text>
                    </View>

                    {/* Count */}
                    <Text style={[styles.debugCount, { color: isDark ? '#475569' : '#9ca3af' }]}>
                      ×{pt.count}
                    </Text>
                  </View>
                );
              })}

              {/* Per-source breakdown debug - native module doesn't provide per-source breakdown yet */}
              </View>
            )}

            {/* Stats */}
            <StatsRow chartPoints={chartDisplayPoints} config={config} lang={lang} />
          </View>

          {/* ── History Log ─────────────────────────────────────── */}
          <View style={[styles.logCard, { backgroundColor: historyBg, borderColor: historyLine }]}>
            <View style={styles.logCardHeader}>
              <Text style={[styles.logCardTitle, { color: historyTextPrimary }]}>
                {lang === 'vi' ? 'Nhật ký' : 'History'}
              </Text>
            </View>

            {rawHistoryDisplayData.length === 0 ? (
              <View style={styles.logEmpty}>
                <MaterialIcons name="inbox" size={28} color={historyEmptyIcon} />
                <Text style={[styles.logEmptyText, { color: historyTextSecondary }]}>
              {historyData.length === 0
                    ? (lang === 'vi' ? 'Chưa có bản ghi nào' : 'No records yet')
                    : (lang === 'vi' ? 'Không có bản ghi từ nguồn này' : 'No records from this source')}
                </Text>
              </View>
            ) : (
              (() => {
                // Build history display based on range
                // 1d: raw individual records per hour
                // 1w/1m: min-max per day
                // 1y: min-max per month
                const displayItems: { ts: number; label: string; min: number; max: number; avg: number; source: string; sourceKey: string; unit: string; secondary?: string }[] = [];

                if (range === '1d') {
                  // Show individual raw records for the selected day (ICT date, since data is stored in ICT)
                  // Compute the date based on periodOffset: offset=0 = today, offset=-1 = yesterday, etc.
                  const selectedDate = new Date(new Date().getTime() + periodOffset * 86400000);
                  const selectedDateICT = selectedDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
                  const rawForSelectedDay = rawHistoryDisplayData.filter((pt) => {
                    const ptICT = new Date(pt.ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
                    return ptICT === selectedDateICT;
                  });
                  return (() => {
                    // Flat list: one row per time bucket, same style as 1w/1m/1y
                    // Aggregate rawForSelectedDay by hour bucket to match chart display
                    const grouped = new Map<string, { min: number; max: number; avg: number; count: number; ts: number }>();
                    rawForSelectedDay.forEach((pt) => {
                      const d = new Date(pt.ts);
                      // Group by hour: "2026-05-19 07"
                      const hourKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}`;
                      // ts = noon of that hour for consistent ordering
                      const ts = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), 30).getTime();
                      const existing = grouped.get(hourKey);
                      if (existing) {
                        existing.min = Math.min(existing.min, pt.min ?? pt.value);
                        existing.max = Math.max(existing.max, pt.max ?? pt.value);
                        existing.avg = (existing.avg * existing.count + pt.value) / (existing.count + 1);
                        existing.count += pt.count ?? 1;
                      } else {
                        grouped.set(hourKey, {
                          min: pt.min ?? pt.value,
                          max: pt.max ?? pt.value,
                          avg: pt.value,
                          count: pt.count ?? 1,
                          ts,
                        });
                      }
                    });

                    const sorted = Array.from(grouped.entries())
                      .sort((a, b) => b[1].ts - a[1].ts)
                      .slice(0, 20);

                    return (
                      <ScrollView nestedScrollEnabled>
                        {sorted.map(([hourKey, data]) => {
                          const d = new Date(data.ts);
                          const h = d.getHours();
                          const nextH = (h + 1) % 24;
                          const pad = (n: number) => String(n).padStart(2, '0');
                          const timeLabel = `${pad(h)}:00 – ${pad(nextH)}:00`;

                          return (
                            <View key={hourKey} style={[styles.logItem, { borderBottomColor: historyLine }]}>
                              <View style={styles.logItemLeft}>
                                <Text style={[styles.logItemTime, { color: historyTextPrimary }]}>{timeLabel}</Text>
                              </View>
                              <View style={styles.logItemRight}>
                                <Text style={[styles.logItemValue, { color: historyTextPrimary }]}>
                                  {data.avg.toFixed(1)} {config.unitVi}
                                </Text>
                                <Text style={[styles.logItemRange, { color: historyTextSecondary }]}>
                                  {data.min.toFixed(0)} – {data.max.toFixed(0)}
                                </Text>
                              </View>
                            </View>
                          );
                        })}
                      </ScrollView>
                    );
                  })();
                }

                // For 1w, 1m: group by day with min-max
                // For 1y: group by month with min-max
                const isYearly = range === '1y';
                const isWeeklyOrMonthly = range === '1w' || range === '1m';

                if (isWeeklyOrMonthly || isYearly) {
                  // Group chartDisplayPoints by day (1w/1m) or month (1y)
                  const grouped = new Map<string, { min: number; max: number; avg: number; count: number; ts: number }>();
                  const displayPts = chartDisplayPoints ?? [];

                  displayPts.forEach((pt) => {
                    if (pt.gap || pt.avg == null) return;
                    const d = new Date(pt.bucket);
                    let key: string;
                    let ts: number;
                    
                    if (isYearly) {
                      // Group by month: "2026-01", "2026-02", etc.
                      key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                      ts = new Date(d.getFullYear(), d.getMonth(), 15).getTime(); // middle of month
                    } else {
                      // Group by day
                      key = d.toDateString();
                      ts = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime(); // noon
                    }
                    
                    const existing = grouped.get(key);
                    if (existing) {
                      existing.min = Math.min(existing.min, pt.min ?? pt.avg);
                      existing.max = Math.max(existing.max, pt.max ?? pt.avg);
                      existing.avg = (existing.avg * existing.count + pt.avg) / (existing.count + 1);
                      existing.count += pt.count ?? 1;
                    } else {
                      grouped.set(key, {
                        min: pt.min ?? pt.avg,
                        max: pt.max ?? pt.avg,
                        avg: pt.avg,
                        count: pt.count ?? 1,
                        ts,
                      });
                    }
                  });

                  // Convert to display items, sorted descending
                  const sorted = Array.from(grouped.entries())
                    .sort((a, b) => b[1].ts - a[1].ts)
                    .slice(0, isYearly ? 12 : isWeeklyOrMonthly ? 7 : 31);

                  return (
                    <ScrollView nestedScrollEnabled>
                      {sorted.map(([key, data]) => {
                        const d = new Date(data.ts);
                        const dateLabel = isYearly
                          ? d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short', year: 'numeric' })
                          : d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { weekday: 'short', day: 'numeric', month: 'short' });

                        return (
                          <View key={key} style={[styles.logItem, { borderBottomColor: historyLine }]}>
                            <View style={styles.logItemLeft}>
                              <Text style={[styles.logItemTime, { color: historyTextPrimary }]}>{dateLabel}</Text>
                            </View>
                            <View style={styles.logItemRight}>
                              <Text style={[styles.logItemValue, { color: historyTextPrimary }]}>
                                {data.avg.toFixed(1)} {config.unitVi}
                              </Text>
                              <Text style={[styles.logItemRange, { color: historyTextSecondary }]}>
                                {data.min.toFixed(0)} – {data.max.toFixed(0)}
                              </Text>
                            </View>
                          </View>
                        );
                      })}
                    </ScrollView>
                  );
                }

                // Default: show raw data (fallback) — same flat style as 1w/1m/1y
                const grouped = new Map<string, { min: number; max: number; avg: number; count: number; ts: number }>();
                rawHistoryDisplayData.forEach((pt) => {
                  const d = new Date(pt.ts);
                  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}`;
                  const ts = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), 30).getTime();
                  const existing = grouped.get(key);
                  if (existing) {
                    existing.min = Math.min(existing.min, pt.min ?? pt.value);
                    existing.max = Math.max(existing.max, pt.max ?? pt.value);
                    existing.avg = (existing.avg * existing.count + pt.value) / (existing.count + 1);
                    existing.count += pt.count ?? 1;
                  } else {
                    grouped.set(key, {
                      min: pt.min ?? pt.value,
                      max: pt.max ?? pt.value,
                      avg: pt.value,
                      count: pt.count ?? 1,
                      ts,
                    });
                  }
                });
                const sorted = Array.from(grouped.entries()).sort((a, b) => b[1].ts - a[1].ts).slice(0, 20);
                return (
                  <ScrollView nestedScrollEnabled>
                    {sorted.map(([key, data]) => {
                      const d = new Date(data.ts);
                      const timeLabel = d.toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
                      return (
                        <View key={key} style={[styles.logItem, { borderBottomColor: historyLine }]}>
                          <View style={styles.logItemLeft}>
                            <Text style={[styles.logItemTime, { color: historyTextPrimary }]}>{timeLabel}</Text>
                          </View>
                          <View style={styles.logItemRight}>
                            <Text style={[styles.logItemValue, { color: historyTextPrimary }]}>
                              {data.avg.toFixed(1)} {config.unitVi}
                            </Text>
                            <Text style={[styles.logItemRange, { color: historyTextSecondary }]}>
                              {data.min.toFixed(0)} – {data.max.toFixed(0)}
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                  </ScrollView>
                );
              })()
            )}
          </View>
        </View>

      </ScrollView>

      {/* FAB — Add measurement */}
      <Pressable
        style={({ pressed }) => [
          styles.fab,
          { backgroundColor: config.accent, shadowColor: config.accent },
          pressed && styles.fabPressed,
        ]}
        onPress={() => setShowManual(true)}
      >
        <MaterialIcons name="add" size={26} color="#fff" />
      </Pressable>

      {/* Manual Entry Sheet */}
      <ManualEntrySheet
        visible={showManual}
        config={config}
        onClose={() => { setShowManual(false); setEditingPoint(null); }}
        onSave={handleSave}
        lang={lang}
        editPoint={editingPoint}
      />

      {/* Export Report Modal */}
      <ExportReportModal
        visible={showExportModal}
        onClose={() => setShowExportModal(false)}
        metricKey={selectedKey}
        metricLabel={lang === 'vi' ? config.labelVi : config.labelEn}
        accentColor={config.accent}
      />
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const { width: SW } = Dimensions.get('window');

const styles = StyleSheet.create({
  // Page
  pageHeader: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 4 },
  detailPageHeader: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailPageSubtitle: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  pageTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pageTitle: { fontSize: 28, fontWeight: '800', letterSpacing: 0 },
  syncBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4,
  },
  syncText: { fontSize: 10, fontWeight: '700' },
  exportBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yAxisLabel: { fontSize: 9, fontWeight: '600', textAlign: 'right', paddingRight: 4 },

  // Hero cards
  heroRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    gap: 10,
    marginTop: 8,
  },
  heroCard: {
    flex: 1,
    minWidth: (SW - 42) / 3,
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 12,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  heroIconWrap: {
    width: 28, height: 28, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
  },
  heroName: { fontSize: 10, fontWeight: '700', flex: 1 },
  heroValue: { fontSize: 18, fontWeight: '800', letterSpacing: 0 },
  heroBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  heroTime: { fontSize: 9, color: '#94a3af', fontWeight: '500' },
  heroSrcBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    borderRadius: 999, paddingHorizontal: 5, paddingVertical: 2,
  },
  heroSrcText: { fontSize: 8, fontWeight: '800' },
  heroEmpty: { fontSize: 11, color: '#94a3af', marginTop: 4 },

  // Search
  searchWrap: { paddingHorizontal: 16, paddingVertical: 12 },
  searchBar: {
    flexDirection: 'row', alignItems: 'center',
    borderRadius: 14, borderWidth: 1,
    paddingHorizontal: 14, paddingVertical: 10, gap: 8,
  },
  searchInput: { flex: 1, fontSize: 15, fontWeight: '500' },

  // Chips
  chipsWrap: { paddingBottom: 4 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    borderRadius: 999, borderWidth: 1,
    paddingHorizontal: 12, paddingVertical: 7,
  },
  chipLabel: { fontSize: 12, fontWeight: '600' },

  // Notebook groups
  notebookGroups: { paddingHorizontal: 16, gap: 12 },
  groupCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  groupHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  groupIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupTitle: { fontSize: 16, fontWeight: '800' },
  groupRows: { gap: 8 },
  metricRow: {
    minHeight: 68,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  metricIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricMain: { flex: 1, minWidth: 0 },
  metricTopLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metricLabel: { flex: 1, fontSize: 15, fontWeight: '800' },
  metricValue: { maxWidth: '48%', fontSize: 15, fontWeight: '900', textAlign: 'right' },
  metricNoteLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  metricNote: { flex: 1, fontSize: 11, fontWeight: '600', color: '#94a3af' },
  sourceTinyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  sourceTinyText: { fontSize: 9, fontWeight: '900' },

  // Section card (search results)
  sectionCard: {
    marginHorizontal: 16, borderRadius: 16, padding: 16,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 12, elevation: 2,
  },
  sectionCardTitle: { fontSize: 14, fontWeight: '700', marginBottom: 12 },
  emptyCenter: { alignItems: 'center', paddingVertical: 16, gap: 8 },
  emptyText: { fontSize: 13, fontWeight: '500' },
  searchResultRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 10, borderBottomWidth: 1,
  },
  searchResultLabel: { flex: 1, fontSize: 14, fontWeight: '600' },
  searchResultValue: { fontSize: 13, fontWeight: '700' },

  // Detail card
  detailCard: {
    marginHorizontal: 16, marginTop: 16, borderRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 20, elevation: 3,
  },
  detailHeader: {
    flexDirection: 'row', alignItems: 'center',
    padding: 14, gap: 10,
    borderBottomWidth: 1,
  },
  detailIconWrap: {
    width: 40, height: 40, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  detailName: { fontSize: 17, fontWeight: '800' },
  detailValueWrap: { alignItems: 'flex-end' },
  detailValue: { fontSize: 22, fontWeight: '800', letterSpacing: 0 },
  detailValueTime: { fontSize: 10, color: '#94a3af', marginTop: 2 },

  // Range chips
  rangeRow: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 10, gap: 6 },
  rangeChip: {
    borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1.5,
    shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 4, elevation: 1,
  },
  rangeChipText: { fontSize: 12, fontWeight: '700' },

  // Period Nav
  periodNav: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 8, gap: 8,
    borderBottomWidth: 1,
  },
  periodBtn: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
  },
  periodLabel: { flex: 1, alignItems: 'center' },
  periodText: { fontSize: 13, fontWeight: '700' },

  // Chart
  chartWrap: {
    margin: 12, borderRadius: 16, padding: 10, minHeight: 220, borderWidth: 1,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 12, elevation: 2,
  },
  chartLoading: { height: 200, alignItems: 'center', justifyContent: 'center', gap: 12 },
  chartLoadingText: { fontSize: 14, fontWeight: '500' },
  chartShimmer: { height: 160, borderRadius: 12, marginHorizontal: 8, opacity: 0.5 },
  chartEmpty: { height: 200, alignItems: 'center', justifyContent: 'center', gap: 8 },
  chartEmptyText: { fontSize: 13, fontWeight: '600' },
  chartErrorText: { fontSize: 12, fontWeight: '500', textAlign: 'center', paddingHorizontal: 16 },
  retryButton: { marginTop: 8, paddingHorizontal: 16, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  retryButtonText: { fontSize: 13, fontWeight: '600' },
  chartModeRow: {
    paddingHorizontal: 14,
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  chartModeBadge: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  chartModeLabel: { fontSize: 11, fontWeight: '900' },
  chartModeHint: { fontSize: 11, fontWeight: '700' },

  // Legend
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 4, paddingHorizontal: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendText: { fontSize: 11, fontWeight: '600' },
  srcDotSm: { width: 7, height: 7, borderRadius: 3.5 },
  sourceLegendWrap: { paddingHorizontal: 14, paddingTop: 8 },

  // Tooltip
  tooltip: {
    position: 'absolute',
    backgroundColor: 'rgba(15,23,42,0.92)', borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 8, minWidth: 130,
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 10, elevation: 5,
  },
  tooltipValue: { fontSize: 18, fontWeight: '800' },
  tooltipTime: { fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 2 },
  tooltipSrc: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  tooltipSrcText: { fontSize: 10, fontWeight: '800' },
  tooltipNote: { marginTop: 5, color: 'rgba(255,255,255,0.72)', fontSize: 10, fontWeight: '600', lineHeight: 14 },
  tooltipRange: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  tooltipCount: { fontSize: 10, fontWeight: '500', marginTop: 2 },

  // Source filter / insight
  sourceFilterWrap: { paddingHorizontal: 14, paddingTop: 10, gap: 7 },
  sourceFilterLabel: { fontSize: 11, fontWeight: '800' },
  sourceFilterRow: { gap: 8, paddingRight: 8 },
  sourceFilterChip: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  sourceFilterText: { fontSize: 12, fontWeight: '900' },
  viewModeTabs: {
    flexDirection: 'row',
    marginHorizontal: 14,
    marginTop: 10,
    borderRadius: 10,
    padding: 3,
    gap: 3,
  },
  viewModeTab: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewModeTabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  insightCard: {
    marginHorizontal: 14,
    marginTop: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  insightIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  insightTitle: { fontSize: 13, fontWeight: '900' },
  insightText: { fontSize: 12, fontWeight: '600', lineHeight: 17, marginTop: 2 },

  // Stats
  statsRow: { flexDirection: 'row', marginHorizontal: 12, marginTop: 8, marginBottom: 12, gap: 8 },
  statPill: {
    flex: 1, borderRadius: 10, borderWidth: 1,
    padding: 8, alignItems: 'center',
  },
  statLabel: { fontSize: 10, fontWeight: '700' },
  statValue: { fontSize: 14, fontWeight: '800', marginTop: 3 },
  statUnit: { fontSize: 10, fontWeight: '600', marginTop: 1 },

  // Log
  logCard: {
    marginHorizontal: 16, marginTop: 16, marginBottom: 24,
    borderRadius: 20, padding: 16,
    borderWidth: 1,
    shadowColor: '#0f172a', shadowOpacity: 0.06, shadowRadius: 16, elevation: 2,
  },
  logCardHeader: { marginBottom: 12 },
  logCardTitle: { fontSize: 16, fontWeight: '800' },
  logCardCount: { fontSize: 11, fontWeight: '500', marginTop: 2 },
  logEmpty: { alignItems: 'center', paddingVertical: 20, gap: 6 },
  logEmptyText: { fontSize: 13, fontWeight: '600' },

  // Grouped log item (for 1w/1m/1y display)
  logItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  logItemLeft: { flex: 1 },
  logItemTime: { fontSize: 12, fontWeight: '600' },
  logItemRight: { alignItems: 'flex-end' },
  logItemValue: { fontSize: 15, fontWeight: '700' },
  logItemRange: { fontSize: 11, fontWeight: '500', marginTop: 2 },

  dateGroupHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, marginBottom: 10,
  },
  dateGroupLine: { flex: 1, height: 1 },
  dateGroupLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },

  logRow: { height: 72, marginBottom: 6 },
  logAction: {
    position: 'absolute', top: 0, bottom: 0,
    width: 90, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  logEditBtn: { left: 0 },
  logDeleteBtn: { right: 0 },
  logActionText: { fontSize: 10, fontWeight: '800', color: '#fff', marginTop: 3 },
  logContent: {
    position: 'absolute', left: 0, right: 0, top: 0, bottom: 0,
    borderRadius: 12, borderWidth: 1,
    shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 6, elevation: 1,
  },
  logInner: {
    flex: 1, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 10,
  },
  logLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  logSourceBar: { width: 3, height: 38, borderRadius: 2 },
  logValueRow: { flexDirection: 'row', alignItems: 'center' },
  logVal: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  logMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  logAgo: { fontSize: 11, fontWeight: '600' },
  srcBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2,
  },
  srcDot: { width: 5, height: 5, borderRadius: 3 },
  srcBadgeText: { fontSize: 9, fontWeight: '800' },
  logRight: { alignItems: 'flex-end', marginLeft: 12 },
  logAbsoluteTime: { fontSize: 12, fontWeight: '700' },
  logDate: { fontSize: 10, fontWeight: '600', marginTop: 1 },

  // Error
  errorBox: {
    marginHorizontal: 16, marginBottom: 16,
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: '#fef2f2', borderRadius: 12, padding: 12,
  },
  errorText: { fontSize: 13, color: '#ef4444', fontWeight: '600' },

  // FAB
  fab: {
    position: 'absolute', bottom: 28, right: 20,
    width: 56, height: 56, borderRadius: 28,
    alignItems: 'center', justifyContent: 'center',
    shadowOpacity: 0.4, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  fabPressed: { opacity: 0.85, transform: [{ scale: 0.95 }] },

  // ─── Manual Entry Sheet ────────────────────────────────────────────
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    maxHeight: '92%',
    paddingHorizontal: 20,
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 24, elevation: 20,
  },
  sheetHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#cbd5e1', alignSelf: 'center', marginBottom: 12, marginTop: 4 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  sheetHeaderText: { flex: 1 },
  sheetIconWrap: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
  sheetSubtitle: { fontSize: 13, fontWeight: '500', marginTop: 2 },
  sheetClose: { padding: 4 },
  sheetScroll: { maxHeight: 500 },
  sheetScrollContent: { paddingBottom: 8 },
  sheetSourceRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  sheetSourceText: { fontSize: 11, fontWeight: '600' },
  sheetActions: {
    flexDirection: 'row', gap: 10, marginTop: 16,
    borderTopWidth: 1, paddingTop: 16,
    paddingHorizontal: 4,
  },
  btnCancel: {
    flex: 1, borderWidth: 1.5, borderRadius: 14,
    paddingVertical: 14, alignItems: 'center',
  },
  btnCancelText: { fontSize: 15, fontWeight: '700' },
  btnSave: {
    flex: 2, flexDirection: 'row', borderRadius: 14,
    paddingVertical: 14, alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  btnSaveText: { fontSize: 15, fontWeight: '800', color: '#fff' },

  // Sheet sections
  sectionBlock: { marginBottom: 20 },
  sectionLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 10 },

  // Value inputs
  valueInputsRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  valueInputWrap: { flex: 1 },
  inputSubLabel: { fontSize: 10, fontWeight: '600', marginBottom: 4, marginLeft: 2 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  valueInput: {
    flex: 1, borderWidth: 1.5, borderRadius: 14,
    paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, fontWeight: '700',
  },
  valueInputLarge: {
    fontSize: 28, fontWeight: '800',
    paddingHorizontal: 18, paddingVertical: 14,
  },
  slashSep: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  slashText: { fontSize: 16, fontWeight: '700' },
  unitBadge: {
    borderRadius: 10, backgroundColor: '#f1f5f9',
    paddingHorizontal: 12, paddingVertical: 8,
    fontSize: 13, fontWeight: '700', color: '#64748b',
  },
  unitBadgeLarge: { fontSize: 15, fontWeight: '800', paddingHorizontal: 14, paddingVertical: 10 },

  // Date / Time pickers
  dateTimeRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  pickerBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1.5, borderRadius: 14,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  pickerBtnTime: { flex: 0.7 },
  pickerBtnText: { flex: 1, fontSize: 15, fontWeight: '600' },
  quickTimeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  quickTimeBtn: {
    borderRadius: 999, borderWidth: 1,
    paddingHorizontal: 12, paddingVertical: 6,
  },
  quickTimeText: { fontSize: 11, fontWeight: '700' },

  // Note
  noteInput: {
    borderWidth: 1.5, borderRadius: 14,
    paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 15, fontWeight: '500',
    minHeight: 72,
  },

  // Warning
  warningBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
    marginBottom: 16,
  },
  warningText: { fontSize: 13, fontWeight: '600', flex: 1 },

  // Picker modal
  pickerModal: {
    borderRadius: 20, width: '88%', overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 20, elevation: 20,
  },
  pickerModalHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 14,
    borderBottomWidth: 1,
  },
  pickerModalTitle: { fontSize: 16, fontWeight: '700' },

  // Confirm modal
  confirmModal: {
    borderRadius: 20, width: '85%', padding: 24,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 20, elevation: 20,
    alignItems: 'center',
  },
  confirmModalIcon: {
    width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    marginBottom: 12,
  },
  confirmModalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 8 },
  confirmModalBody: { fontSize: 14, fontWeight: '500', textAlign: 'center', marginBottom: 20, lineHeight: 20 },
  confirmModalActions: { flexDirection: 'row', gap: 10, width: '100%' },
  confirmBtnCancel: {
    flex: 1, borderWidth: 1.5, borderRadius: 14, paddingVertical: 13, alignItems: 'center',
  },
  confirmBtnCancelText: { fontSize: 15, fontWeight: '700' },
  confirmBtnSave: {
    flex: 1, borderRadius: 14, paddingVertical: 13, alignItems: 'center',
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 8, elevation: 4,
  },
  confirmBtnSaveText: { fontSize: 15, fontWeight: '800', color: '#fff' },

  // Debug panel
  debugPanel: {
    marginHorizontal: 16, marginTop: 12, marginBottom: 24,
    borderRadius: 16, padding: 12,
    borderWidth: 1,
  },
  debugPanelHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  debugPanelTitle: { fontSize: 12, fontWeight: '700' },
  debugSection: { marginBottom: 8, gap: 2 },
  debugLabel: { fontSize: 10, fontWeight: '500', fontFamily: 'monospace' },
  debugSubLabel: { fontSize: 10, fontWeight: '500', fontFamily: 'monospace', marginLeft: 8 },
  debugRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 4, borderBottomWidth: 1,
    gap: 6,
  },
  debugDate: { width: 36, fontSize: 10, fontWeight: '600', fontFamily: 'monospace' },
  debugBarVisual: { width: 80, height: 12, justifyContent: 'center' },
  debugBarContainer: { height: 6, backgroundColor: 'transparent', position: 'relative', justifyContent: 'center' },
  debugBarFill: { position: 'absolute', borderRadius: 3 },
  debugBarMinDot: { position: 'absolute', width: 5, height: 5, borderRadius: 2.5 },
  debugDot: { width: 8, height: 8, borderRadius: 4 },
  debugValues: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  debugAvg: { fontSize: 11, fontWeight: '700', fontFamily: 'monospace', width: 40 },
  debugMinMax: { fontSize: 10, fontWeight: '500', fontFamily: 'monospace' },
  debugSrcBadge: { borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
  debugSrcText: { fontSize: 8, fontWeight: '600', fontFamily: 'monospace' },
  debugCount: { fontSize: 9, fontWeight: '500', fontFamily: 'monospace', width: 28, textAlign: 'right' },
});
