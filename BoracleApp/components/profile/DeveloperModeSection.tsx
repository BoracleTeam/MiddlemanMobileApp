import {
  getWorkManagerStatus,
  type WorkManagerStatus,
} from "@/domains/ble/core/BleServiceBridge";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { useProfileTheme } from "./useProfileTheme";
import {
  devSettings,
  resetLocalResolutionCache,
  MOCK_DEVICE_IDS,
  type SeedMode,
} from "@/shared/storage/DevSettings";

type DeveloperModeSectionProps = {
  language: "vi" | "en";
  version: string;
};

interface ToggleRowProps {
  label: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  description?: string;
  accentColor?: string;
}

function ToggleRow({ label, value, onValueChange, description, accentColor = "#4ade80" }: ToggleRowProps) {
  const ui = useProfileTheme();

  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleInfo}>
        <Text style={[styles.toggleLabel, { color: accentColor }]}>{label}</Text>
        {description && (
          <Text style={styles.toggleDesc}>{description}</Text>
        )}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: ui.switchOffTrack, true: "rgba(74,222,128,0.3)" }}
        thumbColor={value ? accentColor : ui.switchOffThumb}
      />
    </View>
  );
}

export function DeveloperModeSection({
  language,
  version,
}: DeveloperModeSectionProps) {
  const ui = useProfileTheme();
  const [clickCount, setClickCount] = useState(0);
  const [bgStatus, setBgStatus] = useState<WorkManagerStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const [forceSQLite, setForceSQLite] = useState(devSettings.forceSQLiteMode);
  const [showOverlay, setShowOverlay] = useState(devSettings.showResolutionOverlay);
  const [showGaps, setShowGaps] = useState(devSettings.showGapMarkers);
  const [verboseRes, setVerboseRes] = useState(devSettings.verboseResolution);
  const [simError, setSimError] = useState(devSettings.simulateApiError);
  const [mockStats, setMockStats] = useState<Record<string, { total: number; bySource: Record<string, number> }>>({});

  const uiString = (vi: string, en: string) => (language === "vi" ? vi : en);
  const isUnlocked = clickCount >= 5;

  const refreshStatus = useCallback(async () => {
    if (!isUnlocked) return;
    setLoadingStatus(true);
    const s = await getWorkManagerStatus();
    setBgStatus(s);
    setLoadingStatus(false);
  }, [isUnlocked]);

  const refreshMockStats = useCallback(async () => {
    if (!isUnlocked) return;
    const stats = await devSettings.getStats();
    setMockStats(stats);
  }, [isUnlocked]);

  useEffect(() => {
    if (!isUnlocked) return;
    void refreshStatus();
    void refreshMockStats();
    const interval = setInterval(() => {
      void refreshStatus();
      void refreshMockStats();
    }, 5000);
    return () => clearInterval(interval);
  }, [isUnlocked, refreshStatus, refreshMockStats]);

  const handleTap = () => {
    if (clickCount < 5) {
      setClickCount((c) => c + 1);
    }
  };

  const handleNuke = () => {
    Alert.alert(
      uiString("Xoá DB?", "Nuke DB?"),
      uiString("Xoá sạch SQLite? Data sẽ mất hết!", "Clear entire SQLite? All data will be lost!"),
      [
        { text: "Cancel", style: "cancel" },
        {
          text: uiString("Xoá", "Nuke"),
          style: "destructive",
          onPress: async () => {
            const cleared = await devSettings.clearData();
            await resetLocalResolutionCache();
            await refreshMockStats();
            Alert.alert(
              uiString("Đã xoá", "Cleared"),
              uiString(`Đã xoá ${cleared} payloads`, `Cleared ${cleared} payloads`),
            );
          },
        },
      ],
    );
  };

  const handleSeedData = useCallback(
    (mode: SeedMode) => {
      const modeLabels: Record<SeedMode, { vi: string; en: string }> = {
        hr_quick: { vi: "HR Nhanh (1 ngày)", en: "HR Quick (1 day)" },
        hr_be_mock: { vi: "HR BE Mock (so sánh)", en: "HR BE Mock (compare)" },
        full: { vi: "Full (tất cả metrics)", en: "Full (all metrics)" },
      };

      Alert.alert(
        uiString("Seed Mock Data", "Seed Mock Data"),
        uiString(
          `Chèn data "${modeLabels[mode].vi}" vào SQLite?`,
          `Insert "${modeLabels[mode].en}" data into SQLite?`,
        ),
        [
          { text: "Cancel", style: "cancel" },
          {
            text: uiString("Seed", "Seed"),
            onPress: async () => {
              try {
                await devSettings.clearData();
                await resetLocalResolutionCache();
                const result = await devSettings.seedData(mode);
                await refreshMockStats();
                Alert.alert(
                  uiString("Thành công", "Success"),
                  uiString(
                    `Đã chèn ${result.inserted} mock data points.\nBây giờ vào chart 1d/1w để xem!`,
                    `Inserted ${result.inserted} mock data points.\nNow go to 1d/1w chart to see!`,
                  ),
                );
              } catch (e: any) {
                Alert.alert(
                  uiString("Lỗi", "Error"),
                  uiString(`Seed thất bại: ${e.message}`, `Seed failed: ${e.message}`),
                );
              }
            },
          },
        ],
      );
    },
    [language, refreshMockStats],
  );

  const handleResetCache = () => {
    Alert.alert(
      uiString("Reset Resolution Cache?", "Reset Resolution Cache?"),
      uiString(
        "Xoá local_resolved_points để re-resolve từ đầu?",
        "Clear local_resolved_points to re-resolve from scratch?",
      ),
      [
        { text: "Cancel", style: "cancel" },
        {
          text: uiString("Reset", "Reset"),
          onPress: async () => {
            await resetLocalResolutionCache();
            Alert.alert(uiString("Xong", "Done"), uiString("Cache đã xoá", "Cache cleared"));
          },
        },
      ],
    );
  };

  return (
    <View style={styles.wrapper}>
      <Pressable onPress={handleTap} style={styles.footerNote}>
        <MaterialIcons name="code" size={14} color={ui.textMuted} />
        <Text style={[styles.footerText, { color: ui.textMuted }]}>
          {uiString("Phiên bản", "Version")}: {version}
          {!isUnlocked && " · tap 5×"}
        </Text>
      </Pressable>

      {isUnlocked && (
        <View
          style={[
            styles.devCard,
            {
              backgroundColor: "rgba(0, 0, 0, 0.88)",
              borderColor: "#4ade80",
            },
          ]}
        >
          <Text style={styles.devTitle}>DEVELOPER MODE</Text>

          {/* SQLite Mode toggles */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              {uiString("Chế Độ SQLite", "SQLite Mode")}
            </Text>

            <ToggleRow
              label={uiString("Force SQLite Mode", "Force SQLite Mode")}
              description={uiString(
                "Tất cả ranges dùng Local BE thay vì API",
                "All ranges use Local BE instead of API",
              )}
              value={forceSQLite}
              onValueChange={(v) => {
                devSettings.forceSQLiteMode = v;
                setForceSQLite(v);
              }}
              accentColor="#4ade80"
            />

            <ToggleRow
              label={uiString("Hiện Resolution Overlay", "Show Resolution Overlay")}
              description={uiString(
                "Hiện source + lý do winner trên mỗi bucket",
                "Show source + winner reason on each bucket",
              )}
              value={showOverlay}
              onValueChange={(v) => {
                devSettings.showResolutionOverlay = v;
                setShowOverlay(v);
              }}
              accentColor="#38bdf8"
            />

            <ToggleRow
              label={uiString("Hiện Gap Markers", "Show Gap Markers")}
              value={showGaps}
              onValueChange={(v) => {
                devSettings.showGapMarkers = v;
                setShowGaps(v);
              }}
              accentColor="#fbbf24"
            />

            <ToggleRow
              label={uiString("Verbose Resolution Log", "Verbose Resolution Log")}
              description={uiString(
                "Log mỗi resolution decision ra console",
                "Log every resolution decision to console",
              )}
              value={verboseRes}
              onValueChange={(v) => {
                devSettings.verboseResolution = v;
                setVerboseRes(v);
              }}
              accentColor="#a78bfa"
            />

            <ToggleRow
              label={uiString("Simulate API Error", "Simulate API Error")}
              description={uiString(
                "Force API trả lỗi để test fallback",
                "Force API error to test fallback",
              )}
              value={simError}
              onValueChange={(v) => {
                devSettings.simulateApiError = v;
                setSimError(v);
              }}
              accentColor="#ef4444"
            />
          </View>

          {/* Mock Data section */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              {uiString("Mock Data", "Mock Data")}
            </Text>

            {Object.keys(mockStats).length > 0 && (
              <View style={styles.statsBox}>
                <Text style={styles.statsTitle}>
                  {uiString("Trong SQLite:", "In SQLite:")}
                </Text>
                {Object.entries(mockStats).map(([metric, s]) => (
                  <Text key={metric} style={styles.statsLine}>
                    {metric}: {s.total}{" "}
                    {Object.entries(s.bySource).map(([src, cnt]) => `${src.split(":")[0]}=${cnt}`).join(", ")}
                  </Text>
                ))}
              </View>
            )}

            <View style={styles.buttonGrid}>
              <Pressable
                style={[styles.devBtn, { borderColor: "#4ade80" }]}
                onPress={() => handleSeedData("hr_quick")}
              >
                <MaterialIcons name="favorite" size={16} color="#4ade80" />
                <Text style={[styles.devBtnText, { color: "#4ade80" }]}>HR 1d</Text>
              </Pressable>

              <Pressable
                style={[styles.devBtn, { borderColor: "#38bdf8" }]}
                onPress={() => handleSeedData("hr_be_mock")}
              >
                <MaterialIcons name="compare" size={16} color="#38bdf8" />
                <Text style={[styles.devBtnText, { color: "#38bdf8" }]}>HR BE Mock</Text>
              </Pressable>

              <Pressable
                style={[styles.devBtn, { borderColor: "#fbbf24" }]}
                onPress={() => handleSeedData("full")}
              >
                <MaterialIcons name="science" size={16} color="#fbbf24" />
                <Text style={[styles.devBtnText, { color: "#fbbf24" }]}>Full</Text>
              </Pressable>
            </View>

            <View style={styles.buttonGrid}>
              <Pressable
                style={[styles.devBtn, { borderColor: "#a78bfa" }]}
                onPress={handleResetCache}
              >
                <MaterialIcons name="refresh" size={16} color="#a78bfa" />
                <Text style={[styles.devBtnText, { color: "#a78bfa" }]}>
                  {uiString("Reset Cache", "Reset Cache")}
                </Text>
              </Pressable>

              <Pressable
                style={[styles.devBtn, { borderColor: "#ef4444" }]}
                onPress={handleNuke}
              >
                <MaterialIcons name="delete-forever" size={16} color="#ef4444" />
                <Text style={[styles.devBtnText, { color: "#ef4444" }]}>
                  {uiString("Nuke DB", "Nuke DB")}
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Background status (Android only) */}
          {Platform.OS === "android" && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Background</Text>
              <View style={styles.statusPanel}>
                <View style={styles.statusRow}>
                  <Text style={styles.statusLabel}>WorkManager</Text>
                  <StatusChip
                    value={bgStatus?.scheduled ?? false}
                    trueLabel={bgStatus?.state ?? "…"}
                    falseLabel="NOT SCHEDULED"
                    loading={loadingStatus}
                  />
                </View>
                <View style={styles.statusRow}>
                  <Text style={styles.statusLabel}>Credentials</Text>
                  <StatusChip
                    value={bgStatus?.hasCredentials ?? false}
                    trueLabel="SAVED"
                    falseLabel="MISSING"
                    loading={loadingStatus}
                  />
                </View>
                <View style={styles.statusRow}>
                  <Text style={styles.statusLabel}>BLE Foreground Svc</Text>
                  <StatusChip
                    value={bgStatus?.bleServiceRunning ?? false}
                    trueLabel="RUNNING"
                    falseLabel="STOPPED"
                    loading={loadingStatus}
                  />
                </View>
                {bgStatus?.nextRunMs != null && bgStatus.nextRunMs > 0 && (
                  <Text style={styles.statusNote}>
                    {"Next run: "}
                    {new Date(bgStatus.nextRunMs).toLocaleTimeString()}
                  </Text>
                )}
                <Pressable onPress={() => void refreshStatus()} style={styles.refreshBtn}>
                  <MaterialIcons name="refresh" size={13} color="#94a3b8" />
                  <Text style={styles.refreshBtnText}>Refresh</Text>
                </Pressable>
              </View>
            </View>
          )}

          <View style={styles.mockIdsBox}>
            <Text style={styles.mockIdsTitle}>Mock Device IDs:</Text>
            {MOCK_DEVICE_IDS.map((id) => (
              <Text key={id} style={styles.mockIdsLine}>• {id}</Text>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

function StatusChip({
  value,
  trueLabel,
  falseLabel,
  loading,
}: {
  value: boolean;
  trueLabel: string;
  falseLabel: string;
  loading: boolean;
}) {
  if (loading) {
    return <Text style={[styles.chip, styles.chipNeutral]}>…</Text>;
  }
  return (
    <Text style={[styles.chip, value ? styles.chipGreen : styles.chipRed]}>
      {value ? trueLabel : falseLabel}
    </Text>
  );
}

const styles = StyleSheet.create({
  wrapper: { alignItems: "center", gap: 12, marginVertical: 12 },
  footerNote: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 6, padding: 8,
  },
  footerText: { fontSize: 12, fontWeight: "600" },
  devCard: {
    width: "100%", padding: 16, borderRadius: 16, borderWidth: 1,
    gap: 16, borderStyle: "dashed",
  },
  devTitle: { color: "#4ade80", fontSize: 14, fontWeight: "800", letterSpacing: 1 },
  section: { gap: 8 },
  sectionTitle: {
    color: "#64748b", fontSize: 11, fontWeight: "700",
    letterSpacing: 0.5, textTransform: "uppercase", marginBottom: 2,
  },
  toggleRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    backgroundColor: "rgba(255,255,255,0.04)", borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 8,
  },
  toggleInfo: { flex: 1, marginRight: 8 },
  toggleLabel: { fontSize: 12, fontWeight: "700" },
  toggleDesc: { fontSize: 10, color: "#64748b", marginTop: 1 },
  buttonGrid: { flexDirection: "row", gap: 8 },
  devBtn: {
    flex: 1, flexDirection: "row", alignItems: "center",
    justifyContent: "center", gap: 4, paddingVertical: 8,
    backgroundColor: "rgba(255,255,255,0.05)", borderRadius: 8,
    borderWidth: 1, borderColor: "rgba(255,255,255,0.15)",
  },
  devBtnText: { fontSize: 11, fontWeight: "700" },
  statsBox: {
    backgroundColor: "rgba(255,255,255,0.04)", borderRadius: 8, padding: 8, gap: 2,
  },
  statsTitle: { color: "#64748b", fontSize: 10, fontWeight: "700", marginBottom: 2 },
  statsLine: { color: "#94a3b8", fontSize: 10, fontFamily: "monospace" },
  mockIdsBox: {
    backgroundColor: "rgba(255,255,255,0.03)", borderRadius: 8, padding: 8, gap: 2,
  },
  mockIdsTitle: { color: "#475569", fontSize: 10, fontWeight: "700", marginBottom: 4 },
  mockIdsLine: { color: "#475569", fontSize: 9, fontFamily: "monospace" },
  statusPanel: {
    backgroundColor: "rgba(255,255,255,0.04)", borderRadius: 10, padding: 10, gap: 8,
    borderWidth: 1, borderColor: "rgba(255,255,255,0.08)",
  },
  statusRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  statusLabel: { color: "#94a3b8", fontSize: 11, fontWeight: "600", flex: 1 },
  statusNote: { color: "#64748b", fontSize: 10, marginTop: 2 },
  chip: {
    fontSize: 10, fontWeight: "800", borderRadius: 6,
    paddingHorizontal: 8, paddingVertical: 3, overflow: "hidden", letterSpacing: 0.5,
  },
  chipGreen: { backgroundColor: "rgba(74,222,128,0.15)", color: "#4ade80" },
  chipRed: { backgroundColor: "rgba(239,68,68,0.15)", color: "#ef4444" },
  chipNeutral: { backgroundColor: "rgba(148,163,184,0.15)", color: "#94a3b8" },
  refreshBtn: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-end", marginTop: 2 },
  refreshBtnText: { color: "#64748b", fontSize: 10 },
});
