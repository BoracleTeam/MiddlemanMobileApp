import { MaterialIcons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useColorScheme } from "@/hooks/use-color-scheme";
import {
  mapHCMetricsToIngestPayloadV1,
  type HCIngestEnvelopeV1,
} from "@/shared/ingest/hcIngestMapper";
import { useAppPreferences } from "@/shared/preferences/AppPreferencesContext";
import {
  useHealthConnectStream,
  type SyncLogEntry,
} from "../hooks/useHealthConnectStream";

// ---------------------------------------------------------------------------
// types
// ---------------------------------------------------------------------------
type Language = "vi" | "en";
type FlowState = "READY" | "IN_PROGRESS" | "DONE" | "ARMED" | "ERROR";

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function tr(lang: Language, vi: string, en: string) {
  return lang === "vi" ? vi : en;
}

function formatAgo(ts: number | null, lang: Language) {
  if (!ts) return "-";
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return lang === "vi" ? s + "s trước" : s + "s ago";
  if (s < 3600)
    return lang === "vi"
      ? Math.floor(s / 60) + "m trước"
      : Math.floor(s / 60) + "m ago";
  if (s < 86400)
    return lang === "vi"
      ? Math.floor(s / 3600) + "h trước"
      : Math.floor(s / 3600) + "h ago";
  return lang === "vi"
    ? Math.floor(s / 86400) + "ngày trước"
    : Math.floor(s / 86400) + "d ago";
}

function formatClock(ts: number) {
  return new Date(ts).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function fmtVal(value: number, type: string): string {
  switch (type) {
    case "HEART_RATE":
      return Math.round(value) + " bpm";
    case "BLOOD_PRESSURE":
      return Math.round(value) + " mmHg";
    case "SPO2":
      return Math.round(value) + "%";
    case "STEPS":
      return Math.round(value).toLocaleString();
    case "CALORIES":
      return Math.round(value) + " kcal";
    case "DISTANCE":
      return (value / 1000).toFixed(2) + " km";
    default:
      return String(Math.round(value));
  }
}

type MCfg = {
  label: string;
  labelVi: string;
  icon: React.ComponentProps<typeof MaterialIcons>["name"];
  color: string;
  bg: string;
  desc: string;
  descVi: string;
};

const MCFG: Record<string, MCfg> = {
  HEART_RATE: {
    label: "Heart Rate",
    labelVi: "Nhịp tim",
    icon: "favorite",
    color: "#E53935",
    bg: "#FFEBEE",
    desc: "integer (bpm), range 30-250",
    descVi: "số nguyên (bpm), khoảng 30-250",
  },
  BLOOD_PRESSURE: {
    label: "Blood Pressure",
    labelVi: "Huyết áp",
    icon: "health-and-safety",
    color: "#D81B60",
    bg: "#FCE4EC",
    desc: "float (mmHg), systolic value",
    descVi: "float (mmHg), giá trị tâm thu",
  },
  SPO2: {
    label: "SpO₂",
    labelVi: "SpO₂",
    icon: "air",
    color: "#0288D1",
    bg: "#E1F5FE",
    desc: "float (%), range 0-100",
    descVi: "float (%), khoảng 0-100",
  },
  STEPS: {
    label: "Steps",
    labelVi: "Số bước",
    icon: "directions-walk",
    color: "#2E7D32",
    bg: "#E8F5E9",
    desc: "integer, cumulative period",
    descVi: "số nguyên, lũy kế trong kỳ",
  },
  CALORIES: {
    label: "Calories",
    labelVi: "Calo",
    icon: "local-fire-department",
    color: "#E64A19",
    bg: "#FBE9E7",
    desc: "float (kcal), active calories burned",
    descVi: "float (kcal), calo hoạt động",
  },
  DISTANCE: {
    label: "Distance",
    labelVi: "Quãng đường",
    icon: "route",
    color: "#6A1B9A",
    bg: "#F3E5F5",
    desc: "float (meters), walked/run",
    descVi: "float (mét), đi/chạy",
  },
};

function getCfg(type: string): MCfg {
  return (
    MCFG[type] ?? {
      label: type,
      labelVi: type,
      icon: "monitor-heart",
      color: "#0a7ea4",
      bg: "#E3F2FD",
      desc: "",
      descVi: "",
    }
  );
}

// ---------------------------------------------------------------------------
// sub-components
// ---------------------------------------------------------------------------
function MiniKpi({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "ok" | "warn" | "idle";
}) {
  const c = tone === "ok" ? "#0a7ea4" : tone === "warn" ? "#b26a00" : "#6b7280";
  return (
    <View style={kpi.cell}>
      <View style={[kpi.dot, { backgroundColor: c }]} />
      <Text style={kpi.lbl}>{label}</Text>
      <Text style={kpi.val}>{value}</Text>
    </View>
  );
}
const kpi = StyleSheet.create({
  cell: {
    width: "48%",
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.65)",
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(120,120,120,0.25)",
    gap: 2,
  },
  dot: { width: 8, height: 8, borderRadius: 99, marginBottom: 2 },
  lbl: { fontSize: 11, opacity: 0.75, fontWeight: "600" },
  val: { fontSize: 16, fontWeight: "800", color: "#0f172a" },
});

