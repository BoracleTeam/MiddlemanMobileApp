/**
 * HCMetricsGrid — grid of health metric tiles + empty states.
 * Part of HealthConnectDashboard.
 */
import { ActivityIndicator } from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { HCMetricCard } from "./HCMetricCard";
import type { HealthConnectMetric } from "../services/HealthConnectService";

type HCTheme = {
  cardBackground: string;
  cardBorder: string;
  textPrimary: string;
  textSecondary: string;
  monoBackground: string;
  tint: string;
  divider: string;
};

type MCfgEntry = {
  label: string;
  labelVi: string;
  icon: React.ComponentProps<typeof MaterialIcons>["name"];
  color: string;
  bg: string;
};

type HCMetricsGridProps = {
  metrics: HealthConnectMetric[];
  isAuthorized: boolean;
  isLoading: boolean;
  isSyncing: boolean;
  lastSyncTime: number | null;
  language: "vi" | "en";
  ui: HCTheme;
  mcfg: Record<string, MCfgEntry>;
  onSync: () => void;
  onFmtVal: (value: number, type: string) => string;
  onFormatAgo: (ts: number | null, lang: "vi" | "en") => string;
};

export function HCMetricsGrid({
  metrics,
  isAuthorized,
  isLoading,
  isSyncing,
  lastSyncTime,
  language,
  ui,
  mcfg,
  onFmtVal,
  onFormatAgo,
  onSync,
}: HCMetricsGridProps) {
  const vi = language === "vi";

  if (!isAuthorized) {
    return (
      <View style={[s.blankState, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <View style={s.lockCircle}>
          <MaterialIcons name="lock-outline" size={26} color={ui.textSecondary} />
        </View>
        <Text style={[s.blankTitle, { color: ui.textSecondary }]}>
          {vi ? "Chưa cấp quyền" : "No Permission"}
        </Text>
        <Text style={[s.blankSub, { color: ui.textSecondary }]}>
          {vi
            ? "Kết nối Health Connect để xem chỉ số"
            : "Connect Health Connect to view metrics"}
        </Text>
      </View>
    );
  }

  if (isLoading) {
    return (
      <View style={[s.blankState, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <ActivityIndicator size="large" color={ui.tint} />
        <Text style={[s.blankSub, { color: ui.textSecondary }]}>
          {vi ? "Đang tải..." : "Loading..."}
        </Text>
      </View>
    );
  }

  if (metrics.length === 0) {
    return (
      <View style={[s.blankState, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <MaterialIcons name="inbox" size={36} color={ui.textSecondary} />
        <Text style={[s.blankTitle, { color: ui.textSecondary }]}>
          {vi ? "Không có dữ liệu" : "No Data"}
        </Text>
        <Pressable
          style={[s.syncBtn, { backgroundColor: ui.tint }]}
          onPress={onSync}
        >
          <MaterialIcons name="sync" size={15} color="#fff" />
          <Text style={s.syncBtnTxt}>
            {vi ? "Đồng bộ ngay" : "Sync Now"}
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[s.gridWrap, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      <View style={s.grid}>
        {metrics.map((m, i) => {
          const cfg = mcfg[m.type] ?? {
            label: m.type,
            labelVi: m.type,
            icon: "monitor-heart" as const,
            color: "#0a7ea4",
            bg: "#E3F2FD",
          };
          return (
            <HCMetricCard
              key={i}
              label={cfg.label}
              labelVi={cfg.labelVi}
              icon={cfg.icon}
              color={cfg.color}
              bg={cfg.bg}
              value={onFmtVal(m.value, m.type)}
              time={onFormatAgo(m.timestamp, language)}
              language={language}
            />
          );
        })}
      </View>
      <View style={[s.divider, { backgroundColor: ui.divider }]} />
      <Pressable
        style={[s.syncBtn, { backgroundColor: ui.tint }]}
        onPress={onSync}
      >
        {isSyncing ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <MaterialIcons name="sync" size={15} color="#fff" />
        )}
        <Text style={s.syncBtnTxt}>
          {isSyncing
            ? vi
              ? "Đang đồng bộ..."
              : "Syncing..."
            : vi
              ? "Đồng bộ ngay"
              : "Sync Now"}
        </Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  blankState: {
    borderRadius: 14,
    padding: 24,
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
  },
  lockCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(120,120,120,0.12)",
    justifyContent: "center",
    alignItems: "center",
  },
  blankTitle: { fontSize: 14, fontWeight: "600" },
  blankSub: { fontSize: 12, textAlign: "center", maxWidth: 220 },
  gridWrap: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    gap: 12,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: -14 },
  syncBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 10,
    paddingVertical: 12,
  },
  syncBtnTxt: { color: "#fff", fontSize: 14, fontWeight: "700" },
});
