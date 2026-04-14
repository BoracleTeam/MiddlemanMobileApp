import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { useHealthKitStream } from '@/domains/healthkit/hooks/useHealthKitStream';

const HEART_RATE = 'HKQuantityTypeIdentifierHeartRate';
const HRV_SDNN = 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN';
const STEPS = 'HKQuantityTypeIdentifierStepCount';
const ACTIVE_ENERGY = 'HKQuantityTypeIdentifierActiveEnergyBurned';
const DISTANCE = 'HKQuantityTypeIdentifierDistanceWalkingRunning';
const FLIGHTS_CLIMBED = 'HKQuantityTypeIdentifierFlightsClimbed';
const RESPIRATORY_RATE = 'HKQuantityTypeIdentifierRespiratoryRate';
const OXYGEN_SATURATION = 'HKQuantityTypeIdentifierOxygenSaturation';

type MetricKey =
  | typeof HEART_RATE
  | typeof HRV_SDNN
  | typeof STEPS
  | typeof ACTIVE_ENERGY
  | typeof DISTANCE
  | typeof FLIGHTS_CLIMBED
  | typeof RESPIRATORY_RATE
  | typeof OXYGEN_SATURATION;

const METRICS: Array<{
  key: MetricKey;
  icon: keyof typeof MaterialIcons.glyphMap;
  tone: string;
  unitFallback: string;
}> = [
  { key: HEART_RATE, icon: 'favorite', tone: '#0f4c81', unitFallback: 'BPM' },
  { key: HRV_SDNN, icon: 'sensors', tone: '#2f74ad', unitFallback: 'ms' },
  { key: STEPS, icon: 'directions-walk', tone: '#3a8598', unitFallback: '' },
  { key: ACTIVE_ENERGY, icon: 'local-fire-department', tone: '#4a78bb', unitFallback: 'kcal' },
  { key: DISTANCE, icon: 'route', tone: '#3f8f88', unitFallback: '' },
  { key: FLIGHTS_CLIMBED, icon: 'stairs', tone: '#5d88cd', unitFallback: '' },
  { key: RESPIRATORY_RATE, icon: 'air', tone: '#2f7b76', unitFallback: 'br/min' },
  { key: OXYGEN_SATURATION, icon: 'water-drop', tone: '#1f6fb2', unitFallback: '%' },
];

