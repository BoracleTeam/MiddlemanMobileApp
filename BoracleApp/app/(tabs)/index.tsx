import React, {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { Image } from 'expo-image';

import type { BoraclePayload } from '@/domains/ble/adapters/gatt';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuth } from '@/contexts/AuthContext';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { getCurrentUserProfile, setCurrentUserProfile } from '@/shared/storage/UserProfileStore';
import {
  getSharedPayloadStore,
} from '@/shared/storage/syncRuntime';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
import { useLiveMetricsContext } from '@/shared/context/LiveMetricsContext';
import { useSyncHub } from '@/shared/context/SyncHubContext';
import { PipelineStageCard } from '@/shared/components/PipelineStageCard';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getNotificationPreferences,
  isWithinQuietHours,
  type NotificationPreferences,
} from '@/shared/preferences/NotificationPreferencesStore';
import {
  fetchBatchChartSeries,
  fromBackendMetricKey,
  type ChartDataPoint,
  type ChartSeriesResponse,
} from '@/services/chartService';
import { getRemoteProfile } from '@/services/userService';
import {
  getTodaySummary,
  subscribeToDBUpdated,
  type TodaySummaryResult,
  METRIC_KEYS,
} from '@/services/HealthDB';

/* ============================================================
   Types
   ============================================================ */

type SyncCloudState = 'ok' | 'pending' | 'error';
type SystemHealthStatus = 'ok' | 'degraded' | 'offline';
type DataSource = 'ble' | 'healthkit' | 'healthconnect' | 'manual' | 'unknown';

/** All metric types supported on the Home screen. */
type MetricKind =
  | 'heartRate'
  | 'bloodPressure'
  | 'spo2'
  | 'temperature'
  | 'steps'
  | 'calories'
  | 'hrv'
  | 'respiratoryRate'
  | 'bmi'
  | 'bodyFat'
  | 'vo2Max';

type MetricCardConfig = {
  kind: MetricKind;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
  labelKey: string;
  defaultVisible: boolean;
  accentColor: string;
  darkColor: string;
  lightColor: string;
};

type ResolvedMetric = {
  value: number | string | null;
  unit: string;
  timestamp: number | null;
  source: DataSource;
  sourceLabel: string;
};

/* ============================================================
   Constants: Available Metric Definitions
   ============================================================ */

/** Defines every metric card available in the selector. */
const METRIC_DEFINITIONS: MetricCardConfig[] = [
  {
    kind: 'heartRate',
    icon: 'favorite',
    labelKey: 'home.metric.heartRate',
    defaultVisible: true,
    accentColor: '#ef4444',
    darkColor: '#7f1d1d',
    lightColor: '#fecaca',
  },
  {
    kind: 'bloodPressure',
    icon: 'monitor-heart',
    labelKey: 'home.metric.bloodPressure',
    defaultVisible: true,
    accentColor: '#f97316',
    darkColor: '#7c2d12',
    lightColor: '#fed7aa',
  },
  {
    kind: 'spo2',
    icon: 'air',
    labelKey: 'home.metric.spo2',
    defaultVisible: true,
    accentColor: '#06b6d4',
    darkColor: '#164e63',
    lightColor: '#cffafe',
  },
  {
    kind: 'temperature',
    icon: 'thermostat',
    labelKey: 'home.metric.temperature',
    defaultVisible: true,
    accentColor: '#8b5cf6',
    darkColor: '#4c1d95',
    lightColor: '#ede9fe',
  },
  {
    kind: 'steps',
    icon: 'directions-walk',
    labelKey: 'home.metric.steps',
    defaultVisible: false,
    accentColor: '#22c55e',
    darkColor: '#14532d',
    lightColor: '#bbf7d0',
  },
  {
    kind: 'calories',
    icon: 'local-fire-department',
    labelKey: 'home.metric.calories',
    defaultVisible: false,
    accentColor: '#eab308',
    darkColor: '#713f12',
    lightColor: '#fef9c3',
  },
  {
    kind: 'hrv',
    icon: 'show-chart',
    labelKey: 'home.metric.hrv',
    defaultVisible: false,
    accentColor: '#ec4899',
    darkColor: '#831843',
    lightColor: '#fbcfe8',
  },
  {
    kind: 'respiratoryRate',
    icon: 'wind-power',
    labelKey: 'home.metric.respiratoryRate',
    defaultVisible: false,
    accentColor: '#14b8a6',
    darkColor: '#134e4a',
    lightColor: '#ccfbf1',
  },
  {
    kind: 'bmi',
    icon: 'straighten',
    labelKey: 'profile.title.overview',
    defaultVisible: false,
    accentColor: '#64748b',
    darkColor: '#334155',
    lightColor: '#e2e8f0',
  },
  {
    kind: 'bodyFat',
    icon: 'percent',
    labelKey: 'home.quick.bodyFat',
    defaultVisible: false,
    accentColor: '#a16207',
    darkColor: '#713f12',
    lightColor: '#fef08a',
  },
  {
    kind: 'vo2Max',
    icon: 'fitness-center',
    labelKey: 'home.quick.vo2max',
    defaultVisible: false,
    accentColor: '#0284c7',
    darkColor: '#0c4a6e',
    lightColor: '#bae6fd',
  },
];

/* ============================================================
   AsyncStorage key for persisting user's metric selection
   ============================================================ */
const METRIC_SELECTION_KEY = '@home_metric_selection';

/* ============================================================
   Utility Helpers
   ============================================================ */

function todayStart(): number {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
}

