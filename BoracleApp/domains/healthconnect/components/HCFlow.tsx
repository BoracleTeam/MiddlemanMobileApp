/**
 * HCFlow — data pipeline flow card (4 steps).
 * Part of HealthConnectDashboard.
 */
import React from "react";
import { StyleSheet, Text, View, type ViewStyle } from "react-native";

type FlowState = "READY" | "IN_PROGRESS" | "DONE" | "ARMED" | "ERROR";

type HCTheme = {
  cardBackground: string;
  cardBorder: string;
  textPrimary: string;
  textSecondary: string;
  divider: string;
};

type HCFlowProps = {
  flow1: FlowState;
  flow2: FlowState;
  flow3: FlowState;
  flow4: FlowState;
  language: "vi" | "en";
  ui: HCTheme;
};

const STEP_DEFS_VI = [
  { step: "Bước 1", title: "Cấp quyền", detail: "Ủy quyền Health Connect để app đọc dữ liệu sức khỏe từ nền tảng Android." },
  { step: "Bước 2", title: "Lấy dữ liệu", detail: "Kéo bản ghi mới nhất từ HC SDK (Nhịp tim, SpO₂, Huyết áp, Bước chân, Giấc ngủ...)" },
  { step: "Bước 3", title: "Đóng gói payload", detail: "Chuẩn hóa thành format Boracle (metric_type, value, unit, timestamp ISO, source)." },
  { step: "Bước 4", title: "Gửi lên Backend", detail: "POST lên /processing/ingest/v1. Tự động retry với exponential backoff (1→2→4→...30 phút)." },
];

const STEP_DEFS_EN = [
  { step: "Step 1", title: "Permission", detail: "Authorize Health Connect to allow the app to read health data from the Android platform." },
  { step: "Step 2", title: "Fetch Metrics", detail: "Pull latest records from HC SDK (Heart Rate, SpO₂, Blood Pressure, Steps, Sleep...)" },
  { step: "Step 3", title: "Pack Payload", detail: "Normalize records into Boracle format (metric_type, value, unit, ISO timestamp, source)." },
  { step: "Step 4", title: "Upload to Backend", detail: "POST to /processing/ingest/v1. Auto-retry with exponential backoff (1→2→4→...30 min)." },
];

const STATE_LABEL_VI: Record<FlowState, string> = {
  DONE: "Hoàn tất",
  IN_PROGRESS: "Đang thực hiện",
  ARMED: "Sẵn sàng",
  ERROR: "Lỗi",
  READY: "Chờ",
};

const STATE_LABEL_EN: Record<FlowState, string> = {
  DONE: "Done",
  IN_PROGRESS: "In progress",
  ARMED: "Armed",
  ERROR: "Error",
  READY: "Ready",
};

function FlowStepCard({
  step,
  title,
  state,
  detail,
  pillOk,
  pillWarn,
  pillInfo,
  pillIdle,
  pillTxt,
}: {
  step: string;
  title: string;
  state: FlowState;
  detail: string;
  pillOk: ViewStyle;
  pillWarn: ViewStyle;
  pillInfo: ViewStyle;
  pillIdle: ViewStyle;
  pillTxt: string;
}) {
  return (
    <View style={fl.item}>
      <View style={fl.top}>
        <Text style={fl.step}>{step}</Text>
        <Text style={fl.title}>{title}</Text>
        <View
          style={[
            fl.pill,
            state === "DONE" ? pillOk
              : state === "IN_PROGRESS" ? pillWarn
              : state === "ARMED" ? pillInfo
              : pillIdle,
          ]}
        >
          <Text style={fl.pillText}>{pillTxt}</Text>
        </View>
      </View>
      <Text style={fl.detail}>{detail}</Text>
    </View>
  );
}

export function HCFlow({ flow1, flow2, flow3, flow4, language, ui }: HCFlowProps) {
  const vi = language === "vi";
  const steps = vi ? STEP_DEFS_VI : STEP_DEFS_EN;
  const labelVi = STATE_LABEL_VI;
  const labelEn = STATE_LABEL_EN;
  const getLabel = (s: FlowState) => (vi ? labelVi[s] : labelEn[s]);
  const flows = [flow1, flow2, flow3, flow4];

  return (
    <View style={[s.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      <Text style={[s.title, { color: ui.textPrimary }]}>
        {vi ? "Luồng dữ liệu" : "Data Pipeline"}
      </Text>

      {steps.map((def, i) => (
        <FlowStepCard
          key={i}
          step={def.step}
          title={def.title}
          state={flows[i]}
          detail={def.detail}
          pillTxt={getLabel(flows[i])}
          pillOk={s.pillOk}
          pillWarn={s.pillWarn}
          pillInfo={s.pillInfo}
          pillIdle={s.pillIdle}
        />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 14, padding: 14, borderWidth: 1, gap: 6 },
  title: { fontSize: 13, fontWeight: "700", marginBottom: 6 },
  pillOk: { backgroundColor: "#0a7ea4" },
  pillWarn: { backgroundColor: "#b26a00" },
  pillInfo: { backgroundColor: "#0f766e" },
  pillIdle: { backgroundColor: "#6b7280" },
});

const fl = StyleSheet.create({
  item: {
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(120,120,120,0.25)",
    gap: 5,
  },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  step: { fontSize: 11, fontWeight: "800", color: "#0a7ea4", width: 56 },
  title: { flex: 1, fontSize: 13, fontWeight: "700" },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 10, fontWeight: "800", color: "#fff" },
  detail: { fontSize: 12, opacity: 0.82, lineHeight: 17 },
});
