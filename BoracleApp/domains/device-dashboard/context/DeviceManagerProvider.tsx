/**
 * DeviceManagerProvider.tsx
 *
 * Global provider cho BLE và Health Connect.
 * Cung cấp bleService với đầy đủ interface để tương thích ngược với code hiện có.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';

import { useHealthConnectStream } from '@/domains/healthconnect/hooks/useHealthConnectStream';
import { BackgroundTaskManager, type BackgroundTaskStatus } from '@/shared/background/BackgroundTaskManager';
import { useLiveMetricsContext } from '@/shared/context/LiveMetricsContext';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
import {
  NativeBleService,
  onBleStateChanged,
  onBleDataReceived,
  onBleDeviceDiscovered,
  type BleDevice,
} from '@/domains/ble/core/NativeBleService';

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

  // Legacy/discovery properties
  bleRadioState?: 'unknown' | 'off' | 'on' | 'unauthorized';
  scanList: Array<{
    id: string;
    name: string;
    localName?: string;
    rssi: number;
    serviceUUIDs?: string[];
    manufacturerData?: string[];
  }>;

  // Event subscription (for compatibility)
  onStateChange: (listener: (state: string) => void) => { remove: () => void };

  // Methods
  startScan: () => Promise<void>;
  stopScan: () => Promise<void>;
  connectById: (deviceId: string) => Promise<boolean>;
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
  const discoveryUpdateTimeoutRef = useRef<NodeJS.Timeout | null>(null); // Debounce discovery UI updates
  const pendingDiscoveryRef = useRef<Map<string, { id: string; name: string; rssi: number }>>(new Map());

  // ─────────────────────────────────────────────────────────────────────────────
  // Subscribe to Native BLE events
  // ─────────────────────────────────────────────────────────────────────────────

  useEffect(() => {
    console.log('[DeviceManagerProvider] Subscribing to Native BLE events');

    const unsubState = onBleStateChanged((devices: BleDevice[]) => {
      // Only log when debugging to reduce console spam
      // console.log('[DeviceManagerProvider] BLE state changed:', devices);

      const nowConnected: string[] = [];

      for (const device of devices) {
        if (device.connectionState === 'CONNECTED') {
          nowConnected.push(device.id);
        }

        // Push to LiveMetricsContext for Home screen display
        if (liveMetrics && device.connectionState) {
          // Only update LiveMetrics if connected/disconnected (skip CONNECTING to reduce UI spam)
          if (device.connectionState !== 'CONNECTING') {
            const status = device.connectionState === 'CONNECTED' ? 'CONNECTED' : 'DISCONNECTED';
            liveMetrics.setDeviceStatus(device.id, status, device.name, 'ble');
          }
        }
      }

      setConnectedDeviceIds(nowConnected);
      prevConnectedRef.current = new Set(nowConnected);

      // Update status based on connections
      if (nowConnected.length > 0) {
        setStatus('on');
      } else {
        setStatus('idle');
      }
    });

    const unsubData = onBleDataReceived((data) => {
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

      // Push to LiveMetricsContext for real-time Home screen display
      if (liveMetrics) {
        const metrics: Record<string, number> = {};
        switch (data.metricType) {
          case 'heart_rate':
            metrics.heartRate = data.value;
            break;
          case 'spO2':
          case 'spo2':
            metrics.spO2 = data.value;
            break;
          case 'battery':
            liveMetrics.setDeviceBattery(data.deviceId, data.value);
            break;
          case 'temperature':
            metrics.temperature = data.value;
            break;
          default:
            // Try generic mapping
            metrics[data.metricType] = data.value;
        }
        // Only update if we have metrics (not battery updates)
        if (Object.keys(metrics).length > 0) {
          liveMetrics.updateDeviceMetrics(data.deviceId, metrics, data.deviceName, 'ble');
        }
      }

      // Notify Home screen that new BLE data was inserted to SQLite
      metricEventEmitter.emitNewPayloads({
        metricType: data.metricType.toUpperCase(),
        source: 'ble',
      });
    });

    const unsubDiscovery = onBleDeviceDiscovered((device) => {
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
                return { ...d, name: pendingDevice.name, rssi: pendingDevice.rssi };
              }
              return d;
            });
            // Add new devices that are not in prev
            pending.forEach((pendingDevice, id) => {
              if (!newList.some(d => d.id === id)) {
                newList.push(pendingDevice);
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
      if (devices.length > 0) {
        const connected = devices.filter(d => d.connectionState === 'CONNECTED').map(d => d.id);
        setConnectedDeviceIds(connected);
        prevConnectedRef.current = new Set(connected);
        setScanList(devices.map(d => ({ id: d.id, name: d.name, rssi: d.rssi ?? -100 })));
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
        setConnectedDeviceIds(devices.filter(d => d.connectionState === 'CONNECTED').map(d => d.id));
        setScanList(devices.map(d => ({ id: d.id, name: d.name, rssi: d.rssi ?? -100 })));
      }
    });

    return () => subscription.remove();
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

  // ─────────────────────────────────────────────────────────────────────────────
  // BLE Methods (compatibility layer)
  // ─────────────────────────────────────────────────────────────────────────────

  const startScan = useCallback(async (): Promise<void> => {
    console.log('[DeviceManagerProvider] startScan - calling Native');
    setStatus('scanning');
    // Clear scan list when starting new scan
    setScanList([]);
    // Start native discovery
    await NativeBleService.startScan();
  }, []);

  const stopScan = useCallback(async (): Promise<void> => {
    console.log('[DeviceManagerProvider] stopScan');
    await NativeBleService.stopScan();
    setStatus(connectedDeviceIds.length > 0 ? 'on' : 'idle');
  }, [connectedDeviceIds.length]);

  const connectById = useCallback(async (deviceId: string): Promise<boolean> => {
    console.log('[DeviceManagerProvider] connectById:', deviceId);
    const result = await NativeBleService.addDevice(deviceId, deviceId);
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
  // Native BLE Methods (NEW)
  // ─────────────────────────────────────────────────────────────────────────────

  const addDevice = useCallback(async (deviceId: string, deviceName: string): Promise<boolean> => {
    console.log('[DeviceManagerProvider] addDevice:', deviceId, deviceName);
    return await NativeBleService.addDevice(deviceId, deviceName);
  }, []);

  const removeDevice = useCallback(async (deviceId: string): Promise<boolean> => {
    console.log('[DeviceManagerProvider] removeDevice:', deviceId);
    return await NativeBleService.removeDevice(deviceId);
  }, []);

  const enableDevice = useCallback(async (deviceId: string, enabled: boolean): Promise<boolean> => {
    console.log('[DeviceManagerProvider] enableDevice:', deviceId, enabled);
    return await NativeBleService.enableDevice(deviceId, enabled);
  }, []);

  const startMonitoring = useCallback(async (): Promise<void> => {
    console.log('[DeviceManagerProvider] startMonitoring');
  }, []);

  const stopMonitoring = useCallback(async (): Promise<void> => {
    console.log('[DeviceManagerProvider] stopMonitoring');
  }, []);

  const refreshDevices = useCallback(async (): Promise<void> => {
    console.log('[DeviceManagerProvider] refreshDevices');
    const devices = await NativeBleService.getDevices();
    const connected = devices.filter(d => d.connectionState === 'CONNECTED').map(d => d.id);
    const connecting = devices.filter(d => d.connectionState === 'CONNECTING').map(d => d.id);
    setConnectedDeviceIds(connected);
    setConnectingDeviceIds(connecting);
    setScanList(devices.map(d => ({ id: d.id, name: d.name, rssi: d.rssi ?? -100 })));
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
  ]);

  const value = useMemo<DeviceManagerContextValue>(() => ({
    bleService,
    healthConnect: healthConnectService,
    backgroundTaskStatus,
    triggerSync,
  }), [bleService, healthConnectService, backgroundTaskStatus]);

  return (
    <DeviceManagerContext.Provider value={value}>
      {children}
    </DeviceManagerContext.Provider>
  );
}
