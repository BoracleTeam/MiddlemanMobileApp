import React, { useMemo, useState, useCallback, useEffect } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CartesianChart, Line } from 'victory-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useBleEdgeStream } from '@/domains/ble/hooks/useBleEdgeStream';
import {
  CAPABILITY_TAGS,
  getCapabilityTagsForDevice,
  getPrimaryCapabilityTagForDevice,
  normalizeUuid,
  UUID,
} from '@/domains/ble/adapters/GattRegistry';
import { useColorScheme } from '@/hooks/use-color-scheme';

function formatAgo(ts: number | null) {
  if (!ts) return '-';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  return `${s}s trước`;
}

function formatTime(ts: number) {
  try {
    return new Date(ts).toLocaleTimeString();
  } catch {
    return String(ts);
  }
}

function translateCapabilityDescription(description: string) {
  const normalized = description.trim().toLowerCase();

  const dictionary: Record<string, string> = {
    'device information service for device model/manufacturer/firmware metadata.':
      'Device Information service cho metadata model/nhà sản xuất/firmware của thiết bị.',
    'battery level and battery state notifications.':
      'Theo dõi mức pin và trạng thái pin qua notification.',
    'heart rate measurement and rr-interval stream.':
      'Đo nhịp tim và luồng RR-interval.',
    'blood pressure measurement including cuffless/cuff-based payload variants.':
      'Đo huyết áp, gồm cả biến thể payload cuffless/cuff-based.',
    'temperature measurement in celsius/fahrenheit with timestamp context.':
      'Đo nhiệt độ theo Celsius/Fahrenheit kèm ngữ cảnh timestamp.',
    'spo2 and pulse oximetry continuous/spot checks.':
      'Đo SpO2 và pulse oximetry theo chế độ liên tục hoặc spot check.',
    'running speed/cadence for gait analytics.':
      'Running speed/cadence phục vụ phân tích dáng chạy.',
    'cycling speed/cadence for bike sensors.':
      'Cycling speed/cadence cho cảm biến xe đạp.',
    'cycling power meter metrics (instantaneous/accumulated).':
      'Metric power meter xe đạp (tức thời/tích lũy).',
    'fitness machine data for treadmill/bike/rower classes.':
      'Dữ liệu fitness machine cho treadmill/bike/rower.',
  };

  return dictionary[normalized] ?? description;
}

type DeviceKind = {
  label: string;
  purpose: string;
};

const SUPPORTED_DEVICE_TYPES: DeviceKind[] = [
  {
    label: 'Cảm biến nhịp tim',
    purpose: 'Theo dõi nhịp tim thời gian thực (ưu tiên Polar H10/H9 và các thiết bị có Heart Rate service).',
  },
  {
    label: 'Máy đo huyết áp',
    purpose: 'Đo huyết áp lâm sàng qua BLE (systolic/diastolic/MAP).',
  },
  {
    label: 'Máy đo SpO2',
    purpose: 'Đo độ bão hòa oxy trong máu (SpO2) với thiết bị BLE tương thích.',
  },
  {
    label: 'Nhiệt kế',
    purpose: 'Thu thập nhiệt độ qua BLE (cơ thể/môi trường tùy model thiết bị).',
  },
  {
    label: 'Cân nặng / Thành phần cơ thể',
    purpose: 'Cân nặng, thành phần cơ thể, % mỡ, % nước và các chỉ số liên quan.',
  },
  {
    label: 'Thiết bị đường huyết / CGM',
    purpose: 'Thiết bị đo đường huyết đầu ngón tay hoặc glucose liên tục.',
  },
  {
    label: 'Cảm biến đạp xe / Power Meter',
    purpose: 'Cảm biến cadence, speed, power cho xe đạp.',
  },
  {
    label: 'Máy tập thể dục',
    purpose: 'Treadmill, bike, rower, cross trainer và máy tập có FTMS.',
  },
  {
    label: 'Thiết bị đeo thông minh',
    purpose: 'Đồng hồ/vòng đeo tổng hợp metric sức khỏe và vận động.',
  },
  {
    label: 'Thiết bị hồ sơ người dùng / cảnh báo',
    purpose: 'Thiết bị mang user data, alert notification hoặc profile broadcast.',
  },
  {
    label: 'Thiết bị ghi log / Telemedicine',
    purpose: 'Thiết bị ghi log dài hạn hoặc truyền dữ liệu y tế qua BLE.',
  },
  {
    label: 'Thiết bị Polar PMD',
    purpose: 'Thiết bị Polar proprietary PMD cho ECG/ACC raw stream.',
  },
  {
    label: 'Thiết bị GATT tổng quát',
    purpose: 'Thiết bị BLE tổng quát có service chuẩn để app có thể mapping/decode.',
  },
];

