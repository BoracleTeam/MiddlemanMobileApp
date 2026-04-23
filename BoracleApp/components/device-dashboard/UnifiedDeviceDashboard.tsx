import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import Svg, { Circle, Path, Rect } from "react-native-svg";

import { useDeviceManager } from "@/domains/device-dashboard/hooks/useDeviceManager";
import type {
  DeviceMetricKind,
  DiscoveryDevice,
  PermissionGuide,
  UnifiedDeviceSource,
} from "@/domains/device-dashboard/models";
import {
  formatAgo,
  getBleSignalLabel,
} from "@/domains/device-dashboard/usecases/deviceManagerUseCases";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useAppPreferences } from "@/shared/preferences/AppPreferencesContext";

const METRIC_ICON: Record<
  DeviceMetricKind,
  keyof typeof MaterialIcons.glyphMap
> = {
  heart: "favorite",
  steps: "directions-walk",
  sleep: "hotel",
  spo2: "air",
  pressure: "monitor-heart",
  temperature: "device-thermostat",
  calories: "local-fire-department",
  battery: "battery-full",
};

type DashboardTheme = {
  pageBackground: string;
  sectionHeader: string;
  sectionSub: string;
  cardBackground: string;
  cardBorder: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  success: string;
  danger: string;
  neutral: string;
  shadow: string;
  chipBg: string;
  divider: string;
  modalBg: string;
};

export function UnifiedDeviceDashboard() {
  const { language } = useAppPreferences();
  const manager = useDeviceManager({ language });
  const [addDeviceVisible, setAddDeviceVisible] = useState(false);
  const colorScheme = useColorScheme();
  const insets = useSafeAreaInsets();
  const isDark = colorScheme === "dark";
  const ui = useMemo(
    () => ({
      pageBackground: isDark ? "#0b1220" : "#eef3f9",
      sectionHeader: isDark ? "#e2e8f0" : "#0f172a",
      sectionSub: isDark ? "#8ea0b8" : "#516174",
      cardBackground: isDark ? "#111c2d" : "#ffffff",
      cardBorder: isDark ? "#2a3c54" : "#d8e2ee",
      textPrimary: isDark ? "#f8fafc" : "#122033",
      textSecondary: isDark ? "#9db0c9" : "#5f7289",
      accent: "#0a7ea4",
      success: "#16a34a",
      danger: "#dc2626",
      neutral: "#94a3b8",
      shadow: "#06101d",
      chipBg: isDark ? "#142236" : "#f2f8ff",
      divider: isDark ? "#30445f" : "#d7e4f2",
      modalBg: "rgba(3, 7, 18, 0.45)",
    }),
    [isDark],
  );

  return (
    <SafeAreaView
      edges={["left", "right"]}
      style={[styles.screen, { backgroundColor: ui.pageBackground }]}
    >
      <SectionList
        sections={manager.sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        refreshControl={
          <RefreshControl
            refreshing={false}
            onRefresh={() => void manager.refreshAll()}
            tintColor={ui.accent}
          />
        }
        ListHeaderComponent={
          <>
            <DashboardHeader
              ui={ui}
              language={language}
              activeBleCount={manager.connectedBleDeviceIds?.length ?? 0}
              isHealthKitConnected={manager.canConnectHealthKit === false}
              isHealthConnectConnected={
                manager.canConnectHealthConnect === false
              }
              backgroundServiceRunning={manager.backgroundServiceRunning}
            />
            {manager.isInitialLoading ? <DashboardSkeleton ui={ui} /> : null}
            {!manager.isInitialLoading && manager.emptyStateVisible ? (
              <EmptyState
                ui={ui}
                language={language}
                onPrimary={() => setAddDeviceVisible(true)}
              />
            ) : null}
          </>
        }
        renderSectionHeader={({ section }) =>
          manager.isInitialLoading ||
          manager.emptyStateVisible ||
          section.data.length === 0 ? null : (
            <View style={styles.sectionHeaderWrap}>
              <Text style={[styles.sectionTitle, { color: ui.sectionHeader }]}>
                {section.title}
              </Text>
              <Text style={[styles.sectionSubtitle, { color: ui.sectionSub }]}>
                {section.subtitle}
              </Text>
            </View>
          )
        }
        renderItem={({ item }) =>
          manager.isInitialLoading ? null : (
            <DeviceCard
              source={item}
              ui={ui}
              language={language}
              isBusy={
                !!manager.busyMap[`${item.kind}-sync`] ||
                !!manager.busyMap[`${item.kind}-connect`] ||
                (item.kind === "ble" && !!manager.busyMap["ble-pair"])
              }
              onPressPrimary={() => void manager.primaryAction(item)}
              onLongPress={() => void manager.manualSync(item)}
              onSyncNow={() => void manager.manualSync(item)}
              onDisconnect={() => void manager.disconnectBle(item.id)}
              onOpenSettings={(kind) =>
                void manager.openSourceSettings(
                  kind === "healthconnect"
                    ? "healthconnect"
                    : kind === "healthkit"
                      ? "healthkit"
                      : undefined,
                )
              }
            />
          )
        }
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(86, insets.bottom + 84) },
        ]}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        SectionSeparatorComponent={() => <View style={{ height: 22 }} />}
      />

      <DiscoverySheet
        visible={manager.discoveryVisible}
        devices={manager.discoveredDevices.map((d) => ({
          ...d,
          isConnected: manager.connectedBleDeviceIds?.includes(d.id) ?? false,
        }))}
        scanning={manager.isScanning}
        language={language}
        ui={ui}
        pairingDeviceId={manager.pairingDeviceId}
        onClose={manager.closeDiscovery}
        onPair={(deviceId) => void manager.pairDevice(deviceId)}
      />

      <AddDeviceModal
        visible={addDeviceVisible}
        ui={ui}
        language={language}
        canConnectHealthConnect={manager.canConnectHealthConnect}
        canConnectHealthKit={manager.canConnectHealthKit}
        platform={manager.platform}
        onClose={() => setAddDeviceVisible(false)}
        onScanBle={() => {
          setAddDeviceVisible(false);
          void manager.openDiscovery();
        }}
        onConnectHealthKit={() => {
          setAddDeviceVisible(false);
          void manager.connectHealthKit();
        }}
        onConnectHealthConnect={() => {
          setAddDeviceVisible(false);
          void manager.connectHealthConnect();
        }}
      />

      <PermissionModal
        guide={manager.permissionGuide}
        language={language}
        ui={ui}
        onClose={manager.dismissPermissionGuide}
        onOpenSettings={(sourceKind) =>
          void manager.openSourceSettings(sourceKind)
        }
      />

      {/* Mini circular FAB – floating bottom-right, anchored above bottom inset */}
      <Pressable
        onPress={() => setAddDeviceVisible(true)}
        style={({ pressed }) => [
          styles.miniFab,
          {
            backgroundColor: ui.accent,
            bottom: Math.max(20, insets.bottom + 16),
          },
          pressed && { opacity: 0.82, transform: [{ scale: 0.93 }] },
        ]}
        accessibilityRole="button"
        accessibilityLabel={language === "vi" ? "Thêm thiết bị" : "Add device"}
      >
        <MaterialIcons name="add" size={26} color="#fff" />
      </Pressable>
    </SafeAreaView>
  );
}

