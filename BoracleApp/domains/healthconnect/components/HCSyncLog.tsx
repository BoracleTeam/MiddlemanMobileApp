/**
 * HCSyncLog — sync history + backend upload log card.
 * Part of HealthConnectDashboard.
 */
import React from "react";
import { StyleSheet, Text, View } from "react-native";

import type { SyncLogEntry } from "../hooks/useHealthConnectStream";

type HCTheme = {
  cardBackground: string;
  cardBorder: string;
  textPrimary: string;
  textSecondary: string;
  divider: string;
  tint: string;
};

type HCSyncLogProps = {
  syncLog: SyncLogEntry[];
  beUploadLog: Array<{
    ts: number;
    status: "success" | "error" | "skipped";
    count: number;
    error?: string;
    retryCount?: number;
  }>;
  beUploadStatus: string;
  lastBeUploadTime: number | null;
  language: "vi" | "en";
  ui: HCTheme;
  onFormatAgo: (ts: number | null, lang: "vi" | "en") => string;
  onFormatClock: (ts: number) => string;
};

function formatClock(ts: number) {
  return new Date(ts).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function SyncRow({ entry, vi }: { entry: SyncLogEntry; vi: boolean }) {
  const ok = entry.status === "success";
  return (
    <View style={s.row}>
      <View style={[s.dot, { backgroundColor: ok ? "#0a7ea4" : "#b00020" }]} />
      <View style={s.flex1}>
        <Text style={s.time}>{formatClock(entry.ts)}</Text>
        {entry.error ? (
          <Text style={s.err} numberOfLines={1}>
            {entry.error}
          </Text>
        ) : null}
      </View>
      <Text style={[s.badge, { color: ok ? "#0a7ea4" : "#b00020" }]}>
        {ok
          ? entry.count + " " + (vi ? "chỉ số" : "metrics")
          : vi ? "Lỗi" : "Error"}
      </Text>
    </View>
  );
}

export function HCSyncLog({
  syncLog,
  beUploadLog,
  beUploadStatus,
  lastBeUploadTime,
  language,
  ui,
  onFormatAgo,
}: HCSyncLogProps) {
  const vi = language === "vi";

  return (
    <View style={[s.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      {/* Sync History */}
      <View style={s.section}>
        <Text style={[s.sectionTitle, { color: ui.textPrimary }]}>
          {vi ? "Lịch sử sync" : "Sync History"} ({syncLog.length})
        </Text>
        {syncLog.length === 0 ? (
          <Text style={[s.empty, { color: ui.textSecondary }]}>
            {vi ? "Chưa có lần đồng bộ nào" : "No syncs yet"}
          </Text>
        ) : (
          syncLog.slice(0, 10).map((e, i) => <SyncRow key={i} entry={e} vi={vi} />)
        )}
        <View style={[s.snapshotGrid, { borderTopColor: ui.divider }]}>
          <View style={s.snapshotItem}>
            <Text style={[s.snapshotVal, { color: ui.textPrimary }]}>
              {syncLog.filter((e) => e.status === "success").length}
            </Text>
            <Text style={[s.snapshotLabel, { color: ui.textSecondary }]}>
              {vi ? "Thành công" : "OK"}
            </Text>
          </View>
          <View style={s.snapshotItem}>
            <Text style={[s.snapshotVal, { color: "#b00020" }]}>
              {syncLog.filter((e) => e.status === "error").length}
            </Text>
            <Text style={[s.snapshotLabel, { color: ui.textSecondary }]}>
              {vi ? "Lỗi" : "Errors"}
            </Text>
          </View>
          <View style={s.snapshotItem}>
            <Text style={[s.snapshotVal, { color: ui.tint }]}>
              {syncLog.reduce((sum, e) => sum + e.count, 0)}
            </Text>
            <Text style={[s.snapshotLabel, { color: ui.textSecondary }]}>
              {vi ? "Tổng chỉ số" : "Total"}
            </Text>
          </View>
        </View>
      </View>

      <View style={[s.divider, { backgroundColor: ui.divider }]} />

      {/* Backend Upload Log */}
      <View style={s.section}>
        <Text style={[s.sectionTitle, { color: ui.textPrimary }]}>
          {vi ? "Gửi Backend" : "Backend Upload"} ({beUploadLog.length})
        </Text>
        <View style={[s.beRow, { borderBottomColor: ui.divider }]}>
          <Text style={[s.rowLabel, { color: ui.textSecondary }]}>
            {vi ? "Trạng thái" : "Status"}
          </Text>
          <Text style={[s.rowValue, { color: ui.textPrimary }]}>
            {beUploadStatus.toUpperCase()}
          </Text>
        </View>
        <View style={[s.beRow, { borderBottomColor: ui.divider }]}>
          <Text style={[s.rowLabel, { color: ui.textSecondary }]}>
            {vi ? "Gửi gần nhất" : "Last upload"}
          </Text>
          <Text style={[s.rowValue, { color: ui.textPrimary }]}>
            {onFormatAgo(lastBeUploadTime, language)}
          </Text>
        </View>

        {beUploadLog.length === 0 ? (
          <Text style={[s.empty, { color: ui.textSecondary }]}>
            {vi ? "Chưa gửi dữ liệu nào" : "No uploads yet"}
          </Text>
        ) : (
          beUploadLog.slice(0, 5).map((e, i) => (
            <View key={i} style={s.row}>
              <View style={[s.dot, { backgroundColor: e.status === "success" ? "#0a7ea4" : "#b00020" }]} />
              <Text style={[s.time, { color: ui.textSecondary }]}>
                {onFormatAgo(e.ts, language)}
              </Text>
              <Text style={[s.badge, { color: e.status === "success" ? "#0a7ea4" : "#b00020" }]}>
                {e.status === "success"
                  ? `${e.count} ${vi ? "chỉ số" : "metrics"}`
                  : vi
                    ? `Lỗi #${e.retryCount}`
                    : `Error #${e.retryCount}`}
              </Text>
            </View>
          ))
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 14, padding: 14, borderWidth: 1 },
  section: { gap: 4 },
  sectionTitle: { fontSize: 13, fontWeight: "700", marginBottom: 6 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 12 },
  empty: { fontSize: 13, fontStyle: "italic", textAlign: "center", paddingVertical: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7 },
  beRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  flex1: { flex: 1 },
  time: { fontSize: 12, fontWeight: "600", color: "#475569" },
  err: { fontSize: 11, color: "#b00020", marginTop: 1 },
  badge: { fontSize: 11, fontWeight: "700" },
  rowLabel: { fontSize: 13, opacity: 0.8 },
  rowValue: { fontSize: 13, fontWeight: "600" },
  snapshotGrid: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  snapshotItem: { alignItems: "center", gap: 3 },
  snapshotVal: { fontSize: 22, fontWeight: "800" },
  snapshotLabel: { fontSize: 11, fontWeight: "500" },
});
