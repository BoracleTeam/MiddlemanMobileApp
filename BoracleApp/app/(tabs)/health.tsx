import React, { useMemo, useState, useCallback, useEffect } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  Linking,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { CartesianChart, Line } from 'victory-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useHealthKitEdgeStream } from '@/domains/healthkit/hooks/useHealthKitEdgeStream';
import { mapHealthKitBatchToUnifiedIngestPayloadV1 } from '@/shared/ingest/healthKitIngestMapper';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';

type Language = 'vi' | 'en';

function tr(language: Language, vi: string, en: string) {
  return language === 'vi' ? vi : en;
}

function formatAgo(ts: number | null, language: Language) {
  if (!ts) return '-';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  return language === 'vi' ? `${s}s trước` : `${s}s ago`;
}

function formatTime(ts: number, language: Language) {
  try {
    return new Date(ts).toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US', {
      day: '2-digit', month: '2-digit', year: '2-digit', 
      hour: '2-digit', minute: '2-digit'
    });
  } catch {
    return String(ts);
  }
}

export default function HealthKitScreen() {
  const { language } = useAppPreferences();
  const colorScheme = useColorScheme();
  const [selectedMetricType, setSelectedMetricType] = useState<string>('');
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);

  const {
    isAuthorized,
    status,
    errorMessage,
    sqliteState,
    payloadLog,
    syncLog,
    hasStartedSync,
    grantPermission,
    fetchLatestData,
    clearMemory,
    clearPayloadLog,
    clearSyncLog,
  } = useHealthKitEdgeStream();

  const [unifiedPreview, setUnifiedPreview] = useState<string>('Đang tổng hợp...');

  useEffect(() => {
    if (payloadLog.length > 0) {
       mapHealthKitBatchToUnifiedIngestPayloadV1([payloadLog[0]])
         .then(res => setUnifiedPreview(JSON.stringify(res.envelope, null, 2)))
         .catch(e => setUnifiedPreview(JSON.stringify(payloadLog[0], null, 2) + `\n\n// Lỗi biên dịch Envelope: ${e.message}`));
    } else {
       setUnifiedPreview('N/A');
    }
  }, [payloadLog]);

  const availableMetricTypes = useMemo(
    () => Array.from(new Set(payloadLog.map((p) => p.metric_type))),
    [payloadLog]
  );

  const mostRecentMetricType = payloadLog[0]?.metric_type ?? '';

  useEffect(() => {
    if (availableMetricTypes.length === 0) {
      setSelectedMetricType('');
      return;
    }
    const hasSelectedMetric = availableMetricTypes.some((metric) => metric === selectedMetricType);
    if (!selectedMetricType || !hasSelectedMetric) {
      setSelectedMetricType(availableMetricTypes.includes(mostRecentMetricType) ? mostRecentMetricType : availableMetricTypes[0]);
    }
  }, [availableMetricTypes, selectedMetricType, mostRecentMetricType]);

  const chartPoints = useMemo(() => {
      const points = payloadLog
        .filter((p) => p.metric_type === selectedMetricType && typeof p.payload.value === 'number')
        .slice(0, 120)
        .reverse()
        .map((p) => ({ x: p.timestamp, y: p.payload.value as number }));
        
      if (points.length === 1) {
          points.unshift({ x: points[0].x - 1000, y: points[0].y });
      }
      
      return points;
    }, [payloadLog, selectedMetricType]
  );
  
  const lastUpdatedAt = chartPoints.length > 0 ? chartPoints[chartPoints.length - 1].x : null;
  const packetCount = payloadLog.length;
  const latestMetric = [...payloadLog].find((p) => p.metric_type === selectedMetricType);
  const realtimeValue = typeof latestMetric?.payload.value === 'number' ? latestMetric.payload.value : null;

  const getDomain = useCallback((data: Array<{ x: number; y: number }>): [number, number] => {
    if (data.length === 0) return [0, 100];
    const values = data.map((p) => p.y);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const padding = (max - min) * 0.1 || 10;
    return [Math.max(0, min - padding), max + padding];
  }, []);

  const yDomain: [number, number] = useMemo(() => getDomain(chartPoints), [chartPoints, getDomain]);

  const isFetching = status === 'fetching';
  
  const isDark = colorScheme === 'dark';
  const ui = useMemo(() => ({
      pageBackground: isDark ? '#0b1220' : '#eef3f9',
      cardBackground: isDark ? 'rgba(30, 41, 59, 0.6)' : '#ffffff',
      cardBorder: isDark ? 'rgba(255, 255, 255, 0.08)' : '#d8e2ee',
      heroBackground: isDark ? 'rgba(76, 5, 25, 0.6)' : '#fae5e6',
      heroBorder: isDark ? 'rgba(136, 19, 55, 0.8)' : '#eab8bf',
      textPrimary: isDark ? '#f8fafc' : '#0f172a',
      textSecondary: isDark ? '#94a3b8' : '#475569',
      monoBackground: isDark ? 'rgba(15, 23, 42, 0.6)' : '#f8fafc',
      divider: isDark ? 'rgba(255, 255, 255, 0.06)' : '#d8e2ee',
  }), [isDark]);

  const flow1State = isAuthorized ? 'DONE' : 'READY';
  const flow3State = isFetching ? 'IN_PROGRESS' : hasStartedSync ? 'DONE' : 'READY';
  const flow4State = isAuthorized ? 'ARMED' : 'READY';

  const handlePullRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    try {
      if (!isAuthorized) {
        await grantPermission();
      } else {
        await fetchLatestData();
      }
    } finally {
      setIsPullRefreshing(false);
    }
  }, [fetchLatestData, grantPermission, isAuthorized]);

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: ui.pageBackground }]}
      contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={isPullRefreshing} onRefresh={handlePullRefresh} />}
      keyboardShouldPersistTaps="handled">
      <View style={[styles.heroCard, { backgroundColor: ui.heroBackground, borderColor: ui.heroBorder }]}>
        <View style={styles.headerRow}>
          <View style={styles.headerInfo}>
            <ThemedText type="title" style={styles.title} darkColor={ui.textPrimary}>
              {tr(language, 'Bảng điều khiển Apple Health', 'Apple Health Dashboard')}
            </ThemedText>
            <ThemedText style={styles.sub} darkColor={ui.textSecondary}>
              {tr(
                language,
                'Khởi động Data Ingest Pipeline: Kéo dữ liệu y tế từ HealthKit xuống, chuẩn hóa và đưa vào kho SQLite trước khi sync.',
                'Start Data Ingest Pipeline: Pull medical data from HealthKit, normalize, and store in SQLite before syncing.'
              )}
            </ThemedText>
          </View>
          <View style={[styles.pill, isFetching ? styles.pillWarn : isAuthorized ? styles.pillOk : styles.pillIdle]}>
            <Text style={styles.pillText} numberOfLines={1}>
               {isFetching ? 'ĐANG LẤY...' : isAuthorized ? 'SẴN SÀNG' : 'CHƯA CẤP QUYỀN'}
            </Text>
          </View>
        </View>
        
        <View style={styles.kpiGrid}>
          <MiniKpi label={tr(language, 'Trạng thái cấp quyền', 'Permission Status')} value={isAuthorized ? 'Cấp quyền' : 'Thiếu'} tone={isAuthorized ? 'ok' : 'idle'} />
          <MiniKpi label={tr(language, 'Mẫu SQLite mới nhất', 'Latest SQLite sample')} value={String(packetCount)} tone={packetCount > 0 ? 'ok' : 'idle'} />
        </View>
      </View>

      <HealthMetricsOverview payloadLog={payloadLog} language={language} />

      <ThemedView style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <ThemedText type="defaultSemiBold" style={styles.sectionHeader} darkColor={ui.textPrimary}>
          {tr(language, 'Ảnh chụp hiện tại', 'Current snapshot')}
        </ThemedText>
        <Row label={tr(language, 'Trạng thái truy xuất', 'Fetch Status')} value={status} />
        <Row label="SQLite State" value={sqliteState} />
        <Row label={tr(language, 'Quyền iOS', 'iOS Authorization')} value={isAuthorized ? 'Đã cho phép' : 'Chưa rõ / Từ chối'} />
        <Row label={tr(language, 'Gói đã nhận trong phiên', 'Packets in session')} value={String(packetCount)} />
        <Row label={tr(language, 'Biểu đồ cập nhật', 'Chart updated')} value={formatAgo(lastUpdatedAt, language)} />
      </ThemedView>

      {!!errorMessage && (
        <ThemedView style={styles.errorBox} lightColor="#ffebee" darkColor="#ffebee">
          <ThemedText style={styles.errorText}>{errorMessage}</ThemedText>
        </ThemedView>
      )}

      <ThemedView style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <ThemedText type="defaultSemiBold" style={styles.sectionHeader} darkColor={ui.textPrimary}>
          {tr(language, 'Điều khiển', 'Controls')}
        </ThemedText>
        <View style={styles.actions}>
          {!isAuthorized && (
            <Pressable
              onPress={grantPermission}
              disabled={isFetching}
              style={({ pressed }) => [styles.btnPrimary, { backgroundColor: '#e11d48' }, isFetching && styles.btnDisabled, pressed && !isFetching && styles.btnPressed]}>
              <View style={styles.btnRow}>
                {isFetching && <ActivityIndicator color="#fff" />}
                <Text style={styles.btnPrimaryText}>{tr(language, 'Yêu cầu quyền truy cập', 'Request Access Permission')}</Text>
              </View>
            </Pressable>
          )}

          {isAuthorized && (
            <View style={{ gap: 10 }}>
              <Pressable
                onPress={() => fetchLatestData()}
                disabled={isFetching}
                style={({ pressed }) => [styles.btnPrimary, { backgroundColor: '#be123c' }, isFetching && styles.btnDisabled, pressed && !isFetching && styles.btnPressed]}>
                <View style={styles.btnRow}>
                  {isFetching && <ActivityIndicator color="#fff" />}
                  <Text style={styles.btnPrimaryText}>{tr(language, 'Cập nhật & Đồng bộ API', 'Fetch & Sync to API NOW')}</Text>
                </View>
              </Pressable>
              
              <Pressable
                onPress={() => Linking.openURL('App-prefs:HEALTH').catch(() => Linking.openSettings())}
                style={({ pressed }) => [styles.btnSecondary, pressed && styles.btnPressed]}>
                <Text style={styles.btnSecondaryText}>{tr(language, 'Hủy cấp quyền (Mở Cài Đặt)', 'Revoke Permissions (Settings)')}</Text>
              </Pressable>
              
              <Pressable
                onPress={clearMemory}
                style={({ pressed }) => [styles.btnSecondary, { borderColor: '#f59e0b' }, pressed && styles.btnPressed]}>
                <Text style={[styles.btnSecondaryText, { color: '#f59e0b' }]}>{tr(language, 'Xóa Cache & Lịch Sử (Làm mới)', 'Clear Cache & History (Reset)')}</Text>
              </Pressable>
            </View>
          )}
        </View>
      </ThemedView>

      <ThemedView style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <ThemedText type="defaultSemiBold" style={styles.sectionHeader} darkColor={ui.textPrimary}>
          {tr(language, 'Luồng Apple HealthKit', 'Apple HealthKit Flow')}
        </ThemedText>
        <FlowStepCard
          language={language}
          step={tr(language, 'Bước 1', 'Step 1')}
          title={tr(language, 'Cấp Quyền Read', 'Read Permission')}
          state={flow1State}
          detail={tr(language, 'Giấy phép từ ứng dụng Health để đọc các chỉ số cơ thể đa dạng.', 'License from Health app to read diverse body metrics.')}
        />
        <FlowStepCard
          language={language}
          step={tr(language, 'Bước 2', 'Step 2')}
          title={tr(language, 'Thu thập & Khớp Map', 'Collect & Map')}
          state={flow3State}
          detail={tr(language, 'Truy xuất mốc dữ liệu gần nhất và sử dụng UniversalAdapter để biến chúng thành BoraclePayload hợp lệ theo chuẩn V1.', 'Collect the latest data point and use UniversalAdapter to format it as a valid BoraclePayload V1.')}
        />
        <FlowStepCard
          language={language}
          step={tr(language, 'Bước 3', 'Step 3')}
          title={tr(language, 'Đồng bộ Nền & Background D.', 'Background Sync & D.')}
          state={flow4State}
          detail={tr(language, 'Hỗ trợ Background Delivery tự động. Quản lý trạng thái bằng SyncManager, chia từng đợt Batch đẩy thẳng lên server không bị giật.', 'Supports Automatic Background Delivery. Managed completely by SyncManager for batch ingestion without jitter.')}
        />
      </ThemedView>

      {availableMetricTypes.length > 0 && (
        <View style={styles.metricSelectorWrap}>
          {availableMetricTypes.map((type) => (
            <Pressable
              key={type}
              onPress={() => setSelectedMetricType(type)}
              style={[styles.metricSelectorButton, selectedMetricType === type && styles.metricSelectorButtonActive]}>
              <Text style={[styles.metricSelectorButtonText, selectedMetricType === type && styles.metricSelectorButtonTextActive]}>
                {type}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      <ThemedText type="subtitle" style={styles.sectionTitle} darkColor={ui.textPrimary}>
        {tr(language, 'Biểu đồ (Từng lần lấy)', 'Snapshot Charts')}
      </ThemedText>
      {chartPoints.length > 0 ? (
        <View style={styles.chartWrap}>
          <CartesianChart data={chartPoints} xKey="x" yKeys={['y']} domain={{ y: yDomain }}>
            {({ points }) => <Line points={points.y} color="#be123c" strokeWidth={2} />}
          </CartesianChart>
        </View>
      ) : (
        <ThemedText darkColor={ui.textSecondary} style={{ marginVertical: 20, textAlign: 'center' }}>
          {tr(language, 'Không có dữ liệu cho biểu đồ này.', 'No data for this chart.')}
        </ThemedText>
      )}

      <ThemedText type="subtitle" style={styles.sectionTitle} darkColor={ui.textPrimary}>
        {tr(language, 'Unified Ingest Payload (V1 Contract)', 'Unified Ingest Payload (V1 Contract)')}
      </ThemedText>
      {payloadLog.length > 0 ? (
        <ThemedView style={[styles.monoCard, { backgroundColor: ui.monoBackground, borderColor: ui.divider }]}>
          <ThemedText style={styles.monoLabel} darkColor={ui.textSecondary}>{tr(language, 'Envelope Preview (Gửi lêm Backend)', 'Envelope Preview (API Outbound)')}</ThemedText>
          <Text selectable style={[styles.monoSmall, { color: ui.textPrimary }]}>
            {unifiedPreview}
          </Text>
        </ThemedView>
      ) : (
        <ThemedText darkColor={ui.textSecondary}>{tr(language, 'Chưa có payload nào. Bấm Cập nhật để chạy luồng.', 'No payload yet. Tap Fetch to run the flow.')}</ThemedText>
      )}

      <ThemedText type="subtitle" style={styles.sectionTitle} darkColor={ui.textPrimary}>
        {tr(language, 'Nhật ký Payload gần đây', 'Recent payload log')} ({payloadLog.length})
      </ThemedText>
      {payloadLog.length === 0 ? (
        <ThemedText darkColor={ui.textSecondary}>—</ThemedText>
      ) : (
        payloadLog.slice(0, 15).map((p, i) => (
          <ThemedView key={`${p.timestamp}-${i}`} style={[styles.logRow, { borderColor: ui.divider }]} lightColor={ui.cardBackground} darkColor={ui.cardBackground}>
            <Text style={[styles.logTime, { color: ui.textSecondary }]}>{formatTime(p.timestamp, language)}</Text>
            <Text style={[styles.logMain, { color: ui.textPrimary }]}>
              {p.metric_type} · {String(p.payload.value)} {p.unit}
            </Text>
            <Text selectable numberOfLines={1} style={[styles.logHex, { color: ui.textSecondary }]}>
               {JSON.stringify(p.payload.secondary_values)}
            </Text>
          </ThemedView>
        ))
      )}
      
      {syncLog.length > 0 && (
         <>
          <ThemedText type="subtitle" style={styles.sectionTitle} darkColor={ui.textPrimary}>
            {tr(language, 'Nhật ký API / Trạng thái', 'Pipeline Logs')}
          </ThemedText>
          {syncLog.slice(0, 10).map((entry) => (
             <ThemedView key={entry.id} style={[styles.logRow, { borderColor: ui.divider }]} lightColor={ui.cardBackground} darkColor={ui.cardBackground}>
                <Text style={[styles.logTime, { color: ui.textSecondary }]}>{formatTime(entry.timestamp, language)}</Text>
                <Text style={[styles.logMain, { color: ui.textPrimary }]}>{entry.message}</Text>
             </ThemedView>
          ))}
         </>
      )}
      
      <View style={{height: 40}} />
    </ScrollView>
  );
}

// ---- Health Metrics Advanced UI Grid ----

const ALL_SUPPORTED_METRICS = [
  'HEART_RATE', 'RESTING_HEART_RATE', 'WALKING_HEART_RATE_AVERAGE', 'HEART_RATE_VARIABILITY_SDNN',
  'BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC', 'BLOOD_GLUCOSE', 'SPO2', 'TEMPERATURE',
  'ACTIVE_ENERGY_BURNED', 'BASAL_ENERGY_BURNED', 'RESPIRATION_RATE', 'WEIGHT', 'LEAN_BODY_MASS',
  'BODY_FAT_PERCENTAGE', 'BODY_MASS_INDEX', 'STEP_COUNT', 'DISTANCE_WALKING_RUNNING',
  'DISTANCE_CYCLING', 'FLIGHTS_CLIMBED', 'HEIGHT', 'EXERCISE_TIME', 'STAND_TIME'
];

function HealthMetricsOverview({ payloadLog, language }: { payloadLog: BoraclePayload[], language: Language }) {
  const latestMetricsMap = useMemo(() => {
     const map = new Map<string, BoraclePayload>();
     for (const p of payloadLog) {
         if (!map.has(p.metric_type)) {
             map.set(p.metric_type, p);
         }
     }
     return map;
  }, [payloadLog]);

  return (
    <View style={{ marginBottom: 6 }}>
      <ThemedText type="defaultSemiBold" style={{ fontSize: 16, marginBottom: 12, marginLeft: 2 }} darkColor="#0f172a">
        {tr(language, 'Tổng quan các chỉ số (Realtime)', 'Latest Realtime Metrics')}
      </ThemedText>
      <View style={styles.metricGridContainer}>
         {ALL_SUPPORTED_METRICS.map(mType => <MetricCard key={mType} metricType={mType} metric={latestMetricsMap.get(mType)} language={language} />)}
      </View>
    </View>
  );
}

function MetricCard({ metricType, metric, language }: { metricType: string, metric?: BoraclePayload, language: Language }) {
  const meta = getMetricMetadata(metricType);
  const valStr = metric && typeof metric.payload.value === 'number' && !Number.isInteger(metric.payload.value) 
       ? metric.payload.value.toFixed(1)
       : metric?.payload.value !== undefined ? String(metric.payload.value) : '--';
  const unitStr = metric?.unit || '';

  const isDark = useColorScheme() === 'dark';
  const bg = isDark ? meta.iconColor + '20' : meta.bg;
  const border = isDark ? meta.iconColor + '40' : meta.border;
  const text = isDark ? '#f8fafc' : meta.text;

  return (
    <View style={[styles.miniMetricCard, { backgroundColor: bg, borderColor: border }]}>
       <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
         <View style={[styles.miniMetricIcon, { backgroundColor: meta.iconBg }]}>
            <MaterialIcons name={meta.icon as any} size={18} color={meta.iconColor} />
         </View>
         {metric && <Text style={{ fontSize: 10, opacity: 0.6, color: text, fontWeight: '500' }}>{formatTime(metric.timestamp, language)}</Text>}
       </View>
       <View style={{ marginTop: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
             <Text style={[{ fontSize: 24, fontWeight: '800', color: text }]}>{valStr}</Text>
             {!!unitStr && <Text style={[{ fontSize: 13, fontWeight: '600', color: text, opacity: 0.7 }]}>{unitStr}</Text>}
          </View>
          <Text style={[{ fontSize: 12, fontWeight: '600', color: text, opacity: 0.7, marginTop: 2 }]}>
             {tr(language, meta.vi, meta.en)}
          </Text>
       </View>
    </View>
  );
}

function getMetricMetadata(metricType: string) {
  const dict: Record<string, { vi: string; en: string; icon: string; bg: string; border: string; text: string; iconBg: string; iconColor: string }> = {
    HEART_RATE: { vi: 'Nhịp tim', en: 'Heart Rate', icon: 'favorite', bg: '#ffe4e6', border: '#fda4af', text: '#9f1239', iconBg: '#fecdd3', iconColor: '#e11d48' },
    RESTING_HEART_RATE: { vi: 'Nhịp tim nghỉ', en: 'Resting Heart Rate', icon: 'favorite-border', bg: '#ffe4e6', border: '#fda4af', text: '#9f1239', iconBg: '#fecdd3', iconColor: '#e11d48' },
    WALKING_HEART_RATE_AVERAGE: { vi: 'Nhịp tim đi bộ (TB)', en: 'Walking HR Avg', icon: 'directions-walk', bg: '#ffe4e6', border: '#fda4af', text: '#9f1239', iconBg: '#fecdd3', iconColor: '#e11d48' },
    HEART_RATE_VARIABILITY_SDNN: { vi: 'Biến thiên nhịp tim', en: 'HR Variability', icon: 'timeline', bg: '#ffe4e6', border: '#fda4af', text: '#9f1239', iconBg: '#fecdd3', iconColor: '#e11d48' },
    BLOOD_PRESSURE_SYSTOLIC: { vi: 'HA Tâm thu', en: 'Systolic BP', icon: 'water-drop', bg: '#e0e7ff', border: '#a5b4fc', text: '#3730a3', iconBg: '#c7d2fe', iconColor: '#4f46e5' },
    BLOOD_PRESSURE_DIASTOLIC: { vi: 'HA Tâm trương', en: 'Diastolic BP', icon: 'water-drop', bg: '#e0e7ff', border: '#a5b4fc', text: '#3730a3', iconBg: '#c7d2fe', iconColor: '#4f46e5' },
    BLOOD_GLUCOSE: { vi: 'Đường huyết', en: 'Blood Glucose', icon: 'opacity', bg: '#e0e7ff', border: '#a5b4fc', text: '#3730a3', iconBg: '#c7d2fe', iconColor: '#4f46e5' },
    SPO2: { vi: 'SpO2 (Ô-xy máu)', en: 'Blood Oxygen', icon: 'air', bg: '#e0f2fe', border: '#7dd3fc', text: '#075985', iconBg: '#bae6fd', iconColor: '#0284c7' },
    TEMPERATURE: { vi: 'Nhiệt độ cơ thể', en: 'Body Temp', icon: 'thermostat', bg: '#ffedd5', border: '#fdba74', text: '#9a3412', iconBg: '#fed7aa', iconColor: '#ea580c' },
    ACTIVE_ENERGY_BURNED: { vi: 'Kcal Tiêu hao', en: 'Active Energy', icon: 'local-fire-department', bg: '#ffedd5', border: '#fdba74', text: '#9a3412', iconBg: '#fed7aa', iconColor: '#ea580c' },
    BASAL_ENERGY_BURNED: { vi: 'Kcal Cơ bản', en: 'Basal Energy', icon: 'fireplace', bg: '#ffedd5', border: '#fdba74', text: '#9a3412', iconBg: '#fed7aa', iconColor: '#ea580c' },
    RESPIRATION_RATE: { vi: 'Nhịp thở', en: 'Respiratory Rate', icon: 'waves', bg: '#ccfbf1', border: '#5eead4', text: '#115e59', iconBg: '#99f6e4', iconColor: '#0d9488' },
    WEIGHT: { vi: 'Cân nặng', en: 'Weight', icon: 'monitor-weight', bg: '#dcfce7', border: '#86efac', text: '#166534', iconBg: '#bbf7d0', iconColor: '#16a34a' },
    LEAN_BODY_MASS: { vi: 'Khối lượng nạc', en: 'Lean Mass', icon: 'fitness-center', bg: '#dcfce7', border: '#86efac', text: '#166534', iconBg: '#bbf7d0', iconColor: '#16a34a' },
    BODY_FAT_PERCENTAGE: { vi: 'Tỉ lệ Mỡ cơ thể', en: 'Body Fat %', icon: 'pie-chart', bg: '#dcfce7', border: '#86efac', text: '#166534', iconBg: '#bbf7d0', iconColor: '#16a34a' },
    BODY_MASS_INDEX: { vi: 'Chỉ số BMI', en: 'BMI', icon: 'accessibility-new', bg: '#dcfce7', border: '#86efac', text: '#166534', iconBg: '#bbf7d0', iconColor: '#16a34a' },
    STEP_COUNT: { vi: 'Bước chân', en: 'Steps', icon: 'directions-walk', bg: '#f4f4f5', border: '#d4d4d8', text: '#27272a', iconBg: '#e4e4e7', iconColor: '#52525b' },
    DISTANCE_WALKING_RUNNING: { vi: 'Quãng đường (Đi bộ)', en: 'Walking Distance', icon: 'map', bg: '#f3e8ff', border: '#d8b4fe', text: '#5b21b6', iconBg: '#e9d5ff', iconColor: '#9333ea' },
    DISTANCE_CYCLING: { vi: 'Quãng đường (Đạp xe)', en: 'Cycling Distance', icon: 'pedal-bike', bg: '#f3e8ff', border: '#d8b4fe', text: '#5b21b6', iconBg: '#e9d5ff', iconColor: '#9333ea' },
    FLIGHTS_CLIMBED: { vi: 'Số tầng đã leo', en: 'Flights Climbed', icon: 'stairs', bg: '#f3e8ff', border: '#d8b4fe', text: '#5b21b6', iconBg: '#e9d5ff', iconColor: '#9333ea' },
    HEIGHT: { vi: 'Chiều cao', en: 'Height', icon: 'height', bg: '#f4f4f5', border: '#d4d4d8', text: '#27272a', iconBg: '#e4e4e7', iconColor: '#52525b' },
    EXERCISE_TIME: { vi: 'Thời gian tập (Phút)', en: 'Exercise Time', icon: 'timer', bg: '#fef9c3', border: '#fde047', text: '#854d0e', iconBg: '#fef08a', iconColor: '#ca8a04' },
    STAND_TIME: { vi: 'Thời gian đứng (Phút)', en: 'Stand Time', icon: 'accessibility', bg: '#fef9c3', border: '#fde047', text: '#854d0e', iconBg: '#fef08a', iconColor: '#ca8a04' },
  };

  return dict[metricType] || {
     vi: metricType.replace(/_/g, ' '), en: metricType.replace(/_/g, ' '), icon: 'health-and-safety', bg: '#f1f5f9', border: '#cbd5e1', text: '#334155', iconBg: '#e2e8f0', iconColor: '#64748b'
  };
}


// ---- Shared Render Components ----

function Row({ label, value }: { label: string; value: string }) {
  const isDark = useColorScheme() === 'dark';
  const color1 = isDark ? '#94a3b8' : '#475569';
  const color2 = isDark ? '#f8fafc' : '#0f172a';
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: color1 }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: color2 }]}>{value}</Text>
    </View>
  );
}

