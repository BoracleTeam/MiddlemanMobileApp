/**
 * VitalsScreen — Premium health tracking for Boracle.
 * Features: glassmorphism UI, multi-source chart with tooltips,
 * manual entry, swipe-to-delete log, and period navigation.
 */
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
  FlatList,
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
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';

import type { BoraclePayload, BoracleMetricType } from '@/domains/ble/adapters/GattRegistry';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';

type MetricRange = '1d' | '1w' | '1m' | '6m' | '1y' | 'all';
type MetricKey =
  | 'HEART_RATE' | 'BLOOD_PRESSURE' | 'SPO2' | 'TEMPERATURE'
  | 'STEPS' | 'CALORIES' | 'WEIGHT' | 'HEIGHT'
  | 'RESPIRATORY_RATE' | 'HRV' | 'GLUCOSE' | 'BODY_FAT';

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
  BLE:           { color: '#3b82f6', bgColor: '#dbeafe', labelVi: 'BLE',        labelEn: 'BLE' },
  POLAR_H10:     { color: '#8b5cf6', bgColor: '#ede9fe', labelVi: 'Polar H10', labelEn: 'Polar H10' },
  HEALTHKIT:     { color: '#10b981', bgColor: '#d1fae5', labelVi: 'HealthKit',  labelEn: 'HealthKit' },
  HEALTHCONNECT: { color: '#06b6d4', bgColor: '#cffafe', labelVi: 'Health Connect', labelEn: 'Health Connect' },
  MANUAL_ENTRY:  { color: '#f59e0b', bgColor: '#fef3c7', labelVi: 'Nhập tay',  labelEn: 'Manual' },
  DEFAULT:       { color: '#94a3b8', bgColor: '#f1f5f9', labelVi: 'Khác',       labelEn: 'Other' },
};

function resolveSourceKey(payload: BoraclePayload): string {
  const name = (payload.device_name ?? payload.device_id ?? '').toLowerCase();
  const src = (payload as any).source ?? '';
  if (name.includes('polar') || name.includes('hr10')) return 'POLAR_H10';
  if (src === 'MANUAL_ENTRY' || src === 'manual') return 'MANUAL_ENTRY';
  if (src === 'HEALTHCONNECT') return 'HEALTHCONNECT';
  if (name.includes('healthkit') || name.includes('apple')) return 'HEALTHKIT';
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
  accentDark: string;
  unitVi: string;
  unitEn: string;
  sectionKey: string;
  hasSecondary?: boolean;
  range?: [number, number];
};

const METRICS: MetricConfig[] = [
  { key: 'HEART_RATE',         labelVi: 'Nhịp tim',      labelEn: 'Heart Rate',        icon: 'favorite',              accent: '#ef4444', accentLight: '#fee2e2', accentDark: '#991b1b', unitVi: 'bpm',     unitEn: 'bpm',    sectionKey: 'cardio',    range: [40, 200] },
  { key: 'SPO2',              labelVi: 'SpO2',          labelEn: 'SpO2',              icon: 'air',                   accent: '#0ea5e9', accentLight: '#e0f2fe', accentDark: '#0369a1', unitVi: '%',       unitEn: '%',      sectionKey: 'cardio' },
  { key: 'RESPIRATORY_RATE',   labelVi: 'Nhịp thở',     labelEn: 'Resp. Rate',        icon: 'waves',              accent: '#06b6d4', accentLight: '#cffafe', accentDark: '#0891b2', unitVi: '/phút',  unitEn: '/min',  sectionKey: 'cardio',    range: [8, 40] },
  { key: 'HRV',               labelVi: 'HRV',            labelEn: 'HRV',               icon: 'show-chart',            accent: '#a855f7', accentLight: '#f3e8ff', accentDark: '#7e22ce', unitVi: 'ms',      unitEn: 'ms',      sectionKey: 'cardio',    range: [10, 150] },
  { key: 'BLOOD_PRESSURE',    labelVi: 'Huyết áp',      labelEn: 'Blood Pressure',    icon: 'opacity',               accent: '#f97316', accentLight: '#ffedd5', accentDark: '#c2410c', unitVi: 'mmHg',    unitEn: 'mmHg',    sectionKey: 'vitals',   hasSecondary: true },
  { key: 'TEMPERATURE',       labelVi: 'Nhiệt độ',      labelEn: 'Body Temp',         icon: 'device-thermostat',     accent: '#f59e0b', accentLight: '#fef3c7', accentDark: '#d97706', unitVi: '°C',      unitEn: '°C',      sectionKey: 'vitals' },
  { key: 'WEIGHT',            labelVi: 'Cân nặng',      labelEn: 'Weight',            icon: 'fitness-center',        accent: '#84cc16', accentLight: '#ecfccb', accentDark: '#4d7c0f', unitVi: 'kg',      unitEn: 'kg',      sectionKey: 'body',     range: [30, 200] },
  { key: 'HEIGHT',            labelVi: 'Chiều cao',      labelEn: 'Height',            icon: 'height',                accent: '#22c55e', accentLight: '#dcfce7', accentDark: '#15803d', unitVi: 'cm',      unitEn: 'cm',      sectionKey: 'body' },
  { key: 'STEPS',             labelVi: 'Số bước',        labelEn: 'Steps',             icon: 'directions-walk',       accent: '#14b8a6', accentLight: '#ccfbf1', accentDark: '#0f766e', unitVi: 'bước',   unitEn: 'steps',   sectionKey: 'activity' },
  { key: 'CALORIES',          labelVi: 'Calories',        labelEn: 'Calories',          icon: 'local-fire-department', accent: '#ef4444', accentLight: '#fee2e2', accentDark: '#991b1b', unitVi: 'kcal',    unitEn: 'kcal',    sectionKey: 'activity' },
  { key: 'GLUCOSE',          labelVi: 'Đường huyết',    labelEn: 'Glucose',           icon: 'bloodtype',             accent: '#ec4899', accentLight: '#fce7f3', accentDark: '#be185d', unitVi: 'mg/dL',  unitEn: 'mg/dL',  sectionKey: 'clinical' },
  { key: 'BODY_FAT',         labelVi: 'Mỡ cơ thể',     labelEn: 'Body Fat',          icon: 'percent',               accent: '#f59e0b', accentLight: '#fef3c7', accentDark: '#d97706', unitVi: '%',       unitEn: '%',      sectionKey: 'body' },
];

