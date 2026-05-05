/**
 * UnifiedDeviceDashboard - Pro device management screen with modern UI.
 */

import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect } from '@react-navigation/native';
import { useDeviceManager } from '@/domains/device-dashboard/hooks/useDeviceManager';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import {
  getHCSyncStatus,
  scheduleHCSync,
  cancelHCSync,
  triggerHCImmediateSync,
} from '@/domains/healthconnect/core/HealthConnectWorkManagerBridge';
import { useNativeHealthConnect } from '@/domains/healthconnect/hooks/useNativeHealthConnect';
import {
  getBleServiceStatus,
  startBleForegroundService,
  stopBleForegroundService,
  pauseSmartScan,
  resumeSmartScan,
  onBleScanStopped,
} from '@/domains/ble/core/BleServiceBridge';
import { onBleConnectionFailed } from '@/domains/ble/core/NativeBleService';
import { useDashboardTheme } from './DashboardTheme';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type HCSyncStatus = {
  scheduled: boolean;
  state: string;
  isDev: boolean;
  devIntervalSeconds: number;
  prodIntervalMinutes: number;
};

type DiscoveredDeviceItem = {
  id: string;
  name: string;
  rssi?: number;
};

// ---------------------------------------------------------------------------
// Animated Status Dot Component
// ---------------------------------------------------------------------------

