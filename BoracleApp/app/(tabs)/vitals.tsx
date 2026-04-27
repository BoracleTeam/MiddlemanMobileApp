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
import { useFocusEffect } from '@react-navigation/native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';

import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';

type MetricRange = '1d' | '1w' | '1m' | '3m' | '6m';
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
  dbId?: number;
};

// ─── Source Color Palette ──────────────────────────────────────────────────────

type SourceInfo = { color: string; bgColor: string; labelVi: string; labelEn: string };

const SOURCES: Record<string, SourceInfo> = {
  BLE:           { color: '#3b82f6', bgColor: '#dbeafe', labelVi: 'Thiết bị đeo',   labelEn: 'Wearable' },
  POLAR_H10:     { color: '#2563eb', bgColor: '#dbeafe', labelVi: 'Polar H10',      labelEn: 'Polar H10' },
  HEALTHKIT:     { color: '#10b981', bgColor: '#d1fae5', labelVi: 'Apple Health',   labelEn: 'Apple Health' },
  HEALTHCONNECT: { color: '#06b6d4', bgColor: '#cffafe', labelVi: 'Health Connect', labelEn: 'Health Connect' },
  MANUAL_ENTRY:  { color: '#f59e0b', bgColor: '#fef3c7', labelVi: 'Nhập tay',       labelEn: 'Manual' },
  DERIVED:       { color: '#6366f1', bgColor: '#e0e7ff', labelVi: 'Suy ra',         labelEn: 'Derived' },
  DEFAULT:       { color: '#94a3b8', bgColor: '#f1f5f9', labelVi: 'Khác',           labelEn: 'Other' },
};

function resolveSourceKey(payload: BoraclePayload): string {
  const name = `${payload.device_name ?? ''} ${payload.device_id ?? ''}`.toLowerCase();
  const src = (payload as any).source ?? '';
  if (name.includes('polar') || name.includes('hr10')) return 'POLAR_H10';
  if (src === 'MANUAL_ENTRY' || src === 'manual' || name.includes('manual')) return 'MANUAL_ENTRY';
  if (src === 'DERIVED' || name.includes('derived')) return 'DERIVED';
  if (src === 'HEALTHCONNECT') return 'HEALTHCONNECT';
  if (src === 'HEALTH_KIT' || name.includes('healthkit') || name.includes('apple')) return 'HEALTHKIT';
  if (name.includes('ble') || name.includes('boracle') || name.includes('nordic')) return 'BLE';
  return 'DEFAULT';
}

function resolveSourceInfo(payload: BoraclePayload): SourceInfo {
  return SOURCES[resolveSourceKey(payload)] ?? SOURCES.DEFAULT;
}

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

const RANGE_OPTIONS: MetricRange[] = ['1d', '1w', '1m'];
const RANGE_LABELS_VI: Record<MetricRange, string> = { '1d': 'Hôm nay', '1w': 'Tuần này', '1m': 'Tháng này', '3m': '3 tháng', '6m': '6 tháng' };
const RANGE_LABELS_EN: Record<MetricRange, string> = { '1d': 'Today', '1w': 'This week', '1m': 'This month', '3m': '3 mo', '6m': '6 mo' };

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