function toShortAgo(ts: number | null): string {
  if (!ts) return '-';
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}h`;
  return `${Math.floor(hour / 24)}d`;
}

function formatCount(value: number, language: 'vi' | 'en'): string {
  return value.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US');
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function numberValue(payload: BoraclePayload | null): number | null {
  if (!payload) return null;
  const value = payload.payload?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function detectBackendSource(source: string | null | undefined): { source: DataSource; sourceLabel: string } {
  const normalized = (source ?? '').toUpperCase();
  if (normalized.includes('HEALTH_KIT') || normalized.includes('HEALTHKIT') || normalized.includes('APPLE')) {
    return { source: 'healthkit', sourceLabel: 'HealthKit' };
  }
  if (normalized.includes('HEALTH_CONNECT')) {
    return { source: 'healthconnect', sourceLabel: 'Health Connect' };
  }
  if (normalized.includes('MANUAL')) {
    return { source: 'manual', sourceLabel: 'Manual' };
  }
  if (normalized.includes('BLE') || normalized.includes('POLAR') || normalized.includes('WEARABLE')) {
    return { source: 'ble', sourceLabel: normalized.includes('POLAR') ? 'Polar H10' : 'BLE' };
  }
  return { source: 'unknown', sourceLabel: source || 'Boracle Platform' };
}

/**
 * Simple helper to get source label from deviceId.
 * Just checks prefixes - no complex logic.
 */
function getSourceLabel(deviceId: string | null | undefined): string {
  const id = (deviceId ?? '').toLowerCase().trim();
  if (id.startsWith('healthconnect:')) return 'Health Connect';
  if (id.startsWith('healthkit:')) return 'HealthKit';
  if (id.startsWith('manual:') || id === 'manual_entry') return 'Manual';
  if (id.startsWith('pol_')) return 'Polar H10';
  if (id.includes('ble') || id.includes(':')) return 'BLE Device';
  return id || 'Unknown';
}

function toShortDeviceId(deviceId: string): string {
  if (!deviceId) return '-';
  if (deviceId.length <= 12) return deviceId;
  return `${deviceId.slice(0, 6)}...${deviceId.slice(-4)}`;
}

function parseBloodPressure(
  payload: BoraclePayload | null
): { text: string; sys: number | null; dia: number | null } {
  if (!payload) return { text: '---', sys: null, dia: null };
  const sec = payload.payload?.secondary_values as Record<string, unknown>;
  const sys =
    typeof sec?.systolic_mmHg === 'number' ? Math.round(sec.systolic_mmHg) : null;
  const dia =
    typeof sec?.diastolic_mmHg === 'number'
      ? Math.round(sec.diastolic_mmHg)
      : null;
  if (sys != null && dia != null) return { text: `${sys}/${dia}`, sys, dia };
  const v = numberValue(payload);
  if (v != null) return { text: `${Math.round(v)}`, sys: v, dia: null };
  return { text: '---', sys: null, dia: null };
}

/** Returns the metric type string in SQLite for each MetricKind. */
function metricKindToType(kind: MetricKind): string {
  const map: Record<MetricKind, string> = {
    heartRate: 'HEART_RATE',
    bloodPressure: 'BLOOD_PRESSURE',
    spo2: 'SPO2',
    temperature: 'TEMPERATURE',
    steps: 'STEP_COUNT',
    calories: 'ACTIVE_ENERGY_BURNED',
    hrv: 'HEART_RATE_VARIABILITY_SDNN',
    respiratoryRate: 'RESPIRATION_RATE',
    bmi: 'BODY_MASS_INDEX',
    bodyFat: 'BODY_FAT_PERCENTAGE',
    vo2Max: 'VO2_MAX',
  };
  return map[kind] ?? kind.toUpperCase();
}

const HOME_TODAY_CHART_METRIC_KEYS = [
  'HEART_RATE',
  'BLOOD_PRESSURE',
  'BLOOD_PRESSURE_SYSTOLIC',
  'BLOOD_PRESSURE_DIASTOLIC',
  'SPO2',
  'TEMPERATURE',
  'STEP_COUNT',
  'ACTIVE_ENERGY_BURNED',
  'HEART_RATE_VARIABILITY_SDNN',
  'RESPIRATION_RATE',
  'BODY_MASS_INDEX',
  'BODY_FAT_PERCENTAGE',
] as const;

const HOME_METRIC_UNITS: Partial<Record<MetricKind, string>> = {
  heartRate: 'bpm',
  bloodPressure: 'mmHg',
  spo2: '%',
  temperature: '°C',
  steps: 'steps',
  calories: 'kcal',
  hrv: 'ms',
  respiratoryRate: '/min',
  bmi: '',
  bodyFat: '%',
};

function latestTodayPoint(series: ChartSeriesResponse | null | undefined): ChartDataPoint | null {
  const points = series?.points ?? [];
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const point = points[i];
    if (!point.gap && point.avg != null && Number.isFinite(point.avg)) {
      return point;
    }
  }
  return null;
}

function backendTodayPointToResolved(
  point: ChartDataPoint | null | undefined,
  kind: MetricKind,
): ResolvedMetric | null {
  if (!point || point.avg == null) return null;
  const ts = new Date(point.bucket).getTime();
  const src = detectBackendSource(point.topSource);
  return {
    value: point.avg,
    unit: HOME_METRIC_UNITS[kind] ?? 'raw',
    timestamp: ts,
    source: src.source,
    sourceLabel: src.sourceLabel,
  };
}

function newerMetric(local: ResolvedMetric | null, remote: ResolvedMetric | null): ResolvedMetric | null {
  if (!remote) return local;
  if (!local) return remote;
  const remoteTs = remote.timestamp ?? 0;
  const localTs = local.timestamp ?? 0;
  return remoteTs > localTs ? remote : local;
}

function mergeBackendTodayChartIntoHome(
  local: Record<MetricKind, ResolvedMetric | null>,
  seriesByKey: Partial<Record<string, ChartSeriesResponse>>,
): Record<MetricKind, ResolvedMetric | null> {
  const next = { ...local };
  next.heartRate = newerMetric(next.heartRate, backendTodayPointToResolved(latestTodayPoint(seriesByKey.HEART_RATE), 'heartRate'));
  next.spo2 = newerMetric(next.spo2, backendTodayPointToResolved(latestTodayPoint(seriesByKey.SPO2), 'spo2'));
  next.temperature = newerMetric(next.temperature, backendTodayPointToResolved(latestTodayPoint(seriesByKey.TEMPERATURE), 'temperature'));
  next.steps = newerMetric(next.steps, backendTodayPointToResolved(latestTodayPoint(seriesByKey.STEP_COUNT), 'steps'));
  next.calories = newerMetric(next.calories, backendTodayPointToResolved(latestTodayPoint(seriesByKey.ACTIVE_ENERGY_BURNED), 'calories'));
  next.hrv = newerMetric(next.hrv, backendTodayPointToResolved(latestTodayPoint(seriesByKey.HEART_RATE_VARIABILITY_SDNN), 'hrv'));
  next.respiratoryRate = newerMetric(next.respiratoryRate, backendTodayPointToResolved(latestTodayPoint(seriesByKey.RESPIRATION_RATE), 'respiratoryRate'));
  next.bmi = newerMetric(next.bmi, backendTodayPointToResolved(latestTodayPoint(seriesByKey.BODY_MASS_INDEX), 'bmi'));
  next.bodyFat = newerMetric(next.bodyFat, backendTodayPointToResolved(latestTodayPoint(seriesByKey.BODY_FAT_PERCENTAGE), 'bodyFat'));

  const bp = backendTodayPointToResolved(latestTodayPoint(seriesByKey.BLOOD_PRESSURE), 'bloodPressure');
  const sys = backendTodayPointToResolved(latestTodayPoint(seriesByKey.BLOOD_PRESSURE_SYSTOLIC), 'bloodPressure');
  const dia = backendTodayPointToResolved(latestTodayPoint(seriesByKey.BLOOD_PRESSURE_DIASTOLIC), 'bloodPressure');
  let remoteBp = bp;
  if (sys?.value != null && dia?.value != null) {
    remoteBp = {
      value: `${Math.round(Number(sys.value))}/${Math.round(Number(dia.value))}`,
      unit: 'mmHg',
      timestamp: Math.max(sys.timestamp ?? 0, dia.timestamp ?? 0),
      source: sys.source,
      sourceLabel: sys.sourceLabel,
    };
  }
  next.bloodPressure = newerMetric(next.bloodPressure, remoteBp);

  return next;
}

async function fetchTodayChartSeriesByKey(): Promise<Partial<Record<string, ChartSeriesResponse>>> {
  const since = todayStart();
  const until = since + 24 * 60 * 60 * 1000;
  try {
    const responses = await fetchBatchChartSeries([...HOME_TODAY_CHART_METRIC_KEYS], since, until, 'HOURLY');
    const map: Partial<Record<string, ChartSeriesResponse>> = {};
    for (const response of responses) {
      const appKey = fromBackendMetricKey(response.metricKey);
      if (appKey) {
        map[appKey] = response;
      }
    }
    return map;
  } catch (error) {
    console.warn('[HomeScreen] Today snapshot API unavailable, using local data:', error);
    return {};
  }
}

async function loadHomeProfile(isLoggedIn: boolean, token: string | undefined) {
  const local = await getCurrentUserProfile();
  if (!isLoggedIn || !token) {
    return local;
  }

  try {
    const remote = await getRemoteProfile();
    const updated: any = {
      ...(local || {}),
      fullName: remote.fullName || local?.fullName,
      email: remote.email || local?.email,
      phoneNumber: remote.phoneNumber || local?.phoneNumber,
      avatarUri: remote.avatarUrl || local?.avatarUri,
      gender: remote.gender || local?.gender,
      birthDate: remote.birthDate || local?.birthDate,
      height: remote.height ?? local?.height,
      weight: remote.weight ?? local?.weight,
      goal: remote.goal || local?.goal,
      role: local?.role || 'USER',
    };
    await setCurrentUserProfile(updated);
    return updated;
  } catch (error) {
    console.debug('[HomeScreen] Fallback to local profile', error);
    return local;
  }
}

function getGreetingKey():
  | 'home.greeting.morning'
  | 'home.greeting.afternoon'
  | 'home.greeting.evening' {
  const hour = new Date().getHours();
  if (hour < 12) return 'home.greeting.morning';
  if (hour < 18) return 'home.greeting.afternoon';
  return 'home.greeting.evening';
}

/* ============================================================
   Goal Settings Modal — user sets daily steps / calories targets
   ============================================================ */

function GoalSettingsModal({
  visible,
  currentGoals,
  onSave,
  onClose,
  t,
  isDark,
}: {
  visible: boolean;
  currentGoals: { steps: number; calories: number };
  onSave: (goals: { steps: number; calories: number }) => void;
  onClose: () => void;
  t: (key: string) => string;
  isDark: boolean;
}) {
  const [steps, setSteps] = useState(String(currentGoals.steps));
  const [calories, setCalories] = useState(String(currentGoals.calories));

  // Sync local state when modal opens with updated props.
  useEffect(() => {
    if (visible) {
      setSteps(String(currentGoals.steps));
      setCalories(String(currentGoals.calories));
    }
  }, [visible, currentGoals]);

  const handleSave = () => {
    const stepsNum = Math.max(100, parseInt(steps, 10) || 10000);
    const calNum = Math.max(10, parseInt(calories, 10) || 500);
    onSave({ steps: stepsNum, calories: calNum });
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={[styles.modalSheet, { backgroundColor: isDark ? '#0f1b2d' : '#f8fafc' }]}>
          <View style={styles.modalHandle} />
          <Text style={[styles.modalTitle, { color: isDark ? '#e8edf3' : '#0f172a' }]}>
            {t('home.goal.title')}
          </Text>

          {/* Steps goal */}
          <View style={styles.goalRow}>
            <View style={styles.goalLabelRow}>
              <MaterialIcons name="directions-walk" size={18} color="#22c55e" />
              <Text style={[styles.goalLabel, { color: isDark ? '#e8edf3' : '#0f172a' }]}>
                {t('home.goal.steps')}
              </Text>
            </View>
            <View style={[styles.goalInputWrap, { backgroundColor: isDark ? '#162032' : '#f1f5f9' }]}>
              <TextInput
                value={steps}
                onChangeText={setSteps}
                keyboardType="number-pad"
                style={[styles.goalInput, { color: isDark ? '#e8edf3' : '#0f172a' }]}
                placeholderTextColor={isDark ? '#5a7a99' : '#94a3b8'}
              />
              <Text style={[styles.goalInputSuffix, { color: isDark ? '#5a7a99' : '#64748b' }]}>
                steps
              </Text>
            </View>
          </View>

          {/* Calories goal */}
          <View style={styles.goalRow}>
            <View style={styles.goalLabelRow}>
              <MaterialIcons name="local-fire-department" size={18} color="#f97316" />
              <Text style={[styles.goalLabel, { color: isDark ? '#e8edf3' : '#0f172a' }]}>
                {t('home.goal.calories')}
              </Text>
            </View>
            <View style={[styles.goalInputWrap, { backgroundColor: isDark ? '#162032' : '#f1f5f9' }]}>
              <TextInput
                value={calories}
                onChangeText={setCalories}
                keyboardType="number-pad"
                style={[styles.goalInput, { color: isDark ? '#e8edf3' : '#0f172a' }]}
                placeholderTextColor={isDark ? '#5a7a99' : '#94a3b8'}
              />
              <Text style={[styles.goalInputSuffix, { color: isDark ? '#5a7a99' : '#64748b' }]}>
                kcal
              </Text>
            </View>
          </View>

          {/* Actions */}
          <View style={styles.goalActions}>
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [
                styles.goalCancelBtn,
                { borderColor: isDark ? '#1e3050' : '#e2e8f0' },
                pressed && styles.cardPressed,
              ]}>
              <Text style={[styles.goalCancelBtnText, { color: isDark ? '#8fa8bf' : '#475569' }]}>
                {t('home.goal.cancel')}
              </Text>
            </Pressable>
            <Pressable
              onPress={handleSave}
              style={({ pressed }) => [
                styles.goalSaveBtn,
                { backgroundColor: isDark ? '#1e88e5' : '#0f4c81' },
                pressed && styles.cardPressed,
              ]}>
              <Text style={styles.goalSaveBtnText}>{t('home.goal.save')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/* ============================================================
   Notification Banner — health alert cards that slide in from top
   ============================================================ */

function NotificationBanner({
  alerts,
  onDismiss,
  onView,
  isDark,
}: {
  alerts: Array<{
    id: string;
    type: 'warning' | 'success' | 'critical';
    icon: string;
    iconBg: string;
    title: string;
    message: string;
  }>;
  onDismiss: (id: string) => void;
  onView: (id: string) => void;
  isDark: boolean;
}) {
  if (alerts.length === 0) return null;

  return (
    <View style={styles.notificationContainer}>
      {alerts.map((alert) => {
        const borderColor =
          alert.type === 'critical'
            ? '#ef4444'
            : alert.type === 'success'
            ? '#22c55e'
            : '#f59e0b';

        return (
          <View
            key={alert.id}
            style={[
              styles.notificationCard,
              {
                backgroundColor: isDark ? '#1a0a0a' : '#fff7ed',
                borderLeftColor: borderColor,
                borderColor: isDark ? '#2a1010' : '#fed7aa',
              },
            ]}>
            <View style={[styles.notificationIconWrap, { backgroundColor: alert.iconBg }]}>
              <MaterialIcons name={alert.icon as any} size={16} color="#fff" />
            </View>
            <View style={styles.notificationContent}>
              <Text
                style={[
                  styles.notificationTitle,
                  { color: isDark ? '#fca5a5' : '#7c2d12' },
                ]}>
                {alert.title}
              </Text>
              <Text
                style={[
                  styles.notificationMessage,
                  { color: isDark ? '#fca5a5' : '#9a3412' },
                ]}
                numberOfLines={2}>
                {alert.message}
              </Text>
            </View>
            <View style={styles.notificationActions}>
              <Pressable
                onPress={() => onView(alert.id)}
                style={({ pressed }) => [
                  styles.notificationViewBtn,
                  { backgroundColor: `${alert.iconBg}20` },
                  pressed && styles.cardPressed,
                ]}>
                <Text style={[styles.notificationViewBtnText, { color: alert.iconBg }]}>
                  View
                </Text>
              </Pressable>
              <Pressable
                onPress={() => onDismiss(alert.id)}
                style={({ pressed }) => [
                  styles.notificationDismissBtn,
                  pressed && styles.cardPressed,
                ]}>
                <MaterialIcons name="close" size={16} color={isDark ? '#5a7a99' : '#94a3b8'} />
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/* ============================================================
   Sub-Components
   ============================================================ */

/** System-level status dot with label. */
/**
 * Compact pill showing system health status with color + label.
 * E.g. a green dot with "All good" text inside a small rounded chip.
 */
function SystemStatusPill({
  status,
  isDark,
}: {
  status: SystemHealthStatus;
  isDark: boolean;
}) {
  const colorMap: Record<SystemHealthStatus, string> = {
    ok: '#22c55e',
    degraded: '#f59e0b',
    offline: '#ef4444',
  };
  const labelMap: Record<SystemHealthStatus, { vi: string; en: string }> = {
    ok: { vi: 'Hệ thống tốt', en: 'All good' },
    degraded: { vi: 'Không ổn định', en: 'Unstable' },
    offline: { vi: 'Mất kết nối', en: 'Offline' },
  };
  const bgMap: Record<SystemHealthStatus, string> = {
    ok: 'rgba(34,197,94,0.12)',
    degraded: 'rgba(245,158,11,0.12)',
    offline: 'rgba(239,68,68,0.12)',
  };

  const label = isDark ? labelMap[status].en : labelMap[status].vi;
  const color = colorMap[status];
  const bg = bgMap[status];

  return (
    <View style={[styles.statusPill, { backgroundColor: bg }]}>
      <View style={[styles.statusPillDot, { backgroundColor: color }]} />
      <Text style={[styles.statusPillLabel, { color }]}>{label}</Text>
    </View>
  );
}

/**
 * Premium metric card: no meaningless arc rings.
 * Shows the last known value with a freshness indicator and "last seen" timestamp.
 * The card never goes blank — it shows stale data in a muted style instead.
 */
function ModernMetricCard({
  title,
  icon,
  iconColor,
  value,
  unit,
  subtitle,
  freshnessMinutes,
  accentColor,
  cardBg,
  isDark,
  onPress,
}: {
  title: string;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
  iconColor: string;
  value: string;
  unit: string;
  subtitle: string;
  freshnessMinutes: number | null;
  accentColor: string;
  cardBg: string;
  isDark: boolean;
  onPress?: () => void;
}) {
  const hasValue = value !== '--' && value !== '---';
  const isStale = freshnessMinutes != null && freshnessMinutes >= 30;

  const freshnessColor = useMemo(() => {
    if (freshnessMinutes == null) return '#64748b';
    if (freshnessMinutes < 5) return '#22c55e';
    if (freshnessMinutes < 30) return '#eab308';
    if (freshnessMinutes < 120) return '#f97316';
    return '#ef4444';
  }, [freshnessMinutes]);

  const glowColor = useMemo(() => {
    const hex = accentColor.replace('#', '');
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return `rgba(${r},${g},${b},0.18)`;
  }, [accentColor]);

  const lastSeenLabel = useMemo(() => {
    if (freshnessMinutes == null) return null;
    if (freshnessMinutes < 1) return 'just now';
    if (freshnessMinutes < 60) return `${freshnessMinutes}m ago`;
    const h = Math.floor(freshnessMinutes / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
  }, [freshnessMinutes]);

  const valueColor = isStale
    ? isDark ? '#4a6080' : '#94a3b8'
    : isDark ? '#e8edf3' : '#0f172a';

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.fitnessCard,
        {
          backgroundColor: isDark ? '#162032' : '#ffffff',
          shadowColor: accentColor,
          opacity: isStale ? 0.75 : 1,
        },
        pressed && styles.cardPressed,
      ]}>
      {/* Colored ambient glow strip at bottom */}
      <View style={[styles.fitnessCardGlow, { backgroundColor: glowColor }]} />

      <View style={styles.fitnessCardInner}>
        {/* HEADER: icon + title */}
        <View style={styles.fitnessCardHeader}>
          <View style={styles.fitnessCardHeaderLeft}>
            <View
              style={[
                styles.fitnessCardIconWrap,
                { backgroundColor: `${accentColor}15` },
              ]}>
              <MaterialIcons name={icon} size={13} color={accentColor} />
            </View>
            <Text
              style={[
                styles.fitnessCardTitle,
                { color: isDark ? '#8fa8bf' : '#64748b' },
              ]}
              numberOfLines={1}>
              {title}
            </Text>
          </View>
          {/* Freshness indicator dot */}
          <View
            style={[
              styles.fitnessFreshnessDot,
              {
                backgroundColor: freshnessColor,
                borderColor: isDark ? '#162032' : '#ffffff',
              },
            ]}
          />
        </View>

        {/* BODY: large value + unit + source */}
        <View style={styles.fitnessCardBody}>
          {hasValue ? (
            <>
              <View style={styles.fitnessCardValueCol}>
                <View style={styles.fitnessCardValueRow}>
                  <Text
                    style={[
                      styles.fitnessCardValue,
                      { color: valueColor },
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit>
                    {value}
                  </Text>
                  <Text
                    style={[
                      styles.fitnessCardUnit,
                      { color: isStale ? (isDark ? '#3a5070' : '#cbd5e1') : (isDark ? '#5a7a99' : '#94a3b8') },
                    ]}>
                    {unit}
                  </Text>
                </View>
                <View style={styles.fitnessCardMeta}>
                  {subtitle ? (
                    <View
                      style={[
                        styles.fitnessSourceBadge,
                        { backgroundColor: `${accentColor}15` },
                      ]}>
                      <Text
                        style={[
                          styles.fitnessSourceText,
                          { color: isStale ? (isDark ? '#3a5070' : '#cbd5e1') : accentColor },
                        ]}>
                        {subtitle}
                      </Text>
                    </View>
                  ) : null}
                  {lastSeenLabel && (
                    <Text
                      style={[
                        styles.fitnessLastSeen,
                        { color: isStale ? (isDark ? '#3a5070' : '#cbd5e1') : (isDark ? '#3a5070' : '#94a3b8') },
                      ]}>
                      {lastSeenLabel}
                    </Text>
                  )}
                </View>
              </View>
            </>
          ) : (
            <View style={styles.fitnessCardValueCol}>
              <Text
                style={[
                  styles.fitnessCardEmpty,
                  { color: isDark ? '#2a4060' : '#cbd5e1' },
                ]}>
                --
              </Text>
              <Text
                style={[
                  styles.fitnessCardNoData,
                  { color: isDark ? '#2a4060' : '#cbd5e1' },
                ]}>
                No data
              </Text>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}

/** Activity ring / bar component for steps/calories. */
function ActivityBar({
  value,
  max,
  color,
  label,
  unit,
  isDark,
}: {
  value: number;
  max: number;
  color: string;
  label: string;
  unit: string;
  isDark: boolean;
}) {
  const fillPct = Math.min(1, value / max);
  const barColor = isDark
    ? `${color}cc`
    : color;

  return (
    <View style={[styles.activityBarWrap, { borderColor: isDark ? '#1e3050' : '#e2e8f0' }]}>
      <View style={styles.activityBarHeader}>
        <Text style={[styles.activityBarLabel, { color: isDark ? '#e8edf3' : '#0f172a' }]}>
          {label}
        </Text>
        <Text style={[styles.activityBarValue, { color: isDark ? '#e8edf3' : '#0f172a' }]}>
          {formatCount(Math.round(value), 'en')} <Text style={styles.activityBarUnit}>{unit}</Text>
        </Text>
      </View>
      <View style={[styles.activityBarTrack, { backgroundColor: isDark ? '#1e3050' : '#e2e8f0' }]}>
        <View
          style={[
            styles.activityBarFill,
            { backgroundColor: barColor, width: `${fillPct * 100}%` },
          ]}
        />
      </View>
      <Text style={[styles.activityBarMax, { color: isDark ? '#5a7a99' : '#94a3b8' }]}>
        Goal: {formatCount(max, 'en')} {unit}
      </Text>
    </View>
  );
}

/** Smart suggestion card. */
function SuggestionCard({
  icon,
  iconBg,
  text,
  isDark,
}: {
  icon: string;
  iconBg: string;
  text: string;
  isDark: boolean;
}) {
  return (
    <View
      style={[
        styles.suggestionCard,
        {
          backgroundColor: isDark ? '#0f1b2d' : '#ffffff',
          borderColor: isDark ? '#1e3050' : '#e2e8f0',
        },
      ]}>
      <View style={[styles.suggestionIcon, { backgroundColor: iconBg }]}>
        <MaterialIcons name={icon as any} size={16} color="#fff" />
      </View>
      <Text
        style={[styles.suggestionText, { color: isDark ? '#8fa8bf' : '#475569' }]}
        numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
}

/** Metric selector modal for customizing displayed metrics. */
function MetricSelectorModal({
  visible,
  selectedKinds,
  allDefinitions,
  t,
  isDark,
  onToggle,
  onDone,
}: {
  visible: boolean;
  selectedKinds: MetricKind[];
  allDefinitions: MetricCardConfig[];
  t: (key: string) => string;
  isDark: boolean;
  onToggle: (kind: MetricKind) => void;
  onDone: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onDone}>
      <View style={styles.modalBackdrop}>
        <View
          style={[
            styles.modalSheet,
            { backgroundColor: isDark ? '#0f1b2d' : '#f8fafc' },
          ]}>
          {/* Handle bar */}
          <View style={styles.modalHandle} />

          {/* Header */}
          <View style={styles.modalHeader}>
            <Text
              style={[
                styles.modalTitle,
                { color: isDark ? '#e8edf3' : '#0f172a' },
              ]}>
              {t('home.metricSelector.title')}
            </Text>
            <Text
              style={[
                styles.modalSubtitle,
                { color: isDark ? '#5a7a99' : '#64748b' },
              ]}>
              {t('home.metricSelector.subtitle')}
            </Text>
          </View>

          {/* Metric list */}
          <ScrollView style={styles.modalList} showsVerticalScrollIndicator={false}>
            {allDefinitions.map((def) => {
              const isSelected = selectedKinds.includes(def.kind);
              return (
                <Pressable
                  key={def.kind}
                  onPress={() => onToggle(def.kind)}
                  style={[
                    styles.metricOptionRow,
                    {
                      backgroundColor: isDark ? '#162032' : '#ffffff',
                      borderColor: isDark ? '#1e3050' : '#e2e8f0',
                    },
                  ]}>
                  <View style={styles.metricOptionLeft}>
                    <View
                      style={[
                        styles.metricOptionDot,
                        { backgroundColor: def.accentColor },
                      ]}
                    />
                    <MaterialIcons
                      name={def.icon}
                      size={18}
                      color={def.accentColor}
                    />
                    <Text
                      style={[
                        styles.metricOptionLabel,
                        { color: isDark ? '#e8edf3' : '#0f172a' },
                      ]}>
                      {t(def.labelKey as any)}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.metricOptionToggle,
                      {
                        backgroundColor: isSelected
                          ? def.accentColor
                          : isDark
                          ? '#1e3050'
                          : '#e2e8f0',
                      },
                    ]}>
                    <MaterialIcons
                      name={isSelected ? 'check' : 'add'}
                      size={16}
                      color={isSelected ? '#fff' : isDark ? '#8fa8bf' : '#64748b'}
                    />
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Done button */}
          <Pressable
            onPress={onDone}
            style={({ pressed }) => [
              styles.modalDoneBtn,
              { backgroundColor: isDark ? '#1e88e5' : '#0f4c81' },
              pressed && styles.cardPressed,
            ]}>
            <Text style={styles.modalDoneBtnText}>
              {t('home.metricSelector.done')}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/* ============================================================
   Main HomeScreen Component
   ============================================================ */
export default function HomeScreen() {
  const { language, t } = useAppPreferences();
  const { isLoading: authLoading, isLoggedIn, user } = useAuth();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const { devices, primaryDeviceId, syncFromSqliteStore } = useLiveMetricsContext();

  /* ---- Colour palette ---- */
  const ui = useMemo(
    () => ({
      page: isDark ? '#080d14' : '#f0f4f9',
      card: isDark ? '#0f1b2d' : '#ffffff',
      cardElevated: isDark ? '#162032' : '#ffffff',

      textPrimary: isDark ? '#e8edf3' : '#0f172a',
      textSecondary: isDark ? '#8fa8bf' : '#475569',
      textTertiary: isDark ? '#5a7a99' : '#94a3b8',

      border: isDark ? '#1e3050' : '#e2e8f0',

      heroBg1: isDark ? '#0d2040' : '#0f3460',
      heroBg2: isDark ? '#0a1c38' : '#0a2647',
      heroAccent: isDark ? '#1a6fa8' : '#0f4c81',

      statusOk: '#22c55e',
      statusWarning: '#f59e0b',
      statusError: '#ef4444',

      pipelineBg: isDark ? '#154a75' : '#1f5e94',
      pipelineLine: isDark ? '#bfdbfe' : '#93c5fd',

      chipBg: isDark ? '#1a2d45' : '#f1f5f9',
      chipBorder: isDark ? '#2a4060' : '#d1d5db',

      accent: isDark ? '#1e88e5' : '#0f4c81',
      accentText: '#ffffff',

      accentSoft: isDark ? '#0d2a45' : '#eff6ff',

      appBarBg: isDark ? '#0b1520' : '#ffffff',
      appBarBorder: isDark ? '#162030' : '#e2e8f0',

      syncHubBg: isDark ? '#0d1f30' : '#f0f8ff',
      syncHubBorder: isDark ? '#1a3050' : '#cce4f7',

      liveGreen: '#16a34a',
    }),
    [isDark]
  );

  const store = useMemo(() => getSharedPayloadStore(), []);

  /* ---- User goals (persisted) ---- */
  const [goals, setGoals] = useState({ steps: 10000, calories: 500 });
  const [goalLoaded, setGoalLoaded] = useState(false);
  const [goalModalVisible, setGoalModalVisible] = useState(false);

  /* ---- Notification alerts (threshold-based, ephemeral) ---- */
  type NotificationAlert = {
    id: string;
    type: 'warning' | 'success' | 'critical';
    icon: string;
    iconBg: string;
    title: string;
    message: string;
    metricKind?: MetricKind;
  };
  const [alerts, setAlerts] = useState<NotificationAlert[]>([]);
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);

  /* ---- User profile ---- */
  const [userName, setUserName] = useState<string | null>(null);
  const [avatarUri, setAvatarUri] = useState<string | null>(null);

  /* ---- BLE device state (synced from LiveMetricsContext) ---- */
  // deviceLive/deviceName/deviceIdShort are now derived from context.
  // Local setters removed — LiveMetricsContext is the single source of truth.
  const [battery, setBattery] = useState<number | null>(null);
  const [latestMetricType, setLatestMetricType] = useState<string | null>(null);

  /* ---- Sync state — unified via SyncHubContext ---- */
  const [dbBytes, setDbBytes] = useState(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);

  // Unified sync state from SyncHubContext (event-driven pendingCount, network-aware, locked).
  const { pendingCount, networkStatus, syncState: hubSyncState, lastSyncAt, forceSync } = useSyncHub();
  // Derive local-only UI state from SyncHub.
  const syncing = hubSyncState === 'syncing';
  const unsynced = pendingCount;
  const isOnline = networkStatus === 'online';
  const syncState: SyncCloudState = hubSyncState === 'syncing' ? 'pending' : hubSyncState === 'error' ? 'error' : 'ok';

  /* ---- Resolved metrics from data-fusion ---- */
  const [metrics, setMetrics] = useState<Record<MetricKind, ResolvedMetric | null>>({
    heartRate: null,
    bloodPressure: null,
    spo2: null,
    temperature: null,
    steps: null,
    calories: null,
    hrv: null,
    respiratoryRate: null,
    bmi: null,
    bodyFat: null,
    vo2Max: null,
  });

  /* ---- Activity stats (aggregated today) ---- */
  const [activitySteps, setActivitySteps] = useState(0);
  const [activityCalories, setActivityCalories] = useState(0);

  /* ---- Customizable metric selection ---- */
  const [selectedMetricKinds, setSelectedMetricKinds] = useState<MetricKind[]>([]);
  const [selectorVisible, setSelectorVisible] = useState(false);
  const [selectorLoaded, setSelectorLoaded] = useState(false);

  /* ---- System health ---- */
  // deviceLive: derived from context, evaluates status for each device.
  const deviceLive = useMemo(() => {
    const activeDevices = Object.values(devices).filter(d => d.status === 'CONNECTED' || d.status === 'RECONNECTING');
    return activeDevices.length > 0;
  }, [devices]);

  const systemStatus = useMemo((): SystemHealthStatus => {
    if (!isOnline) return 'offline';
    if (!deviceLive && unsynced > 50) return 'degraded';
    return 'ok';
  }, [isOnline, deviceLive, unsynced]);

  /* ================================================================
     Load persisted metric selection from AsyncStorage
     ================================================================ */
  useEffect(() => {
    if (selectorLoaded) return;
    (async () => {
      try {
        const AsyncStorage = await import('@react-native-async-storage/async-storage');
        const saved = await AsyncStorage.default.getItem(METRIC_SELECTION_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as MetricKind[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            setSelectedMetricKinds(parsed);
          } else {
            setSelectedMetricKinds(
              METRIC_DEFINITIONS.filter((d) => d.defaultVisible).map((d) => d.kind)
            );
          }
        } else {
          setSelectedMetricKinds(
            METRIC_DEFINITIONS.filter((d) => d.defaultVisible).map((d) => d.kind)
          );
        }
      } catch {
        setSelectedMetricKinds(
          METRIC_DEFINITIONS.filter((d) => d.defaultVisible).map((d) => d.kind)
        );
      }
      setSelectorLoaded(true);
    })();
  }, [selectorLoaded]);

  /* ================================================================
     Load persisted daily goals from AsyncStorage
     ================================================================ */
  useEffect(() => {
    if (goalLoaded) return;
    (async () => {
      try {
        const AsyncStorage = await import('@react-native-async-storage/async-storage');
        const saved = await AsyncStorage.default.getItem('@home_daily_goals');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed?.steps > 0 && parsed?.calories > 0) {
            setGoals({ steps: parsed.steps, calories: parsed.calories });
          }
        }
      } catch {
        // Use defaults.
      }
      setGoalLoaded(true);
    })();
  }, [goalLoaded]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      getNotificationPreferences()
        .then((prefs) => {
          if (alive) setNotificationPrefs(prefs);
        })
        .catch(() => {
          if (alive) setNotificationPrefs(DEFAULT_NOTIFICATION_PREFERENCES);
        });
      return () => {
        alive = false;
      };
    }, [])
  );

  const persistGoals = useCallback(async (newGoals: { steps: number; calories: number }) => {
    try {
      const AsyncStorage = await import('@react-native-async-storage/async-storage');
      await AsyncStorage.default.setItem('@home_daily_goals', JSON.stringify(newGoals));
    } catch {
      // Non-critical.
    }
  }, []);

  /* ================================================================
     Persist metric selection to AsyncStorage
     ================================================================ */
  const persistMetricSelection = useCallback(async (kinds: MetricKind[]) => {
    try {
      const AsyncStorage = await import('@react-native-async-storage/async-storage');
      await AsyncStorage.default.setItem(METRIC_SELECTION_KEY, JSON.stringify(kinds));
    } catch {
      // Non-critical; silently ignore storage errors.
    }
  }, []);

  const handleToggleMetric = useCallback(
    (kind: MetricKind) => {
      setSelectedMetricKinds((prev) => {
        const next = prev.includes(kind)
          ? prev.filter((k) => k !== kind)
          : [...prev, kind];
        void persistMetricSelection(next);
        return next;
      });
    },
    [persistMetricSelection]
  );

  /* ================================================================
     Data Fusion: fetch all metrics for today from SQLite
     ================================================================ */
  const resolveAllMetrics = useCallback(
    async (
      storeInstance: ReturnType<typeof getSharedPayloadStore>
    ): Promise<Record<MetricKind, ResolvedMetric | null>> => {
      const todayMs = todayStart();

      async function fetchLatestForType(
        metricType: string
      ): Promise<ResolvedMetric | null> {
        const records = await storeInstance.recentByMetric(
          metricType as any,
          1,
          todayMs
        );
        if (records.length === 0) return null;

        const winner = records[0] as any;
        const deviceId = winner.deviceId ?? winner.device_id ?? null;
        const sourceLabel = getSourceLabel(deviceId);

        const val = numberValue(winner);
        const unit = winner.unit ?? '';

        return {
          value: val ?? null,
          unit,
          timestamp: winner.timestamp,
          source: 'ble', // for UI styling
          sourceLabel,
        };
      }

      // Fetch all metric types in parallel.
      const [hr, bpSys, bpDia, spo2, temp, steps, calories, hrv, respRate] =
        await Promise.all([
          fetchLatestForType('HEART_RATE'),
          fetchLatestForType('BLOOD_PRESSURE_SYSTOLIC'),
          fetchLatestForType('BLOOD_PRESSURE_DIASTOLIC'),
          fetchLatestForType('SPO2'),
          fetchLatestForType('TEMPERATURE'),
          fetchLatestForType('STEP_COUNT'),
          fetchLatestForType('ACTIVE_ENERGY_BURNED'),
          fetchLatestForType('HEART_RATE_VARIABILITY_SDNN'),
          fetchLatestForType('RESPIRATION_RATE'),
        ]);

      // bloodPressure needs both systolic + diastolic
      // Must match by timestamp (within 5 seconds) AND deviceId to ensure same reading
      let bp: ResolvedMetric | null = null;
      const sysTs = bpSys?.timestamp ?? 0;
      const diaTs = bpDia?.timestamp ?? 0;
      const sysDeviceId = bpSys?.sourceLabel ?? '';
      const diaDeviceId = bpDia?.sourceLabel ?? '';
      const timeDiff = Math.abs(sysTs - diaTs);
      const sameDevice = sysDeviceId === diaDeviceId && sysDeviceId !== '';

      if (bpSys?.value != null && bpDia?.value != null && timeDiff <= 5000 && sameDevice) {
        bp = {
          value: `${Math.round(bpSys.value as number)}/${Math.round(bpDia.value as number)}` as unknown as number,
          unit: 'mmHg',
          timestamp: Math.max(sysTs, diaTs),
          source: bpSys.source,
          sourceLabel: bpSys.sourceLabel,
        };
      } else if (bpSys) {
        bp = bpSys;
      } else if (bpDia) {
        bp = bpDia;
      }

      // console.info('[HomeScreen] resolveAllMetrics: hr=', hr, 'bp=', bp, 'steps=', steps, 'cal=', calories);
      return {
        heartRate: hr,
        bloodPressure: bp,
        spo2: spo2,
        temperature: temp,
        steps,
        calories,
        hrv,
        respiratoryRate: respRate,
        bmi: null,
        bodyFat: null,
        vo2Max: null,
      };
    },
    []
  );

  /* ================================================================
     Today's Activity: latest step + calorie values from today.
     HealthKit already returns cumulative daily totals, so we take
     the newest record rather than summing — summing would over-count
     because each bucket sample is a running total from midnight.
     ================================================================ */
  const resolveActivityStats = useCallback(
    async (
      storeInstance: ReturnType<typeof getSharedPayloadStore>
    ): Promise<{ steps: number; calories: number }> => {
      const todayMs = todayStart();
      try {
        const [stepRecs, calRecs] = await Promise.all([
          storeInstance.recentByMetric('STEP_COUNT' as any, 1, todayMs),
          storeInstance.recentByMetric('ACTIVE_ENERGY_BURNED' as any, 1, todayMs),
        ]);

        // console.info('[HomeScreen] resolveActivityStats: todayMs=', todayMs, 'stepRecs=', stepRecs.length, 'calRecs=', calRecs.length);

        // Each record is a cumulative daily total; take the newest value only.
        const latestStep = stepRecs[0] ? numberValue(stepRecs[0]) ?? 0 : 0;
        const latestCal = calRecs[0] ? numberValue(calRecs[0]) ?? 0 : 0;

        return {
          steps: Math.round(latestStep),
          calories: Math.round(latestCal),
        };
      } catch (e) {
        console.error('[HomeScreen] resolveActivityStats failed:', e);
        return { steps: 0, calories: 0 };
      }
    },
    []
  );

  /* ================================================================
     Native DB Resolution (Primary path for "Bức tranh hôm nay")
     Queries Room DB directly via NativeModules.HealthDBModule
     Returns latest value + stats for each metric from today.
     ================================================================ */
  const resolveFromNativeDB = useCallback(async (): Promise<TodaySummaryResult | null> => {
    try {
      const summary = await getTodaySummary();
      return summary;
    } catch (e) {
      console.warn('[HomeScreen] resolveFromNativeDB failed:', e);
      return null;
    }
  }, []);

  /**
   * Convert native DB summary to ResolvedMetric format for HomeScreen
   */
  const nativeSummaryToResolved = useCallback(
    (summary: TodaySummaryResult | null): Record<MetricKind, ResolvedMetric | null> => {
      if (!summary) {
        return {
          heartRate: null, bloodPressure: null, spo2: null, temperature: null,
          steps: null, calories: null, hrv: null, respiratoryRate: null,
          bmi: null, bodyFat: null, vo2Max: null,
        };
      }

      const { metrics } = summary;

      function toResolved(dbMetricRaw: any, fallbackUnit: string): ResolvedMetric {
        if (!dbMetricRaw?.latest?.value) {
          return { value: null, unit: fallbackUnit, timestamp: null, source: 'ble', sourceLabel: 'BLE Device' };
        }
        const deviceId = (dbMetricRaw.latest as any)?.deviceId ?? (dbMetricRaw.latest as any)?.device_id ?? (dbMetricRaw as any)?.deviceId ?? (dbMetricRaw as any)?.device_id ?? null;
        const sourceLabel = getSourceLabel(deviceId);
        const val = parseFloat(dbMetricRaw.latest.value);
        return {
          value: isNaN(val) ? dbMetricRaw.latest.value : val,
          unit: dbMetricRaw.latest.unit || fallbackUnit,
          timestamp: dbMetricRaw.latest.capturedAt ? dbMetricRaw.latest.capturedAt : null,
          source: 'ble', // for UI styling
          sourceLabel,
        };
      }

      const hr = metrics[METRIC_KEYS.HEART_RATE];
      const spo2 = metrics[METRIC_KEYS.SPO2];
      const temp = metrics[METRIC_KEYS.TEMPERATURE];
      const steps = metrics[METRIC_KEYS.STEP_COUNT];
      const calories = metrics[METRIC_KEYS.ACTIVE_ENERGY_BURNED];
      const hrv = metrics[METRIC_KEYS.HEART_RATE_VARIABILITY_SDNN];
      const respRate = metrics[METRIC_KEYS.RESPIRATION_RATE];
      const bpSys = metrics[METRIC_KEYS.BLOOD_PRESSURE_SYSTOLIC];
      const bpDia = metrics[METRIC_KEYS.BLOOD_PRESSURE_DIASTOLIC];

      // Blood pressure: combine systolic + diastolic
      // Must match by timestamp (within 5 seconds) AND same deviceId
      let bp: ResolvedMetric | null = null;
      if (bpSys?.latest?.value && bpDia?.latest?.value) {
        const sysTs = bpSys.latest.capturedAt || 0;
        const diaTs = bpDia.latest.capturedAt || 0;
        const sysDeviceId = (bpSys.latest as any)?.deviceId ?? (bpSys.latest as any)?.device_id ?? '';
        const diaDeviceId = (bpDia.latest as any)?.deviceId ?? (bpDia.latest as any)?.device_id ?? '';
        const timeDiff = Math.abs(sysTs - diaTs);
        const sameDevice = sysDeviceId === diaDeviceId && sysDeviceId !== '';

        if (timeDiff <= 5000 && sameDevice) {
          const sys = Math.round(parseFloat(bpSys.latest.value));
          const dia = Math.round(parseFloat(bpDia.latest.value));
          const latestTs = Math.max(sysTs, diaTs);
          const sourceLabel = getSourceLabel(sysDeviceId);
          bp = { value: `${sys}/${dia}` as unknown as number, unit: 'mmHg', timestamp: latestTs, source: 'ble', sourceLabel };
        } else if (bpSys?.latest?.value) {
          bp = toResolved(bpSys, 'mmHg');
        } else if (bpDia?.latest?.value) {
          bp = toResolved(bpDia, 'mmHg');
        }
      } else if (bpSys?.latest?.value) {
        bp = toResolved(bpSys, 'mmHg');
      } else if (bpDia?.latest?.value) {
        bp = toResolved(bpDia, 'mmHg');
      }

      return {
        heartRate: hr ? toResolved(hr, 'bpm') : null,
        bloodPressure: bp,
        spo2: spo2 ? toResolved(spo2, '%') : null,
        temperature: temp ? toResolved(temp, '°C') : null,
        steps: steps ? toResolved(steps, 'steps') : null,
        calories: calories ? toResolved(calories, 'kcal') : null,
        hrv: hrv ? toResolved(hrv, 'ms') : null,
        respiratoryRate: respRate ? toResolved(respRate, 'breaths/min') : null,
        bmi: null,
        bodyFat: null,
        vo2Max: null,
      };
    },
    []
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Real-time refresh (lightweight - no profile/backend calls)
  // Re-fetches from Native Room DB when triggered by DB_UPDATED event
  // ─────────────────────────────────────────────────────────────────────────────
  const refreshMetricsOnly = useCallback(async () => {
    try {
      await store.init();
      await syncFromSqliteStore(store);

      const dbSizeBytes = await store.getDatabaseSizeBytes().catch(() => 0);
      setDbBytes(dbSizeBytes);

      // Primary: query native Room DB for today's summary
      const nativeSummary = await resolveFromNativeDB();
      if (nativeSummary && nativeSummary.summary.totalObservations > 0) {
        const resolved = nativeSummaryToResolved(nativeSummary);
        setMetrics(resolved);
        const steps = typeof resolved.steps?.value === 'number' ? Math.round(resolved.steps.value) : 0;
        const calories = typeof resolved.calories?.value === 'number' ? Math.round(resolved.calories.value) : 0;
        setActivitySteps(steps);
        setActivityCalories(calories);
      } else {
        // Fallback: store-based resolution
        const localResolved = await resolveAllMetrics(store);
        setMetrics(localResolved);
        const activity = await resolveActivityStats(store);
        setActivitySteps(typeof localResolved.steps?.value === 'number' ? Math.round(localResolved.steps.value) : activity.steps);
        setActivityCalories(typeof localResolved.calories?.value === 'number' ? Math.round(localResolved.calories.value) : activity.calories);
      }
    } catch (e) {
      console.warn('[HomeScreen] refreshMetricsOnly error:', e);
    }
  }, [resolveFromNativeDB, nativeSummaryToResolved]);

  /* ================================================================
     Main refresh function (full refresh with profile + backend)
     ================================================================ */
  const refreshHome = useCallback(async () => {
    try {
      if (authLoading) {
        return;
      }

      await store.init();

      // Hydrate LiveMetricsContext from SQLite so Hero shows last known values
      // even before BLE stream arrives (Cold Start scenario).
      await syncFromSqliteStore(store);

      const [
        currentUser,
        dbSizeBytes,
        backendTodaySeries,
      ] = await Promise.all([
        loadHomeProfile(isLoggedIn, user?.token),
        store.getDatabaseSizeBytes().catch(() => 0),
        isLoggedIn && user?.token
          ? fetchTodayChartSeriesByKey()
          : Promise.resolve({} as Partial<Record<string, ChartSeriesResponse>>),
      ]);

    // User profile.
    if (currentUser) {
      setUserName(currentUser.fullName || null);
      setAvatarUri(currentUser.avatarUri ?? null);
    }

    // BLE device state — now driven by LiveMetricsContext, no local state needed.
    // deviceLive/deviceName/deviceIdShort are derived from context (see derived values below).
    // We still track latestMetricType for capabilityTags "idle" badge.
    // Derive from context inline to avoid useMemo ordering issue.
    const primaryFromCtx =
      (primaryDeviceId && devices[primaryDeviceId]?.status !== 'DISCONNECTED')
        ? devices[primaryDeviceId]
        : Object.values(devices).find(d => d.status !== 'DISCONNECTED') ?? null;
    const latestMetricVal = primaryFromCtx?.metrics ? Object.values(primaryFromCtx.metrics)[0] ?? null : null;
    setLatestMetricType(latestMetricVal != null ? String(latestMetricVal) : null);

    // Sync state: managed by SyncHubContext (event-driven).
    // Only dbBytes is local to this screen.
    setDbBytes(dbSizeBytes);

    // ── "Bức tranh hôm nay" — Primary source: Native Room DB ───────────────────
    // Uses NativeModules.HealthDBModule.getTodaySummary() for direct Room query.
    // Falls back to store-based resolution if native bridge unavailable.
    let nativeSummary: TodaySummaryResult | null = null;
    try {
      nativeSummary = await resolveFromNativeDB();
    } catch (e) {
      console.warn('[HomeScreen] NativeDB unavailable, falling back to store:', e);
    }

    let resolved: Record<MetricKind, ResolvedMetric | null>;
    if (nativeSummary && nativeSummary.summary.totalObservations > 0) {
      // Primary path: use native Room DB query
      resolved = nativeSummaryToResolved(nativeSummary);
    } else {
      // Fallback: use existing store-based resolution + backend merge
      const localResolved = await resolveAllMetrics(store);
      resolved = mergeBackendTodayChartIntoHome(localResolved, backendTodaySeries);
    }
    setMetrics(resolved);

    // Today's activity aggregates.
    const activity = await resolveActivityStats(store);
    setActivitySteps(typeof resolved.steps?.value === 'number' ? Math.round(resolved.steps.value) : activity.steps);
    setActivityCalories(typeof resolved.calories?.value === 'number' ? Math.round(resolved.calories.value) : activity.calories);

    // ── Threshold-based health alert system ─────────────────────────────────
    // Evaluates real metrics against safe thresholds and generates
    // ephemeral alerts. Each alert is de-duplicated by id so the same
    // condition does not spam the user repeatedly within a session.
    const generatedAlerts: NotificationAlert[] = [];
    const quietHoursActive = isWithinQuietHours(notificationPrefs);
    const allowHealthWarning = notificationPrefs.enabled
      && notificationPrefs.healthAlerts
      && !quietHoursActive;
    const allowCriticalHealth = notificationPrefs.enabled
      && notificationPrefs.healthAlerts
      && notificationPrefs.criticalAlerts;
    const allowGoalAlerts = notificationPrefs.enabled
      && notificationPrefs.goalAlerts
      && !quietHoursActive;
    const isVi = language === 'vi';

    const hr = resolved.heartRate?.value as number | null;
    const spo2 = resolved.spo2?.value as number | null;
    const temp = resolved.temperature?.value as number | null;

    if (hr != null) {
      if (hr > 120) {
        if (allowHealthWarning) generatedAlerts.push({
          id: 'hr-high',
          type: 'warning',
          icon: 'favorite',
          iconBg: '#ef4444',
          title: isVi ? 'Nhịp tim cao' : 'High Heart Rate',
          message: isVi
            ? `Nhịp tim ${hr} BPM — cao hơn bình thường.`
            : `Heart rate ${hr} BPM — above normal.`,
          metricKind: 'heartRate',
        });
      } else if (hr > 0 && hr < 50) {
        if (allowCriticalHealth) generatedAlerts.push({
          id: 'hr-low',
          type: 'critical',
          icon: 'favorite-border',
          iconBg: '#7c3aed',
          title: isVi ? 'Nhịp tim thấp' : 'Low Heart Rate',
          message: isVi
            ? `Nhịp tim ${hr} BPM — có thể bradycardia.`
            : `Heart rate ${hr} BPM — possible bradycardia.`,
          metricKind: 'heartRate',
        });
      }
    }

    if (spo2 != null && spo2 < 92) {
      if (allowCriticalHealth) generatedAlerts.push({
        id: 'spo2-low',
        type: 'critical',
        icon: 'air',
        iconBg: '#0369a1',
        title: isVi ? 'SpO2 thấp' : 'Low SpO2',
        message: isVi
          ? `Mức oxy máu ${spo2}% — cần hít thở sâu.`
          : `Oxygen level ${spo2}% — take deep breaths.`,
        metricKind: 'spo2',
      });
    } else if (spo2 != null && spo2 < 95) {
      if (allowHealthWarning) generatedAlerts.push({
        id: 'spo2-warning',
        type: 'warning',
        icon: 'air',
        iconBg: '#0891b2',
        title: isVi ? 'SpO2 hơi thấp' : 'SpO2 Slightly Low',
        message: isVi
          ? `Mức oxy máu ${spo2}% — theo dõi thêm.`
          : `Oxygen level ${spo2}% — monitor closely.`,
        metricKind: 'spo2',
      });
    }

    if (temp != null && temp > 38.5) {
      if (allowHealthWarning) generatedAlerts.push({
        id: 'temp-high',
        type: 'warning',
        icon: 'thermostat',
        iconBg: '#d97706',
        title: isVi ? 'Sốt cao' : 'High Temperature',
        message: isVi
          ? `Nhiệt độ ${temp.toFixed(1)}°C — có thể sốt.`
          : `Temperature ${temp.toFixed(1)}°C — possible fever.`,
        metricKind: 'temperature',
      });
    } else if (temp != null && temp < 35.5) {
      if (allowHealthWarning) generatedAlerts.push({
        id: 'temp-low',
        type: 'warning',
        icon: 'thermostat',
        iconBg: '#0891b2',
        title: isVi ? 'Hạ thân nhiệt' : 'Low Temperature',
        message: isVi
          ? `Nhiệt độ ${temp.toFixed(1)}°C — có thể hạ thân nhiệt.`
          : `Temperature ${temp.toFixed(1)}°C — possible hypothermia.`,
        metricKind: 'temperature',
      });
    }

    // Goal-completion alerts.
    if (allowGoalAlerts && activity.steps >= goals.steps) {
      generatedAlerts.push({
        id: 'steps-goal',
        type: 'success',
        icon: 'directions-walk',
        iconBg: '#16a34a',
        title: isVi ? 'Mục tiêu bước chân!' : 'Steps Goal!',
        message: isVi
          ? `${formatCount(activity.steps, language)} bước — mục tiêu đạt!`
          : `${formatCount(activity.steps, 'en')} steps — goal reached!`,
      });
    }
    if (allowGoalAlerts && activity.calories >= goals.calories) {
      generatedAlerts.push({
        id: 'cal-goal',
        type: 'success',
        icon: 'local-fire-department',
        iconBg: '#ea580c',
        title: isVi ? 'Mục tiêu năng lượng!' : 'Calories Goal!',
        message: isVi
          ? `${formatCount(activity.calories, language)} kcal — mục tiêu đạt!`
          : `${formatCount(activity.calories, 'en')} kcal — goal reached!`,
      });
    }

    // Replace alerts with the new set (don't accumulate).
      setAlerts(generatedAlerts);
    } catch (error) {
      console.warn('[HomeScreen] refresh failed, keeping previous snapshot:', error);
    }
  }, [authLoading, isLoggedIn, store, syncing, t, resolveAllMetrics, resolveActivityStats, resolveFromNativeDB, nativeSummaryToResolved, goals, language, notificationPrefs, user?.token]);

  /* ================================================================
     Reactive UI: 3 triggers for refreshing "Bức tranh hôm nay"
     1. useFocusEffect  → app opened / tab focused
     2. MetricEventEmitter → real-time data landed in SQLite (BLE, HealthKit, worker)
     3. DB_UPDATED Event → BLE Buffer Flush (50 records) or Health Connect Sync
     ================================================================ */
  // Luồng 1: Mở App / Focus Tab
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useFocusEffect(
    useCallback(() => {
      void refreshHome();
    }, [refreshHome])
  );

  // Luồng 2: Real-time Event-Driven — chỉ refresh metrics, không reload profile
  useEffect(() => {
    const sub = metricEventEmitter.addListener((event) => {
      void refreshMetricsOnly();
    });
    return () => {
      sub.remove();
    };
  }, [refreshMetricsOnly]);

  // Luồng 3: DB_UPDATED Event — khi BLE Buffer Flush thành công hoặc HC Sync xong
  // Kotlin bắn event này sau khi ghi 50 bản ghi xuống Room DB
  useEffect(() => {
    const unsubscribe = subscribeToDBUpdated((event) => {
      console.info('[HomeScreen] DB_UPDATED from', event.source, '- refreshing metrics');
      void refreshMetricsOnly();
    });
    return () => {
      unsubscribe();
    };
  }, [refreshMetricsOnly]);

  /* ---- Force Sync ---- */
  // Uses SyncHub: network check + locking are handled inside forceSync().
  // We still call refreshHome() to update dbBytes.
  const handleSyncNow = useCallback(async () => {
    const result = await forceSync();
    await refreshHome();
    if (result === 'offline') {
      // Toast is shown by the caller if needed; SyncHub already rejected the action.
    }
  }, [forceSync, refreshHome]);

  /* ---- Pull-to-refresh ---- */
  const handlePullRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    try {
      await refreshHome();
    } finally {
      setIsPullRefreshing(false);
    }
  }, [refreshHome]);

  /* ---- Goal settings handlers ---- */
  const handleSaveGoals = useCallback(
    (newGoals: { steps: number; calories: number }) => {
      setGoals(newGoals);
      void persistGoals(newGoals);
    },
    [persistGoals]
  );

  /* ---- Notification handlers ---- */
  const handleDismissAlert = useCallback((id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleViewAlert = useCallback(
    (id: string) => {
      const alert = alerts.find((a) => a.id === id);
      if (alert?.metricKind) {
        router.push('/(tabs)/vitals');
      }
      handleDismissAlert(id);
    },
    [alerts, handleDismissAlert]);

  /* ================================================================
     Derived UI values
     ================================================================ */
  const greetingKey = useMemo(() => getGreetingKey(), []);
  const greetingText = useMemo(
    () => (userName ? `${t(greetingKey)}, ${userName}` : t(greetingKey)),
    [greetingKey, userName, t]
  );

  const lastSyncLabel = useMemo(() => {
    if (!lastSyncAt) return t('home.metric.noData');
    const sec = Math.floor((Date.now() - lastSyncAt) / 1000);
    if (sec < 30) return t('home.metric.justNow');
    if (sec < 60) return `${sec}s ${t('home.metric.ago')}`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ${t('home.metric.ago')}`;
    return `${Math.floor(min / 60)}h ${t('home.metric.ago')}`;
  }, [lastSyncAt, t]);

  const networkStatusLabel = useMemo(() => {
    if (!isOnline) return t('home.sync.networkOffline');
    return t('home.sync.networkOnline');
  }, [isOnline, t]);

  const capabilityTags = useMemo(() => {
    const tags: string[] = [];
    if (battery != null) tags.push(`${t('home.tag.battery')} ${Math.round(battery)}%`);
    if (deviceLive) tags.push(t('home.tag.liveStream'));
    else if (latestMetricType) tags.push(t('home.tag.idle'));
    return tags;
  }, [battery, deviceLive, latestMetricType, t]);

  const primaryLiveDevice = useMemo(() => {
    if (primaryDeviceId && devices[primaryDeviceId]) {
      return devices[primaryDeviceId];
    }
    // Fallback: find any CONNECTED device.
    return Object.values(devices).find(d => d.status !== 'DISCONNECTED') ?? null;
  }, [devices, primaryDeviceId]);

  /** All non-disconnected BLE devices for the hero card list.
   *  HealthKit / HealthConnect / sqlite data hydrates the Hero metrics via
   *  syncFromSqliteStore but does NOT show as a separate device card — those
   *  are "background sources" not real-time BLE devices. */
  const heroDeviceCards = useMemo(() => {
    const activeDevices = Object.values(devices).filter(
      d => (d.status !== 'DISCONNECTED' || (d.metrics && Object.keys(d.metrics).length > 0))
        && (d.source === 'ble' || d.source === undefined)
    );
    return activeDevices;
  }, [devices]);

  const hasActiveDevices = heroDeviceCards.length > 0;

  const { width: screenWidth } = useWindowDimensions();
  const CARD_GAP = 10;
  const CARD_PADDING = 12;
  const CONTAINER_PADDING = 24;
  const usableWidth = screenWidth - CONTAINER_PADDING * 2;
  const { cardWidth, shouldScroll } = useMemo(() => {
    const count = heroDeviceCards.length;
    if (count === 0) return { cardWidth: 0, shouldScroll: false };
    if (count === 1) {
      return { cardWidth: usableWidth, shouldScroll: false };
    }
    if (count === 2) {
      return {
        cardWidth: (usableWidth - CARD_GAP) / 2,
        shouldScroll: false,
      };
    }
    // 3+ devices: scroll horizontally with fixed card width
    const fixedCardW = 130;
    return { cardWidth: fixedCardW, shouldScroll: true };
  }, [heroDeviceCards.length, usableWidth]);

  /** Determine the primary metric to display on a device card, with priority order. */
  const getPrimaryMetric = (dev: typeof devices[string]) => {
    const m = dev.metrics;
    if (!m) return null;
    if (m.heartRate != null) return { icon: 'favorite', color: '#ef4444', value: Math.round(m.heartRate), unit: 'BPM', key: 'heartRate' as const };
    if (m.bloodPressureSystolic != null && m.bloodPressureDiastolic != null) {
      return { icon: 'monitor-heart', color: '#f97316', value: `${Math.round(m.bloodPressureSystolic)}/${Math.round(m.bloodPressureDiastolic)}`, unit: 'mmHg', key: 'bloodPressure' as const };
    }
    if (m.spO2 != null) return { icon: 'air', color: '#06b6d4', value: Math.round(m.spO2), unit: '%', key: 'spO2' as const };
    if (m.temperature != null) return { icon: 'thermostat', color: '#eab308', value: m.temperature.toFixed(1), unit: '\u00b0C', key: 'temperature' as const };
    if (m.hrv != null) return { icon: 'show-chart', color: '#8b5cf6', value: Math.round(m.hrv), unit: 'ms', key: 'hrv' as const };
    if (m.respiratoryRate != null) return { icon: 'waves', color: '#14b8a6', value: Math.round(m.respiratoryRate), unit: '/min', key: 'respiratoryRate' as const };
    if (m.steps != null) return { icon: 'directions-walk', color: '#22c55e', value: m.steps.toLocaleString(), unit: 'steps', key: 'steps' as const };
    if (m.calories != null) return { icon: 'local-fire-department', color: '#f97316', value: Math.round(m.calories), unit: 'kcal', key: 'calories' as const };
    return null;
  };

  const hasAnyLiveDevice = Object.values(devices).some(d => d.status === 'CONNECTED' || d.status === 'RECONNECTING');

  // Primary device live BPM — reads from RAM context (fast path, updates every 500ms).
  const liveBpmFromContext = primaryLiveDevice?.metrics.heartRate ?? null;
  // Fallback to SQLite-resolved metrics for stale data display.
  const liveBpm =
    liveBpmFromContext != null
      ? Math.round(liveBpmFromContext)
      : metrics.heartRate?.value != null
        ? Math.round(metrics.heartRate.value as number)
        : '--';

  const isDeviceLive =
    primaryLiveDevice?.status === 'CONNECTED' ||
    primaryLiveDevice?.status === 'RECONNECTING';

  const deviceLiveName =
    primaryLiveDevice?.deviceName ??
    (isDeviceLive ? 'BLE Device' : t('home.device.noActive'));

  const deviceLiveId = toShortDeviceId(primaryLiveDevice?.deviceId ?? '');

  /** Smart suggestions based on resolved metrics. */
  const suggestions = useMemo(() => {
    const list: Array<{ icon: string; iconBg: string; text: string }> = [];
    const isVi = language === 'vi';

    const stepsGoal = 10000;
    if (activitySteps > 0 && activitySteps < stepsGoal) {
      list.push({
        icon: 'directions-walk',
        iconBg: '#22c55e',
        text: isVi
          ? `Nên đi thêm ${formatCount(stepsGoal - activitySteps, 'vi')} bước nữa để đạt mục tiêu!`
          : `Walk ${formatCount(stepsGoal - activitySteps, 'en')} more steps to reach your goal!`,
      });
    }

    if (metrics.spo2?.value != null && (metrics.spo2.value as number) < 95) {
      list.push({
        icon: 'water-drop',
        iconBg: '#06b6d4',
        text: isVi
          ? 'SpO2 hơi thấp. Uống thêm nước và hít thở sâu.'
          : 'SpO2 is slightly low. Stay hydrated and take deep breaths.',
      });
    }

    if (metrics.heartRate?.value != null) {
      const hr = metrics.heartRate.value as number;
      if (hr > 100) {
        list.push({
          icon: 'self-improvement',
          iconBg: '#ec4899',
          text: isVi
            ? 'Nhịp tim hơi cao. Hãy thư giãn vài phút.'
            : 'Heart rate is slightly elevated. Take a moment to relax.',
        });
      }
    }

    return list;
  }, [metrics, activitySteps, language]);

  /* ================================================================
     Render
     ================================================================ */
  return (
    <Fragment>
      {/* Floating notification alerts — always on top, above everything. */}
      <NotificationBanner
        alerts={alerts}
        onDismiss={handleDismissAlert}
        onView={handleViewAlert}
        isDark={isDark}
      />

      <ScrollView
        style={{ flex: 1, backgroundColor: ui.page }}
        contentContainerStyle={styles.page}
        refreshControl={
          <RefreshControl
            refreshing={isPullRefreshing}
            onRefresh={handlePullRefresh}
            tintColor={ui.accent}
          />
        }>
        {/* ---- APP BAR ---- */}
        <View style={[styles.appBarWrap, { backgroundColor: ui.appBarBg }]}>
          <View
            style={[
              styles.appBar,
              {
                backgroundColor: ui.appBarBg,
              },
            ]}>
            {/* LEFT — User avatar with gradient ring */}
            <View style={styles.appBarAvatarRing}>
              <Pressable
                onPress={() => router.push('/profile')}
                style={({ pressed }) => [
                  pressed && styles.cardPressed,
                ]}
                accessibilityLabel="Profile"
                accessibilityRole="button">
                {avatarUri ? (
                  <Image
                    source={{ uri: avatarUri }}
                    style={styles.appBarAvatar}
                    contentFit="cover"
                  />
                ) : (
                  <View style={[styles.appBarAvatarFallback, { backgroundColor: ui.chipBg }]}>
                    <MaterialIcons name="person" size={18} color={ui.textSecondary} />
                  </View>
                )}
                <View style={[styles.appBarAvatarOnlineDot, { borderColor: ui.appBarBg }]} />
              </Pressable>
            </View>

            {/* CENTER — Greeting + user name + system status */}
            <View style={styles.appBarCenter}>
              {/* Time-of-day icon + greeting + name */}
              <View style={styles.greetingRow}>
                <View style={styles.greetingRowInner}>
                  <MaterialIcons
                    name={greetingKey === 'home.greeting.morning' ? 'wb-sunny' : greetingKey === 'home.greeting.afternoon' ? 'wb-twilight' : 'nightlight'}
                    size={13}
                    color="#f59e0b"
                    style={{ marginTop: 1 }}
                  />
                  <Text
                    style={[styles.greetingText, { color: ui.textPrimary }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.65}>
                    {t(greetingKey)}
                  </Text>
                  {userName && (
                    <Text
                      style={[styles.greetingName, { color: ui.accent }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.65}>
                      , {userName}
                    </Text>
                  )}
                </View>
              </View>
              {/* System status pill */}
              <SystemStatusPill status={systemStatus} isDark={isDark} />
            </View>

            {/* RIGHT — Notification bell */}
            <Pressable
              onPress={() => router.push('/notifications')}
              style={({ pressed }) => [
                styles.appBarNotifBtn,
                { backgroundColor: ui.chipBg },
                pressed && styles.cardPressed,
              ]}
              accessibilityLabel="Notifications"
              accessibilityRole="button">
              <MaterialIcons name="notifications-none" size={21} color={ui.textSecondary} />
              {alerts.length > 0 && (
                <View style={styles.appBarNotifBadge}>
                  <Text style={styles.appBarNotifBadgeText}>
                    {alerts.length > 9 ? '9+' : alerts.length}
                  </Text>
                </View>
              )}
            </Pressable>
          </View>
        </View>

        {/* ---- HERO: REAL-TIME MONITOR ---- */}
        <View style={[styles.heroCard, { backgroundColor: ui.heroBg1 }]}>
          <View style={styles.heroLabelRow}>
            <MaterialIcons name="sensors" size={13} color="rgba(255,255,255,0.5)" />
            <Text style={styles.heroLabel}>{t('home.zone.realtimeStatus')}</Text>
            {hasAnyLiveDevice && (
              <View style={styles.heroLiveBadge}>
                <View style={styles.heroLiveDot} />
                <Text style={styles.heroLiveText}>{t('home.live')}</Text>
              </View>
            )}
            {heroDeviceCards.some(d => d.status === 'RECONNECTING') && (
              <View style={[styles.heroLiveBadge, { backgroundColor: 'rgba(251,191,36,0.2)' }]}>
                <View style={[styles.heroLiveDot, { backgroundColor: '#fbbf24' }]} />
                <Text style={[styles.heroLiveText, { color: '#fbbf24' }]}>Reconnecting...</Text>
              </View>
            )}
          </View>

          {hasActiveDevices ? (
            heroDeviceCards.length <= 2 ? (
              <View
                style={[
                  styles.heroCardsRow,
                  { gap: heroDeviceCards.length === 2 ? CARD_GAP : 0 },
                ]}
              >
                {heroDeviceCards.map((dev) => {
                  const primaryMetric = getPrimaryMetric(dev);
                  const isLive = dev.status === 'CONNECTED' || dev.status === 'RECONNECTING';
                  const isReconnecting = dev.status === 'RECONNECTING';
                  return (
                    <View
                      key={dev.deviceId}
                      style={[
                        styles.heroDeviceCard,
                        { width: cardWidth },
                        isReconnecting && { opacity: 0.7 },
                        primaryMetric?.color && {
                          borderColor: `${primaryMetric.color}30`,
                        },
                      ]}
                    >
                      {isLive && !isReconnecting && (
                        <>
                          <View
                            style={[
                              styles.heroDeviceCardPulse,
                              {
                                backgroundColor: 'rgba(22,163,74,0.15)',
                                width: 60,
                                height: 60,
                                borderRadius: 30,
                              },
                            ]}
                          />
                          <View
                            style={[
                              styles.heroDeviceCardPulse,
                              styles.heroDeviceCardPulseMid,
                              {
                                backgroundColor: 'rgba(22,163,74,0.08)',
                                width: 90,
                                height: 90,
                                borderRadius: 45,
                              },
                            ]}
                          />
                        </>
                      )}
                      <View style={styles.heroDeviceCardContent}>
                        <MaterialIcons
                          name={(primaryMetric?.icon as any) ?? 'bluetooth'}
                          size={20}
                          color={primaryMetric?.color ?? 'rgba(255,255,255,0.4)'}
                        />
                        <Text style={styles.heroDeviceCardValue}>
                          {primaryMetric?.value ?? '--'}
                        </Text>
                        <Text style={styles.heroDeviceCardUnit}>
                          {primaryMetric?.unit ?? ''}
                        </Text>
                      </View>
                      <View style={styles.heroDeviceCardDivider} />
                      <View style={styles.heroDeviceCardInfo}>
                        <View style={styles.heroDeviceCardNameRow}>
                          <Text
                            style={styles.heroDeviceCardName}
                            numberOfLines={1}
                          >
                            {dev.deviceName}
                          </Text>
                          {isLive && !isReconnecting && (
                            <View style={styles.heroDeviceCardLiveDot} />
                          )}
                          {isReconnecting && (
                            <View
                              style={[
                                styles.heroDeviceCardLiveDot,
                                { backgroundColor: '#fbbf24' },
                              ]}
                            />
                          )}
                        </View>
                        <Text style={styles.heroDeviceCardId}>
                          {toShortDeviceId(dev.deviceId)}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.heroDevicesScroll}
              >
                {heroDeviceCards.map((dev) => {
                  const primaryMetric = getPrimaryMetric(dev);
                  const isLive = dev.status === 'CONNECTED' || dev.status === 'RECONNECTING';
                  const isReconnecting = dev.status === 'RECONNECTING';
                  return (
                    <View
                      key={dev.deviceId}
                      style={[
                        styles.heroDeviceCard,
                        { width: cardWidth },
                        isReconnecting && { opacity: 0.7 },
                      ]}
                    >
                      {isLive && !isReconnecting && (
                        <>
                          <View
                            style={[
                              styles.heroDeviceCardPulse,
                              { backgroundColor: 'rgba(22,163,74,0.15)' },
                            ]}
                          />
                          <View
                            style={[
                              styles.heroDeviceCardPulse,
                              styles.heroDeviceCardPulseMid,
                              { backgroundColor: 'rgba(22,163,74,0.08)' },
                            ]}
                          />
                        </>
                      )}
                      <View style={styles.heroDeviceCardContent}>
                        <MaterialIcons
                          name={(primaryMetric?.icon as any) ?? 'bluetooth'}
                          size={16}
                          color={primaryMetric?.color ?? 'rgba(255,255,255,0.4)'}
                        />
                        <Text style={styles.heroDeviceCardValue}>
                          {primaryMetric?.value ?? '--'}
                        </Text>
                        <Text style={styles.heroDeviceCardUnit}>
                          {primaryMetric?.unit ?? ''}
                        </Text>
                      </View>
                      <View style={styles.heroDeviceCardDivider} />
                      <View style={styles.heroDeviceCardInfo}>
                        <View style={styles.heroDeviceCardNameRow}>
                          <Text
                            style={styles.heroDeviceCardName}
                            numberOfLines={1}
                          >
                            {dev.deviceName}
                          </Text>
                          {isLive && !isReconnecting && (
                            <View style={styles.heroDeviceCardLiveDot} />
                          )}
                          {isReconnecting && (
                            <View
                              style={[
                                styles.heroDeviceCardLiveDot,
                                { backgroundColor: '#fbbf24' },
                              ]}
                            />
                          )}
                        </View>
                        <Text style={styles.heroDeviceCardId}>
                          {toShortDeviceId(dev.deviceId)}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            )
          ) : (
            <Pressable
              onPress={() => router.push('/(tabs)/devices')}
              style={({ pressed }) => [
                styles.heroIdleContent,
                pressed && styles.cardPressed,
              ]}>
              <View style={styles.heroIdleIconWrap}>
                <MaterialIcons
                  name="bluetooth-searching"
                  size={32}
                  color="rgba(255,255,255,0.45)"
                />
              </View>
              <Text style={styles.heroIdleHint}>{t('home.noDevice.hint')}</Text>
              <View style={styles.heroIdleAction}>
                <MaterialIcons
                  name="add-circle-outline"
                  size={15}
                  color="rgba(255,255,255,0.4)"
                />
                <Text style={styles.heroIdleActionText}>
                  {t('home.noDevice.action')}
                </Text>
              </View>
            </Pressable>
          )}
        </View>

        {/* ---- MIDDLEMAN SYNC HUB ---- */}
        <View
          style={[
            styles.syncHubCard,
            {
              backgroundColor: ui.syncHubBg,
              borderColor: ui.syncHubBorder,
            },
          ]}>
          <View style={styles.syncHubHeader}>
            <View style={styles.syncHubTitleRow}>
              <MaterialIcons name="hub" size={16} color={ui.accent} />
              <Text style={[styles.syncHubTitle, { color: ui.textPrimary }]}>
                {t('home.zone.middlemanHub')}
              </Text>
            </View>
          </View>

          <View style={styles.syncHubStatsRow}>
            <View style={[styles.syncHubStat, { borderRightColor: ui.border }]}>
              <MaterialIcons name="inventory-2" size={18} color={ui.accent} />
              <View style={styles.syncHubStatText}>
                <Text style={[styles.syncHubStatValue, { color: ui.textPrimary }]}>
                  {formatCount(unsynced, language)}
                </Text>
                <Text
                  style={[styles.syncHubStatLabel, { color: ui.textSecondary }]}>
                  {t('home.sync.localQueue')}
                </Text>
              </View>
            </View>

            <View style={[styles.syncHubStat, { borderRightColor: ui.border }]}>
              <MaterialIcons name="sd-storage" size={18} color={ui.textSecondary} />
              <View style={styles.syncHubStatText}>
                <Text style={[styles.syncHubStatValue, { color: ui.textPrimary }]}>
                  {formatBytes(dbBytes)}
                </Text>
                <Text
                  style={[styles.syncHubStatLabel, { color: ui.textSecondary }]}>
                  Local DB
                </Text>
              </View>
            </View>

            <View style={styles.syncHubStat}>
              <MaterialIcons
                name={isOnline ? 'wifi' : 'wifi-off'}
                size={18}
                color={isOnline ? ui.statusOk : ui.statusError}
              />
              <View style={styles.syncHubStatText}>
                <Text
                  style={[
                    styles.syncHubStatValue,
                    { color: isOnline ? ui.statusOk : ui.statusError },
                  ]}>
                  {networkStatusLabel}
                </Text>
                <Text
                  style={[styles.syncHubStatLabel, { color: ui.textSecondary }]}>
                  {t('home.sync.networkStatus')}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.syncHubFooter}>
            <View style={styles.syncHubFooterLeft}>
              <MaterialIcons
                name="cloud-done"
                size={14}
                color={syncState === 'ok' ? ui.statusOk : ui.statusWarning}
              />
              <Text style={[styles.syncHubLastSync, { color: ui.textSecondary }]}>
                {t('home.pipeline.lastSync')}: {lastSyncLabel}
              </Text>
            </View>
            <Pressable
              onPress={handleSyncNow}
              disabled={syncing}
              style={({ pressed }) => [
                styles.syncHubButton,
                { backgroundColor: ui.accent },
                (pressed || syncing) && styles.cardPressed,
              ]}>
              <MaterialIcons
                name={syncing ? 'sync' : 'cloud-upload'}
                size={13}
                color={ui.accentText}
              />
              <Text style={styles.syncHubButtonText}>
                {syncing ? t('home.sync.syncing') : t('home.sync.forceSync')}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* ---- TODAY'S SNAPSHOT: Metric Grid ---- */}
        <View style={styles.snapshotHeader}>
          <View>
            <Text style={[styles.snapshotTitle, { color: ui.textPrimary }]}>
              {t('home.zone.todaySnapshot')}
            </Text>
            <Text style={[styles.snapshotDate, { color: ui.textTertiary }]}>
              {new Date().toLocaleDateString(
                language === 'vi' ? 'vi-VN' : 'en-GB',
                { weekday: 'long', day: '2-digit', month: 'long' }
              )}
            </Text>
          </View>
          <View style={styles.snapshotHeaderActions}>
            <Pressable
              onPress={handlePullRefresh}
              disabled={isPullRefreshing}
              style={({ pressed }) => [
                styles.snapshotRefreshBtn,
                { borderColor: ui.chipBorder, backgroundColor: ui.accentSoft },
                pressed && styles.cardPressed,
              ]}>
              <MaterialIcons
                name="refresh"
                size={14}
                color={isPullRefreshing ? ui.textTertiary : ui.accent}
              />
            </Pressable>
            <Pressable
              onPress={() => setSelectorVisible(true)}
              style={({ pressed }) => [
                styles.addMetricBtn,
                { borderColor: ui.chipBorder, backgroundColor: ui.accentSoft },
                pressed && styles.cardPressed,
              ]}>
              <MaterialIcons name="add" size={14} color={ui.accent} />
              <Text style={[styles.addMetricBtnText, { color: ui.accent }]}>
                {t('home.metricCard.moreMetrics')}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Metric grid: 2 columns */}
        <View style={styles.metricsGrid}>
          {selectedMetricKinds.map((kind) => {
            const def = METRIC_DEFINITIONS.find((d) => d.kind === kind);
            if (!def) return null;

            const metric = metrics[kind];
            const freshnessMinutes =
              metric?.timestamp != null
                ? Math.round((Date.now() - metric.timestamp) / 60_000)
                : null;

            // Resolve display value + unit.
            let displayValue = '--';
            let displayUnit = '';
            if (metric?.value != null) {
              if (kind === 'bloodPressure' && typeof metric.value === 'string' && metric.value.includes('/')) {
                // bloodPressure from HK (BLOOD_PRESSURE_SYSTOLIC/DIASTOLIC) is a combined string "120/80"
                displayValue = metric.value;
                displayUnit = 'mmHg';
              } else if (kind === 'bloodPressure' && metric.source === 'unknown') {
                // Fallback: raw single-value BP record
                displayValue = String(metric.value);
                displayUnit = 'mmHg';
              } else if (kind === 'temperature') {
                displayValue = (metric.value as number).toFixed(1);
                displayUnit = metric.unit || '°C';
              } else if (kind === 'spo2') {
                displayValue = String(Math.round(metric.value as number));
                displayUnit = '%';
              } else if (kind === 'steps' || kind === 'calories') {
                displayValue = formatCount(Math.round(metric.value as number), language);
                displayUnit = kind === 'steps'
                  ? t('home.metric.stepsUnit')
                  : t('home.metric.caloriesUnit');
              } else if (kind === 'hrv' || kind === 'respiratoryRate') {
                displayValue = String(Math.round(metric.value as number));
                displayUnit = kind === 'hrv' ? 'ms' : '/min';
              } else if (typeof metric.value === 'number') {
                displayValue = String(Math.round(metric.value));
                displayUnit = metric.unit || 'BPM';
              }
            }

            // Light mode: white card + colored left bar + colored text. Always crisp.
            // Dark mode: elevated surface + colored left bar + white text.
            const cardBg = isDark ? '#1a2d3e' : '#ffffff';
            const accentColor = def.accentColor;
            const iconColor = def.accentColor;

            // Source label from data-fusion.
            const sourceText = metric?.sourceLabel ?? '';

            return (
              <ModernMetricCard
                key={kind}
                title={t(def.labelKey as any)}
                icon={def.icon}
                iconColor={iconColor}
                value={displayValue}
                unit={displayUnit}
                subtitle={sourceText}
                freshnessMinutes={freshnessMinutes}
                accentColor={accentColor}
                cardBg={cardBg}
                isDark={isDark}
                onPress={() => router.push('/(tabs)/vitals')}
              />
            );
          })}

          {/* "Add Metric" placeholder card */}
          {selectedMetricKinds.length < METRIC_DEFINITIONS.length && (
            <Pressable
              onPress={() => setSelectorVisible(true)}
              style={({ pressed }) => [
                styles.addMetricCard,
                {
                  backgroundColor: isDark ? '#0f1b2d' : '#ffffff',
                  borderColor: ui.border,
                },
                pressed && styles.cardPressed,
              ]}>
              <View
                style={[
                  styles.addMetricCardIconWrap,
                  { backgroundColor: isDark ? '#1a3050' : '#f1f5f9' },
                ]}>
                <MaterialIcons name="add" size={22} color={ui.textTertiary} />
              </View>
              <Text style={[styles.addMetricCardLabel, { color: ui.textTertiary }]}>
                {t('home.metricCard.addMetric')}
              </Text>
            </Pressable>
          )}
        </View>

        {/* ---- GOAL SETTINGS ---- */}
        <View
          style={[
            styles.goalSettingsCard,
            { backgroundColor: ui.card, borderColor: ui.border },
          ]}>
          <View style={styles.goalSettingsHeader}>
            <View style={styles.goalSettingsHeaderLeft}>
              <MaterialIcons name="flag" size={16} color={ui.accent} />
              <Text style={[styles.goalSettingsTitle, { color: ui.textPrimary }]}>
                {t('home.goal.title')}
              </Text>
            </View>
            <Pressable
              onPress={() => setGoalModalVisible(true)}
              style={({ pressed }) => [
                styles.goalSettingsEditBtn,
                { borderColor: ui.chipBorder, backgroundColor: ui.accentSoft },
                pressed && styles.cardPressed,
              ]}>
              <MaterialIcons name="edit" size={12} color={ui.accent} />
              <Text style={[styles.goalSettingsEditText, { color: ui.accent }]}>Edit</Text>
            </Pressable>
          </View>
          <View style={styles.goalSettingsRow}>
            <View style={styles.goalSettingsItem}>
              <View style={[styles.goalSettingsIconWrap, { backgroundColor: '#dcfce7' }]}>
                <MaterialIcons name="directions-walk" size={15} color="#22c55e" />
              </View>
              <View style={styles.goalSettingsItemContent}>
                <Text style={[styles.goalSettingsItemValue, { color: ui.textPrimary }]}>
                  {formatCount(goals.steps, language)}
                </Text>
                <Text style={[styles.goalSettingsItemLabel, { color: ui.textSecondary }]}>
                  {t('home.goal.steps')}
                </Text>
              </View>
            </View>
            <View style={[styles.goalSettingsDivider, { backgroundColor: ui.border }]} />
            <View style={styles.goalSettingsItem}>
              <View style={[styles.goalSettingsIconWrap, { backgroundColor: '#ffedd5' }]}>
                <MaterialIcons name="local-fire-department" size={15} color="#f97316" />
              </View>
              <View style={styles.goalSettingsItemContent}>
                <Text style={[styles.goalSettingsItemValue, { color: ui.textPrimary }]}>
                  {formatCount(goals.calories, language)}
                </Text>
                <Text style={[styles.goalSettingsItemLabel, { color: ui.textSecondary }]}>
                  {t('home.goal.calories')}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* ---- ACTIVITY ROW (Steps + Calories progress bars) ---- */}
        {(activitySteps > 0 || activityCalories > 0) && (
          <View
            style={[
              styles.activityCard,
              { backgroundColor: ui.card, borderColor: ui.border },
            ]}>
            <View style={styles.activityCardHeader}>
              <View style={styles.activityCardHeaderLeft}>
                <MaterialIcons name="directions-run" size={16} color={ui.accent} />
                <Text style={[styles.activityCardTitle, { color: ui.textPrimary }]}>
                  {t('home.activity.title')}
                </Text>
              </View>
              <Pressable
                onPress={() => setGoalModalVisible(true)}
                style={({ pressed }) => [
                  styles.setGoalBtn,
                  { borderColor: ui.chipBorder },
                  pressed && styles.cardPressed,
                ]}>
                <MaterialIcons name="edit" size={13} color={ui.accent} />
                <Text style={[styles.setGoalBtnText, { color: ui.accent }]}>Set Goal</Text>
              </Pressable>
            </View>

            {activitySteps > 0 && (
              <ActivityBar
                value={activitySteps}
                max={goals.steps}
                color="#22c55e"
                label={t('home.activity.steps')}
                unit={t('home.metric.stepsUnit')}
                isDark={isDark}
              />
            )}

            {activityCalories > 0 && (
              <ActivityBar
                value={activityCalories}
                max={goals.calories}
                color="#f97316"
                label={t('home.activity.calories')}
                unit={t('home.metric.caloriesUnit')}
                isDark={isDark}
              />
            )}
          </View>
        )}

        {/* ---- SMART SUGGESTIONS ---- */}
        {suggestions.length > 0 && (
          <View style={styles.suggestionsSection}>
            <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>
              {t('home.suggestion.title')}
            </Text>
            <View style={styles.suggestionsRow}>
              {suggestions.slice(0, 2).map((s, i) => (
                <SuggestionCard
                  key={i}
                  icon={s.icon}
                  iconBg={s.iconBg}
                  text={s.text}
                  isDark={isDark}
                />
              ))}
            </View>
          </View>
        )}

        {/* ---- QUICK ACTIONS ---- */}
        <View
          style={[
            styles.quickActionsCard,
            { backgroundColor: ui.card, borderColor: ui.border },
          ]}>
          <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>
            {t('home.zone.quickActions')}
          </Text>
          <View style={styles.quickActionsRow}>
            <Pressable
              style={({ pressed }) => [
                styles.quickActionBtn,
                { borderColor: ui.chipBorder, backgroundColor: ui.accentSoft },
                pressed && styles.cardPressed,
              ]}
              onPress={() => router.push('/(tabs)/vitals')}>
              <MaterialIcons name="edit-note" size={17} color={ui.accent} />
              <Text style={[styles.quickActionText, { color: ui.accent }]}>
                {t('home.quick.addDeviceManual')}
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.quickActionBtn,
                { borderColor: ui.chipBorder, backgroundColor: ui.accentSoft },
                pressed && styles.cardPressed,
              ]}
              onPress={() => router.push('/(tabs)/vitals')}>
              <MaterialIcons name="insights" size={17} color={ui.accent} />
              <Text style={[styles.quickActionText, { color: ui.accent }]}>
                {t('home.quick.detailReport')}
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.quickActionBtn,
                { borderColor: ui.chipBorder, backgroundColor: ui.accentSoft },
                pressed && styles.cardPressed,
              ]}
              onPress={() => router.push('/profile-actions/connected-devices')}>
              <MaterialIcons name="history" size={17} color={ui.accent} />
              <Text style={[styles.quickActionText, { color: ui.accent }]}>
                {t('home.quick.connectionHistory')}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* ---- BORACLE DATA PIPELINE ---- */}
        <PipelineStageCard
          onSyncPress={handleSyncNow}
          onStagePress={(stage) => {
            console.info('[HomeScreen] Pipeline stage pressed:', stage);
          }}
        />

        <View style={{ height: 24 }} />
      </ScrollView>

      {/* ---- METRIC SELECTOR MODAL ---- */}
      <MetricSelectorModal
        visible={selectorVisible}
        selectedKinds={selectedMetricKinds}
        allDefinitions={METRIC_DEFINITIONS}
        t={t as (key: string) => string}
        isDark={isDark}
        onToggle={handleToggleMetric}
        onDone={() => setSelectorVisible(false)}
      />

      {/* ---- GOAL SETTINGS MODAL ---- */}
      <GoalSettingsModal
        visible={goalModalVisible}
        currentGoals={goals}
        onSave={handleSaveGoals}
        onClose={() => setGoalModalVisible(false)}
        t={t as (key: string) => string}
        isDark={isDark}
      />
    </Fragment>
  );
}