const CAPABILITY_GROUP_ORDER = [
  'System / Security',
  'Basic Vitals / Body Metrics',
  'Clinical / Drug Delivery',
  'Sports / Fitness Machines',
  'Profiles / Alerts',
  'Logging / Telemedicine',
  'Vendor / Polar',
];

function detectDeviceKind(device: { name: string | null; localName: string | null; serviceUUIDs: string[] }): DeviceKind {
  const name = `${device.name ?? ''} ${device.localName ?? ''}`.toLowerCase();
  const uuids = new Set((device.serviceUUIDs ?? []).map((u) => normalizeUuid(u)));
  const has = (uuid: string) => uuids.has(normalizeUuid(uuid));

  if (name.includes('polar h10') || name.includes('polar h9') || has(UUID.HEART_RATE)) {
    return {
      label: 'Cảm biến nhịp tim',
      purpose: 'Theo dõi nhịp tim thời gian thực cho tập luyện/sức khỏe',
    };
  }
  if (name.includes('polar') || has(UUID.POLAR_PMD_SERVICE)) {
    return {
      label: 'Thiết bị Polar PMD',
      purpose: 'Thiết bị Polar proprietary PMD cho ECG/ACC raw stream',
    };
  }
  if (name.includes('blood pressure') || name.includes('bp') || has(UUID.BLOOD_PRESSURE)) {
    return {
      label: 'Máy đo huyết áp',
      purpose: 'Đo huyết áp lâm sàng qua BLE',
    };
  }
  if (name.includes('oximeter') || name.includes('spo2')) {
    return {
      label: 'Máy đo SpO2',
      purpose: 'Theo dõi độ bão hòa oxy trong máu (SpO2)',
    };
  }
  if (name.includes('thermometer') || name.includes('temp')) {
    return {
      label: 'Nhiệt kế',
      purpose: 'Đo nhiệt độ cơ thể/môi trường qua BLE',
    };
  }
  if (name.includes('glucose') || name.includes('cgm') || has(UUID.BLOOD_GLUCOSE) || has(UUID.CONTINUOUS_GLUCOSE_MONITORING)) {
    return {
      label: 'Thiết bị đường huyết / CGM',
      purpose: 'Đo đường huyết đầu ngón tay hoặc glucose liên tục',
    };
  }
  if (
    name.includes('power meter') ||
    name.includes('cadence') ||
    name.includes('rsc') ||
    name.includes('csc') ||
    has(UUID.CYCLING_POWER) ||
    has(UUID.CYCLING_SPEED_CADENCE) ||
    has(UUID.RUNNING_SPEED_CADENCE) ||
    has(UUID.INDOOR_CYCLING_SPEED_CADENCE)
  ) {
    return {
      label: 'Cảm biến đạp xe / Power Meter',
      purpose: 'Cảm biến cadence, speed, power cho xe đạp',
    };
  }
  if (
    name.includes('bike') ||
    name.includes('trainer') ||
    name.includes('treadmill') ||
    name.includes('rower') ||
    name.includes('ftms') ||
    has(UUID.FITNESS_MACHINE)
  ) {
    return {
      label: 'Máy tập thể dục',
      purpose: 'Treadmill, bike, rower, cross trainer và máy tập có FTMS',
    };
  }
  if (name.includes('watch') || name.includes('fitbit') || name.includes('garmin')) {
    return {
      label: 'Thiết bị đeo thông minh',
      purpose: 'Thiết bị đeo tay tổng hợp metric sức khỏe/vận động',
    };
  }
  if (name.includes('alert') || name.includes('profile') || has(UUID.USER_DATA) || has(UUID.ALERT_NOTIFICATION) || has(UUID.USER_DATA_ADVERTISING)) {
    return {
      label: 'Thiết bị hồ sơ người dùng / cảnh báo',
      purpose: 'Thiết bị mang user data, alert notification hoặc profile broadcast',
    };
  }
  if (name.includes('logger') || name.includes('telemedicine') || name.includes('sensor bundle') || has(UUID.TEMPERATURE_LOGGER) || has(UUID.GENERIC_HEALTH_SENSOR) || has(UUID.HTTP_PROXY) || has(UUID.HTTP_PROXY_LEGACY)) {
    return {
      label: 'Thiết bị ghi log / Telemedicine',
      purpose: 'Thiết bị ghi log dài hạn hoặc truyền dữ liệu y tế qua BLE',
    };
  }
  if (name.includes('composition') || name.includes('weight') || name.includes('scale') || has(UUID.WEIGHT_SCALE) || has(UUID.BODY_COMPOSITION)) {
    return {
      label: 'Cân nặng / Thành phần cơ thể',
      purpose: 'Cân nặng, thành phần cơ thể, % mỡ, % nước và chỉ số liên quan',
    };
  }
  if (has(UUID.BATTERY) || has(UUID.DEVICE_INFORMATION)) {
    return {
      label: 'Thiết bị GATT tổng quát',
      purpose: 'Thiết bị BLE tổng quát có service thông tin/pin',
    };
  }
  return {
    label: 'Thiết bị BLE chưa xác định',
    purpose: 'Chưa đủ thông tin để xác định, cần inspect thêm qua UUID',
  };
}

