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
import { useLiveMetricsContext, metricTypeToLiveKey } from '@/shared/context/LiveMetricsContext';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
import { blePermissionGuard } from '@/services/BlePermissionGuard';
import { devicePersistenceService } from '@/domains/device-dashboard/services/DevicePersistenceService';
import {
  NativeBleService,
  onBleStateChanged,
  onBleDataReceived,
  onBleDeviceDiscovered,
  onBluetoothStateChanged,
  onLiveMetricReceived,
  type BleDevice,
  type BleConnectionStatus,
} from '@/domains/ble/core/NativeBleService';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

/**
 * Normalize metric type key to camelCase for LiveMetricsContext.
 * Handles both snake_case ('heart_rate') and UPPER_SNAKE_CASE ('HEART_RATE').
 */
function toLiveMetricKey(type: string): string {
  // Try metricTypeToLiveKey first (handles known types)
  const known = metricTypeToLiveKey(type.toUpperCase());
  if (known) return known;
  // Fallback: snake_case → camelCase
  return type.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

// ─────────────────────────────────────────────────────────────────────────────
// Global BLE Status Banner Component
// Hiển thị ở tất cả các tab khi Bluetooth tắt và có thiết bị đăng ký
// ─────────────────────────────────────────────────────────────────────────────
const BANNER_CONTENT_HEIGHT = 40;

function BleStatusGlobalBanner({
  isVisible,
  onEnableBluetooth,
}: {
  isVisible: boolean;
  onEnableBluetooth: () => void;
}) {
  const insets = useSafeAreaInsets();
  const bannerHeight = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(bannerHeight, {
      toValue: isVisible ? insets.top + BANNER_CONTENT_HEIGHT : 0,
      duration: 220,
      useNativeDriver: false,
    }).start();
  }, [isVisible, insets.top, bannerHeight]);

  return (
    <Animated.View style={[styles.globalBanner, { height: bannerHeight }]}>
      <View style={[styles.globalBannerContent, { paddingTop: insets.top + 6 }]}>
        <View style={styles.globalBannerLeft}>
          <Ionicons name="bluetooth-outline" size={16} color="#fff" />
          <Text style={styles.globalBannerTitle}>Bluetooth đang tắt</Text>
        </View>
        <Pressable style={styles.globalBannerBtn} onPress={onEnableBluetooth}>
          <Text style={styles.globalBannerBtnText}>Bật</Text>
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  globalBanner: {
    backgroundColor: '#2563eb',
    overflow: 'hidden',
  },
  globalBannerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  globalBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  globalBannerTitle: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 13,
  },
  globalBannerBtn: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  globalBannerBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },
});

export type NativeDeviceState = {
  status: BleConnectionStatus;
  isConnected: boolean;
  isConnecting: boolean;
  isEnabled: boolean;
  battery: number;
  lastSeen: number;
  connectedAt: number;
  retryCount: number;
};