function PulsingDot({ color, size = 10 }: { color: string; size?: number }) {
  const pulseAnim = React.useRef(new Animated.Value(1)).current;
  React.useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.3,
          duration: 800,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 800,
          useNativeDriver: true,
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [pulseAnim]);
  return (
    <View style={{ width: size * 2.5, height: size * 2.5, justifyContent: 'center', alignItems: 'center' }}>
      <Animated.View
        style={[
          styles.pulsingDotOuter,
          {
            backgroundColor: color + '30',
            width: size * 2,
            height: size * 2,
            borderRadius: size,
            transform: [{ scale: pulseAnim }],
          },
        ]}
      />
      <View style={[styles.pulsingDotInner, { backgroundColor: color, width: size, height: size, borderRadius: size / 2 }]} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Sync Card Component
// ---------------------------------------------------------------------------

interface SyncCardProps {
  icon: string;
  iconColor: string;
  title: string;
  subtitle: string;
  enabled: boolean;
  onToggle: (v: boolean) => void;
  loading: boolean;
  status?: string;
  interval?: string;
  onSyncNow?: () => void;
  theme: ReturnType<typeof useDashboardTheme>;
}

function SyncCard({
  icon,
  iconColor,
  title,
  subtitle,
  enabled,
  onToggle,
  loading,
  status,
  interval,
  onSyncNow,
  theme,
}: SyncCardProps) {
  return (
    <Animated.View style={[styles.syncCard, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}>
      <View style={styles.syncCardHeader}>
        <View style={[styles.iconContainer, { backgroundColor: iconColor + '20' }]}>
          <MaterialIcons name={icon as any} size={24} color={iconColor} />
        </View>
        <View style={styles.syncCardInfo}>
          <Text style={[styles.syncCardTitle, { color: theme.textPrimary }]}>{title}</Text>
          <Text style={[styles.syncCardSubtitle, { color: theme.textSecondary }]}>{subtitle}</Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={onToggle}
          disabled={loading}
          trackColor={{ false: theme.divider, true: iconColor + '60' }}
          thumbColor={enabled ? iconColor : theme.textSecondary}
          ios_backgroundColor={theme.divider}
        />
      </View>
      {(enabled || loading) && (
        <View style={[styles.syncCardFooter, { borderTopColor: theme.divider }]}>
          <View style={styles.syncStatusRow}>
            <View style={[styles.statusChip, { backgroundColor: enabled ? iconColor + '20' : theme.chipBg }]}>
              <View style={[styles.statusDot, { backgroundColor: enabled ? iconColor : theme.textSecondary }]} />
              <Text style={[styles.statusChipText, { color: enabled ? iconColor : theme.textSecondary }]}>
                {status || (enabled ? 'Active' : 'Inactive')}
              </Text>
            </View>
            {interval && (
              <Text style={[styles.intervalText, { color: theme.textSecondary }]}>
                <MaterialIcons name="schedule" size={12} color={theme.textSecondary} /> {interval}
              </Text>
            )}
          </View>
          {enabled && onSyncNow && (
            <Pressable
              style={[styles.syncNowBtn, { backgroundColor: iconColor }]}
              onPress={onSyncNow}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <MaterialIcons name="sync" size={16} color="#fff" />
                  <Text style={styles.syncNowBtnText}>Sync Now</Text>
                </>
              )}
            </Pressable>
          )}
        </View>
      )}
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------
// Swipeable Device Card Component
// ---------------------------------------------------------------------------

interface SwipeableDeviceCardProps {
  device: {
    id: string;
    name: string;
    connectionState: 'connected' | 'connecting' | 'disconnected' | 'off';
    enabled: boolean; // true = ngoài tầm (auto-reconnect), false = user tắt (không auto-reconnect)
    batteryPct?: number;
    lastSeenAt?: number;
    signalStrength?: number | null;
    lastSyncAt?: number | null;
    metricKinds?: string[];
    connectedAt?: number;
  };
  onPress: () => void;
  onDisconnect?: () => void;
  onReconnect?: () => void;
  onToggleEnabled?: (enabled: boolean) => void;
  onDelete: () => void;
  theme: ReturnType<typeof useDashboardTheme>;
  pendingState?: 'connecting' | 'disconnecting' | null;
  isReconnecting?: boolean;
  language?: string;
}

function SwipeableDeviceCard({ device, onPress, onDisconnect, onReconnect, onToggleEnabled, onDelete, theme, pendingState, isReconnecting, language = 'en' }: SwipeableDeviceCardProps) {
  const translateX = useRef(new Animated.Value(0)).current;

  // Translation helper
  const tr = (vi: string, en: string) => language === 'vi' ? vi : en;

  const getStateConfig = () => {
    // Use pending state if available
    if (pendingState === 'connecting') {
      return {
        icon: 'bluetooth-searching',
        iconColor: '#3b82f6',
        bgColor: '#3b82f620',
        statusText: tr('Dang ket noi...', 'Connecting...'),
        statusColor: '#3b82f6',
      };
    }
    if (pendingState === 'disconnecting') {
      return {
        icon: 'bluetooth-searching',
        iconColor: theme.textSecondary,
        bgColor: theme.chipBg,
        statusText: tr('Dang ngat...', 'Disconnecting...'),
        statusColor: theme.textSecondary,
      };
    }

    switch (device.connectionState) {
      case 'connected':
        return {
          icon: 'bluetooth-connected',
          iconColor: theme.success,
          bgColor: theme.success + '20',
          statusText: 'Connected',
          statusColor: theme.success,
        };
      case 'connecting':
        return {
          icon: 'bluetooth-searching',
          iconColor: '#3b82f6',
          bgColor: '#3b82f620',
          statusText: tr('Dang ket noi...', 'Connecting...'),
          statusColor: '#3b82f6',
        };
      case 'disconnected':
        // enabled=true means device is on but out of range
        return {
          icon: 'signal-cellular-alt',
          iconColor: '#f59e0b',
          bgColor: '#f59e0b20',
          statusText: tr('Ngoai tam', 'Out of range'),
          statusColor: '#f59e0b',
        };
      case 'off':
        // enabled=false means user manually turned it off
        return {
          icon: 'power-settings-new',
          iconColor: theme.neutral,
          bgColor: theme.chipBg,
          statusText: tr('Da tat', 'Paused'),
          statusColor: theme.neutral,
        };
    }
  };

  const stateConfig = getStateConfig();

  const formatLastSeen = (ts?: number, lang: string = 'en') => {
    if (!ts) return '';
    const diff = Date.now() - ts;
    // If timestamp is in the future or way too old (> 7 days), show generic
    if (diff < 0 || diff > 7 * 24 * 60 * 60 * 1000) {
      return lang === 'vi' ? 'Da lau' : 'A while ago';
    }
    const seconds = Math.floor(diff / 1000);
    if (seconds < 60) return lang === 'vi' ? 'Vua xong' : 'Just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return lang === 'vi' ? `${minutes}p truoc` : `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return lang === 'vi' ? `${hours}h truoc` : `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return lang === 'vi' ? `${days} ngay truoc` : `${days}d ago`;
  };

  const getBatteryIcon = (level?: number) => {
    if (level === undefined) return null;
    if (level >= 90) return 'battery-full';
    if (level >= 60) return 'battery-5-bar';
    if (level >= 40) return 'battery-4-bar';
    if (level >= 20) return 'battery-2-bar';
    return 'battery-alert';
  };

  const getBatteryColor = (level?: number) => {
    if (level === undefined) return theme.textSecondary;
    if (level >= 50) return theme.success;
    if (level >= 20) return '#f59e0b';
    return theme.danger;
  };

  const handleSwipeLeft = () => {
    Animated.spring(translateX, {
      toValue: -70,
      useNativeDriver: true,
      tension: 100,
      friction: 10,
    }).start();
  };

  const handleSwipeRight = () => {
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
      tension: 100,
      friction: 10,
    }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) => {
        return Math.abs(gestureState.dx) > 10;
      },
      onPanResponderMove: (_, gestureState) => {
        if (gestureState.dx < 0) {
          translateX.setValue(Math.max(gestureState.dx, -70));
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx < -35) {
          handleSwipeLeft();
        } else {
          handleSwipeRight();
        }
      },
    })
  ).current;

  return (
    <View style={styles.swipeContainer}>
      <Pressable
        style={[styles.deleteAction, { backgroundColor: theme.danger }]}
        onPress={onDelete}
      >
        <MaterialIcons name="delete" size={20} color="#fff" />
      </Pressable>

      <Animated.View
        style={[styles.swipeCardWrapper, { transform: [{ translateX }] }]}
        {...panResponder.panHandlers}
      >
        <Pressable
          style={[styles.deviceCard, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}
          onPress={() => {
            if (translateX._value < -10) {
              handleSwipeRight();
            } else {
              onPress();
            }
          }}
        >
          <View style={styles.deviceCardLeft}>
            <View style={[styles.deviceIconContainer, { backgroundColor: stateConfig.bgColor }]}>
              <MaterialIcons name={stateConfig.icon as any} size={20} color={stateConfig.iconColor} />
            </View>
            <View style={styles.deviceCardInfo}>
              <Text style={[styles.deviceCardName, { color: theme.textPrimary }]} numberOfLines={1}>
                {device.name}
              </Text>
              <View style={styles.deviceCardMeta}>
                <View style={[styles.stateBadge, { backgroundColor: stateConfig.bgColor }]}>
                  <Text style={[styles.stateBadgeText, { color: stateConfig.statusColor }]}>
                    {stateConfig.statusText}
                  </Text>
                </View>
                {device.batteryPct !== undefined && (
                  <View style={styles.batteryContainer}>
                    <MaterialIcons name={getBatteryIcon(device.batteryPct) as any} size={14} color={getBatteryColor(device.batteryPct)} />
                    <Text style={[styles.batteryText, { color: theme.textSecondary }]}>{device.batteryPct}%</Text>
                  </View>
                )}
                {device.lastSeenAt && (
                  <Text style={[styles.lastSeenText, { color: theme.textSecondary }]}>
                    {formatLastSeen(device.lastSeenAt, language)}
                  </Text>
                )}
              </View>
            </View>
          </View>

          <View style={styles.deviceCardRight}>
            {(pendingState === 'connecting' || pendingState === 'disconnecting') ? (
              <View style={[styles.loadingBtn, { backgroundColor: theme.chipBg }]}>
                <ActivityIndicator size="small" color={theme.textSecondary} />
              </View>
            ) : (
              <>
                {device.connectionState === 'connected' && onDisconnect && (
                  <Pressable
                    style={[styles.disconnectBtn, { backgroundColor: theme.danger + '15' }]}
                    onPress={onDisconnect}
                  >
                    <MaterialIcons name="link-off" size={16} color={theme.danger} />
                    <Text style={[styles.disconnectBtnText, { color: theme.danger }]}>Disconnect</Text>
                  </Pressable>
                )}
                {device.connectionState === 'connecting' && onDisconnect && (
                  <Pressable
                    style={[styles.disconnectBtn, { backgroundColor: theme.danger + '15' }]}
                    onPress={onDisconnect}
                  >
                    <MaterialIcons name="close" size={16} color={theme.danger} />
                    <Text style={[styles.disconnectBtnText, { color: theme.danger }]}>Cancel</Text>
                  </Pressable>
                )}
                {(device.connectionState === 'disconnected' || device.connectionState === 'off') && onReconnect && (
                  <Pressable
                    style={[styles.reconnectBtn, { backgroundColor: isReconnecting ? theme.accent + '30' : theme.accent + '20' }]}
                    onPress={onReconnect}
                    disabled={isReconnecting}
                  >
                    {isReconnecting ? (
                      <>
                        <ActivityIndicator size="small" color={theme.accent} />
                        <Text style={[styles.disconnectBtnText, { color: theme.accent }]}>...</Text>
                      </>
                    ) : (
                      <>
                        <MaterialIcons name={device.connectionState === 'off' ? "power-settings-new" : "bluetooth-connected"} size={16} color={device.connectionState === 'off' ? theme.neutral : theme.accent} />
                        <Text style={[styles.disconnectBtnText, { color: device.connectionState === 'off' ? theme.neutral : theme.accent }]}>
                          {device.connectionState === 'off' ? 'Wake Up' : 'Reconnect'}
                        </Text>
                      </>
                    )}
                  </Pressable>
                )}
                {/* Enable/Disable Toggle */}
                <Switch
                  value={device.enabled}
                  onValueChange={(value) => {
                    onToggleEnabled?.(value);
                  }}
                  trackColor={{ false: theme.chipBg, true: theme.accent + '50' }}
                  thumbColor={device.enabled ? theme.accent : theme.textSecondary}
                  style={styles.enableToggle}
                />
              </>
            )}
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Empty State Component
// ---------------------------------------------------------------------------

function EmptyState({ icon, title, subtitle, theme }: { icon: string; title: string; subtitle: string; theme: ReturnType<typeof useDashboardTheme> }) {
  return (
    <View style={styles.emptyState}>
      <View style={[styles.emptyStateIcon, { backgroundColor: theme.chipBg }]}>
        <MaterialIcons name={icon as any} size={48} color={theme.textSecondary} />
      </View>
      <Text style={[styles.emptyStateTitle, { color: theme.textPrimary }]}>{title}</Text>
      <Text style={[styles.emptyStateSubtitle, { color: theme.textSecondary }]}>{subtitle}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Confirm Connect Modal Component
// ---------------------------------------------------------------------------

interface ConfirmConnectModalProps {
  visible: boolean;
  device: DiscoveredDeviceItem | null;
  onConfirm: () => void;
  onCancel: () => void;
  theme: ReturnType<typeof useDashboardTheme>;
  language?: string;
}

function ConfirmConnectModal({ visible, device, onConfirm, onCancel, theme, language = 'en' }: ConfirmConnectModalProps) {
  const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.confirmOverlay} onPress={onCancel}>
        <Pressable
          style={[styles.confirmContainer, { backgroundColor: theme.cardBackground }]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={[styles.confirmIconContainer, { backgroundColor: theme.accent + '20' }]}>
            <MaterialIcons name="bluetooth-connected" size={40} color={theme.accent} />
          </View>
          <Text style={[styles.confirmTitle, { color: theme.textPrimary }]}>
            {tr('Ket noi thiet bi', 'Connect Device')}
          </Text>
          {device && (
            <View style={[styles.confirmDeviceInfo, { backgroundColor: theme.chipBg }]}>
              <Text style={[styles.confirmDeviceName, { color: theme.textPrimary }]}>
                {device.name || device.id}
              </Text>
              {device.rssi !== undefined && (
                <Text style={[styles.confirmDeviceRssi, { color: theme.textSecondary }]}>
                  RSSI: {device.rssi} dBm
                </Text>
              )}
            </View>
          )}
          <Text style={[styles.confirmMessage, { color: theme.textSecondary }]}>
            {tr(
              'Thiet bi se duoc thu ket noi. Vui long dam bao thiet bi dang o che do pairing.',
              'The device will attempt to connect. Please ensure the device is in pairing mode.'
            )}
          </Text>
          <View style={styles.confirmButtons}>
            <Pressable
              style={[styles.confirmBtn, styles.confirmCancelBtn, { borderColor: theme.divider }]}
              onPress={onCancel}
            >
              <Text style={[styles.confirmCancelText, { color: theme.textSecondary }]}>
                {tr('Huy', 'Cancel')}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.confirmBtn, styles.confirmOkBtn, { backgroundColor: theme.accent }]}
              onPress={onConfirm}
            >
              <MaterialIcons name="link" size={18} color="#fff" />
              <Text style={[styles.confirmOkText, { color: '#fff' }]}>
                {tr('Ket noi', 'Connect')}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Scan Modal Component
// ---------------------------------------------------------------------------

interface ScanModalProps {
  visible: boolean;
  onClose: () => void;
  discoveredDevices: DiscoveredDeviceItem[];
  onDevicePress: (id: string, device: DiscoveredDeviceItem) => void;
  onScanToggle: () => void;
  isScanning: boolean;
  isLoading?: boolean;
  modalDidStartScan?: boolean;
  theme: ReturnType<typeof useDashboardTheme>;
}

function ScanModal({ visible, onClose, discoveredDevices, onDevicePress, onScanToggle, isScanning, isLoading, modalDidStartScan, theme }: ScanModalProps) {
  const [showAllDevices, setShowAllDevices] = useState(false);

  const displayedDevices = showAllDevices
    ? discoveredDevices
    : discoveredDevices.filter(d => d.name && d.name.toLowerCase() !== 'unknown');

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.modalContainer, { backgroundColor: theme.pageBackground }]}>
        <View style={[styles.modalHeader, { borderBottomColor: theme.divider }]}>
          <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>Add Device</Text>
          <Pressable onPress={onClose} style={styles.modalCloseBtn}>
            <MaterialIcons name="close" size={24} color={theme.textPrimary} />
          </Pressable>
        </View>

        <View style={styles.scanControls}>
          <Pressable
            style={[styles.scanToggleBtn, { backgroundColor: isScanning ? theme.danger : theme.accent, opacity: isLoading ? 0.6 : 1 }]}
            onPress={onScanToggle}
            disabled={isLoading}
          >
            {isLoading && <ActivityIndicator size="small" color="#fff" style={{ marginRight: 8 }} />}
            <Text style={styles.scanToggleBtnText}>
              {isLoading ? 'Processing...' : ((modalDidStartScan && isScanning) ? 'Stop Scanning' : 'Start Scanning')}
            </Text>
          </Pressable>

          <Pressable
            style={[styles.showAllToggle, { backgroundColor: showAllDevices ? theme.accent : theme.cardBackground, borderColor: theme.cardBorder }]}
            onPress={() => setShowAllDevices(!showAllDevices)}
          >
            <MaterialIcons name={showAllDevices ? "visibility" : "visibility-off"} size={18} color={showAllDevices ? "#fff" : theme.textSecondary} />
            <Text style={[styles.showAllToggleText, { color: showAllDevices ? "#fff" : theme.textSecondary }]}>
              All
            </Text>
          </Pressable>
        </View>

        <ScrollView style={styles.modalContent}>
          {displayedDevices.length === 0 ? (
            <EmptyState
              icon="bluetooth-searching"
              title={(modalDidStartScan && isScanning) ? 'Searching...' : 'No Devices Found'}
              subtitle={(modalDidStartScan && isScanning) ? 'Looking for nearby Bluetooth devices' : 'Tap "Start Scanning" to find devices'}
              theme={theme}
            />
          ) : (
            displayedDevices.map((device) => (
              <Pressable
                key={device.id}
                style={[styles.discoveredDeviceItem, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}
                onPress={() => onDevicePress(device.id, device)}
              >
                <View style={[styles.deviceIconContainer, { backgroundColor: theme.accent + '20' }]}>
                  <MaterialIcons name="bluetooth-searching" size={20} color={theme.accent} />
                </View>
                <View style={styles.deviceCardInfo}>
                  <Text style={[styles.deviceCardName, { color: theme.textPrimary }]}>{device.name || device.id}</Text>
                  {device.rssi !== undefined && (
                    <Text style={[styles.rssiText, { color: theme.textSecondary }]}>RSSI: {device.rssi} dBm</Text>
                  )}
                </View>
                <MaterialIcons name="add-circle" size={28} color={theme.accent} />
              </Pressable>
            ))
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export function UnifiedDeviceDashboard() {
  const insets = useSafeAreaInsets();
  const { language } = useAppPreferences();
  const theme = useDashboardTheme();
  const {
    bleService,
    connectedDevices,
    managedDevices,
    discoveredDevices,
    isScanning,
    errorMessage,
    connectById,
    disconnectBle,
    removeDevice,
    startDutyScan,
    stopDutyScan,
    setDeviceEnabled,
  } = useDeviceManager();

  // Filter discovered devices - only show health-related BLE devices
  const healthDevicePatterns = [
    /heart/i, /hr/i, /pulse/i, /oximeter/i, /spo2/i,
    /blood pressure/i, /bp/i, /glucose/i, /weight/i, /scale/i,
    /thermometer/i, /temperature/i, /respiration/i, /breathe/i,
    /health/i, /medical/i, /fitness/i, /activity/i,
    /jabra/i, /polar/i, /withings/i, /omron/i, /garmin/i,
    /fitbit/i, /xiaomi/i, /huawei/i, /samsung/i, /apple watch/i,
    /band/i, /watch/i, /sense/i, /charge/i, /health mate/i,
    /elite/i, /active/i, /tempo/i, /beat/i, /rhythm/i,
    /eclipse/i, /apex/i, /ignite/i, /versa/i, /ionic/i,
    /vivosmart/i, /fenix/i, /forerunner/i, /edge/i, /venu/i,
    /mi band/i, /amazfit/i, /haylou/i, /honor/i,
    /baseus/i, /lenovo/i, /oppo/i, /vivo/i, /oneplus/i,
    /wh-1000xm/i, /wf-1000xm/i, /airpods/i, /galaxy buds/i,
    /freebuds/i, /soundcore/i, /powerbeats/i,
    /echo/i, /speak/i, /buds/i, /ear/i,
  ];

  const filteredDiscoveredDevices = discoveredDevices.filter(device => {
    const name = device.name || '';
    const matchesHealth = healthDevicePatterns.some(pattern => pattern.test(name));
    // Also filter out "Unknown" devices
    return matchesHealth && name.toLowerCase() !== 'unknown';
  });

  // BLE foreground service status
  const [bleRunning, setBleRunning] = useState(false);
  const [bleLoading, setBleLoading] = useState(false);

  // Health Connect status
  const { available: hcAvailable, syncScheduled: hcSyncScheduled, refreshStatus: refreshHc } = useNativeHealthConnect();
  const [hcStatus, setHcStatus] = useState<HCSyncStatus | null>(null);
  const [hcLoading, setHcLoading] = useState(false);

  // Modal state
  const [scanModalVisible, setScanModalVisible] = useState(false);
  const [scanToggleLoading, setScanToggleLoading] = useState(false);
  const [confirmConnectModalVisible, setConfirmConnectModalVisible] = useState(false);
  const [pendingConnectDevice, setPendingConnectDevice] = useState<DiscoveredDeviceItem | null>(null);

  // Track if we started scan from this modal (so we know when to show "Start Scanning")
  const [modalDidStartScan, setModalDidStartScan] = useState(false);

  // Track pending connect/disconnect operations for immediate UI feedback
  const [pendingOps, setPendingOps] = useState<Record<string, 'connecting' | 'disconnecting'>>({});
  const [enabledOverrides, setEnabledOverrides] = useState<Record<string, boolean>>({});

  // Get device enabled status - use local override if exists, otherwise from device manager
  const getDeviceEnabled = (deviceId: string, defaultEnabled: boolean) => {
    return enabledOverrides[deviceId] ?? defaultEnabled;
  };

  // Pause smart scan when modal opens, resume when closed
  useEffect(() => {
    if (scanModalVisible) {
      // Modal opened - pause smart scan, show "Stop Scanning" initially if smart scan was running
      pauseSmartScan();
      setModalDidStartScan(false);
    } else {
      // Modal closed - resume smart scan
      resumeSmartScan();
      setModalDidStartScan(false);
    }
  }, [scanModalVisible]);

  // Listen for scan stopped event to update UI
  useEffect(() => {
    const unsubscribe = onBleScanStopped(() => {
      if (scanModalVisible) {
        setModalDidStartScan(false);
      }
    });
    return unsubscribe;
  }, [scanModalVisible]);

  // Listen for connection failed events and show alert
  useEffect(() => {
    const unsubscribe = onBleConnectionFailed(({ deviceName, retryCount, maxRetries }) => {
      Alert.alert(
        tr('Ket noi that bai', 'Connection Failed'),
        tr(
          `Khong the ket noi den "${deviceName}" sau ${maxRetries} lan thu. Vui long kiem tra:\n\n1. Thiet bi dang bat\n2. Thiet bi o che do pairing\n3. Thiet bi gan dien thoai\n4. Thu khop may bay lan nua sau 1 phut`,
          `Cannot connect to "${deviceName}" after ${maxRetries} attempts. Please check:\n\n1. Device is powered on\n2. Device is in pairing mode\n3. Device is near the phone\n4. Try again in 1 minute`
        ),
        [{ text: 'OK', style: 'default' }]
      );
    });
    return unsubscribe;
  }, [language]);

  const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);

  // FAB animation
  const fabScale = React.useRef(new Animated.Value(1)).current;

  const handleFabPressIn = () => {
    Animated.spring(fabScale, { toValue: 0.9, useNativeDriver: true }).start();
  };

  const handleFabPressOut = () => {
    Animated.spring(fabScale, { toValue: 1, friction: 3, useNativeDriver: true }).start();
  };

  // ---------------------------------------------------------------------------
  // Refresh handlers
  // ---------------------------------------------------------------------------

  const refreshBleStatus = useCallback(async () => {
    try {
      const status = await getBleServiceStatus();
      setBleRunning(status.running);
    } catch (e) {
      console.warn('BLE status error:', e);
    }
  }, []);

  const refreshHcStatus = useCallback(async () => {
    try {
      const result = await getHCSyncStatus();
      if (result) {
        setHcStatus(result);
      }
    } catch (e) {
      console.warn('HC status error:', e);
    }
  }, []);

  // ---------------------------------------------------------------------------
  // BLE handlers
  // ---------------------------------------------------------------------------

  const handleScanToggle = () => {
    if (scanToggleLoading) return; // Prevent double-tap
    setScanToggleLoading(true);
    if (isScanning) {
      void stopDutyScan().finally(() => {
        setTimeout(() => setScanToggleLoading(false), 500);
        setModalDidStartScan(false);
      });
    } else {
      setModalDidStartScan(true);
      void startDutyScan().finally(() => setTimeout(() => setScanToggleLoading(false), 500));
    }
  };

  // Handle device press - show confirmation modal instead of connecting directly
  const handleDevicePress = (deviceId: string, device: DiscoveredDeviceItem) => {
    setPendingConnectDevice(device);
    setConfirmConnectModalVisible(true);
  };

  const handleConfirmConnect = async () => {
    if (pendingConnectDevice) {
      await connectById(pendingConnectDevice.id);
    }
    setConfirmConnectModalVisible(false);
    setPendingConnectDevice(null);
    setScanModalVisible(false); // Close scan modal after connecting
  };

  const handleCancelConnect = () => {
    setConfirmConnectModalVisible(false);
    setPendingConnectDevice(null);
  };

  const handleConnect = async (deviceId: string) => {
    await connectById(deviceId);
    setScanModalVisible(false);
  };

  const handleDisconnect = async (deviceId: string) => {
    // Set UI state immediately
    setPendingOps(prev => ({ ...prev, [deviceId]: 'disconnecting' }));
    // Don't await - let pendingOps stay until native layer updates connectionState
    void disconnectBle(deviceId);
  };

  const handleReconnect = async (deviceId: string) => {
    // Set UI state immediately
    setPendingOps(prev => ({ ...prev, [deviceId]: 'connecting' }));
    // Don't await - let pendingOps stay until native layer updates connectionState
    void connectById(deviceId);
  };

  const handleToggleEnabled = async (deviceId: string, enabled: boolean) => {
    // Update local override state immediately
    setEnabledOverrides(prev => ({ ...prev, [deviceId]: enabled }));
    // Persist to SQLite and backend
    void setDeviceEnabled(deviceId, enabled);
  };

  const handleRemove = async (deviceId: string) => {
    await removeDevice(deviceId);
  };

  const handleToggleBleSync = async (enabled: boolean) => {
    setBleLoading(true);
    try {
      if (!enabled) {
        await stopBleForegroundService();
      }
      setTimeout(refreshBleStatus, 1000);
    } catch (e) {
      console.warn('BLE toggle error:', e);
    } finally {
      setBleLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Health Connect handlers
  // ---------------------------------------------------------------------------

  const handleToggleHcSync = async (enabled: boolean) => {
    setHcLoading(true);
    try {
      if (enabled) {
        await scheduleHCSync();
      } else {
        await cancelHCSync();
      }
      await refreshHc();
    } catch (e) {
      console.warn('HC toggle error:', e);
    } finally {
      setHcLoading(false);
    }
  };

  const handleTriggerHcSync = async () => {
    setHcLoading(true);
    try {
      await triggerHCImmediateSync();
    } catch (e) {
      console.warn('HC trigger error:', e);
    } finally {
      setHcLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Effects
  // ---------------------------------------------------------------------------

  // Clear pendingOps when device reaches a stable connected state or timeout
  useEffect(() => {
    const pendingDeviceIds = Object.keys(pendingOps);
    if (pendingDeviceIds.length === 0) return;

    for (const deviceId of pendingDeviceIds) {
      const device = managedDevices.find(d => d.id === deviceId);
      if (!device) {
        // Device removed, clear pending
        setPendingOps(prev => {
          const next = { ...prev };
          delete next[deviceId];
          return next;
        });
      } else if (device.connectionState === 'connected') {
        // Device successfully connected, clear pending
        setPendingOps(prev => {
          const next = { ...prev };
          delete next[deviceId];
          return next;
        });
      }
      // Keep pendingOps if device is still 'connecting' or 'disconnected'
    }
  }, [managedDevices, pendingOps]);

  // Timeout to clear pendingOps after 10 seconds (in case connection never completes)
  useEffect(() => {
    const timeoutIds: ReturnType<typeof setTimeout>[] = [];

    for (const [deviceId, state] of Object.entries(pendingOps)) {
      if (state === 'connecting' || state === 'disconnecting') {
        const timeoutId = setTimeout(() => {
          setPendingOps(prev => {
            const next = { ...prev };
            delete next[deviceId];
            return next;
          });
        }, 10000);
        timeoutIds.push(timeoutId);
      }
    }

    return () => {
      timeoutIds.forEach(id => clearTimeout(id));
    };
  }, [pendingOps]);

  useFocusEffect(
    useCallback(() => {
      void refreshBleStatus();
      void refreshHc();
      void refreshHcStatus();
    }, [refreshBleStatus, refreshHc, refreshHcStatus]),
  );

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  const getBleInterval = () => {
    return bleRunning ? (hcStatus?.isDev ? '30s' : '15 min') : '';
  };

  const getHcInterval = () => {
    if (!hcSyncScheduled) return '';
    return hcStatus?.isDev ? '30 seconds' : '15 minutes';
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.pageBackground }]} edges={['left', 'right', 'top']}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom: Math.max(120, insets.bottom + 110),
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>{tr('Thiet bi', 'My Devices')}</Text>
            <Text style={[styles.headerSubtitle, { color: theme.textSecondary }]}>
              {connectedDevices.length} {tr('ket noi', 'connected')}
            </Text>
          </View>
          <View style={[styles.headerBadge, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}>
            <PulsingDot color={bleService.status === 'on' ? theme.success : theme.neutral} size={6} />
            <Text style={[styles.headerBadgeText, { color: theme.textSecondary }]}>
              {bleService.status === 'on' ? 'BLE' : 'Off'}
            </Text>
          </View>
        </View>

        {/* Error Message */}
        {errorMessage && (
          <View style={[styles.errorCard, { backgroundColor: theme.danger + '15', borderColor: theme.danger + '30' }]}>
            <MaterialIcons name="error-outline" size={20} color={theme.danger} />
            <Text style={[styles.errorCardText, { color: theme.danger }]}>{errorMessage}</Text>
          </View>
        )}

        {/* Sync Control Section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.sectionHeader }]}>
            {tr('Dong bo tu dong', 'Auto Sync')}
          </Text>

          <SyncCard
            icon="bluetooth"
            iconColor="#3b82f6"
            title={tr('BLE Sync', 'BLE Sync')}
            subtitle={tr('Doc du lieu tu thiet bi Bluetooth', 'Read data from Bluetooth devices')}
            enabled={bleRunning}
            onToggle={handleToggleBleSync}
            loading={bleLoading}
            status={bleRunning ? 'Active' : 'Inactive'}
            interval={getBleInterval()}
            onSyncNow={undefined}
            theme={theme}
          />

          <View style={{ height: 12 }} />

          <SyncCard
            icon="favorite"
            iconColor="#22c55e"
            title={tr('Health Connect', 'Health Connect')}
            subtitle={hcAvailable ? tr('Doc tu Health Connect app', 'Read from Health Connect') : tr('Khong ho tro', 'Not supported')}
            enabled={hcSyncScheduled}
            onToggle={handleToggleHcSync}
            loading={hcLoading}
            status={hcSyncScheduled ? (hcStatus?.isDev ? 'DEV' : 'PROD') : 'Inactive'}
            interval={getHcInterval()}
            onSyncNow={handleTriggerHcSync}
            theme={theme}
          />
        </View>

        {/* Connected Devices Section */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: theme.sectionHeader, marginBottom: 0 }]}>
              {tr('Thiet bi', 'My Devices')}
            </Text>
            <View style={[styles.countBadge, { backgroundColor: theme.chipBg }]}>
              <Text style={[styles.countBadgeText, { color: theme.textSecondary }]}>{managedDevices.length}</Text>
            </View>
          </View>

          {managedDevices.length === 0 ? (
            <EmptyState
              icon="bluetooth-disabled"
              title={tr('Chua co thiet bi', 'No Devices')}
              subtitle={tr('Nhan nut + de tim va ket noi thiet bi', 'Tap + to find and connect devices')}
              theme={theme}
            />
          ) : (
            <>
              {/* Connected devices */}
              {managedDevices.filter(d => d.connectionState === 'connected').length > 0 && (
                <View style={styles.deviceGroup}>
                  <Text style={[styles.deviceGroupTitle, { color: theme.textSecondary }]}>Connected</Text>
                  {managedDevices
                    .filter(d => d.connectionState === 'connected')
                    .map(device => (
                      <SwipeableDeviceCard
                        key={device.id}
                        device={{ ...device, enabled: getDeviceEnabled(device.id, device.enabled) }}
                        onPress={() => {}}
                        onDisconnect={() => handleDisconnect(device.id)}
                        onReconnect={() => handleConnect(device.id)}
                        onToggleEnabled={(enabled) => handleToggleEnabled(device.id, enabled)}
                        onDelete={() => handleRemove(device.id)}
                        theme={theme}
                        pendingState={pendingOps[device.id]}
                        isReconnecting={pendingOps[device.id] === 'connecting'}
                        language={language}
                      />
                    ))}
                </View>
              )}

              {/* Connecting devices */}
              {managedDevices.filter(d => d.connectionState === 'connecting').length > 0 && (
                <View style={styles.deviceGroup}>
                  <Text style={[styles.deviceGroupTitle, { color: theme.textSecondary }]}>Connecting</Text>
                  {managedDevices
                    .filter(d => d.connectionState === 'connecting')
                    .map(device => (
                      <SwipeableDeviceCard
                        key={device.id}
                        device={{ ...device, enabled: getDeviceEnabled(device.id, device.enabled) }}
                        onPress={() => {}}
                        onDisconnect={() => handleDisconnect(device.id)}
                        onDelete={() => handleRemove(device.id)}
                        onToggleEnabled={(enabled) => handleToggleEnabled(device.id, enabled)}
                        theme={theme}
                        pendingState={pendingOps[device.id]}
                        isReconnecting={pendingOps[device.id] === 'connecting'}
                        language={language}
                      />
                    ))}
                </View>
              )}

              {/* Disconnected devices - Out of range (enabled=true) */}
              {managedDevices.filter(d => d.connectionState === 'disconnected' && d.enabled).length > 0 && (
                <View style={styles.deviceGroup}>
                  <Text style={[styles.deviceGroupTitle, { color: theme.textSecondary }]}>
                    {tr('Ngoai tam', 'Out of range')}
                  </Text>
                  {managedDevices
                    .filter(d => d.connectionState === 'disconnected' && d.enabled)
                    .map(device => (
                      <SwipeableDeviceCard
                        key={device.id}
                        device={{ ...device, enabled: getDeviceEnabled(device.id, device.enabled) }}
                        onPress={() => {}}
                        onReconnect={() => handleReconnect(device.id)}
                        onToggleEnabled={(enabled) => handleToggleEnabled(device.id, enabled)}
                        onDelete={() => handleRemove(device.id)}
                        theme={theme}
                        pendingState={pendingOps[device.id]}
                        isReconnecting={pendingOps[device.id] === 'connecting'}
                        language={language}
                      />
                    ))}
                </View>
              )}

              {/* Paused devices - User turned off (enabled=false) */}
              {managedDevices.filter(d => d.connectionState === 'off' || (d.connectionState === 'disconnected' && !d.enabled)).length > 0 && (
                <View style={styles.deviceGroup}>
                  <Text style={[styles.deviceGroupTitle, { color: theme.textSecondary }]}>
                    {tr('Da tat', 'Paused')}
                  </Text>
                  {managedDevices
                    .filter(d => d.connectionState === 'off' || (d.connectionState === 'disconnected' && !d.enabled))
                    .map(device => (
                      <SwipeableDeviceCard
                        key={device.id}
                        device={{ ...device, enabled: getDeviceEnabled(device.id, device.enabled) }}
                        onPress={() => {}}
                        onReconnect={() => handleReconnect(device.id)}
                        onToggleEnabled={(enabled) => handleToggleEnabled(device.id, enabled)}
                        onDelete={() => handleRemove(device.id)}
                        theme={theme}
                        pendingState={pendingOps[device.id]}
                        isReconnecting={pendingOps[device.id] === 'connecting'}
                        language={language}
                      />
                    ))}
                </View>
              )}
            </>
          )}
        </View>

      </ScrollView>

      {/* Floating Action Button */}
      <Animated.View
        style={[
          styles.fabContainer,
          { bottom: Math.max(100, insets.bottom + 90), transform: [{ scale: fabScale }] },
        ]}
      >
        <Pressable
          style={[styles.fab, { backgroundColor: theme.accent }]}
          onPress={() => setScanModalVisible(true)}
          onPressIn={handleFabPressIn}
          onPressOut={handleFabPressOut}
        >
          <MaterialIcons name="add" size={28} color="#fff" />
        </Pressable>
      </Animated.View>

      {/* Scan Modal */}
      <ScanModal
        visible={scanModalVisible}
        onClose={() => setScanModalVisible(false)}
        discoveredDevices={discoveredDevices}
        onDevicePress={handleDevicePress}
        onScanToggle={handleScanToggle}
        isScanning={isScanning}
        isLoading={scanToggleLoading}
        modalDidStartScan={modalDidStartScan}
        theme={theme}
      />

      {/* Confirm Connect Modal */}
      <ConfirmConnectModal
        visible={confirmConnectModalVisible}
        device={pendingConnectDevice}
        onConfirm={handleConfirmConnect}
        onCancel={handleCancelConnect}
        theme={theme}
        language={language}
      />
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    padding: 16,
  },
  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
  },
  headerSubtitle: {
    fontSize: 14,
    marginTop: 4,
  },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    gap: 6,
  },
  headerBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  // Pulsing Dot
  pulsingDotOuter: {
    position: 'absolute',
  },
  pulsingDotInner: {
    position: 'absolute',
  },
  // Error Card
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginBottom: 20,
    borderWidth: 1,
    gap: 10,
  },
  errorCardText: {
    flex: 1,
    fontSize: 14,
  },
  // Section
  section: {
    marginBottom: 28,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 12,
  },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  countBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  // Device Group
  deviceGroup: {
    marginBottom: 16,
  },
  deviceGroupTitle: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  // Sync Card
  syncCard: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
  },
  syncCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  syncCardInfo: {
    flex: 1,
    marginLeft: 14,
  },
  syncCardTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  syncCardSubtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  syncCardFooter: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  syncStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 6,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  intervalText: {
    fontSize: 12,
  },
  syncNowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  syncNowBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  // Device Card
  deviceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    minHeight: 72,
  },
  deviceCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  deviceIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deviceCardInfo: {
    flex: 1,
    marginLeft: 12,
  },
  deviceCardName: {
    fontSize: 15,
    fontWeight: '600',
  },
  deviceCardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 8,
  },
  stateBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  stateBadgeText: {
    fontSize: 10,
    fontWeight: '600',
  },
  rssiContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rssiText: {
    fontSize: 12,
  },
  batteryContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  batteryText: {
    fontSize: 12,
  },
  lastSeenText: {
    fontSize: 11,
  },
  deviceCardRight: {
    marginLeft: 12,
  },
  disconnectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 4,
  },
  disconnectBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  reconnectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 4,
  },
  enableToggle: {
    marginLeft: 8,
  },
  loadingBtn: {
    width: 80,
    height: 32,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  removeBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  connectBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Swipeable Card
  swipeContainer: {
    position: 'relative',
    marginBottom: 10,
    overflow: 'hidden',
    minHeight: 72,
  },
  swipeCardWrapper: {
    position: 'relative',
    zIndex: 1,
  },
  deleteAction: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 70,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 14,
    zIndex: 0,
  },
  // Expanded Details
  expandedContainer: {
    overflow: 'hidden',
  },
  expandedContent: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(128,128,128,0.08)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  detailLabel: {
    fontSize: 11,
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '600',
  },
  metricChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metricChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  metricChipText: {
    fontSize: 10,
    textTransform: 'capitalize',
  },
  // Discovered Device Item
  discoveredDeviceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
  },
  // Empty State
  emptyState: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  emptyStateIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyStateTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 6,
  },
  emptyStateSubtitle: {
    fontSize: 14,
    textAlign: 'center',
  },
  // FAB
  fabContainer: {
    position: 'absolute',
    right: 20,
  },
  fab: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 8,
  },
  // Modal
  modalContainer: {
    flex: 1,
    marginTop: 60,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  modalCloseBtn: {
    padding: 4,
  },
  scanToggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    margin: 16,
    marginRight: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  scanControls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  showAllToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    margin: 16,
    marginLeft: 0,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  showAllToggleText: {
    fontSize: 14,
    fontWeight: '500',
  },
  scanToggleBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  modalContent: {
    flex: 1,
    paddingHorizontal: 16,
  },
  // Confirm Connect Modal
  confirmOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  confirmContainer: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
  },
  confirmIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  confirmTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 12,
    textAlign: 'center',
  },
  confirmDeviceInfo: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    marginBottom: 12,
    alignItems: 'center',
  },
  confirmDeviceName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  confirmDeviceRssi: {
    fontSize: 12,
  },
  confirmMessage: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  confirmButtons: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  confirmBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelBtn: {
    borderWidth: 1,
  },
  confirmCancelText: {
    fontSize: 16,
    fontWeight: '600',
  },
  confirmOkBtn: {
    flexDirection: 'row',
    gap: 6,
  },
  confirmOkText: {
    fontSize: 16,
    fontWeight: '600',
  },
});
