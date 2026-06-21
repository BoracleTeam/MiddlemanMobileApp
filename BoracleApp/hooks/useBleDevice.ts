/**
 * useBleDevice.ts
 *
 * React Hook for BLE device management with Nordic BleManager integration.
 * Consumes events from BleModule.kt Native Module:
 * - BLE_DATA_RECEIVED: { deviceId, uuid, value, timestamp }
 * - BLE_CONNECTION_STATE: { deviceId, state }
 * - BLE_ERROR: { deviceId, errorCode, message }
 *
 * Sử dụng:
 * ```typescript
 * const {
 *   connectionState,
 *   lastData,
 *   error,
 *   connect,
 *   disconnect,
 * } = useBleDevice(deviceAddress, gattConfig);
 *
 * // Trong component:
 * useEffect(() => {
 *   connect();
 *   return () => disconnect();
 * }, []);
 * ```
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import { Buffer } from 'buffer';

// Event names from BleModule.kt
const EVENT_BLE_DATA_RECEIVED = 'BLE_DATA_RECEIVED';
const EVENT_BLE_CONNECTION_STATE = 'BLE_CONNECTION_STATE';
const EVENT_BLE_ERROR = 'BLE_ERROR';

// Error codes from BleModule.kt
export const BleErrorCode = {
  BLUETOOTH_UNAVAILABLE: 'E_BLUETOOTH_UNAVAILABLE',
  BLUETOOTH_DISABLED: 'E_BLUETOOTH_DISABLED',
  PERMISSION_DENIED: 'E_PERMISSION_DENIED',
  DEVICE_NOT_FOUND: 'E_DEVICE_NOT_FOUND',
  CONNECTION_FAILED: 'E_CONNECTION_FAILED',
  DISCONNECTION_FAILED: 'E_DISCONNECTION_FAILED',
  INVALID_CONFIG: 'E_INVALID_CONFIG',
  SERVICE_NOT_RUNNING: 'E_SERVICE_NOT_RUNNING',
  TIMEOUT: 'E_TIMEOUT',
  GATT_ERROR: 'E_GATT_ERROR',
} as const;

export type BleErrorCode = typeof BleErrorCode[keyof typeof BleErrorCode];

// Connection states
export type BleConnectionState = 'disconnected' | 'connecting' | 'connected' | 'disconnecting';

// GATT Characteristic Mode
export type CharacteristicMode = 'notify' | 'indicate' | 'read';

/**
 * GATT Characteristic configuration
 */
export interface CharacteristicConfig {
  characteristicUUID: string;
  mode: CharacteristicMode;
  pollingIntervalMs?: number;
}

/**
 * Device GATT configuration for Nordic BleManager
 */
export interface DeviceGattConfig {
  deviceId: string;
  deviceName?: string;
  characteristics: CharacteristicConfig[];
}

/**
 * BLE Data event from native
 */
export interface BleDataEvent {
  deviceId: string;
  uuid: string;
  value: number[];
  timestamp: number;
}

/**
 * Connection state event from native
 */
export interface BleConnectionStateEvent {
  deviceId: string;
  state: BleConnectionState;
}

/**
 * BLE Error event from native
 */
export interface BleErrorEvent {
  deviceId: string;
  errorCode: BleErrorCode;
  message: string;
}

/**
 * Decoded metric from raw BLE data
 */
export interface DecodedMetric {
  deviceId: string;
  uuid: string;
  metricType: string;
  value: number;
  timestamp: number;
  rawBytes: number[];
}

/**
 * Hook options
 */
export interface UseBleDeviceOptions {
  /** Auto connect when mounted */
  autoConnect?: boolean;
  /** Enable debug logging */
  debug?: boolean;
  /** Decoder function for raw BLE data */
  decoder?: (data: BleDataEvent) => DecodedMetric | null;
  /** Called when decoded metric is received */
  onMetric?: (metric: DecodedMetric) => void;
}