function DashboardHeader({
  ui,
  language,
  activeBleCount,
  isHealthKitConnected,
  isHealthConnectConnected,
  backgroundServiceRunning,
}: {
  ui: DashboardTheme;
  language: string;
  activeBleCount: number;
  isHealthKitConnected: boolean;
  isHealthConnectConnected: boolean;
  backgroundServiceRunning: boolean;
}) {
  const totalConnected =
    activeBleCount +
    (isHealthKitConnected ? 1 : 0) +
    (isHealthConnectConnected ? 1 : 0);
  const vi = language === "vi";
  return (
    <View style={styles.pageHeader}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.pageTitle, { color: ui.textPrimary }]}>
          {vi ? "Thiết bị & Sức khoẻ" : "Devices & Health"}
        </Text>
        <Text style={[styles.pageSubtitle, { color: ui.textSecondary }]}>
          {totalConnected === 0
            ? vi
              ? "Chưa có nguồn nào đang hoạt động"
              : "No active sources"
            : vi
              ? `${totalConnected} nguồn đang kết nối`
              : `${totalConnected} source${totalConnected > 1 ? "s" : ""} connected`}
        </Text>
      </View>
      {/* Android background service status badge */}
      {backgroundServiceRunning ? (
        <View
          style={[
            styles.serviceBadge,
            {
              backgroundColor: ui.success + "22",
              borderColor: ui.success + "55",
            },
          ]}
        >
          <View style={[styles.serviceDot, { backgroundColor: ui.success }]} />
          <Text style={[styles.serviceBadgeText, { color: ui.success }]}>
            {vi ? "Ngầm" : "BG"}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function DeviceCard({
  source,
  ui,
  language,
  isBusy,
  onPressPrimary,
  onLongPress,
  onSyncNow,
  onDisconnect,
  onOpenSettings,
}: {
  source: UnifiedDeviceSource;
  ui: DashboardTheme;
  language: string;
  isBusy: boolean;
  onPressPrimary: () => void;
  onLongPress: () => void;
  onSyncNow: () => void;
  onDisconnect: () => void;
  onOpenSettings: (kind?: UnifiedDeviceSource["kind"]) => void;
}) {
  const batteryTone =
    source.batteryLevel != null && source.batteryLevel < 20
      ? ui.danger
      : ui.success;
  const iconName = resolveCardIcon(source);
  const showSyncAction =
    source.kind === "healthkit" || source.kind === "healthconnect";
  const isBleScanCard = source.id === "ble-scan";
  const showDisconnectAction =
    source.kind === "ble" &&
    !isBleScanCard &&
    (source.status === "active" ||
      source.status === "connecting" ||
      source.status === "syncing");
  const showSettingsAction = !isBleScanCard;
  const isLive =
    source.status === "active" &&
    !!source.sparkline &&
    source.sparkline.length > 1;
  return (
    <Pressable
      disabled={source.disabled}
      onPress={onPressPrimary}
      onLongPress={
        source.kind === "healthkit" || source.kind === "healthconnect"
          ? onLongPress
          : undefined
      }
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: ui.cardBackground,
          borderColor:
            source.status === "error" ? `${ui.danger}66` : ui.cardBorder,
          shadowColor: ui.shadow,
          opacity: source.disabled ? 0.7 : 1,
        },
        pressed && !source.disabled && styles.cardPressed,
      ]}
    >
      <View style={styles.cardHeader}>
        <View
          style={[
            styles.sourceIconWrap,
            { backgroundColor: ui.chipBg, borderColor: ui.cardBorder },
          ]}
        >
          <MaterialIcons name={iconName} size={20} color={ui.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.cardTitle, { color: ui.textPrimary }]}>
            {source.title}
          </Text>
          <Text
            style={[styles.cardSubtitle, { color: ui.textSecondary }]}
            numberOfLines={1}
          >
            {source.subtitle}
          </Text>
        </View>
        <StatusIndicator source={source} ui={ui} language={language} />
      </View>

      {isLive ? <LiveSignalPill ui={ui} language={language} /> : null}

      <Text style={[styles.cardBody, { color: ui.textSecondary }]}>
        {source.description}
      </Text>

      <View style={styles.infoRow}>
        {source.batteryLevel != null ? (
          <InfoPill
            icon="battery-full"
            label={`${language === "vi" ? "Pin" : "Battery"} ${source.batteryLevel}%`}
            color={batteryTone}
            ui={ui}
          />
        ) : null}
        {source.signalStrength != null ? (
          <InfoPill
            icon="network-cell"
            label={`RSSI ${source.signalStrength} dBm · ${getBleSignalLabel(source.signalStrength, language)}`}
            color={ui.accent}
            ui={ui}
          />
        ) : null}
        {source.lastSyncAt ? (
          <InfoPill
            icon="history"
            label={`${language === "vi" ? "Lan cuoi" : "Last sync"} ${formatAgo(source.lastSyncAt, language)}`}
            color={ui.neutral}
            ui={ui}
          />
        ) : null}
      </View>

      {source.metricKinds.length > 0 ? (
        <View style={styles.chipWrap}>
          {source.metricKinds.map((kind) => (
            <View
              key={kind}
              style={[
                styles.metricChip,
                { backgroundColor: ui.chipBg, borderColor: ui.cardBorder },
              ]}
            >
              <MaterialIcons
                name={METRIC_ICON[kind]}
                size={14}
                color={ui.accent}
              />
              <Text style={[styles.metricChipText, { color: ui.textPrimary }]}>
                {metricLabel(kind, language)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {source.sparkline && source.sparkline.length > 1 ? (
        <View style={[styles.sparklineCard, { borderColor: ui.divider }]}>
          <Text style={[styles.sparklineLabel, { color: ui.textSecondary }]}>
            {language === "vi"
              ? "Live Streaming Preview"
              : "Live Streaming Preview"}
          </Text>
          <Sparkline values={source.sparkline} stroke={ui.accent} />
        </View>
      ) : null}

      {source.errorMessage ? (
        <View
          style={[
            styles.errorBox,
            {
              backgroundColor: `${ui.danger}12`,
              borderColor: `${ui.danger}33`,
            },
          ]}
        >
          <MaterialIcons name="error-outline" size={16} color={ui.danger} />
          <Text style={[styles.errorText, { color: ui.danger }]}>
            {source.errorMessage}
          </Text>
        </View>
      ) : null}

      {source.supportNote ? (
        <Text style={[styles.supportNote, { color: ui.textSecondary }]}>
          {source.supportNote}
        </Text>
      ) : null}

      <View style={styles.quickActionsRow}>
        {isBleScanCard ? (
          <QuickActionButton
            icon="bluetooth-searching"
            label={source.actionLabel}
            ui={ui}
            emphasized
            disabled={source.disabled || isBusy}
            onPress={onPressPrimary}
          />
        ) : null}
        {showDisconnectAction ? (
          <QuickActionButton
            icon="link-off"
            label={language === "vi" ? "Disconnect" : "Disconnect"}
            ui={ui}
            disabled={
              source.disabled || isBusy || source.status === "connecting"
            }
            onPress={onDisconnect}
          />
        ) : null}
        {showSettingsAction ? (
          <QuickActionButton
            icon="settings"
            label={language === "vi" ? "Settings" : "Settings"}
            ui={ui}
            disabled={source.disabled}
            onPress={() => onOpenSettings(source.kind)}
          />
        ) : null}
        {showSyncAction ? (
          <QuickActionButton
            icon="sync"
            label={language === "vi" ? "Sync Now" : "Sync Now"}
            ui={ui}
            emphasized
            disabled={source.disabled || isBusy || source.status === "syncing"}
            onPress={onSyncNow}
          />
        ) : !isBleScanCard ? (
          <QuickActionButton
            icon={source.kind === "ble" ? "bluetooth-searching" : "add"}
            label={source.actionLabel}
            ui={ui}
            emphasized
            disabled={source.disabled || isBusy}
            onPress={onPressPrimary}
          />
        ) : null}
      </View>
      {source.longPressHint ? (
        <Text style={[styles.longPressHint, { color: ui.textSecondary }]}>
          {source.longPressHint}
        </Text>
      ) : null}
    </Pressable>
  );
}

function AddDeviceModal({
  visible,
  ui,
  language,
  canConnectHealthKit,
  canConnectHealthConnect,
  platform,
  onClose,
  onScanBle,
  onConnectHealthKit,
  onConnectHealthConnect,
}: {
  visible: boolean;
  ui: DashboardTheme;
  language: string;
  canConnectHealthKit: boolean;
  canConnectHealthConnect: boolean;
  platform: string;
  onClose: () => void;
  onScanBle: () => void;
  onConnectHealthKit: () => void;
  onConnectHealthConnect: () => void;
}) {
  const shouldShowConnectSection =
    canConnectHealthConnect || canConnectHealthKit;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={[styles.modalBackdrop, { backgroundColor: ui.modalBg }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
          ]}
        >
          <Text style={[styles.sheetTitle, { color: ui.textPrimary }]}>
            {language === "vi" ? "Add Device" : "Add Device"}
          </Text>
          <Text style={[styles.sheetSub, { color: ui.textSecondary }]}>
            {language === "vi"
              ? "Them nguon du lieu moi theo cach phu hop cho thiet bi hien tai."
              : "Add a new data source with actions available for this device."}
          </Text>

          <Pressable
            style={[
              styles.addOption,
              { borderColor: ui.divider, backgroundColor: ui.chipBg },
            ]}
            onPress={onScanBle}
          >
            <MaterialIcons
              name="bluetooth-searching"
              size={22}
              color={ui.accent}
            />
            <View style={{ flex: 1 }}>
              <Text style={[styles.addOptionTitle, { color: ui.textPrimary }]}>
                {language === "vi" ? "Scan BLE" : "Scan BLE"}
              </Text>
              <Text style={[styles.addOptionSub, { color: ui.textSecondary }]}>
                {language === "vi"
                  ? "Quet cac thiet bi Bluetooth xung quanh va pair ngay."
                  : "Discover nearby Bluetooth devices and pair instantly."}
              </Text>
            </View>
          </Pressable>

          {shouldShowConnectSection ? (
            <>
              <Text
                style={[styles.addSectionLabel, { color: ui.textSecondary }]}
              >
                {language === "vi"
                  ? "Connect Health Platform"
                  : "Connect Health Platform"}
              </Text>
              <View style={styles.platformGrid}>
                {canConnectHealthConnect ? (
                  <Pressable
                    onPress={onConnectHealthConnect}
                    style={({ pressed }) => [
                      styles.platformCard,
                      { borderColor: ui.divider, backgroundColor: ui.chipBg },
                      pressed && styles.discoveryRowPressed,
                    ]}
                  >
                    <View
                      style={[
                        styles.platformLogoCircle,
                        { backgroundColor: "#e6f4ea" },
                      ]}
                    >
                      <MaterialIcons
                        name="favorite"
                        size={18}
                        color="#1a7f37"
                      />
                    </View>
                    <Text
                      style={[styles.platformTitle, { color: ui.textPrimary }]}
                    >
                      Health Connect
                    </Text>
                  </Pressable>
                ) : null}

                {canConnectHealthKit ? (
                  <Pressable
                    onPress={onConnectHealthKit}
                    style={({ pressed }) => [
                      styles.platformCard,
                      { borderColor: ui.divider, backgroundColor: ui.chipBg },
                      pressed && styles.discoveryRowPressed,
                    ]}
                  >
                    <View
                      style={[
                        styles.platformLogoCircle,
                        { backgroundColor: "#ffe9ea" },
                      ]}
                    >
                      <MaterialIcons
                        name="favorite-border"
                        size={18}
                        color="#e11d48"
                      />
                    </View>
                    <Text
                      style={[styles.platformTitle, { color: ui.textPrimary }]}
                    >
                      HealthKit
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </>
          ) : (
            <Text
              style={[
                styles.sheetSub,
                { color: ui.textSecondary, marginTop: 12 },
              ]}
            >
              {platform === "android"
                ? language === "vi"
                  ? "Health Connect da duoc cau hinh tren thiet bi nay."
                  : "Health Connect is already configured on this device."
                : language === "vi"
                  ? "HealthKit da duoc cau hinh tren thiet bi nay."
                  : "HealthKit is already configured on this device."}
            </Text>
          )}
        </View>
      </View>
    </Modal>
  );
}

function DiscoverySheet({
  visible,
  devices,
  scanning,
  pairingDeviceId,
  ui,
  language,
  onClose,
  onPair,
}: {
  visible: boolean;
  devices: DiscoveryDevice[];
  scanning: boolean;
  pairingDeviceId: string | null;
  ui: DashboardTheme;
  language: string;
  onClose: () => void;
  onPair: (deviceId: string) => void;
}) {
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!visible || !scanning) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1.28,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse, scanning, visible]);

  const renderDeviceRow = (device: DiscoveryDevice) => (
    <Pressable
      key={device.id}
      onPress={() => onPair(device.id)}
      disabled={!!pairingDeviceId || device.isConnected}
      style={({ pressed }) => [
        styles.discoveryRow,
        {
          borderColor: ui.divider,
          backgroundColor: device.isConnected ? `${ui.success}12` : ui.chipBg,
        },
        pressed && !device.isConnected && styles.discoveryRowPressed,
        device.isConnected && { opacity: 0.7 },
      ]}
    >
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={[styles.discoveryName, { color: ui.textPrimary }]}>
            {device.name}
          </Text>
          {device.isConnected && (
            <View
              style={[
                styles.connectedBadge,
                { backgroundColor: `${ui.success}22`, borderColor: ui.success },
              ]}
            >
              <MaterialIcons name="check-circle" size={12} color={ui.success} />
              <Text style={[styles.connectedBadgeText, { color: ui.success }]}>
                {language === "vi" ? "Đã kết nối" : "Connected"}
              </Text>
            </View>
          )}
        </View>
        <Text style={[styles.discoverySub, { color: ui.textSecondary }]}>
          {device.subtitle}
        </Text>
        {device.metricKinds.length > 0 ? (
          <View style={styles.discoveryChipWrap}>
            {device.metricKinds.map((kind) => (
              <View
                key={`${device.id}-${kind}`}
                style={[
                  styles.discoveryChip,
                  { borderColor: ui.cardBorder, backgroundColor: ui.chipBg },
                ]}
              >
                <MaterialIcons
                  name={METRIC_ICON[kind]}
                  size={12}
                  color={ui.accent}
                />
                <Text
                  style={[styles.discoveryChipText, { color: ui.textPrimary }]}
                >
                  {metricLabel(kind, language)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      <View style={styles.discoveryMeta}>
        <Text style={[styles.discoverySignal, { color: ui.textSecondary }]}>
          {device.signalStrength != null ? `${device.signalStrength} dBm` : "—"}
        </Text>
        {pairingDeviceId === device.id ? (
          <ActivityIndicator size="small" color={ui.accent} />
        ) : device.isConnected ? (
          <MaterialIcons name="check" size={18} color={ui.success} />
        ) : (
          <MaterialIcons name="link" size={18} color={ui.accent} />
        )}
      </View>
    </Pressable>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={[styles.modalBackdrop, { backgroundColor: ui.modalBg }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
          ]}
        >
          <View style={styles.sheetHeader}>
            <View>
              <Text style={[styles.sheetTitle, { color: ui.textPrimary }]}>
                {language === "vi"
                  ? "Thiết bị phát hiện được"
                  : "Discovered devices"}
              </Text>
              <Text style={[styles.sheetSub, { color: ui.textSecondary }]}>
                {language === "vi"
                  ? "Chọn thiết bị để ghép nối. Hiệu ứng nhấp nháy phản ánh trạng thái quét thời gian thực."
                  : "Pick a device to pair. The pulse animation reflects the real-time scan state."}
              </Text>
            </View>
            <Animated.View style={{ transform: [{ scale: pulse }] }}>
              <View
                style={[
                  styles.scanPulse,
                  { backgroundColor: scanning ? ui.accent : ui.neutral },
                ]}
              />
            </Animated.View>
          </View>
          {devices.length === 0 ? (
            <Text style={[styles.sheetEmpty, { color: ui.textSecondary }]}>
              {language === "vi"
                ? "Đang chờ kết quả quét..."
                : "Waiting for scan results..."}
            </Text>
          ) : (
            <FlatList
              data={devices}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => renderDeviceRow(item)}
              scrollEnabled={true}
              nestedScrollEnabled={true}
              maxToRenderPerBatch={10}
              updateCellsBatchingPeriod={50}
              style={styles.discoveryList}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

function PermissionModal({
  guide,
  language,
  ui,
  onClose,
  onOpenSettings,
}: {
  guide: PermissionGuide | null;
  language: string;
  ui: DashboardTheme;
  onClose: () => void;
  onOpenSettings: (sourceKind: PermissionGuide["sourceKind"]) => void;
}) {
  return (
    <Modal
      visible={!!guide}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.modalBackdrop,
          { backgroundColor: ui.modalBg, justifyContent: "center" },
        ]}
      >
        <View
          style={[
            styles.permissionCard,
            { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
          ]}
        >
          <MaterialIcons name="privacy-tip" size={28} color={ui.accent} />
          <Text style={[styles.permissionTitle, { color: ui.textPrimary }]}>
            {guide?.title}
          </Text>
          <Text style={[styles.permissionBody, { color: ui.textSecondary }]}>
            {guide?.body}
          </Text>
          <View style={styles.permissionActions}>
            <Pressable
              style={[styles.secondaryBtn, { borderColor: ui.cardBorder }]}
              onPress={onClose}
            >
              <Text
                style={[styles.secondaryBtnText, { color: ui.textPrimary }]}
              >
                {language === "vi" ? "Dong" : "Close"}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.primaryBtn, { backgroundColor: ui.accent }]}
              onPress={() => {
                onClose();
                if (guide?.sourceKind) {
                  onOpenSettings(guide.sourceKind);
                }
              }}
            >
              <Text style={styles.primaryBtnText}>{guide?.settingsLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function DashboardSkeleton({ ui }: { ui: DashboardTheme }) {
  return (
    <View style={styles.skeletonWrap}>
      {[0, 1, 2].map((item) => (
        <View
          key={item}
          style={[
            styles.skeletonCard,
            { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
          ]}
        >
          <View
            style={[styles.skeletonLineLg, { backgroundColor: ui.chipBg }]}
          />
          <View
            style={[styles.skeletonLineMd, { backgroundColor: ui.chipBg }]}
          />
          <View
            style={[styles.skeletonLineSm, { backgroundColor: ui.chipBg }]}
          />
        </View>
      ))}
    </View>
  );
}

function EmptyState({
  ui,
  language,
  onPrimary,
}: {
  ui: DashboardTheme;
  language: string;
  onPrimary: () => void;
}) {
  return (
    <View
      style={[
        styles.emptyCard,
        { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder },
      ]}
    >
      <Svg width={160} height={120} viewBox="0 0 160 120">
        <Rect
          x={14}
          y={28}
          width={132}
          height={72}
          rx={24}
          fill="rgba(10,126,164,0.08)"
        />
        <Circle cx={56} cy={58} r={18} fill="rgba(10,126,164,0.18)" />
        <Path
          d="M80 62 C90 46, 112 46, 122 62"
          stroke="#0a7ea4"
          strokeWidth={6}
          fill="none"
          strokeLinecap="round"
        />
        <Path
          d="M46 82 C62 64, 82 64, 96 82"
          stroke="#0a7ea4"
          strokeWidth={6}
          fill="none"
          strokeLinecap="round"
        />
      </Svg>
      <Text style={[styles.emptyTitle, { color: ui.textPrimary }]}>
        {language === "vi"
          ? "Chua co nguon du lieu nao dang hoat dong"
          : "No active health data sources yet"}
      </Text>
      <Text style={[styles.emptyBody, { color: ui.textSecondary }]}>
        {language === "vi"
          ? "Ket noi thiet bi BLE dau tien hoac bat Apple Health / Health Connect de xem preview live ngay tren card."
          : "Connect your first BLE device or enable Apple Health / Health Connect to unlock live previews directly on each card."}
      </Text>
      <Pressable
        style={[styles.primaryBtn, { backgroundColor: ui.accent }]}
        onPress={onPrimary}
      >
        <Text style={styles.primaryBtnText}>
          {language === "vi"
            ? "Ket noi thiet bi dau tien cua ban"
            : "Connect your first device"}
        </Text>
      </Pressable>
    </View>
  );
}

function InfoPill({
  icon,
  label,
  color,
  ui,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  color: string;
  ui: DashboardTheme;
}) {
  return (
    <View
      style={[
        styles.infoPill,
        { borderColor: ui.cardBorder, backgroundColor: ui.chipBg },
      ]}
    >
      <MaterialIcons name={icon} size={14} color={color} />
      <Text
        style={[styles.infoPillText, { color: ui.textPrimary }]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

function Sparkline({ values, stroke }: { values: number[]; stroke: string }) {
  const width = 240;
  const height = 54;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const path = values
    .map((value, index) => {
      const x = (index / Math.max(1, values.length - 1)) * width;
      const y = height - ((value - min) / span) * (height - 8) - 4;
      return `${index === 0 ? "M" : "L"}${x} ${y}`;
    })
    .join(" ");
  return (
    <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
      <Path
        d={path}
        stroke={stroke}
        strokeWidth={3}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function StatusIndicator({
  source,
  ui,
  language,
}: {
  source: UnifiedDeviceSource;
  ui: DashboardTheme;
  language: string;
}) {
  const tone =
    source.status === "active"
      ? ui.success
      : source.status === "error"
        ? ui.danger
        : ui.neutral;
  const vi = language === "vi";
  const text =
    source.status === "active"
      ? vi
        ? "Trực tiếp"
        : "Live"
      : source.status === "syncing"
        ? vi
          ? "Đang xử lý"
          : "Syncing"
        : source.status === "connecting"
          ? vi
            ? "Đang ghép"
            : "Pairing"
          : source.status === "disabled"
            ? vi
              ? "Sắp có"
              : "Soon"
            : source.status === "error"
              ? vi
                ? "Lỗi"
                : "Error"
              : vi
                ? "Sẵn sàng"
                : "Ready";

  return (
    <View style={styles.statusWrap}>
      {source.status === "syncing" || source.status === "connecting" ? (
        <ActivityIndicator size="small" color={ui.accent} />
      ) : (
        <View style={[styles.statusDot, { backgroundColor: tone }]} />
      )}
      <Text style={[styles.badgeText, { color: tone }]}>{text}</Text>
    </View>
  );
}

function QuickActionButton({
  icon,
  label,
  ui,
  disabled,
  emphasized,
  onPress,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  ui: DashboardTheme;
  disabled?: boolean;
  emphasized?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.quickActionButton,
        emphasized
          ? { backgroundColor: ui.accent, borderColor: ui.accent }
          : { backgroundColor: ui.chipBg, borderColor: ui.cardBorder },
        disabled && { opacity: 0.55 },
        pressed && !disabled && styles.actionButtonPressed,
      ]}
    >
      <MaterialIcons
        name={icon}
        size={15}
        color={emphasized ? "#fff" : ui.textPrimary}
      />
      <Text
        style={[
          styles.quickActionLabel,
          { color: emphasized ? "#fff" : ui.textPrimary },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function LiveSignalPill({
  ui,
  language,
}: {
  ui: DashboardTheme;
  language: string;
}) {
  const pulse = useRef(new Animated.Value(0.65)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.65,
          duration: 700,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  return (
    <View style={styles.liveWrap}>
      <Animated.View
        style={[
          styles.liveDot,
          { backgroundColor: ui.success, opacity: pulse },
        ]}
      />
      <Text style={[styles.liveText, { color: ui.success }]}>
        {language === "vi" ? "LIVE stream" : "LIVE stream"}
      </Text>
    </View>
  );
}

function resolveCardIcon(
  source: UnifiedDeviceSource,
): keyof typeof MaterialIcons.glyphMap {
  if (source.kind === "healthconnect" || source.kind === "healthkit")
    return "health-and-safety";
  if (source.kind === "ble") {
    const lower = `${source.title} ${source.subtitle}`.toLowerCase();
    if (
      lower.includes("chest") ||
      lower.includes("strap") ||
      lower.includes("polar")
    )
      return "monitor-heart";
    if (lower.includes("watch")) return "watch";
    return "watch";
  }
  return "cloud-sync";
}

function metricLabel(metric: DeviceMetricKind, language: string): string {
  const vi: Record<DeviceMetricKind, string> = {
    heart: "Nhip tim",
    steps: "Buoc chan",
    sleep: "Giac ngu",
    spo2: "SpO2",
    pressure: "Huyet ap",
    temperature: "Nhiet do",
    calories: "Calo",
    battery: "Pin",
  };
  const en: Record<DeviceMetricKind, string> = {
    heart: "Heart",
    steps: "Steps",
    sleep: "Sleep",
    spo2: "SpO2",
    pressure: "Pressure",
    temperature: "Temp",
    calories: "Calories",
    battery: "Battery",
  };
  return language === "vi" ? vi[metric] : en[metric];
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 36 },
  sectionHeaderWrap: { marginBottom: 12 },
  sectionTitle: { fontSize: 19, fontWeight: "800", marginBottom: 4 },
  sectionSubtitle: { fontSize: 13, lineHeight: 20 },
  card: {
    borderWidth: 1,
    borderRadius: 24,
    padding: 18,
    overflow: "hidden",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 8,
  },
  cardPressed: { transform: [{ scale: 0.992 }] },
  cardHeader: {
    flexDirection: "row",
    gap: 14,
    alignItems: "flex-start",
    marginBottom: 10,
  },
  sourceIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  cardTitle: { fontSize: 18, fontWeight: "800" },
  cardSubtitle: { fontSize: 12, marginTop: 3 },
  sourceType: { fontSize: 11, marginTop: 2, fontWeight: "700" },
  liveWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
  },
  liveDot: { width: 8, height: 8, borderRadius: 999 },
  liveText: { fontSize: 11, fontWeight: "800" },
  cardBody: { fontSize: 14, lineHeight: 21 },
  infoRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  infoPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 7,
    maxWidth: "100%",
  },
  infoPillText: { fontSize: 11, fontWeight: "700" },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  metricChip: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
  },
  metricChipText: { fontSize: 12, fontWeight: "700" },
  sparklineCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 12,
    marginTop: 14,
  },
  sparklineLabel: { fontSize: 12, fontWeight: "700", marginBottom: 8 },
  errorBox: {
    marginTop: 12,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  errorText: { flex: 1, fontSize: 12, lineHeight: 18 },
  supportNote: { marginTop: 10, fontSize: 12, lineHeight: 18 },
  actionButton: {
    marginTop: 14,
    minHeight: 46,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  actionButtonPressed: { opacity: 0.9 },
  actionButtonText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  longPressHint: { marginTop: 8, fontSize: 11 },
  quickActionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 14,
  },
  quickActionButton: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    flexGrow: 1,
    minWidth: 104,
  },
  quickActionLabel: { fontSize: 12, fontWeight: "800" },
  badge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  badgeText: { fontSize: 11, fontWeight: "800" },
  statusWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 20,
  },
  statusDot: { width: 9, height: 9, borderRadius: 999 },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", padding: 16 },
  sheet: { borderWidth: 1, borderRadius: 28, padding: 18, paddingBottom: 24 },
  sheetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  sheetTitle: { fontSize: 18, fontWeight: "800" },
  sheetSub: { fontSize: 12, lineHeight: 18, marginTop: 4 },
  scanPulse: { width: 14, height: 14, borderRadius: 999 },
  sheetEmpty: { fontSize: 14, textAlign: "center", paddingVertical: 20 },
  discoveryRow: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 14,
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    marginBottom: 10,
  },
  discoveryRowPressed: { opacity: 0.92 },
  discoveryName: { fontSize: 14, fontWeight: "800" },
  discoverySub: { fontSize: 12, marginTop: 3 },
  discoveryMeta: { alignItems: "flex-end", gap: 8 },
  discoverySignal: { fontSize: 12, fontWeight: "700" },
  discoveryChipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  discoveryChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  discoveryChipText: { fontSize: 11, fontWeight: "700" },
  discoveryList: { maxHeight: 420, flexGrow: 0 },
  connectedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  connectedBadgeText: { fontSize: 10, fontWeight: "700" },
  addOption: {
    marginTop: 14,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
  },
  addOptionTitle: { fontSize: 14, fontWeight: "800" },
  addOptionSub: { fontSize: 12, marginTop: 2, lineHeight: 18 },
  addSectionLabel: { marginTop: 14, fontSize: 12, fontWeight: "700" },
  platformGrid: { flexDirection: "row", gap: 10, marginTop: 10 },
  platformCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    alignItems: "center",
    gap: 8,
  },
  platformLogoCircle: {
    width: 36,
    height: 36,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  platformTitle: { fontSize: 12, fontWeight: "800" },
  permissionCard: { borderWidth: 1, borderRadius: 24, padding: 20 },
  permissionTitle: { fontSize: 18, fontWeight: "800", marginTop: 12 },
  permissionBody: { fontSize: 14, lineHeight: 21, marginTop: 10 },
  permissionActions: { flexDirection: "row", gap: 10, marginTop: 18 },
  primaryBtn: {
    minHeight: 46,
    borderRadius: 16,
    paddingHorizontal: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  primaryBtnText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  secondaryBtn: {
    minHeight: 46,
    borderRadius: 16,
    paddingHorizontal: 16,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    flex: 1,
  },
  secondaryBtnText: { fontSize: 13, fontWeight: "800" },
  skeletonWrap: { gap: 12, marginBottom: 18 },
  skeletonCard: { borderRadius: 24, borderWidth: 1, padding: 18 },
  skeletonLineLg: {
    width: "62%",
    height: 18,
    borderRadius: 999,
    marginBottom: 12,
  },
  skeletonLineMd: {
    width: "88%",
    height: 13,
    borderRadius: 999,
    marginBottom: 10,
  },
  skeletonLineSm: { width: "52%", height: 13, borderRadius: 999 },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 28,
    padding: 20,
    alignItems: "center",
    marginBottom: 18,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: "800",
    textAlign: "center",
    marginTop: 10,
  },
  emptyBody: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
    marginTop: 8,
    marginBottom: 16,
  },
  pageHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 20,
    paddingTop: 4,
  },
  pageTitle: { fontSize: 22, fontWeight: "800" },
  pageSubtitle: { fontSize: 13, marginTop: 2 },
  headerAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  headerAddBtnText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  serviceBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
  },
  serviceDot: { width: 7, height: 7, borderRadius: 99 },
  serviceBadgeText: { fontSize: 11, fontWeight: "700" },
  miniFab: {
    position: "absolute",
    right: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    elevation: 8,
    shadowColor: "#06101d",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.26,
    shadowRadius: 10,
  },
  sourceType: { fontSize: 11, marginTop: 2, fontWeight: "700" },
  fab: {
    position: "absolute",
    right: 18,
    bottom: 20,
    minHeight: 50,
    borderRadius: 999,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
    elevation: 9,
    shadowColor: "#06101d",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
  },
  fabText: { color: "#fff", fontSize: 13, fontWeight: "800" },
});
