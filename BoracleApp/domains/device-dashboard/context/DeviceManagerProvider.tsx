/**
 * DeviceManagerProvider.tsx
 *
 * Global provider cho BLE và Health Connect.
 * Cung cấp bleService với đầy đủ interface để tương thích ngược với code hiện có.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  AppStateStatus,
  Platform,
  PermissionsAndroid,
  Animated,
  Dimensions,
  Pressable,
  StyleSheet,
  Text,
  View,
  Linking,
} from 'react-native';

import { useHealthConnectStream } from '@/domains/healthconnect/hooks/useHealthConnectStream';
import { BackgroundTaskManager, type BackgroundTaskStatus } from '@/shared/background/BackgroundTaskManager';
import { useLiveMetricsContext } from '@/shared/context/LiveMetricsContext';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
import { blePermissionGuard } from '@/services/BlePermissionGuard';
import { devicePersistenceService } from '@/domains/device-dashboard/services/DevicePersistenceService';
import {
  NativeBleService,
  onBleStateChanged,
  onBleDataReceived,
  onBleDeviceDiscovered,
  onBluetoothStateChanged,
  type BleDevice,
} from '@/domains/ble/core/NativeBleService';
import { Ionicons } from '@expo/vector-icons';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

/**
 * Normalize metric type from BLE (snake_case) to LiveMetricsContext (camelCase)
 */
function normalizeMetricType(type: string): string {
  const mapping: Record<string, string> = {
    'heart_rate': 'heartRate',
    'spo2': 'spO2',
    'blood_pressure': 'bloodPressure',
    'step_count': 'stepCount',
    'body_weight': 'bodyWeight',
    'rr_interval': 'rrInterval',
    'energy_expended': 'energyExpended',
    'systolic': 'systolic',
    'diastolic': 'diastolic',
    'mean_arterial_pressure': 'map',
    'body_mass_index': 'bmi',
  };
  return mapping[type] || type;
}

// ─────────────────────────────────────────────────────────────────────────────
// Global BLE Status Banner Component
// Hiển thị ở tất cả các tab khi Bluetooth tắt và có thiết bị đăng ký
// ─────────────────────────────────────────────────────────────────────────────
function BleStatusGlobalBanner({
  isVisible,
  onDismiss,
  onEnableBluetooth,
}: {
  isVisible: boolean;
  onDismiss: () => void;
  onEnableBluetooth: () => void;
}) {
  const translateY = useRef(new Animated.Value(-100)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isVisible) {
      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          useNativeDriver: true,
          tension: 100,
          friction: 10,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: -100,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [isVisible, translateY, opacity]);

  if (!isVisible) return null;

  return (
    <Animated.View
      style={[
        styles.globalBanner,
        {
          transform: [{ translateY }],
          opacity,
        },
      ]}
    >
      <View style={styles.globalBannerContent}>
        <View style={styles.globalBannerLeft}>
          <Ionicons name="bluetooth-outline" size={22} color="#fff" />
          <View style={styles.globalBannerText}>
            <Text style={styles.globalBannerTitle}>Bluetooth đang tắt</Text>
            <Text style={styles.globalBannerSubtitle}>
              Bật Bluetooth để kết nối thiết bị
            </Text>
          </View>
        </View>
        <View style={styles.globalBannerActions}>
          <Pressable
            style={styles.globalBannerBtn}
            onPress={onEnableBluetooth}
          >
            <Text style={styles.globalBannerBtnText}>Bật</Text>
          </Pressable>
          <Pressable
            style={styles.globalBannerDismiss}
            onPress={onDismiss}
          >
            <Ionicons name="close" size={20} color="rgba(255,255,255,0.7)" />
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  globalBanner: {
    position: 'absolute',
    top: 50, // Below status bar
    left: 12,
    right: 12,
    backgroundColor: '#f97316', // Orange warning
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 9999,
  },
  globalBannerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
  },
  globalBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  globalBannerText: {
    marginLeft: 10,
    flex: 1,
  },
  globalBannerTitle: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
  },
  globalBannerSubtitle: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    marginTop: 2,
  },
  globalBannerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  globalBannerBtn: {
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 8,
  },
  globalBannerBtnText: {
    color: '#f97316',
    fontWeight: '700',
    fontSize: 14,
  },
  globalBannerDismiss: {
    padding: 4,
  },
});