const SECTIONS: Array<{ key: string; icon: keyof typeof MaterialIcons.glyphMap; labelVi: string; labelEn: string; bgVi: string; bgEn: string }> = [
  { key: 'cardio',    icon: 'favorite',              labelVi: 'Tim mạch & Hô hấp',   labelEn: 'Cardio & Respiratory',  bgVi: 'Nhịp tim · SpO2 · HRV · Nhịp thở',      bgEn: 'Heart Rate · SpO2 · HRV · Resp. Rate' },
  { key: 'vitals',    icon: 'monitor-heart',         labelVi: 'Sinh hiệu cơ bản',   labelEn: 'Core Vitals',          bgVi: 'Huyết áp · Nhiệt độ',                    bgEn: 'Blood Pressure · Temperature' },
  { key: 'body',      icon: 'accessibility-new',     labelVi: 'Cơ thể',              labelEn: 'Body',                 bgVi: 'Cân nặng · Chiều cao · Mỡ cơ thể',      bgEn: 'Weight · Height · Body Fat' },
  { key: 'activity',  icon: 'directions-run',        labelVi: 'Vận động',            labelEn: 'Activity',             bgVi: 'Số bước · Calories',                     bgEn: 'Steps · Calories' },
  { key: 'clinical',  icon: 'science',               labelVi: 'Lâm sàng',            labelEn: 'Clinical',             bgVi: 'Đường huyết',                            bgEn: 'Glucose' },
];

const RANGE_OPTIONS: MetricRange[] = ['1d', '1w', '1m', '6m', '1y', 'all'];
const RANGE_LABELS_VI: Record<MetricRange, string> = { '1d': 'Ngày', '1w': 'Tuần', '1m': 'Tháng', '6m': '6 Tháng', '1y': 'Năm', 'all': 'Tất cả' };
const RANGE_LABELS_EN: Record<MetricRange, string> = { '1d': 'Day', '1w': 'Week', '1m': 'Month', '6m': '6 Months', '1y': 'Year', 'all': 'All' };

// ─── Helpers ──────────────────────────────────────────────────────────────────

function startForRange(range: MetricRange): number | undefined {
  const now = Date.now();
  const d = 86400000;
  switch (range) {
    case '1d': return now - d;
    case '1w': return now - 7 * d;
    case '1m': return now - 30 * d;
    case '6m': return now - 180 * d;
    case '1y': return now - 365 * d;
    case 'all': return undefined;
  }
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
  return { value: typeof val === 'number' ? val : null, secondary: null };
}

function formatValue(metric: MetricKey, value: number, secondary: string | null, config: MetricConfig): string {
  if (metric === 'BLOOD_PRESSURE') return secondary ?? `${value} ${config.unitVi}`;
  const frac = ['TEMPERATURE', 'WEIGHT', 'GLUCOSE'].includes(metric) ? 1 : 0;
  return `${value.toLocaleString('vi-VN', { minimumFractionDigits: frac, maximumFractionDigits: frac })} ${config.unitVi}`;
}

function formatTime(ts: number, lang: 'vi' | 'en') {
  return new Date(ts).toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(ts: number, lang: 'vi' | 'en') {
  return new Date(ts).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { day: '2-digit', month: 'short' });
}

