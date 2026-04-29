/**
 * UnifiedDeviceDashboard - Main device management screen.
 * Composes sub-components for BLE devices, Health Connect, and HealthKit.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { AddDeviceActionCard } from "./AddDeviceActionCard";
import { dashboardStyles as s } from "./DashboardStyles";
import { useDashboardTheme } from "./DashboardTheme";
import { DiscoverySheet } from "./DiscoverySheet";
import { HealthPlatformCard } from "./HealthPlatformCard";
import { PermissionModal } from "./PermissionModal";
import { RegisteredDeviceCard } from "./RegisteredDeviceCard";

import { useDeviceManager } from "@/domains/device-dashboard/hooks/useDeviceManager";
import { useAppPreferences } from "@/shared/preferences/AppPreferencesContext";

// ── Section title with optional tooltip ──────────────────
function SectionHeader({
  title,
  ui,
  language,
  tooltipText,
}: {
  title: string;
  ui: ReturnType<typeof useDashboardTheme>;
  language: string;
  tooltipText?: string;
}) {
  const [showTip, setShowTip] = useState(false);

  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6, marginBottom: 12 }}>
      <Text style={[s.sectionTitle, { color: ui.textPrimary, marginBottom: 0 }]}>
        {title}
      </Text>
      {tooltipText && (
        <View>
          <Pressable
            onPress={() => setShowTip(v => !v)}
            hitSlop={8}
            style={{ marginTop: 2 }}
          >
            <MaterialIcons
              name="help-outline"
              size={16}
              color={ui.textSecondary}
            />
          </Pressable>
          {showTip && (
            <View
              style={[
                s.tooltipBox,
                { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
              ]}
            >
              <Text style={[s.tooltipText, { color: ui.textSecondary }]}>
                {tooltipText}
              </Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

// ── Main component ───────────────────────────────────────
export function UnifiedDeviceDashboard() {
  const { language } = useAppPreferences();
  const insets = useSafeAreaInsets();
  const ui = useDashboardTheme();
  const manager = useDeviceManager({ language });

  const vi = language === "vi";
  const myDevicesSources = manager.myDevicesSources ?? [];
  const hasMyDevices = myDevicesSources.some(d => d.deviceType === 'ble');
  const connectedBleCount = myDevicesSources.filter(d => d.deviceType === 'ble' && d.connectionState === 'connected').length;
  const totalBleCount = myDevicesSources.filter(d => d.deviceType === 'ble').length;

  return (
    <SafeAreaView
      edges={["left", "right", "top"]}
      style={[s.screen, { backgroundColor: ui.pageBackground }]}
    >
      <ScrollView
        style={s.scrollView}
        contentContainerStyle={[
          s.content,
          { paddingBottom: Math.max(100, insets.bottom + 90) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={manager.isRefreshing}
            onRefresh={() => void manager.refreshAll()}
            tintColor={ui.accent}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={s.header}>
          <Text style={[s.headerTitle, { color: ui.textPrimary }]}>
            {vi ? "Thiết bị của tôi" : "My Devices"}
          </Text>
          <Text style={[s.headerSubtitle, { color: ui.textSecondary }]}>
            {manager.isRefreshing
              ? vi
                ? "Đang làm mới..."
                : "Refreshing..."
              : hasMyDevices
                ? vi
                  ? `${connectedBleCount}/${totalBleCount} thiết bị đang kết nối`
                  : `${connectedBleCount}/${totalBleCount} devices connected`
                : vi
                  ? "Chưa có thiết bị nào"
                  : "No devices yet"}
          </Text>
        </View>

        {/* Reconnecting Banner */}
        {manager.reconnecting ? (
          <View
            style={[
              s.reconnectingBanner,
              {
                backgroundColor: `${ui.accent}15`,
                borderColor: ui.accent,
              },
            ]}
          >
            <ActivityIndicator size="small" color={ui.accent} />
            <Text style={[s.reconnectingText, { color: ui.accent }]}>
              {vi
                ? "Đang tìm kiếm thiết bị đã đăng ký..."
                : "Searching for registered devices..."}
            </Text>
          </View>
        ) : null}

        {/* My Devices Section - BLE only */}
        {myDevicesSources.some(d =>
          (d.connectionState === 'connected' || d.connectionState === 'connecting') && d.deviceType === 'ble'
        ) ? (
          <View style={s.section}>
            <SectionHeader
              title={vi ? "Đang kết nối" : "Connecting"}
              ui={ui}
              language={language}
              tooltipText={vi
                ? "Các thiết bị đang kết nối với app qua Bluetooth."
                : "Devices connected to the app via Bluetooth."}
            />
            {myDevicesSources
              .filter(d =>
                (d.connectionState === 'connected' || d.connectionState === 'connecting') && d.deviceType === 'ble'
              )
              .map(device => (
                <RegisteredDeviceCard
                  key={device.id}
                  device={device}
                  ui={ui}
                  language={language}
                  onDisconnect={() => void manager.disconnectBle(device.id)}
                  onRemove={() => void manager.removeDevice(device.id)}
                  onSync={device.kind !== 'ble' ? () => void manager.manualSync(device) : undefined}
                  onToggleEnabled={enabled => void manager.setDeviceEnabled(device.id, enabled)}
                />
              ))}
          </View>
        ) : null}

        {/* Out of Range Devices - BLE disconnected */}
        {myDevicesSources.some(d =>
          d.connectionState === 'disconnected' && d.enabled !== false && d.deviceType === 'ble'
        ) ? (
          <View style={s.section}>
            <SectionHeader
              title={vi ? "Thiết bị ngoài tầm" : "Out of Range"}
              ui={ui}
              language={language}
              tooltipText={vi
                ? "Thiết bị không khả dụng. Bật Bluetooth và đưa thiết bị lại gần để kết nối lại."
                : "Devices unavailable. Turn on Bluetooth and move closer to reconnect."}
            />
            {myDevicesSources
              .filter(d => d.connectionState === 'disconnected' && d.enabled !== false && d.deviceType === 'ble')
              .map(device => (
                <RegisteredDeviceCard
                  key={device.id}
                  device={device}
                  ui={ui}
                  language={language}
                  onDisconnect={() => void manager.disconnectBle(device.id)}
                  onRemove={() => void manager.removeDevice(device.id)}
                  onSync={device.kind !== 'ble' ? () => void manager.manualSync(device) : undefined}
                  onToggleEnabled={enabled => void manager.setDeviceEnabled(device.id, enabled)}
                />
              ))}
          </View>
        ) : null}

        {/* Disabled Devices Section */}
        {myDevicesSources.some(d =>
          d.enabled === false && d.deviceType === 'ble'
        ) ? (
          <View style={s.section}>
            <SectionHeader
              title={vi ? "Đã tắt" : "Disabled"}
              ui={ui}
              language={language}
              tooltipText={vi
                ? "Thiết bị đã tắt bằng công tắc. Bật lại để sử dụng."
                : "Devices turned off via the switch. Re-enable to use."}
            />
            {myDevicesSources
              .filter(d => d.enabled === false && d.deviceType === 'ble')
              .map(device => (
                <RegisteredDeviceCard
                  key={device.id}
                  device={device}
                  ui={ui}
                  language={language}
                  onDisconnect={() => void manager.disconnectBle(device.id)}
                  onRemove={() => void manager.removeDevice(device.id)}
                  onSync={device.kind !== 'ble' ? () => void manager.manualSync(device) : undefined}
                  onToggleEnabled={enabled => void manager.setDeviceEnabled(device.id, enabled)}
                />
              ))}
          </View>
        ) : null}

        {/* Health Section - Health Connect + HealthKit */}
        {manager.healthPlatforms.length > 0 || manager.canConnectHealthConnect || manager.canConnectHealthKit ? (
          <View style={s.section}>
            <SectionHeader
              title={vi ? "Kết nối nền tảng" : "Platform Connections"}
              ui={ui}
              language={language}
              tooltipText={vi
                ? "Đồng bộ dữ liệu sức khỏe từ Health Connect (Android) hoặc Apple Health (iOS)."
                : "Sync health data from Health Connect (Android) or Apple Health (iOS)."}
            />

            {/* Registered Health platforms */}
            {manager.healthPlatforms
              .filter(p => {
                const isAuthorized =
                  (p.sourceType === 'healthconnect' && manager.healthConnect?.isAuthorized) ||
                  (p.sourceType === 'healthkit' && manager.healthKit?.isAuthorized);
                return isAuthorized;
              })
              .map(platform => (
                <HealthPlatformCard
                  key={platform.id}
                  platform={platform}
                  ui={ui}
                  language={language}
                  onSync={() => void manager.healthPlatformSync(platform.id)}
                  onToggleEnabled={enabled => void manager.setDeviceEnabled(platform.id, enabled)}
                  onRevoke={() => void manager.removeDevice(platform.id)}
                />
              ))}

            {/* Connect Health Connect (Android) */}
            {manager.canConnectHealthConnect ? (
              <AddDeviceActionCard
                ui={ui}
                language={language}
                icon="favorite"
                iconColor="#34a853"
                title="Health Connect"
                description={
                  vi
                    ? "Kết nối dữ liệu sức khỏe từ Android"
                    : "Connect health data from Android"
                }
                buttonText={vi ? "Kết nối" : "Connect"}
                onPress={() => void manager.connectHealthConnect()}
                disabled={manager.busyMap["healthconnect-connect"]}
              />
            ) : null}

            {/* Connect HealthKit (iOS) */}
            {manager.canConnectHealthKit ? (
              <AddDeviceActionCard
                ui={ui}
                language={language}
                icon="favorite-border"
                iconColor="#ea4335"
                title="Apple Health"
                description={
                  vi
                    ? "Kết nối dữ liệu sức khỏe từ iPhone"
                    : "Connect health data from iPhone"
                }
                buttonText={vi ? "Kết nối" : "Connect"}
                onPress={() => void manager.connectHealthKit()}
                disabled={manager.busyMap["healthkit-connect"]}
              />
            ) : null}
          </View>
        ) : null}

        {/* Add New Section */}
        <View style={s.section}>
          <SectionHeader
            title={vi ? "Thêm thiết bị mới" : "Add New Device"}
            ui={ui}
            language={language}
            tooltipText={vi
              ? "Quét thiết bị Bluetooth hoặc kết nối ứng dụng sức khỏe để đồng bộ dữ liệu."
              : "Scan Bluetooth devices or connect health apps to sync data."}
          />
          <AddDeviceActionCard
            ui={ui}
            language={language}
            icon="bluetooth-searching"
            title={vi ? "Quét thiết bị BLE" : "Scan BLE Devices"}
            description={
              vi
                ? "Tìm và kết nối thiết bị Bluetooth xung quanh"
                : "Find and connect nearby Bluetooth devices"
            }
            buttonText={
              manager.isScanning
                ? vi
                  ? "Đang quét..."
                  : "Scanning..."
                : vi
                  ? "Bắt đầu quét"
                  : "Start Scan"
            }
            buttonIcon={manager.isScanning ? undefined : "radar"}
            isLoading={manager.isScanning}
            onPress={() => void manager.openDiscovery()}
            disabled={manager.busyMap["ble-scan"]}
          />
        </View>

        {/* Background Service Badge */}
        {manager.backgroundServiceRunning ? (
          <View
            style={[
              s.serviceBadge,
              {
                backgroundColor: `${ui.success}15`,
                borderColor: ui.success,
              },
            ]}
          >
            <View style={[s.serviceDot, { backgroundColor: ui.success }]} />
            <Text style={[s.serviceBadgeText, { color: ui.success }]}>
              {vi ? "Đang chạy nền" : "Running in background"}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {/* Floating Add Button */}
      <Pressable
        onPress={() => void manager.openDiscovery()}
        style={({ pressed }) => [
          s.fab,
          { backgroundColor: ui.accent, bottom: Math.max(24, insets.bottom + 20) },
          pressed && { transform: [{ scale: 0.95 }], opacity: 0.9 },
        ]}
      >
        <MaterialIcons name="add" size={28} color="#ffffff" />
      </Pressable>

      {/* Discovery Sheet */}
      <DiscoverySheet
        visible={manager.discoveryVisible}
        devices={manager.discoveredDevices}
        scanning={manager.isScanning}
        language={language}
        ui={ui}
        pairingDeviceId={manager.pairingDeviceId}
        onClose={manager.closeDiscovery}
        onPair={deviceId => void manager.pairDevice(deviceId)}
        onScan={manager.startScan}
        connectedDeviceIds={manager.connectedBleDeviceIds}
        connectingDeviceIds={manager.connectingBleDeviceIds}
      />

      {/* Permission Modal */}
      <PermissionModal
        guide={manager.permissionGuide}
        language={language}
        ui={ui}
        onClose={manager.dismissPermissionGuide}
        onOpenSettings={sourceKind =>
          void manager.openSourceSettings(sourceKind)
        }
      />
    </SafeAreaView>
  );
}