export type BleServiceState = {
  // Core state
  status: 'idle' | 'scanning' | 'unauthorized' | 'off' | 'on' | 'error';
  connectedDeviceIds: string[];
  connectingDeviceIds: string[];
  errorMessage: string | null;
  payloadLog: Array<{
    deviceId: string;
    deviceName: string;
    metricType: string;
    value: number;
    timestamp: number;
  }>;

  // Legacy/discovery properties - extended with BLE status
  bleRadioState?: 'unknown' | 'off' | 'on' | 'unauthorized';
  scanList: Array<{
    id: string;
    name: string;
    localName?: string;
    rssi: number;
    serviceUUIDs?: string[];
    manufacturerData?: string[];
    // BLE Native state machine properties
    isConnected?: boolean;
    isConnecting?: boolean;
    status?: 'pending' | 'stabilizing' | 'stable' | 'disconnected' | 'reconnecting' | 'error' | 'connected' | 'disconnecting';
    isEnabled?: boolean;
    lastHeartRate?: number;
    lastBattery?: number;
    lastSpo2?: number;
    lastSeen?: number;
    connectedAt?: number;
    stabilizedAt?: number;
  }>;

  // Event subscription (for compatibility)
  onStateChange: (listener: (state: string) => void) => { remove: () => void };

  // Methods
  startScan: () => Promise<void>;
  stopScan: () => Promise<void>;
  connectById: (deviceId: string, deviceName?: string) => Promise<boolean>;
  disconnect: (deviceId: string, paused?: boolean) => Promise<void>;
  blockDevice: (deviceId: string) => void;
  pauseDevice: (deviceId: string) => Promise<void>;

  // Native methods (NEW)
  addDevice: (deviceId: string, deviceName: string) => Promise<boolean>;
  removeDevice: (deviceId: string) => Promise<boolean>;
  enableDevice: (deviceId: string, enabled: boolean) => Promise<boolean>;
  startMonitoring: () => Promise<void>;
  stopMonitoring: () => Promise<void>;
  refreshDevices: () => Promise<void>;
};

export type DeviceManagerContextValue = {
  bleService: BleServiceState;
  healthConnect: ReturnType<typeof useHealthConnectStream>;
  backgroundTaskStatus: BackgroundTaskStatus;
  triggerSync: () => Promise<boolean>;
};

const DeviceManagerContext = createContext<DeviceManagerContextValue | null>(null);

// Helper function to get unit for metric type
function getUnitForMetricType(metricType: string): string {
  switch (metricType.toLowerCase()) {
    case 'heart_rate':
    case 'heartrate':
      return 'bpm';
    case 'spo2':
    case 'spo_2':
    case 'sp02':
      return '%';
    case 'temperature':
    case 'temp':
      return 'Celsius';
    case 'blood_pressure':
    case 'bloodpressure':
      return 'mmHg';
    case 'step_count':
    case 'steps':
      return 'steps';
    case 'active_energy_burned':
    case 'calories':
      return 'kcal';
    case 'battery':
      return '%';
    default:
      return 'raw';
  }
}

