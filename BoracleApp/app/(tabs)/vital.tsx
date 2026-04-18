import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import Svg, { Defs, LinearGradient, Path, Stop, Circle, Line as SvgLine, Rect } from 'react-native-svg';

import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';

type MetricRange = '1d' | '1w' | '1m' | '6m' | '1y' | 'all';
type MetricKey = 'HEART_RATE' | 'BLOOD_PRESSURE' | 'SPO2' | 'TEMPERATURE';

type SeriesPoint = {
  ts: number;
  value: number;
  label: string;
  source: string;
  unit: string;
  secondary?: string;
};

type MetricConfig = {
  key: MetricKey;
  labelKey: 'vitals.metric.heartRate' | 'vitals.metric.bloodPressure' | 'vitals.metric.spo2' | 'vitals.metric.temperature';
  longLabelKey: 'vitals.metric.heartRateLong' | 'vitals.metric.bloodPressureLong' | 'vitals.metric.spo2Long' | 'vitals.metric.temperatureLong';
  icon: keyof typeof MaterialIcons.glyphMap;
  accent: string;
  soft: string;
  unitKey: 'vitals.unit.bpm' | 'vitals.unit.mmHg' | 'vitals.unit.percent' | 'vitals.unit.celsius' | 'vitals.unit.fahrenheit';
};

const METRICS: MetricConfig[] = [
  {
    key: 'HEART_RATE',
    labelKey: 'vitals.metric.heartRate',
    longLabelKey: 'vitals.metric.heartRateLong',
    icon: 'favorite',
    accent: '#0f4c81',
    soft: '#e0f2fe',
    unitKey: 'vitals.unit.bpm',
  },
  {
    key: 'BLOOD_PRESSURE',
    labelKey: 'vitals.metric.bloodPressure',
    longLabelKey: 'vitals.metric.bloodPressureLong',
    icon: 'opacity',
    accent: '#2f74ad',
    soft: '#e8f1fb',
    unitKey: 'vitals.unit.mmHg',
  },
  {
    key: 'SPO2',
    labelKey: 'vitals.metric.spo2',
    longLabelKey: 'vitals.metric.spo2Long',
    icon: 'air',
    accent: '#0f766e',
    soft: '#dff5f1',
    unitKey: 'vitals.unit.percent',
  },
  {
    key: 'TEMPERATURE',
    labelKey: 'vitals.metric.temperature',
    longLabelKey: 'vitals.metric.temperatureLong',
    icon: 'device-thermostat',
    accent: '#4a78bb',
    soft: '#e8effd',
    unitKey: 'vitals.unit.celsius',
  },
];

const RANGE_OPTIONS: MetricRange[] = ['1d', '1w', '1m', '6m', '1y', 'all'];

function startForRange(range: MetricRange) {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  switch (range) {
    case '1d':
      return now - day;
    case '1w':
      return now - 7 * day;
    case '1m':
      return now - 30 * day;
    case '6m':
      return now - 180 * day;
    case '1y':
      return now - 365 * day;
    case 'all':
    default:
      return undefined;
  }
}