function Row({
  label,
  value,
  ui,
}: {
  label: string;
  value: string;
  ui: { textPrimary: string; textSecondary: string; divider: string };
}) {
  return (
    <View style={[row.r, { borderBottomColor: ui.divider }]}>
      <ThemedText style={[row.lbl, { color: ui.textSecondary }]}>
        {label}
      </ThemedText>
      <ThemedText
        style={[row.val, { color: ui.textPrimary }]}
        numberOfLines={1}
      >
        {value}
      </ThemedText>
    </View>
  );
}
const row = StyleSheet.create({
  r: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  lbl: { flex: 1, opacity: 0.8, fontSize: 13 },
  val: { flex: 1, textAlign: "right", fontWeight: "600", fontSize: 13 },
});

function FlowStepCard({
  lang,
  step,
  title,
  state,
  detail,
}: {
  lang: Language;
  step: string;
  title: string;
  state: FlowState;
  detail: string;
}) {
  const stateLabel =
    state === "DONE"
      ? tr(lang, "Hoàn tất", "Done")
      : state === "IN_PROGRESS"
        ? tr(lang, "Đang thực hiện", "In progress")
        : state === "ARMED"
          ? tr(lang, "Sẵn sàng", "Armed")
          : state === "ERROR"
            ? tr(lang, "Lỗi", "Error")
            : tr(lang, "Chờ", "Ready");
  return (
    <View style={fl.item}>
      <View style={fl.top}>
        <Text style={fl.step}>{step}</Text>
        <Text style={fl.title}>{title}</Text>
        <View
          style={[
            fl.pill,
            state === "DONE"
              ? fl.pillOk
              : state === "IN_PROGRESS"
                ? fl.pillWarn
                : state === "ARMED"
                  ? fl.pillInfo
                  : fl.pillIdle,
          ]}
        >
          <Text style={fl.pillTxt}>{stateLabel}</Text>
        </View>
      </View>
      <Text style={fl.detail}>{detail}</Text>
    </View>
  );
}
const fl = StyleSheet.create({
  item: {
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(120,120,120,0.25)",
    gap: 6,
  },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  step: { fontSize: 12, fontWeight: "800", color: "#0a7ea4", width: 56 },
  title: { flex: 1, fontSize: 13, fontWeight: "700" },
  pill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  pillTxt: { fontSize: 10, fontWeight: "800", color: "#fff" },
  pillOk: { backgroundColor: "#0a7ea4" },
  pillWarn: { backgroundColor: "#b26a00" },
  pillInfo: { backgroundColor: "#0f766e" },
  pillIdle: { backgroundColor: "#6b7280" },
  detail: { fontSize: 12, opacity: 0.82, lineHeight: 18 },
});

function SyncRow({ entry, lang }: { entry: SyncLogEntry; lang: Language }) {
  const ok = entry.status === "success";
  return (
    <View style={sr.row}>
      <View style={[sr.dot, { backgroundColor: ok ? "#0a7ea4" : "#b00020" }]} />
      <View style={sr.flex1}>
        <Text style={sr.time}>{formatClock(entry.ts)}</Text>
        {entry.error ? (
          <Text style={sr.err} numberOfLines={1}>
            {entry.error}
          </Text>
        ) : null}
      </View>
      <Text style={[sr.badge, { color: ok ? "#0a7ea4" : "#b00020" }]}>
        {ok
          ? entry.count + " " + tr(lang, "chỉ số", "metrics")
          : tr(lang, "Lỗi", "Error")}
      </Text>
    </View>
  );
}
const sr = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(120,120,120,0.2)",
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  flex1: { flex: 1 },
  time: { fontSize: 12, fontWeight: "600", color: "#475569" },
  err: { fontSize: 11, color: "#b00020", marginTop: 1 },
  badge: { fontSize: 11, fontWeight: "700" },
});