// Helper to convert BleDevice to scanList item
function toScanListItem(d: any) {
  let normalizedStatus: 'pending' | 'stabilizing' | 'stable' | 'disconnected' | 'reconnecting' | 'error' | 'connected' | 'disconnecting' = d.status;
  if (d.status === 'disconnecting') normalizedStatus = 'disconnected';

  return {
    id: d.id,
    name: d.name || d.id,
    rssi: d.rssi ?? -100,
    isConnected: normalizedStatus === 'stable',
    status: normalizedStatus,
    isEnabled: d.isEnabled,
    lastHeartRate: d.lastHeartRate,
    lastBattery: d.lastBattery,
    lastSpo2: d.lastSpo2,
    lastSeen: d.lastSeen,
    connectedAt: d.connectedAt,
    stabilizedAt: d.stabilizedAt,
  };
}

// Helper to merge new devices into existing scanList (preserves UI stability)
function mergeScanList(
  prevList: BleServiceState['scanList'],
  newDevices: any[]
): BleServiceState['scanList'] {
  const newDevicesMap = new Map(newDevices.map(d => [d.id, toScanListItem(d)]));

  // Merge: use new data if available, otherwise keep old data
  const merged = prevList.map(existing => {
    const newData = newDevicesMap.get(existing.id);
    if (newData) {
      newDevicesMap.delete(existing.id);
      return newData;
    }
    return existing;
  });

  // Add any new devices not in prevList
  for (const [, newDevice] of newDevicesMap) {
    merged.push(newDevice);
  }

  return merged;
}

export function useDeviceManagerGlobal(): DeviceManagerContextValue {
  const context = useContext(DeviceManagerContext);
  if (!context) {
    throw new Error('useDeviceManagerGlobal must be used within DeviceManagerProvider');
  }
  return context;
}

