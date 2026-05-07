/**
 * HealthConnectDashboard — Main dashboard screen for Health Connect.
 *
 * Composed from small components in ./components/
 * - HCConnection: Connection control card
 * - HCPermissionGuide: Permission guide when not authorized
 * - HCMetricsGrid: Metrics display + empty states
 * - HCSnapshot: Status snapshot
 * - HCFlow: Data pipeline steps
 * - HCSyncLog: Sync history + backend upload log
 * - HCSupportedMetrics: All supported metric types + schema
 */
import React, { useEffect, useMemo, useState } from "react";
import { Platform, ScrollView, StyleSheet, Text, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useAppPreferences } from "@/shared/preferences/AppPreferencesContext";
import {
  mapHCMetricsToIngestPayloadV1,
  type HCIngestEnvelopeV1,
} from "@/shared/ingest/hcIngestMapper";
import {
  HCConnection,
  HCPermissionGuide,
  HCMetricsGrid,
  HCSnapshot,
  HCFlow,
  HCSyncLog,
  HCSupportedMetrics,
  HC_MCFG,
  fmtVal,
  formatAgo,
} from "../components";
import {
  useHealthConnectStream,
  type SyncLogEntry,
} from "../hooks/useHealthConnectStream";

type Language = "vi" | "en";
type FlowState = "READY" | "IN_PROGRESS" | "DONE" | "ARMED" | "ERROR";

function tr(lang: Language, vi: string, en: string) {
  return lang === "vi" ? vi : en;
}

