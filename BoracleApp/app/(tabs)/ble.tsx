import { getBleAppEnabled } from "@/shared/preferences/AppPreferencesStore";
import { MaterialIcons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Platform,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { CartesianChart, Line } from "victory-native";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import {
    CAPABILITY_TAGS,
    getCapabilityTagsForDevice,
    getPrimaryCapabilityTagForDevice,
    normalizeUuid,
    UUID,
} from "@/domains/ble/adapters/GattRegistry";
import { useBleEdgeStream } from "@/domains/ble/hooks/useBleEdgeStream";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useAppPreferences } from "@/shared/preferences/AppPreferencesContext";

type Language = "vi" | "en";

function tr(language: Language, vi: string, en: string) {
  return language === "vi" ? vi : en;
}

function formatAgo(ts: number | null, language: Language) {
  if (!ts) return "-";
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  return language === "vi" ? `${s}s trước` : `${s}s ago`;
}

function formatTime(ts: number, language: Language) {
  try {
    return new Date(ts).toLocaleTimeString(
      language === "vi" ? "vi-VN" : "en-US",
    );
  } catch {
    return String(ts);
  }
}

function translateCapabilityDescription(
  description: string,
  language: Language,
) {
  if (language === "en") {
    return description;
  }

  const normalized = description.trim().toLowerCase();

  const dictionary: Record<string, string> = {
    "device information service for device model/manufacturer/firmware metadata.":
      "Device Information service cho metadata model/nhà sản xuất/firmware của thiết bị.",
    "battery level and battery state notifications.":
      "Theo dõi mức pin và trạng thái pin qua notification.",
    "heart rate measurement and rr-interval stream.":
      "Đo nhịp tim và luồng RR-interval.",
    "blood pressure measurement including cuffless/cuff-based payload variants.":
      "Đo huyết áp, gồm cả biến thể payload cuffless/cuff-based.",
    "temperature measurement in celsius/fahrenheit with timestamp context.":
      "Đo nhiệt độ theo Celsius/Fahrenheit kèm ngữ cảnh timestamp.",
    "spo2 and pulse oximetry continuous/spot checks.":
      "Đo SpO2 và pulse oximetry theo chế độ liên tục hoặc spot check.",
    "running speed/cadence for gait analytics.":
      "Running speed/cadence phục vụ phân tích dáng chạy.",
    "cycling speed/cadence for bike sensors.":
      "Cycling speed/cadence cho cảm biến xe đạp.",
    "cycling power meter metrics (instantaneous/accumulated).":
      "Metric power meter xe đạp (tức thời/tích lũy).",
    "fitness machine data for treadmill/bike/rower classes.":
      "Dữ liệu fitness machine cho treadmill/bike/rower.",
  };

  return dictionary[normalized] ?? description;
}

type DeviceKind = {
  label: string;
  purpose: string;
};

type DeviceKindKey =
  | "heart"
  | "bloodPressure"
  | "spo2"
  | "temperature"
  | "bodyComposition"
  | "glucose"
  | "cycling"
  | "fitnessMachine"
  | "wearable"
  | "profileAlert"
  | "telemedicine"
  | "polarPmd"
  | "genericGatt"
  | "unknown";

const DEVICE_KIND_TEXT: Record<Language, Record<DeviceKindKey, DeviceKind>> = {
  vi: {
    heart: {
      label: "Cảm biến nhịp tim",
      purpose:
        "Theo dõi nhịp tim thời gian thực (ưu tiên Polar H10/H9 và các thiết bị có Heart Rate service).",
    },
    bloodPressure: {
      label: "Máy đo huyết áp",
      purpose: "Đo huyết áp lâm sàng qua BLE (systolic/diastolic/MAP).",
    },
    spo2: {
      label: "Máy đo SpO2",
      purpose:
        "Đo độ bão hòa oxy trong máu (SpO2) với thiết bị BLE tương thích.",
    },
    temperature: {
      label: "Nhiệt kế",
      purpose:
        "Thu thập nhiệt độ qua BLE (cơ thể/môi trường tùy model thiết bị).",
    },
    bodyComposition: {
      label: "Cân nặng / Thành phần cơ thể",
      purpose:
        "Cân nặng, thành phần cơ thể, % mỡ, % nước và các chỉ số liên quan.",
    },
    glucose: {
      label: "Thiết bị đường huyết / CGM",
      purpose: "Thiết bị đo đường huyết đầu ngón tay hoặc glucose liên tục.",
    },
    cycling: {
      label: "Cảm biến đạp xe / Power Meter",
      purpose: "Cảm biến cadence, speed, power cho xe đạp.",
    },
    fitnessMachine: {
      label: "Máy tập thể dục",
      purpose: "Treadmill, bike, rower, cross trainer và máy tập có FTMS.",
    },
    wearable: {
      label: "Thiết bị đeo thông minh",
      purpose: "Đồng hồ/vòng đeo tổng hợp metric sức khỏe và vận động.",
    },
    profileAlert: {
      label: "Thiết bị hồ sơ người dùng / cảnh báo",
      purpose:
        "Thiết bị mang user data, alert notification hoặc profile broadcast.",
    },
    telemedicine: {
      label: "Thiết bị ghi log / Telemedicine",
      purpose: "Thiết bị ghi log dài hạn hoặc truyền dữ liệu y tế qua BLE.",
    },
    polarPmd: {
      label: "Thiết bị Polar PMD",
      purpose: "Thiết bị Polar proprietary PMD cho ECG/ACC raw stream.",
    },
    genericGatt: {
      label: "Thiết bị GATT tổng quát",
      purpose:
        "Thiết bị BLE tổng quát có service chuẩn để app có thể mapping/decode.",
    },
    unknown: {
      label: "Thiết bị BLE chưa xác định",
      purpose: "Chưa đủ thông tin để xác định, cần inspect thêm qua UUID.",
    },
  },
  en: {
    heart: {
      label: "Heart rate sensor",
      purpose:
        "Real-time heart rate monitoring (prefer Polar H10/H9 and devices with Heart Rate service).",
    },
    bloodPressure: {
      label: "Blood pressure monitor",
      purpose:
        "Clinical blood pressure measurements over BLE (systolic/diastolic/MAP).",
    },
    spo2: {
      label: "SpO2 monitor",
      purpose: "Blood oxygen saturation (SpO2) with compatible BLE devices.",
    },
    temperature: {
      label: "Thermometer",
      purpose:
        "Temperature sampling via BLE (body/environment depending on device model).",
    },
    bodyComposition: {
      label: "Weight / Body composition scale",
      purpose: "Weight, body composition, fat %, water %, and related metrics.",
    },
    glucose: {
      label: "Glucose / CGM device",
      purpose: "Finger-prick glucose meter or continuous glucose monitor.",
    },
    cycling: {
      label: "Cycling sensor / Power meter",
      purpose: "Cadence, speed, and power sensors for cycling.",
    },
    fitnessMachine: {
      label: "Fitness machine",
      purpose:
        "Treadmill, bike, rower, cross trainer and FTMS-enabled machines.",
    },
    wearable: {
      label: "Smart wearable",
      purpose: "Watch/band devices that aggregate health and activity metrics.",
    },
    profileAlert: {
      label: "Profile / Alert device",
      purpose:
        "Devices exposing user data, alert notification, or profile broadcasts.",
    },
    telemedicine: {
      label: "Logging / Telemedicine device",
      purpose: "Long-term logger or telemedicine BLE data transmitter.",
    },
    polarPmd: {
      label: "Polar PMD device",
      purpose: "Polar proprietary PMD device for ECG/ACC raw streams.",
    },
    genericGatt: {
      label: "Generic GATT device",
      purpose:
        "Generic BLE device with standard services that app can map/decode.",
    },
    unknown: {
      label: "Unidentified BLE device",
      purpose: "Insufficient information, requires deeper UUID inspection.",
    },
  },
};

