/**
 * VitalsScreen — "Cuốn Sổ Tay Sức Khỏe"
 * Philosophy: Health tracking for everyday people. No jargon, just clarity.
 * Features: hero metric summary, sectioned cards, interactive chart,
 * manual entry sheet, swipe-to-delete, color-coded sources.
 */
/* eslint-disable @typescript-eslint/no-unused-vars */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';

import type { BoraclePayload, BoracleMetricType } from '@/domains/ble/adapters/GattRegistry';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { SwipeableRow } from './SwipeableRow';
import {
  fetchChartSeries,
  fetchBatchChartSeries,
  granularityForRange,
  resolveChartSourceColor,
  type ChartDataPoint,
  type ChartSeriesResponse,
} from '@/services/chartService';
import {
  SOURCE_CONFIG,
  resolveSourceKey,
} from '@/shared/constants/sourceColors';
import {
  processRawSeriesForChart,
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
  secondary?: string;
  note?: string;
  dbId?: number;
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
  if (range === '1d') {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return { since: day.getTime(), until: day.getTime() + 86400000 };
  }
  if (range === '1w') {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(day.getFullYear(), day.getMonth(), day.getDate() - day.getDay() + offset * 7);
    return { since: weekStart.getTime(), until: weekStart.getTime() + 7 * 86400000 };
  }
  if (range === '1m') {
    const monthStart = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
    return { since: monthStart.getTime(), until: monthEnd.getTime() };
  }
  if (range === '1y') {
    const yearStart = new Date(now.getFullYear() + offset, 0, 1);
    const yearEnd = new Date(now.getFullYear() + offset + 1, 0, 1);
    return { since: yearStart.getTime(), until: yearEnd.getTime() };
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

/** Build smooth bezier path from ChartDataPoint[] (backend API data). */
function buildSmoothPathFromChart(points: ChartDataPoint[], w: number, h: number, pad = 16) {
  if (points.length === 0) return { line: '', area: '', dots: [] as { x: number; y: number; i: number }[] };
  const vals = points.map((p) => p.avg ?? 0);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = Math.max(1, hi - lo);
  const uw = Math.max(1, w - pad * 2);
  const uh = Math.max(1, h - pad * 2);

  const dots = points.map((_, i) => ({
    x: pad + i * (uw / Math.max(1, points.length - 1)),
    y: pad + (1 - ((points[i].avg ?? 0) - lo) / span) * uh,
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
}: {
  points: ChartDataPoint[];
  config: MetricConfig;
  selectedPoint: SeriesPoint | null;
  onSelectPoint: (p: SeriesPoint | null) => void;
  width: number;
  height: number;
  lang: 'vi' | 'en';
  range: MetricRange;
}) {
  const isDark = useColorScheme() === 'dark';
  const isBarChart = ['6m', '1y'].includes(range);

  // For Line chart: smooth path from non-gap points
  const validPoints = points.filter((p) => !p.gap && p.avg != null);
  const { line, area, dots } = useMemo(
    () => buildSmoothPathFromChart(validPoints, width, height),
    [validPoints, width, height]
  );

  const vals = validPoints.map((p) => p.avg!);
  const lo = vals.length > 0 ? Math.min(...vals) : 0;
  const hi = vals.length > 0 ? Math.max(...vals) : 100;
  const span = Math.max(1, hi - lo);

  const pad = 16;
  const uw = width - pad * 2;
  const midY = pad + (1 - ((lo + hi) / 2 - lo) / span) * (height - pad * 2);
  const topY = pad;
  const botY = height - pad;

  const labelTop = hi.toLocaleString('vi-VN', { maximumFractionDigits: 0 });
  const labelMid = Math.round((lo + hi) / 2).toLocaleString('vi-VN');
  const labelBot = lo.toLocaleString('vi-VN', { maximumFractionDigits: 0 });

  const xLabels = useMemo(() => {
    if (points.length < 2) return [];
    const step = Math.max(1, Math.floor(points.length / 5));
    return points
      .filter((_, i) => i % step === 0 || i === points.length - 1)
      .map((p, i) => {
        const x = pad + i * (uw / Math.max(1, points.length - 1));
        const text = range === '1d'
          ? new Date(p.bucket).toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })
          : new Date(p.bucket).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { day: 'numeric', month: 'short' });
        return { x, text, isFirst: i === 0, isLast: i === points.length - 1 };
      });
  }, [points, lang, range, uw, pad]);

  const gridColor = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
  const gridColorMid = isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)';
  const labelColor = isDark ? '#4b5563' : '#9ca3af';
  const selectedIdx = selectedPoint ? points.findIndex((p) => !p.gap && new Date(p.bucket).getTime() === selectedPoint.ts) : -1;

  return (
    <View>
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

          {/* ─── Line / Area Chart ─────────────────────────────────────────── */}
          {!isBarChart && ( <>
          {/* Area fill */}
          {area && <Path d={area} fill={isDark ? 'url(#areaGradDark)' : 'url(#areaGradLight)'} />}

          {/* Line with glow */}
          {line && (
            <>
              <Path d={line} fill="none" stroke={config.accent} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" opacity={0.12} />
              <Path d={line} fill="none" stroke={config.accent} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
            </>
          )}
          </> )}

          {/* ─── Bar Chart (6m / 1y) ──────────────────────────────────────── */}
          {isBarChart && validPoints.map((pt, i) => {
            const x = pad + i * (uw / Math.max(1, validPoints.length - 1)) - (uw / Math.max(1, validPoints.length * 2));
            const barW = Math.max(2, uw / Math.max(1, validPoints.length) - 2);
            const barH = pt.avg != null ? Math.max(1, ((pt.avg! - lo) / span) * (height - pad * 2)) : 0;
            const barY = pad + (height - pad * 2) - barH;
            const barColor = pt.topSource ? resolveChartSourceColor(pt.topSource) : config.accent;
            return (
              <React.Fragment key={i}>
                <Rect
                  x={x} y={barY} width={barW} height={barH}
                  fill={barColor}
                  opacity={0.8}
                  rx={3}
                />
              </React.Fragment>
            );
          })}

          {/* Dots */}
          {dots.map((dot, i) => {
            const pt = validPoints[i];
            if (!pt) return null;
            const srcColor = pt.topSource ? resolveChartSourceColor(pt.topSource) : config.accent;
            const isSelected = selectedPoint && new Date(pt.bucket).getTime() === selectedPoint.ts;
            const isNearby = Math.abs(i - selectedIdx) <= 2;
            const showDot = isSelected || (validPoints.length <= 20) || isNearby;
            if (!showDot) return null;
            const r = isSelected ? 7 : 4;
            const opacity = isSelected ? 1 : (isNearby ? 0.7 : 0);
            return (
              <React.Fragment key={i}>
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
                        sourceKey: pt.topSource ?? 'DEFAULT',
                        unit: config.unitVi,
                        secondary: undefined,
                      });
                    }
                  }}
                />
              </React.Fragment>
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
        </Svg>

        {/* Tooltip */}
        {selectedPoint && (() => {
          const idx = validPoints.findIndex((p) => new Date(p.bucket).getTime() === selectedPoint.ts);
          const dot = dots[idx];
          if (!dot) return null;
          const srcColor = selectedPoint.sourceKey !== 'DEFAULT'
            ? resolveChartSourceColor(selectedPoint.sourceKey)
            : config.accent;
          const srcInfo = SOURCE_CONFIG[selectedPoint.sourceKey] ?? SOURCE_CONFIG.DEFAULT;
          const tooltipX = Math.max(8, Math.min(dot.x - 72, width - 160));
          return (
            <View style={[styles.tooltip, { left: tooltipX, top: Math.max(0, dot.y - 95) }]}>
              <Text style={[styles.tooltipValue, { color: srcColor }]}>
                {formatValue(config.key, selectedPoint.value, selectedPoint.secondary ?? null, config, lang)}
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
}: {
  visible: boolean;
  config: MetricConfig;
  onClose: () => void;
  onSave: (value: number, secondary: number | null, timestamp: number, note: string) => void;
  lang: 'vi' | 'en';
}) {
  const isDark = useColorScheme() === 'dark';
  const [v, setV] = useState('');
  const [v2, setV2] = useState('');
  const [note, setNote] = useState('');
  const [ts, setTs] = useState(Date.now());
  const [warning, setWarning] = useState<string | null>(null);
  const slideY = useRef(new Animated.Value(500)).current;
  const backdrop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setV(''); setV2(''); setNote(''); setTs(Date.now()); setWarning(null);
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
  }, [visible, slideY, backdrop]);

  const validate = (): boolean => {
    const num = parseFloat(v);
    if (isNaN(num) || v.trim() === '') {
      setWarning(lang === 'vi' ? 'Vui lòng nhập giá trị' : 'Please enter a value');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return false;
    }
    if (config.range && (num < config.range[0] || num > config.range[1])) {
      setWarning(
        lang === 'vi'
          ? 'Chỉ số có vẻ hơi bất thường, bạn xem lại số vừa gõ nhé'
          : `Value should be between ${config.range[0]}–${config.range[1]} ${config.unitEn}`
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return false;
    }
    setWarning(null);
    return true;
  };

  const handleSave = () => {
    if (!validate()) return;
    const num = parseFloat(v);
    const num2 = v2 ? parseFloat(v2) : null;
    onSave(num, num2, ts, note);
    onClose();
  };

  if (!visible) return null;

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.backdrop, { opacity: backdrop }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ justifyContent: 'flex-end' }}
      >
        <Animated.View style={[styles.sheet, { backgroundColor: isDark ? '#0f172a' : '#fff', transform: [{ translateY: slideY }] }]}>
          {/* Pull handle */}
          <View style={styles.sheetHandle} />

          {/* Header */}
          <View style={styles.sheetHeader}>
            <View style={[styles.sheetIconWrap, { backgroundColor: `${config.accent}18` }]}>
              <MaterialIcons name={config.icon} size={20} color={config.accent} />
            </View>
            <View>
              <Text style={[styles.sheetTitle, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>
                {lang === 'vi' ? 'Ghi nhận chỉ số' : 'Record Measurement'}
              </Text>
              <Text style={[styles.sheetSubtitle, { color: isDark ? '#64748b' : '#64748b' }]}>
                {lang === 'vi' ? config.labelVi : config.labelEn}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.sheetClose}>
              <MaterialIcons name="close" size={20} color={isDark ? '#475569' : '#94a3af'} />
            </Pressable>
          </View>

          {/* Warning */}
          {warning && (
            <View style={styles.warningBox}>
              <MaterialIcons name="info-outline" size={16} color="#d97706" />
              <Text style={styles.warningText}>{warning}</Text>
            </View>
          )}

          {/* Fields */}
          <View style={styles.sheetFields}>
            {/* Primary value */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                {config.hasSecondary
                  ? (lang === 'vi' ? 'Tâm thu' : 'Systolic')
                  : (lang === 'vi' ? 'Giá trị đo được' : 'Measured value')}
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
                  placeholder={config.range ? `${config.range[0]}–${config.range[1]}` : '0'}
                  placeholderTextColor={isDark ? '#475569' : '#cbd5e1'}
                  autoFocus
                />
                <Text style={styles.unitBadge}>{lang === 'vi' ? config.unitVi : config.unitEn}</Text>
              </View>
            </View>

            {/* Secondary */}
            {config.hasSecondary && (
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {lang === 'vi' ? 'Tâm trương' : 'Diastolic'}
                </Text>
                <View style={styles.valueRow}>
                  <TextInput
                    style={[
                      styles.valueInput,
                      { borderColor: isDark ? '#1e293b' : '#e2e8f0', color: isDark ? '#f1f5f9' : '#0f172a', backgroundColor: isDark ? '#1e293b' : '#f8fafc' },
                    ]}
                    keyboardType="numeric"
                    value={v2}
                    onChangeText={setV2}
                    placeholder="80"
                    placeholderTextColor={isDark ? '#475569' : '#cbd5e1'}
                  />
                  <Text style={styles.unitBadge}>mmHg</Text>
                </View>
              </View>
            )}

            {/* Date / Time */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{lang === 'vi' ? 'Thời điểm đo' : 'When was this measured?'}</Text>
              <View style={[styles.valueInput, { flexDirection: 'row', alignItems: 'center', borderColor: isDark ? '#1e293b' : '#e2e8f0', backgroundColor: isDark ? '#1e293b' : '#f8fafc' }]}>
                <MaterialIcons name="schedule" size={16} color={isDark ? '#475569' : '#94a3af'} />
                <Text style={{ color: isDark ? '#f1f5f9' : '#0f172a', fontSize: 15, fontWeight: '500', marginLeft: 8, flex: 1 }}>
                  {new Date(ts).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US')}
                </Text>
              </View>
              <View style={styles.timeQuickRow}>
                {[
                  { label: lang === 'vi' ? '-15 phút' : '-15 min', delta: -15 * 60 * 1000 },
                  { label: lang === 'vi' ? '-1 giờ' : '-1 hour', delta: -60 * 60 * 1000 },
                  { label: lang === 'vi' ? 'Hôm qua' : 'Yesterday', delta: -24 * 60 * 60 * 1000 },
                ].map((item) => (
                  <Pressable
                    key={item.label}
                    style={[styles.timeQuickBtn, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }]}
                    onPress={() => setTs((current) => current + item.delta)}
                  >
                    <Text style={[styles.timeQuickText, { color: isDark ? '#cbd5e1' : '#475569' }]}>
                      {item.label}
                    </Text>
                  </Pressable>
                ))}
                <Pressable
                  style={[styles.timeQuickBtn, { backgroundColor: `${config.accent}18` }]}
                  onPress={() => setTs(Date.now())}
                >
                  <Text style={[styles.timeQuickText, { color: config.accent }]}>
                    {lang === 'vi' ? 'Bây giờ' : 'Now'}
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Note */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{lang === 'vi' ? 'Ghi chú (tùy chọn)' : 'Note (optional)'}</Text>
              <TextInput
                style={[
                  styles.valueInput,
                  styles.noteInput,
                  { borderColor: isDark ? '#1e293b' : '#e2e8f0', color: isDark ? '#f1f5f9' : '#0f172a', backgroundColor: isDark ? '#1e293b' : '#f8fafc' },
                ]}
                value={note}
                onChangeText={setNote}
                placeholder={lang === 'vi' ? 'VD: Sau khi tập thể dục...' : 'e.g. After a walk...'}
                placeholderTextColor={isDark ? '#475569' : '#cbd5e1'}
                multiline
              />
            </View>
          </View>

          {/* Source indicator */}
          <View style={styles.sheetSourceRow}>
            <View style={[styles.srcDotSm, { backgroundColor: SOURCE_CONFIG.MANUAL_ENTRY.color }]} />
            <Text style={[styles.sheetSourceText, { color: isDark ? '#475569' : '#94a3af' }]}>
              {lang === 'vi' ? 'Nguồn: Nhập tay' : 'Source: Manual Entry'}
            </Text>
          </View>

          {/* Actions */}
          <View style={styles.sheetActions}>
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
                { backgroundColor: config.accent },
              ]}
              onPress={handleSave}
            >
              <MaterialIcons name="check" size={18} color="#fff" />
              <Text style={styles.btnSaveText}>{lang === 'vi' ? 'Lưu' : 'Save'}</Text>
            </Pressable>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

// ─── Stats Row ────────────────────────────────────────────────────────────────

function StatsRow({ points, config, lang }: { points: SeriesPoint[]; config: MetricConfig; lang: 'vi' | 'en' }) {
  const isDark = useColorScheme() === 'dark';
  const vals = points.map((p) => p.value);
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
      const base = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay() + offset * 7);
      return `${lang === 'vi' ? 'Tuần' : 'Week'} ${formatDate(base.getTime(), lang)}`;
    }
    if (range === '1m') {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'long', year: 'numeric' });
    }
    if (range === '3m') {
      const d = new Date(now.getFullYear(), now.getMonth() + offset * 3, 1);
      return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short', year: 'numeric' });
    }
    if (range === '6m') {
      const d = new Date(now.getFullYear(), now.getMonth() + offset * 6, 1);
      return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short', year: 'numeric' });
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
  const params = useLocalSearchParams<{ metricKey?: string }>();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const lang: 'vi' | 'en' = language === 'vi' ? 'vi' : 'en';

  const store = useMemo(() => new SqlitePayloadStore(), []);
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
  const [selectedPoint, setSelectedPoint] = useState<SeriesPoint | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');

  const [latestByKey, setLatestByKey] = useState<Partial<Record<MetricKey, BoraclePayload | null>>>({});
  const [seriesByKey, setSeriesByKey] = useState<Partial<Record<MetricKey, SeriesPoint[]>>>({});
  // API-sourced chart data (Tháng 1m / Năm 1y)
  const [apiSeriesByKey, setApiSeriesByKey] = useState<Partial<Record<MetricKey, ChartSeriesResponse | null>>>({});
  // SQLite aggregated chart data (Hôm nay 1d / Tuần 1w) — SQL GROUP BY
  const [localAggByKey, setLocalAggByKey] = useState<Partial<Record<MetricKey, ChartDataPoint[]>>>({});
  const [apiLoading, setApiLoading] = useState(false);
  const [localAggLoading, setLocalAggLoading] = useState(false);

  const chartW = Math.min(SCREEN_W - 64, 480);
  const chartH = 200;

  const config = METRICS.find((m) => m.key === selectedKey) ?? METRICS[0];
  const series = useMemo(() => seriesByKey[selectedKey] ?? [], [selectedKey, seriesByKey]);
  const latest = latestByKey[selectedKey] ?? null;

  const load = useCallback(
    async (silent = false) => {
      if (!silent) { setError(null); setLoading(true); }
      try {
        await store.init();
        const { since, until } = windowForRange(range, periodOffset);

        const keys = METRICS.map((m) => m.key);
        const [latestResults, seriesResults, syncedAt] = await Promise.all([
          Promise.all(keys.map((k) => store.latestByMetric(k as any))),
          Promise.all(keys.map((k) => store.recentByMetric(k as any, ['6m', '1y'].includes(range) ? 300 : 120, since))),
          store.latestPayloadTimestamp(),
        ]);

        const newLatest: Partial<Record<MetricKey, BoraclePayload | null>> = {};
        const newSeries: Partial<Record<MetricKey, SeriesPoint[]>> = {};

        keys.forEach((k, i) => {
          newLatest[k] = latestResults[i];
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
    [range, periodOffset, store, lang]
  );

  // Load chart data from backend API — for Tháng (1m), 3 tháng, 6 tháng, Năm (1y)
  // Per spec: Server gánh việc tính toán data khổng lồ, Mobile chỉ há miệng chờ JSON.
  const loadApiChart = useCallback(
    async (silent = false) => {
      if (!['1m', '3m', '6m', '1y'].includes(range)) return;

      if (!silent) setApiLoading(true);
      try {
        const { since, until } = windowForRange(range, periodOffset);
        const granularity = granularityForRange(range);

        // Batch fetch all metric keys for efficiency
        const seriesResp = await fetchBatchChartSeries(
          METRICS.map((m) => m.key),
          since,
          until,
          granularity,
        );

        const newApiSeries: Partial<Record<MetricKey, ChartSeriesResponse | null>> = {};
        for (const resp of seriesResp) {
          // Map backend key back to app key
          const appKey = METRICS.find((m) =>
            m.key.toLowerCase() === resp.metricKey ||
            m.key.toLowerCase().replace(/_/g, '') === resp.metricKey
          )?.key;
          if (appKey) {
            newApiSeries[appKey] = resp;
          }
        }
        setApiSeriesByKey(newApiSeries);
      } catch (e) {
        // Non-fatal: fall back to local SQLite data
        console.warn('[loadApiChart] Failed to fetch from backend, using local data:', e);
      } finally {
        if (!silent) setApiLoading(false);
      }
    },
    [range, periodOffset]
  );

  // SQLite GROUP BY aggregation for 1d (hourly) and 1w (daily) charts.
  // Per spec: SQL GROUP BY + AVG() ép nén data trực tiếp trong query.
  // Real-time, xem offline được — server không cần.
  const loadLocalAggregatedChart = useCallback(
    async (silent = false) => {
      if (!['1d', '1w'].includes(range)) return;
      if (!silent) setLocalAggLoading(true);
      try {
        await store.init();
        const { since, until } = windowForRange(range, periodOffset);
        const aggFn = range === '1d' ? store.aggregateByHour.bind(store) : store.aggregateByDay.bind(store);

        const keys = METRICS.map((m) => m.key);
        const results = await Promise.all(
          keys.map((k) => aggFn(k as any, since, until))
        );

        const newLocalAgg: Partial<Record<MetricKey, ChartDataPoint[]>> = {};
        keys.forEach((k, i) => {
          const rows = results[i];
          newLocalAgg[k] = rows.map((r) => ({
            bucket: new Date(r.bucket).toISOString(),
            avg: r.avg,
            min: r.min,
            max: r.max,
            count: r.count,
            topSource: r.topSource,
            topQuality: null,
            gap: false,
          }));
        });
        setLocalAggByKey(newLocalAgg);
      } catch (e) {
        console.warn('[loadLocalAggregatedChart] SQLite aggregation failed:', e);
      } finally {
        if (!silent) setLocalAggLoading(false);
      }
    },
    [range, periodOffset, store]
  );

  useFocusEffect(
    useCallback(() => {
      void load(false);
      void loadApiChart(false);
      void loadLocalAggregatedChart(false);
      const iv = setInterval(() => {
        void load(true);
        void loadApiChart(true);
        void loadLocalAggregatedChart(true);
      }, 15000);
      return () => clearInterval(iv);
    }, [load, loadApiChart, loadLocalAggregatedChart])
  );

  useEffect(() => { void load(false); }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([load(false), loadApiChart(false), loadLocalAggregatedChart(false)]);
    setRefreshing(false);
  }, [load, loadApiChart, loadLocalAggregatedChart]);

  // Manual save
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
      const payload: BoraclePayload = {
        device_id: 'MANUAL_ENTRY',
        device_name: 'MANUAL_ENTRY',
        metric_type: selectedKey as BoracleMetricType,
        payload: {
          value: config.hasSecondary ? (secondary ?? value) : value,
          secondary_values: secVals,
        },
        unit: (lang === 'vi' ? config.unitVi : config.unitEn) as BoraclePayload['unit'],
        timestamp,
      };
      await store.batchInsert([payload], { skipContractValidation: true });
      void load(false);
    },
    [config, selectedKey, store, load, lang]
  );

  // Delete
  const handleDelete = useCallback(
    async (dbId: number) => {
      await store.softDeletePayload(dbId);
      void load(false);
    },
    [store, load]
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

  // Routing theo spec:
  //   1d / 1w  → SQLite GROUP BY + AVG()  (offline-first, real-time)
  //   1m / 3m / 6m / 1y → Backend Clean DB API (server gánh data lớn)
  const useApiData = ['1m', '3m', '6m', '1y'].includes(range);
  const useLocalAgg = ['1d', '1w'].includes(range);
  const apiSeriesForKey = apiSeriesByKey[selectedKey];
  const localAggForKey = localAggByKey[selectedKey];

  // Normalize a source string to SourceKey for consistent comparison
  const toSourceKey = (src: string | null | undefined): string => {
    if (!src) return 'DEFAULT';
    const upper = src.toUpperCase();
    if (upper.includes('APPLE') || upper.includes('HEALTHKIT')) return 'HEALTH_KIT';
    if (upper.includes('HEALTH_CONNECT')) return 'HEALTH_CONNECT';
    if (upper.includes('POLAR') || upper.includes('HR10')) return 'POLAR_H10';
    if (upper.includes('BLE') && !upper.includes('POLAR')) return 'BLE';
    if (upper.includes('MANUAL')) return 'MANUAL_ENTRY';
    if (upper.includes('DERIVED')) return 'DERIVED';
    return 'DEFAULT';
  };

  const chartDisplayPoints = useMemo((): ChartDataPoint[] | null => {
    const { since, until } = windowForRange(range, periodOffset);

    if (useApiData && apiSeriesForKey?.points) {
      const filtered = sourceFilter === 'ALL'
        ? apiSeriesForKey.points
        : apiSeriesForKey.points.filter((p) => toSourceKey(p.topSource) === sourceFilter);
      return filtered.length > 0 ? filtered : null;
    }
    if (useLocalAgg && localAggForKey) {
      const filtered = sourceFilter === 'ALL'
        ? localAggForKey
        : localAggForKey.filter((p) => toSourceKey(p.topSource) === sourceFilter);
      return filtered.length > 0 ? filtered : null;
    }
    // Fallback: raw client-side process (chỉ khi SQLite aggregation thất bại)
    const raw: RawSeriesPoint[] = filteredSeries.map((p) => ({
      ts: p.ts,
      value: p.value,
      sourceKey: p.sourceKey,
      unit: p.unit,
      secondary: p.secondary,
      note: p.note,
      dbId: p.dbId,
    }));
    return processRawSeriesForChart(raw, range, since, until);
  }, [useApiData, apiSeriesForKey, useLocalAgg, localAggForKey, filteredSeries, range, periodOffset, sourceFilter]);

  const chartLoading = loading || (useApiData && apiLoading) || (useLocalAgg && localAggLoading);

  const filteredSources = useMemo(() => {
    const s = new Set<string>();
    filteredSeries.forEach((p) => s.add(p.sourceKey));
    return Array.from(s);
  }, [filteredSeries]);

  const selfInsight = useMemo(() => {
    if (filteredSeries.length < 1) return null;
    if (filteredSeries.length === 1) {
      return {
        icon: 'info' as keyof typeof MaterialIcons.glyphMap,
        color: '#94a3b8',
        title: lang === 'vi' ? 'Cần thêm dữ liệu' : 'Need more data',
        text: lang === 'vi'
          ? 'Thêm ít nhất 1 chỉ số nữa để so sánh với chính mình.'
          : 'Add at least 1 more reading to compare with yourself.',
      };
    }
    const latestPoint = filteredSeries[filteredSeries.length - 1];
    const previous = filteredSeries.slice(0, -1);
    const average = previous.reduce((sum, point) => sum + point.value, 0) / previous.length;
    const delta = latestPoint.value - average;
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
  }, [config, filteredSeries, lang]);

  useEffect(() => {
    if (sourceFilter !== 'ALL' && !activeSources.includes(sourceFilter)) {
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

            {/* Range chips */}
            <View style={styles.rangeRow}>
              {RANGE_OPTIONS.map((r) => (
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
              onNext={() => setPeriodOffset((p) => Math.max(0, p - 1))}
            />

            {activeSources.length >= 1 && (
              <View style={styles.sourceFilterWrap}>
                <Text style={[styles.sourceFilterLabel, { color: textSecondary }]}>
                  {lang === 'vi' ? 'Xem theo nguồn' : 'Filter by source'}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.sourceFilterRow}
                >
                  {['ALL', ...activeSources].map((key) => {
                    const src = key === 'ALL'
                      ? { color: config.accent, bgColor: `${config.accent}18`, labelVi: 'Tất cả', labelEn: 'All' }
                      : (SOURCE_CONFIG[key] ?? SOURCE_CONFIG.DEFAULT);
                    const active = sourceFilter === key;
                    return (
                      <Pressable
                        key={key}
                        style={[
                          styles.sourceFilterChip,
                          {
                            backgroundColor: active
                              ? (isDark ? `${src.color}22` : '#ffffff')
                              : (isDark ? '#172033' : '#ffffff'),
                            borderColor: active ? src.color : borderColor,
                          },
                        ]}
                        onPress={() => setSourceFilter(key)}
                      >
                        <View style={[styles.srcDotSm, { backgroundColor: src.color }]} />
                        <Text style={[styles.sourceFilterText, { color: active ? src.color : textSecondary }]}>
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

            {/* Chart */}
            <View style={[styles.chartWrap, { backgroundColor: isDark ? '#0c1724' : '#ffffff', borderColor }]}>
              {chartLoading || loading ? (
                <View style={styles.chartLoading}>
                  <View style={[styles.chartShimmer, { backgroundColor: isDark ? '#1e293b' : '#e2e8f0' }]} />
                </View>
              ) : filteredSeries.length === 0 ? (
                <View style={styles.chartEmpty}>
                  <MaterialIcons name="show-chart" size={36} color={isDark ? '#1e293b' : '#e2e8f0'} />
                  <Text style={[styles.chartEmptyText, { color: textSecondary }]}>
                    {series.length === 0
                      ? (lang === 'vi' ? 'Chưa có dữ liệu' : 'No data yet')
                      : (lang === 'vi' ? 'Nguồn này chưa có dữ liệu trong khoảng đang xem' : 'No data from this source in this range')}
                  </Text>
                </View>
              ) : (
                <>
                  <SourceLegend sources={filteredSources} lang={lang} />
                  {chartDisplayPoints != null && chartDisplayPoints.length > 0 ? (
                  <VitalChart
                    points={chartDisplayPoints}
                    config={config}
                    selectedPoint={selectedPoint}
                    onSelectPoint={setSelectedPoint}
                    width={chartW}
                    height={chartH}
                    lang={lang}
                    range={range}
                  />
                  ) : (
                    <View style={styles.chartEmpty}>
                      <MaterialIcons name="show-chart" size={36} color={isDark ? '#1e293b' : '#e2e8f0'} />
                      <Text style={[styles.chartEmptyText, { color: textSecondary }]}>
                        {lang === 'vi' ? 'Chưa có dữ liệu' : 'No data available'}
                      </Text>
                    </View>
                  )}
                </>
              )}
            </View>

            {/* Stats */}
            <StatsRow points={filteredSeries} config={config} lang={lang} />
          </View>

          {/* ── History Log ─────────────────────────────────────── */}
          <View style={[styles.logCard, { backgroundColor: historyBg, borderColor: historyLine }]}>
            <View style={styles.logCardHeader}>
              <Text style={[styles.logCardTitle, { color: historyTextPrimary }]}>
                {lang === 'vi' ? 'Nhật ký' : 'History'}
              </Text>
              <Text style={[styles.logCardCount, { color: historyTextSecondary }]}>
                {filteredSeries.length > 0
                  ? lang === 'vi'
                    ? `${filteredSeries.length} bản ghi · vuốt trái để xóa, phải để sửa`
                    : `${filteredSeries.length} records · swipe left to delete, right to edit`
                  : ''}
              </Text>
            </View>

            {filteredSeries.length === 0 ? (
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
                const reversed = filteredSeries.slice(-20).reverse();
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
        onClose={() => setShowManual(false)}
        onSave={handleSave}
        lang={lang}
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
  chartLoading: { height: 200, justifyContent: 'center' },
  chartShimmer: { height: 160, borderRadius: 12, marginHorizontal: 8, opacity: 0.5 },
  chartEmpty: { height: 200, alignItems: 'center', justifyContent: 'center', gap: 8 },
  chartEmptyText: { fontSize: 13, fontWeight: '600' },

  // Legend
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 4, paddingHorizontal: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendText: { fontSize: 11, fontWeight: '600' },
  srcDotSm: { width: 7, height: 7, borderRadius: 3.5 },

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

  // Bottom Sheet
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 20, paddingTop: 12, paddingBottom: 36,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 24, elevation: 20,
  },
  sheetHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#cbd5e1', alignSelf: 'center', marginBottom: 16 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  sheetIconWrap: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { fontSize: 18, fontWeight: '800' },
  sheetSubtitle: { fontSize: 12, fontWeight: '600' },
  sheetClose: { marginLeft: 'auto', padding: 4 },
  warningBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: '#fffbeb', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8,
    marginBottom: 12,
  },
  warningText: { fontSize: 13, color: '#d97706', fontWeight: '600', flex: 1 },
  sheetFields: { gap: 14 },
  fieldGroup: { gap: 5 },
  fieldLabel: { fontSize: 11, fontWeight: '700', color: '#64748b', letterSpacing: 0.3, textTransform: 'uppercase' },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  valueInput: {
    flex: 1, borderWidth: 1.5, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, fontWeight: '600',
  },
  timeQuickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  timeQuickBtn: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  timeQuickText: { fontSize: 12, fontWeight: '800' },
  noteInput: { minHeight: 60, textAlignVertical: 'top' },
  unitBadge: {
    borderRadius: 8, backgroundColor: '#f1f5f9',
    paddingHorizontal: 10, paddingVertical: 8,
    fontSize: 13, fontWeight: '700', color: '#64748b',
  },
  sheetSourceRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, marginBottom: 4 },
  sheetSourceText: { fontSize: 11, fontWeight: '600' },
  sheetActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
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
});