export default function HealthConnectDashboard() {
  const colorScheme = useColorScheme();
  const { language } = useAppPreferences();
  const lang = (language ?? "vi") as Language;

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
    mapHCMetricsToIngestPayloadV1(metrics as any)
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
      success: "#34a853",
      neutral: "#6b7280",
      danger: "#b00020",
    }),
    [colorScheme],
  );

  if (Platform.OS !== "android") {
    return (
      <View style={[s.center, { backgroundColor: ui.pageBackground }]}>
        <Text style={[s.unavailTxt, { color: ui.textSecondary }]}>
          {tr(lang, "Chỉ hỗ trợ Android", "Android only")}
        </Text>
      </View>
    );
  }

  const isSyncing = syncStatus === "syncing";
  const isSyncOk = syncStatus === "success";

  const flow1: FlowState = isLoading ? "IN_PROGRESS" : isAuthorized ? "DONE" : "READY";
  const flow2: FlowState = isSyncing ? "IN_PROGRESS" : metrics.length > 0 ? "DONE" : "READY";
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
      contentContainerStyle={s.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* Hero */}
      <View style={[s.hero, { backgroundColor: ui.heroBackground, borderColor: ui.heroBorder }]}>
        <Text style={[s.heroTitle, { color: ui.textPrimary }]}>
          {tr(lang, "Health Connect", "Health Connect Dashboard")}
        </Text>
        <Text style={[s.heroSub, { color: ui.textSecondary }]}>
          {tr(
            lang,
            "Đọc dữ liệu sức khỏe từ Android Health Connect → chuẩn hóa → đồng bộ lên backend.",
            "Read health data from Android Health Connect → normalize → sync to backend.",
          )}
        </Text>
        <View style={s.kpiRow}>
          <View style={s.kpiChip}>
            <View style={[s.kpiDot, { backgroundColor: isAuthorized ? "#34a853" : "#6b7280" }]} />
            <Text style={[s.kpiLabel, { color: ui.textSecondary }]}>
              {tr(lang, "Kết nối", "Conn")}
            </Text>
            <Text style={[s.kpiVal, { color: ui.textPrimary }]}>
              {isAuthorized ? (lang === "vi" ? "Có" : "Yes") : (lang === "vi" ? "Không" : "No")}
            </Text>
          </View>
          <View style={s.kpiChip}>
            <View style={[s.kpiDot, { backgroundColor: metrics.length > 0 ? "#34a853" : "#6b7280" }]} />
            <Text style={[s.kpiLabel, { color: ui.textSecondary }]}>
              {tr(lang, "Chỉ số", "Metrics")}
            </Text>
            <Text style={[s.kpiVal, { color: ui.textPrimary }]}>
              {metrics.length}
            </Text>
          </View>
          <View style={s.kpiChip}>
            <View style={[s.kpiDot, { backgroundColor: lastSyncTime ? "#34a853" : "#6b7280" }]} />
            <Text style={[s.kpiLabel, { color: ui.textSecondary }]}>
              {tr(lang, "Sync cuối", "Last sync")}
            </Text>
            <Text style={[s.kpiVal, { color: ui.textPrimary }]}>
              {formatAgo(lastSyncTime, lang)}
            </Text>
          </View>
        </View>
      </View>

      {/* Error */}
      {!!error && (
        <View style={[s.errorBox, { backgroundColor: "#ffebee" }]}>
          <Text style={s.errorText}>{error}</Text>
        </View>
      )}

      {/* Connection Card */}
      <HCConnection
        isAuthorized={isAuthorized}
        isLoading={isLoading}
        isSyncing={isSyncing}
        lastSyncTime={lastSyncTime}
        language={lang}
        ui={ui}
        onRequestPermission={requestSync}
      />

      {/* Permission Guide (only when not authorized) */}
      {!isAuthorized && !isLoading && (
        <HCPermissionGuide
          language={lang}
          ui={ui}
        />
      )}

      {/* Metrics Grid */}
      <HCMetricsGrid
        metrics={metrics as any}
        isAuthorized={isAuthorized}
        isLoading={isLoading}
        isSyncing={isSyncing}
        lastSyncTime={lastSyncTime}
        language={lang}
        ui={ui}
        mcfg={HC_MCFG}
        onFmtVal={fmtVal}
        onFormatAgo={formatAgo}
        onSync={requestSync}
      />

      {/* Data Pipeline */}
      <HCFlow
        flow1={flow1}
        flow2={flow2}
        flow3={flow3}
        flow4={flow4}
        language={lang}
        ui={ui}
      />

      {/* Supported Metrics */}
      <HCSupportedMetrics
        mcfg={HC_MCFG}
        language={lang}
        ui={ui}
      />

      {/* Sync Logs */}
      <HCSyncLog
        syncLog={syncLog}
        beUploadLog={beUploadLog}
        beUploadStatus={beUploadStatus}
        lastBeUploadTime={lastBeUploadTime}
        language={lang}
        ui={ui}
        onFormatAgo={formatAgo}
        onFormatClock={(ts: number) =>
          new Date(ts).toLocaleTimeString("vi-VN", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        }
      />

      {/* Raw Payload Preview */}
      {envelopePreview && (
        <View style={[s.payloadCard, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
          <Text style={[s.payloadTitle, { color: ui.textPrimary }]}>
            {tr(lang, "Payload gửi BE", "Payload to BE")}
          </Text>
          <Text style={[s.mono, { color: ui.textPrimary }]} selectable>
            {JSON.stringify(envelopePreview, null, 2)}
          </Text>
        </View>
      )}

      {/* Footer */}
      <Text style={[s.footer, { color: ui.textSecondary }]}>
        {tr(
          lang,
          "App không thực hiện chẩn đoán y tế. Chỉ đọc raw data từ Health Connect.",
          "App does not perform medical diagnosis. Only reads raw data from Health Connect.",
        )}
      </Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  scroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 32 },
  unavailTxt: { fontSize: 14, textAlign: "center" },
  hero: {
    borderRadius: 18,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  heroTitle: { fontSize: 22, fontWeight: "800" },
  heroSub: { fontSize: 13, lineHeight: 19 },
  kpiRow: { flexDirection: "row", gap: 8 },
  kpiChip: {
    flex: 1,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.65)",
    padding: 8,
    alignItems: "center",
    gap: 2,
  },
  kpiDot: { width: 7, height: 7, borderRadius: 3.5 },
  kpiLabel: { fontSize: 10, fontWeight: "500" },
  kpiVal: { fontSize: 15, fontWeight: "800" },
  errorBox: { borderRadius: 10, padding: 10 },
  errorText: { color: "#b00020", fontSize: 13 },
  payloadCard: { borderRadius: 14, padding: 14, borderWidth: 1 },
  payloadTitle: { fontSize: 13, fontWeight: "700", marginBottom: 8 },
  mono: {
    fontSize: 10,
    fontFamily: "monospace",
    lineHeight: 17,
  },
  footer: { fontSize: 12, opacity: 0.7, textAlign: "center", marginTop: 4 },
});