function formatRelative(ts: number | null, language: 'vi' | 'en', t: (key: any) => string) {
  if (!ts) return '—';
  const diffMs = Math.max(0, Date.now() - ts);
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return language === 'vi' ? 'vài giây trước' : 'just now';
  if (minutes < 60) return language === 'vi' ? `${minutes} ${t('vitals.minutesAgo')}` : `${minutes} ${t('vitals.minutesAgo')}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return language === 'vi' ? `${hours} ${t('vitals.hoursAgo')}` : `${hours} ${t('vitals.hoursAgo')}`;
  const days = Math.floor(hours / 24);
  return language === 'vi' ? `${days} ${t('vitals.daysAgo')}` : `${days} ${t('vitals.daysAgo')}`;
}

function formatNumber(value: number, language: 'vi' | 'en', fractionDigits = 1) {
  return value.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

function formatClock(ts: number, language: 'vi' | 'en') {
  return new Date(ts).toLocaleTimeString(language === 'vi' ? 'vi-VN' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getMetricValue(metric: MetricKey, payload: BoraclePayload) {
  const value = payload.payload?.value;
  if (metric === 'BLOOD_PRESSURE') {
    const sec = payload.payload?.secondary_values as Record<string, unknown>;
    const systolic = typeof sec?.systolic_mmHg === 'number' ? sec.systolic_mmHg : null;
    const diastolic = typeof sec?.diastolic_mmHg === 'number' ? sec.diastolic_mmHg : null;
    return {
      value: typeof systolic === 'number' ? systolic : typeof value === 'number' ? value : null,
      secondary: systolic != null && diastolic != null ? `${Math.round(systolic)}/${Math.round(diastolic)}` : null,
    };
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return { value, secondary: null };
  }

  return { value: null, secondary: null };
}

function sortByTimeAscending(points: SeriesPoint[]) {
  return [...points].sort((a, b) => a.ts - b.ts);
}

function buildMetricPath(points: SeriesPoint[], width: number, height: number, padding = 14) {
  if (points.length === 0) return { linePath: '', areaPath: '', dots: [] as Array<{ x: number; y: number }> };

  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const usableWidth = Math.max(1, width - padding * 2);
  const usableHeight = Math.max(1, height - padding * 2);
  const stepX = points.length > 1 ? usableWidth / (points.length - 1) : 0;

  const dots = points.map((point, index) => {
    const x = padding + index * stepX;
    const normalized = (point.value - min) / span;
    const y = padding + (1 - normalized) * usableHeight;
    return { x, y };
  });

  const linePath = dots.reduce((acc, dot, index) => `${acc}${index === 0 ? 'M' : 'L'} ${dot.x} ${dot.y} `, '').trim();
  const areaPath = `${linePath} L ${padding + usableWidth} ${padding + usableHeight} L ${padding} ${padding + usableHeight} Z`;
  return { linePath, areaPath, dots };
}

function formatPayloadLabel(metric: MetricKey, payload: BoraclePayload, t: (key: any) => string, language: 'vi' | 'en') {
  const { value, secondary } = getMetricValue(metric, payload);
  if (value == null) return t('vitals.noData');

  switch (metric) {
    case 'HEART_RATE':
      return `${formatNumber(value, language, 0)} ${t('vitals.unit.bpm')}`;
    case 'BLOOD_PRESSURE':
      return `${secondary ?? `${formatNumber(value, language, 0)} ${t('vitals.unit.mmHg')}`}`;
    case 'SPO2':
      return `${formatNumber(value, language, 0)} ${t('vitals.unit.percent')}`;
    case 'TEMPERATURE':
      return `${formatNumber(value, language, 1)} ${String(payload.unit ?? '').toLowerCase().includes('fahrenheit') ? t('vitals.unit.fahrenheit') : t('vitals.unit.celsius')}`;
    default:
      return String(value);
  }
}

function formatMetricValueByNumber(
  metric: MetricKey,
  value: number,
  unitHint: string | null,
  language: 'vi' | 'en',
  t: (key: any) => string
) {
  switch (metric) {
    case 'HEART_RATE':
      return `${formatNumber(value, language, 0)} ${t('vitals.unit.bpm')}`;
    case 'BLOOD_PRESSURE':
      return `${formatNumber(value, language, 0)} ${t('vitals.unit.mmHg')}`;
    case 'SPO2':
      return `${formatNumber(value, language, 0)} ${t('vitals.unit.percent')}`;
    case 'TEMPERATURE': {
      const isFahrenheit = String(unitHint ?? '').toLowerCase().includes('fahrenheit');
      return `${formatNumber(value, language, 1)} ${isFahrenheit ? t('vitals.unit.fahrenheit') : t('vitals.unit.celsius')}`;
    }
    default:
      return String(value);
  }
}

function SummaryPill({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <View style={styles.summaryPill}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={[styles.summaryValue, { color: accent }]}>{value}</Text>
      <View style={[styles.summaryAccent, { backgroundColor: accent }]} />
    </View>
  );
}

function TimelineDot({
  showConnector,
  dotBorderColor,
  dotBackgroundColor,
  dotInnerColor,
  connectorColor,
}: {
  showConnector: boolean;
  dotBorderColor: string;
  dotBackgroundColor: string;
  dotInnerColor: string;
  connectorColor: string;
}) {
  return (
    <View style={styles.timelineRail}>
      <View style={[styles.timelineDotOuter, { borderColor: dotBorderColor, backgroundColor: dotBackgroundColor }]}>
        <View style={[styles.timelineDotInner, { backgroundColor: dotInnerColor }]} />
      </View>
      {showConnector ? <View style={[styles.timelineConnector, { backgroundColor: connectorColor }]} /> : null}
    </View>
  );
}

export default function TabTwoScreen() {
  const { language, t } = useAppPreferences();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';

  const ui = useMemo(
    () => ({
      page: isDark ? '#0b1220' : '#eef3f9',
      card: isDark ? '#0f1a2a' : '#ffffff',
      border: isDark ? '#35506d' : '#d8e2ee',
      textPrimary: isDark ? '#e5e7eb' : '#0f172a',
      textSecondary: isDark ? '#a8bdd1' : '#475569',
      accent: isDark ? '#2f74ad' : '#0f4c81',
      accentSoft: isDark ? '#132235' : '#e0f2fe',
      chipBorder: isDark ? '#3e5876' : '#d1d5db',
      divider: isDark ? '#35506d' : '#dbe3ee',
      success: '#22c55e',
      warning: '#f59e0b',
    }),
    [isDark]
  );

  const store = useMemo(() => new SqlitePayloadStore(), []);
  const [selectedMetric, setSelectedMetric] = useState<MetricKey>('HEART_RATE');
  const [selectedRange, setSelectedRange] = useState<MetricRange>('1d');
  const [loading, setLoading] = useState(true);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [latestByMetric, setLatestByMetric] = useState<Record<MetricKey, BoraclePayload | null>>({
    HEART_RATE: null,
    BLOOD_PRESSURE: null,
    SPO2: null,
    TEMPERATURE: null,
  });
  const [seriesByMetric, setSeriesByMetric] = useState<Record<MetricKey, SeriesPoint[]>>({
    HEART_RATE: [],
    BLOOD_PRESSURE: [],
    SPO2: [],
    TEMPERATURE: [],
  });

  const loadVitals = useCallback(async () => {
    try {
      setLoadError(null);
      await store.init();

      const since = startForRange(selectedRange);
      const [heartLatest, bloodLatest, spo2Latest, tempLatest, heartSeries, bloodSeries, spo2Series, tempSeries, syncedAt] =
        await Promise.all([
          store.latestByMetric('HEART_RATE'),
          store.latestByMetric('BLOOD_PRESSURE'),
          store.latestByMetric('SPO2'),
          store.latestByMetric('TEMPERATURE'),
          store.recentByMetric('HEART_RATE', selectedRange === 'all' ? 240 : 120, since),
          store.recentByMetric('BLOOD_PRESSURE', selectedRange === 'all' ? 240 : 120, since),
          store.recentByMetric('SPO2', selectedRange === 'all' ? 240 : 120, since),
          store.recentByMetric('TEMPERATURE', selectedRange === 'all' ? 240 : 120, since),
          store.latestPayloadTimestamp(),
        ]);

      setLatestByMetric({
        HEART_RATE: heartLatest,
        BLOOD_PRESSURE: bloodLatest,
        SPO2: spo2Latest,
        TEMPERATURE: tempLatest,
      });

      const toSeries = (metric: MetricKey, rows: BoraclePayload[]) =>
        sortByTimeAscending(
          rows
            .map((payload) => {
              const extracted = getMetricValue(metric, payload);
              if (extracted.value == null) return null;
              return {
                ts: payload.timestamp,
                value: extracted.value,
                label: formatPayloadLabel(metric, payload, t, language),
                source: payload.device_name ?? payload.device_id,
                unit: payload.unit,
                secondary: extracted.secondary ?? undefined,
              } as SeriesPoint;
            })
            .filter((item): item is SeriesPoint => item != null)
        );

      setSeriesByMetric({
        HEART_RATE: toSeries('HEART_RATE', heartSeries),
        BLOOD_PRESSURE: toSeries('BLOOD_PRESSURE', bloodSeries),
        SPO2: toSeries('SPO2', spo2Series),
        TEMPERATURE: toSeries('TEMPERATURE', tempSeries),
      });

      setLastSyncedAt(syncedAt);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [language, selectedRange, store, t]);

  useEffect(() => {
    void loadVitals();

    const timer = setInterval(() => {
      void loadVitals();
    }, 15000);

    return () => clearInterval(timer);
  }, [loadVitals]);

  const handlePullRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    try {
      await loadVitals();
    } finally {
      setIsPullRefreshing(false);
    }
  }, [loadVitals]);

  const selectedConfig = METRICS.find((metric) => metric.key === selectedMetric) ?? METRICS[0];
  const selectedSeries = seriesByMetric[selectedMetric];
  const selectedLatest = latestByMetric[selectedMetric];
  const chartWidth = 340;
  const chartHeight = 220;
  const { linePath, areaPath, dots } = useMemo(
    () => buildMetricPath(selectedSeries, chartWidth, chartHeight),
    [selectedSeries]
  );

  const values = selectedSeries.map((point) => point.value);
  const highest = values.length > 0 ? Math.max(...values) : null;
  const lowest = values.length > 0 ? Math.min(...values) : null;
  const trend = values.length > 1 ? ((values[values.length - 1] - values[0]) / Math.max(1, values[0])) * 100 : null;

  const timeline = [...selectedSeries].slice(-6).reverse();

  const renderMetricValue = (metric: MetricKey, payload: BoraclePayload | null) => {
    if (!payload) return t('vitals.noData');
    const extracted = getMetricValue(metric, payload);
    if (extracted.value == null) return t('vitals.noData');
    return formatMetricValueByNumber(metric, extracted.value, payload.unit ?? null, language, t);
  };

  const formatTrend = (value: number | null) => {
    if (value == null || Number.isNaN(value)) return '—';
    const sign = value > 0 ? '+' : '';
    return `${sign}${formatNumber(value, language, 1)}%`;
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: ui.page }}
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={isPullRefreshing} onRefresh={handlePullRefresh} />}>
      <View style={[styles.heroCard, { backgroundColor: ui.card, borderColor: ui.border }]}>
        <View style={styles.heroTopRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: ui.textPrimary }]}>{t('vitals.title')}</Text>
            <Text style={[styles.subtitle, { color: ui.textSecondary }]}>{t('vitals.subtitle')}</Text>
          </View>
          <View style={[styles.lastSyncedChip, { backgroundColor: ui.accentSoft, borderColor: ui.chipBorder }]}>
            <MaterialIcons name="sync" size={14} color={ui.accent} />
            <Text style={[styles.lastSyncedText, { color: ui.accent }]}>
              {t('vitals.lastSynced')}: {formatRelative(lastSyncedAt, language, t)}
            </Text>
          </View>
        </View>

        <View style={styles.metricStrip}>
          {METRICS.map((metric) => {
            const active = metric.key === selectedMetric;
            const latest = latestByMetric[metric.key];
            return (
              <Pressable
                key={metric.key}
                onPress={() => setSelectedMetric(metric.key)}
                style={[
                  styles.metricTab,
                  {
                    backgroundColor: active ? metric.soft : ui.card,
                    borderColor: active ? metric.accent : ui.border,
                  },
                ]}>
                <View style={[styles.metricIcon, { backgroundColor: active ? metric.accent : ui.accentSoft }]}>
                  <MaterialIcons name={metric.icon} size={17} color={active ? '#fff' : metric.accent} />
                </View>
                <Text style={[styles.metricTabLabel, { color: active ? metric.accent : ui.textSecondary }]}>{t(metric.labelKey)}</Text>
                <Text style={[styles.metricTabValue, { color: ui.textPrimary }]}>{renderMetricValue(metric.key, latest)}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={[styles.chartCard, { backgroundColor: ui.card, borderColor: ui.border }]}>
        <View style={styles.chartHeader}>
          <View>
            <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{t(selectedConfig.labelKey)}</Text>
            <Text style={[styles.sectionSub, { color: ui.textSecondary }]}>{t('vitals.liveUpdates')}</Text>
          </View>
          <View style={[styles.metricTag, { backgroundColor: selectedConfig.soft, borderColor: selectedConfig.accent }]}>
            <Text style={[styles.metricTagText, { color: selectedConfig.accent }]}>{t(selectedConfig.unitKey)}</Text>
          </View>
        </View>

        <View style={styles.rangeRow}>
          {RANGE_OPTIONS.map((range) => {
            const active = range === selectedRange;
            return (
              <Pressable
                key={range}
                onPress={() => setSelectedRange(range)}
                style={[
                  styles.rangeChip,
                  {
                    backgroundColor: active ? ui.accent : ui.card,
                    borderColor: active ? ui.accent : ui.border,
                  },
                ]}>
                <Text style={[styles.rangeChipText, { color: active ? '#fff' : ui.textSecondary }]}>
                  {t(`vitals.range.${range}` as any)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.chartSurface, { backgroundColor: isDark ? '#0c1724' : '#fbfdff', borderColor: ui.border }]}>
          {loading ? (
            <View style={styles.loadingState}>
              <MaterialIcons name="query-stats" size={26} color={ui.accent} />
              <Text style={[styles.sectionSub, { color: ui.textSecondary }]}>{t('health.loading')}</Text>
            </View>
          ) : loadError ? (
            <View style={styles.loadingState}>
              <MaterialIcons name="error-outline" size={26} color="#ef4444" />
              <Text style={[styles.sectionSub, { color: ui.textSecondary }]}>{loadError}</Text>
            </View>
          ) : selectedSeries.length > 0 ? (
            <Svg width="100%" height={chartHeight} viewBox={`0 0 ${chartWidth} ${chartHeight}`}>
              <Defs>
                <LinearGradient id="vitalsChartFill" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor={selectedConfig.accent} stopOpacity={0.3} />
                  <Stop offset="100%" stopColor={selectedConfig.accent} stopOpacity={0.03} />
                </LinearGradient>
              </Defs>

              <SvgLine x1="14" y1="18" x2="326" y2="18" stroke={ui.divider} strokeDasharray="4 4" strokeWidth={1} opacity={0.8} />
              <SvgLine x1="14" y1="110" x2="326" y2="110" stroke={ui.divider} strokeDasharray="4 4" strokeWidth={1} opacity={0.45} />
              <SvgLine x1="14" y1="202" x2="326" y2="202" stroke={ui.divider} strokeDasharray="4 4" strokeWidth={1} opacity={0.8} />

              {areaPath ? <Path d={areaPath} fill="url(#vitalsChartFill)" /> : null}
              {linePath ? <Path d={linePath} fill="none" stroke={selectedConfig.accent} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" /> : null}
              {dots.map((dot, index) => (
                <Circle key={`dot-${index}`} cx={dot.x} cy={dot.y} r={3.4} fill={selectedConfig.accent} stroke="#fff" strokeWidth={2} />
              ))}

              <Rect x="14" y="14" width="20" height="20" fill="transparent" />
            </Svg>
          ) : (
            <View style={styles.loadingState}>
              <MaterialIcons name="show-chart" size={26} color={ui.accent} />
              <Text style={[styles.sectionSub, { color: ui.textSecondary }]}>{t('vitals.noData')}</Text>
            </View>
          )}
        </View>

        <View style={styles.metricsStatsRow}>
          <SummaryPill
            label={t('vitals.highest')}
            value={
              highest != null
                ? formatMetricValueByNumber(selectedMetric, highest, selectedLatest?.unit ?? null, language, t)
                : '—'
            }
            accent={ui.success}
          />
          <SummaryPill
            label={t('vitals.lowest')}
            value={
              lowest != null
                ? formatMetricValueByNumber(selectedMetric, lowest, selectedLatest?.unit ?? null, language, t)
                : '—'
            }
            accent={ui.warning}
          />
          <SummaryPill label={t('vitals.trend')} value={formatTrend(trend)} accent={selectedConfig.accent} />
        </View>
      </View>

      <View style={[styles.timelineCard, { backgroundColor: ui.card, borderColor: ui.border }]}>
        <View style={styles.timelineHeader}>
          <View>
            <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{t('vitals.timeline')}</Text>
            <Text style={[styles.sectionSub, { color: ui.textSecondary }]}>{t('vitals.liveUpdates')}</Text>
          </View>
          <Pressable style={[styles.homeChip, { backgroundColor: ui.accentSoft, borderColor: ui.chipBorder }]} onPress={() => router.push('/(tabs)')}>
            <MaterialIcons name="home" size={14} color={ui.accent} />
            <Text style={[styles.homeChipText, { color: ui.accent }]}>{t('health.quick.goHome')}</Text>
          </Pressable>
        </View>

        <View style={styles.timelineList}>
          {timeline.length > 0 ? (
            timeline.map((point, index) => {
              const prior = timeline[index + 1];
              const delta = prior ? point.value - prior.value : null;
              const direction = delta == null ? null : delta >= 0 ? 'up' : 'down';
              const showConnector = index < timeline.length - 1;
              return (
                <View key={`${point.ts}-${index}`} style={styles.timelineRow}>
                  <TimelineDot
                    showConnector={showConnector}
                    dotBorderColor={isDark ? '#4b6586' : '#cbd5e1'}
                    dotBackgroundColor={isDark ? '#122033' : '#fff'}
                    dotInnerColor={selectedConfig.accent}
                    connectorColor={isDark ? '#3e5876' : '#cbd5e1'}
                  />
                  <View style={[styles.timelineCardRow, { borderColor: ui.border, backgroundColor: isDark ? '#122033' : '#fff' }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.timelineTime, { color: ui.textSecondary }]}>{formatClock(point.ts, language)}</Text>
                      <Text style={[styles.timelineLabel, { color: ui.textPrimary }]}>{point.label}</Text>
                      <Text style={[styles.timelineMeta, { color: ui.textSecondary }]}>
                        {t('vitals.source')}: {point.source}
                      </Text>
                    </View>
                    <View style={styles.timelineValueBox}>
                      <Text style={[styles.timelineValue, { color: ui.textPrimary }]}>{point.secondary ?? point.label}</Text>
                      {direction ? (
                        <Text style={[styles.timelineDelta, { color: direction === 'up' ? ui.success : ui.warning }]}>
                          {direction === 'up' ? '▲' : '▼'} {delta != null ? formatNumber(Math.abs(delta), language, 1) : '0'}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })
          ) : (
            <View style={styles.loadingState}>
              <MaterialIcons name="timeline" size={24} color={ui.accent} />
              <Text style={[styles.sectionSub, { color: ui.textSecondary }]}>{t('vitals.noData')}</Text>
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: {
    padding: 14,
    paddingBottom: 24,
    gap: 10,
  },
  heroCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  subtitle: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  lastSyncedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  lastSyncedText: {
    fontSize: 11,
    fontWeight: '700',
  },
  metricStrip: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 8,
  },
  metricTab: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    minHeight: 110,
  },
  metricIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricTabLabel: {
    marginTop: 8,
    fontSize: 11,
    fontWeight: '700',
  },
  metricTabValue: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '700',
  },
  chartCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  sectionSub: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  metricTag: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  metricTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  rangeRow: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  rangeChip: {
    minWidth: 42,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rangeChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  chartSurface: {
    marginTop: 12,
    borderRadius: 16,
    borderWidth: 1,
    padding: 8,
  },
  loadingState: {
    minHeight: 220,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  metricsStatsRow: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 8,
  },
  summaryPill: {
    flex: 1,
    minHeight: 78,
    borderRadius: 14,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#d8e2ee',
    padding: 10,
  },
  summaryLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
  },
  summaryValue: {
    marginTop: 6,
    fontSize: 18,
    fontWeight: '700',
  },
  summaryAccent: {
    marginTop: 8,
    width: 38,
    height: 3,
    borderRadius: 999,
  },
  timelineCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
  },
  timelineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  homeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  homeChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  timelineList: {
    marginTop: 12,
    gap: 10,
  },
  timelineRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'stretch',
  },
  timelineRail: {
    width: 20,
    alignItems: 'center',
  },
  timelineDotOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineDotInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  timelineConnector: {
    width: 2,
    flex: 1,
    marginTop: 4,
    borderRadius: 999,
  },
  timelineCardRow: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  timelineTime: {
    fontSize: 11,
    fontWeight: '600',
  },
  timelineLabel: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '700',
  },
  timelineMeta: {
    marginTop: 3,
    fontSize: 11,
    fontWeight: '600',
  },
  timelineValueBox: {
    alignItems: 'flex-end',
  },
  timelineValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  timelineDelta: {
    marginTop: 3,
    fontSize: 11,
    fontWeight: '700',
  },
});