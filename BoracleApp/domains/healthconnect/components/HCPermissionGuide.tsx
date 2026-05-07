/**
 * HCPermissionGuide — guide card shown when user hasn't granted HC permissions.
 * Part of HealthConnectDashboard.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

type HCTheme = {
  cardBackground: string;
  monoBackground: string;
  tint: string;
  textPrimary: string;
  textSecondary: string;
  divider: string;
};

type HCPermissionGuideProps = {
  language: "vi" | "en";
  ui: HCTheme;
};

const STEPS_VI = [
  { n: "1", text: "Bấm nút 'Cấp quyền' bên dưới", icon: "touch-app" },
  { n: "2", text: "Bật tất cả quyền sức khỏe cần thiết", icon: "check-box" },
  { n: "3", text: "Bấm 'Cho phép' để xác nhận", icon: "done" },
  { n: "4", text: "Quay lại app, dữ liệu sẽ tự động đồng bộ", icon: "sync" },
];

const STEPS_EN = [
  { n: "1", text: "Tap the Grant Permission button below", icon: "touch-app" },
  { n: "2", text: "Enable all health permissions you need", icon: "check-box" },
  { n: "3", text: "Tap Allow to confirm", icon: "done" },
  { n: "4", text: "Return to app, data will sync automatically", icon: "sync" },
];

const PREVIEW_METRICS_VI = ["Nhịp tim", "SpO₂", "Huyết áp", "Số bước", "Giấc ngủ", "Cân nặng"];
const PREVIEW_METRICS_EN = ["Heart Rate", "SpO₂", "Blood Pressure", "Steps", "Sleep", "Weight"];

export function HCPermissionGuide({ language, ui }: HCPermissionGuideProps) {
  const vi = language === "vi";
  const steps = vi ? STEPS_VI : STEPS_EN;
  const preview = vi ? PREVIEW_METRICS_VI : PREVIEW_METRICS_EN;

  return (
    <View
      style={[
        s.card,
        { backgroundColor: ui.cardBackground, borderColor: "#FF9800" },
      ]}
    >
      {/* Header */}
      <View style={s.header}>
        <View style={s.iconWrap}>
          <MaterialIcons name="security" size={22} color="#E65100" />
        </View>
        <View style={s.headerText}>
          <Text style={[s.title, { color: "#E65100" }]}>
            {vi ? "Cấp quyền Health Connect" : "Grant Health Connect Permission"}
          </Text>
          <Text style={[s.subtitle, { color: ui.textSecondary }]}>
            {vi
              ? "Bạn cần cấp quyền để app đọc dữ liệu sức khỏe"
              : "Grant permission so the app can read your health data"}
          </Text>
        </View>
      </View>

      {/* Steps */}
      {steps.map(({ n, text, icon }) => (
        <View key={n} style={s.step}>
          <View style={s.stepNum}>
            <Text style={s.stepNumTxt}>{n}</Text>
          </View>
          <MaterialIcons name={icon as any} size={15} color="#E65100" style={{ marginRight: 6 }} />
          <Text style={[s.stepTxt, { color: ui.textPrimary }]}>{text}</Text>
        </View>
      ))}

      {/* Metrics preview */}
      <View style={[s.metricsBox, { borderColor: ui.divider }]}>
        <Text style={[s.metricsTitle, { color: ui.textPrimary }]}>
          {vi ? "Các chỉ số sẽ đọc được" : "Metrics that will be available"}
        </Text>
        <View style={s.chips}>
          {preview.map((m) => (
            <View
              key={m}
              style={[s.chip, { backgroundColor: ui.monoBackground }]}
            >
              <Text style={[s.chipTxt, { color: ui.tint }]}>{m}</Text>
            </View>
          ))}
          <View style={[s.chip, { backgroundColor: ui.monoBackground }]}>
            <Text style={[s.chipTxt, { color: ui.tint }]}>
              +18 {vi ? "loại khác" : "more"}
            </Text>
          </View>
        </View>
      </View>

      {/* CTA */}
      <Pressable
        style={({ pressed }) => [s.cta, pressed && { opacity: 0.85 }]}
        onPress={() => {
          import("../core/HealthConnectSettingsModule").then(({ openHealthConnectSettings }) => {
            openHealthConnectSettings().catch(() => {});
          });
        }}
      >
        <MaterialIcons name="health-and-safety" size={18} color="#fff" />
        <Text style={s.ctaTxt}>
          {vi ? "Mở Health Connect" : "Open Health Connect"}
        </Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 2,
    gap: 12,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  iconWrap: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: "#FFF3E0",
    justifyContent: "center",
    alignItems: "center",
  },
  headerText: { flex: 1 },
  title: { fontSize: 15, fontWeight: "800", marginBottom: 2 },
  subtitle: { fontSize: 12, lineHeight: 17 },
  step: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 5,
  },
  stepNum: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#FFF3E0",
    justifyContent: "center",
    alignItems: "center",
  },
  stepNumTxt: { fontSize: 10, fontWeight: "800", color: "#E65100" },
  stepTxt: { flex: 1, fontSize: 13, fontWeight: "500" },
  metricsBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  metricsTitle: { fontSize: 12, fontWeight: "700" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 16 },
  chipTxt: { fontSize: 11, fontWeight: "600" },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#E65100",
    borderRadius: 12,
    paddingVertical: 13,
  },
  ctaTxt: { color: "#fff", fontSize: 15, fontWeight: "800" },
});
