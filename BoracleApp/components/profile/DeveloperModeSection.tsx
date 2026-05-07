import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import {
  getWorkManagerStatus,
  type WorkManagerStatus,
  triggerImmediateSyncNative,
  scheduleSyncWork,
  cancelSyncWork,
} from "@/domains/ble/core/BleServiceBridge";
import { useProfileTheme } from "./useProfileTheme";
import { useAppPreferences } from "@/shared/preferences/AppPreferencesContext";

type DeveloperModeSectionProps = {
  language: "vi" | "en";
  version: string;
};

export function DeveloperModeSection({
  language,
  version,
}: DeveloperModeSectionProps) {
  const { language: lang } = useAppPreferences();
  const ui = useProfileTheme();
  const [clickCount, setClickCount] = useState(0);
  const [bgStatus, setBgStatus] = useState<WorkManagerStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const uiString = (vi: string, en: string) => (language === "vi" ? vi : en);
  const isUnlocked = clickCount >= 5;

  const refreshStatus = useCallback(async () => {
    if (!isUnlocked) return;
    setLoadingStatus(true);
    const s = await getWorkManagerStatus();
    setBgStatus(s);
    setLoadingStatus(false);
  }, [isUnlocked]);

  // Auto-refresh every 5s when panel is open
  useEffect(() => {
    if (!isUnlocked) return;
    void refreshStatus();
    const interval = setInterval(() => {
      void refreshStatus();
    }, 5000);
    return () => clearInterval(interval);
  }, [isUnlocked, refreshStatus]);

  const handleTap = () => {
    if (clickCount < 5) {
      setClickCount((c) => c + 1);
    }
  };

  const handleNuke = () => {
    Alert.alert(
      uiString("Xoá DB?", "Nuke DB?"),
      uiString("Xoá sạch SQLite? Dữ liệu sẽ mất hết!", "Clear entire SQLite? All data will be lost!"),
      [
        { text: "Cancel", style: "cancel" },
        { 
          text: "Nuke", 
          style: "destructive",
          onPress: async () => {
            try {
              const ExpoSqlite = await import('@/services/ExpoSqliteService');
              await ExpoSqlite.expoSqliteService.nukeDatabase();
              Alert.alert(uiString("Thanh cong", "Success"), uiString("DB da duoc xoa", "Database nuked"));
            } catch (e) {
              Alert.alert(uiString("Loi", "Error"), String(e));
            }
          }
        },
      ],
    );
  };

  const handleTriggerDataSync = async () => {
    setSyncing(true);
    try {
      await triggerImmediateSyncNative();
      Alert.alert(uiString("Thanh cong", "Success"), uiString("Data sync duoc kich hoat", "Data sync triggered"));
      setTimeout(() => void refreshStatus(), 2000);
    } catch (e) {
      Alert.alert(uiString("Loi", "Error"), uiString("Khong the kich hoat sync", "Cannot trigger sync"));
    } finally {
      setSyncing(false);
    }
  };

  const handleScheduleDataSync = async () => {
    setSyncing(true);
    try {
      // Use default config - actual config is saved when user logs in
      await scheduleSyncWork("https://api.example.com", "", "dev");
      Alert.alert(uiString("Thanh cong", "Success"), uiString("Data sync duoc lich hoa", "Data sync scheduled"));
      setTimeout(() => void refreshStatus(), 1000);
    } catch (e) {
      Alert.alert(uiString("Loi", "Error"), uiString("Khong the lich hoa sync", "Cannot schedule sync"));
    } finally {
      setSyncing(false);
    }
  };

  const handleCancelDataSync = () => {
    Alert.alert(
      uiString("Huy Data Sync?", "Cancel Data Sync?"),
      uiString("Ban co chan muon huy WorkManager sync?", "Are you sure?"),
      [
        { text: uiString("Khong", "No"), style: "cancel" },
        {
          text: uiString("Co, huy", "Yes"),
          style: "destructive",
          onPress: async () => {
            setSyncing(true);
            try {
              await cancelSyncWork();
              Alert.alert(uiString("Thanh cong", "Success"), uiString("Da huy sync", "Sync cancelled"));
              setTimeout(() => void refreshStatus(), 1000);
            } catch (e) {
              Alert.alert(uiString("Loi", "Error"), uiString("Khong the huy sync", "Cannot cancel sync"));
            } finally {
              setSyncing(false);
            }
          },
        },
      ],
    );
  };

  return (
    <View style={styles.wrapper}>
      {/* Footer text acts as trigger */}
      <Pressable onPress={handleTap} style={styles.footerNote}>
        <MaterialIcons name="code" size={14} color={ui.textMuted} />
        <Text style={[styles.footerText, { color: ui.textMuted }]}>
          {uiString("Phien ban", "Version")}: {version}
        </Text>
      </Pressable>

      {isUnlocked && (
        <View
          style={[
            styles.devCard,
            {
              backgroundColor: "rgba(0, 0, 0, 0.85)",
              borderColor: ui.primaryButton,
            },
          ]}
        >
          <Text style={styles.devTitle}>🛠 DEVELOPER MODE</Text>

          {/* Background Service Status Panel */}
          {Platform.OS === "android" && (
            <View style={styles.statusPanel}>
              <View style={styles.statusRow}>
                <Text style={styles.statusLabel}>BLE Foreground Svc</Text>
                <StatusChip
                  value={bgStatus?.bleServiceRunning ?? false}
                  trueLabel="RUNNING"
                  falseLabel="STOPPED"
                  loading={loadingStatus}
                />
              </View>
              <View style={styles.statusRow}>
                <Text style={styles.statusLabel}>BLE WorkManager</Text>
                <StatusChip
                  value={bgStatus?.scheduled ?? false}
                  trueLabel={bgStatus?.state ?? "ENQUEUED"}
                  falseLabel="NOT SCHED"
                  loading={loadingStatus}
                />
              </View>
              <View style={styles.statusRow}>
                <Text style={styles.statusLabel}>Data Sync WM</Text>
                <StatusChip
                  value={bgStatus?.scheduled ?? false}
                  trueLabel={bgStatus?.state ?? "ENQUEUED"}
                  falseLabel="NOT SCHED"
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
              {bgStatus?.nextRunMs != null && bgStatus.nextRunMs > 0 && (
                <Text style={styles.statusNote}>
                  {"Next run: "}
                  {new Date(bgStatus.nextRunMs).toLocaleTimeString()}
                </Text>
              )}
              <View style={styles.syncActions}>
                <Pressable
                  style={[styles.actionBtn, { backgroundColor: "#f59e0b" }]}
                  onPress={handleTriggerDataSync}
                  disabled={syncing}
                >
                  <MaterialIcons name="bolt" size={12} color="#fff" />
                  <Text style={styles.actionBtnText}>
                    {uiString("Sync ngay", "Sync Now")}
                  </Text>
                </Pressable>
                {!bgStatus?.scheduled ? (
                  <Pressable
                    style={[styles.actionBtn, { backgroundColor: "#22c55e" }]}
                    onPress={handleScheduleDataSync}
                    disabled={syncing}
                  >
                    <MaterialIcons name="schedule" size={12} color="#fff" />
                    <Text style={styles.actionBtnText}>
                      {uiString("Lich hoa", "Schedule")}
                    </Text>
                  </Pressable>
                ) : (
                  <Pressable
                    style={[styles.actionBtn, { backgroundColor: "#ef4444" }]}
                    onPress={handleCancelDataSync}
                    disabled={syncing}
                  >
                    <MaterialIcons name="cancel" size={12} color="#fff" />
                    <Text style={styles.actionBtnText}>
                      {uiString("Huy", "Cancel")}
                    </Text>
                  </Pressable>
                )}
              </View>
              <Pressable
                onPress={() => void refreshStatus()}
                style={styles.refreshBtn}
              >
                <MaterialIcons name="refresh" size={13} color="#94a3b8" />
                <Text style={styles.refreshBtnText}>Refresh</Text>
              </Pressable>
            </View>
          )}

          <View style={styles.devActions}>
            <Pressable style={styles.devBtn}>
              <MaterialIcons name="terminal" size={16} color="#4ade80" />
              <Text style={styles.devBtnText}>Live Console</Text>
            </Pressable>

            <Pressable style={styles.devBtn} onPress={handleNuke}>
              <MaterialIcons name="delete-forever" size={16} color="#ef4444" />
              <Text style={[styles.devBtnText, { color: "#ef4444" }]}>
                Nuke Local DB
              </Text>
            </Pressable>
          </View>

          <View style={styles.devActions}>
            <Pressable style={styles.devBtn}>
              <MaterialIcons name="science" size={16} color="#38bdf8" />
              <Text style={[styles.devBtnText, { color: "#38bdf8" }]}>
                Mock Data (100 HR)
              </Text>
            </Pressable>

            <Pressable
              style={styles.devBtn}
              onPress={() => router.push("/profile-actions/health-connect-debug")}
            >
              <MaterialIcons name="favorite" size={16} color="#ec4899" />
              <Text style={[styles.devBtnText, { color: "#ec4899" }]}>
                HC Debug
              </Text>
            </Pressable>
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
  wrapper: {
    alignItems: "center",
    gap: 12,
    marginVertical: 12,
  },
  footerNote: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: 8,
  },
  footerText: {
    fontSize: 12,
    fontWeight: "600",
  },
  devCard: {
    width: "100%",
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
    borderStyle: "dashed",
  },
  devTitle: {
    color: "#4ade80",
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 1,
  },
  devActions: {
    flexDirection: "row",
    gap: 12,
  },
  devBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    backgroundColor: "rgba(255,255,255,0.05)",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
  },
  devBtnText: {
    color: "#4ade80",
    fontSize: 11,
    fontWeight: "700",
  },
  statusPanel: {
    backgroundColor: "rgba(255,255,255,0.04)",
    borderRadius: 10,
    padding: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  statusLabel: {
    color: "#94a3b8",
    fontSize: 11,
    fontWeight: "600",
    flex: 1,
  },
  statusNote: {
    color: "#64748b",
    fontSize: 10,
    marginTop: 2,
  },
  chip: {
    fontSize: 10,
    fontWeight: "800",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    overflow: "hidden",
    letterSpacing: 0.5,
  },
  chipGreen: {
    backgroundColor: "rgba(74,222,128,0.15)",
    color: "#4ade80",
  },
  chipRed: {
    backgroundColor: "rgba(239,68,68,0.15)",
    color: "#ef4444",
  },
  chipNeutral: {
    backgroundColor: "rgba(148,163,184,0.15)",
    color: "#94a3b8",
  },
  syncActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 4,
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  actionBtnText: {
    color: "#fff",
    fontSize: 10,
    fontWeight: "700",
  },
  refreshBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-end",
    marginTop: 2,
  },
  refreshBtnText: {
    color: "#64748b",
    fontSize: 10,
  },
});