/**
 * useBleDevice - React Hook for BLE device management
 *
 * @param deviceAddress MAC address of the BLE device
 * @param gattConfig GATT configuration for characteristics
 * @param options Hook options
 * @returns Device state and methods
 */
export function useBleDevice(
  deviceAddress: string,
  gattConfig?: DeviceGattConfig,
  options: UseBleDeviceOptions = {}
) {
  const {
    autoConnect = false,
    debug = false,
    decoder,
    onMetric,
  } = options;

  // State
  const [connectionState, setConnectionState] = useState<BleConnectionState>('disconnected');
  const [lastData, setLastData] = useState<BleDataEvent | null>(null);
  const [lastMetric, setLastMetric] = useState<DecodedMetric | null>(null);
  const [error, setError] = useState<BleErrorEvent | null>(null);
  const [dataHistory, setDataHistory] = useState<BleDataEvent[]>([]);

  // Refs
  const eventEmitterRef = useRef<NativeEventEmitter | null>(null);
  const subscriptionsRef = useRef<{ remove: () => void }[]>([]);
  const deviceAddressRef = useRef<string>(deviceAddress);
  const gattConfigRef = useRef<DeviceGattConfig | undefined>(gattConfig);

  // Keep refs updated
  useEffect(() => {
    deviceAddressRef.current = deviceAddress;
    gattConfigRef.current = gattConfig;
  }, [deviceAddress, gattConfig]);

  // Debug logging helper
  const log = useCallback((message: string, data?: unknown) => {
    if (debug) {
      console.log(`[useBleDevice:${deviceAddress}] ${message}`, data ?? '');
    }
  }, [debug, deviceAddress]);

  // Connect to device
  const connect = useCallback(async () => {
    if (!deviceAddressRef.current) {
      log('connect: No device address');
      return;
    }

    try {
      log('connect: Starting connection');

      const BleModule = NativeModules.BleModule;
      if (!BleModule) {
        throw new Error('BleModule not available');
      }

      // Build GATT config JSON if provided
      let gattConfigJson: string | null = null;
      if (gattConfigRef.current?.characteristics?.length) {
        gattConfigJson = JSON.stringify(gattConfigRef.current);
      }

      await BleModule.connectDevice(deviceAddressRef.current, gattConfigJson);
      setConnectionState('connecting');
      log('connect: Connection initiated');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log('connect: Failed', message);
      setError({
        deviceId: deviceAddressRef.current,
        errorCode: BleErrorCode.CONNECTION_FAILED,
        message,
      });
    }
  }, [log]);

  // Disconnect from device
  const disconnect = useCallback(async () => {
    if (!deviceAddressRef.current) {
      log('disconnect: No device address');
      return;
    }

    try {
      log('disconnect: Starting disconnection');

      const BleModule = NativeModules.BleModule;
      if (!BleModule) {
        throw new Error('BleModule not available');
      }

      await BleModule.disconnectDevice(deviceAddressRef.current);
      setConnectionState('disconnecting');
      log('disconnect: Disconnection initiated');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log('disconnect: Failed', message);
      setError({
        deviceId: deviceAddressRef.current,
        errorCode: BleErrorCode.DISCONNECTION_FAILED,
        message,
      });
    }
  }, [log]);

  // Get connection state
  const getConnectionState = useCallback(async (): Promise<BleConnectionStateEvent | null> => {
    try {
      const BleModule = NativeModules.BleModule;
      if (!BleModule) {
        return null;
      }

      const result = await BleModule.getConnectionState(deviceAddressRef.current);
      return {
        deviceId: result.deviceId,
        state: result.state as BleConnectionState,
      };
    } catch (err) {
      log('getConnectionState: Failed', err);
      return null;
    }
  }, [log]);

  // Clear error
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  // Clear data history
  const clearHistory = useCallback(() => {
    setDataHistory([]);
  }, []);

  // Decode raw BLE data to metric
  const decodeData = useCallback((data: BleDataEvent): DecodedMetric | null => {
    // Use custom decoder if provided
    if (decoder) {
      return decoder(data);
    }

    // Default decoder: just return raw data as-is
    // The actual metric type should be determined based on UUID
    return {
      deviceId: data.deviceId,
      uuid: data.uuid,
      metricType: 'RAW',
      value: data.value.length > 0 ? data.value[0] : 0,
      timestamp: data.timestamp,
      rawBytes: data.value,
    };
  }, [decoder]);

  // Setup event listeners
  useEffect(() => {
    const BleModule = NativeModules.BleModule;
    if (!BleModule) {
      log('setup: BleModule not available');
      return;
    }

    // Create event emitter
    eventEmitterRef.current = new NativeEventEmitter(BleModule);

    const handleDataReceived = (event: BleDataEvent) => {
      if (event.deviceId !== deviceAddressRef.current) return;

      log('onDataReceived', { uuid: event.uuid, length: event.value.length });

      setLastData(event);

      // Add to history (keep last 100)
      setDataHistory(prev => {
        const updated = [...prev, event];
        return updated.slice(-100);
      });

      // Decode and notify
      const decoded = decodeData(event);
      if (decoded) {
        setLastMetric(decoded);
        if (onMetric) {
          onMetric(decoded);
        }
      }
    };

    const handleConnectionState = (event: BleConnectionStateEvent) => {
      if (event.deviceId !== deviceAddressRef.current) return;

      log('onConnectionState', event.state);
      setConnectionState(event.state);

      // Clear error on successful connection
      if (event.state === 'connected') {
        setError(null);
      }
    };

    const handleError = (event: BleErrorEvent) => {
      if (event.deviceId !== deviceAddressRef.current) return;

      log('onError', { code: event.errorCode, message: event.message });
      setError(event);
    };

    // Subscribe to events
    const dataSub = eventEmitterRef.current.addListener(EVENT_BLE_DATA_RECEIVED, handleDataReceived);
    const stateSub = eventEmitterRef.current.addListener(EVENT_BLE_CONNECTION_STATE, handleConnectionState);
    const errorSub = eventEmitterRef.current.addListener(EVENT_BLE_ERROR, handleError);

    subscriptionsRef.current = [dataSub, stateSub, errorSub];

    // Initial connection state check
    getConnectionState().then(state => {
      if (state) {
        setConnectionState(state.state);
      }
    });

    log('setup: Event listeners registered');

    // Cleanup
    return () => {
      subscriptionsRef.current.forEach(sub => sub.remove());
      subscriptionsRef.current = [];
      log('setup: Event listeners removed');
    };
  }, [log, decodeData, onMetric, getConnectionState]);

  // Auto-connect on mount
  useEffect(() => {
    if (autoConnect && deviceAddress) {
      log('autoConnect: Connecting...');
      connect();
    }
  }, [autoConnect, connect, log, deviceAddress]);

  return {
    // State
    connectionState,
    lastData,
    lastMetric,
    error,
    dataHistory,

    // Methods
    connect,
    disconnect,
    getConnectionState,
    clearError,
    clearHistory,

    // Helpers
    isConnected: connectionState === 'connected',
    isConnecting: connectionState === 'connecting',
    isDisconnected: connectionState === 'disconnected',
  };
}