/* ============================================================
   Styles
   ============================================================ */

const styles = StyleSheet.create({
  /* ---- Page & app bar ---- */
  page: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 24,
  },
  appBarWrap: {
    borderRadius: 18,
    overflow: 'hidden',
    marginHorizontal: 4,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  appBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  appBarLeft: { flex: 1, gap: 4 },
  appBarRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },

  /* ---- App Bar: New Premium Layout ---- */
  appBarAvatarRing: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.15)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  appBarAvatarOnlineDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 11,
    height: 11,
    borderRadius: 5.5,
    backgroundColor: '#22c55e',
    borderWidth: 2,
  },
  appBarCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    gap: 3,
    overflow: 'hidden',
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  greetingRowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  greetingText: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  greetingName: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  appBarNotifBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  appBarNotifBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: '#ef4444',
    borderRadius: 999,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 2,
    borderColor: '#fff',
  },
  appBarNotifBadgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '800',
    lineHeight: 12,
  },

  /* ---- System Status Pill ---- */
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    gap: 5,
  },
  statusPillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusPillLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.1,
  },

  /* ---- Deprecated (kept for ref) ---- */
  statusDotWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusDotLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94a3b8',
  },
  notificationBellBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  notificationBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: '#ef4444',
    borderRadius: 999,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: '#fff',
  },
  notificationBadgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 12,
  },
  appBarAvatar: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#e2e8f0',
  },
  appBarAvatarFallback: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* ---- Goal Settings ---- */
  goalSettingsCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
  },
  goalSettingsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  goalSettingsHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  goalSettingsTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  goalSettingsEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  goalSettingsEditText: {
    fontSize: 12,
    fontWeight: '600',
  },
  goalSettingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  goalSettingsItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  goalSettingsIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goalSettingsItemContent: {
    gap: 1,
  },
  goalSettingsItemValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  goalSettingsItemLabel: {
    fontSize: 11,
    fontWeight: '500',
  },
  goalSettingsDivider: {
    width: 1,
    height: 36,
    marginHorizontal: 10,
  },

  /* ---- Hero ---- */
  heroCard: {
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
    overflow: 'hidden',
  },
  heroLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 14,
  },
  heroLabel: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  heroLiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(22,163,74,0.2)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  heroLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#16a34a',
  },
  heroLiveText: {
    color: '#4ade80',
    fontSize: 11,
    fontWeight: '700',
  },
  pulseRing: {
    position: 'absolute',
    width: 160,
    height: 160,
    borderRadius: 80,
    top: '50%',
    left: '50%',
    marginTop: -80,
    marginLeft: -80,
  },
  heroIdleContent: {
    alignItems: 'center',
    paddingVertical: 20,
    gap: 8,
  },
  heroIdleIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  heroIdleHint: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 18,
  },
  heroIdleAction: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  heroIdleActionText: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 12,
    fontWeight: '600',
  },
  heroDevicesScroll: {
    paddingVertical: 4,
    gap: 10,
  },
  heroCardsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 4,
  },
  heroDeviceCard: {
    minWidth: 120,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    overflow: 'hidden',
    position: 'relative',
    flexGrow: 1,
  },
  heroDeviceCardPulse: {
    position: 'absolute',
    top: -15,
    right: -15,
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  heroDeviceCardPulseMid: {
    top: -25,
    right: -25,
    width: 80,
    height: 80,
    borderRadius: 40,
  },
  heroDeviceCardContent: {
    alignItems: 'center',
    marginBottom: 10,
    zIndex: 1,
    flex: 1,
  },
  heroDeviceCardValue: {
    color: '#ffffff',
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 32,
    letterSpacing: -0.5,
    marginTop: 2,
  },
  heroDeviceCardUnit: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 11,
    fontWeight: '600',
  },
  heroDeviceCardDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    marginBottom: 8,
  },
  heroDeviceCardInfo: {
    gap: 3,
  },
  heroDeviceCardNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  heroDeviceCardName: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 11,
    fontWeight: '600',
    flex: 1,
  },
  heroDeviceCardLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#4ade80',
  },
  heroDeviceCardId: {
    color: 'rgba(255,255,255,0.3)',
    fontSize: 9,
    fontWeight: '500',
  },

  /* ---- Sync Hub ---- */
  syncHubCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
  },
  syncHubHeader: { marginBottom: 12 },
  syncHubTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  syncHubTitle: { fontSize: 15, fontWeight: '700' },
  syncHubStatsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: 'rgba(0,0,0,0.06)',
    borderRadius: 12,
    marginBottom: 12,
    overflow: 'hidden',
  },
  syncHubStat: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 8,
    borderRightWidth: 1,
    borderRightColor: 'rgba(0,0,0,0.08)',
  },
  syncHubStatText: { flex: 1 },
  syncHubStatValue: { fontSize: 13, fontWeight: '700', lineHeight: 17 },
  syncHubStatLabel: { fontSize: 10, fontWeight: '500', marginTop: 1 },
  syncHubFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  syncHubFooterLeft: { flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 },
  syncHubLastSync: { fontSize: 11, fontWeight: '600' },
  syncHubButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  syncHubButtonText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },

  /* ---- Snapshot header ---- */
  snapshotHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 10,
    gap: 8,
  },
  snapshotTitle: { fontSize: 17, fontWeight: '700' },
  snapshotDate: { fontSize: 12, fontWeight: '500' },
  snapshotHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  snapshotRefreshBtn: {
    width: 30,
    height: 30,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMetricBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  addMetricBtnText: { fontSize: 12, fontWeight: '700' },

  /* ---- Modern metric cards ---- */
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  /* ---- Ultra Premium Fitness Card ---- */
  fitnessCard: {
    width: '48.5%',
    borderRadius: 20,
    minHeight: 160,
    overflow: 'hidden',
    position: 'relative',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.06)',
  },
  fitnessCardGlow: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 6,
  },
  fitnessCardInner: {
    flex: 1,
    padding: 14,
  },
  fitnessCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  fitnessCardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  fitnessCardIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fitnessCardTitle: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    flex: 1,
  },
  fitnessFreshnessDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 2,
  },
  fitnessCardBody: {
    marginTop: 2,
  },
  fitnessCardValueCol: {
    gap: 4,
  },
  fitnessCardValueRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 5,
  },
  fitnessCardValue: {
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -1.2,
    lineHeight: 36,
  },
  fitnessCardUnit: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 5,
  },
  fitnessCardEmpty: {
    fontSize: 32,
    fontWeight: '800',
  },
  fitnessCardNoData: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },
  fitnessCardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  fitnessSourceBadge: {
    alignSelf: 'flex-start',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginTop: 2,
  },
  fitnessSourceText: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  fitnessLastSeen: {
    fontSize: 10,
    fontWeight: '500',
  },
  fitnessCardValueSide: {
    flex: 1,
    gap: 2,
  },
  /* ---- Add metric placeholder card ---- */
  addMetricCard: {
    width: '48.5%',
    borderRadius: 16,
    padding: 12,
    minHeight: 130,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  addMetricCardIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMetricCardLabel: {
    fontSize: 12,
    fontWeight: '700',
  },

  /* ---- Activity bars ---- */
  activityCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
    gap: 12,
  },
  activityCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 4,
  },
  activityCardTitle: { fontSize: 15, fontWeight: '700' },
  activityBarWrap: { gap: 5 },
  activityBarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  activityBarLabel: { fontSize: 12, fontWeight: '600' },
  activityBarValue: { fontSize: 13, fontWeight: '700' },
  activityBarUnit: { fontSize: 11, fontWeight: '500', color: '#94a3b8' },
  activityBarTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  activityBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  activityBarMax: { fontSize: 11, fontWeight: '500' },

  /* ---- Suggestions ---- */
  suggestionsSection: { marginBottom: 14, gap: 8 },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginBottom: 8 },
  suggestionsRow: { flexDirection: 'row', gap: 8 },
  suggestionCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
  },
  suggestionIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  suggestionText: { fontSize: 11, fontWeight: '500', lineHeight: 15, flex: 1 },

  /* ---- Quick Actions ---- */
  quickActionsCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
  },
  quickActionsRow: { gap: 8 },
  quickActionBtn: {
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  quickActionText: { fontSize: 12, fontWeight: '700' },

  /* ---- Pipeline ---- */
  pipelineCard: { borderRadius: 20, padding: 16 },
  pipelineTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
    gap: 10,
  },
  pipelineTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  pipelineSub: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  pipelineSyncIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  pipelineSyncIndicatorText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  pipelineStepsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  pipelineStepWrap: { alignItems: 'center', width: 88 },
  pipelineStepIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  pipelineStepLabel: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  pipelineStepSub: {
    color: 'rgba(255,255,255,0.35)',
    fontSize: 10,
    fontWeight: '500',
    marginTop: 2,
    textAlign: 'center',
  },
  pipelineStepLine: {
    flex: 1,
    height: 1.5,
    marginHorizontal: 4,
    borderRadius: 1,
  },
  pipelineFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  pipelineLastSync: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  pipelineSyncButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  pipelineSyncButtonText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },

  /* ---- Metric Selector Modal ---- */
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 12,
    paddingHorizontal: 16,
    paddingBottom: 34,
    maxHeight: '80%',
  },
  modalHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#94a3b8',
    alignSelf: 'center',
    marginBottom: 16,
  },
  modalHeader: { marginBottom: 16, gap: 4 },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  modalSubtitle: { fontSize: 13, fontWeight: '500' },
  modalList: { maxHeight: 400 },
  metricOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  metricOptionLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  metricOptionDot: { width: 8, height: 8, borderRadius: 4 },
  metricOptionLabel: { fontSize: 14, fontWeight: '600' },
  metricOptionToggle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalDoneBtn: {
    marginTop: 16,
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalDoneBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },

  /* ---- Goal Settings Modal ---- */
  goalRow: {
    marginBottom: 20,
    gap: 8,
  },
  goalLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  goalLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  goalInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  goalInput: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
  },
  goalInputSuffix: {
    fontSize: 13,
    fontWeight: '500',
  },
  goalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  goalCancelBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goalCancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  goalSaveBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goalSaveBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },

  /* ---- Notification Banner ---- */
  notificationContainer: {
    position: 'absolute',
    top: 60,
    left: 16,
    right: 16,
    zIndex: 999,
    gap: 8,
  },
  notificationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderLeftWidth: 4,
    padding: 12,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
  },
  notificationIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  notificationContent: {
    flex: 1,
    gap: 2,
  },
  notificationTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  notificationMessage: {
    fontSize: 11,
    fontWeight: '500',
    lineHeight: 15,
  },
  notificationActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  notificationViewBtn: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  notificationViewBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  notificationDismissBtn: {
    padding: 4,
  },

  /* ---- Activity card header ---- */
  activityCardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
  },
  setGoalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  setGoalBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  cardPressed: { opacity: 0.82 },
});
