/**
 * HCSupportedMetrics — shows all supported metric types and the payload schema.
 * Part of HealthConnectDashboard.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { Platform, StyleSheet, Text, View } from "react-native";

type HCTheme = {
  cardBackground: string;
  cardBorder: string;
  monoBackground: string;
  textPrimary: string;
  textSecondary: string;
  divider: string;
  tint: string;
};

type MCfgEntry = {
  label: string;
  labelVi: string;
  icon: React.ComponentProps<typeof MaterialIcons>["name"];
  color: string;
  bg: string;
  desc: string;
  descVi: string;
};

type HCSupportedMetricsProps = {
  mcfg: Record<string, MCfgEntry>;
  language: "vi" | "en";
  ui: HCTheme;
};

export function HCSupportedMetrics({
  mcfg,
  language,
  ui,
}: HCSupportedMetricsProps) {
  const vi = language === "vi";
  const keys = Object.keys(mcfg);

  return (
    <View
      style={[
        s.card,
        { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
      ]}
    >
      {/* Title */}
      <Text style={[s.title, { color: ui.textPrimary }]}>
        {vi ? "Chỉ số được hỗ trợ" : "Supported Metrics"}
      </Text>
      <Text style={[s.sub, { color: ui.textSecondary }]}>
        {vi
          ? "Tất cả metric types mà Health Connect hỗ trợ"
          : "All metric types that Health Connect supports"}
      </Text>

      {/* Metrics grid */}
      <View style={s.grid}>
        {keys.map((key) => {
          const cfg = mcfg[key];
          return (
            <View
              key={key}
              style={[s.metricItem, { borderColor: ui.cardBorder, backgroundColor: ui.monoBackground }]}
            >
              <View style={s.metricHeader}>
                <View style={[s.metricDot, { backgroundColor: cfg.bg }]}>
                  <MaterialIcons name={cfg.icon} size={12} color={cfg.color} />
                </View>
                <Text style={[s.metricLabel, { color: ui.textPrimary }]}>
                  {vi ? cfg.labelVi : cfg.label}
                </Text>
                <Text style={[s.metricKey, { color: ui.tint }]}>{key}</Text>
              </View>
              <Text style={[s.metricDesc, { color: ui.textSecondary }]}>
                {vi ? cfg.descVi : cfg.desc}
              </Text>
            </View>
          );
        })}
      </View>

      {/* Schema */}
      <Text style={[s.schemaTitle, { color: ui.textPrimary }]}>
        {vi ? "Chuẩn payload Boracle" : "Boracle Payload Standard"}
      </Text>
      <Text style={[s.sub, { color: ui.textSecondary }]}>
        {vi
          ? "Mỗi metric được ánh xạ thành 5 trường chuẩn."
          : "Each metric is mapped into 5 standard fields."}
      </Text>
      <View style={[s.schemaCard, { backgroundColor: ui.monoBackground, borderColor: ui.divider }]}>
        {(
          [
            { f: "metric_type", d: vi ? "Loại chỉ số" : "Metric type" },
            { f: "value", d: vi ? "Giá trị đo" : "Measured value" },
            { f: "unit", d: vi ? "Đơn vị" : "Unit" },
            { f: "timestamp", d: "Unix ms (UTC)" },
            { f: "source", d: '"Health Connect"' },
          ] as const
        ).map(({ f, d }) => (
          <View key={f} style={[s.schemaRow, { borderBottomColor: ui.divider }]}>
            <Text style={[s.schemaField, { color: ui.tint }]}>{f}</Text>
            <Text style={[s.schemaDesc, { color: ui.textPrimary }]}>{d}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    gap: 10,
  },
  title: { fontSize: 14, fontWeight: "800" },
  sub: { fontSize: 12, lineHeight: 18 },
  grid: { gap: 8 },
  metricItem: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  metricHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  metricDot: {
    width: 24,
    height: 24,
    borderRadius: 7,
    justifyContent: "center",
    alignItems: "center",
  },
  metricLabel: { flex: 1, fontSize: 13, fontWeight: "700" },
  metricKey: {
    fontSize: 9,
    fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
    fontWeight: "700",
  },
  metricDesc: { fontSize: 11, lineHeight: 15, paddingLeft: 32 },
  schemaTitle: { fontSize: 13, fontWeight: "800", marginTop: 4 },
  schemaCard: {
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    gap: 4,
  },
  schemaRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  schemaField: {
    fontSize: 11,
    fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
    fontWeight: "700",
    minWidth: 85,
  },
  schemaDesc: { flex: 1, fontSize: 11 },
});