export function DeviceManagerProvider({ children }: { children: React.ReactNode }) {
  // BLE state
  const [status, setStatus] = useState<BleServiceState['status']>('idle');
  const [connectedDeviceIds, setConnectedDeviceIds] = useState<string[]>([]);
  const [connectingDeviceIds, setConnectingDeviceIds] = useState<string[]>([]);
  const [scanList, setScanList] = useState<BleServiceState['scanList']>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [payloadLog, setPayloadLog] = useState<BleServiceState['payloadLog']>([]);
  const [bleRadioState, setBleRadioState] = useState<BleServiceState['bleRadioState']>('unknown');

  // Global BLE Banner state - hiện khi Bluetooth tắt và có thiết bị đăng ký
  const [showGlobalBleBanner, setShowGlobalBleBanner] = useState(false);
  const [hasRegisteredDevices, setHasRegisteredDevices] = useState(false);

  // Health Connect
  const healthConnectService = useHealthConnectStream({ enabled: true });

  // Live Metrics Context - để push data lên Home screen
  // Sử dụng hook thay vì useContext trực tiếp
  const liveMetrics = useLiveMetricsContext();

  // Background task
  const [backgroundTaskStatus, setBackgroundTaskStatus] = useState<BackgroundTaskStatus>({
    platform: Platform.OS,
    syncTaskRegistered: false,
    bleTaskRegistered: false,
    lastSyncAt: null,
    permissions: null,
  });

  // Refs
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const prevConnectedRef = useRef<Set<string>>(new Set());
  const discoveryLogThrottleRef = useRef<number>(0); // Throttle discovery log
  const discoveryUpdateTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null); // Debounce discovery UI updates
  const pendingDiscoveryRef = useRef<Map<string, { id: string; name: string; rssi?: number }>>(new Map());
  const bluetoothDisabledRef = useRef(false); // Track if Bluetooth is disabled

  // ─────────────────────────────────────────────────────────────────────────────
  // Subscribe to Native BLE events
  // ─────────────────────────────────────────────────────────────────────────────

  useEffect(() => {
    console.log('[DeviceManagerProvider] Subscribing to Native BLE events');

    const unsubState = onBleStateChanged((devices: BleDevice[]) => {
      // If Bluetooth is disabled, ignore native events (they're stale/cached)
      if (bluetoothDisabledRef.current) {
        console.log('[DeviceManagerProvider] Ignoring BLE state change - Bluetooth disabled');
        return;
      }

      console.log('[DeviceManagerProvider] BLE state changed, device count:', devices.length);
      devices.forEach(d => console.log(`  - ${d.id}: status=${d.status}, isConnected=${d.isConnected}`));

      const nowConnected: string[] = [];
      const nowConnecting: string[] = [];

      for (const device of devices) {
        // Map native status to connection states
        // Use isConnected flag for immediate feedback during auto-reconnect
        if (device.status === 'stable' || device.isConnected) {
          nowConnected.push(device.id);
        } else if (device.status === 'pending' || device.status === 'stabilizing' || device.status === 'reconnecting' || device.isConnecting) {
          nowConnecting.push(device.id);
        }

        // Push to LiveMetricsContext for Home screen display
        if (liveMetrics && device.status) {
          const status = (device.status === 'stable' || device.isConnected) ? 'CONNECTED' : 'DISCONNECTED';
          liveMetrics.setDeviceStatus(device.id, status, device.name, 'ble');

          // Debug: log what we're receiving - show metrics from device object
          console.log('[DeviceManager] Received device:', device.id, {
            status: device.status,
            isConnected: device.isConnected,
            metrics: device.metrics,
            lastHeartRate: device.lastHeartRate
          });

          // Update live metrics from dynamic metrics map
          // Native layer sends all metrics in the metrics map
          const { metrics } = device;
          if (metrics && typeof metrics === 'object' && Object.keys(metrics).length > 0) {
            console.log('[DeviceManager] Updating LiveMetrics with:', metrics);
            // Update each metric dynamically
            for (const [metricType, value] of Object.entries(metrics)) {
              if (typeof value === 'number' && value > 0) {
                // Normalize metric type name for LiveMetricsContext
                const normalizedType = normalizeMetricType(metricType);

                // Battery is handled separately
                if (metricType === 'battery') {
                  liveMetrics.setDeviceBattery(device.id, value);
                } else {
                  liveMetrics.updateDeviceMetrics(device.id, { [normalizedType]: value }, device.name, 'ble');
                }
              }
            }
          } else {
            console.log('[DeviceManager] No metrics in device object or empty');
          }
        }
      }

      setConnectedDeviceIds(nowConnected);
      setConnectingDeviceIds(nowConnecting);
      prevConnectedRef.current = new Set(nowConnected);

      // Merge new devices into existing scanList to avoid flickering
      // when Native sends incomplete device lists
      setScanList(prevList => mergeScanList(prevList, devices));

      // Update status based on connections
      if (nowConnected.length > 0) {
        setStatus('on');
      } else if (nowConnecting.length > 0) {
        setStatus('scanning');
      } else {
        setStatus('idle');
      }
    });

    const unsubData = onBleDataReceived(async (data) => {
      // If Bluetooth is disabled, ignore data events
      if (bluetoothDisabledRef.current) {
        console.log('[DeviceManagerProvider] Ignoring BLE data - Bluetooth disabled');
        return;
      }

      console.log('[DeviceManagerProvider] BLE data received:', data);
      setPayloadLog(prev => [
        ...prev,
        {
          deviceId: data.deviceId,
          deviceName: data.deviceName,
          metricType: data.metricType,
          value: data.value,
          timestamp: data.timestamp,
        },
      ].slice(-100));

      // Normalize metric_type to uppercase to match Vitals query format
      const normalizedMetricType = data.metricType.toUpperCase();

      // Native (BleDatabaseHelper) đã ghi vào SQLite rồi.
      // JS chỉ cần:
      //   1. Update LiveMetricsContext cho UI real-time
      //   2. Emit event để UI refresh

      // Push to LiveMetricsContext for real-time Home screen display
      if (liveMetrics) {
        const metrics: Record<string, number> = {};
        const normalizedType = data.metricType.toUpperCase();
        switch (normalizedType) {
          case 'HEART_RATE':
            metrics.heartRate = data.value;
            break;
          case 'SPO2':
            metrics.spO2 = data.value;
            break;
          case 'BATTERY':
            liveMetrics.setDeviceBattery(data.deviceId, data.value);
            break;
          case 'TEMPERATURE':
            metrics.temperature = data.value;
            break;
          default:
            // Try generic mapping - convert to camelCase
            const camelKey = data.metricType
              .toLowerCase()
              .replace(/_([a-z])/g, (_, c) => c.toUpperCase());
            metrics[camelKey] = data.value;
        }
        // Only update if we have metrics (not battery updates)
        if (Object.keys(metrics).length > 0) {
          liveMetrics.updateDeviceMetrics(data.deviceId, metrics, data.deviceName, 'ble');
        }
      }

      // Notify Home screen that new BLE data was pushed (Pipeline sẽ batch và sync)
      metricEventEmitter.emitNewPayloads({
        metricType: data.metricType.toUpperCase(),
        source: 'ble',
        count: 1,
        timestamp: data.timestamp,
      });
    });

    const unsubDiscovery = onBleDeviceDiscovered((device) => {
      // If Bluetooth is disabled, ignore discovery events
      if (bluetoothDisabledRef.current) {
        return;
      }

      // Only log every 5 seconds to avoid spam
      const now = Date.now();
      if (!discoveryLogThrottleRef.current || now - discoveryLogThrottleRef.current > 5000) {
        console.log('[DeviceManagerProvider] Device discovered:', device);
        discoveryLogThrottleRef.current = now;
      }

      // Buffer the device for debounced update
      pendingDiscoveryRef.current.set(device.id, device);

      // Debounce scan list update (300ms)
      if (discoveryUpdateTimeoutRef.current) {
        clearTimeout(discoveryUpdateTimeoutRef.current);
      }
      discoveryUpdateTimeoutRef.current = setTimeout(() => {
        const pending = pendingDiscoveryRef.current;
        if (pending.size > 0) {
          setScanList(prev => {
            let updated = false;
            const newList = prev.map(d => {
              const pendingDevice = pending.get(d.id);
              if (pendingDevice) {
                updated = true;
                return { ...d, name: pendingDevice.name, rssi: pendingDevice.rssi ?? d.rssi };
              }
              return d;
            });
            // Add new devices that are not in prev
            pending.forEach((pendingDevice, id) => {
              if (!newList.some(d => d.id === id)) {
                newList.push({ ...pendingDevice, rssi: pendingDevice.rssi ?? -100 });
                updated = true;
              }
            });
            pendingDiscoveryRef.current.clear();
            return updated ? newList : prev;
          });
        }
      }, 300);
    });

    // Initial pull
    const pullInitial = async () => {
      const devices = await NativeBleService.getDevices();
      console.log('[DeviceManagerProvider] Initial pull, devices:', devices.length);
      if (devices.length > 0) {
        const connected = devices.filter(d => d.status === 'stable' || d.isConnected).map(d => d.id);
        const connecting = devices.filter(d => d.status === 'pending' || d.status === 'stabilizing' || d.status === 'reconnecting' || d.isConnecting).map(d => d.id);
        setConnectedDeviceIds(connected);
        setConnectingDeviceIds(connecting);
        setScanList(devices.map(toScanListItem));
        prevConnectedRef.current = new Set(connected);
      }
    };
    void pullInitial();

    return () => {
      unsubState();
      unsubData();
      unsubDiscovery();
      if (discoveryUpdateTimeoutRef.current) {
        clearTimeout(discoveryUpdateTimeoutRef.current);
      }
    };
  }, []);

  // App state handling
  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      if (nextState === 'active' && (prevState === 'background' || prevState === 'inactive')) {
        console.log('[DeviceManagerProvider] App resumed');
        const devices = await NativeBleService.getDevices();
        const connected = devices.filter(d => d.status === 'stable' || d.isConnected).map(d => d.id);
        const connecting = devices.filter(d => d.status === 'pending' || d.status === 'stabilizing' || d.status === 'reconnecting' || d.isConnecting).map(d => d.id);
        setConnectedDeviceIds(connected);
        setConnectingDeviceIds(connecting);
        setScanList(devices.map(toScanListItem));
      }
    });

    return () => subscription.remove();
  }, []);

  // Bluetooth state change listener (system-wide)
  useEffect(() => {
    const unsubscribe = onBluetoothStateChanged((event) => {
      console.log('[DeviceManagerProvider] Bluetooth state changed:', event.state, 'isEnabled:', event.isEnabled);

      // Update bleRadioState
      setBleRadioState(event.isEnabled ? 'on' : 'off');

      if (!event.isEnabled) {
        // Mark Bluetooth as disabled - ignore subsequent native events
        bluetoothDisabledRef.current = true;
        setStatus('off');
        // Clear connected/connecting devices when Bluetooth is turned off
        setConnectedDeviceIds([]);
        setConnectingDeviceIds([]);
        setScanList([]);
      } else {
        // Bluetooth enabled - re-enable native event processing
        bluetoothDisabledRef.current = false;
      }
    });

    return unsubscribe;
  }, []);

  // Background task status
  useEffect(() => {
    const checkStatus = async () => {
      const status = await BackgroundTaskManager.getStatus();
      setBackgroundTaskStatus(status);
    };

    void checkStatus();
    const interval = setInterval(checkStatus, 60_000);
    return () => clearInterval(interval);
  }, []);

  // Auto-start BLE service on app launch if devices are registered
  useEffect(() => {
    const initBleService = async () => {
      const registered = await devicePersistenceService.getRegisteredDevices();
      // CRITICAL: Only start service for ENABLED devices to prevent auto-reconnect
      const enabledDevices = registered.filter(d => d.enabled);
      if (enabledDevices.length > 0) {
        console.log('[DeviceManagerProvider] Auto-starting BLE service with', enabledDevices.length, 'devices');
        await NativeBleService.startService(
          enabledDevices.map(d => ({ id: d.id, name: d.name }))
        );
      } else {
        console.log('[DeviceManagerProvider] No enabled devices, skipping BLE service start');
      }
    };

    void initBleService();
  }, []);

  // ─────────────────────────────────────────────────────────────────────────────
  // BLE Methods (compatibility layer)
  // ─────────────────────────────────────────────────────────────────────────────

  const startScan = useCallback(async (): Promise<void> => {
    console.log('[DeviceManagerProvider] startScan - checking permissions first');
    
    // Check BLE permissions
    const permResult = await blePermissionGuard.checkAll();
    console.log('[DeviceManagerProvider] Permission check result:', permResult);
    
    if (!permResult.canUseBluetooth) {
      // Request permissions if missing
      if (permResult.status === 'missing_permissions') {
        console.log('[DeviceManagerProvider] Requesting permissions...');
        const reqResult = await blePermissionGuard.requestAllPermissions();
        console.log('[DeviceManagerProvider] Permission request result:', reqResult);
        
        if (!reqResult.granted) {
          console.log('[DeviceManagerProvider] Permissions denied');
          setStatus('unauthorized');
          return;
        }
      } else {
        console.log('[DeviceManagerProvider] No BLE permissions');
        setStatus('unauthorized');
        return;
      }
    }
    
    console.log('[DeviceManagerProvider] startScan - calling Native');
    setStatus('scanning');
    // NOTE: Don't clear scanList here - let new devices be added to existing list
    // This prevents the "flash" effect when scanning multiple times
    const result = await NativeBleService.startScan();
    console.log('[DeviceManagerProvider] startScan result:', result);
  }, []);

  const stopScan = useCallback(async (): Promise<void> => {
    console.log('[DeviceManagerProvider] stopScan called');
    const result = await NativeBleService.stopScan();
    console.log('[DeviceManagerProvider] stopScan result:', result);
    setStatus(connectedDeviceIds.length > 0 ? 'on' : 'idle');
  }, [connectedDeviceIds.length]);

  const connectById = useCallback(async (deviceId: string, deviceName?: string): Promise<boolean> => {
    console.log('[DeviceManagerProvider] connectById:', deviceId, deviceName);
    // Pass deviceName if provided, otherwise let Native keep existing name
    const result = await NativeBleService.connect(deviceId, deviceName);
    console.log('[DeviceManagerProvider] connectById result:', result);
    return result;
  }, []);

  const disconnect = useCallback(async (deviceId: string, _paused?: boolean): Promise<void> => {
    console.log('[DeviceManagerProvider] disconnect:', deviceId);
    await NativeBleService.enableDevice(deviceId, false);
  }, []);

  const blockDevice = useCallback((deviceId: string): void => {
    console.log('[DeviceManagerProvider] blockDevice:', deviceId);
    void NativeBleService.enableDevice(deviceId, false);
  }, []);

  const pauseDevice = useCallback(async (deviceId: string): Promise<void> => {
    console.log('[DeviceManagerProvider] pauseDevice:', deviceId);
    await NativeBleService.enableDevice(deviceId, false);
  }, []);

  // ─────────────────────────────────────────────────────────────────────────────
  // Native BLE Methods (NEW) - using NativeBleService directly
  // ─────────────────────────────────────────────────────────────────────────────

  const addDevice = useCallback(async (deviceId: string, deviceName: string): Promise<boolean> => {
    console.log('[DeviceManagerProvider] addDevice:', deviceId, deviceName);
    return await NativeBleService.addDevice(deviceId, deviceName);
  }, []);

  const removeDevice = useCallback(async (deviceId: string): Promise<boolean> => {
    console.log('[DeviceManagerProvider] removeDevice:', deviceId);
    
    // 1. Disable device first (stops auto-reconnect)
    await NativeBleService.enableDevice(deviceId, false);
    
    // 2. Disconnect if connected
    await NativeBleService.disconnect(deviceId);
    
    // 3. Remove from native layer
    return await NativeBleService.removeDevice(deviceId);
  }, []);

  const enableDevice = useCallback(async (deviceId: string, enabled: boolean): Promise<boolean> => {
    console.log('[DeviceManagerProvider] enableDevice:', deviceId, enabled);
    return await NativeBleService.enableDevice(deviceId, enabled);
  }, []);

  const startMonitoring = useCallback(async (): Promise<void> => {
    console.log('[DeviceManagerProvider] startMonitoring');
    // Start foreground service with registered devices
    const registered = await devicePersistenceService.getRegisteredDevices();
    await NativeBleService.startService(
      registered.map(d => ({ id: d.id, name: d.name }))
    );
  }, []);

  const stopMonitoring = useCallback(async (): Promise<void> => {
    console.log('[DeviceManagerProvider] stopMonitoring');
    await NativeBleService.stopService();
  }, []);

  const refreshDevices = useCallback(async (): Promise<void> => {
    console.log('[DeviceManagerProvider] refreshDevices');
    const serviceStatus = await NativeBleService.getServiceStatus();
    const connected = serviceStatus.devices.filter(d => d.status === 'stable').map(d => d.id);
    const connecting = serviceStatus.devices.filter(d =>
      d.status === 'pending' || d.status === 'stabilizing' || d.status === 'reconnecting'
    ).map(d => d.id);

    setConnectedDeviceIds(connected);
    setConnectingDeviceIds(connecting);

    // Merge new devices into existing scanList
    setScanList(prevList => mergeScanList(prevList, serviceStatus.devices));
  }, []);

  const triggerSync = useCallback(async (): Promise<boolean> => {
    const ok = await BackgroundTaskManager.syncNow();
    const status = await BackgroundTaskManager.getStatus();
    setBackgroundTaskStatus(status);
    return ok;
  }, []);

  // onStateChange for compatibility
  const stateListenersRef = useRef<Set<(state: string) => void>>(new Set());

  const onStateChange = useCallback((listener: (state: string) => void): { remove: () => void } => {
    stateListenersRef.current.add(listener);
    return {
      remove: () => {
        stateListenersRef.current.delete(listener);
      },
    };
  }, []);

  // Emit state changes to listeners
  useEffect(() => {
    // When status changes, notify listeners
    stateListenersRef.current.forEach(listener => {
      try {
        listener(status === 'on' ? 'PoweredOn' : status === 'off' ? 'PoweredOff' : 'Unknown');
      } catch (e) {
        console.warn('[DeviceManagerProvider] onStateChange listener error:', e);
      }
    });
  }, [status]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Build bleService
  // Only state changes should trigger re-renders; methods are stable
  // ─────────────────────────────────────────────────────────────────────────────

  const bleService = useMemo<BleServiceState>(() => ({
    status,
    connectedDeviceIds,
    connectingDeviceIds,
    scanList,
    errorMessage,
    payloadLog,
    bleRadioState,

    onStateChange,

    startScan,
    stopScan,
    connectById,
    disconnect,
    blockDevice,
    pauseDevice,

    addDevice,
    removeDevice,
    enableDevice,
    startMonitoring,
    stopMonitoring,
    refreshDevices,
  }), [
    // Only state dependencies - methods are stable via useCallback
    status,
    connectedDeviceIds,
    connectingDeviceIds,
    scanList,
    errorMessage,
    payloadLog,
    bleRadioState,
    // Include onStateChange as it's a dependency
    onStateChange,
  ]);

  const value = useMemo<DeviceManagerContextValue>(() => ({
    bleService,
    healthConnect: healthConnectService,
    backgroundTaskStatus,
    triggerSync,
  }), [bleService, healthConnectService, backgroundTaskStatus]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Global BLE Banner Logic - hiện khi Bluetooth tắt và có thiết bị đăng ký
  // ─────────────────────────────────────────────────────────────────────────────

  // Check for registered devices on mount
  useEffect(() => {
    const checkRegisteredDevices = async () => {
      try {
        const devices = await devicePersistenceService.getRegisteredDevices();
        setHasRegisteredDevices(devices.length > 0);
      } catch (e) {
        console.warn('[DeviceManagerProvider] checkRegisteredDevices failed:', e);
      }
    };
    checkRegisteredDevices();
  }, []);

  // Show banner when Bluetooth is off and there are registered devices
  useEffect(() => {
    if (bleRadioState === 'off' && hasRegisteredDevices) {
      setShowGlobalBleBanner(true);
    } else {
      setShowGlobalBleBanner(false);
    }
  }, [bleRadioState, hasRegisteredDevices]);

  // Handle enable Bluetooth - try to enable directly on Android, fallback to settings
  const handleEnableBluetooth = useCallback(async () => {
    try {
      const result = await NativeBleService.enableBluetooth();
      console.log('[DeviceManagerProvider] enableBluetooth result:', result);
      if (result === 'error') {
        // Fallback: open system settings
        Linking.openSettings();
      }
    } catch (e) {
      console.warn('[DeviceManagerProvider] enableBluetooth failed:', e);
      Linking.openSettings();
    }
  }, []);

  const handleDismissGlobalBanner = useCallback(() => {
    setShowGlobalBleBanner(false);
  }, []);

  return (
    <DeviceManagerContext.Provider value={value}>
      <BleStatusGlobalBanner
        isVisible={showGlobalBleBanner}
        onDismiss={handleDismissGlobalBanner}
        onEnableBluetooth={handleEnableBluetooth}
      />
      {children}
    </DeviceManagerContext.Provider>
  );
}