function getNumericPayloadValue(payload: BoraclePayload | null): number | null {
  const value = payload?.payload?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeHeightMeters(height: number): number | null {
  if (!Number.isFinite(height) || height <= 0) return null;
  return height > 3 ? height / 100 : height;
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

function buildPath(points: SeriesPoint[], w: number, h: number, pad = 16) {
  if (points.length === 0) return { line: '', area: '', dots: [] as { x: number; y: number; i: number }[] };
  const vals = points.map((p) => p.value);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = Math.max(1, hi - lo);
  const uw = Math.max(1, w - pad * 2);
  const uh = Math.max(1, h - pad * 2);
  const stepX = points.length > 1 ? uw / (points.length - 1) : 0;

  const dots = points.map((_, i) => ({
    x: pad + i * stepX,
    y: pad + (1 - (points[i].value - lo) / span) * uh,
    i,
  }));

  const line = dots.map((d, i) => `${i === 0 ? 'M' : 'L'}${d.x.toFixed(1)},${d.y.toFixed(1)}`).join(' ');
  const area = `${line} L${(pad + uw).toFixed(1)},${(pad + uh).toFixed(1)} L${pad},${(pad + uh).toFixed(1)} Z`;
  return { line, area, dots };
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
  const srcInfo = payload ? resolveSourceInfo(payload) : null;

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

// ─── Chart ────────────────────────────────────────────────────────────────────

function VitalChart({
  points,
  config,
  selectedPoint,
  onSelectPoint,
  width,
  height,
  lang,
}: {
  points: SeriesPoint[];
  config: MetricConfig;
  selectedPoint: SeriesPoint | null;
  onSelectPoint: (p: SeriesPoint | null) => void;
  width: number;
  height: number;
  lang: 'vi' | 'en';
}) {
  const isDark = useColorScheme() === 'dark';
  const { line, area, dots } = useMemo(() => buildPath(points, width, height), [points, width, height]);
  const vals = points.map((p) => p.value);
  const lo = vals.length > 0 ? Math.min(...vals) : 0;
  const hi = vals.length > 0 ? Math.max(...vals) : 100;
  const span = Math.max(1, hi - lo);

  const midY = 16 + (1 - ((lo + hi) / 2 - lo) / span) * (height - 32);
  const topY = 16;
  const botY = height - 16;

  const pad = 16;
  const uw = width - pad * 2;

  const labelTop = hi.toLocaleString('vi-VN', { maximumFractionDigits: 0 });
  const labelBot = lo.toLocaleString('vi-VN', { maximumFractionDigits: 0 });

  return (
    <Pressable onPress={() => onSelectPoint(null)}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Defs>
          <LinearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={config.accent} stopOpacity={0.18} />
            <Stop offset="100%" stopColor={config.accent} stopOpacity={0.01} />
          </LinearGradient>
        </Defs>

        {/* Grid lines */}
        <Line x1={pad} y1={topY} x2={pad + uw} y2={topY} stroke={isDark ? '#1e293b' : '#e2e8f0'} strokeWidth={1} />
        <Line x1={pad} y1={midY} x2={pad + uw} y2={midY} stroke={isDark ? '#1e293b' : '#e2e8f0'} strokeWidth={1} strokeDasharray="4 4" />
        <Line x1={pad} y1={botY} x2={pad + uw} y2={botY} stroke={isDark ? '#1e293b' : '#e2e8f0'} strokeWidth={1} />

        {/* Y-axis labels */}
        <SvgText x={pad - 4} y={topY + 4} fontSize={9} fill={isDark ? '#475569' : '#94a3af'} textAnchor="end">{labelTop}</SvgText>
        <SvgText x={pad - 4} y={botY + 4} fontSize={9} fill={isDark ? '#475569' : '#94a3af'} textAnchor="end">{labelBot}</SvgText>

        {/* Area fill */}
        {area && <Path d={area} fill="url(#areaGrad)" />}

        {/* Line */}
        {line && (
          <Path
            d={line}
            fill="none"
            stroke={config.accent}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Dots */}
        {dots.map((dot) => {
          const pt = points[dot.i];
          const srcKey = pt?.sourceKey ?? 'DEFAULT';
          const srcColor = SOURCES[srcKey]?.color ?? SOURCES.DEFAULT.color;
          const isSelected = selectedPoint?.ts === pt?.ts;
          const r = isSelected ? 7 : 4;
          return (
            <Circle
              key={dot.i}
              cx={dot.x}
              cy={dot.y}
              r={r}
              fill={srcColor}
              stroke="#fff"
              strokeWidth={isSelected ? 2.5 : 1.5}
              onPress={() => onSelectPoint(pt ?? null)}
            />
          );
        })}

        {/* Selected ring */}
        {selectedPoint && (() => {
          const idx = points.findIndex((p) => p.ts === selectedPoint.ts);
          if (idx < 0) return null;
          const dot = dots[idx];
          return (
            <Circle
              cx={dot.x}
              cy={dot.y}
              r={12}
              fill="none"
              stroke={config.accent}
              strokeWidth={1.5}
              opacity={0.35}
            />
          );
        })()}
      </Svg>

      {/* Tooltip */}
      {selectedPoint && (() => {
        const idx = points.findIndex((p) => p.ts === selectedPoint.ts);
        const dot = dots[idx];
        if (!dot) return null;
        const srcInfo = SOURCES[selectedPoint.sourceKey] ?? SOURCES.DEFAULT;
        const tooltipX = Math.max(8, Math.min(dot.x - 72, width - 160));
        return (
          <View style={[styles.tooltip, { left: tooltipX, top: Math.max(0, dot.y - 95) }]}>
            <Text style={[styles.tooltipValue, { color: srcInfo.color }]}>
              {formatValue(config.key, selectedPoint.value, selectedPoint.secondary ?? null, config, lang)}
            </Text>
            <Text style={styles.tooltipTime}>
              {formatDate(selectedPoint.ts, lang)} · {formatTime(selectedPoint.ts, lang)}
            </Text>
            <View style={styles.tooltipSrc}>
              <View style={[styles.srcDotSm, { backgroundColor: srcInfo.color }]} />
              <Text style={[styles.tooltipSrcText, { color: srcInfo.color }]}>
                {lang === 'vi' ? srcInfo.labelVi : srcInfo.labelEn}
              </Text>
            </View>
          </View>
        );
      })()}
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
            <View style={[styles.srcDotSm, { backgroundColor: SOURCES.MANUAL_ENTRY.color }]} />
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
        <View key={p.label} style={[styles.statPill, { backgroundColor: isDark ? '#1e293b' : '#f8fafc', borderColor: isDark ? '#1e293b' : '#e2e8f0' }]}>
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
        const src = SOURCES[key] ?? SOURCES.DEFAULT;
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

// ─── Swipeable Log Row ────────────────────────────────────────────────────────

function SwipeableRow({
  point,
  config,
  lang,
  onDelete,
}: {
  point: SeriesPoint;
  config: MetricConfig;
  lang: 'vi' | 'en';
  onDelete: (dbId: number) => void;
}) {
  const isDark = useColorScheme() === 'dark';
  const tx = useRef(new Animated.Value(0)).current;
  const open = useRef(false);
  const srcInfo = SOURCES[point.sourceKey] ?? SOURCES.DEFAULT;

  const close = useCallback(() => {
    Animated.spring(tx, { toValue: 0, friction: 8, useNativeDriver: true }).start();
    open.current = false;
  }, [tx]);

  const openDelete = useCallback(() => {
    Animated.spring(tx, { toValue: -82, friction: 8, useNativeDriver: true }).start();
    open.current = true;
  }, [tx]);

  const panResponder = useMemo(
    () => PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderMove: (_, gesture) => {
        const base = open.current ? -82 : 0;
        const next = Math.max(-96, Math.min(0, base + gesture.dx));
        tx.setValue(next);
      },
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dx < -28 || gesture.vx < -0.45) {
          openDelete();
        } else if (gesture.dx > 20 || gesture.vx > 0.35) {
          close();
        } else {
          if (open.current) {
            openDelete();
          } else {
            close();
          }
        }
      },
    }),
    [close, openDelete, tx]
  );

  const del = () => {
    Animated.timing(tx, { toValue: -400, duration: 200, useNativeDriver: true }).start(() => {
      if (point.dbId != null) onDelete(point.dbId);
    });
  };

  return (
    <View style={styles.logRow}>
      <Pressable style={styles.logDelBtn} onPress={del}>
        <MaterialIcons name="delete" size={16} color="#fff" />
      </Pressable>
      <Animated.View
        {...panResponder.panHandlers}
        style={[styles.logContent, { backgroundColor: isDark ? '#1e293b' : '#fff', transform: [{ translateX: tx }], borderColor: isDark ? '#1e293b' : '#f1f5f9' }]}
      >
        <Pressable style={styles.logInner} onPress={open.current ? close : openDelete}>
          <View style={{ flex: 1 }}>
            <View style={styles.logTopRow}>
              <Text style={[styles.logTime, { color: isDark ? '#475569' : '#94a3af' }]}>
                {formatDate(point.ts, lang)} · {formatTime(point.ts, lang)}
              </Text>
              <View style={[styles.srcBadge, { backgroundColor: srcInfo.bgColor }]}>
                <View style={[styles.srcDotSm, { backgroundColor: srcInfo.color }]} />
                <Text style={[styles.srcBadgeText, { color: srcInfo.color }]}>
                  {lang === 'vi' ? srcInfo.labelVi : srcInfo.labelEn}
                </Text>
              </View>
            </View>
            <Text style={[styles.logVal, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>
              {formatValue(config.key, point.value, point.secondary ?? null, config, lang)}
            </Text>
          </View>
          <MaterialIcons name="chevron-left" size={16} color={isDark ? '#334155' : '#e2e8f0'} />
        </Pressable>
      </Animated.View>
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
    return '';
  }, [range, offset, lang]);

  return (
    <View style={styles.periodNav}>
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

export default function VitalsScreen() {
  const { language } = useAppPreferences();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const lang: 'vi' | 'en' = language === 'vi' ? 'vi' : 'en';

  const store = useMemo(() => new SqlitePayloadStore(), []);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<number | null>(null);
  const [searchText, setSearchText] = useState('');
  const [showOnlyWithData, setShowOnlyWithData] = useState(false);

  const [latestByKey, setLatestByKey] = useState<Partial<Record<MetricKey, BoraclePayload | null>>>({});

  const load = useCallback(
    async (silent = false) => {
      if (!silent) { setError(null); setLoading(true); }
      try {
        await store.init();

        const keys = METRICS.map((m) => m.key);
        const [latestResults, syncedAt] = await Promise.all([
          Promise.all(keys.map((k) => store.latestByMetric(k as any))),
          store.latestPayloadTimestamp(),
        ]);

        const newLatest: Partial<Record<MetricKey, BoraclePayload | null>> = {};

        keys.forEach((k, i) => {
          newLatest[k] = latestResults[i];
        });

        if (!newLatest.BODY_MASS_INDEX) {
          newLatest.BODY_MASS_INDEX = buildDerivedBmiPayload(
            newLatest.WEIGHT ?? null,
            newLatest.HEIGHT ?? null
          );
        }

        setLatestByKey(newLatest);
        setLastSynced(syncedAt);
      } catch (e) {
        setError(e instanceof Error ? e.message : lang === 'vi' ? 'Không tải được dữ liệu' : 'Failed to load');
      } finally {
        setLoading(false);
      }
    },
    [store, lang]
  );

  useFocusEffect(
    useCallback(() => {
      void load(false);
      const iv = setInterval(() => void load(true), 15000);
      return () => clearInterval(iv);
    }, [load])
  );

  useEffect(() => { void load(false); }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load(false);
    setRefreshing(false);
  }, [load]);

  // Search
  const filteredMetrics = useMemo(() => {
    const q = searchText.toLowerCase().trim();
    if (!q) return null;
    return METRICS.filter(
      (m) => m.labelVi.toLowerCase().includes(q) || m.labelEn.toLowerCase().includes(q)
    );
  }, [searchText]);

  const hasMetricData = useCallback(
    (metricKey: MetricKey) => Boolean(latestByKey[metricKey]),
    [latestByKey]
  );

  const groupedMetrics = useMemo(
    () => SECTIONS.map((section) => ({
      ...section,
      metrics: METRICS.filter((m) => m.sectionKey === section.key)
        .filter((m) => !showOnlyWithData || hasMetricData(m.key)),
    })).filter((section) => section.metrics.length > 0),
    [hasMetricData, showOnlyWithData]
  );

  const todaySummary = useMemo(() => {
    const items: { icon: keyof typeof MaterialIcons.glyphMap; text: string; color: string }[] = [];
    const heartRate = latestByKey.HEART_RATE;
    const steps = latestByKey.STEP_COUNT;
    const bloodPressure = latestByKey.BLOOD_PRESSURE;
    const bmi = latestByKey.BODY_MASS_INDEX;

    if (heartRate) {
      const value = getMetricValue('HEART_RATE', heartRate).value;
      if (value != null) {
        items.push({
          icon: 'favorite',
          color: '#ef4444',
          text: lang === 'vi'
            ? `Nhịp tim gần nhất ${Math.round(value)} nhịp/phút`
            : `Latest heart rate ${Math.round(value)} bpm`,
        });
      }
    }

    if (steps) {
      const value = getMetricValue('STEP_COUNT', steps).value;
      if (value != null) {
        items.push({
          icon: 'directions-walk',
          color: '#14b8a6',
          text: lang === 'vi'
            ? `Bạn đã ghi nhận ${Math.round(value).toLocaleString('vi-VN')} bước`
            : `${Math.round(value).toLocaleString('en-US')} steps recorded`,
        });
      }
    }

    if (bloodPressure) {
      const value = getMetricValue('BLOOD_PRESSURE', bloodPressure);
      if (value.value != null) {
        items.push({
          icon: 'monitor-heart',
          color: '#f97316',
          text: lang === 'vi'
            ? `Huyết áp gần nhất ${value.secondary ?? Math.round(value.value)}`
            : `Latest blood pressure ${value.secondary ?? Math.round(value.value)}`,
        });
      }
    }

    if (bmi) {
      const value = getMetricValue('BODY_MASS_INDEX', bmi).value;
      const source = resolveSourceKey(bmi);
      if (value != null) {
        items.push({
          icon: 'straighten',
          color: '#6366f1',
          text: lang === 'vi'
            ? `BMI ${value.toFixed(1)}${source === 'DERIVED' ? ' - suy ra từ chiều cao và cân nặng' : ''}`
            : `BMI ${value.toFixed(1)}${source === 'DERIVED' ? ' - derived from height and weight' : ''}`,
        });
      }
    }

    const abnormalCount = METRICS.reduce((count, metric) => {
      const payload = latestByKey[metric.key];
      const value = payload ? getMetricValue(metric.key, payload).value : null;
      if (value == null || !metric.range) return count;
      return value < metric.range[0] || value > metric.range[1] ? count + 1 : count;
    }, 0);

    if (abnormalCount > 0) {
      items.unshift({
        icon: 'info-outline',
        color: '#f59e0b',
        text: lang === 'vi'
          ? `${abnormalCount} chỉ số có vẻ hơi khác thường, bạn nên xem lại`
          : `${abnormalCount} number${abnormalCount > 1 ? 's look' : ' looks'} unusual`,
      });
    }

    return items.slice(0, 4);
  }, [lang, latestByKey]);

  const suggestions = useMemo(() => {
    const next: { icon: keyof typeof MaterialIcons.glyphMap; text: string; metricKey: MetricKey }[] = [];
    if (!latestByKey.BODY_MASS_INDEX && latestByKey.WEIGHT && !latestByKey.HEIGHT) {
      next.push({
        icon: 'height',
        metricKey: 'HEIGHT',
        text: lang === 'vi'
          ? 'Thêm chiều cao để app tự tính BMI cho bạn'
          : 'Add height so the app can derive BMI for you',
      });
    }
    if (!latestByKey.BODY_MASS_INDEX && latestByKey.HEIGHT && !latestByKey.WEIGHT) {
      next.push({
        icon: 'fitness-center',
        metricKey: 'WEIGHT',
        text: lang === 'vi'
          ? 'Thêm cân nặng để app tự tính BMI cho bạn'
          : 'Add weight so the app can derive BMI for you',
      });
    }
    if (latestByKey.BLOOD_PRESSURE_SYSTOLIC && !latestByKey.BLOOD_PRESSURE_DIASTOLIC) {
      next.push({
        icon: 'water-drop',
        metricKey: 'BLOOD_PRESSURE_DIASTOLIC',
        text: lang === 'vi'
          ? 'Bạn có số huyết áp trên, thêm số dưới để theo dõi đủ hơn'
          : 'Add the lower blood pressure number for a complete reading',
      });
    }
    return next.slice(0, 2);
  }, [lang, latestByKey]);

  const openMetric = useCallback((metricKey: MetricKey) => {
    router.push({
      pathname: '/vitals/[metricKey]',
      params: { metricKey },
    });
  }, []);

  const bg = isDark ? '#0a0e1a' : '#f0f2f8';
  const cardBg = isDark ? '#0f172a' : '#ffffff';
  const textPrimary = isDark ? '#f1f5f9' : '#0f172a';
  const textSecondary = isDark ? '#64748b' : '#64748b';
  const borderColor = isDark ? '#1e293b' : '#e2e8f0';

  return (
    <View style={{ flex: 1, backgroundColor: bg }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Page Header ───────────────────────────────────────── */}
        <View style={styles.pageHeader}>
          <View style={styles.pageHeaderTop}>
            <View style={[styles.headerIconWrap, { backgroundColor: isDark ? '#1e293b' : '#e0f2fe' }]}>
              <MaterialIcons name="monitor-heart" size={21} color={isDark ? '#38bdf8' : '#0284c7'} />
            </View>
            <View style={styles.headerCopy}>
              <Text style={[styles.headerKicker, { color: isDark ? '#38bdf8' : '#0284c7' }]}>
                {lang === 'vi' ? 'Chỉ số sức khỏe' : 'Vitals'}
              </Text>
              <Text style={[styles.pageTitle, { color: textPrimary }]}>
                {lang === 'vi' ? 'Sổ sức khỏe của bạn' : 'Your Health Notebook'}
              </Text>
              <Text style={[styles.pageSubtitle, { color: textSecondary }]}>
                {lang === 'vi' ? 'Tìm, xem nhanh và ghi lại các chỉ số hằng ngày.' : 'Find, review, and record your daily numbers.'}
              </Text>
            </View>
            {lastSynced && (
              <View style={[styles.syncBadge, { backgroundColor: isDark ? '#1e293b' : '#eef2ff' }]}>
                <MaterialIcons name="sync" size={12} color="#6366f1" />
                <Text style={[styles.syncText, { color: '#6366f1' }]}>
                  {formatAgo(lastSynced, lang)}
                </Text>
              </View>
            )}
          </View>
        </View>

        <View style={[styles.todayCard, { backgroundColor: cardBg, borderColor }]}>
          <View style={styles.todayHeader}>
            <View>
              <Text style={[styles.todayTitle, { color: textPrimary }]}>
                {lang === 'vi' ? 'Tóm tắt hôm nay' : 'Today at a glance'}
              </Text>
              <Text style={[styles.todaySubtitle, { color: textSecondary }]}>
                {lang === 'vi' ? 'Những điều đáng chú ý từ dữ liệu mới nhất.' : 'A quick read from your latest numbers.'}
              </Text>
            </View>
            <MaterialIcons name="auto-awesome" size={20} color="#f59e0b" />
          </View>
          {todaySummary.length > 0 ? (
            <View style={styles.todayList}>
              {todaySummary.map((item, index) => (
                <View key={`${item.text}-${index}`} style={styles.todayItem}>
                  <View style={[styles.todayIcon, { backgroundColor: `${item.color}18` }]}>
                    <MaterialIcons name={item.icon} size={16} color={item.color} />
                  </View>
                  <Text style={[styles.todayText, { color: textPrimary }]}>{item.text}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={[styles.todayEmpty, { color: textSecondary }]}>
              {lang === 'vi' ? 'Chưa có dữ liệu mới để tóm tắt.' : 'No recent numbers to summarize yet.'}
            </Text>
          )}
        </View>

        {suggestions.length > 0 && (
          <View style={styles.suggestionRow}>
            {suggestions.map((item) => (
              <Pressable
                key={item.metricKey}
                style={[styles.suggestionCard, { backgroundColor: isDark ? '#111827' : '#fff7ed', borderColor: isDark ? '#1f2937' : '#fed7aa' }]}
                onPress={() => openMetric(item.metricKey)}
              >
                <MaterialIcons name={item.icon} size={18} color="#f97316" />
                <Text style={styles.suggestionText}>{item.text}</Text>
                <MaterialIcons name="chevron-right" size={18} color="#f97316" />
              </Pressable>
            ))}
          </View>
        )}

        {/* ── Search ─────────────────────────────────────────────── */}
        <View style={styles.searchWrap}>
          <View style={[styles.searchBar, { backgroundColor: cardBg, borderColor }]}>
            <MaterialIcons name="search" size={17} color={textSecondary} />
            <TextInput
              style={[styles.searchInput, { color: textPrimary }]}
              placeholder={lang === 'vi' ? 'Tìm chỉ số...' : 'Search metrics...'}
              placeholderTextColor={textSecondary}
              value={searchText}
              onChangeText={setSearchText}
            />
            {searchText.length > 0 && (
              <Pressable onPress={() => setSearchText('')}>
                <MaterialIcons name="close" size={16} color={textSecondary} />
              </Pressable>
            )}
          </View>
        </View>

        <View style={styles.viewModeRow}>
          <Text style={[styles.viewModeText, { color: textSecondary }]}>
            {showOnlyWithData
              ? lang === 'vi' ? 'Đang chỉ hiện chỉ số có dữ liệu' : 'Showing only your numbers'
              : lang === 'vi' ? 'Đang hiện tất cả chỉ số' : 'Showing all metrics'}
          </Text>
          <Pressable
            style={[
              styles.viewModeToggle,
              { backgroundColor: showOnlyWithData ? '#0284c7' : (isDark ? '#1e293b' : '#e2e8f0') },
            ]}
            onPress={() => setShowOnlyWithData((value) => !value)}
          >
            <View
              style={[
                styles.viewModeThumb,
                showOnlyWithData && { transform: [{ translateX: 18 }] },
              ]}
            />
          </Pressable>
        </View>

        {/* ── Search Results ──────────────────────────────────────── */}
        {filteredMetrics ? (
          <View style={[styles.sectionCard, { backgroundColor: cardBg, marginHorizontal: 16 }]}>
            <Text style={[styles.sectionCardTitle, { color: textPrimary }]}>
              {lang === 'vi' ? 'Kết quả tìm kiếm' : 'Search Results'}
            </Text>
            {filteredMetrics.length === 0 ? (
              <View style={styles.emptyCenter}>
                <MaterialIcons name="search-off" size={28} color={isDark ? '#334155' : '#cbd5e1'} />
                <Text style={[styles.emptyText, { color: textSecondary }]}>
                  {lang === 'vi' ? 'Không tìm thấy' : 'No results'}
                </Text>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {filteredMetrics.map((m) => {
                  return (
                    <MetricNotebookRow
	                      key={m.key}
	                      config={m}
	                      payload={latestByKey[m.key] ?? null}
	                      lang={lang}
	                      onPress={() => { setSearchText(''); openMetric(m.key); }}
	                    />
                  );
                })}
              </View>
            )}
          </View>
        ) : (
          <View style={styles.notebookGroups}>
            {groupedMetrics.map((section) => (
              <View key={section.key} style={[styles.groupCard, { backgroundColor: cardBg, borderColor }]}>
                <View style={styles.groupHeader}>
                  <View style={[styles.groupIcon, { backgroundColor: isDark ? '#1e293b' : '#f8fafc' }]}>
                    <MaterialIcons name={section.icon} size={18} color={isDark ? '#94a3b8' : '#475569'} />
                  </View>
                  <Text style={[styles.groupTitle, { color: textPrimary }]}>
                    {lang === 'vi' ? section.labelVi : section.labelEn}
                  </Text>
                </View>
                <View style={styles.groupRows}>
                  {section.metrics.map((m) => (
                    <MetricNotebookRow
                      key={m.key}
	                      config={m}
	                      payload={latestByKey[m.key] ?? null}
	                      lang={lang}
	                      onPress={() => openMetric(m.key)}
	                    />
                  ))}
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Error */}
        {error && (
          <View style={styles.errorBox}>
            <MaterialIcons name="error-outline" size={16} color="#ef4444" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}
      </ScrollView>

      {/* FAB opens the default metric detail where manual entry lives. */}
      <Pressable
        style={({ pressed }) => [
          styles.fab,
          { backgroundColor: '#ef4444', shadowColor: '#ef4444' },
          pressed && styles.fabPressed,
        ]}
        onPress={() => openMetric('HEART_RATE')}
      >
        <MaterialIcons name="add" size={26} color="#fff" />
      </Pressable>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const { width: SW } = Dimensions.get('window');

const styles = StyleSheet.create({
  // Page
  pageHeader: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8 },
  pageHeaderTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCopy: { flex: 1, minWidth: 0 },
  headerKicker: { fontSize: 11, fontWeight: '900', textTransform: 'uppercase' },
  pageTitle: { fontSize: 25, fontWeight: '900', letterSpacing: 0, marginTop: 1 },
  pageSubtitle: { fontSize: 12, fontWeight: '600', marginTop: 3 },
  syncBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6,
    alignSelf: 'flex-start',
  },
  syncText: { fontSize: 10, fontWeight: '800' },

  // Today summary
  todayCard: {
    marginHorizontal: 16,
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  todayHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  todayTitle: { fontSize: 16, fontWeight: '900' },
  todaySubtitle: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  todayList: { gap: 8 },
  todayItem: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  todayIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  todayText: { flex: 1, fontSize: 13, fontWeight: '700', lineHeight: 18 },
  todayEmpty: { fontSize: 13, fontWeight: '600' },
  suggestionRow: { paddingHorizontal: 16, marginTop: 10, gap: 8 },
  suggestionCard: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  suggestionText: { flex: 1, color: '#9a3412', fontSize: 12, fontWeight: '800', lineHeight: 17 },
  viewModeRow: {
    paddingHorizontal: 18,
    marginTop: -2,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  viewModeText: { fontSize: 12, fontWeight: '700' },
  viewModeToggle: {
    width: 42,
    height: 24,
    borderRadius: 999,
    padding: 3,
  },
  viewModeThumb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#fff',
  },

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
  rangeChip: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  rangeChipText: { fontSize: 12, fontWeight: '700' },

  // Period Nav
  periodNav: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 8, gap: 8,
    borderBottomWidth: 1, borderBottomColor: '#f1f5f9',
  },
  periodBtn: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
  },
  periodLabel: { flex: 1, alignItems: 'center' },
  periodText: { fontSize: 13, fontWeight: '700' },

  // Chart
  chartWrap: {
    margin: 12, borderRadius: 16, padding: 10, minHeight: 220,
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
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 16, elevation: 2,
  },
  logCardHeader: { marginBottom: 12 },
  logCardTitle: { fontSize: 16, fontWeight: '800' },
  logCardCount: { fontSize: 11, fontWeight: '500', marginTop: 2 },
  logEmpty: { alignItems: 'center', paddingVertical: 20, gap: 6 },
  logEmptyText: { fontSize: 13, fontWeight: '600' },

  logRow: { height: 60, marginBottom: 6 },
  logDelBtn: {
    position: 'absolute', right: 0, top: 0, bottom: 6,
    width: 70, borderRadius: 10,
    backgroundColor: '#ef4444', alignItems: 'center', justifyContent: 'center',
  },
  logContent: { height: 54, borderRadius: 10, borderWidth: 1 },
  logInner: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  logTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logTime: { fontSize: 10, fontWeight: '600' },
  srcBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, paddingHorizontal: 5, paddingVertical: 1 },
  srcBadgeText: { fontSize: 9, fontWeight: '800' },
  logVal: { fontSize: 14, fontWeight: '800', marginTop: 3 },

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
