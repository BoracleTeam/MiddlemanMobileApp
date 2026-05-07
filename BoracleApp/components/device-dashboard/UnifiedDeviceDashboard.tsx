/**
 * UnifiedDeviceDashboard - Main component for device management screen.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect } from '@react-navigation/native';

import { useDeviceManager } from '@/domains/device-dashboard/hooks/useDeviceManager';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import {
  getHCSyncStatus,
  triggerHCImmediateSync,
} from '@/domains/healthconnect/core/UnifiedSyncBridge';
import {
  getHealthConnectEnabled,
  setHealthConnectEnabled,
} from '@/shared/preferences/AppPreferencesStore';
import { useNativeHealthConnect } from '@/domains/healthconnect/hooks/useNativeHealthConnect';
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
import { NativeModules, Platform } from 'react-native';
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

  // Health Connect status
  const { available: hcAvailable, hasPermissions: hcHasPermissions, syncScheduled: hcSyncScheduled, refreshStatus: refreshHc } = useNativeHealthConnect();
  const [hcStatus, setHcStatus] = useState<HCSyncStatus | null>(null);
  const [hcLoading, setHcLoading] = useState(false);
  // User preference: whether HC sync is enabled (checked by sync worker on wake)
  const [hcEnabled, setHcEnabled] = useState(true);

  // Load HC enabled preference from storage
  useEffect(() => {
    const loadHcEnabled = async () => {
      const { getHealthConnectEnabled } = await import('@/shared/preferences/AppPreferencesStore');
      const enabled = await getHealthConnectEnabled();
      setHcEnabled(enabled);
    };
    loadHcEnabled();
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
    if (scanToggleLoading) return;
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
      await connectById(pendingConnectDevice.id);
    }
    setConfirmConnectModalVisible(false);
    setPendingConnectDevice(null);
    setScanModalVisible(false);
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
    setPendingOps(prev => ({ ...prev, [deviceId]: 'disconnecting' }));
    void disconnectBle(deviceId);
  };

  const handleReconnect = async (deviceId: string) => {
    setPendingOps(prev => ({ ...prev, [deviceId]: 'connecting' }));
    void connectById(deviceId);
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
        const { BluetoothAdapter } = NativeModules;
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
          <View>
            <Text style={[dashboardStyles.headerTitle, { color: theme.textPrimary }]}>{tr('Thiet bi', 'My Devices')}</Text>
            <Text style={[dashboardStyles.headerSubtitle, { color: theme.textSecondary }]}>
              {connectedDevices.length} {tr('ket noi', 'connected')}
            </Text>
          </View>
          <View style={[dashboardStyles.headerBadge, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}>
            <PulsingDot color={bleService.status === 'on' ? theme.success : theme.neutral} size={6} />
            <Text style={[dashboardStyles.headerBadgeText, { color: theme.textSecondary }]}>
              {bleService.status === 'on' ? 'BLE' : 'Off'}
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
                  {blePermissionStatus === 'missing_permissions' && tr('Chua cap quyen Bluetooth', 'Bluetooth Permission Required')}
                  {blePermissionStatus === 'permanent_denied' && tr('Quyen bi tu choi vinh vien', 'Permission Permanently Denied')}
                  {blePermissionStatus === 'bluetooth_disabled' && tr('Bluetooth dang tat', 'Bluetooth is Off')}
                  {blePermissionStatus === 'unavailable' && tr('Bluetooth khong kha dung', 'Bluetooth Unavailable')}
                </Text>
                <Text style={[styles.permissionBannerSubtitle, { color: theme.textSecondary }]}>
                  {blePermissionStatus === 'missing_permissions' && tr('Nhan nut ben duoi de cap quyen', 'Tap below to grant permission')}
                  {blePermissionStatus === 'permanent_denied' && tr('Vui long mo cai dat de cap quyen', 'Please open Settings to grant permission')}
                  {blePermissionStatus === 'bluetooth_disabled' && tr('Nhan nut ben duoi de bat Bluetooth', 'Tap below to enable Bluetooth')}
                  {blePermissionStatus === 'unavailable' && tr('Thiet bi khong ho tro Bluetooth', 'This device does not support Bluetooth')}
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
                  {blePermissionStatus === 'missing_permissions' && tr('Cap quyen', 'Grant')}
                  {blePermissionStatus === 'permanent_denied' && tr('Mo cai dat', 'Settings')}
                  {blePermissionStatus === 'bluetooth_disabled' && tr('Bat Bluetooth', 'Enable')}
                  {blePermissionStatus === 'unavailable' && tr('Mo cai dat', 'Settings')}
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
          <View style={dashboardStyles.sectionHeader}>
            <Text style={[dashboardStyles.sectionTitle, { color: theme.sectionHeader, marginBottom: 0 }]}>
              {tr('Thiet bi', 'My Devices')}
            </Text>
            <View style={[dashboardStyles.countBadge, { backgroundColor: theme.chipBg }]}>
              <Text style={[dashboardStyles.countBadgeText, { color: theme.textSecondary }]}>{managedDevices.length}</Text>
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
              {/* Connected */}
              {managedDevices.filter(d => d.connectionState === 'connected').length > 0 && (
                <View style={dashboardStyles.deviceGroup}>
                  <Text style={[dashboardStyles.deviceGroupTitle, { color: theme.textSecondary }]}>Connected</Text>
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

              {/* Connecting */}
              {managedDevices.filter(d => d.connectionState === 'connecting').length > 0 && (
                <View style={dashboardStyles.deviceGroup}>
                  <Text style={[dashboardStyles.deviceGroupTitle, { color: theme.textSecondary }]}>Connecting</Text>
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

              {/* Disconnected - Out of range */}
              {managedDevices.filter(d => d.connectionState === 'disconnected' && d.enabled).length > 0 && (
                <View style={dashboardStyles.deviceGroup}>
                  <Text style={[dashboardStyles.deviceGroupTitle, { color: theme.textSecondary }]}>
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

              {/* Paused */}
              {managedDevices.filter(d => d.connectionState === 'off' || (d.connectionState === 'disconnected' && !d.enabled)).length > 0 && (
                <View style={dashboardStyles.deviceGroup}>
                  <Text style={[dashboardStyles.deviceGroupTitle, { color: theme.textSecondary }]}>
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

        {/* Health Platform Section */}
        <View style={dashboardStyles.section}>
          <Text style={[dashboardStyles.sectionTitle, { color: theme.sectionHeader }]}>
            {tr('Ket noi nen tang', 'Platform Connection')}
          </Text>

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
        </View>
      </ScrollView>

      {/* FAB */}
      <Animated.View style={[dashboardStyles.fabContainer, { bottom: Math.max(130, insets.bottom + 120), transform: [{ scale: fabScale }] }]}>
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