const SUPPORTED_DEVICE_TYPE_KEYS: DeviceKindKey[] = [
  "heart",
  "bloodPressure",
  "spo2",
  "temperature",
  "bodyComposition",
  "glucose",
  "cycling",
  "fitnessMachine",
  "wearable",
  "profileAlert",
  "telemedicine",
  "polarPmd",
  "genericGatt",
];

const CAPABILITY_GROUP_ORDER = [
  "System / Security",
  "Basic Vitals / Body Metrics",
  "Clinical / Drug Delivery",
  "Sports / Fitness Machines",
  "Profiles / Alerts",
  "Logging / Telemedicine",
  "Vendor / Polar",
];

function detectDeviceKind(device: {
  name: string | null;
  localName: string | null;
  serviceUUIDs: string[];
}): DeviceKindKey {
  const name = `${device.name ?? ""} ${device.localName ?? ""}`.toLowerCase();
  const uuids = new Set(
    (device.serviceUUIDs ?? []).map((u) => normalizeUuid(u)),
  );
  const has = (uuid: string) => uuids.has(normalizeUuid(uuid));

  if (
    name.includes("polar h10") ||
    name.includes("polar h9") ||
    has(UUID.HEART_RATE)
  ) {
    return "heart";
  }
  if (name.includes("polar") || has(UUID.POLAR_PMD_SERVICE)) {
    return "polarPmd";
  }
  if (
    name.includes("blood pressure") ||
    name.includes("bp") ||
    has(UUID.BLOOD_PRESSURE)
  ) {
    return "bloodPressure";
  }
  if (name.includes("oximeter") || name.includes("spo2")) {
    return "spo2";
  }
  if (name.includes("thermometer") || name.includes("temp")) {
    return "temperature";
  }
  if (
    name.includes("glucose") ||
    name.includes("cgm") ||
    has(UUID.BLOOD_GLUCOSE) ||
    has(UUID.CONTINUOUS_GLUCOSE_MONITORING)
  ) {
    return "glucose";
  }
  if (
    name.includes("power meter") ||
    name.includes("cadence") ||
    name.includes("rsc") ||
    name.includes("csc") ||
    has(UUID.CYCLING_POWER) ||
    has(UUID.CYCLING_SPEED_CADENCE) ||
    has(UUID.RUNNING_SPEED_CADENCE) ||
    has(UUID.INDOOR_CYCLING_SPEED_CADENCE)
  ) {
    return "cycling";
  }
  if (
    name.includes("bike") ||
    name.includes("trainer") ||
    name.includes("treadmill") ||
    name.includes("rower") ||
    name.includes("ftms") ||
    has(UUID.FITNESS_MACHINE)
  ) {
    return "fitnessMachine";
  }
  if (
    name.includes("watch") ||
    name.includes("fitbit") ||
    name.includes("garmin")
  ) {
    return "wearable";
  }
  if (
    name.includes("alert") ||
    name.includes("profile") ||
    has(UUID.USER_DATA) ||
    has(UUID.ALERT_NOTIFICATION) ||
    has(UUID.USER_DATA_ADVERTISING)
  ) {
    return "profileAlert";
  }
  if (
    name.includes("logger") ||
    name.includes("telemedicine") ||
    name.includes("sensor bundle") ||
    has(UUID.TEMPERATURE_LOGGER) ||
    has(UUID.GENERIC_HEALTH_SENSOR) ||
    has(UUID.HTTP_PROXY) ||
    has(UUID.HTTP_PROXY_LEGACY)
  ) {
    return "telemedicine";
  }
  if (
    name.includes("composition") ||
    name.includes("weight") ||
    name.includes("scale") ||
    has(UUID.WEIGHT_SCALE) ||
    has(UUID.BODY_COMPOSITION)
  ) {
    return "bodyComposition";
  }
  if (has(UUID.BATTERY) || has(UUID.DEVICE_INFORMATION)) {
    return "genericGatt";
  }
  return "unknown";
}