export type RegisteredDeviceEntry = {
  id: string;
  name: string;
  enabled: boolean;
};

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
  /** Live devices from LiveMetricsContext — reflects real-time connection status based on incoming data.
   * Use this as fallback when scanList doesn't have a registered device. */
  liveDevices?: Record<string, { status: string; lastSeenAt: number; deviceName?: string }>;
  /** SQLite registry — primary membership list for managedDevices */
  registeredDevices: RegisteredDeviceEntry[];
  /** Native connection state overlay keyed by device MAC */
  nativeStateMap: Record<string, NativeDeviceState>;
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
    isRegistered?: boolean;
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
    isRegistered: d.isRegistered ?? false,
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

  // Merge: use new data if available, otherwise keep old data.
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

  // SQLite registry (primary source of truth) + native connection state overlay
  const [registeredDevices, setRegisteredDevices] = useState<RegisteredDeviceEntry[]>([]);
  const [nativeStateMap, setNativeStateMap] = useState<Record<string, NativeDeviceState>>({});

  // Global BLE Banner state - hiện khi Bluetooth tắt
  const [showGlobalBleBanner, setShowGlobalBleBanner] = useState(false);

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

      const removedIds: string[] = [];

      for (const device of devices) {
        // Native confirmed this device was removed — clean up all state authoritatively
        if ((device.status as string) === 'removed') {
          removedIds.push(device.id);
          continue;
        }

        if (device.isEnabled === false || device.status === 'disconnected' || device.status === 'disconnecting') {
          // disabled/disconnected — not connected
        } else if (device.status === 'stable' || device.isConnected) {
          nowConnected.push(device.id);
        } else if (device.status === 'pending' || device.status === 'stabilizing' || device.status === 'reconnecting' || device.isConnecting) {
          nowConnecting.push(device.id);
        }

        if (liveMetrics && device.status) {
          const isDefinitelyConnected =
            device.status === 'stable' ||
            (device.status !== 'disconnecting' && device.status !== 'disconnected' && device.isConnected);
          const liveStatus: 'CONNECTED' | 'DISCONNECTED' = isDefinitelyConnected ? 'CONNECTED' : 'DISCONNECTED';
          liveMetrics.setDeviceStatus(device.id, liveStatus, device.name, 'ble');

          console.log('[DeviceManager] Received device:', device.id, { status: device.status, isConnected: device.isConnected, metrics: device.metrics });

          const { metrics } = device;
          if (metrics && typeof metrics === 'object' && Object.keys(metrics).length > 0) {
            for (const [metricType, value] of Object.entries(metrics)) {
              if (typeof value === 'number' && value > 0) {
                if (metricType === 'battery') {
                  liveMetrics.setDeviceBattery(device.id, value);
                } else {
                  liveMetrics.updateDeviceMetrics(device.id, { [toLiveMetricKey(metricType)]: value }, device.name, 'ble');
                }
              }
            }
          }
        }
      }

      // Handle native-confirmed removals
      if (removedIds.length > 0) {
        setRegisteredDevices(prev => prev.filter(d => !removedIds.includes(d.id)));
        setNativeStateMap(prev => {
          const next = { ...prev };
          for (const id of removedIds) delete next[id];
          return next;
        });
        setConnectedDeviceIds(prev => prev.filter(id => !removedIds.includes(id)));
        setConnectingDeviceIds(prev => prev.filter(id => !removedIds.includes(id)));
      }

      setConnectedDeviceIds(nowConnected);
      setConnectingDeviceIds(nowConnecting);
      prevConnectedRef.current = new Set(nowConnected);

      // Update nativeStateMap — isEnabled=false in native broadcast already maps to 'off'
      // via mapNativeStatusToUIState, so no guards needed here.
      setNativeStateMap(prev => {
        const next = { ...prev };
        for (const device of devices) {
          if ((device.status as string) === 'removed') continue;
          next[device.id] = {
            status: device.status,
            isConnected: device.isConnected ?? false,
            isConnecting: device.isConnecting ?? false,
            isEnabled: device.isEnabled ?? true,
            battery: device.lastBattery ?? 0,
            lastSeen: device.lastSeen ?? 0,
            connectedAt: device.connectedAt ?? 0,
            retryCount: device.retryCount ?? 0,
          };
        }
        return next;
      });

      // Keep scanList updated for the discovery UI (ScanModal)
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
        const normalizedType = data.metricType.toUpperCase();

        // Special case: battery goes to a dedicated field
        if (normalizedType === 'BATTERY') {
          liveMetrics.setDeviceBattery(data.deviceId, data.value);
        } else {
          // Generic: use metricTypeToLiveKey (handles all known types)
          // or fall back to camelCase conversion for unknown types
          const liveKey = metricTypeToLiveKey(normalizedType);
          console.log('[DeviceManager] onBleDataReceived:', { normalizedType, liveKey, value: data.value });
          if (liveKey) {
            liveMetrics.updateDeviceMetrics(data.deviceId, { [liveKey]: data.value }, data.deviceName, 'ble');
          } else {
            // Unknown type — convert to camelCase (e.g. SYSTOLIC → systolic)
            const camelKey = normalizedType
              .toLowerCase()
              .replace(/_([a-z])/g, (_, c) => c.toUpperCase());
            liveMetrics.updateDeviceMetrics(data.deviceId, { [camelKey]: data.value }, data.deviceName, 'ble');
          }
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

    // Subscribe to individual live metrics from BleDataRouter (SYSTOLIC, DIASTOLIC, etc.)
    const unsubLiveMetric = onLiveMetricReceived((data) => {
      if (!liveMetrics) return;

      const normalizedType = data.metricKey.toUpperCase();
      const liveKey = metricTypeToLiveKey(normalizedType);
      if (liveKey) {
        liveMetrics.updateDeviceMetrics(data.deviceId, { [liveKey]: data.value }, undefined, 'ble');
      } else {
        // Unknown type — camelCase fallback (e.g. SYSTOLIC → systolic)
        const camelKey = normalizedType
          .toLowerCase()
          .replace(/_([a-z])/g, (_, c) => c.toUpperCase());
        liveMetrics.updateDeviceMetrics(data.deviceId, { [camelKey]: data.value }, undefined, 'ble');
      }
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

        const stateMap: Record<string, NativeDeviceState> = {};
        for (const device of devices) {
          stateMap[device.id] = {
            status: device.status,
            isConnected: device.isConnected ?? false,
            isConnecting: device.isConnecting ?? false,
            isEnabled: device.isEnabled ?? true,
            battery: device.lastBattery ?? 0,
            lastSeen: device.lastSeen ?? 0,
            connectedAt: device.connectedAt ?? 0,
            retryCount: device.retryCount ?? 0,
          };
        }
        setNativeStateMap(stateMap);
      }
    };
    void pullInitial();

    return () => {
      unsubState();
      unsubData();
      unsubLiveMetric();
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
        await NativeBleService.refreshDevices();
      }
    });

    return () => subscription.remove();
  }, []);

  // Periodic state sync — native only broadcasts on state CHANGES, not on a timer.
  // Without this, a stably-connected device stops updating scanList and liveDevices
  // after 15s (stale timeout), causing "Ngoài tầm" even though device is connected.
  useEffect(() => {
    const interval = setInterval(() => {
      if (appStateRef.current === 'active') {
        void NativeBleService.refreshDevices();
      }
    }, 30_000);
    return () => clearInterval(interval);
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
        setConnectedDeviceIds([]);
        setConnectingDeviceIds([]);
        setScanList([]);
        setNativeStateMap({});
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
      // Load registry — this is the primary source of truth for managedDevices
      setRegisteredDevices(registered.map(d => ({ id: d.id, name: d.name, enabled: d.enabled })));

      // CRITICAL: Only start service for ENABLED devices to prevent auto-reconnect
      const enabledDevices = registered.filter(d => d.enabled);
      if (enabledDevices.length > 0) {
        console.log('[DeviceManagerProvider] Auto-starting BLE service with', enabledDevices.length, 'devices');
        await NativeBleService.startService(
          enabledDevices.map(d => ({ id: d.id, name: d.name }))
        );
        // Sync state after service start — pullInitial may have run before service was ready
        await NativeBleService.refreshDevices();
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
    // handleDisableDevice in native sets isEnabled=false then disconnects in one shot.
    // The resulting broadcast has isEnabled=false, which mapNativeStatusToUIState maps to 'off'.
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
    const result = await NativeBleService.addDevice(deviceId, deviceName);
    try {
      const devices = await devicePersistenceService.getRegisteredDevices();
      setRegisteredDevices(devices.map(d => ({ id: d.id, name: d.name, enabled: d.enabled })));
    } catch (e) {
      console.warn('[DeviceManagerProvider] addDevice: failed to reload registered devices:', e);
    }
    return result;
  }, []);

  const removeDevice = useCallback(async (deviceId: string): Promise<boolean> => {
    console.log('[DeviceManagerProvider] removeDevice:', deviceId);

    // Optimistic hide for immediate UI response.
    // Native will confirm with status="removed" broadcast → onBleStateChanged does final cleanup.
    setRegisteredDevices(prev => prev.filter(d => d.id !== deviceId));
    setNativeStateMap(prev => { const next = { ...prev }; delete next[deviceId]; return next; });
    setConnectedDeviceIds(prev => prev.filter(id => id !== deviceId));
    setConnectingDeviceIds(prev => prev.filter(id => id !== deviceId));

    try {
      return await NativeBleService.removeDevice(deviceId);
    } catch (e) {
      console.warn('[DeviceManagerProvider] removeDevice failed:', e);
      return false;
    }
  }, []);

  const enableDevice = useCallback(async (deviceId: string, enabled: boolean): Promise<boolean> => {
    console.log('[DeviceManagerProvider] enableDevice:', deviceId, enabled);
    // No optimistic update needed — native sets isEnabled then broadcasts immediately.
    // mapNativeStatusToUIState checks isEnabled=false first → UI updates on next broadcast.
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
    setScanList(prevList => mergeScanList(prevList, serviceStatus.devices));

    setNativeStateMap(prev => {
      const next = { ...prev };
      for (const device of serviceStatus.devices) {
        next[device.id] = {
          status: device.status,
          isConnected: device.isConnected ?? false,
          isConnecting: device.isConnecting ?? false,
          isEnabled: device.isEnabled ?? true,
          battery: (device as any).lastBattery ?? 0,
          lastSeen: (device as any).lastSeen ?? 0,
          connectedAt: (device as any).connectedAt ?? 0,
          retryCount: (device as any).retryCount ?? 0,
        };
      }
      return next;
    });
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
    registeredDevices,
    nativeStateMap,
    scanList,
    errorMessage,
    payloadLog,
    bleRadioState,
    liveDevices: liveMetrics.devices,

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
    status,
    connectedDeviceIds,
    connectingDeviceIds,
    registeredDevices,
    nativeStateMap,
    scanList,
    errorMessage,
    payloadLog,
    bleRadioState,
    onStateChange,
    liveMetrics.devices,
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

  // Show banner whenever Bluetooth is off
  useEffect(() => {
    setShowGlobalBleBanner(bleRadioState === 'off');
  }, [bleRadioState]);

  // Handle enable Bluetooth - try to enable directly on Android, fallback to settings
  const handleEnableBluetooth = useCallback(async () => {
    try {
      const result = await NativeBleService.enableBluetooth();
      console.log('[DeviceManagerProvider] enableBluetooth result:', result);
      if (result === 'error') {
        Linking.openSettings();
      }
    } catch (e) {
      console.warn('[DeviceManagerProvider] enableBluetooth failed:', e);
      Linking.openSettings();
    }
  }, []);

  return (
    <DeviceManagerContext.Provider value={value}>
      <View style={{ flex: 1 }}>
        <BleStatusGlobalBanner
          isVisible={showGlobalBleBanner}
          onEnableBluetooth={handleEnableBluetooth}
        />
        {children}
      </View>
    </DeviceManagerContext.Provider>
  );
}
