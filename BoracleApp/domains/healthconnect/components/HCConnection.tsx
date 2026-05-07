/**
 * HCConnection — the big connection control card at the top of the dashboard.
 * Shows Health Connect status, toggle, and sync button.
 * Part of HealthConnectDashboard.
 */
import { ActivityIndicator } from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

type HCTheme = {
  cardBackground: string;
  cardBorder: string;
  textPrimary: string;
  textSecondary: string;
  divider: string;
  tint: string;
  success: string;
  neutral: string;
  danger: string;
};

type HCConnectionProps = {
  isAuthorized: boolean;
  isLoading: boolean;
  isSyncing: boolean;
  lastSyncTime: number | null;
  language: "vi" | "en";
  ui: HCTheme;
  onRequestPermission: () => void;
};

function formatAgo(ts: number | null, lang: "vi" | "en") {
  if (!ts) return "-";
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return lang === "vi" ? `${s}s trước` : `${s}s ago`;
  if (s < 3600) return lang === "vi" ? `${Math.floor(s / 60)}m trước` : `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return lang === "vi" ? `${Math.floor(s / 3600)}h trước` : `${Math.floor(s / 3600)}h ago`;
  return lang === "vi" ? `${Math.floor(s / 86400)}d trước` : `${Math.floor(s / 86400)}d ago`;
}

export function HCConnection({
  isAuthorized,
  isLoading,
  isSyncing,
  lastSyncTime,
  language,
  ui,
  onRequestPermission,
}: HCConnectionProps) {
  const vi = language === "vi";
  const hcColor = "#34a853";

  return (
    <View
      style={[
        s.card,
        {
          backgroundColor: ui.cardBackground,
          borderColor: isAuthorized
            ? `${hcColor}40`
            : ui.cardBorder,
        },
      ]}
    >
      <View style={s.row}>
        {/* Icon */}
        <View
          style={[
            s.iconWrap,
            {
              backgroundColor: isAuthorized
                ? `${hcColor}15`
                : `${ui.neutral}10`,
            },
          ]}
        >
          <MaterialIcons
            name={isAuthorized ? "favorite" : "link-off"}
            size={20}
            color={isAuthorized ? hcColor : ui.textSecondary}
          />
        </View>

        {/* Info */}
        <View style={s.info}>
          <Text style={[s.name, { color: ui.textPrimary }]}>
            Health Connect
          </Text>
          <View style={s.statusRow}>
            <View
              style={[
                s.dot,
                { backgroundColor: isAuthorized ? hcColor : ui.neutral },
              ]}
            />
            <Text
              style={[
                s.status,
                { color: isAuthorized ? hcColor : ui.textSecondary },
              ]}
            >
              {isLoading
                ? vi
                  ? "Đang kiểm tra..."
                  : "Checking..."
                : isAuthorized
                  ? vi
                    ? "Đã ủy quyền"
                    : "Authorized"
                  : vi
                    ? "Chưa kết nối"
                    : "Not connected"}
            </Text>
          </View>
          {lastSyncTime && (
            <Text style={[s.syncTime, { color: ui.textSecondary }]}>
              {vi ? "Sync: " : "Synced: "}
              {formatAgo(lastSyncTime, language)}
            </Text>
          )}
        </View>

        {/* Action */}
        {isLoading ? (
          <ActivityIndicator size="small" color={ui.tint} />
        ) : isAuthorized ? (
          <View style={[s.activeBadge, { backgroundColor: `${hcColor}15` }]}>
            <MaterialIcons name="check" size={12} color={hcColor} />
            <Text style={[s.activeBadgeTxt, { color: hcColor }]}>
              {vi ? "Hoạt động" : "Active"}
            </Text>
          </View>
        ) : (
          <Pressable
            style={({ pressed }) => [
              s.connectBtn,
              pressed && { opacity: 0.85 },
            ]}
            onPress={onRequestPermission}
          >
            <MaterialIcons name="link" size={14} color="#fff" />
            <Text style={s.connectBtnTxt}>
              {vi ? "Kết nối" : "Connect"}
            </Text>
          </Pressable>
        )}
      </View>

      {/* Hint when not authorized */}
      {!isAuthorized && (
        <View style={s.hint}>
          <MaterialIcons name="info-outline" size={14} color="#0277BD" />
          <Text style={s.hintTxt}>
            {vi
              ? "Bấm Kết nối để mở Health Connect và cấp quyền"
              : "Tap Connect to open Health Connect and grant permission"}
          </Text>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 2,
    gap: 10,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  info: { flex: 1 },
  name: { fontSize: 15, fontWeight: "700", marginBottom: 3 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  status: { fontSize: 12, fontWeight: "600" },
  syncTime: { fontSize: 11, marginTop: 2 },
  activeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  activeBadgeTxt: { fontSize: 12, fontWeight: "700" },
  connectBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#34a853",
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 22,
  },
  connectBtnTxt: { color: "#fff", fontSize: 13, fontWeight: "700" },
  hint: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#E3F2FD",
    borderRadius: 8,
    padding: 10,
    borderLeftWidth: 3,
    borderLeftColor: "#0288D1",
  },
  hintTxt: { flex: 1, fontSize: 12, color: "#01579B", lineHeight: 18 },
});
