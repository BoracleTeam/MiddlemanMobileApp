import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Image } from 'expo-image';

import type { BoraclePayload } from '@/domains/ble/adapters/gatt';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { getCurrentUserProfile } from '@/shared/storage/UserProfileStore';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { SyncManager } from '@/shared/storage/SyncManager';

type SyncCloudState = 'ok' | 'pending' | 'error';

type HomeMetricState = {
  heartRate: number | null;
  heartSeries: Array<{ x: number; y: number }>;
  bloodPressureText: string;
  bloodPressureAt: number | null;
  spo2: number | null;
  spo2At: number | null;
  temperature: number | null;
  temperatureAt: number | null;
  temperatureUnit: string;
  bmi: number;
  bodyFat: number;
  vo2Max: number;
};

function todayStart() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
}

function toShortAgo(ts: number | null) {
  if (!ts) return '-';
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}h`;
  return `${Math.floor(hour / 24)}d`;
}

function displayDate(language: 'vi' | 'en') {
  return new Date().toLocaleDateString(language === 'vi' ? 'vi-VN' : 'en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatCount(value: number, language: 'vi' | 'en') {
  return value.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US');
}

function numberValue(payload: BoraclePayload | null): number | null {
  if (!payload) return null;
  const value = payload.payload?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toShortDeviceId(deviceId: string) {
  if (!deviceId) return '-';
  if (deviceId.length <= 12) return deviceId;
  return `${deviceId.slice(0, 6)}...${deviceId.slice(-4)}`;
}

function bloodPressureString(payload: BoraclePayload | null) {
  if (!payload) return '---';
  const sec = payload.payload?.secondary_values as Record<string, unknown>;
  const sys = typeof sec?.systolic_mmHg === 'number' ? Math.round(sec.systolic_mmHg) : null;
  const dia = typeof sec?.diastolic_mmHg === 'number' ? Math.round(sec.diastolic_mmHg) : null;
  if (sys != null && dia != null) return `${sys}/${dia}`;
  const v = numberValue(payload);
  if (v != null) return `${Math.round(v)}`;
  return '---';
}

export default function HomeScreen() {
  const { language, t } = useAppPreferences();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';

  const ui = useMemo(
    () => ({
      page: isDark ? '#0b1220' : '#eef3f9',
      card: isDark ? '#0f1a2a' : '#ffffff',
      textPrimary: isDark ? '#e5e7eb' : '#0f172a',
      textSecondary: isDark ? '#a8bdd1' : '#475569',
      border: isDark ? '#35506d' : '#d8e2ee',
      hero: isDark ? '#133150' : '#0f4c81',
      chipBg: isDark ? '#132235' : '#f8fafc',
      chipBorder: isDark ? '#3e5876' : '#d1d5db',
      accent: isDark ? '#2f74ad' : '#0f4c81',
      accentSoft: isDark ? '#0b3150' : '#eff6ff',
      inputBg: isDark ? '#132235' : '#ffffff',
      inputIcon: isDark ? '#a8bdd1' : '#64748b',
      noticeBg: isDark ? '#1d3a56' : '#e2e8f0',
      metricHeart: isDark ? '#3e84ba' : '#3b7aa7',
      metricPressure: isDark ? '#3f8f88' : '#2f7b76',
      metricSpo2: isDark ? '#4a93a6' : '#3a8598',
      metricTemp: isDark ? '#5d88cd' : '#4a78bb',
      pipelineBg: isDark ? '#154a75' : '#1f5e94',
      pipelineLine: isDark ? '#bfdbfe' : '#93c5fd',
      statusOk: '#22c55e',
      statusPending: '#f59e0b',
      statusError: '#ef4444',
    }),
    [isDark]
  );

  const store = useMemo(() => new SqlitePayloadStore(), []);

  const [userName, setUserName] = useState<string | null>(null);
  const [avatarUri, setAvatarUri] = useState<string | null>(null);

  const [deviceLive, setDeviceLive] = useState(false);
  const [deviceName, setDeviceName] = useState('No active device');
  const [deviceIdShort, setDeviceIdShort] = useState('-');
  const [battery, setBattery] = useState<number | null>(null);

  const [unsynced, setUnsynced] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncState, setSyncState] = useState<SyncCloudState>('ok');
  const [lastSyncLabelState, setLastSyncLabelState] = useState<'justNow' | 'fewSecAgo'>('justNow');

  const [metrics, setMetrics] = useState<HomeMetricState>({
    heartRate: null,
    heartSeries: [],
    bloodPressureText: '---',
    bloodPressureAt: null,
    spo2: null,
    spo2At: null,
    temperature: null,
    temperatureAt: null,
    temperatureUnit: 'C',
    bmi: 22.4,
    bodyFat: 18,
    vo2Max: 48.5,
  });

  const refreshHome = useCallback(async () => {
    await store.init();

    const [
      currentUser,
      latestPayload,
      batteryPayload,
      unsyncedCount,
      heartRecent,
      bpLatest,
      spo2Latest,
      tempLatest,
      heartToday,
    ] = await Promise.all([
      getCurrentUserProfile(),
      store.latestPayload(),
      store.latestByMetric('BATTERY'),
      store.unsyncedCount(),
      store.recentByMetric('HEART_RATE', 40, Date.now() - 2 * 60 * 1000),
      store.latestByMetric('BLOOD_PRESSURE'),
      store.latestByMetric('SPO2'),
      store.latestByMetric('TEMPERATURE'),
      store.recentByMetric('HEART_RATE', 400, todayStart()),
    ]);

    if (currentUser) {
      setUserName(currentUser.fullName || null);
      setAvatarUri(currentUser.avatarUri ?? null);
    }

    const live = !!latestPayload && Date.now() - latestPayload.timestamp < 15000;
    setDeviceLive(live);
    setDeviceName(latestPayload?.device_name ?? t('home.device.noActive'));
    setDeviceIdShort(toShortDeviceId(latestPayload?.device_id ?? ''));
    setBattery(numberValue(batteryPayload));

    setUnsynced(unsyncedCount);
    if (!syncing) setSyncState(unsyncedCount === 0 ? 'ok' : 'pending');

    const heartSeries = heartRecent
      .map((it) => {
        const value = numberValue(it);
        return value == null ? null : { x: it.timestamp, y: value };
      })
      .filter((it): it is { x: number; y: number } => !!it)
      .reverse();

    const heartNow = heartSeries.length > 0 ? heartSeries[heartSeries.length - 1].y : null;
    const spo2Now = numberValue(spo2Latest);
    const tempNow = numberValue(tempLatest);

    const valuesToday = heartToday
      .map((it) => numberValue(it))
      .filter((it): it is number => typeof it === 'number');
    const avgToday = valuesToday.length > 0 ? valuesToday.reduce((a, b) => a + b, 0) / valuesToday.length : null;
    const maxToday = valuesToday.length > 0 ? Math.max(...valuesToday) : null;

    setMetrics((prev) => ({
      ...prev,
      heartRate: heartNow,
      heartSeries,
      bloodPressureText: bloodPressureString(bpLatest),
      bloodPressureAt: bpLatest?.timestamp ?? null,
      spo2: spo2Now,
      spo2At: spo2Latest?.timestamp ?? null,
      temperature: tempNow,
      temperatureAt: tempLatest?.timestamp ?? null,
      temperatureUnit: tempLatest?.unit ?? 'C',
      bmi: avgToday ? Math.max(18, Math.min(32, avgToday / 3.4)) : prev.bmi,
      bodyFat: avgToday ? Math.max(10, Math.min(29, avgToday / 4.2)) : prev.bodyFat,
      vo2Max: maxToday ? Math.max(30, Math.min(62, maxToday / 1.6)) : prev.vo2Max,
    }));
  }, [store, syncing, t]);

  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      await refreshHome();
      if (cancelled) return;
    };

    boot().catch(() => {});

    const realtimeTimer = setInterval(() => {
      void refreshHome();
    }, 500);

    const labelTimer = setInterval(() => {
      setLastSyncLabelState((prev) => (prev === 'justNow' ? 'fewSecAgo' : prev));
    }, 15000);

    return () => {
      cancelled = true;
      clearInterval(realtimeTimer);
      clearInterval(labelTimer);
    };
  }, [refreshHome]);

  const handleSyncNow = useCallback(async () => {
    const endpoint =
      (Constants.expoConfig?.extra as { syncEndpoint?: string } | undefined)?.syncEndpoint ??
      process.env.EXPO_PUBLIC_SYNC_ENDPOINT;

    if (!endpoint) {
      setSyncState('error');
      Alert.alert(t('home.sync.notConfiguredTitle'), t('home.sync.notConfiguredMessage'));
      return;
    }

    setSyncing(true);
    setSyncState('pending');

    try {
      const manager = new SyncManager({ endpoint, store, batchSize: 120 });
      const ok = await manager.flushOnce();
      await refreshHome();
      setSyncState(ok ? 'ok' : 'error');
      setLastSyncLabelState('justNow');
    } catch {
      setSyncState('error');
    } finally {
      setSyncing(false);
    }
  }, [refreshHome, store, t]);

  const healthScore = useMemo(() => {
    const hr = metrics.heartRate ?? 72;
    const spo2Bonus = metrics.spo2 != null ? Math.max(0, Math.min(8, Math.round(metrics.spo2 - 92))) : 2;
    return Math.max(60, Math.min(99, Math.round(70 + (90 - Math.abs(75 - hr)) / 5 + spo2Bonus)));
  }, [metrics.heartRate, metrics.spo2]);

  const realtimeBars = useMemo(() => {
    const points = metrics.heartSeries.slice(-20);
    if (points.length === 0) return [];
    const ys = points.map((it) => it.y);
    const min = Math.min(...ys);
    const max = Math.max(...ys);
    const span = Math.max(1, max - min);
    return points.map((it) => 8 + ((it.y - min) / span) * 30);
  }, [metrics.heartSeries]);

  const capabilityTags = useMemo(() => {
    const tags = [t('home.tag.medicalSensor')];
    if (battery != null) tags.push(`${t('home.tag.battery')} ${Math.round(battery)}%`);
    tags.push(deviceLive ? t('home.tag.liveStream') : t('home.tag.idle'));
    return tags;
  }, [battery, deviceLive, t]);

  const lastSyncLabel = lastSyncLabelState === 'justNow' ? t('home.pipeline.justNow') : t('home.pipeline.fewSecAgo');

  return (
    <ScrollView style={{ flex: 1, backgroundColor: ui.page }} contentContainerStyle={styles.page}>
      <View style={styles.heroWrap}>
        <View style={[styles.heroCard, { backgroundColor: ui.hero }]}> 
          <View style={styles.heroTopRow}>
            <View style={styles.dateRow}>
              <MaterialIcons name="calendar-month" size={15} color="#dbeafe" />
              <Text style={styles.dateText}>{displayDate(language)}</Text>
            </View>
            <View style={[styles.noticeBtn, { backgroundColor: ui.noticeBg }]}>
              <MaterialIcons name="notifications-none" size={18} color={ui.accent} />
            </View>
          </View>

          <View style={styles.profileRow}>
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatar} contentFit="cover" />
            ) : (
              <View style={[styles.avatarFallback, { backgroundColor: ui.noticeBg }]}>
                <MaterialIcons name="person" size={38} color={ui.accent} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.helloTitle}>{t('home.greeting')}, {userName || t('home.userFallback')}</Text>
              <Text style={styles.helloSub}>{t('home.subtitle')}</Text>
              <View style={styles.healthScoreHintRow}>
                <MaterialIcons name="add-chart" size={14} color="#a5f3fc" />
                <Text style={styles.healthScoreHint}>{healthScore}% - {t('home.healthScoreLabel')}</Text>
              </View>
            </View>
          </View>

          <Pressable style={[styles.searchBar, { backgroundColor: ui.inputBg }]} onPress={() => router.push('/(tabs)/vital')}>
            <MaterialIcons name="search" size={18} color={ui.inputIcon} />
            <Text style={[styles.searchText, { color: ui.inputIcon }]}>{t('home.searchPlaceholder')}</Text>
          </Pressable>
        </View>
      </View>

      <View style={[styles.realtimeCard, { backgroundColor: ui.card, borderColor: ui.border }]}> 
        <Text style={[styles.zoneTitle, { color: ui.textPrimary }]}>{t('home.zone.realtimeStatus')}</Text>

        {deviceLive ? (
          <>
            <View style={styles.realtimeHeadRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.realtimeName, { color: ui.textPrimary }]}>{deviceName}</Text>
                <Text style={[styles.realtimeId, { color: ui.textSecondary }]}>{t('home.device.macId')}: {deviceIdShort}</Text>
              </View>
              <Text style={styles.liveBadge}>{deviceLive ? t('home.live') : t('home.idle')}</Text>
            </View>

            <View style={styles.tagsRow}>
              {capabilityTags.map((tag) => (
                <View key={tag} style={[styles.tagChip, { backgroundColor: ui.chipBg, borderColor: ui.chipBorder }]}>
                  <Text style={[styles.tagText, { color: ui.textPrimary }]}>{tag}</Text>
                </View>
              ))}
            </View>

            <View style={styles.realtimeBpmRow}>
              <Text style={[styles.realtimeBpm, { color: ui.textPrimary }]}>{metrics.heartRate != null ? Math.round(metrics.heartRate) : '--'}</Text>
              <Text style={[styles.realtimeUnit, { color: ui.textSecondary }]}>BPM</Text>
            </View>

            <View style={styles.sparkRow}>
              {realtimeBars.length > 0
                ? realtimeBars.map((h, idx) => <View key={`rt-${idx}`} style={[styles.sparkBar, { height: h, backgroundColor: ui.accent }]} />)
                : [12, 18, 14, 22, 15, 20, 13].map((h, idx) => <View key={`rt-fallback-${idx}`} style={[styles.sparkBar, { height: h, backgroundColor: ui.accent }]} />)}
            </View>
          </>
        ) : (
          <Pressable style={({ pressed }) => [styles.connectBtn, { backgroundColor: ui.accent }, pressed && styles.pressed]} onPress={() => router.push('/(tabs)/ble')}>
            <MaterialIcons name="bluetooth-searching" size={18} color="#fff" />
            <Text style={styles.connectBtnText}>{t('home.device.connectNew')}</Text>
          </Pressable>
        )}
      </View>

      <View style={[styles.syncControlCard, { backgroundColor: ui.card, borderColor: ui.border }]}> 
        <Text style={[styles.zoneTitle, { color: ui.textPrimary }]}>{t('home.zone.dataControl')}</Text>
        <Text style={[styles.syncPendingText, { color: ui.textSecondary }]}>{t('home.sync.unsyncedRecords')}: {formatCount(unsynced, language)}</Text>
        <View style={styles.syncStatusRow}>
          <MaterialIcons
            name="cloud"
            size={18}
            color={syncState === 'ok' ? ui.statusOk : syncState === 'pending' ? ui.statusPending : ui.statusError}
          />
          <Text style={[styles.syncStatusText, { color: ui.textSecondary }]}>
            {syncState === 'ok' ? t('home.sync.cloudSynced') : syncState === 'pending' ? t('home.sync.pending') : t('home.sync.error')}
          </Text>
        </View>
        <Pressable style={({ pressed }) => [styles.syncNowButton, { backgroundColor: ui.accent }, pressed && styles.pressed, syncing && styles.disabled]} onPress={handleSyncNow}>
          <MaterialIcons name="sync" size={16} color="#fff" />
          <Text style={styles.syncNowText}>{syncing ? t('home.sync.syncing') : t('home.sync.now')}</Text>
        </Pressable>
      </View>

      <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{t('home.section.healthScore')}</Text>
      <View style={[styles.overallCard, { backgroundColor: ui.card, borderColor: ui.border }]}> 
        <View style={[styles.scoreTile, { backgroundColor: ui.accent }] }>
          <Text style={styles.scoreTileValue}>{healthScore}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.overallTitle, { color: ui.textPrimary }]}>{t('home.overall.title')}</Text>
          <Text style={[styles.overallSub, { color: ui.textSecondary }]}>{t('home.overall.subtitle')}</Text>
          <View style={styles.badgeRow}>
            <Text style={styles.goodBadge}>{t('home.overall.excellent')}</Text>
            <Text style={styles.trendBadge}>{t('home.overall.trendingUp')}</Text>
          </View>
        </View>
      </View>

      <View style={styles.quickRow}>
        <View style={[styles.quickCard, { backgroundColor: ui.card, borderColor: ui.border }]}> 
          <Text style={styles.quickValue}>{metrics.bmi.toFixed(1)}</Text>
          <Text style={[styles.quickLabel, { color: ui.textSecondary }]}>BMI</Text>
        </View>
        <View style={[styles.quickCard, { backgroundColor: ui.card, borderColor: ui.border }]}> 
          <Text style={styles.quickValue}>{Math.round(metrics.bodyFat)}%</Text>
          <Text style={[styles.quickLabel, { color: ui.textSecondary }]}>{t('home.quick.bodyFat')}</Text>
        </View>
        <View style={[styles.quickCard, { backgroundColor: ui.card, borderColor: ui.border }]}> 
          <Text style={styles.quickValue}>{metrics.vo2Max.toFixed(1)}</Text>
          <Text style={[styles.quickLabel, { color: ui.textSecondary }]}>{t('home.quick.vo2max')}</Text>
        </View>
      </View>

      <View style={styles.metricsHeadRow}>
        <Text style={[styles.sectionTitle, { color: ui.textPrimary, marginBottom: 0 }]}>{t('home.section.smartMetrics')}</Text>
        <Pressable onPress={() => router.push('/(tabs)/health')}>
          <Text style={[styles.seeAll, { color: ui.accent }]}>{t('home.seeAll')}</Text>
        </Pressable>
      </View>

      <View style={styles.metricsGrid}>
        <View style={[styles.metricCard, { backgroundColor: ui.metricHeart }]}> 
          <Text style={styles.metricCardTitle}>{t('home.metric.heartRate')}</Text>
          <View style={styles.barsRow}>
            {realtimeBars.length > 0
              ? realtimeBars.slice(-8).map((h, idx) => <View key={`hr-${idx}`} style={[styles.bar, { height: h }]} />)
              : [16, 20, 14, 25, 19, 23, 17, 21].map((h, idx) => <View key={`hr-fallback-${idx}`} style={[styles.bar, { height: h }]} />)}
          </View>
          <Text style={styles.metricMain}>{metrics.heartRate != null ? metrics.heartRate.toFixed(1) : '--'} <Text style={styles.metricUnit}>BPM</Text></Text>
        </View>

        <View style={[styles.metricCard, { backgroundColor: ui.metricPressure }]}> 
          <Text style={styles.metricCardTitle}>{t('home.metric.bloodPressure')}</Text>
          <View style={styles.bpInnerBox}>
            <Text style={styles.bpStatus}>{t('home.metric.normal')}</Text>
          </View>
          <Text style={styles.metricMain}>{metrics.bloodPressureText}<Text style={styles.metricUnit}> mmHg</Text></Text>
          <Text style={styles.metricTiny}>{toShortAgo(metrics.bloodPressureAt)} {t('home.metric.agoSuffix')}</Text>
        </View>

        <View style={[styles.metricCard, { backgroundColor: ui.metricSpo2 }]}> 
          <Text style={styles.metricCardTitle}>{t('home.metric.spo2')}</Text>
          <View style={styles.waveBand} />
          <Text style={styles.metricMain}>{metrics.spo2 != null ? Math.round(metrics.spo2) : '--'}<Text style={styles.metricUnit}> %</Text></Text>
          <Text style={styles.metricTiny}>{metrics.spo2 != null ? `${t('home.metric.updated')} ${toShortAgo(metrics.spo2At)}` : t('home.metric.noData')}</Text>
        </View>

        <View style={[styles.metricCard, { backgroundColor: ui.metricTemp }]}> 
          <Text style={styles.metricCardTitle}>{t('home.metric.temperature')}</Text>
          <View style={styles.waveBand} />
          <Text style={styles.metricMain}>{metrics.temperature != null ? metrics.temperature.toFixed(1) : '--'}<Text style={styles.metricUnit}> {metrics.temperatureUnit}</Text></Text>
          <Text style={styles.metricTiny}>{metrics.temperature != null ? `${t('home.metric.updated')} ${toShortAgo(metrics.temperatureAt)}` : t('home.metric.noData')}</Text>
        </View>
      </View>

      <View style={[styles.quickActionsCard, { backgroundColor: ui.card, borderColor: ui.border }]}> 
        <Text style={[styles.zoneTitle, { color: ui.textPrimary }]}>{t('home.zone.quickActions')}</Text>
        <View style={styles.quickActionsRow}>
          <Pressable style={({ pressed }) => [styles.quickActionBtn, { borderColor: ui.chipBorder, backgroundColor: ui.accentSoft }, pressed && styles.pressed]} onPress={() => router.push('/(tabs)/vital')}>
            <MaterialIcons name="edit-note" size={17} color={ui.accent} />
            <Text style={[styles.quickActionText, { color: ui.accent }]}>{t('home.quick.addDeviceManual')}</Text>
          </Pressable>
          <Pressable style={({ pressed }) => [styles.quickActionBtn, { borderColor: ui.chipBorder, backgroundColor: ui.accentSoft }, pressed && styles.pressed]} onPress={() => router.push('/(tabs)/health')}>
            <MaterialIcons name="insights" size={17} color={ui.accent} />
            <Text style={[styles.quickActionText, { color: ui.accent }]}>{t('home.quick.detailReport')}</Text>
          </Pressable>
          <Pressable style={({ pressed }) => [styles.quickActionBtn, { borderColor: ui.chipBorder, backgroundColor: ui.accentSoft }, pressed && styles.pressed]} onPress={() => router.push('/profile-actions/connected-devices')}>
            <MaterialIcons name="history" size={17} color={ui.accent} />
            <Text style={[styles.quickActionText, { color: ui.accent }]}>{t('home.quick.connectionHistory')}</Text>
          </Pressable>
        </View>
      </View>

      <View style={[styles.pipelineCard, { backgroundColor: ui.pipelineBg }]}>
        <Text style={styles.pipelineTitle}>{t('home.pipeline.title')}</Text>
        <Text style={styles.pipelineSub}>{t('home.pipeline.subtitle')}</Text>

        <View style={styles.pipelineStepsRow}>
          <View style={styles.stepWrap}>
            <View style={styles.stepIcon}><MaterialIcons name="sensors" size={17} color="#fff" /></View>
            <Text style={styles.stepLabel}>{t('home.pipeline.collect')}</Text>
          </View>
          <View style={[styles.stepLine, { backgroundColor: ui.pipelineLine }]} />
          <View style={styles.stepWrap}>
            <View style={styles.stepIcon}><MaterialIcons name="air" size={17} color="#fff" /></View>
            <Text style={styles.stepLabel}>{t('home.pipeline.process')}</Text>
          </View>
          <View style={[styles.stepLine, { backgroundColor: ui.pipelineLine }]} />
          <View style={styles.stepWrap}>
            <View style={styles.stepIcon}><MaterialIcons name="storage" size={17} color="#fff" /></View>
            <Text style={styles.stepLabel}>{t('home.pipeline.store')}</Text>
          </View>
        </View>

        <View style={styles.syncFooterRow}>
          <Text style={styles.syncFooterText}>{t('home.pipeline.lastSync')}: {lastSyncLabel}</Text>
          <MaterialIcons
            name="cloud"
            size={18}
            color={syncState === 'ok' ? ui.statusOk : syncState === 'pending' ? ui.statusPending : ui.statusError}
          />
          <Pressable onPress={handleSyncNow} disabled={syncing}>
            <Text style={[styles.syncNowInline, syncing && { opacity: 0.65 }]}>{syncing ? t('home.sync.syncing') : `${t('home.pipeline.syncNowWithCount')} (${formatCount(unsynced, language)})`}</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: {
    padding: 14,
    paddingBottom: 24,
  },
  heroWrap: {
    borderRadius: 20,
    marginBottom: 10,
  },
  heroCard: {
    borderRadius: 20,
    padding: 14,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dateText: {
    color: '#dbeafe',
    fontSize: 12,
    fontWeight: '600',
  },
  noticeBtn: {
    backgroundColor: '#e2e8f0',
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    marginBottom: 12,
  },
  avatar: {
    width: 74,
    height: 74,
    borderRadius: 18,
    backgroundColor: '#e2e8f0',
  },
  avatarFallback: {
    width: 74,
    height: 74,
    borderRadius: 18,
    backgroundColor: '#dbeafe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  helloTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  helloSub: {
    color: '#cbd5e1',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
    fontWeight: '600',
  },
  healthScoreHintRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  healthScoreHint: {
    color: '#a5f3fc',
    fontSize: 12,
    fontWeight: '600',
  },
  searchBar: {
    minHeight: 42,
    borderRadius: 11,
    backgroundColor: '#ffffff',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchText: {
    color: '#64748b',
    fontSize: 13,
    fontWeight: '600',
  },
  realtimeCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
  },
  zoneTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 8,
  },
  realtimeHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  realtimeName: {
    fontSize: 14,
    fontWeight: '700',
  },
  realtimeId: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '600',
  },
  liveBadge: {
    backgroundColor: '#16a34a',
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  tagsRow: {
    marginTop: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tagChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  tagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  realtimeBpmRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  realtimeBpm: {
    fontSize: 30,
    fontWeight: '700',
    lineHeight: 34,
  },
  realtimeUnit: {
    fontSize: 12,
    marginBottom: 6,
    fontWeight: '600',
  },
  sparkRow: {
    marginTop: 6,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
  },
  sparkBar: {
    width: 6,
    borderRadius: 3,
    backgroundColor: '#0f4c81',
  },
  connectBtn: {
    marginTop: 8,
    minHeight: 42,
    borderRadius: 10,
    backgroundColor: '#0f4c81',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  connectBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  syncControlCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
  },
  syncPendingText: {
    fontSize: 13,
    fontWeight: '600',
  },
  syncStatusRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  syncStatusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  syncNowButton: {
    marginTop: 10,
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: '#0f4c81',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  syncNowText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 10,
  },
  overallCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  scoreTile: {
    width: 78,
    height: 78,
    borderRadius: 14,
    backgroundColor: '#7e22ce',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreTileValue: {
    color: '#fff',
    fontSize: 28,
    fontWeight: '700',
  },
  overallTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  overallSub: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  badgeRow: {
    marginTop: 6,
    flexDirection: 'row',
    gap: 6,
  },
  goodBadge: {
    backgroundColor: '#86efac',
    color: '#052e16',
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 999,
  },
  trendBadge: {
    backgroundColor: '#dbeafe',
    color: '#1e3a8a',
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 999,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  quickCard: {
    flex: 1,
    minHeight: 92,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  quickValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#111827',
  },
  quickLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  metricsHeadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 8,
  },
  seeAll: {
    color: '#0f4c81',
    fontWeight: '700',
    fontSize: 13,
    marginBottom: 8,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 12,
  },
  metricCard: {
    width: '48.5%',
    minHeight: 165,
    borderRadius: 12,
    padding: 10,
  },
  metricCardTitle: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  metricMain: {
    color: '#ffffff',
    fontSize: 26,
    fontWeight: '700',
    marginTop: 6,
  },
  metricUnit: {
    fontSize: 12,
    fontWeight: '600',
  },
  metricTiny: {
    color: '#e2e8f0',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  barsRow: {
    marginTop: 14,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 5,
  },
  bar: {
    width: 10,
    borderRadius: 3,
    backgroundColor: '#ffffff',
  },
  bpInnerBox: {
    marginTop: 10,
    borderWidth: 4,
    borderColor: '#ffffff',
    borderRadius: 9,
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bpStatus: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  waveBand: {
    marginTop: 20,
    height: 44,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  quickActionsCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12,
  },
  quickActionsRow: {
    gap: 8,
  },
  quickActionBtn: {
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#f8fafc',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  quickActionText: {
    color: '#0f4c81',
    fontSize: 12,
    fontWeight: '700',
  },
  pipelineCard: {
    borderRadius: 16,
    padding: 12,
  },
  pipelineTitle: {
    color: '#ffffff',
    fontSize: 24,
    fontWeight: '700',
  },
  pipelineSub: {
    marginTop: 2,
    color: '#dbeafe',
    fontSize: 12,
    fontWeight: '600',
  },
  pipelineStepsRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepWrap: {
    alignItems: 'center',
    width: 95,
  },
  stepIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 5,
  },
  stepLabel: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  stepLine: {
    flex: 1,
    height: 1,
    marginHorizontal: 4,
  },
  syncFooterRow: {
    marginTop: 14,
    minHeight: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  syncFooterText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  syncNowInline: {
    color: '#f8fafc',
    fontSize: 12,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.87,
  },
  disabled: {
    opacity: 0.7,
  },
  logoutContainer: {
    marginTop: 12,
    marginBottom: 24,
  },
  logoutButton: {
    backgroundColor: '#D32F2F',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  logoutButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