/**
 * useBleDevices - Hook for managing multiple BLE devices
 *
 * @param devices Array of device addresses and configs
 * @returns Map of device states and methods
 */
export function useBleDevices(
  devices: Array<{ address: string; config?: DeviceGattConfig }>
) {
  const [devicesState, setDevicesState] = useState<
    Record<string, {
      connectionState: BleConnectionState;
      lastData: BleDataEvent | null;
      error: BleErrorEvent | null;
    }>
  >({});

  // Initialize state for all devices
  useEffect(() => {
    const initial: typeof devicesState = {};
    devices.forEach(({ address }) => {
      initial[address] = {
        connectionState: 'disconnected',
        lastData: null,
        error: null,
      };
    });
    setDevicesState(initial);
  }, [devices.length]);

  // Create individual hooks for each device
  const hooks = devices.map(({ address, config }) => {
    const deviceHook = useBleDevice(address, config, {
      debug: false,
    });

    // Update global state when individual state changes
    useEffect(() => {
      setDevicesState(prev => ({
        ...prev,
        [address]: {
          connectionState: deviceHook.connectionState,
          lastData: deviceHook.lastData,
          error: deviceHook.error,
        },
      }));
    }, [address, deviceHook.connectionState, deviceHook.lastData, deviceHook.error]);

    return { address, ...deviceHook };
  });

  // Aggregate methods
  const connectAll = useCallback(async () => {
    await Promise.all(hooks.map(h => h.connect()));
  }, [hooks]);

  const disconnectAll = useCallback(async () => {
    await Promise.all(hooks.map(h => h.disconnect()));
  }, [hooks]);

  const connectedCount = hooks.filter(h => h.isConnected).length;
  const connectingCount = hooks.filter(h => h.isConnecting).length;

  return {
    // Per-device hooks
    devices: hooks,

    // Global state
    devicesState,

    // Aggregate methods
    connectAll,
    disconnectAll,

    // Aggregate counts
    connectedCount,
    connectingCount,
    totalCount: devices.length,
  };
}