function MiniKpi({ label, value, tone }: { label: string; value: string; tone: 'ok' | 'warn' | 'idle' }) {
  const isDark = useColorScheme() === 'dark';
  const text1 = isDark ? '#cbd5e1' : '#475569';
  const text2 = isDark ? '#ffffff' : '#0f172a';
  return (
    <View style={[styles.kpiItem, { backgroundColor: isDark ? 'rgba(30,30,40,0.6)' : 'rgba(255,255,255,0.65)' }]}>
      <View style={[styles.kpiDot, tone === 'ok' ? styles.dotOk : tone === 'warn' ? styles.dotWarn : styles.dotIdle]} />
      <Text style={[styles.kpiLabel, { color: text1 }]}>{label}</Text>
      <Text style={[styles.kpiValue, { color: text2 }]}>{value}</Text>
    </View>
  );
}

function FlowStepCard({ language, step, title, state, detail }: { language: Language; step: string; title: string; state: 'DONE' | 'IN_PROGRESS' | 'READY' | 'ARMED'; detail: string; }) {
  const isDark = useColorScheme() === 'dark';
  const textPrimary = isDark ? '#f8fafc' : '#0f172a';
  const textSecondary = isDark ? '#94a3b8' : '#475569';
  const borderCol = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(120,120,120,0.35)';
  const stateLabel =
    state === 'DONE'
      ? tr(language, 'Hoàn tất', 'Done')
      : state === 'IN_PROGRESS'
        ? tr(language, 'Đang thực hiện', 'In progress')
        : state === 'ARMED'
          ? tr(language, 'Sẵn lòng', 'Armed')
          : tr(language, 'Chờ', 'Ready');
  return (
    <View style={[styles.flowItem, { borderColor: borderCol }]}>
      <View style={styles.flowTop}>
        <Text style={styles.flowStep}>{step}</Text>
        <Text style={[styles.flowTitle, { color: textPrimary }]}>{title}</Text>
        <View style={[
          styles.flowStatePill,
          state === 'DONE' ? styles.pillOk : state === 'IN_PROGRESS' ? styles.pillWarn : state === 'ARMED' ? styles.pillInfo : styles.pillIdle,
        ]}>
          <Text style={styles.pillText}>{stateLabel}</Text>
        </View>
      </View>
      <Text style={[styles.flowDetail, { color: textSecondary }]}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 40, gap: 10 },
  heroCard: {
    borderRadius: 18,
    padding: 16,
    gap: 14,
    backgroundColor: 'rgba(190, 18, 60, 0.1)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(190, 18, 60, 0.35)',
  },
  title: { marginBottom: 6, fontSize: 30, lineHeight: 32 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  headerInfo: { flex: 1, minWidth: 0, paddingRight: 6 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    maxWidth: 128,
    alignSelf: 'flex-start',
    flexShrink: 1,
  },
  pillText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4, color: '#fff', textAlign: 'center' },
  pillOk: { backgroundColor: '#be123c' },
  pillWarn: { backgroundColor: '#f59e0b' },
  pillInfo: { backgroundColor: '#0f766e' },
  pillIdle: { backgroundColor: '#6b7280' },
  sub: { opacity: 0.9, marginBottom: 0, fontSize: 13, lineHeight: 20, maxWidth: 280 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiItem: {
    width: '48%',
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.65)',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(120,120,120,0.25)',
    gap: 2,
  },
  kpiDot: { width: 8, height: 8, borderRadius: 99, marginBottom: 2 },
  dotOk: { backgroundColor: '#be123c' },
  dotWarn: { backgroundColor: '#b26a00' },
  dotIdle: { backgroundColor: '#6b7280' },
  kpiLabel: { fontSize: 11, opacity: 0.75, fontWeight: '600' },
  kpiValue: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  card: {
    borderRadius: 14,
    padding: 14,
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(120,120,120,0.35)',
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  rowLabel: { flex: 1, opacity: 0.8, fontSize: 13 },
  rowValue: { flex: 1, textAlign: 'right', fontWeight: '600', fontSize: 13 },
  errorBox: { padding: 10, borderRadius: 10, backgroundColor: '#ffebee' },
  errorText: { color: '#b00020' },
  sectionHeader: { fontSize: 13, opacity: 0.85 },
  flowItem: {
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(120,120,120,0.35)',
    gap: 6,
  },
  flowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flowStep: { fontSize: 12, fontWeight: '800', color: '#be123c', width: 56 },
  flowTitle: { flex: 1, fontSize: 13, fontWeight: '700' },
  flowStatePill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  flowDetail: { fontSize: 12, opacity: 0.82, lineHeight: 18 },
  metricSelectorWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  metricSelectorButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#f0f0f0',
    borderWidth: 1,
    borderColor: '#d0d0d0',
  },
  metricSelectorButtonActive: {
    backgroundColor: '#be123c',
    borderColor: '#be123c',
  },
  metricSelectorButtonText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#333',
  },
  metricSelectorButtonTextActive: {
    color: '#fff',
    fontWeight: '700',
  },
  actions: { gap: 10, marginTop: 8 },
  btnPrimary: {
    backgroundColor: '#be123c',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDisabled: { opacity: 0.55 },
  btnPressed: { opacity: 0.88 },
  btnRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  btnPrimaryText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  btnSecondary: {
    borderWidth: 1,
    borderColor: 'rgba(190, 18, 60, 0.7)',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
  },
  btnSecondaryText: { color: '#be123c', fontWeight: '700', fontSize: 15 },
  sectionTitle: { marginTop: 12, marginBottom: 4 },
  chartWrap: { height: 220, marginVertical: 8 },
  monoCard: { borderRadius: 12, padding: 12, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: '#ccc' },
  monoLabel: { fontSize: 12, opacity: 0.75, fontWeight: '600' },
  monoSmall: { fontSize: 11, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  logRow: { paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#ccc', gap: 4 },
  logTime: { fontSize: 11, opacity: 0.7 },
  logMain: { fontSize: 13, fontWeight: '600' },
  logHex: { fontSize: 10, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), opacity: 0.85 },
  metricGridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  miniMetricCard: {
    width: '48%',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
  },
  miniMetricIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  }
});
