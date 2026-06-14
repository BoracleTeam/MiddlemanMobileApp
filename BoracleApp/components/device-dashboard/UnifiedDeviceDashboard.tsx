/**
 * UnifiedDeviceDashboard - Main component for device management screen.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect } from '@react-navigation/native';

import { useDeviceManager } from '@/domains/device-dashboard/hooks/useDeviceManager';
import { devicePersistenceService } from '@/domains/device-dashboard/services/DevicePersistenceService';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { useLiveMetricsContext } from '@/shared/context/LiveMetricsContext';
import {
  getHCSyncStatus,
  triggerHCImmediateSync,
} from '@/domains/healthconnect/core/UnifiedSyncBridge';
import {
  getHealthConnectEnabled,
  setHealthConnectEnabled,
} from '@/shared/preferences/AppPreferencesStore';
import { useNativeHealthConnect } from '@/domains/healthconnect/hooks/useNativeHealthConnect';
import { useNativeHealthKit } from '@/domains/healthkit/hooks/useNativeHealthKit';
import {
  useHealthConnectStream,
} from '@/domains/healthconnect/hooks/useHealthConnectStream';
import {
  getBleServiceStatus,
  stopBleForegroundService,
  pauseSmartScan,
  resumeSmartScan,
  onBleScanStopped,
  NativeBleService,
} from '@/domains/ble/core/BleServiceBridge';
import { Platform } from 'react-native';
import { getNativeModule } from '@/services/NativeModuleBridge';
import { onBleConnectionFailed } from '@/domains/ble/core/NativeBleService';
import { blePermissionGuard, type BluetoothPermissionResultStatus } from '@/services/BlePermissionGuard';
import { useDashboardTheme } from './DashboardTheme';
import { PulsingDot, SyncCard, EmptyState, SwipeableDeviceCard, ConfirmConnectModal, ScanModal, dashboardStyles, AlertModal } from './index';
import type { DiscoveredDevice } from './index';
import { HealthPlatformCard } from './HealthPlatformCard';

type HCSyncStatus = {
  scheduled: boolean;
  state: string;
  isDev?: boolean;
  devIntervalSeconds?: number;
  prodIntervalMinutes?: number;
};

const HEALTH_DEVICE_PATTERNS = [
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

export function UnifiedDeviceDashboard() {
  const insets = useSafeAreaInsets();
  const { language } = useAppPreferences();
  const theme = useDashboardTheme();
  const { devices: liveDevices } = useLiveMetricsContext();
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

  // Helper to get live metrics for a device
  const getLiveMetrics = (deviceId: string) => {
    const liveDevice = liveDevices[deviceId];
    if (liveDevice && liveDevice.status === 'CONNECTED') {
      return liveDevice.metrics;
    }
    return null;
  };

  const filteredDiscoveredDevices = discoveredDevices.filter(device => {
    const name = device.name || '';
    return HEALTH_DEVICE_PATTERNS.some(pattern => pattern.test(name)) && name.toLowerCase() !== 'unknown';
  });

  // BLE status
  const [bleRunning, setBleRunning] = useState(false);
  const [bleLoading, setBleLoading] = useState(false);

  // BLE Permission status
  const [blePermissionStatus, setBlePermissionStatus] = useState<BluetoothPermissionResultStatus>('ready');
  const [blePermissionLoading, setBlePermissionLoading] = useState(false);

  // Health Connect status (Android only)
  const { available: hcAvailable, hasPermissions: hcHasPermissions, syncScheduled: hcSyncScheduled, refreshStatus: refreshHc } = useNativeHealthConnect();
  const [hcStatus, setHcStatus] = useState<HCSyncStatus | null>(null);
  const [hcLoading, setHcLoading] = useState(false);
  // Health platform enabled state - loaded from devices table
  const [hcEnabled, setHcEnabled] = useState(false);

  // HealthKit status (iOS only)
  const { hasPermissions: hkHasPermissions, enabled: hkEnabled, grantPermission: hkGrantPermission, sync: hkSync, refreshStatus: refreshHk } = useNativeHealthKit();
  const [hkEnabledState, setHkEnabledState] = useState(false);

  // Load HC/HK enabled from devices table
  useEffect(() => {
    const loadPlatformStates = async () => {
      try {
        if (Platform.OS === 'android') {
          const hcPlatform = await devicePersistenceService.getHealthPlatformById('HEALTH_CONNECT');
          setHcEnabled(hcPlatform?.enabled ?? false);
        } else {
          const hkPlatform = await devicePersistenceService.getHealthPlatformById('APPLE_HEALTH');
          setHkEnabledState(hkPlatform?.enabled ?? false);
        }
      } catch (e) {
        console.warn('[Dashboard] Failed to load platform states:', e);
      }
    };
    loadPlatformStates();
  }, []);

  // Modal state
  const [scanModalVisible, setScanModalVisible] = useState(false);
  const [scanToggleLoading, setScanToggleLoading] = useState(false);
  const [confirmConnectModalVisible, setConfirmConnectModalVisible] = useState(false);
  const [pendingConnectDevice, setPendingConnectDevice] = useState<DiscoveredDevice | null>(null);
  const [modalDidStartScan, setModalDidStartScan] = useState(false);
  const [permissionAlertVisible, setPermissionAlertVisible] = useState(false);
  const [permissionAlertType, setPermissionAlertType] = useState<'bluetooth' | 'healthconnect'>('bluetooth');
  const [connectionErrorVisible, setConnectionErrorVisible] = useState(false);
  const [connectionErrorDevice, setConnectionErrorDevice] = useState({ name: '', maxRetries: 0 });

  // Pending operations
  const [pendingOps, setPendingOps] = useState<Record<string, 'connecting' | 'disconnecting'>>({});
  const [enabledOverrides, setEnabledOverrides] = useState<Record<string, boolean>>({});

  const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);

  const getDeviceEnabled = (deviceId: string, defaultEnabled: boolean) => {
    return enabledOverrides[deviceId] ?? defaultEnabled;
  };

  // Pause/resume smart scan when modal opens/closes
  useEffect(() => {
    if (scanModalVisible) {
      pauseSmartScan();
      setModalDidStartScan(false);
    } else {
      resumeSmartScan();
      setModalDidStartScan(false);
    }
  }, [scanModalVisible]);

  // Listen for scan stopped event
  useEffect(() => {
    const unsubscribe = onBleScanStopped(() => {
      if (scanModalVisible) setModalDidStartScan(false);
    });
    return unsubscribe;
  }, [scanModalVisible]);

  // Listen for connection failed events
  useEffect(() => {
    const unsubscribe = onBleConnectionFailed(({ deviceName, retryCount, maxRetries }) => {
      setConnectionErrorDevice({ name: deviceName, maxRetries });
      setConnectionErrorVisible(true);
    });
    return unsubscribe;
  }, []);

  // FAB animation
  const fabScale = React.useRef(new Animated.Value(1)).current;

  const handleFabPressIn = () => {
    Animated.spring(fabScale, { toValue: 0.9, useNativeDriver: true }).start();
  };

  const handleFabPressOut = () => {
    Animated.spring(fabScale, { toValue: 1, friction: 3, useNativeDriver: true }).start();
  };

  // Refresh handlers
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
      if (result) setHcStatus(result);
    } catch (e) {
      console.warn('HC status error:', e);
    }
  }, []);

  // BLE handlers
  const handleScanToggle = () => {
    console.log('[Dashboard] handleScanToggle called, isScanning:', isScanning, 'scanToggleLoading:', scanToggleLoading);
    if (scanToggleLoading) return;
    setScanToggleLoading(true);
    if (isScanning) {
      console.log('[Dashboard] Stopping scan...');
      void stopDutyScan().finally(() => {
        setTimeout(() => setScanToggleLoading(false), 500);
        setModalDidStartScan(false);
      });
    } else {
      console.log('[Dashboard] Starting scan...');
      setModalDidStartScan(true);
      void startDutyScan().finally(() => setTimeout(() => setScanToggleLoading(false), 500));
    }
  };

  const handleDevicePress = (deviceId: string, device: DiscoveredDevice) => {
    setPendingConnectDevice(device);
    setConfirmConnectModalVisible(true);
  };

  const handleConfirmConnect = async () => {
    if (pendingConnectDevice) {
      // Check Bluetooth state first
      if (bleService.bleRadioState === 'off') {
        setConfirmConnectModalVisible(false);
        setPermissionAlertType('bluetooth');
        setPermissionAlertVisible(true);
        return;
      }
      // Pass both device ID and name so the device shows with correct name
      await connectById(pendingConnectDevice.id, pendingConnectDevice.name);
    }
    setConfirmConnectModalVisible(false);
    setPendingConnectDevice(null);
    setScanModalVisible(false);
  };

  const handleCancelConnect = () => {
    setConfirmConnectModalVisible(false);
    setPendingConnectDevice(null);
  };

  const handleConnect = async (deviceId: string, deviceName?: string) => {
    await connectById(deviceId, deviceName);
    setScanModalVisible(false);
  };

  const handleDisconnect = async (deviceId: string) => {
    setPendingOps(prev => ({ ...prev, [deviceId]: 'disconnecting' }));
    void disconnectBle(deviceId);
  };

  const handleReconnect = async (deviceId: string, deviceName?: string) => {
    setPendingOps(prev => ({ ...prev, [deviceId]: 'connecting' }));
    void connectById(deviceId, deviceName);
  };

  const handleToggleEnabled = async (deviceId: string, enabled: boolean) => {
    setEnabledOverrides(prev => ({ ...prev, [deviceId]: enabled }));
    void setDeviceEnabled(deviceId, enabled);
  };

  const handleRemove = async (deviceId: string) => {
    await removeDevice(deviceId);
  };

  // BLE Permission handlers
  const refreshBlePermissionStatus = useCallback(async () => {
    try {
      const result = await blePermissionGuard.checkAll();
      setBlePermissionStatus(result.status);
    } catch (e) {
      console.warn('BLE permission check error:', e);
    }
  }, []);

  const handleRequestBlePermission = async () => {
    setBlePermissionLoading(true);
    try {
      const result = await blePermissionGuard.requestAllPermissions();
      if (result.granted) {
        setBlePermissionStatus('ready');
      } else {
        // Check if permanent denied
        await refreshBlePermissionStatus();
      }
    } catch (e) {
      console.warn('BLE permission request error:', e);
    } finally {
      setBlePermissionLoading(false);
    }
  };

  const handleOpenBluetoothSettings = () => {
    if (Platform.OS === 'android') {
      // Open Bluetooth settings
      try {
        const BluetoothAdapter = getNativeModule('BluetoothAdapter');
        if (BluetoothAdapter && BluetoothAdapter.enable) {
          BluetoothAdapter.enable();
        } else {
          // Fallback: open system Bluetooth settings
          Linking.openSettings();
        }
      } catch (e) {
        // Fallback to open app settings
        Linking.openSettings();
      }
    } else {
      Linking.openSettings();
    }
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

  const handleToggleHcSync = async (enabled: boolean) => {
    // Nếu bật mà chưa có quyền -> hiện cảnh báo, không cho bật
    if (enabled && !hcHasPermissions) {
      console.warn('[HC] Cannot enable - permissions not granted');
      setPermissionAlertType('healthconnect');
      setPermissionAlertVisible(true);
      return;
    }
    setHcLoading(true);
    setHcEnabled(enabled); // Update state immediately
    try {
      // Save to devices table (unified)
      await devicePersistenceService.setHealthPlatformEnabled('HEALTH_CONNECT', enabled);
      // Also update legacy preference for backwards compatibility
      await setHealthConnectEnabled(enabled);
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

  const handleRequestHCPermission = async () => {
    const { openHealthConnectSettings } = await import(
      "@/domains/healthconnect/core/HealthConnectSettingsModule"
    );
    await openHealthConnectSettings();
    // Refresh sau khi user quay lại từ Health Connect settings
    setTimeout(() => {
      refreshHc();
    }, 1500);
  };

  // HealthKit handlers (iOS)
  const handleToggleHkSync = async (enabled: boolean) => {
    if (enabled && !hkHasPermissions) {
      console.warn('[HK] Cannot enable - permissions not granted');
      // On iOS, just trigger permission request
      await hkGrantPermission();
      return;
    }
    try {
      await devicePersistenceService.setHealthPlatformEnabled('APPLE_HEALTH', enabled);
      setHkEnabledState(enabled);
    } catch (e) {
      console.warn('HK toggle error:', e);
    }
  };

  const handleTriggerHkSync = async () => {
    await hkSync();
  };

  const handleRequestHKPermission = async () => {
    await hkGrantPermission();
    setTimeout(() => {
      refreshHk();
    }, 1500);
  };

  // Effects
  useEffect(() => {
    const pendingDeviceIds = Object.keys(pendingOps);
    if (pendingDeviceIds.length === 0) return;

    for (const deviceId of pendingDeviceIds) {
      const device = managedDevices.find(d => d.id === deviceId);
      if (!device || device.connectionState === 'connected') {
        setPendingOps(prev => {
          const next = { ...prev };
          delete next[deviceId];
          return next;
        });
      }
    }
  }, [managedDevices, pendingOps]);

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
    return () => { timeoutIds.forEach(id => clearTimeout(id)); };
  }, [pendingOps]);

  useFocusEffect(
    useCallback(() => {
      void refreshBleStatus();
      void refreshHc();
      void refreshHcStatus();
      void refreshBlePermissionStatus();
      // Load HC enabled preference
      void getHealthConnectEnabled().then(setHcEnabled);
    }, [refreshBleStatus, refreshHc, refreshHcStatus, refreshBlePermissionStatus])
  );

  // Refresh actual status when app comes back from background (e.g., after returning from settings)
  useEffect(() => {
    const appStateRef = { current: AppState.currentState };
    const subscription = AppState.addEventListener('change', async (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      // App came back from background - refresh real status from native
      if (nextState === 'active' && (prevState === 'background' || prevState === 'inactive')) {
        console.log('[Dashboard] App resumed - refreshing actual status');
        void refreshBleStatus();
        void refreshHcStatus();
        void refreshHc();
        void refreshBlePermissionStatus();
      }
    });

    return () => subscription.remove();
  }, [refreshBleStatus, refreshHcStatus, refreshHc, refreshBlePermissionStatus]);

  // Listen to Bluetooth state changes from DeviceManagerProvider
  useEffect(() => {
    // Watch for Bluetooth state changes via onStateChange event
    const unsubscribe = bleService.onStateChange((state) => {
      console.log('[Dashboard] BLE state changed:', state);
      void refreshBlePermissionStatus();
    });

    // Also watch for bleRadioState changes by polling
    let prevRadioState = bleService.bleRadioState;
    const checkBleRadioInterval = setInterval(() => {
      if (bleService.bleRadioState !== prevRadioState) {
        prevRadioState = bleService.bleRadioState;
        console.log('[Dashboard] bleRadioState changed to:', bleService.bleRadioState);
        void refreshBlePermissionStatus();
      }
    }, 500);

    return () => {
      unsubscribe.remove();
      clearInterval(checkBleRadioInterval);
    };
  }, [bleService, refreshBlePermissionStatus]);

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
        contentContainerStyle={[styles.content, { paddingBottom: Math.max(120, insets.bottom + 110) }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={dashboardStyles.header}>
          <Text style={[dashboardStyles.headerTitle, { color: theme.textPrimary }]}>{tr('Thiết bị', 'My Devices')}</Text>
          <View style={[dashboardStyles.headerBadge, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}>
            <PulsingDot color={connectedDevices.length > 0 ? theme.success : theme.neutral} size={6} />
            <Text style={[dashboardStyles.headerBadgeText, { color: theme.textSecondary }]}>
              {connectedDevices.length > 0 ? `${connectedDevices.length} ${tr('thiết bị', 'devices')}` : tr('Chưa kết nối', 'No devices')}
            </Text>
          </View>
        </View>

        {/* BLE Permission Banner */}
        {blePermissionStatus !== 'ready' && (
          <View style={[styles.permissionBanner, { backgroundColor: theme.warning + '15', borderColor: theme.warning + '30' }]}>
            <View style={styles.permissionBannerContent}>
              <MaterialIcons name="bluetooth-disabled" size={24} color={theme.warning} />
              <View style={styles.permissionBannerText}>
                <Text style={[styles.permissionBannerTitle, { color: theme.warning }]}>
                  {blePermissionStatus === 'missing_permissions' && tr('Chưa cấp quyền Bluetooth', 'Bluetooth Permission Required')}
                  {blePermissionStatus === 'permanent_denied' && tr('Quyền bị từ chối vĩnh viễn', 'Permission Permanently Denied')}
                  {blePermissionStatus === 'bluetooth_disabled' && tr('Bluetooth đang tắt', 'Bluetooth is Off')}
                  {blePermissionStatus === 'unavailable' && tr('Bluetooth không khả dụng', 'Bluetooth Unavailable')}
                </Text>
                <Text style={[styles.permissionBannerSubtitle, { color: theme.textSecondary }]}>
                  {blePermissionStatus === 'missing_permissions' && tr('Nhấn nút bên dưới để cấp quyền', 'Tap below to grant permission')}
                  {blePermissionStatus === 'permanent_denied' && tr('Vui lòng mở cài đặt để cấp quyền', 'Please open Settings to grant permission')}
                  {blePermissionStatus === 'bluetooth_disabled' && tr('Nhấn nút bên dưới để bật Bluetooth', 'Tap below to enable Bluetooth')}
                  {blePermissionStatus === 'unavailable' && tr('Thiết bị không hỗ trợ Bluetooth', 'This device does not support Bluetooth')}
                </Text>
              </View>
            </View>
            <Pressable
              style={[styles.permissionBannerButton, { backgroundColor: theme.warning }]}
              onPress={
                blePermissionStatus === 'missing_permissions' ? handleRequestBlePermission :
                blePermissionStatus === 'permanent_denied' ? () => Linking.openSettings() :
                handleOpenBluetoothSettings
              }
              disabled={blePermissionLoading}
            >
              {blePermissionLoading ? (
                <MaterialIcons name="hourglass-empty" size={18} color="#fff" />
              ) : (
                <Text style={styles.permissionBannerButtonText}>
                  {blePermissionStatus === 'missing_permissions' && tr('Cấp quyền', 'Grant')}
                  {blePermissionStatus === 'permanent_denied' && tr('Mở cài đặt', 'Settings')}
                  {blePermissionStatus === 'bluetooth_disabled' && tr('Bật Bluetooth', 'Enable')}
                  {blePermissionStatus === 'unavailable' && tr('Mở cài đặt', 'Settings')}
                </Text>
              )}
            </Pressable>
          </View>
        )}

        {/* Error Message */}
        {errorMessage && (
          <View style={[dashboardStyles.errorCard, { backgroundColor: theme.danger + '15', borderColor: theme.danger + '30' }]}>
            <MaterialIcons name="error-outline" size={20} color={theme.danger} />
            <Text style={[dashboardStyles.errorCardText, { color: theme.danger }]}>{errorMessage}</Text>
          </View>
        )}

        {/* Error Message */}
        {errorMessage && (
          <View style={[dashboardStyles.errorCard, { backgroundColor: theme.danger + '15', borderColor: theme.danger + '30' }]}>
            <MaterialIcons name="error-outline" size={20} color={theme.danger} />
            <Text style={[dashboardStyles.errorCardText, { color: theme.danger }]}>{errorMessage}</Text>
          </View>
        )}

        {/* Devices Section */}
        <View style={dashboardStyles.section}>

          {managedDevices.length === 0 ? (
            <EmptyState
              icon="bluetooth-disabled"
              title={tr('Chưa có thiết bị', 'No Devices')}
              subtitle={tr('Nhấn nút + để tìm và kết nối thiết bị', 'Tap + to find and connect devices')}
              theme={theme}
            />
          ) : (
            <>
              {/* Connected */}
              {managedDevices.filter(d => d.connectionState === 'connected').length > 0 && (
                <View style={dashboardStyles.deviceGroup}>
                  <Text style={[dashboardStyles.deviceGroupTitle, { color: theme.textSecondary }]}>{tr('Đã kết nối', 'Connected')}</Text>
                  {managedDevices
                    .filter(d => d.connectionState === 'connected')
                    .map(device => {
                      const liveMetrics = getLiveMetrics(device.id);
                      return (
                        <SwipeableDeviceCard
                          key={device.id}
                          device={{
                            ...device,
                            enabled: getDeviceEnabled(device.id, device.enabled),
                            liveMetrics: liveMetrics || undefined,
                          }}
                          onPress={() => {}}
                          onDisconnect={() => handleDisconnect(device.id)}
                          onReconnect={() => handleConnect(device.id, device.name)}
                          onDelete={() => handleRemove(device.id)}
                          theme={theme}
                          pendingState={pendingOps[device.id]}
                          isReconnecting={pendingOps[device.id] === 'connecting'}
                          language={language}
                        />
                      );
                    })}
                </View>
              )}

              {/* Connecting */}
              {managedDevices.filter(d => d.connectionState === 'connecting').length > 0 && (
                <View style={dashboardStyles.deviceGroup}>
                  <Text style={[dashboardStyles.deviceGroupTitle, { color: theme.textSecondary }]}>{tr('Đang kết nối', 'Connecting')}</Text>
                  {managedDevices
                    .filter(d => d.connectionState === 'connecting')
                    .map(device => (
                      <SwipeableDeviceCard
                        key={device.id}
                        device={{ ...device, enabled: getDeviceEnabled(device.id, device.enabled) }}
                        onPress={() => {}}
                        onDisconnect={() => handleDisconnect(device.id)}
                        onDelete={() => handleRemove(device.id)}
                        theme={theme}
                        pendingState={pendingOps[device.id]}
                        isReconnecting={pendingOps[device.id] === 'connecting'}
                        language={language}
                      />
                    ))}
                </View>
              )}

              {/* Disconnected - Out of range */}
              {managedDevices.filter(d => d.connectionState === 'disconnected' && d.enabled).length > 0 && (
                <View style={dashboardStyles.deviceGroup}>
                  <Text style={[dashboardStyles.deviceGroupTitle, { color: theme.textSecondary }]}>
                    {tr('Ngoài tầm', 'Out of range')}
                  </Text>
                  {managedDevices
                    .filter(d => d.connectionState === 'disconnected' && d.enabled)
                    .map(device => (
                      <SwipeableDeviceCard
                        key={device.id}
                        device={{ ...device, enabled: getDeviceEnabled(device.id, device.enabled) }}
                        onPress={() => {}}
                        onReconnect={() => handleReconnect(device.id, device.name)}
                        onDelete={() => handleRemove(device.id)}
                        theme={theme}
                        pendingState={pendingOps[device.id]}
                        isReconnecting={pendingOps[device.id] === 'connecting'}
                        language={language}
                      />
                    ))}
                </View>
              )}

              {/* Paused */}
              {managedDevices.filter(d => d.connectionState === 'off' || (d.connectionState === 'disconnected' && !d.enabled)).length > 0 && (
                <View style={dashboardStyles.deviceGroup}>
                  <Text style={[dashboardStyles.deviceGroupTitle, { color: theme.textSecondary }]}>
                    {tr('Đã tắt', 'Paused')}
                  </Text>
                  {managedDevices
                    .filter(d => d.connectionState === 'off' || (d.connectionState === 'disconnected' && !d.enabled))
                    .map(device => (
                      <SwipeableDeviceCard
                        key={device.id}
                        device={{ ...device, enabled: getDeviceEnabled(device.id, device.enabled) }}
                        onPress={() => {}}
                        onReconnect={() => handleReconnect(device.id, device.name)}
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

        {/* Health Platform Section */}
        <View style={dashboardStyles.section}>
          <Text style={[dashboardStyles.sectionTitle, { color: theme.sectionHeader }]}>
            {tr('Kết nối nền tảng', 'Platform Connection')}
          </Text>

          {Platform.OS === 'ios' ? (
            /* Apple Health (iOS) */
            <HealthPlatformCard
              platform={{
                id: 'applehealth',
                name: 'Apple Health',
                sourceType: 'healthkit',
                enabled: hkEnabledState,
                lastSyncAt: null,
                permissionStatus: hkHasPermissions ? 'granted' : 'undetermined',
              }}
              ui={theme}
              language={language}
              onSync={handleTriggerHkSync}
              onToggleEnabled={handleToggleHkSync}
              onRequestPermission={handleRequestHKPermission}
            />
          ) : (
            /* Health Connect (Android) */
            <HealthPlatformCard
              platform={{
                id: 'healthconnect',
                name: 'Health Connect',
                sourceType: 'healthconnect',
                enabled: hcEnabled,
                lastSyncAt: hcStatus?.state ? Date.now() : null,
                permissionStatus: hcHasPermissions ? 'granted' : 'undetermined',
              }}
              ui={theme}
              language={language}
              onSync={handleTriggerHcSync}
              onToggleEnabled={handleToggleHcSync}
              onRequestPermission={handleRequestHCPermission}
            />
          )}
        </View>
      </ScrollView>

      {/* FAB */}
      <Animated.View style={[dashboardStyles.fabContainer, { bottom: Math.max(100, insets.bottom + 90), transform: [{ scale: fabScale }] }]}>
        <Pressable
          style={[dashboardStyles.fab, { backgroundColor: theme.accent }]}
          onPress={() => setScanModalVisible(true)}
          onPressIn={handleFabPressIn}
          onPressOut={handleFabPressOut}
        >
          <MaterialIcons name="add" size={28} color="#fff" />
        </Pressable>
      </Animated.View>

      {/* Modals */}
      <ScanModal
        visible={scanModalVisible}
        onClose={() => setScanModalVisible(false)}
        discoveredDevices={discoveredDevices}
        onDevicePress={handleDevicePress}
        onScanToggle={handleScanToggle}
        onStopScan={() => NativeBleService.stopScan()}
        isScanning={isScanning}
        isLoading={scanToggleLoading}
        modalDidStartScan={modalDidStartScan}
        theme={theme}
        language={language}
      />

      <ConfirmConnectModal
        visible={confirmConnectModalVisible}
        device={pendingConnectDevice}
        onConfirm={handleConfirmConnect}
        onCancel={handleCancelConnect}
        theme={theme}
        language={language}
      />

      {/* Permission Alert Modal */}
      <AlertModal
        visible={permissionAlertVisible}
        type="warning"
        title={tr('Chưa cấp quyền', 'Permissions Required')}
        message={
          permissionAlertType === 'bluetooth'
            ? tr(
                'Bạn cần cấp quyền Bluetooth để kết nối thiết bị. Nhấn "Cài đặt" để mở cài đặt.',
                'Bluetooth permission is required to connect devices. Tap "Settings" to open settings.'
              )
            : tr(
                'Bạn cần cấp quyền Health Connect trước khi bật đồng bộ. Nhấn "Cài đặt" để mở Health Connect.',
                'Health Connect permission is required to enable sync. Tap "Settings" to open Health Connect.'
              )
        }
        confirmText={tr('Cài đặt', 'Settings')}
        cancelText={tr('Hủy', 'Cancel')}
        onConfirm={() => {
          setPermissionAlertVisible(false);
          if (permissionAlertType === 'bluetooth') {
            Linking.openSettings();
          } else {
            handleRequestHCPermission();
          }
        }}
        onCancel={() => setPermissionAlertVisible(false)}
        theme={theme}
        language={language}
      />

      {/* Connection Error Alert Modal */}
      <AlertModal
        visible={connectionErrorVisible}
        type="error"
        title={tr('Kết nối thất bại', 'Connection Failed')}
        message={tr(
          `Không thể kết nối đến "${connectionErrorDevice.name}" sau ${connectionErrorDevice.maxRetries} lần thử. Vui lòng kiểm tra:\n\n1. Thiết bị đang bật\n2. Thiết bị ở chế độ pairing\n3. Thiết bị gần điện thoại\n4. Thử kết nối lại sau 1 phút`,
          `Cannot connect to "${connectionErrorDevice.name}" after ${connectionErrorDevice.maxRetries} attempts. Please check:\n\n1. Device is powered on\n2. Device is in pairing mode\n3. Device is near the phone\n4. Try again in 1 minute`
        )}
        confirmText={tr('Đóng', 'Close')}
        onConfirm={() => setConnectionErrorVisible(false)}
        onCancel={() => setConnectionErrorVisible(false)}
        theme={theme}
        language={language}
      />
    </SafeAreaView>
  );
}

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
  permissionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  permissionBannerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 12,
  },
  permissionBannerText: {
    marginLeft: 12,
    flex: 1,
  },
  permissionBannerTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  permissionBannerSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  permissionBannerButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    minWidth: 80,
    alignItems: 'center',
  },
  permissionBannerButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
});