function formatLocaleNumber(value: number, language: 'vi' | 'en', fractionDigits = 0) {
  return value.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

function formatRelative(ts: number | null, language: 'vi' | 'en') {
  if (!ts) return '-';
  const diffMs = Date.now() - ts;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return language === 'vi' ? 'vài giây trước' : 'just now';
  if (diffMin < 60) return language === 'vi' ? `${diffMin} phút trước` : `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  return language === 'vi' ? `${diffHour} giờ trước` : `${diffHour}h ago`;
}

function getAuthorizationLabel(value: unknown, t: (key: any) => string) {
  const raw = String(value ?? '').toLowerCase();
  if (!raw || raw === 'null' || raw === 'undefined') return t('health.permission.pending');
  if (raw.includes('deny') || raw.includes('reject') || raw.includes('forbidden')) return t('health.permission.denied');
  if (raw.includes('author') || raw.includes('share') || raw.includes('grant')) return t('health.permission.authorized');
  return t('health.permission.pending');
}

function valueFromSample(sample: { value: number; unit?: string } | undefined, fallbackUnit: string) {
  if (!sample) return { value: null as number | null, unit: fallbackUnit };
  return { value: sample.value, unit: sample.unit || fallbackUnit };
}

function LiveContent({ onReload }: { onReload: () => void }) {
  const { language, t } = useAppPreferences();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';

  const ui = useMemo(
    () => ({
      page: isDark ? '#0b1220' : '#eef3f9',
      card: isDark ? '#0f1a2a' : '#ffffff',
      border: isDark ? '#35506d' : '#d8e2ee',
      textPrimary: isDark ? '#e5e7eb' : '#0f172a',
      textSecondary: isDark ? '#a8bdd1' : '#475569',
      accent: isDark ? '#2f74ad' : '#0f4c81',
      accentSoft: isDark ? '#132235' : '#e0f2fe',
      hero: isDark ? '#133150' : '#e5f2fa',
      heroBorder: isDark ? '#3e5876' : '#b8d8ea',
      chipBorder: isDark ? '#3e5876' : '#d1d5db',
      chipBg: isDark ? '#132235' : '#f8fafc',
      positive: '#22c55e',
      negative: '#ef4444',
    }),
    [isDark]
  );

  const { authorizationStatus, latestByType, chartPoints, lastUpdatedAt, requesting } = useHealthKitStream({
    pollEveryMs: 5000,
    chartWindowMs: 30 * 60 * 1000,
    maxPoints: 240,
  });

  const heartPoints = useMemo(() => chartPoints.slice(-24), [chartPoints]);
  const chartHeights = useMemo(() => {
    if (heartPoints.length === 0) return [];
    const values = heartPoints.map((point) => point.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = Math.max(1, max - min);
    return heartPoints.map((point) => 12 + ((point.value - min) / span) * 42);
  }, [heartPoints]);

  const metricItems = useMemo(
    () =>
      METRICS.map((metric) => {
        const sample = latestByType[metric.key];
        const formatted = valueFromSample(sample, metric.unitFallback);
        return {
          ...metric,
          label:
            metric.key === HEART_RATE
              ? t('health.metric.heartRate')
              : metric.key === HRV_SDNN
                ? t('health.metric.hrv')
                : metric.key === STEPS
                  ? t('health.metric.steps')
                  : metric.key === ACTIVE_ENERGY
                    ? t('health.metric.activeEnergy')
                    : metric.key === DISTANCE
                      ? t('health.metric.distance')
                      : metric.key === FLIGHTS_CLIMBED
                        ? t('health.metric.flightsClimbed')
                        : metric.key === RESPIRATORY_RATE
                          ? t('health.metric.respiratoryRate')
                          : t('health.metric.oxygenSaturation'),
          value: formatted.value,
          unit: formatted.unit,
          at: sample?.ts ?? null,
        };
      }),
    [latestByType, t]
  );

  const healthCard = latestByType[HEART_RATE];
  const healthValue = healthCard?.value ?? null;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: ui.page }} contentContainerStyle={styles.page}>
      <View style={[styles.heroCard, { backgroundColor: ui.hero, borderColor: ui.heroBorder }]}>
        <View style={styles.heroTopRow}>
          <View>
            <Text style={styles.title}>{t('health.title')}</Text>
            <Text style={styles.subtitle}>{t('health.subtitle')}</Text>
          </View>
          <Pressable style={[styles.refreshBtn, { backgroundColor: ui.accentSoft }]} onPress={onReload}>
            <MaterialIcons name="refresh" size={16} color={ui.accent} />
            <Text style={[styles.refreshText, { color: ui.accent }]}>{t('health.refresh')}</Text>
          </Pressable>
        </View>

        <View style={styles.heroStatsRow}>
          <View style={styles.heroStatBlock}>
            <Text style={styles.heroStatLabel}>{t('health.permission.title')}</Text>
            <Text style={styles.heroStatValue}>{getAuthorizationLabel(authorizationStatus, t)}</Text>
          </View>
          <View style={styles.heroStatBlock}>
            <Text style={styles.heroStatLabel}>{t('health.lastUpdated')}</Text>
            <Text style={styles.heroStatValue}>{formatRelative(lastUpdatedAt, language)}</Text>
          </View>
        </View>

        <View style={styles.heroPillRow}>
          <Text style={styles.heroPill}>{requesting ? t('health.permission.pending') : t('health.permission.subtitle')}</Text>
        </View>
      </View>

      <View style={[styles.sectionCard, { backgroundColor: ui.card, borderColor: ui.border }]}>
        <View style={styles.sectionHead}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{t('health.chart.title')}</Text>
            <Text style={[styles.sectionText, { color: ui.textSecondary }]}>{t('health.chart.subtitle')}</Text>
          </View>
          <View style={[styles.liveBadge, { backgroundColor: ui.accent }]}> 
            <Text style={styles.liveBadgeText}>{healthValue != null ? `${formatLocaleNumber(healthValue, language)} BPM` : t('health.noSamples')}</Text>
          </View>
        </View>

        <View style={styles.chartRow}>
          {chartHeights.length > 0 ? (
            chartHeights.map((height, index) => (
              <View key={`hk-${index}`} style={[styles.chartBar, { height, backgroundColor: ui.accent }]} />
            ))
          ) : (
            <View style={styles.chartEmpty}>
              <MaterialIcons name="favorite-border" size={20} color={ui.textSecondary} />
              <Text style={[styles.sectionText, { color: ui.textSecondary }]}>{t('health.noSamples')}</Text>
            </View>
          )}
        </View>
      </View>

      <View style={[styles.sectionCard, { backgroundColor: ui.card, borderColor: ui.border }]}>
        <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{t('health.summary.title')}</Text>
        <Text style={[styles.sectionText, { color: ui.textSecondary }]}>{t('health.summary.subtitle')}</Text>

        <View style={styles.metricsGrid}>
          {metricItems.map((item) => {
            const isNumeric = typeof item.value === 'number' && Number.isFinite(item.value);
            const displayValue = isNumeric
              ? item.key === STEPS || item.key === FLIGHTS_CLIMBED
                ? formatLocaleNumber(item.value, language)
                : item.key === ACTIVE_ENERGY
                  ? formatLocaleNumber(item.value, language, 0)
                  : item.key === DISTANCE
                    ? formatLocaleNumber(item.value, language, 2)
                    : formatLocaleNumber(item.value, language, 1)
              : t('health.metric.noData');

            return (
              <View key={item.key} style={[styles.metricCard, { borderColor: ui.border, backgroundColor: ui.accentSoft }]}>
                <View style={[styles.metricIconWrap, { backgroundColor: item.tone }]}>
                  <MaterialIcons name={item.icon} size={18} color="#fff" />
                </View>
                <Text style={[styles.metricLabel, { color: ui.textPrimary }]}>{item.label}</Text>
                <Text style={[styles.metricValue, { color: ui.textPrimary }]}>
                  {displayValue}
                  {isNumeric && item.unit ? <Text style={[styles.metricUnit, { color: ui.textSecondary }]}> {item.unit}</Text> : null}
                </Text>
                <Text style={[styles.metricMeta, { color: ui.textSecondary }]}>{formatRelative(item.at, language)}</Text>
              </View>
            );
          })}
        </View>
      </View>

      <View style={[styles.sectionCard, { backgroundColor: ui.card, borderColor: ui.border }]}>
        <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{t('health.permission.title')}</Text>
        <Text style={[styles.sectionText, { color: ui.textSecondary }]}>{t('health.permission.subtitle')}</Text>
        <View style={styles.permissionRow}>
          <View style={styles.permissionDot}>
            <MaterialIcons name="verified-user" size={18} color={ui.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.permissionTitle, { color: ui.textPrimary }]}>{getAuthorizationLabel(authorizationStatus, t)}</Text>
            <Text style={[styles.permissionText, { color: ui.textSecondary }]}>HealthKit có thể đọc heart rate, steps, oxygen saturation và các chỉ số tương thích khác khi chạy trên iOS dev build.</Text>
          </View>
        </View>

        <View style={styles.quickRow}>
          <Pressable style={[styles.quickBtn, { borderColor: ui.border, backgroundColor: ui.accentSoft }]} onPress={() => {}}>
            <MaterialIcons name="bluetooth" size={16} color={ui.accent} />
            <Text style={[styles.quickBtnText, { color: ui.accent }]}>{t('health.quick.goBle')}</Text>
          </Pressable>
          <Pressable style={[styles.quickBtn, { borderColor: ui.border, backgroundColor: ui.accentSoft }]} onPress={onReload}>
            <MaterialIcons name="refresh" size={16} color={ui.accent} />
            <Text style={[styles.quickBtnText, { color: ui.accent }]}>{t('health.refresh')}</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

export default function HealthKitDashboard() {
  const [reloadSeed, setReloadSeed] = useState(0);

  return <LiveContent key={reloadSeed} onReload={() => setReloadSeed((value) => value + 1)} />;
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
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  title: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '700',
  },
  subtitle: {
    marginTop: 4,
    color: '#dbeafe',
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  refreshBtn: {
    minHeight: 36,
    borderRadius: 999,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  refreshText: {
    fontSize: 12,
    fontWeight: '700',
  },
  heroStatsRow: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 10,
  },
  heroStatBlock: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.12)',
    padding: 10,
  },
  heroStatLabel: {
    color: '#dbeafe',
    fontSize: 11,
    fontWeight: '600',
  },
  heroStatValue: {
    marginTop: 4,
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  heroPillRow: {
    marginTop: 10,
  },
  heroPill: {
    alignSelf: 'flex-start',
    color: '#dbeafe',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 11,
    fontWeight: '600',
  },
  sectionCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  sectionText: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  liveBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  liveBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
  chartRow: {
    minHeight: 92,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 5,
  },
  chartBar: {
    width: 8,
    borderRadius: 999,
  },
  chartEmpty: {
    flex: 1,
    minHeight: 92,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  metricsGrid: {
    marginTop: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metricCard: {
    width: '48.5%',
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    minHeight: 116,
  },
  metricIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricLabel: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: '700',
  },
  metricValue: {
    marginTop: 6,
    fontSize: 18,
    fontWeight: '700',
  },
  metricUnit: {
    fontSize: 11,
    fontWeight: '600',
  },
  metricMeta: {
    marginTop: 4,
    fontSize: 11,
    fontWeight: '600',
  },
  permissionRow: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  permissionDot: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#e0f2fe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  permissionText: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  quickRow: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 8,
  },
  quickBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  quickBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
});