/**
 * decodeHeartRate - Decoder for heart rate characteristic (0x2A37)
 */
export function decodeHeartRate(data: BleDataEvent): DecodedMetric | null {
  if (data.value.length < 2) return null;

  const flags = data.value[0];
  const isUint16 = (flags & 0x01) !== 0;

  let hrValue: number;
  if (isUint16 && data.value.length >= 3) {
    hrValue = data.value[1] | (data.value[2] << 8);
  } else {
    hrValue = data.value[1];
  }

  return {
    deviceId: data.deviceId,
    uuid: data.uuid,
    metricType: 'HEART_RATE',
    value: hrValue,
    timestamp: data.timestamp,
    rawBytes: data.value,
  };
}

/**
 * decodeBatteryLevel - Decoder for battery level characteristic (0x2A19)
 */
export function decodeBatteryLevel(data: BleDataEvent): DecodedMetric | null {
  if (data.value.length < 1) return null;

  return {
    deviceId: data.deviceId,
    uuid: data.uuid,
    metricType: 'BATTERY',
    value: data.value[0],
    timestamp: data.timestamp,
    rawBytes: data.value,
  };
}

/**
 * decodeSpO2 - Decoder for SpO2 measurement (0x2A5F)
 */
export function decodeSpO2(data: BleDataEvent): DecodedMetric | null {
  if (data.value.length < 1) return null;

  const spo2 = data.value[0];
  if (spo2 > 100) return null; // Invalid range

  return {
    deviceId: data.deviceId,
    uuid: data.uuid,
    metricType: 'SPO2',
    value: spo2,
    timestamp: data.timestamp,
    rawBytes: data.value,
  };
}

/**
 * decodeTemperature - Decoder for temperature measurement
 */
export function decodeTemperature(data: BleDataEvent): DecodedMetric | null {
  if (data.value.length < 3) return null;

  const flags = data.value[0];
  const isFahrenheit = (flags & 0x01) !== 0;

  // Read temperature as uint16 LE
  const tempRaw = data.value[1] | (data.value[2] << 8);
  let temp = tempRaw / 100;

  if (isFahrenheit) {
    temp = (temp - 32) * 5 / 9; // Convert to Celsius
  }

  // Sanity check
  if (temp < 20 || temp > 50) return null;

  return {
    deviceId: data.deviceId,
    uuid: data.uuid,
    metricType: 'TEMPERATURE',
    value: temp,
    timestamp: data.timestamp,
    rawBytes: data.value,
  };
}
