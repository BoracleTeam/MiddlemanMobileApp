/**
 * RegisteredDeviceCard - Card for registered BLE devices.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

import {
  formatAgo,
  getBleSignalLabel,
} from "@/domains/device-dashboard/usecases/deviceManagerUseCases";
import type { UnifiedDeviceSource } from "@/domains/device-dashboard/models";
import { ConfirmModal } from "./ConfirmModal";
import { MiniSparkline } from "./MiniSparkline";
import { dashboardStyles as s } from "./DashboardStyles";
import type { DashboardTheme } from "./DashboardTheme";
import { METRIC_ICON, getDeviceIcon, metricLabel } from "./DashboardHelpers";

type RegisteredDeviceCardProps = {
  device: UnifiedDeviceSource;
  ui: DashboardTheme;
  language: string;
  onDisconnect: () => void;
  onRemove: () => void;
  onSync?: () => void;
  onToggleEnabled?: (enabled: boolean) => void;
};

export function RegisteredDeviceCard({
  device,
  ui,
  language,
  onDisconnect,
  onRemove,
  onSync,
  onToggleEnabled,
}: RegisteredDeviceCardProps) {
  const vi = language === "vi";
  const tr = (vitext: string, entext: string) => (vi ? vitext : entext);
  const isConnected = device.connectionState === "connected";
  const isConnecting = device.status === "connecting";
  const isSyncing = device.status === "syncing";
  const isOffline = !isConnected && !isConnecting && !isSyncing;
  const isEnabled = device.enabled !== false;
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showDisconnectConfirm, setShowDisconnectConfirm] = useState(false);

  const iconColor =
    isConnected && isEnabled
      ? ui.success
      : isConnecting
        ? ui.accent
        : ui.neutral;

  return (
    <>
      <View
        style={[
          s.deviceCard,
          {
            backgroundColor: ui.cardBackground,
            borderLeftWidth: 4,
            borderLeftColor:
              isConnected && isEnabled ? ui.success : ui.neutral,
            opacity: isEnabled ? 1 : 0.6,
          },
        ]}
      >
        {/* Main Row: Icon + Info + Status */}
        <View style={s.deviceMainRow}>
          {/* Device Icon */}
          <View
            style={[
              s.deviceIconContainer,
              {
                backgroundColor: isConnected
                  ? `${ui.success}15`
                  : `${ui.neutral}10`,
              },
            ]}
          >
            <MaterialIcons
              name={getDeviceIcon(device)}
              size={32}
              color={iconColor}
            />
            <View
              style={[
                s.deviceStatusDot,
                {
                  backgroundColor: isConnected
                    ? ui.success
                    : isConnecting
                      ? ui.accent
                      : ui.neutral,
                  borderColor: ui.cardBackground,
                },
              ]}
            />
          </View>

          {/* Device Info */}
          <View style={s.deviceInfoCol}>
            <Text
              style={[s.deviceName, { color: ui.textPrimary }]}
              numberOfLines={1}
            >
              {device.title}
            </Text>
            <Text
              style={[s.deviceId, { color: ui.textSecondary }]}
              numberOfLines={1}
            >
              {device.subtitle.slice(-12)}
            </Text>

            {/* Meta row */}
            <View style={s.deviceMetaRow}>
              {isConnected && device.signalStrength != null && (
                <View style={s.metaChip}>
                  <MaterialIcons
                    name="signal-cellular-alt"
                    size={12}
                    color={ui.accent}
                  />
                  <Text
                    style={[s.metaChipText, { color: ui.accent }]}
                  >
                    {device.signalStrength}
                  </Text>
                </View>
              )}
              {device.batteryLevel != null && (
                <View style={s.metaChip}>
                  <MaterialIcons
                    name="battery-full"
                    size={12}
                    color={device.batteryLevel < 20 ? ui.danger : ui.success}
                  />
                  <Text
                    style={[
                      s.metaChipText,
                      {
                        color:
                          device.batteryLevel < 20
                            ? ui.danger
                            : ui.success,
                      },
                    ]}
                  >
                    {device.batteryLevel}%
                  </Text>
                </View>
              )}
              {isOffline && device.lastSeenAt && (
                <View style={s.metaChip}>
                  <MaterialIcons
                    name="schedule"
                    size={12}
                    color={ui.neutral}
                  />
                  <Text style={[s.metaChipText, { color: ui.neutral }]}>
                    {formatAgo(device.lastSeenAt, language)}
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
                  backgroundColor:
                    isConnected && isEnabled
                      ? `${ui.success}15`
                      : `${ui.neutral}10`,
                },
              ]}
            >
              {isConnecting || isSyncing ? (
                <ActivityIndicator size="small" color={ui.accent} />
              ) : (
                <View
                  style={[
                    s.statusDotMini,
                    { backgroundColor: iconColor },
                  ]}
                />
              )}
              <Text style={[s.statusBadgeText, { color: iconColor }]}>
                {isConnected && isEnabled
                  ? tr('Trực tuyến', 'Online')
                  : isConnecting
                    ? "..."
                    : isSyncing
                      ? "..."
                      : tr('Ngoại tuyến', 'Offline')}
              </Text>
            </View>
            {onToggleEnabled && (
              <Switch
                value={isEnabled}
                onValueChange={onToggleEnabled}
                trackColor={{ false: ui.neutral, true: ui.success }}
                thumbColor="#ffffff"
                ios_backgroundColor={ui.neutral}
                disabled={isConnecting || isSyncing}
              />
            )}
          </View>
        </View>

        {/* Metric Chips */}
        {device.metricKinds.length > 0 && (
          <View style={s.chipRow}>
            {device.metricKinds.slice(0, 3).map((kind) => (
              <View
                key={kind}
                style={[s.metricChip, { backgroundColor: ui.chipBg }]}
              >
                <MaterialIcons
                  name={METRIC_ICON[kind]}
                  size={13}
                  color={iconColor}
                />
                <Text
                  style={[s.metricChipText, { color: ui.textSecondary }]}
                >
                  {metricLabel(kind, language)}
                </Text>
              </View>
            ))}
            {device.metricKinds.length > 3 && (
              <Text style={[s.moreMetrics, { color: ui.textSecondary }]}>
                +{device.metricKinds.length - 3}
              </Text>
            )}
          </View>
        )}

        {/* Live Data Preview */}
        {isConnected &&
          device.sparkline &&
          device.sparkline.length > 1 && (
            <View style={[s.sparklineRow, { borderColor: ui.divider }]}>
              <View style={s.sparklineLabelRow}>
                <View
                  style={[s.liveIndicator, { backgroundColor: ui.success }]}
                />
                <Text
                  style={[s.sparklineLabel, { color: ui.textSecondary }]}
                >
                  {vi ? "Dữ liệu thực" : "Live Data"}
                </Text>
              </View>
              <MiniSparkline
                values={device.sparkline}
                color={ui.success}
              />
            </View>
          )}

        {/* Action Buttons */}
        <View style={s.actionRow}>
          {isConnected ? (
            <Pressable
              onPress={() => setShowDisconnectConfirm(true)}
              style={({ pressed }) => [
                s.actionButton,
                s.actionButtonWarning,
                { borderColor: ui.danger },
                pressed && { opacity: 0.8 },
              ]}
            >
              <MaterialIcons name="link-off" size={18} color={ui.danger} />
              <Text
                style={[
                  s.actionButtonTextWarning,
                  { color: ui.danger },
                ]}
              >
                {vi ? "Ngắt kết nối" : "Disconnect"}
              </Text>
            </Pressable>
          ) : isConnecting ? (
            <Pressable
              disabled
              style={[
                s.actionButton,
                s.actionButtonDisabled,
                {
                  borderColor: `${ui.accent}50`,
                  backgroundColor: `${ui.accent}10`,
                },
              ]}
            >
              <ActivityIndicator size="small" color={ui.accent} />
              <Text
                style={[
                  s.actionButtonTextMuted,
                  { color: ui.accent },
                ]}
              >
                {vi ? "Đang kết nối..." : "Connecting..."}
              </Text>
            </Pressable>
          ) : null}
          {device.kind !== "ble" && onSync && isEnabled ? (
            <Pressable
              onPress={onSync}
              style={({ pressed }) => [
                s.actionButton,
                s.actionButtonPrimary,
                { backgroundColor: ui.accent },
                pressed && { opacity: 0.8 },
              ]}
            >
              <MaterialIcons name="sync" size={18} color="#ffffff" />
              <Text style={s.actionButtonTextPrimary}>
                {vi ? "Đồng bộ" : "Sync"}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setShowDeleteConfirm(true)}
            style={({ pressed }) => [
              s.actionButton,
              s.actionButtonDanger,
              { flex: 1 },
              { borderColor: `${ui.danger}50` },
              pressed && { opacity: 0.8 },
            ]}
          >
            <MaterialIcons
              name="delete-forever"
              size={18}
              color={ui.danger}
            />
            <Text style={[s.actionButtonTextDanger, { color: ui.danger }]}>
              {vi ? "Xóa" : "Remove"}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Delete Confirmation */}
      <ConfirmModal
        visible={showDeleteConfirm}
        ui={ui}
        language={language}
        title={vi ? "Xóa thiết bị?" : "Remove Device?"}
        message={
          vi
            ? `Bạn có chắc muốn xóa "${device.title}" khỏi danh sách? Thiết bị sẽ cần được kết nối lại nếu muốn sử dụng.`
            : `Are you sure you want to remove "${device.title}" from your list? You will need to reconnect if you want to use it again.`
        }
        confirmText={vi ? "Xóa thiết bị" : "Remove Device"}
        confirmColor={ui.danger}
        icon="delete-forever"
        iconColor={ui.danger}
        onConfirm={() => {
          setShowDeleteConfirm(false);
          onRemove();
        }}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      {/* Disconnect Confirmation */}
      <ConfirmModal
        visible={showDisconnectConfirm}
        ui={ui}
        language={language}
        title={vi ? "Ngắt kết nối?" : "Disconnect Device?"}
        message={
          vi
            ? `Ngắt kết nối "${device.title}"? Bạn có thể kết nối lại sau.`
            : `Disconnect "${device.title}"? You can reconnect later.`
        }
        confirmText={vi ? "Ngắt kết nối" : "Disconnect"}
        confirmColor={ui.danger}
        icon="link-off"
        iconColor={ui.danger}
        onConfirm={() => {
          setShowDisconnectConfirm(false);
          onDisconnect();
        }}
        onCancel={() => setShowDisconnectConfirm(false)}
      />
    </>
  );
}
