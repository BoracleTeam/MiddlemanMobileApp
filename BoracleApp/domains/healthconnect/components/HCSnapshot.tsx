/**
 * HCSnapshot — status snapshot card (connection, sync, metrics count, last sync, etc.).
 * Part of HealthConnectDashboard.
 */
import React from "react";
import { StyleSheet, Text, View } from "react-native";

type HCTheme = {
  cardBackground: string;
  cardBorder: string;
  textPrimary: string;
  textSecondary: string;
  divider: string;
};

type HCSnapshotProps = {
  isLoading: boolean;
  isAuthorized: boolean;
  syncStatus: string;
  metricsCount: number;
  lastSyncTime: number | null;
  syncLogCount: number;
  language: "vi" | "en";
  ui: HCTheme;
  onFormatAgo: (ts: number | null, lang: "vi" | "en") => string;
};

function Row({ label, value, ui }: { label: string; value: string; ui: HCTheme }) {
  return (
    <View style={[s.row, { borderBottomColor: ui.divider }]}>
      <Text style={[s.rowLabel, { color: ui.textSecondary }]}>{label}</Text>
      <Text style={[s.rowValue, { color: ui.textPrimary }]}>{value}</Text>
    </View>
  );
}

export function HCSnapshot({
  isLoading,
  isAuthorized,
  syncStatus,
  metricsCount,
  lastSyncTime,
  syncLogCount,
  language,
  ui,
  onFormatAgo,
}: HCSnapshotProps) {
  const vi = language === "vi";

  return (
    <View style={[s.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      <Text style={[s.title, { color: ui.textPrimary }]}>
        {vi ? "Trạng thái" : "Status"}
      </Text>

      <Row
        label={vi ? "Kết nối" : "Connection"}
        value={
          isLoading
            ? vi
              ? "Đang kiểm tra..."
              : "Checking..."
            : isAuthorized
              ? vi
                ? "Đã cấp quyền"
                : "Authorized"
              : vi
                ? "Chưa kết nối"
                : "Not connected"
        }
        ui={ui}
      />
      <Row
        label={vi ? "Đồng bộ" : "Sync status"}
        value={syncStatus}
        ui={ui}
      />
      <Row
        label={vi ? "Số chỉ số" : "Metrics count"}
        value={String(metricsCount)}
        ui={ui}
      />
      <Row
        label={vi ? "Lần sync gần nhất" : "Last synced"}
        value={onFormatAgo(lastSyncTime, language)}
        ui={ui}
      />
      <Row
        label={vi ? "Lịch sử sync" : "Sync log entries"}
        value={String(syncLogCount)}
        ui={ui}
      />
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    gap: 4,
  },
  title: { fontSize: 13, fontWeight: "700", marginBottom: 4 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLabel: { fontSize: 13, opacity: 0.8 },
  rowValue: { fontSize: 13, fontWeight: "600" },
});