export default function BleScreen() {
  const colorScheme = useColorScheme();
  const [hasStartedScan, setHasStartedScan] = useState(false);
  const [selectedMetricType, setSelectedMetricType] = useState<string>('');

  const {
    status,
    sqliteState,
    errorMessage,
    bleRadioState,
    scanMode,
    connectedDeviceId,
    scanList,
    payloadLog,
    bufferSize,
    startScan,
    stopScan,
    connectById,
    disconnect,
    clearPayloadLog,
  } = useBleEdgeStream();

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
      const hasRecentMetric =
        mostRecentMetricType.length > 0 &&
        availableMetricTypes.some((metric) => metric === mostRecentMetricType);
      setSelectedMetricType(hasRecentMetric ? mostRecentMetricType : availableMetricTypes[0]);
    }
  }, [availableMetricTypes, selectedMetricType, mostRecentMetricType]);

  const chartPoints = useMemo(
    () =>
      payloadLog
        .filter((p) => p.metric_type === selectedMetricType && typeof p.payload.value === 'number')
        .slice(0, 120)
        .reverse()
        .map((p) => ({ x: p.timestamp, y: p.payload.value as number })),
    [payloadLog, selectedMetricType]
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

  const yDomain: [number, number] = useMemo(
    () => getDomain(chartPoints),
    [chartPoints, getDomain]
  );

  const isListening = status === 'listening';
  const isScanning = status === 'scanning';
  const isConnecting = status === 'connecting';
  const canStartScan = !isListening && !isConnecting;
  const statusPill = isListening ? 'LISTENING' : isConnecting ? 'CONNECTING' : isScanning ? 'SCANNING' : status.toUpperCase();

  const flow1State = isScanning ? 'IN_PROGRESS' : scanList.length > 0 || !!connectedDeviceId ? 'DONE' : 'READY';
  const flow2State = isConnecting ? 'IN_PROGRESS' : !!connectedDeviceId ? 'DONE' : 'READY';
  const flow3State = isListening ? 'IN_PROGRESS' : payloadLog.length > 0 || bufferSize > 0 ? 'DONE' : 'READY';
  const flow4State = isListening || isConnecting ? 'ARMED' : 'READY';
  const ui = useMemo(
    () => ({
      pageBackground: '#eef3f9',
      cardBackground: '#ffffff',
      cardBorder: '#d8e2ee',
      heroBackground: '#e5f2fa',
      heroBorder: '#b8d8ea',
      textPrimary: '#0f172a',
      textSecondary: '#475569',
      monoBackground: '#f8fafc',
      divider: '#d8e2ee',
    }),
    [colorScheme]
  );

  const deviceKinds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of scanList) {
      const kind = detectDeviceKind(d).label;
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([label, count]) => ({ label, count }));
  }, [scanList]);

  const capabilityLegend = useMemo(
    () =>
      CAPABILITY_GROUP_ORDER.flatMap((group) =>
        CAPABILITY_TAGS.filter((tag) => tag.group === group).map((tag) => ({
          ...tag,
          groupCount: CAPABILITY_TAGS.filter((it) => it.group === group).length,
        }))
      ),
    []
  );

  const shouldShowDeviceList = hasStartedScan || isScanning || scanList.length > 0;
  const handleStartScan = () => {
    setHasStartedScan(true);
    startScan();
  };

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: ui.pageBackground }]}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled">
      <View style={[styles.heroCard, { backgroundColor: ui.heroBackground, borderColor: ui.heroBorder }]}>
        <View style={styles.headerRow}>
          <View style={styles.headerInfo}>
            <ThemedText type="title" style={styles.title} darkColor={ui.textPrimary}>
              Bảng điều khiển Bluetooth
            </ThemedText>
            <ThemedText style={styles.sub} darkColor={ui.textSecondary}>
              Ứng dụng hoạt động như thiết bị biên (Edge Device): thu thập dữ liệu thô từ Bluetooth, chuẩn hóa theo chuẩn GATT và gửi đến backend xử lý.
            </ThemedText>
          </View>
          <View style={[styles.pill, isListening ? styles.pillOk : isConnecting || isScanning ? styles.pillWarn : styles.pillIdle]}>
            <Text style={styles.pillText} numberOfLines={1}>
              {statusPill}
            </Text>
          </View>
        </View>
        <View style={styles.kpiGrid}>
          <MiniKpi label="Thiết bị kết nối" value={connectedDeviceId ? '1' : '0'} tone={connectedDeviceId ? 'ok' : 'idle'} />
          <MiniKpi label="Gói dữ liệu" value={String(packetCount)} tone={packetCount > 0 ? 'ok' : 'idle'} />
          <MiniKpi label="Bộ đệm RAM" value={String(bufferSize)} tone={bufferSize > 0 ? 'warn' : 'idle'} />
          <MiniKpi label="Giá trị hiện tại" value={realtimeValue != null ? String(realtimeValue) : '—'} tone={realtimeValue != null ? 'ok' : 'idle'} />
        </View>
      </View>

      <ThemedView style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <ThemedText type="defaultSemiBold" style={styles.sectionHeader} darkColor={ui.textPrimary}>
          Ảnh chụp hiện tại
        </ThemedText>
        <Row label="Trạng thái" value={status} />
        <Row label="SQLite" value={sqliteState} />
        <Row label="BLE Radio" value={bleRadioState} />
        <Row label="Chế độ quét" value={scanMode ?? '—'} />
        <Row label="Thiết bị (ID)" value={connectedDeviceId ?? '—'} />
        <Row label="Gói đã nhận" value={String(packetCount)} />
        <Row label="Bộ đệm (RAM)" value={String(bufferSize)} />
        <Row label="Loại metric (hiện tại)" value={selectedMetricType || '—'} />
        <Row label="Biểu đồ cập nhật" value={formatAgo(lastUpdatedAt)} />
      </ThemedView>

      {!!errorMessage && (
        <ThemedView style={styles.errorBox} lightColor="#ffebee" darkColor="#ffebee">
          <ThemedText style={styles.errorText}>{errorMessage}</ThemedText>
        </ThemedView>
      )}

      <ThemedView style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <ThemedText type="defaultSemiBold" style={styles.sectionHeader} darkColor={ui.textPrimary}>
          Điều khiển
        </ThemedText>
        <View style={styles.actions}>
        {!isListening && (
          <>
            <Pressable
              onPress={handleStartScan}
              disabled={!canStartScan || isScanning}
              style={({ pressed }) => [
                styles.btnPrimary,
                (!canStartScan || isScanning) && styles.btnDisabled,
                pressed && canStartScan && !isScanning && styles.btnPressed,
              ]}>
              {isScanning ? (
                <View style={styles.btnRow}>
                  <ActivityIndicator color="#fff" />
                  <Text style={styles.btnPrimaryText}>Đang quét Bluetooth…</Text>
                </View>
              ) : (
                <Text style={styles.btnPrimaryText}>Quét Bluetooth (20 giây)</Text>
              )}
            </Pressable>
            {isScanning && (
              <Pressable
                onPress={stopScan}
                style={({ pressed }) => [styles.btnSecondary, pressed && styles.btnPressed]}>
                <Text style={styles.btnSecondaryText}>Dừng quét</Text>
              </Pressable>
            )}
          </>
        )}

        {isListening && (
          <Pressable
            onPress={disconnect}
            style={({ pressed }) => [styles.btnSecondary, pressed && styles.btnPressed]}>
            <Text style={styles.btnSecondaryText}>Ngắt kết nối</Text>
          </Pressable>
        )}
        </View>
      </ThemedView>

      <ThemedView style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <ThemedText type="defaultSemiBold" style={styles.sectionHeader} darkColor={ui.textPrimary}>
          Luồng BLE
        </ThemedText>
        <FlowStepCard
          step="Bước 1"
          title="Khám phá"
          state={flow1State}
          detail="Quyền truy cập + Bộ lọc quét theo UUID dịch vụ tiêu chuẩn để giảm thiết bị spam."
        />
        <FlowStepCard
          step="Bước 2"
          title="Kết nối & Ánh xạ"
          state={flow2State}
          detail="Dừng quét → Kết nối → Khám phá dịch vụ/đặc tính → ánh xạ theo Adapter GATT Phổ quát."
        />
        <FlowStepCard
          step="Bước 3"
          title="Data Pipeline"
          state={flow3State}
          detail="Giải mã byte thành payload Boracle, giới hạn UI 500ms, đẩy vào bộ đệm RAM."
        />
        <FlowStepCard
          step="Bước 4"
          title="Đồng bộ & Khôi phục"
          state={flow4State}
          detail="Bắt sự kiện ngắt kết nối và chuẩn bị kết nối lại tự động; worker đồng bộ là bước tách riêng tiếp theo."
        />
      </ThemedView>

      <ThemedView style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <ThemedText type="defaultSemiBold" style={styles.sectionHeader} darkColor={ui.textPrimary}>
          Loại thiết bị được chấp thuận
        </ThemedText>
        <ThemedText style={styles.listHint} darkColor={ui.textSecondary}>
          Danh sách này luôn hiển thị để bạn biết app đang hỗ trợ loại thiết bị nào, kể cả trước khi bấm quét.
        </ThemedText>
        <View style={styles.supportedWrap}>
          {SUPPORTED_DEVICE_TYPES.map((item) => (
            <View key={item.label} style={styles.supportedItem}>
              <Text style={styles.supportedTitle}>{item.label}</Text>
              <Text style={styles.supportedPurpose}>{item.purpose}</Text>
            </View>
          ))}
        </View>
      </ThemedView>

      <ThemedView style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}> 
        <ThemedText type="defaultSemiBold" style={styles.sectionHeader} darkColor={ui.textPrimary}>
          Capability Tags (đầy đủ GATT coverage)
        </ThemedText>
        <ThemedText style={styles.listHint} darkColor={ui.textSecondary}>
          Mỗi tag tương ứng một service đã map. Device nào quảng bá service UUID thì sẽ hiện đúng capability tương ứng.
        </ThemedText>
        <View style={styles.supportedWrap}>
          {capabilityLegend.map((tag) => (
            <View key={tag.id} style={styles.supportedItem}>
              <Text style={styles.supportedTitle}>{tag.group} · {tag.label}</Text>
              <Text style={styles.supportedPurpose}>{translateCapabilityDescription(tag.description)}</Text>
              <Text style={styles.capabilitySignals}>Tín hiệu: {tag.signals.join(', ')}</Text>
            </View>
          ))}
        </View>
      </ThemedView>

      {shouldShowDeviceList ? (
        <>
          <View style={styles.listHeader}>
            <ThemedText type="subtitle" style={styles.sectionTitleFlat} darkColor={ui.textPrimary}>
              Thiết bị quét được ({scanList.length})
            </ThemedText>
          </View>
          {deviceKinds.length > 0 && (
            <View style={styles.kindWrap}>
              {deviceKinds.map((item) => (
                <View key={item.label} style={styles.kindPill}>
                  <Text style={styles.kindPillText}>
                    {item.label}: {item.count}
                  </Text>
                </View>
              ))}
            </View>
          )}
          <ThemedText style={styles.listHint} darkColor={ui.textSecondary}>Bấm một dòng để kết nối và subscribe theo GATT registry.</ThemedText>
          {scanList.length === 0 ? (
            <ThemedText style={styles.emptyList} darkColor={ui.textSecondary}>Chưa có thiết bị. Bấm “Quét Bluetooth”.</ThemedText>
          ) : (
            scanList.map((d) => (
              <BleDeviceRow
                key={d.id}
                device={d}
                isConnected={connectedDeviceId === d.id}
                disabled={isListening || isConnecting}
                onPress={() => connectById(d.id)}
                ui={ui}
              />
            ))
          )}
        </>
      ) : (
        <ThemedView style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
          <ThemedText type="defaultSemiBold" darkColor={ui.textPrimary}>Khám phá thiết bị</ThemedText>
          <ThemedText darkColor={ui.textSecondary}>
            Nhấn “Quét Bluetooth (20 giây)” để bắt đầu tìm thiết bị BLE xung quanh.
          </ThemedText>
        </ThemedView>
      )}

      {availableMetricTypes.length > 0 && (
        <View style={styles.metricSelectorWrap}>
          {availableMetricTypes.map((type) => (
            <Pressable
              key={type}
              onPress={() => setSelectedMetricType(type)}
              style={[
                styles.metricSelectorButton,
                selectedMetricType === type && styles.metricSelectorButtonActive,
              ]}>
              <Text
                style={[
                  styles.metricSelectorButtonText,
                  selectedMetricType === type && styles.metricSelectorButtonTextActive,
                ]}>
                {type}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      <ThemedText type="subtitle" style={styles.sectionTitle} darkColor={ui.textPrimary}>
        Biểu đồ dữ liệu theo thời gian (~5 giây gần nhất)
      </ThemedText>
      {chartPoints.length > 0 ? (
        <View style={styles.chartWrap}>
          <CartesianChart data={chartPoints} xKey="x" yKeys={['y']} domain={{ y: yDomain }}>
            {({ points }) => <Line points={points.y} color="#0a7ea4" strokeWidth={2} />}
          </CartesianChart>
        </View>
      ) : (
        <ThemedText darkColor={ui.textSecondary} style={{ marginVertical: 20, textAlign: 'center' }}>
          Không có dữ liệu cho metric này.
        </ThemedText>
      )}

      <ThemedText type="subtitle" style={styles.sectionTitle} darkColor={ui.textPrimary}>
        Payload Tiêu chuẩn Boracle (thô)
      </ThemedText>
      {payloadLog.length > 0 ? (
        <ThemedView style={[styles.monoCard, { backgroundColor: ui.monoBackground, borderColor: ui.divider }]}>
          <ThemedText style={styles.monoLabel} darkColor={ui.textSecondary}>Payload mới nhất (JSON)</ThemedText>
          <Text selectable style={[styles.monoSmall, { color: ui.textPrimary }]}> 
            {JSON.stringify(payloadLog[0], null, 2)}
          </Text>
        </ThemedView>
      ) : (
        <ThemedText darkColor={ui.textSecondary}>Chưa có payload nào. Bấm quét, chọn thiết bị và chờ dòng dữ liệu metric.</ThemedText>
      )}

      <ThemedText type="subtitle" style={styles.sectionTitle} darkColor={ui.textPrimary}>
        Nhật ký Payload gần đây ({payloadLog.length})
      </ThemedText>
      {payloadLog.length === 0 ? (
        <ThemedText darkColor={ui.textSecondary}>—</ThemedText>
      ) : (
        payloadLog.slice(0, 25).map((p, i) => (
          <ThemedView key={`${p.timestamp}-${i}`} style={[styles.logRow, { borderColor: ui.divider }]} lightColor={ui.cardBackground} darkColor={ui.cardBackground}>
            <Text style={[styles.logTime, { color: ui.textSecondary }]}>{formatTime(p.timestamp)}</Text>
            <Text style={[styles.logMain, { color: ui.textPrimary }]}>
              {p.metric_type} · {String(p.payload.value)} {p.unit}
            </Text>
            <Text selectable numberOfLines={2} style={[styles.logHex, { color: ui.textSecondary }]}>
              {JSON.stringify(p.payload.secondary_values)}
            </Text>
          </ThemedView>
        ))
      )}
      {payloadLog.length > 0 && (
        <Pressable onPress={clearPayloadLog} style={({ pressed }) => [styles.btnSecondary, pressed && styles.btnPressed]}>
          <Text style={styles.btnSecondaryText}>Xóa nhật ký Payload</Text>
        </Pressable>
      )}

      <ThemedText style={styles.footerNote} darkColor={ui.textSecondary}>
        Ứng dụng này không thực hiện phân tích y tế. Chỉ giải mã raw BLE theo tiêu chuẩn GATT và gửi dữ liệu thô lên backend để xử lý.
      </ThemedText>
    </ScrollView>
  );
}

function BleDeviceRow({
  device,
  isConnected,
  disabled,
  onPress,
  ui,
}: {
  device: { id: string; name: string | null; localName: string | null; rssi: number | null; serviceUUIDs: string[] };
  isConnected: boolean;
  disabled: boolean;
  onPress: () => void;
  ui: { textPrimary: string; textSecondary: string; cardBackground: string; divider: string };
}) {
  const displayName = device.name || device.localName || '(Không tên)';
  const rssi = device.rssi ?? -999;
  const proximity = rssi >= -60 ? 'Gần' : rssi >= -75 ? 'Trung bình' : 'Xa';
  const kind = detectDeviceKind(device);
  const advertised = device.serviceUUIDs.length > 0 ? device.serviceUUIDs : ['(không có advertised service UUID)'];
  const capabilityTags = isConnected
    ? getCapabilityTagsForDevice(device)
    : (() => {
        const primary = getPrimaryCapabilityTagForDevice(device);
        return primary ? [primary] : [];
      })();

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.deviceRow,
        { backgroundColor: ui.cardBackground, borderColor: ui.divider },
        disabled && styles.btnDisabled,
        pressed && !disabled && styles.deviceRowPressed,
      ]}>
      <View style={styles.deviceRowInner}>
        <View style={styles.deviceTopRow}>
          <Text style={[styles.deviceName, { color: ui.textPrimary }]}>{displayName}</Text>
          <View style={styles.rssiPill}>
            <Text style={styles.rssiText}>
              {device.rssi ?? '—'} dBm · {proximity}
            </Text>
          </View>
        </View>
        <View style={styles.typeBadgeRow}>
          <View style={styles.typeBadge}>
            <Text style={styles.typeBadgeText}>{kind.label}</Text>
          </View>
        </View>
        <Text style={[styles.devicePurpose, { color: ui.textSecondary }]}>Công dụng: {kind.purpose}</Text>
        <Text style={[styles.uuidLabel, { color: ui.textSecondary }]}>Capability Tags ({isConnected ? 'đầy đủ' : 'chính'}):</Text>
        {capabilityTags.length > 0 ? (
          <View style={styles.capabilityWrap}>
            {capabilityTags.map((tag) => (
              <View key={tag.id} style={styles.capabilityChip}>
                <Text style={styles.capabilityChipText}>{tag.label}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={[styles.deviceMeta, { color: ui.textSecondary }]}>Chưa có tag phù hợp từ advertised service UUID.</Text>
        )}
        <Text style={[styles.deviceMeta, { color: ui.textSecondary }]}>Chạm để connect và discover services</Text>
        <Text selectable style={[styles.deviceId, { color: ui.textSecondary }]}> 
          Mã thiết bị: {device.id}
        </Text>
        <Text style={[styles.uuidLabel, { color: ui.textSecondary }]}>Advertised Service UUIDs:</Text>
        <Text selectable numberOfLines={4} style={[styles.deviceId, { color: ui.textSecondary }]}>
          {advertised.join(' | ')}
        </Text>
      </View>
    </Pressable>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <ThemedText style={styles.rowLabel} darkColor="#475569">{label}</ThemedText>
      <ThemedText style={styles.rowValue} darkColor="#0f172a">{value}</ThemedText>
    </View>
  );
}

function MiniKpi({ label, value, tone }: { label: string; value: string; tone: 'ok' | 'warn' | 'idle' }) {
  return (
    <View style={styles.kpiItem}>
      <View style={[styles.kpiDot, tone === 'ok' ? styles.dotOk : tone === 'warn' ? styles.dotWarn : styles.dotIdle]} />
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={styles.kpiValue}>{value}</Text>
    </View>
  );
}

function FlowStepCard({
  step,
  title,
  state,
  detail,
}: {
  step: string;
  title: string;
  state: 'DONE' | 'IN_PROGRESS' | 'READY' | 'ARMED';
  detail: string;
}) {
  const stateVietnamese = state === 'DONE' ? 'Hoàn tất' : state === 'IN_PROGRESS' ? 'Đang thực hiện' : state === 'ARMED' ? 'Sẵn sàng' : 'Chờ';
  return (
    <View style={styles.flowItem}>
      <View style={styles.flowTop}>
        <Text style={styles.flowStep}>{step}</Text>
        <Text style={styles.flowTitle}>{title}</Text>
        <View style={[
          styles.flowStatePill,
          state === 'DONE' ? styles.pillOk : state === 'IN_PROGRESS' ? styles.pillWarn : state === 'ARMED' ? styles.pillInfo : styles.pillIdle,
        ]}>
          <Text style={styles.pillText}>{stateVietnamese}</Text>
        </View>
      </View>
      <Text style={styles.flowDetail}>{detail}</Text>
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
    backgroundColor: 'rgba(10, 126, 164, 0.1)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(10, 126, 164, 0.35)',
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
  pillOk: { backgroundColor: '#0a7ea4' },
  pillWarn: { backgroundColor: '#b26a00' },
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
  dotOk: { backgroundColor: '#0a7ea4' },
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
  flowStep: { fontSize: 12, fontWeight: '800', color: '#0a7ea4', width: 56 },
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
    backgroundColor: '#0a7ea4',
    borderColor: '#0a7ea4',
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
    backgroundColor: '#0a7ea4',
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
    borderColor: 'rgba(10, 126, 164, 0.7)',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
  },
  btnSecondaryText: { color: '#0a7ea4', fontWeight: '700', fontSize: 15 },
  sectionTitle: { marginTop: 12, marginBottom: 4 },
  chartWrap: { height: 220, marginVertical: 8 },
  monoCard: { borderRadius: 12, padding: 12, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: '#ccc' },
  monoLabel: { fontSize: 12, opacity: 0.75, fontWeight: '600' },
  monoSmall: { fontSize: 11, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  logRow: { paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#ccc', gap: 4 },
  logTime: { fontSize: 11, opacity: 0.7 },
  logMain: { fontSize: 13, fontWeight: '600' },
  logHex: { fontSize: 10, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), opacity: 0.85 },
  footerNote: { marginTop: 16, fontSize: 12, opacity: 0.7 },
  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  sectionTitleFlat: { marginTop: 0, marginBottom: 0 },
  listHint: { fontSize: 12, opacity: 0.8, marginBottom: 6 },
  kindWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  kindPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 23, 42, 0.08)',
  },
  kindPillText: { fontSize: 11, fontWeight: '700', color: '#0f172a' },
  supportedWrap: { gap: 8, marginTop: 6 },
  supportedItem: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#d8e2ee',
    backgroundColor: '#f8fbff',
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 3,
  },
  supportedTitle: { fontSize: 12, fontWeight: '800', color: '#0f172a' },
  supportedPurpose: { fontSize: 12, color: '#475569', lineHeight: 17 },
  emptyList: { fontSize: 13, opacity: 0.7, fontStyle: 'italic' },
  deviceRow: { borderWidth: StyleSheet.hairlineWidth, borderColor: '#ccc', borderRadius: 10, marginBottom: 8, overflow: 'hidden' },
  deviceRowPressed: { opacity: 0.92 },
  deviceRowInner: { padding: 12, gap: 4 },
  deviceTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  deviceName: { fontSize: 16, fontWeight: '700' },
  typeBadgeRow: { marginTop: 2, marginBottom: 2 },
  typeBadge: { alignSelf: 'flex-start', backgroundColor: 'rgba(10, 126, 164, 0.14)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  typeBadgeText: { fontSize: 11, fontWeight: '800', color: '#0a7ea4' },
  devicePurpose: { fontSize: 12, fontStyle: 'italic' },
  deviceMeta: { fontSize: 12, opacity: 0.75 },
  rssiPill: { backgroundColor: 'rgba(10, 126, 164, 0.12)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  rssiText: { fontSize: 11, fontWeight: '700', color: '#0a7ea4' },
  uuidLabel: { fontSize: 11, fontWeight: '700', marginTop: 2 },
  deviceId: { fontSize: 11, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), opacity: 0.85 },
  capabilityWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  capabilityChip: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 23, 42, 0.08)',
  },
  capabilityChipText: { fontSize: 10, fontWeight: '800', color: '#0f172a' },
  capabilitySignals: { fontSize: 10, color: '#64748b', lineHeight: 15 },
});
