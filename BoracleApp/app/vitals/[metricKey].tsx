/**
 * VitalsScreen — "Cuốn Sổ Tay Sức Khỏe"
 * Philosophy: Health tracking for everyday people. No jargon, just clarity.
 * Features: hero metric summary, sectioned cards, interactive chart,
 * manual entry sheet, swipe-to-delete, color-coded sources.
 */
/* eslint-disable @typescript-eslint/no-unused-vars */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, ClipPath, Defs, G, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';

import type { BoraclePayload, BoracleMetricType } from '@/domains/ble/adapters/GattRegistry';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuth } from '@/contexts/AuthContext';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { useSyncHub } from '@/shared/context/SyncHubContext';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { getLocalResolutionEngine } from '@/shared/storage/LocalResolutionEngine';
import { devSettings, dataVersion } from '@/shared/storage/DevSettings';
import { SwipeableRow } from './SwipeableRow';
import {
  fetchChartSeries,
  fetchBatchChartSeries,
  fetchChartSeriesPerSource,
  formatLocalISO,
  fromBackendMetricKey,
  granularityForRange,
  resolveChartSourceColor,
  type ChartDataPoint,
  type ChartSeriesResponse,
  type PerSourceBucketPoint,
  type PerSourceDataPoint,
  type ChartSeriesPerSourceResponse,
} from '@/services/chartService';
import { fetchLatestMetrics, getLatestTimestamp, buildFromLatest, type MetricLatestMap } from '@/services/vitalsService';
import { apiCall } from '@/services/apiClient';
import {
  SOURCE_CONFIG,
  resolveSourceKey,
} from '@/shared/constants/sourceColors';
import {
  processRawSeriesForChart,
  fillChartGaps,
  bucketForRange,
  mergeChartSeries,
  downsampleLTTB,
  type RawSeriesPoint,
} from '@/services/chartAggregation';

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
  dbId?: number;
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
// Import: `SOURCE_CONFIG` and `resolveSourceKey` from that file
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
const RANGE_LABELS_VI: Record<MetricRange, string> = { '1d': 'Hôm nay', '1w': 'Tuần', '1m': 'Tháng', '3m': '3 tháng', '6m': '6 tháng', '1y': '1 năm' };
const RANGE_LABELS_EN: Record<MetricRange, string> = { '1d': 'Today', '1w': 'Week', '1m': 'Month', '3m': '3 mo', '6m': '6 mo', '1y': '1 year' };

// ─── Chart Type Helpers ───────────────────────────────────────────────────────

/** Cumulative / activity metrics → always bar chart */
const CUMULATIVE_METRICS = new Set([
  'STEP_COUNT', 'ACTIVE_ENERGY_BURNED', 'DISTANCE_WALKING_RUNNING',
  'DISTANCE_CYCLING', 'FLIGHTS_CLIMBED', 'EXERCISE_TIME',
  'BASAL_ENERGY_BURNED', 'CYCLING_POWER',
] as const);

/** Body composition metrics → disable Today, prefer area + latest */
const BODY_METRICS = new Set([
  'WEIGHT', 'HEIGHT', 'BODY_MASS_INDEX',
  'LEAN_BODY_MASS', 'BODY_FAT_PERCENTAGE',
] as const);

/** Continuous vitals → line + scatter + safe zone */
const CONTINUOUS_METRICS = new Set([
  'HEART_RATE', 'RESTING_HEART_RATE', 'WALKING_HEART_RATE_AVERAGE',
  'SPO2', 'TEMPERATURE', 'RESPIRATION_RATE',
  'HEART_RATE_VARIABILITY_SDNN', 'BLOOD_GLUCOSE',
] as const);

/** Range vitals → blood pressure dual-line */
const RANGE_METRICS = new Set([
  'BLOOD_PRESSURE', 'BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC',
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
  const all: MetricRange[] = ['1d', '1w', '1m', '3m', '6m', '1y'];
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
    case '3m': return now - 90 * d;
    case '6m': return now - 180 * d;
    case '1y': return now - 365 * d;
  }
}