export default function BleScreen() {
  const isExpoGo = Constants.appOwnership === "expo";
  const { language } = useAppPreferences();

  const colorScheme = useColorScheme();
  const [hasStartedScan, setHasStartedScan] = useState(false);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [selectedMetricType, setSelectedMetricType] = useState<string>("");
  const [bleEnabled, setBleEnabled] = useState<boolean | null>(null);

  // Sync bleEnabled preference
  useEffect(() => {
    getBleAppEnabled().then(setBleEnabled);
  }, []);

  const {
    status,
    sqliteState,
    errorMessage,
    bleRadioState,
    scanMode,
    connectedDeviceId,
    connectedDeviceIds,
    scanList,
    payloadLog,
    syncLog,
    bufferSize,
    startScan,
    stopScan,
    connectById,
    disconnect,
    clearPayloadLog,
    clearSyncLog,
  } = useBleEdgeStream();

  const availableMetricTypes = useMemo(
    () => Array.from(new Set(payloadLog.map((p) => p.metric_type))),
    [payloadLog],
  );

  const mostRecentMetricType = payloadLog[0]?.metric_type ?? "";

  useEffect(() => {
    if (availableMetricTypes.length === 0) {
      setSelectedMetricType("");
      return;
    }

    const hasSelectedMetric = availableMetricTypes.some(
      (metric) => metric === selectedMetricType,
    );
    if (!selectedMetricType || !hasSelectedMetric) {
      const hasRecentMetric =
        mostRecentMetricType.length > 0 &&
        availableMetricTypes.some((metric) => metric === mostRecentMetricType);
      setSelectedMetricType(
        hasRecentMetric ? mostRecentMetricType : availableMetricTypes[0],
      );
    }
  }, [availableMetricTypes, selectedMetricType, mostRecentMetricType]);

  const chartPoints = useMemo(
    () =>
      payloadLog
        .filter(
          (p) =>
            p.metric_type === selectedMetricType &&
            typeof p.payload.value === "number",
        )
        .slice(0, 120)
        .reverse()
        .map((p) => ({ x: p.timestamp, y: p.payload.value as number })),
    [payloadLog, selectedMetricType],
  );
  const lastUpdatedAt =
    chartPoints.length > 0 ? chartPoints[chartPoints.length - 1].x : null;
  const packetCount = payloadLog.length;
  const latestMetric = [...payloadLog].find(
    (p) => p.metric_type === selectedMetricType,
  );
  const realtimeValue =
    typeof latestMetric?.payload.value === "number"
      ? latestMetric.payload.value
      : null;

  const getDomain = useCallback(
    (data: { x: number; y: number }[]): [number, number] => {
      if (data.length === 0) return [0, 100];
      const values = data.map((p) => p.y);
      const min = Math.min(...values);
      const max = Math.max(...values);
      const padding = (max - min) * 0.1 || 10;
      return [Math.max(0, min - padding), max + padding];
    },
    [],
  );

  const yDomain: [number, number] = useMemo(
    () => getDomain(chartPoints),
    [chartPoints, getDomain],
  );

  const isListening = status === "listening";
  const isScanning = status === "scanning";
  const isConnecting = status === "connecting";
  const canStartScan = !isConnecting;
  const statusPill = isListening
    ? tr(language, "ĐANG LẮNG NGHE", "LISTENING")
    : isConnecting
      ? tr(language, "ĐANG KẾT NỐI", "CONNECTING")
      : isScanning
        ? tr(language, "ĐANG QUÉT", "SCANNING")
        : status.toUpperCase();

  const flow1State = isScanning
    ? "IN_PROGRESS"
    : scanList.length > 0 || connectedDeviceIds.length > 0
      ? "DONE"
      : "READY";
  const flow2State = isConnecting
    ? "IN_PROGRESS"
    : connectedDeviceIds.length > 0
      ? "DONE"
      : "READY";
  const flow3State = isListening
    ? "IN_PROGRESS"
    : payloadLog.length > 0 || bufferSize > 0
      ? "DONE"
      : "READY";
  const flow4State = isListening || isConnecting ? "ARMED" : "READY";

  const isDark = colorScheme === "dark";
  const ui = useMemo(
    () => ({
      pageBackground: isDark ? "#0b1220" : "#eef3f9",
      cardBackground: isDark ? "rgba(30, 41, 59, 0.6)" : "#ffffff",
      cardBorder: isDark ? "rgba(255, 255, 255, 0.08)" : "#d8e2ee",
      heroBackground: isDark ? "rgba(16, 35, 58, 0.7)" : "#e5f2fa",
      heroBorder: isDark ? "rgba(31, 59, 88, 0.8)" : "#b8d8ea",
      textPrimary: isDark ? "#f8fafc" : "#0f172a",
      textSecondary: isDark ? "#94a3b8" : "#475569",
      monoBackground: isDark ? "rgba(15, 23, 42, 0.6)" : "#f8fafc",
      divider: isDark ? "rgba(255, 255, 255, 0.06)" : "#d8e2ee",
    }),
    [isDark],
  );

  const deviceKinds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of scanList) {
      const kind = DEVICE_KIND_TEXT[language][detectDeviceKind(d)].label;
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([label, count]) => ({
      label,
      count,
    }));
  }, [language, scanList]);

  const supportedDeviceTypes = useMemo(
    () =>
      SUPPORTED_DEVICE_TYPE_KEYS.map((key) => DEVICE_KIND_TEXT[language][key]),
    [language],
  );

  const capabilityLegend = useMemo(
    () =>
      CAPABILITY_GROUP_ORDER.flatMap((group) =>
        CAPABILITY_TAGS.filter((tag) => tag.group === group).map((tag) => ({
          ...tag,
          groupCount: CAPABILITY_TAGS.filter((it) => it.group === group).length,
        })),
      ),
    [],
  );

  const shouldShowDeviceList =
    hasStartedScan || isScanning || scanList.length > 0;

  const handleStartScan = () => {
    if (bleEnabled === false) {
      Alert.alert(
        tr(language, "BLE đang tắt", "BLE is disabled"),
        tr(
          language,
          "Vào Hồ sơ → Quyền & Bảo Mật để bật BLE.",
          "Go to Profile → Permissions & Privacy to enable BLE.",
        ),
        [{ text: "OK" }],
      );
      return;
    }
    setHasStartedScan(true);
    startScan();
  };

  const handlePullRefresh = useCallback(async () => {
    if (bleEnabled === false) {
      setIsPullRefreshing(false);
      return;
    }
    setIsPullRefreshing(true);
    try {
      if (isListening || connectedDeviceIds.length > 0) {
        await disconnect();
      }
      clearPayloadLog();
      clearSyncLog();
      setHasStartedScan(true);
      startScan();
    } finally {
      setIsPullRefreshing(false);
    }
  }, [
    bleEnabled,
    clearPayloadLog,
    clearSyncLog,
    connectedDeviceIds.length,
    disconnect,
    isListening,
    startScan,
  ]);

  if (isExpoGo) {
    return (
      <ScrollView
        style={[styles.scroll, { backgroundColor: "#eef3f9" }]}
        contentContainerStyle={styles.scrollContent}
      >
        <View
          style={[
            styles.heroCard,
            { backgroundColor: "#e5f2fa", borderColor: "#b8d8ea" },
          ]}
        >
          <View style={styles.headerRow}>
            <View style={styles.headerInfo}>
              <ThemedText type="title" style={styles.title} darkColor="#0f172a">
                {tr(
                  language,
                  "BLE cần Development Build",
                  "BLE requires a Development Build",
                )}
              </ThemedText>
              <ThemedText style={styles.sub} darkColor="#475569">
                {tr(
                  language,
                  "Expo Go không có native BLE module, nên màn này sẽ crash nếu cố tạo BleManager. Hãy chạy bằng dev client / EAS build để dùng BLE thật.",
                  "Expo Go does not include the native BLE module, so this screen can crash if BleManager is created. Use a dev client / EAS build for real BLE.",
                )}
              </ThemedText>
            </View>
            <View style={[styles.pill, styles.pillWarn]}>
              <Text style={styles.pillText} numberOfLines={1}>
                EXPO GO
              </Text>
            </View>
          </View>

          <View style={styles.actions}>
            <Pressable
              style={[
                styles.btnPrimary,
                { flexDirection: "row", alignItems: "center", gap: 8 },
              ]}
              onPress={() => router.push("/(tabs)/health")}
            >
              <MaterialIcons name="healing" size={16} color="#fff" />
              <Text style={styles.btnPrimaryText}>
                {tr(language, "Đi tới HealthKit", "Go to HealthKit")}
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.btnSecondary,
                {
                  width: "100%",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                },
              ]}
              onPress={() => router.push("/(tabs)")}
            >
              <MaterialIcons name="home" size={16} color="#0f4c81" />
              <Text style={styles.btnSecondaryText}>
                {tr(language, "Về Home", "Back to Home")}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: ui.pageBackground }]}
      contentContainerStyle={styles.scrollContent}
      refreshControl={
        <RefreshControl
          refreshing={isPullRefreshing}
          onRefresh={handlePullRefresh}
        />
      }
      keyboardShouldPersistTaps="handled"
    >
      <View
        style={[
          styles.heroCard,
          { backgroundColor: ui.heroBackground, borderColor: ui.heroBorder },
        ]}
      >
        <View style={styles.headerRow}>
          <View style={styles.headerInfo}>
            <ThemedText
              type="title"
              style={styles.title}
              darkColor={ui.textPrimary}
            >
              {tr(language, "Bảng điều khiển Bluetooth", "Bluetooth Dashboard")}
            </ThemedText>
            <ThemedText style={styles.sub} darkColor={ui.textSecondary}>
              {tr(
                language,
                "Ứng dụng hoạt động như thiết bị biên (Edge Device): thu thập dữ liệu thô từ Bluetooth, chuẩn hóa theo chuẩn GATT và gửi đến backend xử lý.",
                "The app works as an edge device: collects raw BLE data, normalizes it using GATT standards, and forwards it to backend processing.",
              )}
            </ThemedText>
          </View>
          <View
            style={[
              styles.pill,
              isListening
                ? styles.pillOk
                : isConnecting || isScanning
                  ? styles.pillWarn
                  : styles.pillIdle,
            ]}
          >
            <Text style={styles.pillText} numberOfLines={1}>
              {statusPill}
            </Text>
          </View>
        </View>
        <View style={styles.kpiGrid}>
          <MiniKpi
            label={tr(language, "Thiết bị kết nối", "Connected devices")}
            value={String(connectedDeviceIds.length)}
            tone={connectedDeviceIds.length > 0 ? "ok" : "idle"}
          />
          <MiniKpi
            label={tr(language, "Gói dữ liệu", "Data packets")}
            value={String(packetCount)}
            tone={packetCount > 0 ? "ok" : "idle"}
          />
          <MiniKpi
            label={tr(language, "Bộ đệm RAM", "RAM buffer")}
            value={String(bufferSize)}
            tone={bufferSize > 0 ? "warn" : "idle"}
          />
          <MiniKpi
            label={tr(language, "Giá trị hiện tại", "Current value")}
            value={realtimeValue != null ? String(realtimeValue) : "—"}
            tone={realtimeValue != null ? "ok" : "idle"}
          />
        </View>
      </View>

      <ThemedView
        style={[
          styles.card,
          { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
        ]}
      >
        <ThemedText
          type="defaultSemiBold"
          style={styles.sectionHeader}
          darkColor={ui.textPrimary}
        >
          {tr(language, "Ảnh chụp hiện tại", "Current snapshot")}
        </ThemedText>
        <Row label={tr(language, "Trạng thái", "Status")} value={status} />
        <Row label="SQLite" value={sqliteState} />
        <Row
          label={tr(language, "BLE Radio", "BLE Radio")}
          value={bleRadioState}
        />
        <Row
          label={tr(language, "Chế độ quét", "Scan mode")}
          value={scanMode ?? "—"}
        />
        <Row
          label={tr(language, "Thiết bị (ID)", "Device (ID)")}
          value={connectedDeviceId ?? "—"}
        />
        <Row
          label={tr(language, "Danh sách ID kết nối", "Connected IDs")}
          value={
            connectedDeviceIds.length > 0 ? connectedDeviceIds.join(", ") : "—"
          }
        />
        <Row
          label={tr(language, "Gói đã nhận", "Packets received")}
          value={String(packetCount)}
        />
        <Row
          label={tr(language, "Bộ đệm (RAM)", "RAM buffer")}
          value={String(bufferSize)}
        />
        <Row
          label={tr(language, "Loại metric (hiện tại)", "Current metric type")}
          value={selectedMetricType || "—"}
        />
        <Row
          label={tr(language, "Biểu đồ cập nhật", "Chart updated")}
          value={formatAgo(lastUpdatedAt, language)}
        />
      </ThemedView>

      {!!errorMessage && (
        <ThemedView
          style={styles.errorBox}
          lightColor="#ffebee"
          darkColor="#ffebee"
        >
          <ThemedText style={styles.errorText}>{errorMessage}</ThemedText>
        </ThemedView>
      )}

      <ThemedView
        style={[
          styles.card,
          { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
        ]}
      >
        <ThemedText
          type="defaultSemiBold"
          style={styles.sectionHeader}
          darkColor={ui.textPrimary}
        >
          {tr(language, "Điều khiển", "Controls")}
        </ThemedText>
        <View style={styles.actions}>
          <>
            <Pressable
              onPress={handleStartScan}
              disabled={!canStartScan || isScanning}
              style={({ pressed }) => [
                styles.btnPrimary,
                (!canStartScan || isScanning) && styles.btnDisabled,
                pressed && canStartScan && !isScanning && styles.btnPressed,
              ]}
            >
              {isScanning ? (
                <View style={styles.btnRow}>
                  <ActivityIndicator color="#fff" />
                  <Text style={styles.btnPrimaryText}>
                    {tr(
                      language,
                      "Đang quét Bluetooth…",
                      "Scanning Bluetooth…",
                    )}
                  </Text>
                </View>
              ) : (
                <Text style={styles.btnPrimaryText}>
                  {tr(
                    language,
                    "Quét Bluetooth (20 giây)",
                    "Scan Bluetooth (20 seconds)",
                  )}
                </Text>
              )}
            </Pressable>
            {isScanning && (
              <Pressable
                onPress={stopScan}
                style={({ pressed }) => [
                  styles.btnSecondary,
                  pressed && styles.btnPressed,
                ]}
              >
                <Text style={styles.btnSecondaryText}>
                  {tr(language, "Dừng quét", "Stop scan")}
                </Text>
              </Pressable>
            )}
          </>

          {isListening && (
            <Pressable
              onPress={() => {
                void disconnect();
              }}
              style={({ pressed }) => [
                styles.btnSecondary,
                pressed && styles.btnPressed,
              ]}
            >
              <Text style={styles.btnSecondaryText}>
                {tr(language, "Ngắt kết nối", "Disconnect")}
              </Text>
            </Pressable>
          )}
        </View>
      </ThemedView>

      <ThemedView
        style={[
          styles.card,
          { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
        ]}
      >
        <ThemedText
          type="defaultSemiBold"
          style={styles.sectionHeader}
          darkColor={ui.textPrimary}
        >
          {tr(language, "Luồng BLE", "BLE Flow")}
        </ThemedText>
        <FlowStepCard
          language={language}
          step={tr(language, "Bước 1", "Step 1")}
          title={tr(language, "Khám phá", "Discovery")}
          state={flow1State}
          detail={tr(
            language,
            "Quyền truy cập + Bộ lọc quét theo UUID dịch vụ tiêu chuẩn để giảm thiết bị spam.",
            "Permission checks + scan filters by standard service UUIDs to reduce noisy devices.",
          )}
        />
        <FlowStepCard
          language={language}
          step={tr(language, "Bước 2", "Step 2")}
          title={tr(language, "Kết nối & Ánh xạ", "Connect & Map")}
          state={flow2State}
          detail={tr(
            language,
            "Dừng quét → Kết nối → Khám phá dịch vụ/đặc tính → ánh xạ theo Adapter GATT Phổ quát.",
            "Stop scan → Connect → Discover services/characteristics → map with Universal GATT Adapter.",
          )}
        />
        <FlowStepCard
          language={language}
          step={tr(language, "Bước 3", "Step 3")}
          title="Data Pipeline"
          state={flow3State}
          detail={tr(
            language,
            "Giải mã byte thành payload Boracle, giới hạn UI 500ms, đẩy vào bộ đệm RAM.",
            "Decode bytes into Boracle payloads, throttle UI to 500ms, and push into RAM buffer.",
          )}
        />
        <FlowStepCard
          language={language}
          step={tr(language, "Bước 4", "Step 4")}
          title={tr(language, "Đồng bộ & Khôi phục", "Sync & Recovery")}
          state={flow4State}
          detail={tr(
            language,
            "Bắt sự kiện ngắt kết nối và chuẩn bị kết nối lại tự động; worker đồng bộ là bước tách riêng tiếp theo.",
            "Handle disconnect events and prepare auto-reconnect; sync worker is the next separated step.",
          )}
        />
      </ThemedView>

      <ThemedView
        style={[
          styles.card,
          { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
        ]}
      >
        <ThemedText
          type="defaultSemiBold"
          style={styles.sectionHeader}
          darkColor={ui.textPrimary}
        >
          {tr(
            language,
            "Loại thiết bị được chấp thuận",
            "Supported device types",
          )}
        </ThemedText>
        <ThemedText style={styles.listHint} darkColor={ui.textSecondary}>
          {tr(
            language,
            "Danh sách này luôn hiển thị để bạn biết app đang hỗ trợ loại thiết bị nào, kể cả trước khi bấm quét.",
            "This list is always visible so you know which device categories are supported, even before scanning.",
          )}
        </ThemedText>
        <View style={styles.supportedWrap}>
          {supportedDeviceTypes.map((item) => (
            <View
              key={item.label}
              style={[
                styles.supportedItem,
                { backgroundColor: ui.cardBackground, borderColor: ui.divider },
              ]}
            >
              <Text style={[styles.supportedTitle, { color: ui.textPrimary }]}>
                {item.label}
              </Text>
              <Text
                style={[styles.supportedPurpose, { color: ui.textSecondary }]}
              >
                {item.purpose}
              </Text>
            </View>
          ))}
        </View>
      </ThemedView>

      <ThemedView
        style={[
          styles.card,
          { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
        ]}
      >
        <ThemedText
          type="defaultSemiBold"
          style={styles.sectionHeader}
          darkColor={ui.textPrimary}
        >
          {tr(
            language,
            "Capability Tags (đầy đủ GATT coverage)",
            "Capability Tags (full GATT coverage)",
          )}
        </ThemedText>
        <ThemedText style={styles.listHint} darkColor={ui.textSecondary}>
          {tr(
            language,
            "Mỗi tag tương ứng một service đã map. Device nào quảng bá service UUID thì sẽ hiện đúng capability tương ứng.",
            "Each tag maps to a supported service. Devices advertising a mapped service UUID will show the corresponding capability.",
          )}
        </ThemedText>
        <View style={styles.supportedWrap}>
          {capabilityLegend.map((tag) => (
            <View
              key={tag.id}
              style={[
                styles.supportedItem,
                { backgroundColor: ui.cardBackground, borderColor: ui.divider },
              ]}
            >
              <Text style={[styles.supportedTitle, { color: ui.textPrimary }]}>
                {tag.group} · {tag.label}
              </Text>
              <Text
                style={[styles.supportedPurpose, { color: ui.textSecondary }]}
              >
                {translateCapabilityDescription(tag.description, language)}
              </Text>
              <Text
                style={[styles.capabilitySignals, { color: ui.textSecondary }]}
              >
                {tr(language, "Tín hiệu", "Signals")}: {tag.signals.join(", ")}
              </Text>
            </View>
          ))}
        </View>
      </ThemedView>

      {shouldShowDeviceList ? (
        <>
          <View style={styles.listHeader}>
            <ThemedText
              type="subtitle"
              style={styles.sectionTitleFlat}
              darkColor={ui.textPrimary}
            >
              {tr(language, "Thiết bị quét được", "Scanned devices")} (
              {scanList.length})
            </ThemedText>
          </View>
          {deviceKinds.length > 0 && (
            <View style={styles.kindWrap}>
              {deviceKinds.map((item) => (
                <View
                  key={item.label}
                  style={[
                    styles.kindPill,
                    {
                      backgroundColor: isDark
                        ? "rgba(255,255,255,0.08)"
                        : "rgba(15, 23, 42, 0.08)",
                    },
                  ]}
                >
                  <Text
                    style={[styles.kindPillText, { color: ui.textPrimary }]}
                  >
                    {item.label}: {item.count}
                  </Text>
                </View>
              ))}
            </View>
          )}
          <ThemedText style={styles.listHint} darkColor={ui.textSecondary}>
            {tr(
              language,
              "Bấm một dòng để kết nối và subscribe theo GATT registry.",
              "Tap a row to connect and subscribe through the GATT registry.",
            )}
          </ThemedText>
          {scanList.length === 0 ? (
            <ThemedText style={styles.emptyList} darkColor={ui.textSecondary}>
              {tr(
                language,
                "Chưa có thiết bị. Bấm “Quét Bluetooth”.",
                'No devices yet. Tap "Scan Bluetooth".',
              )}
            </ThemedText>
          ) : (
            scanList.map((d) => (
              <BleDeviceRow
                key={d.id}
                device={d}
                isConnected={connectedDeviceIds.includes(d.id)}
                disabled={isConnecting}
                onPress={() => connectById(d.id)}
                ui={ui}
                language={language}
              />
            ))
          )}
        </>
      ) : (
        <ThemedView
          style={[
            styles.card,
            { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
          ]}
        >
          <ThemedText type="defaultSemiBold" darkColor={ui.textPrimary}>
            {tr(language, "Khám phá thiết bị", "Discover devices")}
          </ThemedText>
          <ThemedText darkColor={ui.textSecondary}>
            {tr(
              language,
              "Nhấn “Quét Bluetooth (20 giây)” để bắt đầu tìm thiết bị BLE xung quanh.",
              'Tap "Scan Bluetooth (20 seconds)" to start finding nearby BLE devices.',
            )}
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
                selectedMetricType === type &&
                  styles.metricSelectorButtonActive,
              ]}
            >
              <Text
                style={[
                  styles.metricSelectorButtonText,
                  selectedMetricType === type &&
                    styles.metricSelectorButtonTextActive,
                ]}
              >
                {type}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      <ThemedText
        type="subtitle"
        style={styles.sectionTitle}
        darkColor={ui.textPrimary}
      >
        {tr(
          language,
          "Biểu đồ dữ liệu theo thời gian (~5 giây gần nhất)",
          "Data chart over time (~latest 5 seconds)",
        )}
      </ThemedText>
      {chartPoints.length > 0 ? (
        <View style={styles.chartWrap}>
          <CartesianChart
            data={chartPoints}
            xKey="x"
            yKeys={["y"]}
            domain={{ y: yDomain }}
          >
            {({ points }) => (
              <Line points={points.y} color="#0a7ea4" strokeWidth={2} />
            )}
          </CartesianChart>
        </View>
      ) : (
        <ThemedText
          darkColor={ui.textSecondary}
          style={{ marginVertical: 20, textAlign: "center" }}
        >
          {tr(
            language,
            "Không có dữ liệu cho metric này.",
            "No data for this metric.",
          )}
        </ThemedText>
      )}

      <ThemedText
        type="subtitle"
        style={styles.sectionTitle}
        darkColor={ui.textPrimary}
      >
        {tr(
          language,
          "Payload Tiêu chuẩn Boracle (thô)",
          "Boracle Standard Payload (raw)",
        )}
      </ThemedText>
      {payloadLog.length > 0 ? (
        <ThemedView
          style={[
            styles.monoCard,
            { backgroundColor: ui.monoBackground, borderColor: ui.divider },
          ]}
        >
          <ThemedText style={styles.monoLabel} darkColor={ui.textSecondary}>
            {tr(language, "Payload mới nhất (JSON)", "Latest payload (JSON)")}
          </ThemedText>
          <Text
            selectable
            style={[styles.monoSmall, { color: ui.textPrimary }]}
          >
            {JSON.stringify(payloadLog[0], null, 2)}
          </Text>
        </ThemedView>
      ) : (
        <ThemedText darkColor={ui.textSecondary}>
          {tr(
            language,
            "Chưa có payload nào. Bấm quét, chọn thiết bị và chờ dòng dữ liệu metric.",
            "No payload yet. Scan, pick a device, and wait for metric stream data.",
          )}
        </ThemedText>
      )}

      <ThemedText
        type="subtitle"
        style={styles.sectionTitle}
        darkColor={ui.textPrimary}
      >
        {tr(language, "Nhật ký Payload gần đây", "Recent payload log")} (
        {payloadLog.length})
      </ThemedText>
      {payloadLog.length === 0 ? (
        <ThemedText darkColor={ui.textSecondary}>—</ThemedText>
      ) : (
        payloadLog.slice(0, 25).map((p, i) => (
          <ThemedView
            key={`${p.timestamp}-${i}`}
            style={[styles.logRow, { borderColor: ui.divider }]}
            lightColor={ui.cardBackground}
            darkColor={ui.cardBackground}
          >
            <Text style={[styles.logTime, { color: ui.textSecondary }]}>
              {formatTime(p.timestamp, language)}
            </Text>
            <Text style={[styles.logMain, { color: ui.textPrimary }]}>
              {p.metric_type} · {String(p.payload.value)} {p.unit}
            </Text>
            <Text
              selectable
              numberOfLines={2}
              style={[styles.logHex, { color: ui.textSecondary }]}
            >
              {JSON.stringify(p.payload.secondary_values)}
            </Text>
          </ThemedView>
        ))
      )}
      {payloadLog.length > 0 && (
        <Pressable
          onPress={clearPayloadLog}
          style={({ pressed }) => [
            styles.btnSecondary,
            pressed && styles.btnPressed,
          ]}
        >
          <Text style={styles.btnSecondaryText}>
            {tr(language, "Xóa nhật ký Payload", "Clear payload log")}
          </Text>
        </Pressable>
      )}

      <ThemedText
        type="subtitle"
        style={styles.sectionTitle}
        darkColor={ui.textPrimary}
      >
        {tr(language, "Nhat ky dong bo BLE", "BLE sync log")} ({syncLog.length})
      </ThemedText>
      {syncLog.length === 0 ? (
        <ThemedText darkColor={ui.textSecondary}>
          {tr(language, "Chua co su kien dong bo.", "No sync events yet.")}
        </ThemedText>
      ) : (
        syncLog.slice(0, 30).map((entry) => (
          <ThemedView
            key={entry.id}
            style={[styles.logRow, { borderColor: ui.divider }]}
            lightColor={ui.cardBackground}
            darkColor={ui.cardBackground}
          >
            <Text style={[styles.logTime, { color: ui.textSecondary }]}>
              {formatTime(entry.timestamp, language)}
            </Text>
            <Text style={[styles.logMain, { color: ui.textPrimary }]}>
              {entry.message}
            </Text>
            {entry.context ? (
              <Text
                selectable
                numberOfLines={4}
                style={[styles.logHex, { color: ui.textSecondary }]}
              >
                {JSON.stringify(entry.context)}
              </Text>
            ) : null}
          </ThemedView>
        ))
      )}
      {syncLog.length > 0 && (
        <Pressable
          onPress={clearSyncLog}
          style={({ pressed }) => [
            styles.btnSecondary,
            pressed && styles.btnPressed,
          ]}
        >
          <Text style={styles.btnSecondaryText}>
            {tr(language, "Xoa nhat ky dong bo", "Clear sync log")}
          </Text>
        </Pressable>
      )}

      <ThemedText style={styles.footerNote} darkColor={ui.textSecondary}>
        {tr(
          language,
          "Ứng dụng này không thực hiện phân tích y tế. Chỉ giải mã raw BLE theo tiêu chuẩn GATT và gửi dữ liệu thô lên backend để xử lý.",
          "This app does not perform medical diagnosis. It only decodes raw BLE payloads with GATT standards and sends raw data to backend processing.",
        )}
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
  language,
}: {
  device: {
    id: string;
    name: string | null;
    localName: string | null;
    rssi: number | null;
    serviceUUIDs: string[];
  };
  isConnected: boolean;
  disabled: boolean;
  onPress: () => void;
  ui: {
    textPrimary: string;
    textSecondary: string;
    cardBackground: string;
    divider: string;
  };
  language: Language;
}) {
  const displayName =
    device.name || device.localName || tr(language, "(Không tên)", "(Unnamed)");
  const rssi = device.rssi ?? -999;
  const proximity =
    rssi >= -60
      ? tr(language, "Gần", "Near")
      : rssi >= -75
        ? tr(language, "Trung bình", "Medium")
        : tr(language, "Xa", "Far");
  const kind = DEVICE_KIND_TEXT[language][detectDeviceKind(device)];
  const advertised =
    device.serviceUUIDs.length > 0
      ? device.serviceUUIDs
      : [
          tr(
            language,
            "(không có advertised service UUID)",
            "(no advertised service UUID)",
          ),
        ];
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
      ]}
    >
      <View style={styles.deviceRowInner}>
        <View style={styles.deviceTopRow}>
          <Text style={[styles.deviceName, { color: ui.textPrimary }]}>
            {displayName}
          </Text>
          <View style={styles.rssiPill}>
            <Text style={styles.rssiText}>
              {device.rssi ?? "—"} dBm · {proximity}
            </Text>
          </View>
        </View>
        <View style={styles.typeBadgeRow}>
          <View style={styles.typeBadge}>
            <Text style={styles.typeBadgeText}>{kind.label}</Text>
          </View>
        </View>
        <Text style={[styles.devicePurpose, { color: ui.textSecondary }]}>
          {tr(language, "Công dụng", "Purpose")}: {kind.purpose}
        </Text>
        <Text style={[styles.uuidLabel, { color: ui.textSecondary }]}>
          Capability Tags (
          {isConnected
            ? tr(language, "đầy đủ", "full")
            : tr(language, "chính", "primary")}
          ):
        </Text>
        {capabilityTags.length > 0 ? (
          <View style={styles.capabilityWrap}>
            {capabilityTags.map((tag) => (
              <View
                key={tag.id}
                style={[styles.capabilityChip, { backgroundColor: ui.divider }]}
              >
                <Text
                  style={[styles.capabilityChipText, { color: ui.textPrimary }]}
                >
                  {tag.label}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={[styles.deviceMeta, { color: ui.textSecondary }]}>
            {tr(
              language,
              "Chưa có tag phù hợp từ advertised service UUID.",
              "No matching capability tags from advertised service UUIDs yet.",
            )}
          </Text>
        )}
        <Text style={[styles.deviceMeta, { color: ui.textSecondary }]}>
          {tr(
            language,
            "Chạm để connect và discover services",
            "Tap to connect and discover services",
          )}
        </Text>
        <Text selectable style={[styles.deviceId, { color: ui.textSecondary }]}>
          {tr(language, "Mã thiết bị", "Device ID")}: {device.id}
        </Text>
        <Text style={[styles.uuidLabel, { color: ui.textSecondary }]}>
          {tr(language, "Advertised Service UUIDs", "Advertised Service UUIDs")}
          :
        </Text>
        <Text
          selectable
          numberOfLines={4}
          style={[styles.deviceId, { color: ui.textSecondary }]}
        >
          {advertised.join(" | ")}
        </Text>
      </View>
    </Pressable>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const isDark = useColorScheme() === "dark";
  const color1 = isDark ? "#94a3b8" : "#475569";
  const color2 = isDark ? "#f8fafc" : "#0f172a";
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: color1 }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: color2 }]}>{value}</Text>
    </View>
  );
}

