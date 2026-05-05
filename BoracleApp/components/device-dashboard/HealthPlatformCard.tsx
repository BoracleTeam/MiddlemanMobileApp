/**
 * HealthPlatformCard - Card for Health Connect / HealthKit when permissions are granted.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useState } from "react";
import { Image, Pressable, StyleSheet, Switch, Text, View } from "react-native";

import type { DeviceMetricKind } from "@/domains/device-dashboard/models";
import { formatAgo } from "@/domains/device-dashboard/usecases/deviceManagerUseCases";
import { ConfirmModal } from "./ConfirmModal";
import { METRIC_ICON, metricLabel } from "./DashboardHelpers";
import { dashboardStyles as s } from "./DashboardStyles";
import type { DashboardTheme } from "./DashboardTheme";

// Platform logos
const HC_LOGO = require("@/assets/images/health_connect_logo.png");
const HK_LOGO = require("@/assets/images/health_kit_logo.png");

type HealthPlatformCardProps = {
  platform: {
    id: string;
    name: string;
    sourceType: "healthconnect" | "healthkit";
    enabled: boolean;
    lastSyncAt: number | null;
    /** Metric kinds granted by the user. Falls back to defaults if empty. */
    grantedMetricKinds?: string[];
  };
  ui: DashboardTheme;
  language: string;
  onSync?: () => void;
  onToggleEnabled?: (enabled: boolean) => void;
  onRevoke?: () => void;
};

export function HealthPlatformCard({
  platform,
  ui,
  language,
  onSync,
  onToggleEnabled,
  onRevoke,
}: HealthPlatformCardProps) {
  const vi = language === "vi";
  const isEnabled = platform.enabled;
  const [showRevokeConfirm, setShowRevokeConfirm] = useState(false);

  const isHealthConnect = platform.sourceType === "healthconnect";
  const isHealthKit = platform.sourceType === "healthkit";
  const platformName = isHealthConnect
    ? "Health Connect"
    : isHealthKit
      ? "Apple Health"
      : platform.name;
  const platformColor = isHealthConnect ? "#34a853" : "#ea4335";
  const platformIcon = isHealthConnect ? "favorite" : "favorite-border";

  // Metric kinds: use granted permissions if available, otherwise fall back to defaults
  const DEFAULT_HC_KINDS: DeviceMetricKind[] = ["heart", "steps", "spo2"];
  const DEFAULT_HK_KINDS: DeviceMetricKind[] = ["heart", "steps", "sleep"];
  const defaultKinds = isHealthConnect ? DEFAULT_HC_KINDS : DEFAULT_HK_KINDS;
  const _metricKinds =
    (platform.grantedMetricKinds?.length ?? 0) > 0
      ? platform.grantedMetricKinds!
      : defaultKinds;
  const ALL_KINDS: DeviceMetricKind[] = [
    "heart",
    "steps",
    "sleep",
    "spo2",
    "pressure",
    "temperature",
    "calories",
    "battery",
  ];
  const metricKinds = _metricKinds.filter(
    (k): k is DeviceMetricKind =>
      ALL_KINDS.includes(k as DeviceMetricKind),
  );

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
        {/* Main Row: Icon + Info + Status */}
        <View style={s.deviceMainRow}>
          {/* Platform Icon */}
          <View
            style={[
              s.deviceIconContainer,
              {
                backgroundColor: isEnabled
                  ? `${platformColor}15`
                  : `${ui.neutral}10`,
              },
            ]}
          >
            <Image
              source={isHealthConnect ? HC_LOGO : HK_LOGO}
              style={styles.platformLogo}
              resizeMode="contain"
            />
            <View
              style={[
                s.deviceStatusDot,
                {
                  backgroundColor: isEnabled ? ui.success : ui.neutral,
                  borderColor: ui.cardBackground,
                },
              ]}
            />
          </View>

          {/* Platform Info */}
          <View style={s.deviceInfoCol}>
            <Text
              style={[s.deviceName, { color: ui.textPrimary }]}
              numberOfLines={1}
            >
              {platformName}
            </Text>
            <Text
              style={[s.deviceId, { color: ui.textSecondary }]}
              numberOfLines={1}
            >
              {isEnabled
                ? vi
                  ? "Đã kết nối"
                  : "Connected"
                : vi
                  ? "Tạm dừng đồng bộ"
                  : "Sync paused"}
            </Text>

            {/* Platform type badge + Sync info */}
            <View style={s.deviceMetaRow}>
              <View
                style={[
                  s.metaChip,
                  { backgroundColor: `${platformColor}15` },
                ]}
              >
                <MaterialIcons
                  name="verified"
                  size={12}
                  color={platformColor}
                />
                <Text
                  style={[
                    s.metaChipText,
                    { color: platformColor },
                  ]}
                >
                  {isHealthConnect ? "Android" : "iOS"}
                </Text>
              </View>
              {platform.lastSyncAt && (
                <View style={s.metaChip}>
                  <MaterialIcons
                    name="schedule"
                    size={12}
                    color={ui.neutral}
                  />
                  <Text
                    style={[s.metaChipText, { color: ui.neutral }]}
                  >
                    {vi ? "Sync: " : "Synced: "}
                    {formatAgo(platform.lastSyncAt, language)}
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* Status Badge + Toggle */}
          <View style={s.statusToggleRow}>
            <View
              style={[
                s.statusBadgeContainer,
                {
                  backgroundColor: isEnabled
                    ? `${ui.success}15`
                    : `${ui.neutral}10`,
                },
              ]}
            >
              <View
                style={[
                  s.statusDotMini,
                  {
                    backgroundColor: isEnabled
                      ? platformColor
                      : ui.neutral,
                  },
                ]}
              />
              <Text
                style={[
                  s.statusBadgeText,
                  { color: isEnabled ? platformColor : ui.neutral },
                ]}
              >
                {isEnabled ? "Active" : "Paused"}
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

        {/* Metric Chips - Based on granted permissions */}
        {metricKinds.length > 0 && (
          <View style={s.chipRow}>
            {metricKinds.map((kind) => (
              <View
                key={kind}
                style={[s.metricChip, { backgroundColor: ui.chipBg }]}
              >
                <MaterialIcons
                  name={METRIC_ICON[kind]}
                  size={13}
                  color={isEnabled ? platformColor : ui.neutral}
                />
                <Text
                  style={[s.metricChipText, { color: ui.textSecondary }]}
                >
                  {metricLabel(kind, language)}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Action Buttons */}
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
              <MaterialIcons name="sync" size={16} color="#ffffff" />
              <Text
                style={[
                  s.healthActionButtonText,
                  { color: "#ffffff" },
                ]}
              >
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
              <MaterialIcons name="block" size={16} color={ui.danger} />
              <Text
                style={[
                  s.healthActionButtonText,
                  s.healthActionButtonTextDanger,
                  { color: ui.danger },
                ]}
              >
                {vi ? "Hủy quyền" : "Revoke"}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Revoke Confirmation */}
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
  platformLogo: {
    width: 32,
    height: 32,
  },
});