function windowForRange(range: MetricRange, offset: number): { since: number; until: number } {
  const now = new Date();
  const d = 86400000;
  if (range === '1d') {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return { since: day.getTime(), until: day.getTime() + d };
  }
  if (range === '1w') {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate() - day.getDay() + offset * 7);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
    return { since: start.getTime(), until: end.getTime() };
  }
  if (range === '1m') {
    // offset=0 → previous month; offset=-1 → 2 months ago; offset=1 → current month
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
    return { since: start.getTime(), until: end.getTime() };
  }
  if (range === '3m') {
    // Rolling 3-month block ending at the current month.
    // Example in May: Mar-May, previous block: Dec-Feb.
    const start = new Date(now.getFullYear(), now.getMonth() + offset * 3 - 2, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + offset * 3 + 1, 1);
    return { since: start.getTime(), until: end.getTime() };
  }
  if (range === '6m') {
    // Rolling 6-month block ending at the current month.
    const start = new Date(now.getFullYear(), now.getMonth() + offset * 6 - 5, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + offset * 6 + 1, 1);
    return { since: start.getTime(), until: end.getTime() };
  }
  if (range === '1y') {
    const start = new Date(now.getFullYear() + offset, 0, 1);
    const end = new Date(now.getFullYear() + offset + 1, 0, 1);
    return { since: start.getTime(), until: end.getTime() };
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

function getDateGroup(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  const y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
  const ty = today.getFullYear(), tm = today.getMonth(), td = today.getDate();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yy = yesterday.getFullYear(), ym = yesterday.getMonth(), yd = yesterday.getDate();

  if (y === ty && m === tm && day === td) return 'TODAY';
  if (y === yy && m === ym && day === yd) return 'YESTERDAY';
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getDateGroupLabel(group: string, lang: 'vi' | 'en'): string {
  if (group === 'TODAY') return lang === 'vi' ? 'Hôm nay' : 'Today';
  if (group === 'YESTERDAY') return lang === 'vi' ? 'Hôm qua' : 'Yesterday';
  const [y, mo, d] = group.split('-');
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  return date.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
  });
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
    device_name: 'DERIVED',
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
    device_name: 'DERIVED',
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

  const allDots = points.map((_, i) => ({
    x: pad + i * (uw / Math.max(1, points.length - 1)),
    y: points[i].avg == null ? null : clampY(pad + (1 - (points[i].avg! - lo) / span) * uh),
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

// ─── Source Key Normalizer ─────────────────────────────────────────────────────

function toSourceKey(src: string | null | undefined): string {
  if (!src) return 'DEFAULT';
  const upper = src.toUpperCase();
  if (upper.includes('APPLE') || upper.includes('HEALTHKIT') || upper.includes('HEALTH_KIT')) return 'HEALTH_KIT';
  if (upper.includes('HEALTH_CONNECT')) return 'HEALTH_CONNECT';
  if (upper.includes('POLAR') || upper.includes('HR10')) return 'POLAR_H10';
  if (upper.includes('WEARABLE')) return 'BLE';
  if (upper.includes('BLE') && !upper.includes('POLAR')) return 'BLE';
  if (upper.includes('MANUAL')) return 'MANUAL_ENTRY';
  if (upper.includes('DERIVED')) return 'DERIVED';
  return 'DEFAULT';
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
  comparisonMode,
  perSourceForKey,
  allAggregate,
  focusedSource,
  setFocusedSource,
  sourceFilter,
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
  comparisonMode?: boolean;
  perSourceForKey?: ChartSeriesPerSourceResponse | null;
  /** In comparison mode: the unfiltered ALL/combined aggregate (from regular API, same as Tổng quát tab).
   *  Used to render the ALL bar in gray at full opacity when focusedSource='ALL_COMBINED'. */
  allAggregate?: ChartDataPoint[] | null;
  focusedSource?: string | null;
  setFocusedSource?: (src: string | null) => void;
  sourceFilter?: string;
}) {
  const isDark = useColorScheme() === 'dark';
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
  const uw = width - pad * 2;

  // Fixed Y-axis bounds for range-bar charts (consistent, not data-driven)
  const FIXED_Y: Record<string, { lo: number; hi: number }> = {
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

  const { lines, areas, dots } = useMemo(
    () => buildSegmentedPathFromChart(points, width, height, pad, { lo: yLo, hi: yHi }),
    [points, width, height, pad, yLo, yHi]
  );

  const chartWindow = useMemo(() => windowForRange(range, periodOffset), [range, periodOffset]);
  const xForTime = useCallback((ts: number) => {
    const spanMs = Math.max(1, chartWindow.until - chartWindow.since);
    const t = Math.max(0, Math.min(1, (ts - chartWindow.since) / spanMs));
    return pad + t * uw;
  }, [chartWindow, pad, uw]);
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
        return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { day: 'numeric', month: 'short' });
      } else if (range === '3m' || range === '6m') {
        return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short' });
      } else {
        return lang === 'vi' ? `Thg ${d.getMonth() + 1}` : d.toLocaleDateString('en-US', { month: 'short' });
      }
    };

    // Generate ~5 evenly-spaced labels across the full period window
    const count = Math.max(2, Math.min(6, Math.floor(periodMs / (periodMs / 5))));
    const labels: { x: number; text: string; isFirst: boolean; isLast: boolean }[] = [];
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const ms = i === count ? untilMs - 1 : sinceMs + t * periodMs;
      labels.push({
        x: pad + t * uw,
        text: makeLabel(ms),
        isFirst: i === 0,
        isLast: i === count,
      });
    }
    return labels;
  }, [points, lang, range, chartWindow, uw, pad]);

  const gridColor = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
  const gridColorMid = isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)';
  const labelColor = isDark ? '#4b5563' : '#9ca3af';
  const selectedIdx = selectedPoint ? points.findIndex((p) => !p.gap && new Date(p.bucket).getTime() === selectedPoint.ts) : -1;

  return (
    <View {...panResponder.panHandlers}>
      <Pressable onPress={() => onSelectPoint(null)}>
        <Svg width="100%" height={height + 20} viewBox={`0 0 ${width} ${height + 20}`}>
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
              <Rect x={pad} y={pad} width={uw} height={height - pad * 2} />
            </ClipPath>
          </Defs>

          {/* Background */}
          <Rect x={pad} y={topY} width={uw} height={height - pad * 2} fill={isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.015)'} rx={4} />

          {/* Grid lines */}
          <Line x1={pad} y1={topY} x2={pad + uw} y2={topY} stroke={gridColor} strokeWidth={1} />
          <Line x1={pad} y1={midY} x2={pad + uw} y2={midY} stroke={gridColorMid} strokeWidth={1} strokeDasharray="4 4" />
          <Line x1={pad} y1={botY} x2={pad + uw} y2={botY} stroke={gridColor} strokeWidth={1} />

          {/* Y-axis labels */}
          <SvgText x={pad - 6} y={topY + 4} fontSize={9} fill={labelColor} textAnchor="end" fontWeight="600">{labelTop}</SvgText>
          <SvgText x={pad - 6} y={midY + 4} fontSize={9} fill={labelColor} textAnchor="end" fontWeight="600">{labelMid}</SvgText>
          <SvgText x={pad - 6} y={botY + 4} fontSize={9} fill={labelColor} textAnchor="end" fontWeight="600">{labelBot}</SvgText>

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
                width={uw}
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
                  x1={pad} y1={goalY} x2={pad + uw} y2={goalY}
                  stroke={config.accent} strokeWidth={1.5} strokeDasharray="6 3" opacity={0.6}
                />
                <SvgText
                  x={pad + uw - 2} y={goalY - 3}
                  fontSize={8} fill={config.accent} textAnchor="end" fontWeight="600" opacity={0.8}
                >
                  {goal.toLocaleString()}
                </SvgText>
              </>
            );
          })()}

          {/* ─── Line / Area Chart ─────────────────────────────────────────── */}
          {!isBarChart && !isRangeBarChart && ( <>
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
          </> )}

          {/* ─── Range Bar Chart (1w / 1m / 3m / 6m / 1y — continuous vitals) ────────── */}
          {/* Spec: vitals_heart_rate.md §2.2 — MIN→MAX vertical bar with AVG marker */}
          {isRangeBarChart && ((): React.ReactNode => {
            // Non-comparison mode: points = regular aggregate, simple render.
            // Comparison mode:
            //   - points = regular API aggregate (same as Tổng quát tab) — used for the ALL bar in gray
            //   - allAggregate = same as points, unfiltered — ALL bar data source
            //   - perSourceForKey.points[].sources[] = per-source overlay bars (colored)
            const nonComparison = !comparisonMode;
            // In comparison mode, use per-source data for the overlay bars.
            const perSrcBuckets = comparisonMode ? (perSourceForKey?.points ?? [] as PerSourceBucketPoint[]) : [];
            const hasPerSource = !!(comparisonMode && perSourceForKey?.points?.some((pt) => pt.sources && pt.sources.length > 0));

            // ALL bar data: in comparison mode, use allAggregate (regular API data = Tổng quát).
            // In non-comparison, use points.
            const allData: ChartDataPoint[] = nonComparison
              ? (points as ChartDataPoint[])
              : (allAggregate ?? points as ChartDataPoint[]);
            const validAll = allData.filter((pt) => !pt.gap);
            if (validAll.length === 0) return null;

            return validAll.map((pt, i) => {
              const totalLen = allData.length;
              const slotW = Math.max(3, uw / Math.max(1, totalLen) - 2);
              const centerX = xForBucket(pt.bucket);
              const x = centerX - slotW / 2;

              // ALL bar data from the aggregate (Tổng quát)
              const allMin: number | null = pt.min ?? pt.avg ?? null;
              const allMax: number | null = pt.max ?? pt.avg ?? null;
              if (allMin == null || allMax == null) return null;

              const minY = calcY(allMin);
              const maxY = calcY(allMax);
              const barH = Math.max(2, minY - maxY);
              const barW = slotW * 0.85;
              const barX = x + (slotW - barW) / 2;
              const isRange = allMin !== allMax;
              const bucketDisplayTs = displayTimeForBucket(pt.bucket);
              const isSelected = selectedPoint != null &&
                Math.abs(bucketDisplayTs - selectedPoint.ts) < 3600000;

              // In comparison mode, dim the ALL bar (shown in gray, semi-transparent)
              // unless the user has focused it (focusedSource='ALL_COMBINED').
              // When a specific source is focused: only show bar if bucket's topSource matches,
              // using that source's color at full opacity. Non-matching buckets are hidden.
              // When no specific source is focused (null): show ALL bars in ghost mode (0.18 opacity).
              const allFocused = focusedSource === 'ALL_COMBINED';
              const hasFocusedSrc = focusedSource && focusedSource !== 'ALL_COMBINED';
              const topSrcKey = toSourceKey(pt.topSource ?? 'DEFAULT');
              const matchesFocused = hasFocusedSrc && topSrcKey === focusedSource;
              // In ghost mode (no focused source): all bars at 0.18 with their actual source colors.
              // In focused source mode: matching bars at 1.0, non-matching at 0.
              const allOpacity = nonComparison
                ? (isSelected ? 0.95 : 0.88)
                : (isSelected && allFocused ? 0.95 : (allFocused ? 0.88 : hasFocusedSrc ? (matchesFocused ? 1.0 : 0) : 0.18));
              // ALL bar color: use focused source color only when a specific source is selected and matches.
              // Otherwise use the bucket's actual topSource color (or gray in ALL_COMBINED mode).
              const allBarColor = hasFocusedSrc && matchesFocused
                ? resolveChartSourceColor(focusedSource)
                : (allFocused ? '#94a3b8' : (pt.topSource ? resolveChartSourceColor(pt.topSource) : config.accent));

              // Build ALL bar SeriesPoint
              const allSeriesPt: SeriesPoint = {
                ts: bucketDisplayTs,
                value: pt.avg ?? ((allMin + allMax) / 2),
                label: '',
                source: pt.topSource ?? 'ALL',
                sourceKey: toSourceKey(pt.topSource ?? 'DEFAULT'),
                unit: lang === 'vi' ? config.unitVi : config.unitEn,
                min: allMin,
                max: allMax,
                count: pt.count,
                topSource: pt.topSource ?? undefined,
                isRangeBar: true,
              };

              // Per-source overlay bar data (from perSourceForKey, aligned by bucket)
              const rawPt: PerSourceBucketPoint | null = comparisonMode ? (perSrcBuckets.find((b) => b.bucket === pt.bucket) ?? null) : null;

              return (
                <Fragment key={`rb-${i}`}>
                  {/* Vertical selection line */}
                  {isSelected && (
                    <Line
                      x1={x + slotW / 2} y1={pad}
                      x2={x + slotW / 2} y2={height - pad}
                      stroke={isDark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.12)'}
                      strokeWidth={1}
                      strokeDasharray="4 3"
                    />
                  )}

                  {/* ALL bar — always rendered.
                      In comparison mode: gray when focusedSource='ALL_COMBINED', ghost (0.18) otherwise.
                      In non-comparison mode: normal colored bar. */}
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
                          if (nonComparison) return;
                          // Keep focused source when tapping a bar; only ALL_COMBINED mode switches to ALL
                          if (!hasFocusedSrc) setFocusedSource?.('ALL_COMBINED');
                        }
                      }}
                    />
                  ) : (
                    <G>
                      <Circle
                        cx={x + slotW / 2} cy={calcY(allMax)} r={slotW * 0.5}
                        fill="transparent"
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                          if (isSelected) {
                            onSelectPoint(null);
                          } else {
                            onSelectPoint(allSeriesPt);
                            if (nonComparison) return;
                            if (!hasFocusedSrc) setFocusedSource?.('ALL_COMBINED');
                          }
                        }}
                      />
                      <Circle
                        cx={x + slotW / 2}
                        cy={calcY(allMax)}
                        r={Math.max(2, Math.min(slotW * 0.22, 4))}
                        fill={allBarColor}
                        opacity={allOpacity}
                      />
                    </G>
                  )}

                  {/* Per-source overlay bars — comparison mode only.
                      Sort so focused source is rendered LAST (on top = click priority).
                      When focusedSource=null, render in natural order. */}
                  {hasPerSource && rawPt?.sources
                    ? ((): React.ReactNode => {
                        const srcs = [...rawPt.sources];
                        // Put the focused source last so it renders on top (tap priority)
                        srcs.sort((a, b) => {
                          const normA = toSourceKey(a.source);
                          const normB = toSourceKey(b.source);
                          if (focusedSource === normA && focusedSource !== normB) return 1;
                          if (focusedSource === normB && focusedSource !== normA) return -1;
                          return 0;
                        });
                        return srcs.map((src: PerSourceDataPoint, si: number) => {
                          const sMin = src.min ?? src.avg;
                          const sMax = src.max ?? src.avg;
                          if (sMin == null || sMax == null) return null;
                          const sMinY = calcY(sMin);
                          const sMaxY = calcY(sMax);
                          const sBarH = Math.max(2, sMinY - sMaxY);
                          const normalizedSrc = toSourceKey(src.source);
                          const isFocusedSource = focusedSource === normalizedSrc;
                          const sBarW = slotW * (isFocusedSource ? 0.86 : 0.52);
                          const sBarX = x + (slotW - sBarW) / 2;
                          const sColor = resolveChartSourceColor(normalizedSrc);
                          let opacity = isFocusedSource ? 1 : 0.82;
                          if (focusedSource === 'ALL_COMBINED') {
                            opacity = 0.22;
                          } else if (focusedSource !== null && focusedSource !== normalizedSrc) {
                            opacity = 0.12;
                          }
                          const isSrcSelected = selectedPoint != null &&
                            selectedPoint.source === normalizedSrc &&
                            Math.abs(bucketDisplayTs - selectedPoint.ts) < 3600000;
                          const srcPt: SeriesPoint = {
                            ts: bucketDisplayTs,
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
                            <Fragment key={`src-${src.source}-${si}`}>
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
                                      setFocusedSource?.(normalizedSrc);
                                    }
                                  }}
                                />
                              ) : (
                                <G>
                                  <Circle
                                    cx={x + slotW / 2} cy={sMinY} r={slotW * 0.5}
                                    fill="transparent"
                                    onPress={() => {
                                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                      if (isSrcSelected) {
                                        onSelectPoint(null);
                                      } else {
                                        onSelectPoint(srcPt);
                                        setFocusedSource?.(normalizedSrc);
                                      }
                                    }}
                                  />
                                  <Circle
                                    cx={x + slotW / 2}
                                    cy={sMinY}
                                    r={isFocusedSource ? 5.5 : 3.5}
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
          {isBarChart && points.map((pt, i) => {
            if (pt.gap || pt.avg == null) return null;
            const totalLen = points.length;
            const slotW = Math.max(2, uw / Math.max(1, totalLen) - 2);
            const x = xForBucket(pt.bucket) - slotW / 2;
            const barH = Math.max(1, ((pt.avg - yLo) / ySpan) * (height - pad * 2));
            const barY = pad + (height - pad * 2) - barH;
            const barColor = pt.topSource ? resolveChartSourceColor(pt.topSource) : config.accent;
            return (
              <Fragment key={i}>
                <Rect x={x} y={barY} width={slotW} height={barH} fill={barColor} opacity={0.8} rx={3} />
              </Fragment>
            );
          })}

          {/* Dots */}
          {/* ─── Blood Pressure Range Chart ───────────────────────────────── */}
          {isRangeChart && points.map((pt, i) => {
            if (pt.avg == null && pt.secondary_avg == null) return null;
            const x = xForBucket(pt.bucket);
            const sysY = pt.avg != null ? calcY(pt.avg) : null;
            const diaY = pt.secondary_avg != null ? calcY(pt.secondary_avg) : null;
            const srcColor = pt.topSource ? resolveChartSourceColor(pt.topSource) : config.accent;
            const bucketDisplayTs = displayTimeForBucket(pt.bucket);
            const isSelected = selectedPoint && bucketDisplayTs === selectedPoint.ts;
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
                        ts: bucketDisplayTs,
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
                        ts: bucketDisplayTs,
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

          {/* ─── Line Chart Dots ─────────────────────────────────────────── */}
          {!isBarChart && !isRangeChart && !isRangeBarChart && dots.map((dot) => {
            const pt = points[dot.i];
            if (!pt) return null;
            const ptSrc = pt.topSource ?? 'DEFAULT';
            const ptSrcKey = toSourceKey(ptSrc);
            const isSrcMatch = sourceFilter === 'ALL' || ptSrcKey === sourceFilter;
            const srcColor = pt.topSource ? resolveChartSourceColor(pt.topSource) : config.accent;
            const isSelected = selectedPoint && new Date(pt.bucket).getTime() === selectedPoint.ts;
            const isNearby = Math.abs(dot.i - selectedIdx) <= 2;
            const showDot = (isSelected || validPoints.length <= 50 || isNearby) && isSrcMatch;
            if (!showDot) return null;
            const r = isSelected ? 7 : 4;
            const opacity = isSelected ? 1 : (validPoints.length <= 50 ? 0.92 : isNearby ? 0.7 : 0);
            return (
              <Fragment key={dot.i}>
                {isSelected && <Circle cx={dot.x} cy={dot.y} r={14} fill={srcColor} opacity={0.15} />}
                <Circle
                  cx={dot.x} cy={dot.y} r={r}
                  fill={srcColor}
                  stroke="#fff" strokeWidth={isSelected ? 2.5 : 1.5}
                  opacity={opacity}
                  onPress={() => {
                    if (pt.avg != null) {
                      onSelectPoint({
                        ts: new Date(pt.bucket).getTime(),
                        value: pt.avg,
                        label: '',
                        source: pt.topSource ?? '?',
                        sourceKey: ptSrcKey,
                        unit: config.unitVi,
                        secondary: undefined,
                      });
                    }
                  }}
                />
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
          const srcInfo = SOURCE_CONFIG[selectedPoint.sourceKey] ?? SOURCE_CONFIG.DEFAULT;

          if (isRange) {
            // Range bar: find the bucket index and compute bar x position
            const barX = xForTime(selectedPoint.ts);
            const tooltipX = Math.max(8, Math.min(barX - 80, width - 170));

            const dateStr = new Date(selectedPoint.ts).toLocaleDateString('vi-VN', {
              weekday: 'short', day: '2-digit', month: 'short',
            });
            const hasRange = selectedPoint.min != null && selectedPoint.max != null &&
              selectedPoint.min !== selectedPoint.max;

            return (
              <View style={[styles.tooltip, { left: tooltipX, top: 4, minWidth: 160 }]}>
                {/* Date header */}
                <Text style={[styles.tooltipTime, { marginBottom: 4 }]}>{dateStr}</Text>
                {/* Main value */}
                <Text style={[styles.tooltipValue, { color: srcColor, fontSize: 16 }]}>
                  {selectedPoint.value.toFixed(1)} {selectedPoint.unit}
                </Text>
                {/* Range */}
                {hasRange ? (
                  <Text style={[styles.tooltipRange, { color: isDark ? '#64748b' : '#94a3af' }]}>
                    {lang === 'vi'
                      ? `Min: ${selectedPoint.min!.toFixed(0)} · Max: ${selectedPoint.max!.toFixed(0)}`
                      : `Min: ${selectedPoint.min!.toFixed(0)} · Max: ${selectedPoint.max!.toFixed(0)}`}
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

          // Line/area chart tooltip (existing behavior)
          const idx = validPoints.findIndex((p) => new Date(p.bucket).getTime() === selectedPoint.ts);
          const dot = dots[idx];
          if (!dot) return null;
          const tooltipX = Math.max(8, Math.min(dot.x - 72, width - 160));
          return (
            <View style={[styles.tooltip, { left: tooltipX, top: Math.max(0, dot.y - 95) }]}>
              <Text style={[styles.tooltipValue, { color: srcColor }]}>
                {formatValue(config.key, selectedPoint.value, secondaryAsString(selectedPoint.secondary) ?? null, config, lang)}
              </Text>
              <Text style={styles.tooltipTime}>
                {formatDate(selectedPoint.ts, lang)} · {formatTime(selectedPoint.ts, lang)}
              </Text>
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
  const srcInfo = payload ? SOURCE_CONFIG[resolveSourceKey(payload)] ?? SOURCE_CONFIG.DEFAULT : null;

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
              <View style={[styles.srcDotSm, { backgroundColor: SOURCE_CONFIG.MANUAL_ENTRY.color }]} />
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

  return (
    <View style={styles.statsRow}>
      {pills.map((p) => (
        <View key={p.label} style={[styles.statPill, { backgroundColor: isDark ? '#172033' : '#ffffff', borderColor: isDark ? '#27344a' : '#e2e8f0' }]}>
          <Text style={[styles.statLabel, { color: isDark ? '#475569' : '#94a3af' }]}>{p.label}</Text>
          <Text style={[styles.statValue, { color: p.color }]}>
            {formatValue(config.key, p.value, null, config, lang)}
          </Text>
        </View>
      ))}
    </View>
  );
}

// ─── Source Legend ────────────────────────────────────────────────────────────

function SourceLegend({ sources, lang }: { sources: string[]; lang: 'vi' | 'en' }) {
  const isDark = useColorScheme() === 'dark';
  const unique = [...new Set(sources)];
  if (unique.length <= 1) return null;
  return (
    <View style={styles.legendRow}>
      {unique.map((key) => {
        const src = SOURCE_CONFIG[key] ?? SOURCE_CONFIG.DEFAULT;
        return (
          <View key={key} style={styles.legendItem}>
            <View style={[styles.srcDotSm, { backgroundColor: src.color }]} />
            <Text style={[styles.legendText, { color: isDark ? '#64748b' : '#64748b' }]}>
              {lang === 'vi' ? src.labelVi : src.labelEn}
            </Text>
          </View>
        );
      })}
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
  const { isLoading: authLoading, isLoggedIn, user } = useAuth();
  const { networkStatus, forceSync } = useSyncHub();
  const params = useLocalSearchParams<{ metricKey?: string }>();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const lang: 'vi' | 'en' = language === 'vi' ? 'vi' : 'en';

  const store = useMemo(() => new SqlitePayloadStore(), []);
  const engine = useMemo(() => {
    // LocalResolutionEngine is a singleton, init is idempotent
    void getLocalResolutionEngine().catch((e) => {
      console.warn('[VitalsScreen] LocalResolutionEngine init failed:', e);
    });
    return null; // engine accessed via getLocalResolutionEngine() async
  }, []);
  const routeMetricKey = typeof params.metricKey === 'string' ? params.metricKey : 'HEART_RATE';
  const selectedKey = METRICS.some((m) => m.key === routeMetricKey)
    ? (routeMetricKey as MetricKey)
    : 'HEART_RATE';

  const [range, setRange] = useState<MetricRange>('1w');
  const [periodOffset, setPeriodOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<number | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [editingPoint, setEditingPoint] = useState<SeriesPoint | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<SeriesPoint | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');

  const [latestByKey, setLatestByKey] = useState<Partial<Record<MetricKey, BoraclePayload | null>>>({});
  const [seriesByKey, setSeriesByKey] = useState<Partial<Record<MetricKey, SeriesPoint[]>>>({});
  // BE raw series points for history display (separate from SQLite seriesByKey)
  const [apiRawSeriesByKey, setApiRawSeriesByKey] = useState<Partial<Record<MetricKey, SeriesPoint[]>>>({});
  // API-sourced processed chart data. All ranges try API first when online.
  const [apiSeriesByKey, setApiSeriesByKey] = useState<Partial<Record<MetricKey, ChartSeriesResponse | null>>>({});
  // SQLite aggregated chart data (Hôm nay 1d / Tuần 1w) — live/offline fallback.
  const [localAggByKey, setLocalAggByKey] = useState<Partial<Record<MetricKey, ChartDataPoint[]>>>({});
  // Raw history points filtered by current range window + source filter.
  // Loaded alongside chart data so history always matches the chart's time range.
  const [historyData, setHistoryData] = useState<SeriesPoint[]>([]);
  const [apiLoading, setApiLoading] = useState(false);
  const [localAggLoading, setLocalAggLoading] = useState(false);
  const [localAggError, setLocalAggError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  // Dev mode: force all ranges through SQLite (Local BE) instead of backend API.
  // Polled via focus effect so toggle in DeveloperModeSection takes effect immediately.
  const [devForceSQLite, setDevForceSQLite] = useState(false);
  const [devOverlay, setDevOverlay] = useState(false);
  const [devGaps, setDevGaps] = useState(false);
  const [devVerbose, setDevVerbose] = useState(false);
  const [devSimError, setDevSimError] = useState(false);

  // Poll devSettings every 1s so toggles in DeveloperModeSection take effect without navigating
  useEffect(() => {
    const id = setInterval(() => {
      setDevForceSQLite(devSettings.forceSQLiteMode);
      setDevOverlay(devSettings.showResolutionOverlay);
      setDevGaps(devSettings.showGapMarkers);
      setDevVerbose(devSettings.verboseResolution);
      setDevSimError(devSettings.simulateApiError);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Clear local SQLite caches when dev dataVersion changes (e.g. after seed/clear/reset)
  useEffect(() => {
    let lastVersion = dataVersion;
    const clearId = setInterval(() => {
      if (dataVersion !== lastVersion) {
        lastVersion = dataVersion;
        setLocalAggByKey({});
        setLocalPerSourceCache({});
        setPerSourceCache({});
      }
    }, 500);
    return () => clearInterval(clearId);
  }, []);
  // Tracks whether loadApiChart() has resolved for the current range/offset.
  // false = haven't tried yet OR range changed, so we show shimmer instead of chart.
  const [apiResolved, setApiResolved] = useState(false);

  // ─── Per-Source / Comparison Mode State ─────────────────────────────────────
  // Comparison Mode: X-Ray / So sánh thiết bị — overlay multiple sources
  // on the same chart using the /by-source endpoint from the backend.
  const [comparisonMode, setComparisonMode] = useState(false);
  const [perSourceCache, setPerSourceCache] = useState<Partial<Record<MetricKey, ChartSeriesPerSourceResponse | null>>>({});
  // Per-source data from SQLite (Local BE) — used when devForceSQLite is ON
  const [localPerSourceCache, setLocalPerSourceCache] = useState<Partial<Record<MetricKey, PerSourceBucketPoint[] | null>>>({});
  const [perSourceLoading, setPerSourceLoading] = useState(false);
  // focusedSource: when user taps a source legend, highlight only that source
  const [focusedSource, setFocusedSource] = useState<string | null>(null);

  const chartW = Math.min(SCREEN_W - 64, 480);
  const chartH = 280;

  const config = METRICS.find((m) => m.key === selectedKey) ?? METRICS[0];
  const series = useMemo(() => seriesByKey[selectedKey] ?? [], [selectedKey, seriesByKey]);
  const latest = latestByKey[selectedKey] ?? null;
  const effectiveSourceFilter = comparisonMode && focusedSource && focusedSource !== 'ALL_COMBINED'
    ? focusedSource
    : sourceFilter;

  const load = useCallback(
    async (silent = false) => {
      if (!silent) { setError(null); setLoading(true); }
      if (authLoading) {
        return;
      }
      try {
        await store.init();
        const { since, until } = windowForRange(range, periodOffset);

        const keys = METRICS.map((m) => m.key);
        // Fetch BE latest and SQLite in parallel
        const [latestResults, seriesResults, beLatest, syncedAt] = await Promise.all([
          Promise.all(keys.map((k) => store.latestByMetric(k as any))),
          Promise.all(keys.map((k) => store.recentByMetric(k as any, ['6m', '1y'].includes(range) ? 300 : 120, since))),
          isLoggedIn && user?.token ? fetchLatestMetrics(keys) : Promise.resolve({} as MetricLatestMap),
          store.latestPayloadTimestamp(),
        ]);

        const newLatest: Partial<Record<MetricKey, BoraclePayload | null>> = {};
        const newSeries: Partial<Record<MetricKey, SeriesPoint[]>> = {};

        keys.forEach((k, i) => {
          const sqlite = latestResults[i];
          const be = beLatest[k] ?? null;

          // Merge BE vs SQLite: BE wins if strictly newer
          if (be && sqlite) {
            const beTs = getLatestTimestamp(be);
            newLatest[k] = beTs != null && beTs > sqlite.timestamp ? buildFromLatest(be) : sqlite;
          } else if (be) {
            newLatest[k] = buildFromLatest(be);
          } else {
            newLatest[k] = sqlite;
          }

          const sorted = sortAsc(
            seriesResults[i]
              .filter((p) => p.timestamp < until)
              .map((p) => {
                const ex = getMetricValue(k, p);
                if (ex.value == null) return null;
                const srcKey = resolveSourceKey(p);
                const secondaryValues = p.payload?.secondary_values as Record<string, unknown> | undefined;
                return {
                  ts: p.timestamp,
                  value: ex.value,
                  source: p.device_name ?? p.device_id ?? '?',
                  sourceKey: srcKey,
                  unit: p.unit ?? '',
                  secondary: ex.secondary ?? undefined,
                  note: typeof secondaryValues?.note === 'string' ? secondaryValues.note : undefined,
                  dbId: (p as any).db_id,
                  idempotencyKey: (p as any).idempotency_key,
                } as SeriesPoint;
              })
              .filter(Boolean) as SeriesPoint[],
            (p) => p.ts
          );
          newSeries[k] = sorted;
        });

        if (!newLatest.BODY_MASS_INDEX) {
          newLatest.BODY_MASS_INDEX = buildDerivedBmiPayload(
            newLatest.WEIGHT ?? null,
            newLatest.HEIGHT ?? null
          );
        }

        if (!newLatest.BLOOD_PRESSURE) {
          newLatest.BLOOD_PRESSURE = buildDerivedBloodPressurePayload(
            newLatest.BLOOD_PRESSURE_SYSTOLIC ?? null,
            newLatest.BLOOD_PRESSURE_DIASTOLIC ?? null
          );
        }

        if ((newSeries.BODY_MASS_INDEX?.length ?? 0) === 0) {
          const latestHeight = getNumericPayloadValue(newLatest.HEIGHT ?? null);
          if (latestHeight != null) {
            newSeries.BODY_MASS_INDEX = (newSeries.WEIGHT ?? [])
              .map((point) => {
                const bmi = calculateBmi(point.value, latestHeight);
                if (bmi == null) return null;
                return {
                  ts: point.ts,
                  value: bmi,
                  label: 'BODY_MASS_INDEX',
                  source: 'DERIVED',
                  sourceKey: 'DERIVED',
                  unit: 'raw',
                  secondary: undefined,
                  note: lang === 'vi' ? 'Suy ra từ cân nặng và chiều cao' : 'Derived from weight and height',
                } as SeriesPoint;
              })
              .filter(Boolean) as SeriesPoint[];
          }
        }

        setLatestByKey(newLatest);
        setSeriesByKey(newSeries);
        setLastSynced(syncedAt);
      } catch (e) {
        setError(e instanceof Error ? e.message : lang === 'vi' ? 'Không tải được dữ liệu' : 'Failed to load');
      } finally {
        setLoading(false);
      }
    },
    [authLoading, isLoggedIn, range, periodOffset, store, lang, user?.token]
  );

  // Load processed chart data from backend API for every range.
  // For 1d/1w, SQLite still stays available as the live/offline fallback.
  // When devSettings.forceSQLiteMode is ON, skip backend and rely on SQLite for ALL ranges.
  const loadApiChart = useCallback(
    async (silent = false) => {
      if (authLoading) {
        return;
      }
      if (networkStatus === 'offline' || devForceSQLite || devSimError) {
        setApiSeriesByKey({});
        setApiError(devForceSQLite ? '(SQLite Mode — API bypassed)' : devSimError ? '(Simulated error)' : null);
        setApiResolved(true);
        setApiLoading(false);
        return;
      }

      if (!isLoggedIn || !user?.token) {
        setApiSeriesByKey({});
        setApiError(null);
        setApiResolved(true);
        setApiLoading(false);
        return;
      }

      if (!silent) setApiLoading(true);
      try {
        const { since, until } = windowForRange(range, periodOffset);
        const granularity = granularityForRange(range);
        console.log(`[loadApiChart] ${range} window: ${formatLocalISO(new Date(since))} -> ${formatLocalISO(new Date(until))}, granularity=${granularity}`);

        // Batch fetch all metric keys for efficiency
        const seriesResp = await fetchBatchChartSeries(
          METRICS.map((m) => m.key),
          since,
          until,
          granularity,
        );

        const newApiSeries: Partial<Record<MetricKey, ChartSeriesResponse | null>> = {};
        for (const resp of seriesResp) {
          const appKey = fromBackendMetricKey(resp.metricKey);
          if (appKey) {
            newApiSeries[appKey] = resp;
          }
        }
        const systolic = newApiSeries.BLOOD_PRESSURE_SYSTOLIC;
        const diastolic = newApiSeries.BLOOD_PRESSURE_DIASTOLIC;
        if (systolic?.points || diastolic?.points) {
          const diaByBucket = new Map(
            (diastolic?.points ?? []).map((point) => [point.bucket, point]),
          );
          const buckets = new Set([
            ...(systolic?.points ?? []).map((point) => point.bucket),
            ...(diastolic?.points ?? []).map((point) => point.bucket),
          ]);
          const points = Array.from(buckets)
            .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
            .map((bucket) => {
              const sys = systolic?.points.find((point) => point.bucket === bucket);
              const dia = diaByBucket.get(bucket);
              return {
                bucket,
                avg: sys?.avg ?? null,
                min: sys?.min ?? null,
                max: sys?.max ?? null,
                count: (sys?.count ?? 0) + (dia?.count ?? 0),
                topSource: sys?.topSource ?? dia?.topSource ?? null,
                topQuality: sys?.topQuality ?? dia?.topQuality ?? null,
                gap: (sys?.avg == null) && (dia?.avg == null),
                secondary_avg: dia?.avg ?? null,
              };
            });
          newApiSeries.BLOOD_PRESSURE = {
            ...(systolic ?? diastolic!),
            metricKey: 'blood_pressure',
            totalRawPoints: (systolic?.totalRawPoints ?? 0) + (diastolic?.totalRawPoints ?? 0),
            points,
          };
        }
        setApiSeriesByKey(newApiSeries);
        setApiError(null);
        setApiResolved(true);

        // Also populate raw series points from BE response so history section has data (separate from SQLite seriesByKey)
        const newSeries: Partial<Record<MetricKey, SeriesPoint[]>> = {};
        for (const [key, resp] of Object.entries(newApiSeries)) {
          if (resp?.points) {
            newSeries[key as MetricKey] = resp.points
              .filter((pt) => !pt.gap && pt.avg != null)
              .map((pt) => ({
                ts: new Date(pt.bucket).getTime(),
                value: pt.avg,
                label: '',
                source: pt.topSource ?? 'BACKEND',
                sourceKey: toSourceKey(pt.topSource ?? 'BACKEND'),
                unit: lang === 'vi' ? config.unitVi : config.unitEn,
                secondary: undefined,
                note: undefined,
                dbId: undefined,
              } as SeriesPoint));
          }
        }
        if (Object.keys(newSeries).length > 0) {
          setApiRawSeriesByKey((prev) => ({ ...prev, ...newSeries }));
        }

        const nonEmpty = Object.entries(newApiSeries).filter(([, v]) => v?.points && v.points.length > 0).length;
        console.log(`[loadApiChart] ${range} loaded: ${nonEmpty}/${Object.keys(newApiSeries).length} metrics have data, first key=${Object.keys(newApiSeries)[0] ?? 'none'}`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : lang === 'vi' ? 'Không tải được dữ liệu từ server' : 'Failed to load chart data from server';
        setApiError(msg + (devForceSQLite ? ' [SQLite Mode]' : ''));
        setApiResolved(true);
        console.warn('[loadApiChart] Failed to fetch from backend:', msg, e);
      } finally {
        if (!silent) setApiLoading(false);
      }
    },
    [authLoading, isLoggedIn, range, periodOffset, networkStatus, lang, devForceSQLite, devSimError, load, sourceFilter, user?.token]
  );

  // SQLite GROUP BY aggregation for 1d (hourly) and 1w (daily) charts.
  // Per spec: SQL GROUP BY + AVG() ép nén data trực tiếp trong query.
  // Real-time, xem offline được — server không cần.
  //
  // Resolution Pipeline (mirrors BoraclePlatform Spring Boot BE):
  //  1. Load raw points from payloads table
  //  2. Apply physiological plausibility noise filter (HR 25-250, SpO2 70-100, etc.)
  //  3. Group by 30-second conflict windows
  //  4. Apply 5-rule resolution policy (CriticalOverride → SourcePriority →
  //     DataQuality → AntiSpike → Recency)
  //  5. Store resolved points in local_resolved_points table
  //  6. Aggregate from resolved table (matching BE aggregate queries)
  const loadLocalAggregatedChart = useCallback(
    async (silent = false) => {
      // Always run for 1d/1w. For other ranges, only when devForceSQLite is enabled.
      const isSQLiteRange = ['1d', '1w'].includes(range) || devForceSQLite;
      if (!isSQLiteRange) return;
      if (!silent) setLocalAggLoading(true);
      try {
        const resolutionEngine = await getLocalResolutionEngine();
        const { since, until } = windowForRange(range, periodOffset);

        const keys = METRICS.map((m) => m.key);

        // Resolve and aggregate each metric through the Local BE pipeline
        const resolvedResults = await Promise.all(
          keys.map(async (k): Promise<{ key: string; rows: import('@/shared/storage/LocalResolutionEngine').ResolvedAggregationRow[] }> => {
            const resolved = await resolutionEngine.resolveForMetric(k, since, until, true);

            if (resolved.length === 0) {
              return { key: k, rows: [] };
            }

            // Read aggregates from the resolved table
            const rows = range === '1d'
              ? await resolutionEngine.aggregateResolvedByHour(k, since, until)
              : await resolutionEngine.aggregateResolvedByDay(k, since, until);

            if (devVerbose) {
              console.log(`[Local BE] ${k}: ${resolved.length} resolved, ${rows.length} buckets`);
            }

            return { key: k, rows };
          })
        );

        const newLocalAgg: Partial<Record<MetricKey, ChartDataPoint[]>> = {};
        for (const { key, rows } of resolvedResults) {
          const filled = resolutionEngine.fillGaps(
            rows.map((r) => ({
              bucket: r.bucket,
              avg: r.avg,
              min: r.min,
              max: r.max,
              count: r.count,
              topSource: r.topSource,
              secondary_avg: r.secondary_avg,
            })),
            range === '1d' ? 'HOURLY' : 'DAILY',
            since,
            until,
          );

          newLocalAgg[key as MetricKey] = filled.map((r) => ({
            bucket: new Date(r.bucket).toISOString(),
            avg: r.avg,
            min: r.min,
            max: r.max,
            count: r.count,
            topSource: r.topSource,
            topQuality: null,
            gap: r.avg === null && r.count === 0,
            secondary_avg: r.secondary_avg ?? null,
          }));
        }

        // Re-derive BLOOD_PRESSURE from systolic + diastolic if needed
        const systolic = newLocalAgg.BLOOD_PRESSURE_SYSTOLIC;
        const diastolic = newLocalAgg.BLOOD_PRESSURE_DIASTOLIC;
        const combinedHasRealData = newLocalAgg.BLOOD_PRESSURE?.some((point) => !point.gap && point.avg != null);
        if (!combinedHasRealData && (systolic || diastolic)) {
          const diaByBucket = new Map((diastolic ?? []).map((point) => [point.bucket, point]));
          const buckets = new Set([
            ...(systolic ?? []).map((point) => point.bucket),
            ...(diastolic ?? []).map((point) => point.bucket),
          ]);
          newLocalAgg.BLOOD_PRESSURE = Array.from(buckets)
            .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
            .map((bucket) => {
              const sys = systolic?.find((point) => point.bucket === bucket);
              const dia = diaByBucket.get(bucket);
              return {
                bucket,
                avg: sys?.avg ?? null,
                min: sys?.min ?? null,
                max: sys?.max ?? null,
                count: (sys?.count ?? 0) + (dia?.count ?? 0),
                topSource: sys?.topSource ?? dia?.topSource ?? null,
                topQuality: null,
                gap: (sys?.avg == null) && (dia?.avg == null),
                secondary_avg: dia?.avg ?? null,
              };
            });
        }
        setLocalAggByKey(newLocalAgg);

        // Also load per-source data from SQLite. In SQLite mode, overview can
        // derive the aggregate from this when the resolved aggregate is empty.
        if (comparisonMode || devForceSQLite) {
          const engine = await getLocalResolutionEngine();
          const perSourceRows = range === '1d'
            ? await engine.aggregatePerSourceByHour(selectedKey, since, until)
            : await engine.aggregatePerSourceByDay(selectedKey, since, until);

          // Fill gaps and map to PerSourceBucketPoint
          const filledBuckets = engine.fillGaps(
            perSourceRows.map((r) => ({
              bucket: r.bucket,
              avg: r.sources.length > 0 ? r.sources.reduce((s, src) => s + (src.avg ?? 0), 0) / r.sources.length : null,
              min: r.sources.length > 0 ? Math.min(...r.sources.map((s) => s.min ?? 0)) : null,
              max: r.sources.length > 0 ? Math.max(...r.sources.map((s) => s.max ?? 0)) : null,
              count: r.sources.reduce((s, src) => s + src.count, 0),
              topSource: r.sources.length > 0 ? (r.sources[0].source ?? 'UNKNOWN') : 'UNKNOWN',
            })),
            range === '1d' ? 'HOURLY' : 'DAILY',
            since,
            until,
          );

          const localPerSourcePoints: PerSourceBucketPoint[] = filledBuckets.map((r) => {
            const bucketRows = perSourceRows.filter((pr) => pr.bucket === r.bucket);
            return {
              bucket: new Date(r.bucket).toISOString(),
              avg: r.avg,
              min: r.min,
              max: r.max,
              count: r.count,
              topSource: r.topSource,
              topQuality: null,
              gap: r.avg === null,
              sources: bucketRows.flatMap((br) =>
                br.sources.map((s) => ({
                  source: s.source,
                  avg: s.avg,
                  min: s.min,
                  max: s.max,
                  count: s.count,
                  quality: s.quality,
                  confidenceScore: null as number | null,
                }))
              ),
            };
          });
          setLocalPerSourceCache((prev) => ({ ...prev, [selectedKey]: localPerSourcePoints }));
        }

        // Also load raw history points for this window + source filter
        const histLimit = ['6m', '1y'].includes(range) ? 300 : 120;
        const rawPoints = await store.recentByMetric(selectedKey as any, histLimit, since, until);
        const sorted = sortAsc(
          rawPoints
            .map((p) => {
              const ex = p.payload as Record<string, unknown>;
              const val = typeof ex.value === 'number' ? ex.value : null;
              if (val == null) return null;
              const srcKey = resolveSourceKey({ device_id: p.device_id, device_name: p.device_name });
              if (effectiveSourceFilter !== 'ALL' && srcKey !== effectiveSourceFilter) return null;
              return {
                ts: p.timestamp,
                value: val,
                label: '',
                source: srcKey,
                sourceKey: srcKey,
                unit: p.unit ?? '',
                secondary: ex.secondary as number | undefined,
                note: typeof (ex as Record<string, unknown>).note === 'string' ? ((ex as Record<string, unknown>).note as string) : undefined,
                dbId: (p as any).db_id,
                idempotencyKey: (p as any).idempotency_key,
              } as SeriesPoint;
            })
            .filter(Boolean) as SeriesPoint[],
          (p) => p.ts
        );
        setHistoryData(sorted);
      } catch (e) {
        console.warn('[loadLocalAggregatedChart] Local BE resolution failed, falling back to raw aggregation:', e);
        // Graceful fallback: if resolution engine fails, fall back to raw SQL aggregation
        try {
          await store.init();
          const { since, until } = windowForRange(range, periodOffset);
          const aggFn = range === '1d' ? store.aggregateByHour.bind(store) : store.aggregateByDay.bind(store);
          const keys = METRICS.map((m) => m.key);
          const results = await Promise.all(keys.map((k) => aggFn(k as any, since, until)));
          const fallbackAgg: Partial<Record<MetricKey, ChartDataPoint[]>> = {};
          keys.forEach((k, i) => {
            const rows = results[i];
            const mappedRows = rows.map((r) => ({
              bucket: new Date(r.bucket).toISOString(),
              avg: r.avg,
              min: r.min,
              max: r.max,
              count: r.count,
              topSource: r.topSource,
              topQuality: null,
              gap: false,
              secondary_avg: r.secondary_avg ?? null,
            }));
            fallbackAgg[k] = fillChartGaps(mappedRows, bucketForRange(range), since, until);
          });
          setLocalAggByKey(fallbackAgg);
        } catch (fallbackErr) {
          console.error('[loadLocalAggregatedChart] Even fallback raw aggregation failed:', fallbackErr);
        }
      } finally {
        if (!silent) setLocalAggLoading(false);
      }
    },
    [range, periodOffset, store, devForceSQLite, selectedKey, comparisonMode, effectiveSourceFilter]
  );

  // ─── Load Per-Source Chart Data (for Comparison / X-Ray Mode) ─────────────────
  // Calls GET /storage/users/me/chart/{metricKey}/by-source
  // Returns per-source breakdown per bucket for Range Bar overlay rendering.
  const loadPerSourceChart = useCallback(
    async (silent = false) => {
      // Available for all chart ranges when comparison mode is on.
      if (!['1d', '1w', '1m', '3m', '6m', '1y'].includes(range)) return;
      if (!comparisonMode) return; // only load when comparison mode is on
      if (authLoading || !isLoggedIn || !user?.token) return;
      if (networkStatus === 'offline') {
        setPerSourceLoading(false);
        return;
      }

      if (!silent) setPerSourceLoading(true);
      try {
        const { since, until } = windowForRange(range, periodOffset);
        const granularity = granularityForRange(range);

        const resp = selectedKey === 'BLOOD_PRESSURE'
          ? await (async (): Promise<ChartSeriesPerSourceResponse> => {
              const [sysResp, diaResp] = await Promise.all([
                fetchChartSeriesPerSource('BLOOD_PRESSURE_SYSTOLIC', since, until, granularity),
                fetchChartSeriesPerSource('BLOOD_PRESSURE_DIASTOLIC', since, until, granularity),
              ]);
              const diaByBucket = new Map((diaResp.points ?? []).map((point) => [point.bucket, point]));
              const buckets = new Set([
                ...(sysResp.points ?? []).map((point) => point.bucket),
                ...(diaResp.points ?? []).map((point) => point.bucket),
              ]);
              const points: PerSourceBucketPoint[] = Array.from(buckets)
                .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
                .map((bucket) => {
                  const sys = sysResp.points.find((point) => point.bucket === bucket);
                  const dia = diaByBucket.get(bucket);
                  const diaSourcesByKey = new Map(
                    (dia?.sources ?? []).map((source) => [toSourceKey(source.source), source])
                  );
                  const sourceKeys = new Set([
                    ...(sys?.sources ?? []).map((source) => toSourceKey(source.source)),
                    ...(dia?.sources ?? []).map((source) => toSourceKey(source.source)),
                  ]);
                  const sources: PerSourceDataPoint[] = Array.from(sourceKeys).map((sourceKey) => {
                    const sysSource = (sys?.sources ?? []).find((source) => toSourceKey(source.source) === sourceKey);
                    const diaSource = diaSourcesByKey.get(sourceKey);
                    return {
                      source: sysSource?.source ?? diaSource?.source ?? sourceKey,
                      avg: sysSource?.avg ?? null,
                      min: sysSource?.min ?? null,
                      max: sysSource?.max ?? null,
                      count: (sysSource?.count ?? 0) + (diaSource?.count ?? 0),
                      quality: sysSource?.quality ?? diaSource?.quality ?? null,
                      confidenceScore: sysSource?.confidenceScore ?? diaSource?.confidenceScore ?? null,
                      secondary_avg: diaSource?.avg ?? null,
                    };
                  });
                  return {
                    bucket,
                    avg: sys?.avg ?? null,
                    min: sys?.min ?? null,
                    max: sys?.max ?? null,
                    count: (sys?.count ?? 0) + (dia?.count ?? 0),
                    topSource: sys?.topSource ?? dia?.topSource ?? null,
                    topQuality: sys?.topQuality ?? dia?.topQuality ?? null,
                    gap: (sys?.avg == null) && (dia?.avg == null),
                    secondary_avg: dia?.avg ?? null,
                    sources: sources.length > 0 ? sources : null,
                  };
                });
              return {
                ...sysResp,
                metricKey: 'blood_pressure',
                totalRawPoints: (sysResp.totalRawPoints ?? 0) + (diaResp.totalRawPoints ?? 0),
                points,
              };
            })()
          : await fetchChartSeriesPerSource(
              selectedKey,
              since,
              until,
              granularity,
            );

        setPerSourceCache((prev) => ({
          ...prev,
          [selectedKey]: resp,
        }));
        console.log(`[loadPerSourceChart] ${range} loaded: ${resp.points?.length ?? 0} buckets, has per-source: ${resp.points?.some((p) => p.sources && p.sources.length > 0) ?? false}`);
      } catch (e) {
        console.warn('[loadPerSourceChart] Failed to fetch per-source data:', e);
      } finally {
        if (!silent) setPerSourceLoading(false);
      }
    },
    [authLoading, isLoggedIn, range, periodOffset, selectedKey, comparisonMode, networkStatus, user?.token]
  );

  const loadHistoryData = useCallback(
    async () => {
      try {
        await store.init();
        const { since, until } = windowForRange(range, periodOffset);
        const histLimit = ['6m', '1y'].includes(range) ? 300 : 120;
        const rawPoints = await store.recentByMetric(selectedKey as any, histLimit, since, until);
        const sorted = sortAsc(
          rawPoints
            .map((p) => {
              const ex = getMetricValue(selectedKey, p);
              if (ex.value == null) return null;
              const srcKey = resolveSourceKey({ device_id: p.device_id, device_name: p.device_name });
              if (effectiveSourceFilter !== 'ALL' && srcKey !== effectiveSourceFilter) return null;
              const secondaryValues = p.payload?.secondary_values as Record<string, unknown> | undefined;
              return {
                ts: p.timestamp,
                value: ex.value,
                label: '',
                source: srcKey,
                sourceKey: srcKey,
                unit: p.unit ?? '',
                secondary: ex.secondary ?? undefined,
                note: typeof secondaryValues?.note === 'string' ? secondaryValues.note : undefined,
                dbId: (p as any).db_id,
                idempotencyKey: (p as any).idempotency_key,
              } as SeriesPoint;
            })
            .filter(Boolean) as SeriesPoint[],
          (p) => p.ts
        );
        setHistoryData(sorted);
      } catch (e) {
        console.warn('[loadHistoryData] Failed to load history:', e);
      }
    },
    [effectiveSourceFilter, periodOffset, range, selectedKey, store]
  );

  useFocusEffect(
    useCallback(() => {
      void load(false);
      void loadApiChart(false);
      void loadLocalAggregatedChart(false);
      void loadPerSourceChart(false);
      void loadHistoryData();
      const iv = setInterval(() => {
        void load(true);
        void loadApiChart(true);
        void loadLocalAggregatedChart(true);
        void loadPerSourceChart(true);
        void loadHistoryData();
      }, 15000);
      return () => clearInterval(iv);
    }, [load, loadApiChart, loadLocalAggregatedChart, loadPerSourceChart, loadHistoryData, devForceSQLite, effectiveSourceFilter])
  );

  useEffect(() => { void load(false); }, [load]);
  // Reload per-source data when comparison mode or range changes
  useEffect(() => {
    void loadPerSourceChart(false);
  }, [loadPerSourceChart]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([
      load(false),
      loadApiChart(false),
      loadLocalAggregatedChart(false),
      loadPerSourceChart(false),
      loadHistoryData(),
    ]);
    setRefreshing(false);
  }, [load, loadApiChart, loadLocalAggregatedChart, loadPerSourceChart, loadHistoryData, devForceSQLite]);

  // Manual save — handles both create and edit
  const handleSave = useCallback(
    async (value: number, secondary: number | null, timestamp: number, note: string) => {
      const secVals: Record<string, unknown> = {};
      if (config.hasSecondary && secondary != null) {
        secVals.systolic_mmHg = value;
        secVals.diastolic_mmHg = secondary;
      }
      if (note.trim()) {
        secVals.note = note.trim();
      }

      // If editing, soft-delete the old entry first
      if (editingPoint?.sourceKey === 'MANUAL_ENTRY' && editingPoint.dbId != null) {
        await store.softDeletePayload(editingPoint.dbId);
        if (editingPoint.idempotencyKey) {
          try {
            await apiCall('/processing/payloads/soft-delete', {
              method: 'POST',
              body: JSON.stringify({
                idempotencyKeys: [editingPoint.idempotencyKey],
              }),
            });
          } catch { /* best-effort */ }
        }
        setEditingPoint(null);
      }

      const payload: BoraclePayload = {
        device_id: 'MANUAL_ENTRY',
        device_name: 'MANUAL_ENTRY',
        metric_type: selectedKey as BoracleMetricType,
        payload: {
          value,
          secondary_values: secVals,
        },
        unit: (lang === 'vi' ? config.unitVi : config.unitEn) as BoraclePayload['unit'],
        timestamp,
      };
      await store.batchInsert([payload], { skipContractValidation: true });
      const syncResult = await forceSync();
      void load(false);
      void loadHistoryData();
      void loadLocalAggregatedChart(false);
      if (syncResult === 'success') {
        void loadApiChart(false);
        void loadPerSourceChart(false);
      }
    },
    [config, selectedKey, store, load, loadHistoryData, loadLocalAggregatedChart, loadApiChart, loadPerSourceChart, lang, editingPoint, forceSync]
  );

  const deleteManualPoint = useCallback(
    async (point: SeriesPoint) => {
      if (point.sourceKey !== 'MANUAL_ENTRY') return;
      const idempotencyKey = point.idempotencyKey ?? `manual:${selectedKey}:${point.ts}`;
      try {
        await apiCall('/processing/payloads/soft-delete', {
          method: 'POST',
          body: JSON.stringify({
            idempotencyKeys: [idempotencyKey],
          }),
        });
      } catch {
        // best-effort: still delete local even if BE call fails
      }
      if (point.dbId != null) {
        await store.softDeletePayload(point.dbId);
      }
      void load(false);
      void loadHistoryData();
      void loadLocalAggregatedChart(false);
    },
    [store, load, loadHistoryData, loadLocalAggregatedChart, selectedKey]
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

  const activeSources = useMemo(() => {
    const s = new Set<string>();
    series.forEach((p) => s.add(p.sourceKey));
    return Array.from(s);
  }, [series]);

  const filteredSeries = useMemo(
    () => sourceFilter === 'ALL' ? series : series.filter((p) => p.sourceKey === sourceFilter),
    [series, sourceFilter]
  );

  // History display data: prefer historyData (SQLite window-filtered), fall back to BE raw series (filtered by source)
  const apiRawSeriesForKey = useMemo(
    () => apiRawSeriesByKey[selectedKey] ?? [],
    [selectedKey, apiRawSeriesByKey]
  );
  const localPerSourceForKey = localPerSourceCache[selectedKey];
  const apiRawFiltered = useMemo(
    () => effectiveSourceFilter === 'ALL' ? apiRawSeriesForKey : apiRawSeriesForKey.filter((p) => p.sourceKey === effectiveSourceFilter),
    [apiRawSeriesForKey, effectiveSourceFilter]
  );
  const perSourceHistoryData = useMemo((): SeriesPoint[] => {
    if (!comparisonMode || effectiveSourceFilter === 'ALL' || effectiveSourceFilter === 'ALL_COMBINED') {
      return [];
    }

    const buckets = devForceSQLite ? localPerSourceForKey : perSourceCache[selectedKey]?.points;
    if (!buckets) return [];

    return buckets
      .map((bucket) => {
        const src = bucket.sources?.find((s) => toSourceKey(s.source) === effectiveSourceFilter);
        if (!src || src.avg == null) return null;
        const srcKey = toSourceKey(src.source);
        return {
          ts: new Date(bucket.bucket).getTime(),
          value: src.avg,
          label: '',
          source: src.source,
          sourceKey: srcKey,
          unit: lang === 'vi' ? config.unitVi : config.unitEn,
          min: src.min ?? undefined,
          max: src.max ?? undefined,
          count: src.count,
          note: lang === 'vi' ? 'Dữ liệu đã xử lý theo nguồn' : 'Processed per-source data',
          dbId: undefined,
        } as SeriesPoint;
      })
      .filter(Boolean) as SeriesPoint[];
  }, [comparisonMode, config.unitEn, config.unitVi, devForceSQLite, effectiveSourceFilter, lang, localPerSourceForKey, perSourceCache, selectedKey]);
  const rawHistoryDisplayData = useMemo(
    () => perSourceHistoryData.length > 0 ? perSourceHistoryData : historyData.length > 0 ? historyData : apiRawFiltered,
    [perSourceHistoryData, historyData, apiRawFiltered]
  );

  // Routing:
  //   Online  → Backend processed chart API for every range, including 1d/1w.
  //   Offline → SQLite aggregate/live fallback for 1d/1w.
  const useLocalAgg = ['1d', '1w'].includes(range);
  const canUseLocalAgg = useLocalAgg || devForceSQLite;
  const apiSeriesForKey = apiSeriesByKey[selectedKey];
  const localAggForKey = localAggByKey[selectedKey];
  const perSourceForKey = perSourceCache[selectedKey];
  const apiDisplayPointsForKey = useMemo(() => {
    if (!apiSeriesForKey?.points) return null;
    const { since, until } = windowForRange(range, periodOffset);
    return fillChartGaps(apiSeriesForKey.points, bucketForRange(range), since, until);
  }, [apiSeriesForKey, range, periodOffset]);

  const apiHasRealData = useMemo(
    () => !!apiDisplayPointsForKey?.some((p) => !p.gap && p.avg != null),
    [apiDisplayPointsForKey]
  );

  const localHasRealData = useMemo(
    () => !!localAggForKey?.some((p) => !p.gap && p.avg != null),
    [localAggForKey]
  );

  // Collect all unique sources across all buckets for the comparison legend.
  // When devForceSQLite is on, uses local SQLite per-source data instead of API.
  const allSourcesInWindow = useMemo((): string[] => {
    const srcs = new Set<string>();
    const pts = devForceSQLite ? localPerSourceForKey : perSourceForKey?.points;
    for (const pt of pts ?? []) {
      if (pt.sources) {
        for (const s of pt.sources) {
          srcs.add(toSourceKey(s.source));
        }
      }
    }
    for (const pt of apiDisplayPointsForKey ?? []) {
      if (!pt.gap && pt.topSource) srcs.add(toSourceKey(pt.topSource));
    }
    for (const pt of localAggForKey ?? []) {
      if (!pt.gap && pt.topSource) srcs.add(toSourceKey(pt.topSource));
    }
    return Array.from(srcs);
  }, [perSourceForKey, localPerSourceForKey, devForceSQLite, apiDisplayPointsForKey, localAggForKey]);

  const chartDisplayPoints = useMemo((): ChartDataPoint[] | null => {
    const { since, until } = windowForRange(range, periodOffset);
    const fillApiWindow = (pts: ChartDataPoint[]) =>
      fillChartGaps(pts, bucketForRange(range), since, until);
    const localPerSourceAsAggregate = (): ChartDataPoint[] | null => {
      if (!devForceSQLite || !localPerSourceForKey) return null;
      const sourceFiltered = sourceFilter === 'ALL'
        ? localPerSourceForKey
        : localPerSourceForKey.map((pt) => {
            const src = pt.sources?.find((s) => toSourceKey(s.source) === sourceFilter);
            return {
              bucket: pt.bucket,
              avg: src?.avg ?? null,
              min: src?.min ?? null,
              max: src?.max ?? null,
              count: src?.count ?? 0,
              topSource: src?.source ?? sourceFilter,
              topQuality: src?.quality ?? null,
              gap: !src || src.avg == null,
              secondary_avg: null,
            } as ChartDataPoint;
          });
      const filled = fillApiWindow(sourceFiltered as unknown as ChartDataPoint[]);
      return filled.some((pt) => !pt.gap && pt.avg != null) ? filled : null;
    };

    // Comparison mode: use the REGULAR API aggregate (same as Tổng quát tab) as the chart display data.
    // The ALL/combined bar (shown in gray) comes from apiSeriesForKey — this is the "tổng quát" data.
    // Per-source overlay bars (colored) come from perSourceForKey.points[].sources[].
    // If the per-source endpoint fails, fall back to the regular API data (chart still renders).
    if (comparisonMode) {
      // When devForceSQLite is on, prefer local SQLite per-source data
      if (devForceSQLite && localPerSourceForKey) {
        const localPoints = localPerSourceForKey;
        if (localPoints.length > 0) {
          const hasRealData = localPoints.some((pt) => !pt.gap && pt.avg != null);
          if (hasRealData) {
            const filled = fillApiWindow(localPoints as unknown as ChartDataPoint[]);
            return filled;
          }
        }
      }

      // Normal API per-source path
      if (focusedSource && focusedSource !== 'ALL_COMBINED' && perSourceForKey) {
        const sourcePoints = perSourceForKey.points.map((pt) => {
          const src = pt.sources?.find((s) => toSourceKey(s.source) === focusedSource);
          return {
            bucket: pt.bucket,
            avg: src?.avg ?? null,
            min: src?.min ?? null,
            max: src?.max ?? null,
            count: src?.count ?? 0,
            topSource: src?.source ?? focusedSource,
            topQuality: src?.quality ?? null,
            gap: !src || src.avg == null,
            secondary_avg: src?.secondary_avg ?? null,
          } as ChartDataPoint;
        });
        const filled = fillApiWindow(sourcePoints);
        const hasRealData = filled.some((pt) => !pt.gap && pt.avg != null);
        if (hasRealData) return filled;
      }

      if (focusedSource && focusedSource !== 'ALL_COMBINED') {
        const aggregateSourcePoints = (apiDisplayPointsForKey ?? localAggForKey ?? [])
          .filter((pt) => pt.gap || toSourceKey(pt.topSource) === focusedSource);
        const hasRealData = aggregateSourcePoints.some((pt) => !pt.gap && pt.avg != null);
        if (hasRealData) return aggregateSourcePoints;
      }

      // Use regular API aggregate as the main chart data (same as Tổng quát)
      if (apiDisplayPointsForKey) {
        const hasRealData = apiDisplayPointsForKey.some((p) => !p.gap && p.avg != null);
        if (hasRealData) return apiDisplayPointsForKey;
      }
      if (canUseLocalAgg && localAggForKey) {
        const hasRealData = localAggForKey.some((p) => p.avg != null);
        if (hasRealData) return localAggForKey;
      }
      // per-source endpoint fallback
      if (perSourceForKey) {
        const filled = fillApiWindow(perSourceForKey.points);
        const hasRealData = filled.some((pt) => !pt.gap && pt.avg != null);
        if (hasRealData) return filled;
      }
      // Last resort: try raw series from SQLite filtered by focusedSource
      if (series.length > 0) {
        const sourceFiltered = focusedSource
          ? series.filter((p) => p.sourceKey === focusedSource)
          : series;
        if (sourceFiltered.length > 0) {
          const raw: RawSeriesPoint[] = sourceFiltered.map((p) => ({
            ts: p.ts,
            value: p.value,
            sourceKey: p.sourceKey,
            metricKey: selectedKey,
            unit: p.unit,
            secondary: secondaryAsString(p.secondary),
            note: p.note,
            dbId: p.dbId,
          }));
          return processRawSeriesForChart(raw, range, since, until);
        }
      }
      return null;
    }

    if (apiDisplayPointsForKey) {
      const apiPoints = apiDisplayPointsForKey;
      const sourceFiltered = sourceFilter === 'ALL'
        ? apiPoints
        : apiPoints.filter((p) => p.gap || toSourceKey(p.topSource) === sourceFilter);
      const hasRealData = sourceFiltered.some((p) => !p.gap && p.avg != null);
      return hasRealData ? sourceFiltered : null;
    }
    if (canUseLocalAgg && localAggForKey) {
      const sourceFiltered = sourceFilter === 'ALL'
        ? localAggForKey
        : localAggForKey.filter((p) => p.gap || toSourceKey(p.topSource) === sourceFilter);
      const hasRealData = sourceFiltered.some((p) => p.avg != null);
      return hasRealData ? sourceFiltered : null;
    }
    const localPerSourceFallback = localPerSourceAsAggregate();
    if (localPerSourceFallback) return localPerSourceFallback;
    // Fallback: raw client-side process (chỉ khi SQLite aggregation thất bại)
    const raw: RawSeriesPoint[] = filteredSeries.map((p) => ({
      ts: p.ts,
      value: p.value,
      sourceKey: p.sourceKey,
      metricKey: selectedKey,
      unit: p.unit,
      secondary: secondaryAsString(p.secondary),
      note: p.note,
      dbId: p.dbId,
    }));
    return processRawSeriesForChart(raw, range, since, until);
  }, [apiDisplayPointsForKey, canUseLocalAgg, localAggForKey, filteredSeries, selectedKey, range, periodOffset, sourceFilter, comparisonMode, perSourceForKey, focusedSource, devForceSQLite, localPerSourceForKey]);

  const chartHistoryData = useMemo((): SeriesPoint[] => {
    if (!chartDisplayPoints) return [];
    return chartDisplayPoints
      .filter((point) => !point.gap && point.avg != null)
      .map((point) => {
        const srcKey = toSourceKey(point.topSource);
        return {
          ts: new Date(point.bucket).getTime(),
          value: point.avg!,
          label: '',
          source: point.topSource ?? srcKey,
          sourceKey: srcKey,
          unit: lang === 'vi' ? config.unitVi : config.unitEn,
          secondary: point.secondary_avg != null && point.avg != null
            ? `${Math.round(point.avg)}/${Math.round(point.secondary_avg)}`
            : undefined,
          min: point.min ?? undefined,
          max: point.max ?? undefined,
          count: point.count,
          note: lang === 'vi' ? 'Dữ liệu đã xử lý theo biểu đồ' : 'Processed chart data',
          dbId: undefined,
        } as SeriesPoint;
      });
  }, [chartDisplayPoints, config.unitEn, config.unitVi, lang]);

  const historyDisplayData = useMemo(
    () => {
      if (chartHistoryData.length === 0) return rawHistoryDisplayData;

      const editableManual = rawHistoryDisplayData.filter((point) =>
        point.sourceKey === 'MANUAL_ENTRY' && point.dbId != null
      );
      if (editableManual.length === 0) return chartHistoryData;

      return sortAsc(
        [
          ...chartHistoryData.filter((point) => point.sourceKey !== 'MANUAL_ENTRY'),
          ...editableManual,
        ],
        (point) => point.ts
      );
    },
    [chartHistoryData, rawHistoryDisplayData]
  );

  // chartLoading must reflect ALL data sources currently being fetched.
  // In comparison mode, per-source loading is the primary concern.
  const chartLoading = loading
    || apiLoading
    || (canUseLocalAgg && localAggLoading)
    || (comparisonMode && perSourceLoading);

  // Sources for the legend/filter. In comparison mode, derive from per-source backend data.
  // Otherwise, use the local SQLite source data.
  const filteredSources = useMemo(() => {
    if (comparisonMode) return allSourcesInWindow;
    const s = new Set<string>();
    filteredSeries.forEach((p) => s.add(p.sourceKey));
    return Array.from(s);
  }, [allSourcesInWindow, comparisonMode, filteredSeries]);

  const chartLegendSources = useMemo(() => {
    if (comparisonMode) return allSourcesInWindow;
    const s = new Set<string>();
    (chartDisplayPoints ?? []).forEach((p) => {
      if (!p.gap && p.topSource) s.add(toSourceKey(p.topSource));
    });
    return Array.from(s);
  }, [allSourcesInWindow, chartDisplayPoints, comparisonMode]);

  // chartAllSourcePoints + selfInsight are defined after chartDataMode below.

  useEffect(() => {
    if (sourceFilter !== 'ALL' && !activeSources.includes(sourceFilter)) {
      setSourceFilter('ALL');
    }
  }, [activeSources, sourceFilter]);

  // Reload history data whenever Overview source filter or By Source focus changes.
  useEffect(() => {
    void loadHistoryData();
  }, [effectiveSourceFilter, loadHistoryData]);

  // Reset apiResolved when range changes so shimmer always shows
  useEffect(() => {
    setApiResolved(false);
  }, [range, periodOffset]);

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

  const chartDataMode = apiHasRealData
    ? 'api'
    : canUseLocalAgg && localHasRealData
      ? 'offline'
      : networkStatus === 'offline'
        ? 'offline'
        : 'pending';
  const chartModeMeta = (() => {
    if (chartDataMode === 'api') {
      return {
        icon: 'cloud-done' as keyof typeof MaterialIcons.glyphMap,
        color: '#2563eb',
        bg: isDark ? '#1e3a8a33' : '#dbeafe',
        label: lang === 'vi' ? 'Online Processed API' : 'Online Processed API',
        hint: lang === 'vi' ? 'Dữ liệu đã được Boracle Platform xử lý' : 'Processed by Boracle Platform',
      };
    }
    if (chartDataMode === 'offline') {
      return {
        icon: 'wifi-off' as keyof typeof MaterialIcons.glyphMap,
        color: '#f59e0b',
        bg: isDark ? '#78350f33' : '#fef3c7',
        label: 'Live - Offline Mode',
        hint: lang === 'vi' ? 'Đang đọc từ SQLite cục bộ' : 'Reading from local SQLite',
      };
    }
    return {
      icon: 'sync' as keyof typeof MaterialIcons.glyphMap,
      color: '#64748b',
      bg: isDark ? '#33415555' : '#f1f5f9',
      label: lang === 'vi' ? 'Đang tải dữ liệu' : 'Loading data',
      hint: lang === 'vi' ? 'Đang lấy dữ liệu đã xử lý mới nhất' : 'Fetching the latest processed data',
    };
  })();

  // ── Self Insight: mirrors chart data source (API → SQLite → raw) ─────────────────
  // Derives the same data points the chart uses so the insight is always in sync.
  const chartAllSourcePoints = useMemo((): ChartDataPoint[] | null => {
    if (apiDisplayPointsForKey) {
      const hasRealData = apiDisplayPointsForKey.some((p) => !p.gap && p.avg != null);
      if (hasRealData) return apiDisplayPointsForKey;
    }
    if (canUseLocalAgg && localAggForKey) {
      const hasRealData = localAggForKey.some((p) => p.avg != null);
      if (hasRealData) return localAggForKey;
    }
    if (perSourceForKey) {
      const { since, until } = windowForRange(range, periodOffset);
      const filled = fillChartGaps(perSourceForKey.points, bucketForRange(range), since, until);
      const hasRealData = filled.some((pt) => !pt.gap && pt.avg != null);
      if (hasRealData) return filled;
    }
    return null;
  }, [apiDisplayPointsForKey, canUseLocalAgg, localAggForKey, perSourceForKey, range, periodOffset]);

  const selfInsight = useMemo(() => {
    if (chartDataMode === 'pending') return null;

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
  }, [chartAllSourcePoints, chartDataMode, config, lang]);

  return (
    <View style={{ flex: 1, backgroundColor: bg }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 120 }}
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
          <View style={{ flex: 1 }}>
            <Text style={[styles.pageTitle, { color: textPrimary }]}>
              {lang === 'vi' ? config.labelVi : config.labelEn}
            </Text>
            <Text style={[styles.detailPageSubtitle, { color: textSecondary }]}>
              {lang === 'vi' ? 'Biểu đồ và nhật ký đo' : 'Chart and history log'}
            </Text>
          </View>
          {lastSynced && (
            <View style={[styles.syncBadge, { backgroundColor: isDark ? '#1e293b' : '#ede9fe' }]}>
              <MaterialIcons name="sync" size={11} color="#6366f1" />
              <Text style={[styles.syncText, { color: '#6366f1' }]}>
                {formatAgo(lastSynced, lang)}
              </Text>
            </View>
          )}
        </View>

        <View>
          {/* Detail Card */}
          <View style={[styles.detailCard, { backgroundColor: cardBg }]}>
            {/* Header with collapse button */}
            <Pressable
              style={[styles.detailHeader, { backgroundColor: isDark ? '#111c2d' : '#ffffff', borderBottomColor: borderColor }]}
              onPress={() => router.back()}
            >
              <View style={[styles.detailIconWrap, { backgroundColor: config.accent }]}>
                <MaterialIcons name={config.icon} size={20} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.detailName, { color: config.accent }]}>
                  {lang === 'vi' ? config.labelVi : config.labelEn}
                </Text>
              </View>
              {latest && (() => {
                const ex = getMetricValue(config.key, latest);
                return ex.value != null ? (
                  <View style={styles.detailValueWrap}>
                    <Text style={[styles.detailValue, { color: config.accent }]}>
                      {formatValue(config.key, ex.value, ex.secondary, config, lang)}
                    </Text>
                    <Text style={styles.detailValueTime}>{formatAgo(latest.timestamp, lang)}</Text>
                  </View>
                ) : null;
              })()}
              <MaterialIcons name="open-in-full" size={18} color={config.accent} style={{ marginLeft: 6 }} />
            </Pressable>

            {/* Range chips — body metrics (weight, BMI, etc.) hide Today */}
            <View style={styles.rangeRow}>
              {rangeOptionsForMetric(selectedKey).map((r) => (
                <Pressable
                  key={r}
                  onPress={() => { setRange(r); setPeriodOffset(0); }}
                  style={[
                    styles.rangeChip,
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
                      { color: r === range ? (isDark ? '#fff' : config.accent) : (isDark ? '#94a3b8' : '#64748b') },
                    ]}
                  >
                    {lang === 'vi' ? RANGE_LABELS_VI[r] : RANGE_LABELS_EN[r]}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Period nav */}
            <PeriodNav
              range={range}
              offset={periodOffset}
              lang={lang}
              accent={config.accent}
              onPrev={() => setPeriodOffset((p) => p - 1)}
              onNext={() => setPeriodOffset((p) => Math.max(0, p + 1))}
            />

            {/* Mode Toggle: Tổng quát vs Theo nguồn — single row */}
            {['1d', '1w', '1m', '3m', '6m', '1y'].includes(range) && (
              <View style={styles.sourceFilterWrap}>
                <Pressable
                  style={[
                    styles.sourceFilterChip,
                    {
                      backgroundColor: !comparisonMode
                        ? (isDark ? '#10b98122' : '#d1fae5')
                        : (isDark ? '#1e293b' : '#f1f5f9'),
                      borderColor: !comparisonMode ? '#10b981' : (isDark ? '#334155' : '#e2e8f0'),
                    },
                  ]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setComparisonMode(false);
                    setFocusedSource(null);
                    setSourceFilter('ALL');
                  }}
                >
                  <MaterialIcons
                    name="layers"
                    size={16}
                    color={!comparisonMode ? '#10b981' : textSecondary}
                  />
                  <Text
                    style={[
                      styles.sourceFilterText,
                      { color: !comparisonMode ? '#10b981' : textSecondary, marginLeft: 6 },
                    ]}
                  >
                    {lang === 'vi' ? 'Tổng quát' : 'Overview'}
                  </Text>
                </Pressable>

                <Pressable
                  style={[
                    styles.sourceFilterChip,
                    {
                      backgroundColor: comparisonMode
                        ? (isDark ? '#10b98122' : '#d1fae5')
                        : (isDark ? '#1e293b' : '#f1f5f9'),
                      borderColor: comparisonMode ? '#10b981' : (isDark ? '#334155' : '#e2e8f0'),
                      marginLeft: 8,
                    },
                  ]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setComparisonMode(true);
                    setFocusedSource(null);
                    setSourceFilter('ALL');
                  }}
                >
                  <MaterialIcons
                    name="account-tree"
                    size={16}
                    color={comparisonMode ? '#10b981' : textSecondary}
                  />
                  <Text
                    style={[
                      styles.sourceFilterText,
                      { color: comparisonMode ? '#10b981' : textSecondary, marginLeft: 6 },
                    ]}
                  >
                    {lang === 'vi' ? 'Theo nguồn' : 'By Source'}
                  </Text>
                </Pressable>
              </View>
            )}

            {!comparisonMode && chartLegendSources.length > 1 && (
              <View style={styles.sourceLegendWrap}>
                <SourceLegend sources={chartLegendSources} lang={lang} />
              </View>
            )}

            {/* Source Legend — comparison mode: ALL chip + per-source chips */}
            {comparisonMode && allSourcesInWindow.length >= 1 && (
              <View style={styles.sourceFilterWrap}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.sourceFilterRow}
                >
                  {/* ALL chip — when selected, shows combined Tất cả bar in gray, hides per-source bars */}
                  <Pressable
                    style={[
                      styles.sourceFilterChip,
                      {
                        backgroundColor: isDark ? '#172033' : '#ffffff',
                        borderColor: focusedSource === 'ALL_COMBINED' ? '#94a3b8' : borderColor,
                        opacity: focusedSource !== null && focusedSource !== 'ALL_COMBINED' ? 0.38 : 1.0,
                      },
                    ]}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      setFocusedSource(focusedSource === 'ALL_COMBINED' ? null : 'ALL_COMBINED');
                      setSelectedPoint(null);
                    }}
                  >
                    <MaterialIcons name="layers" size={12} color={focusedSource === 'ALL_COMBINED' ? '#94a3b8' : textSecondary} />
                    <Text style={[styles.sourceFilterText, { color: focusedSource === 'ALL_COMBINED' ? '#94a3b8' : textSecondary, marginLeft: 4 }]}>
                      {lang === 'vi' ? 'Tất cả' : 'All'}
                    </Text>
                  </Pressable>

                  {allSourcesInWindow.map((key) => {
                    const src = SOURCE_CONFIG[key] ?? SOURCE_CONFIG.DEFAULT;
                    const isFocused = focusedSource === key;
                    const isDimmed = focusedSource !== null && !isFocused;
                    return (
                      <Pressable
                        key={key}
                        style={[
                          styles.sourceFilterChip,
                          {
                            backgroundColor: isDark ? '#172033' : '#ffffff',
                            borderColor: isFocused ? src.color : borderColor,
                            opacity: isDimmed ? 0.38 : 1.0,
                          },
                        ]}
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                          setFocusedSource((prev) => prev === key ? null : key);
                        }}
                      >
                        <View style={[styles.srcDotSm, { backgroundColor: src.color }]} />
                        <Text style={[styles.sourceFilterText, { color: isFocused ? src.color : textSecondary }]}>
                          {lang === 'vi' ? src.labelVi : src.labelEn}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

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

            <View style={styles.chartModeRow}>
              <View style={[styles.chartModeBadge, { backgroundColor: chartModeMeta.bg, borderColor: `${chartModeMeta.color}33` }]}>
                <MaterialIcons name={chartModeMeta.icon} size={14} color={chartModeMeta.color} />
                <Text style={[styles.chartModeLabel, { color: chartModeMeta.color }]}>
                  {chartModeMeta.label}
                </Text>
              </View>
              <Text style={[styles.chartModeHint, { color: textSecondary }]}>
                {chartModeMeta.hint}
              </Text>
            </View>

            {/* Chart */}
            <View style={[styles.chartWrap, { backgroundColor: isDark ? '#0c1724' : '#ffffff', borderColor }]}>
              {/* Show loading when any data source is fetching.
                  In comparison mode, perSourceLoading is the primary signal — it's not gated by
                  apiResolved so the shimmer shows immediately when user toggles "Theo nguồn". */}
              {(chartLoading || loading) && (!apiResolved || (comparisonMode && perSourceLoading)) ? (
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
                        comparisonMode={comparisonMode}
                        perSourceForKey={perSourceForKey}
                        allAggregate={comparisonMode ? apiDisplayPointsForKey : null}
                        focusedSource={focusedSource}
                        setFocusedSource={setFocusedSource}
                        sourceFilter={sourceFilter}
                      />
                    </>
                  ) : (
                    <View style={styles.chartEmpty}>
                      <MaterialIcons name="show-chart" size={36} color={isDark ? '#1e293b' : '#e2e8f0'} />
                      {apiError ? (
                        <>
                          <Text style={[styles.chartErrorText, { color: '#ef4444' }]}>
                            {apiError}
                          </Text>
                          {canUseLocalAgg && localHasRealData && (
                            <Text style={[styles.chartEmptyText, { color: textSecondary }]}>
                              {lang === 'vi' ? 'SQLite vẫn có dữ liệu offline cho khoảng này.' : 'SQLite still has offline data for this range.'}
                            </Text>
                          )}
                          <Pressable
                            onPress={() => { void loadApiChart(false); void load(false); }}
                            style={[styles.retryButton, { borderColor: '#ef4444' }]}
                          >
                            <Text style={[styles.retryButtonText, { color: '#ef4444' }]}>
                              {lang === 'vi' ? 'Thử lại' : 'Retry'}
                            </Text>
                          </Pressable>
                        </>
                      ) : (
                        <Text style={[styles.chartEmptyText, { color: textSecondary }]}>
                          {lang === 'vi' ? 'Chưa có dữ liệu trong khoảng này' : 'No data available in this range'}
                        </Text>
                      )}
                    </View>
                  )}
                </>
              )}
            </View>

            {/* ── Debug Panel ─────────────────────────────────────── */}
            <View style={[styles.debugPanel, { backgroundColor: isDark ? '#0f172a' : '#f8fafc', borderColor: isDark ? '#334155' : '#e2e8f0' }]}>
              <View style={styles.debugPanelHeader}>
                <MaterialIcons name="bug-report" size={14} color={isDark ? '#60a5fa' : '#3b82f6'} />
                <Text style={[styles.debugPanelTitle, { color: isDark ? '#60a5fa' : '#3b82f6' }]}>
                  Debug · {range} · offset={periodOffset}
                </Text>
              </View>

              {/* Window info */}
              {(() => {
                const win = windowForRange(range, periodOffset);
                const since = new Date(win.since);
                const until = new Date(win.until);
                return (
                  <View style={styles.debugSection}>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      Window: {since.toLocaleDateString('vi-VN')} → {until.toLocaleDateString('vi-VN')}
                    </Text>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      Source: {chartDataMode === 'api' ? 'Backend Processed API' : chartDataMode === 'offline' ? 'Live SQLite Offline' : 'Pending'} · Granularity: {granularityForRange(range)}
                    </Text>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      Chart pts: {chartDisplayPoints?.length ?? 0} · focusedSrc: {focusedSource ?? 'null'}
                    </Text>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      Sources in chart: {[...new Set((chartDisplayPoints ?? []).filter(p => !p.gap).map(p => p.topSource ?? '?'))].join(', ') || 'none'}
                    </Text>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      localAgg: {localAggForKey?.length ?? 0} · apiDisplay: {apiDisplayPointsForKey?.length ?? 0} · focusedSrc: {focusedSource ?? 'null'}
                    </Text>
                    <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                      Comparison: {comparisonMode ? 'ON' : 'OFF'} · Per-source cache: {perSourceForKey ? `${perSourceForKey.points.length} buckets` : 'null'}
                    </Text>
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

              {/* Per-source breakdown for comparison mode */}
              {comparisonMode && perSourceForKey?.points && perSourceForKey.points.some((pt) => pt.sources && pt.sources.length > 0) && (
                <View style={styles.debugSection}>
                  <Text style={[styles.debugLabel, { color: isDark ? '#10b981' : '#059669' }]}>
                    Per-Source Breakdown:
                  </Text>
                  {perSourceForKey.points.slice(0, 10).map((pt, i) => {
                    const win = windowForRange(range, periodOffset);
                    const rawTs = new Date(pt.bucket).getTime();
                    const d = new Date(Math.max(win.since, Math.min(win.until - 1, rawTs)));
                    const dateStr = `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}`;
                    return (
                      <View key={`ps-${i}`}>
                        <Text style={[styles.debugLabel, { color: isDark ? '#64748b' : '#94a3af' }]}>
                          {dateStr} · ALL avg={pt.avg?.toFixed(1)} [{pt.min}–{pt.max}]
                        </Text>
                        {pt.sources?.map((s, si) => (
                          <Text key={si} style={[styles.debugSubLabel, { color: resolveChartSourceColor(s.source) }]}>
                            {'  '}↳ {s.source.replace(/_/g, ' ').slice(0, 12)}: avg={s.avg?.toFixed(1)} [{s.min?.toFixed(0)}–{s.max?.toFixed(0)}] ×{s.count}
                          </Text>
                        ))}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Stats */}
            <StatsRow chartPoints={chartDisplayPoints} config={config} lang={lang} />
          </View>

          {/* ── History Log ─────────────────────────────────────── */}
          <View style={[styles.logCard, { backgroundColor: historyBg, borderColor: historyLine }]}>
            <View style={styles.logCardHeader}>
              <Text style={[styles.logCardTitle, { color: historyTextPrimary }]}>
                {lang === 'vi' ? 'Nhật ký' : 'History'}
              </Text>
              <Text style={[styles.logCardCount, { color: historyTextSecondary }]}>
                {historyDisplayData.length > 0
                  ? lang === 'vi'
                    ? `${historyDisplayData.length} bản ghi · vuốt trái để xóa, phải để sửa (chỉ dữ liệu nhập tay mới được thay đổi)`
                    : `${historyDisplayData.length} records · swipe left to delete, right to edit (only manual entries can be updated)`
                  : ''}
              </Text>
            </View>

            {historyDisplayData.length === 0 ? (
              <View style={styles.logEmpty}>
                <MaterialIcons name="inbox" size={28} color={historyEmptyIcon} />
                <Text style={[styles.logEmptyText, { color: historyTextSecondary }]}>
                  {series.length === 0
                    ? (lang === 'vi' ? 'Chưa có bản ghi nào' : 'No records yet')
                    : (lang === 'vi' ? 'Không có bản ghi từ nguồn này' : 'No records from this source')}
                </Text>
              </View>
            ) : (
              (() => {
                const reversed = historyDisplayData.slice(-20).reverse();
                const groups: { group: string; items: typeof reversed }[] = [];
                let lastGroup = '';
                for (const pt of reversed) {
                  const g = getDateGroup(pt.ts);
                  if (g !== lastGroup) {
                    groups.push({ group: g, items: [] });
                    lastGroup = g;
                  }
                  groups[groups.length - 1].items.push(pt);
                }
                return groups.map(({ group, items }) => (
                  <View key={group}>
                    <View style={styles.dateGroupHeader}>
                      <View style={[styles.dateGroupLine, { backgroundColor: historyLine }]} />
                      <Text style={[styles.dateGroupLabel, { color: historyTextSecondary }]}>
                        {getDateGroupLabel(group, lang)}
                      </Text>
                      <View style={[styles.dateGroupLine, { backgroundColor: historyLine }]} />
                    </View>
                    {items.map((pt, idx) => (
                      <SwipeableRow
                        key={`${pt.ts}-${idx}`}
                        point={pt}
                        lang={lang}
                        onDelete={handleDelete}
                        onEdit={handleEdit}
                        deletable={pt.sourceKey === 'MANUAL_ENTRY'}
                        editable={pt.sourceKey === 'MANUAL_ENTRY'}
                      />
                    ))}
                  </View>
                ));
              })()
            )}
          </View>
        </View>

        {/* Error */}
        {error && (
          <View style={styles.errorBox}>
            <MaterialIcons name="error-outline" size={16} color="#ef4444" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}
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