function MiniKpi({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "ok" | "warn" | "idle";
}) {
  const isDark = useColorScheme() === "dark";
  const text1 = isDark ? "#cbd5e1" : "#475569";
  const text2 = isDark ? "#ffffff" : "#0f172a";
  return (
    <View
      style={[
        styles.kpiItem,
        {
          backgroundColor: isDark
            ? "rgba(30,30,40,0.6)"
            : "rgba(255,255,255,0.65)",
        },
      ]}
    >
      <View
        style={[
          styles.kpiDot,
          tone === "ok"
            ? styles.dotOk
            : tone === "warn"
              ? styles.dotWarn
              : styles.dotIdle,
        ]}
      />
      <Text style={[styles.kpiLabel, { color: text1 }]}>{label}</Text>
      <Text style={[styles.kpiValue, { color: text2 }]}>{value}</Text>
    </View>
  );
}

function FlowStepCard({
  language,
  step,
  title,
  state,
  detail,
}: {
  language: Language;
  step: string;
  title: string;
  state: "DONE" | "IN_PROGRESS" | "READY" | "ARMED";
  detail: string;
}) {
  const isDark = useColorScheme() === "dark";
  const textPrimary = isDark ? "#f8fafc" : "#0f172a";
  const textSecondary = isDark ? "#94a3b8" : "#475569";
  const borderCol = isDark ? "rgba(255,255,255,0.1)" : "rgba(120,120,120,0.35)";
  const stateLabel =
    state === "DONE"
      ? tr(language, "Hoàn tất", "Done")
      : state === "IN_PROGRESS"
        ? tr(language, "Đang thực hiện", "In progress")
        : state === "ARMED"
          ? tr(language, "Sẵn sàng", "Armed")
          : tr(language, "Chờ", "Ready");
  return (
    <View style={[styles.flowItem, { borderColor: borderCol }]}>
      <View style={styles.flowTop}>
        <Text style={styles.flowStep}>{step}</Text>
        <Text style={[styles.flowTitle, { color: textPrimary }]}>{title}</Text>
        <View
          style={[
            styles.flowStatePill,
            state === "DONE"
              ? styles.pillOk
              : state === "IN_PROGRESS"
                ? styles.pillWarn
                : state === "ARMED"
                  ? styles.pillInfo
                  : styles.pillIdle,
          ]}
        >
          <Text style={styles.pillText}>{stateLabel}</Text>
        </View>
      </View>
      <Text style={[styles.flowDetail, { color: textSecondary }]}>
        {detail}
      </Text>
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
    backgroundColor: "rgba(10, 126, 164, 0.1)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 126, 164, 0.35)",
  },
  title: { marginBottom: 6, fontSize: 30, lineHeight: 32 },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  headerInfo: { flex: 1, minWidth: 0, paddingRight: 6 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    maxWidth: 128,
    alignSelf: "flex-start",
    flexShrink: 1,
  },
  pillText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.4,
    color: "#fff",
    textAlign: "center",
  },
  pillOk: { backgroundColor: "#0a7ea4" },
  pillWarn: { backgroundColor: "#b26a00" },
  pillInfo: { backgroundColor: "#0f766e" },
  pillIdle: { backgroundColor: "#6b7280" },
  sub: {
    opacity: 0.9,
    marginBottom: 0,
    fontSize: 13,
    lineHeight: 20,
    maxWidth: 280,
  },
  kpiGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  kpiItem: {
    width: "48%",
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.65)",
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(120,120,120,0.25)",
    gap: 2,
  },
  kpiDot: { width: 8, height: 8, borderRadius: 99, marginBottom: 2 },
  dotOk: { backgroundColor: "#0a7ea4" },
  dotWarn: { backgroundColor: "#b26a00" },
  dotIdle: { backgroundColor: "#6b7280" },
  kpiLabel: { fontSize: 11, opacity: 0.75, fontWeight: "600" },
  kpiValue: { fontSize: 16, fontWeight: "800", color: "#0f172a" },
  card: {
    borderRadius: 14,
    padding: 14,
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(120,120,120,0.35)",
  },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  rowLabel: { flex: 1, opacity: 0.8, fontSize: 13 },
  rowValue: { flex: 1, textAlign: "right", fontWeight: "600", fontSize: 13 },
  errorBox: { padding: 10, borderRadius: 10, backgroundColor: "#ffebee" },
  errorText: { color: "#b00020" },
  sectionHeader: { fontSize: 13, opacity: 0.85 },
  flowItem: {
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(120,120,120,0.35)",
    gap: 6,
  },
  flowTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  flowStep: { fontSize: 12, fontWeight: "800", color: "#0a7ea4", width: 56 },
  flowTitle: { flex: 1, fontSize: 13, fontWeight: "700" },
  flowStatePill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  flowDetail: { fontSize: 12, opacity: 0.82, lineHeight: 18 },
  metricSelectorWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 10,
  },
  metricSelectorButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: "#f0f0f0",
    borderWidth: 1,
    borderColor: "#d0d0d0",
  },
  metricSelectorButtonActive: {
    backgroundColor: "#0a7ea4",
    borderColor: "#0a7ea4",
  },
  metricSelectorButtonText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#333",
  },
  metricSelectorButtonTextActive: {
    color: "#fff",
    fontWeight: "700",
  },
  actions: { gap: 10, marginTop: 8 },
  btnPrimary: {
    backgroundColor: "#0a7ea4",
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  btnDisabled: { opacity: 0.55 },
  btnPressed: { opacity: 0.88 },
  btnRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  btnPrimaryText: { color: "#fff", fontWeight: "700", fontSize: 16 },
  btnSecondary: {
    borderWidth: 1,
    borderColor: "rgba(10, 126, 164, 0.7)",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: "center",
  },
  btnSecondaryText: { color: "#0a7ea4", fontWeight: "700", fontSize: 15 },
  sectionTitle: { marginTop: 12, marginBottom: 4 },
  chartWrap: { height: 220, marginVertical: 8 },
  monoCard: {
    borderRadius: 12,
    padding: 12,
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#ccc",
  },
  monoLabel: { fontSize: 12, opacity: 0.75, fontWeight: "600" },
  monoSmall: {
    fontSize: 11,
    fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
  },
  logRow: {
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "#ccc",
    gap: 4,
  },
  logTime: { fontSize: 11, opacity: 0.7 },
  logMain: { fontSize: 13, fontWeight: "600" },
  logHex: {
    fontSize: 10,
    fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
    opacity: 0.85,
  },
  footerNote: { marginTop: 16, fontSize: 12, opacity: 0.7 },
  listHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
  },
  sectionTitleFlat: { marginTop: 0, marginBottom: 0 },
  listHint: { fontSize: 12, opacity: 0.8, marginBottom: 6 },
  kindWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 4 },
  kindPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
  },
  kindPillText: { fontSize: 11, fontWeight: "700", color: "#0f172a" },
  supportedWrap: { gap: 8, marginTop: 6 },
  supportedItem: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#d8e2ee",
    backgroundColor: "#f8fbff",
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 3,
  },
  supportedTitle: { fontSize: 12, fontWeight: "800", color: "#0f172a" },
  supportedPurpose: { fontSize: 12, color: "#475569", lineHeight: 17 },
  emptyList: { fontSize: 13, opacity: 0.7, fontStyle: "italic" },
  deviceRow: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#ccc",
    borderRadius: 10,
    marginBottom: 8,
    overflow: "hidden",
  },
  deviceRowPressed: { opacity: 0.92 },
  deviceRowInner: { padding: 12, gap: 4 },
  deviceTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  deviceName: { fontSize: 16, fontWeight: "700" },
  typeBadgeRow: { marginTop: 2, marginBottom: 2 },
  typeBadge: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(10, 126, 164, 0.14)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  typeBadgeText: { fontSize: 11, fontWeight: "800", color: "#0a7ea4" },
  devicePurpose: { fontSize: 12, fontStyle: "italic" },
  deviceMeta: { fontSize: 12, opacity: 0.75 },
  rssiPill: {
    backgroundColor: "rgba(10, 126, 164, 0.12)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  rssiText: { fontSize: 11, fontWeight: "700", color: "#0a7ea4" },
  uuidLabel: { fontSize: 11, fontWeight: "700", marginTop: 2 },
  deviceId: {
    fontSize: 11,
    fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
    opacity: 0.85,
  },
  capabilityWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
  },
  capabilityChip: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
  },
  capabilityChipText: { fontSize: 10, fontWeight: "800", color: "#0f172a" },
  capabilitySignals: { fontSize: 10, color: "#64748b", lineHeight: 15 },
});