// ---------------------------------------------------------------------------
// main component
// ---------------------------------------------------------------------------
export default function HealthConnectDashboard() {
  const colorScheme = useColorScheme();
  const { language } = useAppPreferences();
  const lang = (language ?? "vi") as Language;

  // Build a preview of the actual envelope JSON sent to BE whenever metrics update
  const [envelopePreview, setEnvelopePreview] =
    useState<HCIngestEnvelopeV1 | null>(null);

  const {
    isAuthorized,
    metrics,
    lastSyncTime,
    syncStatus,
    isLoading,
    error,
    requestSync,
    syncLog,
    beUploadStatus,
    beUploadLog,
    lastBeUploadTime,
  } = useHealthConnectStream();

  useEffect(() => {
    if (metrics.length === 0) {
      setEnvelopePreview(null);
      return;
    }
    mapHCMetricsToIngestPayloadV1(metrics)
      .then((p) => setEnvelopePreview(p.envelope))
      .catch(() => {});
  }, [metrics]);

  const ui = useMemo(
    () => ({
      pageBackground: colorScheme === "dark" ? "#0f172a" : "#eef3f9",
      cardBackground: colorScheme === "dark" ? "#1e293b" : "#ffffff",
      cardBorder: colorScheme === "dark" ? "#334155" : "#d8e2ee",
      heroBackground: colorScheme === "dark" ? "#1e293b" : "#e5f2fa",
      heroBorder: colorScheme === "dark" ? "#0369a1" : "#b8d8ea",
      textPrimary: colorScheme === "dark" ? "#f1f5f9" : "#0f172a",
      textSecondary: colorScheme === "dark" ? "#94a3b8" : "#475569",
      monoBackground: colorScheme === "dark" ? "#0f172a" : "#f8fafc",
      divider: colorScheme === "dark" ? "#334155" : "#e2e8f0",
      tint: "#0a7ea4",
    }),
    [colorScheme],
  );

  if (Platform.OS !== "android") {
    return (
      <View style={[s.center, { backgroundColor: ui.pageBackground }]}>
        <MaterialIcons
          name="phone-android"
          size={44}
          color={ui.textSecondary}
        />
        <ThemedText style={[s.unavailTxt, { color: ui.textSecondary }]}>
          {tr(
            lang,
            "Health Connect chỉ hỗ trợ Android",
            "Health Connect is Android only",
          )}
        </ThemedText>
      </View>
    );
  }

  const isSyncing = syncStatus === "syncing";
  const isSyncOk = syncStatus === "success";
  const statusPill = isSyncing
    ? tr(lang, "ĐANG ĐỒNG BỘ", "SYNCING")
    : isAuthorized
      ? tr(lang, "ĐÃ KẾT NỐI", "CONNECTED")
      : tr(lang, "CHƯA KẾT NỐI", "DISCONNECTED");

  const flow1: FlowState = isLoading
    ? "IN_PROGRESS"
    : isAuthorized
      ? "DONE"
      : "READY";
  const flow2: FlowState = isSyncing
    ? "IN_PROGRESS"
    : metrics.length > 0
      ? "DONE"
      : "READY";
  const flow3: FlowState =
    isSyncing && metrics.length > 0
      ? "IN_PROGRESS"
      : syncLog.length > 0 && syncLog[0].status === "success"
        ? "DONE"
        : "READY";
  const flow4: FlowState =
    beUploadStatus === "uploading"
      ? "IN_PROGRESS"
      : beUploadStatus === "success"
        ? "DONE"
        : beUploadStatus === "error"
          ? "READY"
          : beUploadLog.length > 0 && beUploadLog[0].status === "success"
            ? "DONE"
            : "ARMED";

  return (
    <ScrollView
      style={[s.scroll, { backgroundColor: ui.pageBackground }]}
      contentContainerStyle={s.scrollContent}
      keyboardShouldPersistTaps="handled"
    >
      {/* === HERO === */}
      <View
        style={[
          s.heroCard,
          { backgroundColor: ui.heroBackground, borderColor: ui.heroBorder },
        ]}
      >
        <View style={s.headerRow}>
          <View style={s.headerInfo}>
            <ThemedText
              type="title"
              style={[s.title, { color: ui.textPrimary }]}
            >
              {tr(lang, "Bảng điều khiển sức khỏe", "Health Connect Dashboard")}
            </ThemedText>
            <ThemedText style={[s.sub, { color: ui.textSecondary }]}>
              {tr(
                lang,
                "Ứng dụng đọc dữ liệu sức khỏe từ Android Health Connect, chuẩn hóa theo payload Boracle và đồng bộ lên backend xử lý.",
                "App reads health data from Android Health Connect, normalizes into Boracle payload format, and syncs to backend processing.",
              )}
            </ThemedText>
          </View>
          <View
            style={[
              s.pill,
              isSyncing ? s.pillWarn : isAuthorized ? s.pillOk : s.pillIdle,
            ]}
          >
            <Text style={s.pillText} numberOfLines={1}>
              {statusPill}
            </Text>
          </View>
        </View>
        <View style={s.kpiGrid}>
          <MiniKpi
            label={tr(lang, "Kết nối", "Connection")}
            value={
              isLoading
                ? "..."
                : isAuthorized
                  ? tr(lang, "Có", "Yes")
                  : tr(lang, "Không", "No")
            }
            tone={isAuthorized ? "ok" : "idle"}
          />
          <MiniKpi
            label={tr(lang, "Chỉ số", "Metrics")}
            value={String(metrics.length)}
            tone={metrics.length > 0 ? "ok" : "idle"}
          />
          <MiniKpi
            label={tr(lang, "Đồng bộ cuối", "Last sync")}
            value={formatAgo(lastSyncTime, lang)}
            tone={lastSyncTime ? "ok" : "idle"}
          />
          <MiniKpi
            label={tr(lang, "Gửi BE", "BE Upload")}
            value={lastBeUploadTime ? formatAgo(lastBeUploadTime, lang) : "--"}
            tone={
              beUploadLog.length > 0 && beUploadLog[0].status === "success"
                ? "ok"
                : beUploadStatus === "error"
                  ? "warn"
                  : "idle"
            }
          />
        </View>
      </View>

      {/* === SNAPSHOT === */}
      <ThemedView
        style={[
          s.card,
          { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
        ]}
      >
        <ThemedText
          type="defaultSemiBold"
          style={[s.sectionHeader, { color: ui.textPrimary }]}
        >
          {tr(lang, "Ảnh chụp hiện tại", "Current snapshot")}
        </ThemedText>
        <Row
          label={tr(lang, "Trạng thái", "Status")}
          value={
            isLoading
              ? tr(lang, "Đang kiểm tra...", "Checking...")
              : isAuthorized
                ? tr(lang, "Đã cấp quyền", "Authorized")
                : tr(lang, "Chưa kết nối", "Not connected")
          }
          ui={ui}
        />
        <Row
          label={tr(lang, "Đồng bộ", "Sync status")}
          value={syncStatus}
          ui={ui}
        />
        <Row
          label={tr(lang, "Số chỉ số", "Metrics count")}
          value={String(metrics.length)}
          ui={ui}
        />
        <Row
          label={tr(lang, "Lần sync gần nhất", "Last synced")}
          value={formatAgo(lastSyncTime, lang)}
          ui={ui}
        />
        <Row
          label={tr(lang, "Lịch sử sync", "Sync log entries")}
          value={String(syncLog.length)}
          ui={ui}
        />
      </ThemedView>

      {!!error && (
        <ThemedView style={s.errorBox} lightColor="#ffebee" darkColor="#2d1010">
          <ThemedText style={s.errorText}>{error}</ThemedText>
        </ThemedView>
      )}

      {/* === CONNECTION === */}
      <ThemedView
        style={[
          s.card,
          {
            backgroundColor: ui.cardBackground,
            borderColor: isAuthorized ? "rgba(10,126,164,0.35)" : ui.cardBorder,
          },
        ]}
      >
        <ThemedText
          type="defaultSemiBold"
          style={[s.sectionHeader, { color: ui.textPrimary }]}
        >
          {tr(lang, "Điều khiển kết nối", "Connection")}
        </ThemedText>
        <View style={s.connRow}>
          <View
            style={[
              s.bigIcon,
              {
                backgroundColor: isAuthorized
                  ? "rgba(10,126,164,0.14)"
                  : "rgba(120,120,120,0.12)",
              },
            ]}
          >
            <MaterialIcons
              name={isAuthorized ? "favorite" : "link-off"}
              size={22}
              color={isAuthorized ? "#0a7ea4" : ui.textSecondary}
            />
          </View>
          <View style={s.flex1}>
            <ThemedText
              type="defaultSemiBold"
              style={{ color: ui.textPrimary }}
            >
              Health Connect
            </ThemedText>
            <View style={s.dotRow}>
              <View
                style={[
                  s.dot,
                  { backgroundColor: isAuthorized ? "#0a7ea4" : "#6b7280" },
                ]}
              />
              <Text
                style={[
                  s.statusTxt,
                  { color: isAuthorized ? "#0a7ea4" : ui.textSecondary },
                ]}
              >
                {isLoading
                  ? tr(lang, "Đang kiểm tra...", "Checking...")
                  : isAuthorized
                    ? tr(lang, "Đã ủy quyền", "Authorized")
                    : tr(lang, "Chưa kết nối", "Not connected")}
              </Text>
            </View>
          </View>
          {isLoading ? (
            <ActivityIndicator size="small" color={ui.tint} />
          ) : isAuthorized ? (
            <View style={s.activeBadge}>
              <MaterialIcons name="check" size={13} color="#0a7ea4" />
              <Text style={s.activeBadgeTxt}>
                {tr(lang, "Hoạt động", "Active")}
              </Text>
            </View>
          ) : (
            <Pressable
              style={({ pressed }) => [
                s.connectBtn,
                isSyncing && s.btnBusy,
                pressed && s.btnPressed,
              ]}
              onPress={() => requestSync()}
              disabled={isSyncing}
            >
              {isSyncing ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <MaterialIcons name="link" size={15} color="#fff" />
              )}
              <Text style={s.connectBtnTxt}>
                {isSyncing
                  ? tr(lang, "Đang kết nối...", "Connecting...")
                  : tr(lang, "Kết nối", "Connect")}
              </Text>
            </Pressable>
          )}
        </View>
        {!isAuthorized && !!error && (
          <View style={s.hintBanner}>
            <MaterialIcons name="open-in-new" size={14} color="#0277BD" />
            <Text style={s.hintTxt}>{error}</Text>
          </View>
        )}
      </ThemedView>

      {/* === FLOW === */}
      <ThemedView
        style={[
          s.card,
          { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
        ]}
      >
        <ThemedText
          type="defaultSemiBold"
          style={[s.sectionHeader, { color: ui.textPrimary }]}
        >
          {tr(lang, "Luồng dữ liệu", "Data Pipeline")}
        </ThemedText>
        <FlowStepCard
          lang={lang}
          step={tr(lang, "Bước 1", "Step 1")}
          title={tr(lang, "Cấp quyền", "Permission")}
          state={flow1}
          detail={tr(
            lang,
            "Ủy quyền Health Connect cho phép app đọc dữ liệu sức khỏe từ nền tảng Android.",
            "Authorize Health Connect to allow the app to read health data from the Android platform.",
          )}
        />
        <FlowStepCard
          lang={lang}
          step={tr(lang, "Bước 2", "Step 2")}
          title={tr(lang, "Lấy dữ liệu", "Fetch Metrics")}
          state={flow2}
          detail={tr(
            lang,
            "Kéo bản ghi mới nhất (Nhịp tim, Bước chân, SpO₂, Huyết áp, Calo, Quãng đường) từ HC SDK.",
            "Pull latest records (Heart Rate, Steps, SpO₂, Blood Pressure, Calories, Distance) from Health Connect SDK.",
          )}
        />
        <FlowStepCard
          lang={lang}
          step={tr(lang, "Bước 3", "Step 3")}
          title={tr(lang, "Đóng gói payload", "Pack Payload")}
          state={flow3}
          detail={tr(
            lang,
            "Chuẩn hóa bản ghi thành định dạng ingest thống nhất Boracle (metric_type, value, unit, timestamp ISO, source).",
            "Normalize records into Boracle unified ingest format (metric_type, value, unit, ISO timestamp, source).",
          )}
        />
        <FlowStepCard
          lang={lang}
          step={tr(lang, "Bước 4", "Step 4")}
          title={tr(lang, "Gửi lên Backend", "Upload to Backend")}
          state={flow4}
          detail={tr(
            lang,
            "POST payload chuẩn Boracle lên /processing/ingest/v1. Tự động retry với exponential backoff (1→2→4→...30 phút). Dedup theo type+timestamp.",
            "POST Boracle-standard payload to /processing/ingest/v1. Auto-retry with exponential backoff (1→2→4→...30 min). Deduped by type+timestamp.",
          )}
        />
      </ThemedView>

      {/* === METRICS === */}
      <ThemedView
        style={[
          s.card,
          { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
        ]}
      >
        <View style={s.sectionTitleRow}>
          <ThemedText
            type="defaultSemiBold"
            style={[s.sectionHeader, { color: ui.textPrimary }]}
          >
            {tr(lang, "Chỉ số sức khỏe", "Health Metrics")}
          </ThemedText>
          {isSyncOk && (
            <View style={s.successPill}>
              <MaterialIcons name="check-circle" size={12} color="#0a7ea4" />
              <Text style={s.successPillTxt}>
                {tr(lang, "Đã đồng bộ", "Synced")}
              </Text>
            </View>
          )}
        </View>
        <ThemedText style={[s.listHint, { color: ui.textSecondary }]}>
          {lastSyncTime
            ? tr(lang, "Đồng bộ gần nhất: ", "Last synced: ") +
              formatAgo(lastSyncTime, lang)
            : tr(lang, "Chưa đồng bộ", "Not synced yet")}
        </ThemedText>
        {!isAuthorized ? (
          <View style={s.blankState}>
            <View style={s.lockCircle}>
              <MaterialIcons
                name="lock-outline"
                size={28}
                color={ui.textSecondary}
              />
            </View>
            <ThemedText style={[s.blankTitle, { color: ui.textSecondary }]}>
              {tr(lang, "Chưa có dữ liệu", "No data yet")}
            </ThemedText>
            <ThemedText style={[s.blankSub, { color: ui.textSecondary }]}>
              {tr(
                lang,
                "Kết nối Health Connect ở trên để xem chỉ số",
                "Connect Health Connect above to view your metrics",
              )}
            </ThemedText>
          </View>
        ) : isLoading ? (
          <View style={s.blankState}>
            <ActivityIndicator size="large" color={ui.tint} />
            <ThemedText style={[s.blankSub, { color: ui.textSecondary }]}>
              {tr(lang, "Đang tải...", "Loading...")}
            </ThemedText>
          </View>
        ) : metrics.length === 0 ? (
          <View style={s.blankState}>
            <MaterialIcons name="inbox" size={36} color={ui.textSecondary} />
            <ThemedText style={[s.blankTitle, { color: ui.textSecondary }]}>
              {tr(lang, "Không tìm thấy dữ liệu", "No data found")}
            </ThemedText>
            <ThemedText style={[s.blankSub, { color: ui.textSecondary }]}>
              {tr(
                lang,
                'Bấm "Đồng bộ ngay" để tải dữ liệu',
                'Tap "Sync Now" to load data',
              )}
            </ThemedText>
          </View>
        ) : (
          <View style={s.metricsGrid}>
            {metrics.map((m, i) => {
              const cfg = getCfg(m.type);
              return (
                <View
                  key={i}
                  style={[s.metricTile, { borderColor: ui.cardBorder }]}
                >
                  <View style={[s.metricIcon, { backgroundColor: cfg.bg }]}>
                    <MaterialIcons
                      name={cfg.icon}
                      size={20}
                      color={cfg.color}
                    />
                  </View>
                  <Text style={[s.metricLabel, { color: ui.textSecondary }]}>
                    {lang === "vi" ? cfg.labelVi : cfg.label}
                  </Text>
                  <Text style={[s.metricValue, { color: cfg.color }]}>
                    {fmtVal(m.value, m.type)}
                  </Text>
                  <Text style={[s.metricTime, { color: ui.textSecondary }]}>
                    {formatAgo(m.timestamp, lang)}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
        {isAuthorized && (
          <>
            <View style={[s.divider, { backgroundColor: ui.divider }]} />
            <Pressable
              style={({ pressed }) => [
                s.syncBtn,
                isSyncing && s.btnBusy,
                pressed && s.btnPressed,
              ]}
              onPress={() => requestSync()}
              disabled={isSyncing}
            >
              {isSyncing ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <MaterialIcons name="sync" size={17} color="#fff" />
              )}
              <Text style={s.syncBtnTxt}>
                {isSyncing
                  ? tr(lang, "Đang đồng bộ...", "Syncing...")
                  : tr(lang, "Đồng bộ ngay", "Sync Now")}
              </Text>
            </Pressable>
          </>
        )}
      </ThemedView>

      {/* === BORACLE STANDARD === */}
      <ThemedView
        style={[
          s.card,
          { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
        ]}
      >
        <ThemedText
          type="defaultSemiBold"
          style={[s.sectionHeader, { color: ui.textPrimary }]}
        >
          {tr(lang, "Chuẩn payload Boracle", "Boracle Payload Standard")}
        </ThemedText>
        <ThemedText style={[s.listHint, { color: ui.textSecondary }]}>
          {tr(
            lang,
            "Mỗi chỉ số từ Health Connect được ánh xạ thành bản ghi ingest thống nhất Boracle gồm 5 trường chuẩn.",
            "Each Health Connect metric is mapped into a Boracle unified ingest record with 5 standard fields.",
          )}
        </ThemedText>
        <View style={s.schemaWrap}>
          {(
            [
              {
                f: "metric_type",
                t: "string (enum)",
                vi: "Loại chỉ số (ví dụ: HEART_RATE)",
                en: "Metric type enum (e.g. HEART_RATE)",
              },
              {
                f: "value",
                t: "number",
                vi: "Giá trị đo được",
                en: "Measured value (float or int)",
              },
              {
                f: "unit",
                t: "string",
                vi: "Đơn vị: bpm, mmHg, %, bước, kcal, m",
                en: "Unit: bpm, mmHg, %, steps, kcal, m",
              },
              {
                f: "timestamp",
                t: "number (ms)",
                vi: "Unix milliseconds (UTC)",
                en: "Unix milliseconds (UTC)",
              },
              {
                f: "source",
                t: "string",
                vi: 'Nguồn: "Health Connect"',
                en: 'Source: "Health Connect"',
              },
            ] as const
          ).map(({ f, t, vi, en }) => (
            <View key={f} style={[s.schemaRow, { borderColor: ui.divider }]}>
              <Text style={[s.schemaField, { color: ui.tint }]}>{f}</Text>
              <Text style={[s.schemaType, { color: ui.textSecondary }]}>
                {t}
              </Text>
              <Text style={[s.schemaDesc, { color: ui.textPrimary }]}>
                {lang === "vi" ? vi : en}
              </Text>
            </View>
          ))}
        </View>
        <ThemedText
          type="defaultSemiBold"
          style={[s.subHeader, { color: ui.textPrimary }]}
        >
          {tr(lang, "Chỉ số được hỗ trợ", "Supported metrics")}
        </ThemedText>
        <View style={s.supportedWrap}>
          {Object.entries(MCFG).map(([key, cfg]) => (
            <View
              key={key}
              style={[
                s.supportedItem,
                {
                  borderColor: ui.cardBorder,
                  backgroundColor: ui.monoBackground,
                },
              ]}
            >
              <View style={s.supportedHdr}>
                <View style={[s.supportedDot, { backgroundColor: cfg.bg }]}>
                  <MaterialIcons name={cfg.icon} size={13} color={cfg.color} />
                </View>
                <Text style={[s.supportedTitle, { color: ui.textPrimary }]}>
                  {lang === "vi" ? cfg.labelVi : cfg.label}
                </Text>
                <Text style={[s.supportedKey, { color: ui.tint }]}>{key}</Text>
              </View>
              <Text style={[s.supportedPurpose, { color: ui.textSecondary }]}>
                {lang === "vi" ? cfg.descVi : cfg.desc}
              </Text>
            </View>
          ))}
        </View>
      </ThemedView>

      {/* === RAW PAYLOAD === */}
      {envelopePreview && (
        <ThemedView
          style={[
            s.card,
            { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
          ]}
        >
          <ThemedText
            type="defaultSemiBold"
            style={[s.sectionHeader, { color: ui.textPrimary }]}
          >
            {tr(
              lang,
              "Payload gửi lên BE (HCIngestEnvelopeV1)",
              "Payload sent to BE (HCIngestEnvelopeV1)",
            )}
          </ThemedText>
          <ThemedText style={[s.listHint, { color: ui.textSecondary }]}>
            {tr(
              lang,
              "JSON thực tế POST lên /processing/ingest/v1. Bao gồm envelope + toàn bộ observations.",
              "Actual JSON POSTed to /processing/ingest/v1. Includes envelope + all observations.",
            )}
          </ThemedText>
          <View
            style={[
              s.monoCard,
              { backgroundColor: ui.monoBackground, borderColor: ui.divider },
            ]}
          >
            <Text style={[s.monoLabel, { color: ui.textSecondary }]}>
              source: HEALTH_CONNECT · {envelopePreview.observations.length}{" "}
              observation{envelopePreview.observations.length !== 1 ? "s" : ""}
            </Text>
            <Text selectable style={[s.monoSmall, { color: ui.textPrimary }]}>
              {JSON.stringify(envelopePreview, null, 2)}
            </Text>
          </View>
        </ThemedView>
      )}

      {/* === PAYLOAD LOG === */}
      <ThemedText
        type="subtitle"
        style={[s.sectionTitle, { color: ui.textPrimary }]}
      >
        {tr(lang, "Nhật ký Payload gần đây", "Recent payload log")} (
        {metrics.length})
      </ThemedText>
      {metrics.length === 0 ? (
        <ThemedText style={{ color: ui.textSecondary }}>—</ThemedText>
      ) : (
        metrics.slice(0, 25).map((m, i) => (
          <ThemedView
            key={i}
            style={[s.logRow, { borderColor: ui.divider }]}
            lightColor={ui.cardBackground}
            darkColor={ui.cardBackground}
          >
            <Text style={[s.logTime, { color: ui.textSecondary }]}>
              {formatAgo(m.timestamp, lang)}
            </Text>
            <Text style={[s.logMain, { color: ui.textPrimary }]}>
              {m.type} · {fmtVal(m.value, m.type)}
            </Text>
            <Text style={[s.logSub, { color: ui.textSecondary }]}>
              {m.source}
            </Text>
          </ThemedView>
        ))
      )}

      {/* === SYNC HISTORY === */}
      <ThemedView
        style={[
          s.card,
          { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
        ]}
      >
        <ThemedText
          type="defaultSemiBold"
          style={[s.sectionHeader, { color: ui.textPrimary }]}
        >
          {tr(lang, "Lịch sử đồng bộ", "Sync History")} ({syncLog.length})
        </ThemedText>
        {syncLog.length === 0 ? (
          <ThemedText style={[s.listHint, { color: ui.textSecondary }]}>
            {tr(
              lang,
              "Chưa có lần đồng bộ nào trong phiên này",
              "No syncs yet this session",
            )}
          </ThemedText>
        ) : (
          syncLog.map((entry, i) => (
            <SyncRow key={i} entry={entry} lang={lang} />
          ))
        )}
        <View style={[s.divider, { backgroundColor: ui.divider }]} />
        <View style={s.snapshotGrid}>
          <View style={s.snapshotItem}>
            <Text style={[s.snapshotVal, { color: ui.textPrimary }]}>
              {syncLog.filter((e) => e.status === "success").length}
            </Text>
            <Text style={[s.snapshotLabel, { color: ui.textSecondary }]}>
              {tr(lang, "Thành công", "Successful")}
            </Text>
          </View>
          <View style={s.snapshotItem}>
            <Text style={[s.snapshotVal, { color: "#b00020" }]}>
              {syncLog.filter((e) => e.status === "error").length}
            </Text>
            <Text style={[s.snapshotLabel, { color: ui.textSecondary }]}>
              {tr(lang, "Lỗi", "Errors")}
            </Text>
          </View>
          <View style={s.snapshotItem}>
            <Text style={[s.snapshotVal, { color: ui.tint }]}>
              {syncLog.reduce((sum, e) => sum + e.count, 0)}
            </Text>
            <Text style={[s.snapshotLabel, { color: ui.textSecondary }]}>
              {tr(lang, "Tổng chỉ số", "Total metrics")}
            </Text>
          </View>
        </View>
      </ThemedView>

      {/* === BE UPLOAD LOG === */}
      <ThemedView
        style={[
          s.card,
          { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
        ]}
      >
        <ThemedText
          type="defaultSemiBold"
          style={[s.sectionHeader, { color: ui.textPrimary }]}
        >
          {tr(lang, "Lịch sử gửi Backend", "Backend Upload Log")} (
          {beUploadLog.length})
        </ThemedText>
        <Row
          label={tr(lang, "Trạng thái gửi", "Upload status")}
          value={beUploadStatus.toUpperCase()}
          ui={ui}
        />
        <Row
          label={tr(lang, "Gửi gần nhất", "Last upload")}
          value={formatAgo(lastBeUploadTime, lang)}
          ui={ui}
        />
        {beUploadLog.length === 0 ? (
          <ThemedText style={[s.listHint, { color: ui.textSecondary }]}>
            {tr(
              lang,
              "Chưa gửi dữ liệu nào lên backend trong phiên này",
              "No uploads to backend yet this session",
            )}
          </ThemedText>
        ) : (
          beUploadLog.slice(0, 20).map((entry, i) => (
            <ThemedView
              key={i}
              style={[s.logRow, { borderColor: ui.divider }]}
              lightColor={ui.cardBackground}
              darkColor={ui.cardBackground}
            >
              <Text style={[s.logTime, { color: ui.textSecondary }]}>
                {formatAgo(entry.ts, lang)}
              </Text>
              <Text
                style={[
                  s.logMain,
                  {
                    color:
                      entry.status === "error" ? "#b00020" : ui.textPrimary,
                  },
                ]}
              >
                {entry.status === "success"
                  ? tr(
                      lang,
                      `Thành công · ${entry.count} chỉ số`,
                      `OK · ${entry.count} metrics`,
                    )
                  : entry.status === "skipped"
                    ? tr(lang, "Bỏ qua (backoff)", "Skipped (backoff)")
                    : tr(
                        lang,
                        `Lỗi · retry #${entry.retryCount}`,
                        `Error · retry #${entry.retryCount}`,
                      )}
              </Text>
              {entry.error ? (
                <Text style={[s.logSub, { color: "#b00020" }]}>
                  {entry.error}
                </Text>
              ) : null}
            </ThemedView>
          ))
        )}
        <View style={[s.divider, { backgroundColor: ui.divider }]} />
        <View style={s.snapshotGrid}>
          <View style={s.snapshotItem}>
            <Text style={[s.snapshotVal, { color: ui.textPrimary }]}>
              {beUploadLog.filter((e) => e.status === "success").length}
            </Text>
            <Text style={[s.snapshotLabel, { color: ui.textSecondary }]}>
              {tr(lang, "Thành công", "Successful")}
            </Text>
          </View>
          <View style={s.snapshotItem}>
            <Text style={[s.snapshotVal, { color: "#b00020" }]}>
              {beUploadLog.filter((e) => e.status === "error").length}
            </Text>
            <Text style={[s.snapshotLabel, { color: ui.textSecondary }]}>
              {tr(lang, "Lỗi", "Errors")}
            </Text>
          </View>
          <View style={s.snapshotItem}>
            <Text style={[s.snapshotVal, { color: ui.tint }]}>
              {beUploadLog.reduce((sum, e) => sum + e.count, 0)}
            </Text>
            <Text style={[s.snapshotLabel, { color: ui.textSecondary }]}>
              {tr(lang, "Tổng chỉ số", "Total metrics")}
            </Text>
          </View>
        </View>
      </ThemedView>

      <ThemedText style={[s.footerNote, { color: ui.textSecondary }]}>
        {tr(
          lang,
          "Ứng dụng này không thực hiện phân tích y tế. Chỉ đọc raw data từ Health Connect theo đủ quyền đã cấp và gửi dữ liệu thô lên backend xử lý.",
          "This app does not perform medical diagnosis. It only reads raw data from Health Connect under granted permissions and sends raw data to backend processing.",
        )}
      </ThemedText>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// styles
// ---------------------------------------------------------------------------
const s = StyleSheet.create({
  scroll: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 40, gap: 10 },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
    padding: 32,
  },
  unavailTxt: { fontSize: 14, textAlign: "center", marginTop: 8 },
  flex1: { flex: 1 },

  heroCard: {
    borderRadius: 18,
    padding: 16,
    gap: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  headerInfo: { flex: 1, minWidth: 0, paddingRight: 6 },
  title: { marginBottom: 6, fontSize: 22, lineHeight: 28, fontWeight: "800" },
  sub: { fontSize: 13, lineHeight: 20, maxWidth: 280, opacity: 0.9 },
  kpiGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },

  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    maxWidth: 130,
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
  pillIdle: { backgroundColor: "#6b7280" },

  card: {
    borderRadius: 14,
    padding: 14,
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sectionHeader: { fontSize: 13, opacity: 0.85 },
  subHeader: { fontSize: 12, opacity: 0.85, marginTop: 8 },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  listHint: { fontSize: 12, lineHeight: 18 },

  errorBox: { padding: 10, borderRadius: 10 },
  errorText: { color: "#b00020" },

  connRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  bigIcon: {
    width: 44,
    height: 44,
    borderRadius: 13,
    justifyContent: "center",
    alignItems: "center",
  },
  dotRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 3 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statusTxt: { fontSize: 12, fontWeight: "600" },
  activeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(10,126,164,0.12)",
    borderRadius: 20,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  activeBadgeTxt: { fontSize: 12, fontWeight: "700", color: "#0a7ea4" },
  connectBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#0a7ea4",
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 22,
    minWidth: 100,
    justifyContent: "center",
  },
  connectBtnTxt: { color: "#fff", fontSize: 13, fontWeight: "700" },
  hintBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#E3F2FD",
    borderRadius: 10,
    padding: 11,
    borderLeftWidth: 3,
    borderLeftColor: "#0288D1",
  },
  hintTxt: { flex: 1, fontSize: 12, color: "#01579B", lineHeight: 18 },

  successPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(10,126,164,0.1)",
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  successPillTxt: { fontSize: 11, fontWeight: "700", color: "#0a7ea4" },
  blankState: { alignItems: "center", paddingVertical: 24, gap: 8 },
  lockCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "rgba(120,120,120,0.12)",
    justifyContent: "center",
    alignItems: "center",
  },
  blankTitle: { fontSize: 14, fontWeight: "600" },
  blankSub: {
    fontSize: 12,
    textAlign: "center",
    maxWidth: 220,
    lineHeight: 17,
  },
  metricsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  metricTile: {
    width: "47%",
    borderRadius: 14,
    padding: 13,
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
  },
  metricIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 2,
  },
  metricLabel: { fontSize: 11, textAlign: "center", fontWeight: "500" },
  metricValue: { fontSize: 18, fontWeight: "800", textAlign: "center" },
  metricTime: { fontSize: 10 },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: -14 },
  syncBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#0a7ea4",
    borderRadius: 12,
    paddingVertical: 13,
  },
  syncBtnTxt: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.3,
  },

  schemaWrap: { gap: 6, marginBottom: 4 },
  schemaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingBottom: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: "baseline",
  },
  schemaField: {
    fontSize: 12,
    fontFamily: "monospace",
    fontWeight: "700",
    minWidth: 95,
  },
  schemaType: { fontSize: 11, minWidth: 80 },
  schemaDesc: { fontSize: 11, flex: 1 },
  supportedWrap: { gap: 8 },
  supportedItem: { borderRadius: 10, borderWidth: 1, padding: 10, gap: 4 },
  supportedHdr: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  supportedDot: {
    width: 26,
    height: 26,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  supportedTitle: { fontSize: 13, fontWeight: "700", flex: 1 },
  supportedKey: { fontSize: 10, fontWeight: "700", fontFamily: "monospace" },
  supportedPurpose: { fontSize: 11, lineHeight: 16, paddingLeft: 34 },

  sectionTitle: { marginTop: 10, marginBottom: 4 },
  monoCard: {
    borderRadius: 12,
    padding: 12,
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  monoLabel: { fontSize: 12, opacity: 0.75, fontWeight: "600" },
  monoSmall: {
    fontSize: 11,
    fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
    lineHeight: 18,
  },
  logRow: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
    marginBottom: 4,
  },
  logTime: { fontSize: 11, opacity: 0.7 },
  logMain: { fontSize: 13, fontWeight: "600" },
  logSub: { fontSize: 11, opacity: 0.75 },

  snapshotGrid: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingTop: 8,
  },
  snapshotItem: { alignItems: "center", gap: 3 },
  snapshotVal: { fontSize: 22, fontWeight: "800" },
  snapshotLabel: { fontSize: 11, fontWeight: "500" },

  footerNote: {
    marginTop: 12,
    fontSize: 12,
    opacity: 0.7,
    lineHeight: 18,
    textAlign: "center",
  },
  btnBusy: { opacity: 0.55 },
  btnPressed: { opacity: 0.88 },
});