function formatAgo(ts: number | null, lang: 'vi' | 'en') {
  if (!ts) return '—';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60)  return lang === 'vi' ? 'vừa xong' : 'just now';
  if (s < 3600) return lang === 'vi' ? `${Math.floor(s / 60)}p trước` : `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return lang === 'vi' ? `${Math.floor(s / 3600)}g trước` : `${Math.floor(s / 3600)}h ago`;
  return lang === 'vi' ? `${Math.floor(s / 86400)}ngày trước` : `${Math.floor(s / 86400)}d ago`;
}

function sortAsc<T>(arr: T[], key: (t: T) => number): T[] {
  return [...arr].sort((a, b) => key(a) - key(b));
}

function buildPath(points: SeriesPoint[], w: number, h: number, pad = 20) {
  if (points.length === 0) return { line: '', area: '', dots: [] as Array<{ x: number; y: number; i: number }> };
  const vals = points.map((p) => p.value);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = Math.max(1, hi - lo);
  const uw = Math.max(1, w - pad * 2);
  const uh = Math.max(1, h - pad * 2);
  const stepX = points.length > 1 ? uw / (points.length - 1) : 0;

  const dots = points.map((_, i) => {
    const x = pad + i * stepX;
    const y = pad + (1 - (points[i].value - lo) / span) * uh;
    return { x, y, i };
  });

  const line = dots.map((d, i) => `${i === 0 ? 'M' : 'L'}${d.x.toFixed(1)},${d.y.toFixed(1)}`).join(' ');
  const area = `${line} L${(pad + uw).toFixed(1)},${(pad + uh).toFixed(1)} L${pad},${(pad + uh).toFixed(1)} Z`;
  return { line, area, dots };
}

// ─── Gradient Card ────────────────────────────────────────────────────────────

function GradientCard({ children, style }: { children: React.ReactNode; style?: any }) {
  const { language } = useAppPreferences();
  const isDark = useColorScheme() === 'dark';
  return (
    <View style={[
      {
        borderRadius: 24,
        overflow: 'hidden',
        shadowColor: '#000',
        shadowOpacity: isDark ? 0.3 : 0.08,
        shadowRadius: 20,
        shadowOffset: { width: 0, height: 8 },
        elevation: 6,
      },
      style,
    ]}>
      {children}
    </View>
  );
}

// ─── Section Header ───────────────────────────────────────────────────────────

function SectionHeader({ section, lang, accent }: { section: typeof SECTIONS[0]; lang: 'vi' | 'en'; accent: string }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={[styles.sectionIconWrap, { backgroundColor: `${accent}18` }]}>
        <MaterialIcons name={section.icon} size={15} color={accent} />
      </View>
      <View>
        <Text style={[styles.sectionTitle, { color: accent }]}>
          {lang === 'vi' ? section.labelVi : section.labelEn}
        </Text>
        <Text style={styles.sectionSub}>
          {lang === 'vi' ? section.bgVi : section.bgEn}
        </Text>
      </View>
    </View>
  );
}

// ─── Metric Mini Card ─────────────────────────────────────────────────────────

function MetricMiniCard({
  config,
  payload,
  active,
  lang,
  onPress,
}: {
  config: MetricConfig;
  payload: BoraclePayload | null;
  active: boolean;
  lang: 'vi' | 'en';
  onPress: () => void;
}) {
  const extracted = payload ? getMetricValue(config.key, payload) : null;
  const hasData = extracted?.value != null;
  const srcInfo = payload ? resolveSourceInfo(payload) : null;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.metricCard,
        active && { backgroundColor: config.accentLight, borderColor: config.accent },
        !active && { backgroundColor: '#ffffff', borderColor: '#e5e7eb' },
        pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
      ]}
    >
      <View style={[styles.metricIconWrap, { backgroundColor: (active ? config.accent : '#e0e7ff') }]}>
        <MaterialIcons name={config.icon} size={18} color={active ? '#fff' : config.accent} />
      </View>

      <Text style={[styles.metricName, active ? { color: config.accent } : { color: '#374151' }]} numberOfLines={1}>
        {lang === 'vi' ? config.labelVi : config.labelEn}
      </Text>

      {hasData ? (
        <>
          <Text style={[styles.metricValue, { color: active ? config.accent : '#111827' }]} numberOfLines={1}>
            {formatValue(config.key, extracted!.value!, extracted!.secondary, config)}
          </Text>
          {srcInfo && (
            <View style={[styles.metricSrcBadge, { backgroundColor: srcInfo.bgColor }]}>
              <View style={[styles.srcDot, { backgroundColor: srcInfo.color }]} />
              <Text style={[styles.metricSrcText, { color: srcInfo.color }]} numberOfLines={1}>
                {lang === 'vi' ? srcInfo.labelVi : srcInfo.labelEn}
              </Text>
            </View>
          )}
        </>
      ) : (
        <Text style={styles.metricEmpty}>
          {lang === 'vi' ? 'Chưa có dữ liệu' : 'No data'}
        </Text>
      )}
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
}: {
  points: SeriesPoint[];
  config: MetricConfig;
  selectedPoint: SeriesPoint | null;
  onSelectPoint: (p: SeriesPoint | null) => void;
  width: number;
  height: number;
}) {
  const { line, area, dots } = useMemo(() => buildPath(points, width, height), [points, width, height]);
  const vals = points.map((p) => p.value);
  const lo = vals.length > 0 ? Math.min(...vals) : 0;
  const hi = vals.length > 0 ? Math.max(...vals) : 100;
  const span = Math.max(1, hi - lo);

  const midY = 20 + (1 - ((lo + hi) / 2 - lo) / span) * (height - 40);
  const topY = 20;
  const botY = height - 20;

  const pad = 20;
  const uw = width - pad * 2;
  const uh = height - pad * 2;

  const labelTop = (hi).toLocaleString('vi-VN', { maximumFractionDigits: 0 });
  const labelMid = ((lo + hi) / 2).toLocaleString('vi-VN', { maximumFractionDigits: 0 });
  const labelBot = (lo).toLocaleString('vi-VN', { maximumFractionDigits: 0 });

  return (
    <Pressable onPress={() => onSelectPoint(null)}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Defs>
          <LinearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={config.accent} stopOpacity={0.2} />
            <Stop offset="100%" stopColor={config.accent} stopOpacity={0.01} />
          </LinearGradient>
          <LinearGradient id="glowGrad" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={config.accent} stopOpacity={0.4} />
            <Stop offset="100%" stopColor={config.accent} stopOpacity={0.05} />
          </LinearGradient>
        </Defs>

        {/* Grid lines */}
        <Line x1={pad} y1={topY} x2={pad + uw} y2={topY} stroke="#e5e7eb" strokeWidth={1} />
        <Line x1={pad} y1={midY} x2={pad + uw} y2={midY} stroke="#f3f4f6" strokeWidth={1} strokeDasharray="4 4" />
        <Line x1={pad} y1={botY} x2={pad + uw} y2={botY} stroke="#e5e7eb" strokeWidth={1} />

        {/* Y-axis labels */}
        <SvgText x={pad - 4} y={topY + 4} fontSize={9} fill="#9ca3af" textAnchor="end">{labelTop}</SvgText>
        <SvgText x={pad - 4} y={midY + 4} fontSize={9} fill="#9ca3af" textAnchor="end">{labelMid}</SvgText>
        <SvgText x={pad - 4} y={botY + 4} fontSize={9} fill="#9ca3af" textAnchor="end">{labelBot}</SvgText>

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
          const r = isSelected ? 7 : 5;
          return (
            <Circle
              key={dot.i}
              cx={dot.x}
              cy={dot.y}
              r={r}
              fill={srcColor}
              stroke="#fff"
              strokeWidth={isSelected ? 2.5 : 2}
              onPress={() => onSelectPoint(pt ?? null)}
            />
          );
        })}

        {/* Selected point highlight ring */}
        {selectedPoint && (() => {
          const idx = points.findIndex((p) => p.ts === selectedPoint.ts);
          if (idx < 0) return null;
          const dot = dots[idx];
          return (
            <Circle
              cx={dot.x}
              cy={dot.y}
              r={11}
              fill="none"
              stroke={config.accent}
              strokeWidth={1.5}
              opacity={0.4}
            />
          );
        })()}
      </Svg>

      {/* Tooltip overlay */}
      {selectedPoint && (() => {
        const idx = points.findIndex((p) => p.ts === selectedPoint.ts);
        const dot = dots[idx];
        if (!dot) return null;
        const srcInfo = SOURCES[selectedPoint.sourceKey] ?? SOURCES.DEFAULT;
        const tooltipX = Math.max(8, Math.min(dot.x - 72, width - 160));
        return (
          <View
            style={[
              styles.tooltip,
              {
                left: tooltipX,
                top: Math.max(0, dot.y - 90),
              },
            ]}
          >
            <Text style={[styles.tooltipValue, { color: srcInfo.color }]}>
              {formatValue(config.key, selectedPoint.value, selectedPoint.secondary ?? null, config)}
            </Text>
            <Text style={styles.tooltipTime}>
              {formatTime(selectedPoint.ts, 'vi')}
            </Text>
            <View style={styles.tooltipSrc}>
              <View style={[styles.srcDot, { backgroundColor: srcInfo.color, width: 7, height: 7 }]} />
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

const lang = 'vi'; // used in JSX via closure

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
  const [v, setV] = useState('');
  const [v2, setV2] = useState('');
  const [note, setNote] = useState('');
  const [ts, setTs] = useState(Date.now());
  const slideY = useRef(new Animated.Value(400)).current;
  const backdrop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setV(''); setV2(''); setNote(''); setTs(Date.now());
      Animated.parallel([
        Animated.spring(slideY, { toValue: 0, friction: 9, tension: 65, useNativeDriver: true }),
        Animated.timing(backdrop, { toValue: 1, duration: 250, useNativeDriver: true }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(slideY, { toValue: 400, duration: 200, useNativeDriver: true }),
        Animated.timing(backdrop, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]).start();
    }
  }, [visible, slideY, backdrop]);

  const handleSave = () => {
    const num = parseFloat(v);
    if (isNaN(num)) return;
    const num2 = v2 ? parseFloat(v2) : null;
    onSave(num, num2, ts, note);
    onClose();
  };

  const isValid = () => {
    const num = parseFloat(v);
    if (isNaN(num)) return false;
    if (config.range) {
      if (num < config.range[0] || num > config.range[1]) return false;
    }
    return true;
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
        <Animated.View
          style={[
            styles.sheet,
            { backgroundColor: '#fff', transform: [{ translateY: slideY }] },
          ]}
        >
          {/* Pull handle */}
          <View style={styles.sheetHandle} />

          {/* Header */}
          <View style={styles.sheetHeader}>
            <View style={[styles.sheetIconWrap, { backgroundColor: `${config.accent}18` }]}>
              <MaterialIcons name={config.icon} size={20} color={config.accent} />
            </View>
            <View>
              <Text style={[styles.sheetTitle, { color: '#111827' }]}>
                {lang === 'vi' ? 'Thêm dữ liệu' : 'Add Data'}
              </Text>
              <Text style={[styles.sheetSubtitle, { color: '#6b7280' }]}>
                {lang === 'vi' ? config.labelVi : config.labelEn}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.sheetClose}>
              <MaterialIcons name="close" size={20} color="#9ca3af" />
            </Pressable>
          </View>

          {/* Fields */}
          <View style={styles.sheetFields}>
            {/* Primary value */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                {config.hasSecondary
                  ? (lang === 'vi' ? 'Tâm thu (mmHg)' : 'Systolic (mmHg)')
                  : (lang === 'vi' ? 'Giá trị' : 'Value')}
              </Text>
              <View style={styles.valueRow}>
                <TextInput
                  style={[styles.valueInput, { borderColor: '#e5e7eb', color: '#111827' }]}
                  keyboardType="numeric"
                  value={v}
                  onChangeText={setV}
                  placeholder={config.range ? `${config.range[0]}–${config.range[1]}` : '0'}
                  placeholderTextColor="#9ca3af"
                />
                <Text style={styles.unitBadge}>{config.unitVi}</Text>
              </View>
            </View>

            {/* Secondary value for blood pressure */}
            {config.hasSecondary && (
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {lang === 'vi' ? 'Tâm trương (mmHg)' : 'Diastolic (mmHg)'}
                </Text>
                <View style={styles.valueRow}>
                  <TextInput
                    style={[styles.valueInput, { borderColor: '#e5e7eb', color: '#111827' }]}
                    keyboardType="numeric"
                    value={v2}
                    onChangeText={setV2}
                    placeholder="80"
                    placeholderTextColor="#9ca3af"
                  />
                  <Text style={styles.unitBadge}>mmHg</Text>
                </View>
              </View>
            )}

            {/* Date / Time */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                {lang === 'vi' ? 'Thời gian đo' : 'Measurement Time'}
              </Text>
              <View style={[styles.valueInput, { flexDirection: 'row', alignItems: 'center', borderColor: '#e5e7eb' }]}>
                <MaterialIcons name="schedule" size={16} color="#9ca3af" />
                <Text style={{ color: '#111827', fontSize: 15, marginLeft: 8, flex: 1 }}>
                  {new Date(ts).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US')}
                </Text>
              </View>
            </View>

            {/* Note */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                {lang === 'vi' ? 'Ghi chú (tùy chọn)' : 'Note (optional)'}
              </Text>
              <TextInput
                style={[styles.valueInput, styles.noteInput, { borderColor: '#e5e7eb', color: '#111827' }]}
                value={note}
                onChangeText={setNote}
                placeholder={lang === 'vi' ? 'VD: Sau khi tập gym...' : 'e.g. After workout...'}
                placeholderTextColor="#9ca3af"
                multiline
              />
            </View>
          </View>

          {/* Source indicator */}
          <View style={styles.sheetSourceRow}>
            <View style={[styles.srcDot, { backgroundColor: SOURCES.MANUAL_ENTRY.color }]} />
            <Text style={styles.sheetSourceText}>
              {lang === 'vi' ? 'Nguồn: Nhập tay · Độ ưu tiên thấp' : 'Source: Manual Entry · Low priority'}
            </Text>
          </View>

          {/* Actions */}
          <View style={styles.sheetActions}>
            <Pressable
              style={[styles.btnCancel, { borderColor: '#e5e7eb' }]}
              onPress={onClose}
            >
              <Text style={styles.btnCancelText}>{lang === 'vi' ? 'Hủy' : 'Cancel'}</Text>
            </Pressable>
            <Pressable
              style={[
                styles.btnSave,
                { backgroundColor: isValid() ? config.accent : '#d1d5db' },
              ]}
              onPress={handleSave}
              disabled={!isValid()}
            >
              <MaterialIcons name="check" size={18} color="#fff" />
              <Text style={styles.btnSaveText}>
                {lang === 'vi' ? 'Lưu' : 'Save'}
              </Text>
            </Pressable>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

// ─── Stats Row ────────────────────────────────────────────────────────────────

function StatsRow({ points, config, lang }: { points: SeriesPoint[]; config: MetricConfig; lang: 'vi' | 'en' }) {
  const vals = points.map((p) => p.value);
  if (vals.length === 0) {
    return (
      <View style={styles.statsRow}>
        {[lang === 'vi' ? 'Trung bình' : 'Average', lang === 'vi' ? 'Thấp nhất' : 'Min', lang === 'vi' ? 'Cao nhất' : 'Max'].map((lbl) => (
          <View key={lbl} style={styles.statPill}>
            <Text style={styles.statLabel}>{lbl}</Text>
            <Text style={styles.statDash}>—</Text>
          </View>
        ))}
      </View>
    );
  }

  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);

  const pills = [
    { label: lang === 'vi' ? 'Trung bình' : 'Average', value: avg, color: config.accent },
    { label: lang === 'vi' ? 'Thấp nhất' : 'Min',       value: lo,  color: '#10b981' },
    { label: lang === 'vi' ? 'Cao nhất' : 'Max',         value: hi,  color: '#f59e0b' },
  ];

  return (
    <View style={styles.statsRow}>
      {pills.map((p) => (
        <View key={p.label} style={styles.statPill}>
          <Text style={styles.statLabel}>{p.label}</Text>
          <Text style={[styles.statValue, { color: p.color }]}>
            {formatValue(config.key, p.value, null, config)}
          </Text>
        </View>
      ))}
    </View>
  );
}

// ─── Source Legend ────────────────────────────────────────────────────────────

function SourceLegend({ sources, lang }: { sources: string[]; lang: 'vi' | 'en' }) {
  const unique = [...new Set(sources)];
  if (unique.length <= 1) return null;
  return (
    <View style={styles.legendRow}>
      {unique.map((key) => {
        const src = SOURCES[key] ?? SOURCES.DEFAULT;
        return (
          <View key={key} style={styles.legendItem}>
            <View style={[styles.srcDot, { backgroundColor: src.color }]} />
            <Text style={styles.legendText}>{lang === 'vi' ? src.labelVi : src.labelEn}</Text>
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
  const tx = useRef(new Animated.Value(0)).current;
  const open = useRef(false);
  const srcInfo = SOURCES[point.sourceKey] ?? SOURCES.DEFAULT;

  const toggle = () => {
    const to = open.current ? 0 : -90;
    Animated.spring(tx, { toValue: to, friction: 8, useNativeDriver: true }).start();
    open.current = !open.current;
  };

  const del = () => {
    Animated.timing(tx, { toValue: -400, duration: 200, useNativeDriver: true }).start(() => {
      if (point.dbId != null) onDelete(point.dbId);
    });
  };

  return (
    <View style={styles.logRow}>
      <Pressable style={styles.logDelBtn} onPress={del}>
        <MaterialIcons name="delete" size={18} color="#fff" />
      </Pressable>
      <Animated.View style={[styles.logContent, { backgroundColor: '#fff', transform: [{ translateX: tx }] }]}>
        <Pressable style={styles.logInner} onPress={toggle}>
          <View style={{ flex: 1 }}>
            <View style={styles.logTopRow}>
              <Text style={styles.logTime}>
                {formatDate(point.ts, lang)} · {formatTime(point.ts, lang)}
              </Text>
              <View style={[styles.srcBadge, { backgroundColor: srcInfo.bgColor }]}>
                <View style={[styles.srcDot, { backgroundColor: srcInfo.color, width: 6, height: 6 }]} />
                <Text style={[styles.srcBadgeText, { color: srcInfo.color }]}>
                  {lang === 'vi' ? srcInfo.labelVi : srcInfo.labelEn}
                </Text>
              </View>
            </View>
            <Text style={styles.logVal}>
              {formatValue(config.key, point.value, point.secondary ?? null, config)}
            </Text>
          </View>
          <MaterialIcons name="chevron-left" size={18} color="#d1d5db" />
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
    if (range === '6m') {
      const d = new Date(now.getFullYear(), now.getMonth() + offset * 6, 1);
      return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short', year: 'numeric' });
    }
    if (range === '1y') {
      const d = new Date(now.getFullYear() + offset, now.getMonth(), 1);
      return String(d.getFullYear());
    }
    return lang === 'vi' ? 'Tất cả dữ liệu' : 'All time';
  }, [range, offset, lang]);

  return (
    <View style={styles.periodNav}>
      <Pressable style={[styles.periodBtn, { backgroundColor: '#f3f4f6' }]} onPress={onPrev}>
        <MaterialIcons name="chevron-left" size={22} color="#374151" />
      </Pressable>
      <View style={styles.periodLabel}>
        <Text style={styles.periodText}>{label}</Text>
      </View>
      <Pressable
        style={[styles.periodBtn, { backgroundColor: offset === 0 ? '#f3f4f6' : `${accent}18`, opacity: offset === 0 ? 0.4 : 1 }]}
        onPress={onNext}
        disabled={offset === 0}
      >
        <MaterialIcons name="chevron-right" size={22} color={offset === 0 ? '#9ca3af' : accent} />
      </Pressable>
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function VitalsScreen() {
  const { language, t } = useAppPreferences();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';

  const store = useMemo(() => new SqlitePayloadStore(), []);

  const [selectedKey, setSelectedKey] = useState<MetricKey>('HEART_RATE');
  const [range, setRange] = useState<MetricRange>('1w');
  const [periodOffset, setPeriodOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<number | null>(null);
  const [searchText, setSearchText] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [selectedPoint, setSelectedPoint] = useState<SeriesPoint | null>(null);

  const [latestByKey, setLatestByKey] = useState<Partial<Record<MetricKey, BoraclePayload | null>>>({});
  const [seriesByKey, setSeriesByKey] = useState<Partial<Record<MetricKey, SeriesPoint[]>>>({});

  const chartW = Math.min(Dimensions.get('window').width - 32, 480);
  const chartH = 200;

  const config = METRICS.find((m) => m.key === selectedKey) ?? METRICS[0];
  const series = seriesByKey[selectedKey] ?? [];
  const latest = latestByKey[selectedKey] ?? null;

  const load = useCallback(
    async (silent = false) => {
      if (!silent) { setError(null); setLoading(true); }
      try {
        await store.init();
        const since = startForRange(range);

        const keys = METRICS.map((m) => m.key);
        const [latestResults, seriesResults, syncedAt] = await Promise.all([
          Promise.all(keys.map((k) => store.latestByMetric(k as any))),
          Promise.all(keys.map((k) => store.recentByMetric(k as any, range === 'all' ? 240 : 120, since))),
          store.latestPayloadTimestamp(),
        ]);

        const newLatest: Partial<Record<MetricKey, BoraclePayload | null>> = {};
        const newSeries: Partial<Record<MetricKey, SeriesPoint[]>> = {};

        keys.forEach((k, i) => {
          newLatest[k] = latestResults[i];
          const sorted = sortAsc(
            seriesResults[i]
              .map((p) => {
                const ex = getMetricValue(k, p);
                if (ex.value == null) return null;
                const srcKey = resolveSourceKey(p);
                const srcInfo = SOURCES[srcKey] ?? SOURCES.DEFAULT;
                return {
                  ts: p.timestamp,
                  value: ex.value,
                  source: p.device_name ?? p.device_id ?? '?',
                  sourceKey: srcKey,
                  unit: p.unit ?? '',
                  secondary: ex.secondary ?? undefined,
                  dbId: (p as any).db_id,
                } as SeriesPoint;
              })
              .filter(Boolean) as SeriesPoint[],
            (p) => p.ts
          );
          newSeries[k] = sorted;
        });

        setLatestByKey(newLatest);
        setSeriesByKey(newSeries);
        setLastSynced(syncedAt);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load');
      } finally {
        setLoading(false);
      }
    },
    [range, store]
  );

  // Focus + polling
  useFocusEffect(
    useCallback(() => {
      void load(false);
      const iv = setInterval(() => void load(true), 15000);
      return () => clearInterval(iv);
    }, [load])
  );

  useEffect(() => { void load(false); }, [range, periodOffset]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load(false);
    setRefreshing(false);
  }, [load]);

  // Search + sections
  const groupedMetrics = useMemo(() => {
    const q = searchText.toLowerCase().trim();
    let list = METRICS;
    if (q) {
      list = METRICS.filter(
        (m) => m.labelVi.toLowerCase().includes(q) || m.labelEn.toLowerCase().includes(q)
      );
    }
    const groups: Record<string, MetricConfig[]> = {};
    list.forEach((m) => {
      if (!groups[m.sectionKey]) groups[m.sectionKey] = [];
      groups[m.sectionKey].push(m);
    });
    return groups;
  }, [searchText]);

  // Manual save
  const handleSave = useCallback(
    async (value: number, secondary: number | null, timestamp: number, note: string) => {
      const secVals: Record<string, unknown> = {};
      if (config.hasSecondary && secondary != null) {
        secVals.systolic_mmHg = value;
        secVals.diastolic_mmHg = secondary;
      }
      const payload: BoraclePayload = {
        device_id: 'MANUAL_ENTRY',
        device_name: 'MANUAL_ENTRY',
        metric_type: selectedKey as BoracleMetricType,
        payload: {
          value: config.hasSecondary ? (secondary ?? value) : value,
          secondary_values: secVals,
        },
        unit: config.unitVi as BoraclePayload['unit'],
        timestamp,
      };
      await store.batchInsert([payload], { skipContractValidation: true });
      void load(false);
    },
    [config, selectedKey, store, load]
  );

  // Delete
  const handleDelete = useCallback(
    async (dbId: number) => {
      try {
        const db = (store as any)._db ?? (store as any).getDatabase?.();
        if (db) {
          await db.runAsync('UPDATE payloads SET deleted_at = ? WHERE id = ?', [Date.now(), dbId]);
        }
      } catch { /* ignore */ }
      void load(false);
    },
    [store, load]
  );

  const activeSources = useMemo(() => {
    const s = new Set<string>();
    series.forEach((p) => s.add(p.sourceKey));
    return Array.from(s);
  }, [series]);

  return (
    <View style={{ flex: 1, backgroundColor: isDark ? '#0a0e1a' : '#f0f2f8' }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        showsVerticalScrollIndicator={false}
      >
        {/* Page Header */}
        <View style={[styles.pageHeader, isDark && styles.pageHeaderDark]}>
          <View style={styles.pageTitleRow}>
            <Text style={[styles.pageTitle, { color: isDark ? '#f8fafc' : '#0f172a' }]}>
              {language === 'vi' ? 'Theo dõi sức khỏe' : 'Health Tracking'}
            </Text>
            <View style={[styles.syncBadge, { backgroundColor: isDark ? '#1e293b' : '#e0e7ff' }]}>
              <MaterialIcons
                name={lastSynced ? 'check-circle' : 'sync'}
                size={12}
                color={lastSynced ? '#10b981' : (isDark ? '#94a3b8' : '#6366f1')}
              />
              <Text style={[styles.syncText, { color: isDark ? '#94a3b8' : '#6366f1' }]}>
                {formatAgo(lastSynced, language)}
              </Text>
            </View>
          </View>
          <Text style={[styles.pageDesc, { color: isDark ? '#94a3b8' : '#64748b' }]}>
            {language === 'vi'
              ? 'Dữ liệu từ thiết bị BLE, HealthKit và nhập tay'
              : 'Data from BLE devices, HealthKit, and manual entry'}
          </Text>
        </View>

        {/* Search */}
        <View style={styles.searchWrap}>
          <View style={[styles.searchBar, { backgroundColor: isDark ? '#1e293b' : '#fff', borderColor: isDark ? '#334155' : '#e5e7eb' }]}>
            <MaterialIcons name="search" size={18} color={isDark ? '#64748b' : '#9ca3af'} />
            <TextInput
              style={[styles.searchInput, { color: isDark ? '#f1f5f9' : '#111827' }]}
              placeholder={language === 'vi' ? 'Tìm chỉ số...' : 'Search metrics...'}
              placeholderTextColor={isDark ? '#64748b' : '#9ca3af'}
              value={searchText}
              onChangeText={setSearchText}
            />
            {searchText.length > 0 && (
              <Pressable onPress={() => setSearchText('')}>
                <MaterialIcons name="close" size={16} color={isDark ? '#64748b' : '#9ca3af'} />
              </Pressable>
            )}
          </View>
        </View>

        {/* Metrics Grid */}
        <View style={[styles.metricsContainer, { backgroundColor: isDark ? '#0f172a' : '#fff' }]}>
          {Object.entries(groupedMetrics).length === 0 ? (
            <View style={styles.emptySearch}>
              <MaterialIcons name="search-off" size={32} color="#d1d5db" />
              <Text style={styles.emptySearchText}>
                {language === 'vi' ? 'Không tìm thấy kết quả' : 'No results found'}
              </Text>
            </View>
          ) : (
            Object.entries(groupedMetrics).map(([sectionKey, metrics]) => {
              const section = SECTIONS.find((s) => s.key === sectionKey);
              const accentColor = sectionKey === 'cardio' ? '#ef4444'
                : sectionKey === 'vitals' ? '#f97316'
                : sectionKey === 'body' ? '#84cc16'
                : sectionKey === 'activity' ? '#14b8a6'
                : '#a855f7';
              return (
                <View key={sectionKey}>
                  {section && <SectionHeader section={section} lang={language} accent={accentColor} />}
                  <View style={styles.metricsGrid}>
                    {metrics.map((m) => (
                      <MetricMiniCard
                        key={m.key}
                        config={m}
                        payload={latestByKey[m.key] ?? null}
                        active={m.key === selectedKey}
                        lang={language}
                        onPress={() => {
                          setSelectedKey(m.key);
                          setPeriodOffset(0);
                          setSelectedPoint(null);
                        }}
                      />
                    ))}
                  </View>
                </View>
              );
            })
          )}
        </View>

        {/* Active Metric Detail Card */}
        <View style={styles.detailWrap}>
          {/* Metric Header */}
          <View style={[styles.detailHeader, { backgroundColor: config.accentLight }]}>
            <View style={[styles.detailIconWrap, { backgroundColor: config.accent }]}>
              <MaterialIcons name={config.icon} size={22} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.detailName, { color: config.accent }]}>
                {language === 'vi' ? config.labelVi : config.labelEn}
              </Text>
              <Text style={styles.detailUnit}>{config.unitVi}</Text>
            </View>
            {latest && (() => {
              const ex = getMetricValue(config.key, latest);
              return ex.value != null ? (
                <View style={styles.detailValueWrap}>
                  <Text style={[styles.detailValue, { color: config.accent }]}>
                    {formatValue(config.key, ex.value, ex.secondary, config)}
                  </Text>
                  <Text style={styles.detailValueTime}>{formatAgo(latest.timestamp, language)}</Text>
                </View>
              ) : null;
            })()}
          </View>

          {/* Period Nav */}
          <PeriodNav
            range={range}
            offset={periodOffset}
            lang={language}
            accent={config.accent}
            onPrev={() => setPeriodOffset((p) => p - 1)}
            onNext={() => setPeriodOffset((p) => Math.max(0, p - 1))}
          />

          {/* Range Chips */}
          <View style={styles.rangeRow}>
            {RANGE_OPTIONS.map((r) => (
              <Pressable
                key={r}
                onPress={() => { setRange(r); setPeriodOffset(0); }}
                style={[
                  styles.rangeChip,
                  r === range
                    ? { backgroundColor: config.accent }
                    : { backgroundColor: isDark ? '#1e293b' : '#f3f4f6' },
                ]}
              >
                <Text
                  style={[
                    styles.rangeChipText,
                    { color: r === range ? '#fff' : (isDark ? '#94a3b8' : '#6b7280') },
                  ]}
                >
                  {language === 'vi' ? RANGE_LABELS_VI[r] : RANGE_LABELS_EN[r]}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* Chart */}
          <View style={[styles.chartWrap, { backgroundColor: isDark ? '#0c1724' : '#fafbfd' }]}>
            {loading ? (
              <View style={styles.chartLoading}>
                <Animated.View style={[styles.chartShimmer, { backgroundColor: isDark ? '#1e293b' : '#e5e7eb' }]} />
              </View>
            ) : series.length === 0 ? (
              <View style={styles.chartEmpty}>
                <MaterialIcons name="show-chart" size={36} color="#d1d5db" />
                <Text style={styles.chartEmptyText}>
                  {language === 'vi' ? 'Chưa có dữ liệu cho khoảng này' : 'No data for this period'}
                </Text>
              </View>
            ) : (
              <>
                <SourceLegend sources={activeSources} lang={language} />
                <VitalChart
                  points={series}
                  config={config}
                  selectedPoint={selectedPoint}
                  onSelectPoint={setSelectedPoint}
                  width={chartW}
                  height={chartH}
                />
              </>
            )}
          </View>

          {/* Stats */}
          <StatsRow points={series} config={config} lang={language} />
        </View>

        {/* Raw Data Log */}
        <View style={[styles.logCard, { backgroundColor: isDark ? '#0f172a' : '#fff' }]}>
          <View style={styles.logCardHeader}>
            <Text style={[styles.logCardTitle, { color: isDark ? '#f1f5f9' : '#111827' }]}>
              {language === 'vi' ? 'Nhật ký dữ liệu' : 'Data Log'}
            </Text>
            <Text style={styles.logCardCount}>
              {language === 'vi' ? `${series.length} điểm · vuốt trái để xóa` : `${series.length} points · swipe to delete`}
            </Text>
          </View>

          {series.length === 0 ? (
            <View style={styles.logEmpty}>
              <MaterialIcons name="inbox" size={28} color="#d1d5db" />
              <Text style={styles.logEmptyText}>
                {language === 'vi' ? 'Chưa có dữ liệu' : 'No data yet'}
              </Text>
            </View>
          ) : (
            series.slice(-15).reverse().map((pt, idx) => (
              <SwipeableRow
                key={`${pt.ts}-${idx}`}
                point={pt}
                config={config}
                lang={language}
                onDelete={handleDelete}
              />
            ))
          )}
        </View>

        {/* Error */}
        {error && (
          <View style={styles.errorBox}>
            <MaterialIcons name="error-outline" size={18} color="#ef4444" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}
      </ScrollView>

      {/* FAB */}
      <Pressable
        style={({ pressed }) => [
          styles.fab,
          { backgroundColor: config.accent, shadowColor: config.accent },
          pressed && styles.fabPressed,
        ]}
        onPress={() => setShowManual(true)}
      >
        <MaterialIcons name="edit" size={22} color="#fff" />
      </Pressable>

      {/* Manual Entry */}
      <ManualEntrySheet
        visible={showManual}
        config={config}
        onClose={() => setShowManual(false)}
        onSave={handleSave}
        lang={language}
      />
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const { width: SW } = Dimensions.get('window');

const styles = StyleSheet.create({
  // Page
  pageHeader: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, backgroundColor: 'transparent' },
  pageHeaderDark: {},
  pageTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pageTitle: { fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  pageDesc: { fontSize: 13, fontWeight: '500', marginTop: 4 },
  syncBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4,
  },
  syncText: { fontSize: 10, fontWeight: '700' },

  // Search
  searchWrap: { paddingHorizontal: 16, paddingVertical: 8 },
  searchBar: {
    flexDirection: 'row', alignItems: 'center', borderRadius: 14,
    borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10, gap: 8,
  },
  searchInput: { flex: 1, fontSize: 15, fontWeight: '500' },

  // Metrics
  metricsContainer: {
    marginHorizontal: 16, borderRadius: 20, padding: 16, gap: 12,
    shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 16, elevation: 3,
  },
  emptySearch: { alignItems: 'center', paddingVertical: 24, gap: 8 },
  emptySearchText: { fontSize: 14, color: '#9ca3af', fontWeight: '600' },

  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  sectionIconWrap: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },
  sectionSub: { fontSize: 10, color: '#9ca3af', fontWeight: '500' },

  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },

  metricCard: {
    width: (SW - 32 - 16 - 16) / 3 - 2,
    borderRadius: 14, borderWidth: 1.5, padding: 10, minHeight: 100,
    shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 6, elevation: 2,
  },
  metricIconWrap: {
    width: 32, height: 32, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center',
  },
  metricName: { fontSize: 10, fontWeight: '700', marginTop: 6, letterSpacing: 0.1 },
  metricValue: { fontSize: 13, fontWeight: '800', marginTop: 4 },
  metricEmpty: { fontSize: 10, color: '#9ca3af', marginTop: 4 },
  metricSrcBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    borderRadius: 999, paddingHorizontal: 5, paddingVertical: 2,
    alignSelf: 'flex-start', marginTop: 4,
  },
  srcDot: { width: 8, height: 8, borderRadius: 4 },
  metricSrcText: { fontSize: 8, fontWeight: '800' },

  // Detail
  detailWrap: {
    marginHorizontal: 16, marginTop: 16,
    borderRadius: 20, overflow: 'hidden',
    backgroundColor: '#fff',
    shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 20, elevation: 4,
  },
  detailHeader: {
    flexDirection: 'row', alignItems: 'center',
    padding: 16, gap: 12,
  },
  detailIconWrap: {
    width: 44, height: 44, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center',
  },
  detailName: { fontSize: 16, fontWeight: '800' },
  detailUnit: { fontSize: 11, color: '#9ca3af', fontWeight: '600' },
  detailValueWrap: { alignItems: 'flex-end' },
  detailValue: { fontSize: 22, fontWeight: '800' },
  detailValueTime: { fontSize: 10, color: '#9ca3af', marginTop: 2 },

  // Period Nav
  periodNav: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 10, gap: 12,
    borderBottomWidth: 1, borderBottomColor: '#f3f4f6',
  },
  periodBtn: {
    width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center',
  },
  periodLabel: { flex: 1, alignItems: 'center' },
  periodText: { fontSize: 13, fontWeight: '700', color: '#374151' },

  // Range
  rangeRow: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 10, gap: 6 },
  rangeChip: {
    borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6,
  },
  rangeChipText: { fontSize: 11, fontWeight: '700' },

  // Chart
  chartWrap: {
    marginHorizontal: 16, borderRadius: 16, padding: 12, minHeight: 220,
  },
  chartLoading: { height: 200, justifyContent: 'center' },
  chartShimmer: { height: 160, borderRadius: 12, marginHorizontal: 8, opacity: 0.5 },
  chartEmpty: { height: 200, alignItems: 'center', justifyContent: 'center', gap: 8 },
  chartEmptyText: { fontSize: 13, color: '#9ca3af', fontWeight: '600' },

  // Legend
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 6, paddingHorizontal: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { fontSize: 11, fontWeight: '700', color: '#6b7280' },

  // Tooltip
  tooltip: {
    position: 'absolute',
    backgroundColor: 'rgba(15,20,35,0.92)', borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 8, minWidth: 130,
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 10, elevation: 5,
  },
  tooltipValue: { fontSize: 18, fontWeight: '800' },
  tooltipTime: { fontSize: 11, color: 'rgba(255,255,255,0.6)', marginTop: 2 },
  tooltipSrc: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  tooltipSrcText: { fontSize: 10, fontWeight: '800' },

  // Stats
  statsRow: { flexDirection: 'row', marginHorizontal: 16, marginTop: 12, gap: 8 },
  statPill: {
    flex: 1, borderRadius: 12, backgroundColor: '#f9fafb',
    borderWidth: 1, borderColor: '#e5e7eb', padding: 10, alignItems: 'center',
  },
  statLabel: { fontSize: 10, fontWeight: '700', color: '#6b7280' },
  statValue: { fontSize: 15, fontWeight: '800', marginTop: 4 },
  statDash: { fontSize: 15, fontWeight: '800', color: '#d1d5db', marginTop: 4 },

  // Log
  logCard: {
    marginHorizontal: 16, marginTop: 16, marginBottom: 24,
    borderRadius: 20, padding: 16,
    shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 16, elevation: 3,
  },
  logCardHeader: { marginBottom: 12 },
  logCardTitle: { fontSize: 16, fontWeight: '800' },
  logCardCount: { fontSize: 11, color: '#9ca3af', fontWeight: '600', marginTop: 2 },
  logEmpty: { alignItems: 'center', paddingVertical: 20, gap: 6 },
  logEmptyText: { fontSize: 13, color: '#d1d5db', fontWeight: '600' },

  logRow: { height: 64, marginBottom: 6 },
  logDelBtn: {
    position: 'absolute', right: 0, top: 0, bottom: 6,
    width: 80, borderRadius: 12,
    backgroundColor: '#ef4444', alignItems: 'center', justifyContent: 'center',
  },
  logContent: { height: 58, borderRadius: 12, borderWidth: 1, borderColor: '#f3f4f6' },
  logInner: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  logTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logTime: { fontSize: 10, color: '#9ca3af', fontWeight: '600' },
  srcBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, paddingHorizontal: 5, paddingVertical: 1 },
  srcBadgeText: { fontSize: 9, fontWeight: '800' },
  logVal: { fontSize: 15, fontWeight: '800', color: '#111827', marginTop: 3 },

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
    width: 52, height: 52, borderRadius: 26,
    alignItems: 'center', justifyContent: 'center',
    shadowOpacity: 0.4, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  fabPressed: { opacity: 0.85, transform: [{ scale: 0.95 }] },

  // Bottom Sheet
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 20, paddingTop: 12, paddingBottom: 36,
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 24, elevation: 20,
  },
  sheetHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#d1d5db', alignSelf: 'center', marginBottom: 16 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 },
  sheetIconWrap: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { fontSize: 18, fontWeight: '800' },
  sheetSubtitle: { fontSize: 12, fontWeight: '600' },
  sheetClose: { marginLeft: 'auto', padding: 4 },
  sheetFields: { gap: 16 },
  fieldGroup: { gap: 6 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#6b7280', letterSpacing: 0.3, textTransform: 'uppercase' },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  valueInput: {
    flex: 1, borderWidth: 1.5, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, fontWeight: '600',
    backgroundColor: '#f9fafb',
  },
  noteInput: { minHeight: 64, textAlignVertical: 'top' },
  unitBadge: {
    borderRadius: 8, backgroundColor: '#f3f4f6',
    paddingHorizontal: 10, paddingVertical: 8,
    fontSize: 13, fontWeight: '700', color: '#6b7280',
  },
  sheetSourceRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, marginBottom: 4 },
  sheetSourceText: { fontSize: 11, color: '#9ca3af', fontWeight: '600' },
  sheetActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  btnCancel: {
    flex: 1, borderWidth: 1.5, borderRadius: 14,
    paddingVertical: 14, alignItems: 'center',
  },
  btnCancelText: { fontSize: 15, fontWeight: '700', color: '#6b7280' },
  btnSave: {
    flex: 2, flexDirection: 'row', borderRadius: 14,
    paddingVertical: 14, alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  btnSaveText: { fontSize: 15, fontWeight: '800', color: '#fff' },
});
