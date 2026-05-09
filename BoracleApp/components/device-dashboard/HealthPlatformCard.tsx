/**
 * HealthPlatformCard — Health Connect / HealthKit card for UnifiedDeviceDashboard.
 * Shows: connection status, toggle, sync button, permission guide (if not authorized),
 * and a metrics preview.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Switch, Text, View } from "react-native";

import type { DeviceMetricKind } from "@/domains/device-dashboard/models";
import { formatAgo } from "@/domains/device-dashboard/usecases/deviceManagerUseCases";
import { ConfirmModal } from "./ConfirmModal";
import { dashboardStyles as s } from "./DashboardStyles";
import type { DashboardTheme } from "./DashboardTheme";

const HC_LOGO = require("@/assets/images/health_connect_logo.png");
const HK_LOGO = require("@/assets/images/health_kit_logo.png");

// ─── Types ───────────────────────────────────────────────────────────────────

type HealthPlatformCardProps = {
  platform: {
    id: string;
    name: string;
    sourceType: "healthconnect" | "healthkit";
    enabled: boolean;
    lastSyncAt: number | null;
    grantedMetricKinds?: string[];
    /** If true, show the full permission guide card inside this card */
    showPermissionGuide?: boolean;
    /** Metrics to show as preview tiles */
    previewMetrics?: Array<{
      type: string;
      value: number;
      timestamp: number;
    }>;
    /** Available but not yet authorized */
    isAvailable?: boolean;
    /** Permission status */
    permissionStatus?: "granted" | "denied" | "undetermined";
  };
  ui: DashboardTheme;
  language: string;
  onSync?: () => void;
  onToggleEnabled?: (enabled: boolean) => void;
  onRevoke?: () => void;
  onRequestPermission?: () => void;
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

const ALL_KINDS: DeviceMetricKind[] = [
  "heart", "steps", "sleep", "spo2", "pressure",
  "temperature", "calories", "battery",
];

const METRIC_LABELS: Record<DeviceMetricKind, { vi: string; en: string }> = {
  heart: { vi: "Nhịp tim", en: "Heart Rate" },
  steps: { vi: "Số bước", en: "Steps" },
  sleep: { vi: "Giấc ngủ", en: "Sleep" },
  spo2: { vi: "SpO₂", en: "SpO₂" },
  pressure: { vi: "Huyết áp", en: "Blood Pressure" },
  temperature: { vi: "Nhiệt độ", en: "Body Temp" },
  calories: { vi: "Calo", en: "Calories" },
  battery: { vi: "Pin", en: "Battery" },
};

const METRIC_ICONS: Record<DeviceMetricKind, string> = {
  heart: "favorite",
  steps: "directions-walk",
  sleep: "bedtime",
  spo2: "air",
  pressure: "health-and-safety",
  temperature: "thermostat",
  calories: "local-fire-department",
  battery: "battery-full",
};

const METRIC_COLORS: Record<DeviceMetricKind, string> = {
  heart: "#E53935",
  steps: "#2E7D32",
  sleep: "#303F9F",
  spo2: "#0288D1",
  pressure: "#D81B60",
  temperature: "#F57C00",
  calories: "#E64A19",
  battery: "#558B2F",
};

// ─── Sub-components ─────────────────────────────────────────────────────────────

function MetricChip({ kind, lang, color, chipBg, textColor }: { kind: DeviceMetricKind; lang: string; color: string; chipBg: string; textColor: string }) {
  const labels = METRIC_LABELS[kind];
  return (
    <View style={[s.metricChip, { backgroundColor: chipBg }]}>
      <MaterialIcons name={METRIC_ICONS[kind] as any} size={12} color={color} />
      <Text style={[s.metricChipText, { color: textColor }]}>
        {lang === "vi" ? labels.vi : labels.en}
      </Text>
    </View>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function HealthPlatformCard({
  platform,
  ui,
  language,
  onSync,
  onToggleEnabled,
  onRevoke,
  onRequestPermission,
}: HealthPlatformCardProps) {
  const vi = language === "vi";
  const tr = (vitext: string, entext: string) => (vi ? vitext : entext);
  const isEnabled = platform.enabled;
  const [showRevokeConfirm, setShowRevokeConfirm] = useState(false);

  const isHealthConnect = platform.sourceType === "healthconnect";
  const isHealthKit = platform.sourceType === "healthkit";
  const platformName = isHealthConnect ? "Health Connect" : isHealthKit ? "Apple Health" : platform.name;
  const platformColor = isHealthConnect ? "#34a853" : "#ea4335";

  const defaultKinds = isHealthConnect
    ? (["heart", "steps", "spo2"] as DeviceMetricKind[])
    : (["heart", "steps", "sleep"] as DeviceMetricKind[]);
  const metricKinds = (platform.grantedMetricKinds?.length ?? 0) > 0
    ? platform.grantedMetricKinds!.filter(k => ALL_KINDS.includes(k as DeviceMetricKind)) as DeviceMetricKind[]
    : defaultKinds;

  const isAuthorized = platform.permissionStatus === "granted";
  // Chỉ hiện banner warning khi đã BẬT nhưng chưa cấp quyền
  const needsPermission = isEnabled && !isAuthorized;

  // Permission status text
  const getPermissionStatusText = () => {
    if (isAuthorized) return null;
    if (platform.permissionStatus === "denied") {
      return vi ? "Đã từ chối" : "Denied";
    }
    return vi ? "Chưa cấp quyền" : "Not Granted";
  };

  const permissionStatusText = getPermissionStatusText();

  return (
    <>
      <View
        style={[
          s.deviceCard,
          {
            backgroundColor: ui.cardBackground,
            borderLeftWidth: 4,
            borderLeftColor: isEnabled ? platformColor : ui.neutral,
            opacity: isEnabled ? 1 : 0.6,
          },
        ]}
      >
        {/* ── Main Row: Icon + Info + Status ── */}
        <View style={s.deviceMainRow}>
          {/* Platform Icon */}
          <View style={[s.deviceIconContainer, { backgroundColor: isEnabled ? `${platformColor}15` : `${ui.neutral}10` }]}>
            <Image source={isHealthConnect ? HC_LOGO : HK_LOGO} style={styles.platformLogo} resizeMode="contain" />
            <View style={[s.deviceStatusDot, { backgroundColor: isEnabled ? ui.success : ui.neutral, borderColor: ui.cardBackground }]} />
          </View>

          {/* Info */}
          <View style={s.deviceInfoCol}>
            <Text style={[s.deviceName, { color: ui.textPrimary }]} numberOfLines={1}>
              {platformName}
            </Text>
            <Text style={[s.deviceId, { color: ui.textSecondary }]} numberOfLines={1}>
              {isEnabled
                ? vi ? "Đã kết nối" : "Connected"
                : vi ? "Tạm dừng đồng bộ" : "Sync paused"}
            </Text>
            <View style={s.deviceMetaRow}>
              <View style={[s.metaChip, { backgroundColor: `${platformColor}15` }]}>
                <MaterialIcons name="verified" size={11} color={platformColor} />
                <Text style={[s.metaChipText, { color: platformColor }]}>
                  {isHealthConnect ? "Android" : "iOS"}
                </Text>
              </View>
              {platform.lastSyncAt && (
                <View style={[s.metaChip, { backgroundColor: ui.chipBg }]}>
                  <MaterialIcons name="schedule" size={11} color={ui.textSecondary} />
                  <Text style={[s.metaChipText, { color: ui.textSecondary }]}>
                    {vi ? "Sync: " : "Synced: "}{formatAgo(platform.lastSyncAt, language)}
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* Status + Toggle */}
          <View style={s.statusToggleRow}>
            <View style={[s.statusBadgeContainer, { backgroundColor: isEnabled ? `${ui.success}15` : `${ui.neutral}10` }]}>
              <View style={[s.statusDotMini, { backgroundColor: isEnabled ? platformColor : ui.neutral }]} />
              <Text style={[s.statusBadgeText, { color: isEnabled ? platformColor : ui.neutral }]}>
                {isEnabled ? tr('Hoạt động', 'Active') : tr('Tạm dừng', 'Paused')}
              </Text>
            </View>
            {onToggleEnabled && (
              <Switch
                value={isEnabled}
                onValueChange={onToggleEnabled}
                trackColor={{ false: ui.neutral, true: platformColor }}
                thumbColor="#ffffff"
                ios_backgroundColor={ui.neutral}
              />
            )}
          </View>
        </View>

        {/* ── Permission Required Banner (when not authorized) ── */}
        {needsPermission && (
          <View style={[s.permissionBanner, { backgroundColor: `${ui.warning ?? '#FF9800'}15`, borderColor: ui.warning ?? '#FF9800' }]}>
            <View style={s.permissionBannerContent}>
              <MaterialIcons name="warning" size={18} color={ui.warning ?? '#FF9800'} />
              <Text style={[s.permissionBannerText, { color: ui.textPrimary }]}>
                {permissionStatusText}
              </Text>
            </View>
            {onRequestPermission && (
              <Pressable
                style={[s.permissionBannerBtn, { backgroundColor: ui.warning ?? '#FF9800' }]}
                onPress={onRequestPermission}
              >
                <MaterialIcons name="lock-open" size={14} color="#ffffff" />
                <Text style={s.permissionBannerBtnText}>
                  {vi ? "Cấp quyền" : "Grant"}
                </Text>
                <MaterialIcons name="chevron-right" size={14} color="#ffffff" />
              </Pressable>
            )}
          </View>
        )}

        {/* ── Metrics Preview (when authorized) ── */}
        {isAuthorized && platform.previewMetrics && platform.previewMetrics.length > 0 && (
          <View style={s.metricsPreviewRow}>
            {platform.previewMetrics.slice(0, 4).map((m, i) => {
              const kind = (m.type?.toLowerCase() ?? "") as DeviceMetricKind;
              const color = METRIC_COLORS[kind] ?? "#0a7ea4";
              return (
                <View key={i} style={[s.metricPreviewTile, { borderColor: `${color}50`, backgroundColor: ui.chipBg }]}>
                  <MaterialIcons
                    name={(METRIC_ICONS[kind] ?? "monitor-heart") as any}
                    size={16}
                    color={color}
                  />
                  <Text style={[s.metricPreviewVal, { color }]}>
                    {m.value > 1000 ? `${(m.value / 1000).toFixed(1)}k` : String(Math.round(m.value))}
                  </Text>
                  <Text style={[s.metricPreviewLabel, { color: ui.textSecondary }]}>
                    {language === "vi" ? METRIC_LABELS[kind]?.vi ?? m.type : METRIC_LABELS[kind]?.en ?? m.type}
                  </Text>
                </View>
              );
            })}
          </View>
        )}

        {/* ── Metric Chips ── */}
        {metricKinds.length > 0 && (
          <View style={s.chipRow}>
            {metricKinds.map((kind) => (
              <MetricChip key={kind} kind={kind} lang={language} color={isEnabled ? platformColor : ui.neutral} chipBg={ui.chipBg} textColor={ui.textSecondary} />
            ))}
          </View>
        )}

        {/* ── Action Buttons ── */}
        <View style={s.actionRow}>
          {onSync && isEnabled && (
            <Pressable
              onPress={onSync}
              style={({ pressed }) => [
                s.healthActionButton,
                { backgroundColor: platformColor, borderColor: platformColor },
                pressed && { opacity: 0.8 },
              ]}
            >
              <MaterialIcons name="sync" size={15} color="#ffffff" />
              <Text style={[s.healthActionButtonText, { color: "#ffffff" }]}>
                {vi ? "Đồng bộ" : "Sync Now"}
              </Text>
            </Pressable>
          )}
          {onRevoke && (
            <Pressable
              onPress={() => setShowRevokeConfirm(true)}
              style={({ pressed }) => [
                s.healthActionButton,
                s.healthActionButtonDanger,
                { borderColor: `${ui.danger}50` },
                pressed && { opacity: 0.8 },
              ]}
            >
              <MaterialIcons name="block" size={15} color={ui.danger} />
              <Text style={[s.healthActionButtonText, s.healthActionButtonTextDanger, { color: ui.danger }]}>
                {vi ? "Hủy quyền" : "Revoke"}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      <ConfirmModal
        visible={showRevokeConfirm}
        ui={ui}
        language={language}
        title={vi ? "Hủy quyền truy cập?" : "Revoke Access?"}
        message={
          vi
            ? `Hủy quyền truy cập ${platformName}? Bạn sẽ cần cấp lại quyền trong Settings để đồng bộ dữ liệu sức khỏe.`
            : `Revoke ${platformName} access? You'll need to re-grant permission in Settings to sync health data.`
        }
        confirmText={vi ? "Hủy quyền" : "Revoke Access"}
        confirmColor={ui.danger}
        icon="block"
        iconColor={ui.danger}
        onConfirm={() => {
          setShowRevokeConfirm(false);
          if (onRevoke) onRevoke();
        }}
        onCancel={() => setShowRevokeConfirm(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  platformLogo: { width: 32, height: 32 },
});
