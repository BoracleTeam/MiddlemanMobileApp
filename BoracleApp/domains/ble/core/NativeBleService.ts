/**
 * NativeBleService.ts
 *
 * TypeScript wrapper cho BLE Native Module (Android/iOS).
 * Kiến trúc: "Native nắm quyền, JS chỉ hiển thị"
 *
 * Android sử dụng:
 * - BleModule + BleForegroundService (Singleton)
 * - Intent-based communication
 * - SQLite cho persistence (Single Source of Truth)
 *
 * Events:
 * - onBleStateChanged - Khi device state thay đổi
 * - onBleDataReceived - Khi có data từ device
 * - onBleDeviceDiscovered - Khi device được discovered
 * - onConnectionStatusChange - Khi connection status thay đổi (pending, stabilizing, stable, etc.)
 */

import { NativeModules, NativeEventEmitter, Platform, AppState } from 'react-native';

// Connection Status từ Native (State Machine)
export type BleConnectionStatus =
  | 'pending'      // Đợi kết nối GATT
  | 'stabilizing' // Đợi 5 giây ổn định + discover services
  | 'stable'      // Kết nối ổn định, đã ghi vào SQLite
  | 'disconnecting' // Đang ngắt kết nối
  | 'disconnected' // Đã ngắt kết nối
  | 'reconnecting' // Đang thử reconnect
  | 'error';      // Có lỗi

export interface BleDevice {
  id: string;           // MAC Address
  name: string;
  rssi?: number;         // Signal strength (optional)
  status: BleConnectionStatus; // Connection status từ State Machine
  isEnabled: boolean;
  isConnected: boolean;
  isConnecting: boolean;
  lastHeartRate: number;
  lastBattery: number;
  lastSpo2: number;
  lastSeen: number;
  connectedAt: number;
  stabilizedAt: number;
  retryCount: number;
  lastErrorTime: number;
}

export interface BleStateEvent {
  devices: BleDevice[];
}

export interface BleDataEvent {
  deviceId: string;
  deviceName: string;
  metricType: string;
  value: number;
  timestamp: number;
}

export interface BleConnectionStatusEvent {
  mac: string;
  status: BleConnectionStatus;
  battery: number;
  error: string | null;
}

// Android Native Module Interface - dựa trên BleModule.kt
interface AndroidBleModule {
  // Service control
  startService(devices: any[]): Promise<boolean>;
  stopService(): Promise<boolean>;
  
  // Scanning
  startScan(options?: { filterNames?: string[]; duration?: number }): Promise<boolean>;
  stopScan(): Promise<boolean>;
  
  // Device management
  connect(macAddress: string, deviceName?: string): Promise<boolean>;
  disconnect(macAddress: string): Promise<boolean>;
  enableDevice(macAddress: string): Promise<boolean>;
  disableDevice(macAddress: string): Promise<boolean>;
  
  // State
  getServiceStatus(): Promise<{
    isRunning: boolean;
    isScanning: boolean;
    devices: BleDevice[];
  }>;
  enable(): Promise<'already_enabled' | 'enabled' | 'request_sent' | 'error'>;
  
  // Permissions
  checkPermissions(): Promise<{ bluetooth?: boolean; scan?: boolean; location?: boolean; bluetoothEnabled: boolean }>;
  requestPermissions(): Promise<boolean>;
  
  // Legacy support
  addDevice(deviceId: string, deviceName: string): Promise<boolean>;
  removeDevice(deviceId: string): Promise<boolean>;
  updateDevices(deviceIds: string, deviceNames: string): Promise<boolean>;
  getCurrentState(): Promise<BleDevice[]>;
  getBluetoothState(): Promise<'unavailable' | 'disabled' | 'enabled'>;
}

// iOS Native Module Interface
interface IOSBleModule {
  addDevice(deviceId: string, deviceName: string): Promise<boolean>;
  removeDevice(deviceId: string): Promise<boolean>;
  getDevices(): Promise<BleDevice[]>;
  enableDevice(deviceId: string, enabled: boolean): Promise<boolean>;
  isRunning(): Promise<boolean>;
}

// Native Modules - Sử dụng BleModule (không phải BleServiceModule)
const AndroidModule = NativeModules.BleModule as AndroidBleModule | undefined;
const IOSModule = NativeModules.NativeBleService as IOSBleModule | undefined;

// Event emitter
let eventEmitter: NativeEventEmitter | null = null;
const stateChangeListeners = new Set<(devices: BleDevice[]) => void>();
const dataReceivedListeners = new Set<(data: BleDataEvent) => void>();
const deviceDiscoveredListeners = new Set<(device: { id: string; name: string; rssi?: number }) => void>();
const connectionStatusListeners = new Set<(event: BleConnectionStatusEvent) => void>();
const heartRateListeners = new Set<(data: { mac: string; bpm: number }) => void>();
const spo2Listeners = new Set<(data: { mac: string; spo2: number }) => void>();
const bluetoothStateListeners = new Set<(event: { state: string; isEnabled: boolean }) => void>();

function getEventEmitter(): NativeEventEmitter | null {
  if (Platform.OS === 'android' && AndroidModule) {
    if (!eventEmitter) {
      eventEmitter = new NativeEventEmitter(AndroidModule as any);
    }
    return eventEmitter;
  }
  if (Platform.OS === 'ios' && IOSModule) {
    if (!eventEmitter) {
      eventEmitter = new NativeEventEmitter(IOSModule as any);
    }
    return eventEmitter;
  }
  return null;
}

// Convert native device to BleDevice
function toBleDevice(native: any): BleDevice {
  // Map status từ Native
  let status: BleConnectionStatus = 'disconnected';
  if (native.status) {
    const statusStr = String(native.status).toLowerCase();
    switch (statusStr) {
      case 'pending':
        status = 'pending';
        break;
      case 'stabilizing':
        status = 'stabilizing';
        break;
      case 'stable':
        status = 'stable';
        break;
      case 'disconnecting':
        status = 'disconnecting';
        break;
      case 'disconnected':
        status = 'disconnected';
        break;
      case 'reconnecting':
        status = 'reconnecting';
        break;
      case 'error':
        status = 'error';
        break;
      default:
        // Legacy mapping cho tương thích ngược
        if (native.isConnected) {
          status = 'stable';
        } else if (native.isConnecting) {
          status = 'pending';
        } else {
          status = 'disconnected';
        }
    }
  } else {
    // Legacy mapping
    if (native.isConnected) {
      status = 'stable';
    } else if (native.isConnecting) {
      status = 'pending';
    }
  }

  return {
    id: native.id || native.mac || '',
    name: native.name || native.id || '',
    status: status,
    isEnabled: native.isEnabled ?? true,
    isConnected: native.isConnected ?? false,
    isConnecting: native.isConnecting ?? false,
    lastHeartRate: native.lastHeartRate ?? 0,
    lastBattery: native.lastBattery ?? 0,
    lastSpo2: native.lastSpo2 ?? 0,
    lastSeen: native.lastSeen ?? 0,
    connectedAt: native.connectedAt ?? 0,
    stabilizedAt: native.stabilizedAt ?? 0,
    retryCount: native.retryCount ?? 0,
    lastErrorTime: native.lastErrorTime ?? 0,
  };
}

// Setup event listeners
function setupEventListeners() {
  const emitter = getEventEmitter();
  if (!emitter) return;

  // BLE STATE UPDATE from BleForegroundService broadcast
  emitter.addListener('com.sangquangnqs.BLE_STATE_UPDATE', (event: any) => {
    let devices: BleDevice[] = [];

    if (event.devices && Array.isArray(event.devices)) {
      devices = event.devices.map(toBleDevice);
    }

    stateChangeListeners.forEach(cb => cb(devices));
  });

  // State update (từ BleForegroundService broadcast)
  emitter.addListener('onBleStateUpdate', (event: any) => {
    let devices: BleDevice[] = [];

    if (event.devices && Array.isArray(event.devices)) {
      devices = event.devices.map(toBleDevice);
    }

    stateChangeListeners.forEach(cb => cb(devices));
  });

  // Legacy: onBleStateChanged
  emitter.addListener('onBleStateChanged', (event: any) => {
    let devices: BleDevice[] = [];

    if (event.devices && Array.isArray(event.devices)) {
      devices = event.devices.map(toBleDevice);
    } else if (event.id) {
      devices = [toBleDevice(event)];
    }

    stateChangeListeners.forEach(cb => cb(devices));
  });

  // BLE DATA RECEIVED from BleForegroundService broadcast (native sends this for heart rate and spo2)
  emitter.addListener('com.sangquangnqs.BLE_DATA_RECEIVED', (data: any) => {
    const deviceId = data.mac || data.deviceId;
    const types: string[] = data.types || ['unknown'];
    const values: number[] = data.values || [data.value || 0];
    const timestamp = data.timestamp || Date.now();

    console.log('[NativeBleService] BLE_DATA_RECEIVED:', { deviceId, types, values });

    // Emit one event per metric type
    types.forEach((type: string, index: number) => {
      const value = values[index] ?? values[0] ?? 0;
      const event: BleDataEvent = {
        deviceId: deviceId,
        deviceName: '',
        metricType: type,
        value: value,
        timestamp: timestamp,
      };
      dataReceivedListeners.forEach(cb => cb(event));

      // Also emit to specific listeners
      if (type === 'heart_rate' || type === 'heartRate') {
        heartRateListeners.forEach(cb => cb({ mac: deviceId, bpm: value }));
      } else if (type === 'spo2' || type === 'spO2') {
        spo2Listeners.forEach(cb => cb({ mac: deviceId, spo2: value }));
      }
    });
  });

  // Data received
  emitter.addListener('onHeartRateUpdate', (data: any) => {
    const event: BleDataEvent = {
      deviceId: data.mac || data.deviceId,
      deviceName: '',
      metricType: 'heart_rate',
      value: data.bpm || data.value,
      timestamp: Date.now(),
    };
    dataReceivedListeners.forEach(cb => cb(event));
    heartRateListeners.forEach(cb => cb({ mac: data.mac, bpm: data.bpm || data.value }));
  });

  emitter.addListener('onSpo2Update', (data: any) => {
    const event: BleDataEvent = {
      deviceId: data.mac || data.deviceId,
      deviceName: '',
      metricType: 'spo2',
      value: data.spo2 || data.value,
      timestamp: Date.now(),
    };
    dataReceivedListeners.forEach(cb => cb(event));
    spo2Listeners.forEach(cb => cb({ mac: data.mac, spo2: data.spo2 || data.value }));
  });

  // Legacy: onBleDataReceived
  emitter.addListener('onBleDataReceived', (data: any) => {
    const event: BleDataEvent = {
      deviceId: data.deviceId || data.mac,
      deviceName: data.deviceName || '',
      metricType: data.metricType || data.type || 'unknown',
      value: data.value,
      timestamp: data.timestamp || Date.now(),
    };
    dataReceivedListeners.forEach(cb => cb(event));
  });

  // Device discovered
  emitter.addListener('onDeviceFound', (device: any) => {
    const normalizedDevice = {
      id: device.mac || device.id,
      name: device.name || '',
      rssi: device.rssi || -100,
    };
    deviceDiscoveredListeners.forEach(cb => cb(normalizedDevice));
  });

  // BLE Scan Result from BleForegroundService
  emitter.addListener('com.sangquangnqs.BLE_SCAN_RESULT', (device: any) => {
    const normalizedDevice = {
      id: device.address || device.mac || device.id,
      name: device.name || '',
      rssi: device.rssi || -100,
      serviceUUIDs: device.serviceUUIDs || [],
    };
    deviceDiscoveredListeners.forEach(cb => cb(normalizedDevice));
  });

  // Legacy: onBleDeviceDiscovered
  emitter.addListener('onBleDeviceDiscovered', (device: any) => {
    deviceDiscoveredListeners.forEach(cb => cb(toBleDevice(device)));
  });

  // Connection status change (mới)
  emitter.addListener('onConnectionStatusChange', (event: BleConnectionStatusEvent) => {
    connectionStatusListeners.forEach(cb => cb(event));

    // Also notify state change
    const devices = [{
      id: event.mac,
      name: '',
      status: event.status,
      isEnabled: true,
      isConnected: event.status === 'stable',
      isConnecting: event.status === 'pending' || event.status === 'stabilizing',
      lastHeartRate: 0,
      lastBattery: event.battery || 0,
      lastSpo2: 0,
      lastSeen: Date.now(),
      connectedAt: 0,
      stabilizedAt: 0,
      retryCount: 0,
      lastErrorTime: event.error ? Date.now() : 0,
    }];
    stateChangeListeners.forEach(cb => cb(devices));
  });

  // Bluetooth state change (system-wide)
  emitter.addListener('onBluetoothStateChange', (event: { state: string; isEnabled: boolean }) => {
    console.log('[NativeBleService] Bluetooth state changed:', event.state);
    bluetoothStateListeners.forEach(cb => cb(event));
  });
}

// Initialize listeners
setupEventListeners();

/**
 * NativeBleService - Universal BLE Service
 *
 * Kiến trúc Native-First: Native nắm quyền điều hành dữ liệu.
 * SQLite là "Single Source of Truth".
 *
 * Sử dụng:
 * ```typescript
 * import { NativeBleService } from './NativeBleService';
 *
 * // Subscribe to state changes
 * const unsubscribe = NativeBleService.onStateChanged((devices) => {
 *   console.log('Devices:', devices);
 * });
 *
 * // Start service (Android)
 * await NativeBleService.startService([{ id: 'XX:XX:XX:XX:XX:XX', name: 'My Device' }]);
 *
 * // Get current state
 * const status = await NativeBleService.getServiceStatus();
 *
 * // Cleanup
 * unsubscribe();
 * ```
 */
export const NativeBleService = {
  /**
   * Start BLE Foreground Service (Android only)
   * Service sẽ load devices từ database và bắt đầu monitoring
   */
  async startService(devices: Array<{ id: string; name: string }> = []): Promise<boolean> {
    console.log('[NativeBleService] startService called with', devices.length, 'devices');

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        // Convert to RN ReadableArray format
        const devicesArray = devices.map(d => ({
          id: d.id,
          name: d.name,
        }));
        return await AndroidModule.startService(devicesArray as any);
      } catch (err) {
        console.warn('[NativeBleService] startService failed:', err);
        return false;
      }
    }

    console.warn('[NativeBleService] startService: not available on this platform');
    return false;
  },

  /**
   * Stop BLE Foreground Service (Android only)
   */
  async stopService(): Promise<boolean> {
    console.log('[NativeBleService] stopService called');

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        return await AndroidModule.stopService();
      } catch (err) {
        console.warn('[NativeBleService] stopService failed:', err);
        return false;
      }
    }

    return false;
  },

  /**
   * Check if service is running (Android only)
   */
  async isServiceRunning(): Promise<boolean> {
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        const status = await AndroidModule.getServiceStatus();
        return status.isRunning;
      } catch (err) {
        return false;
      }
    }
    return false;
  },

  /**
   * Start scanning for BLE devices
   */
  async startScan(options?: { filterNames?: string[]; duration?: number }): Promise<boolean> {
    console.log('[NativeBleService] startScan called');

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        return await AndroidModule.startScan(options);
      } catch (err) {
        console.warn('[NativeBleService] startScan failed:', err);
        return false;
      }
    }

    return false;
  },

  /**
   * Stop scanning
   */
  async stopScan(): Promise<boolean> {
    console.log('[NativeBleService] stopScan called');

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        return await AndroidModule.stopScan();
      } catch (err) {
        console.warn('[NativeBleService] stopScan failed:', err);
        return false;
      }
    }

    return false;
  },

  /**
   * Connect to a device
   */
  async connect(macAddress: string, deviceName?: string): Promise<boolean> {
    console.log('[NativeBleService] connect:', macAddress);
    console.log('[NativeBleService] AndroidModule exists:', !!AndroidModule);
    console.log('[NativeBleService] AndroidModule.connect:', typeof AndroidModule?.connect);

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        console.log('[NativeBleService] Calling AndroidModule.connect...');
        const result = await AndroidModule.connect(macAddress, deviceName);
        console.log('[NativeBleService] connect result:', result);
        return result;
      } catch (err) {
        console.warn('[NativeBleService] connect failed:', err);
        return false;
      }
    }

    console.warn('[NativeBleService] connect: AndroidModule not available!');
    return false;
  },

  /**
   * Disconnect from a device
   */
  async disconnect(macAddress: string): Promise<boolean> {
    console.log('[NativeBleService] disconnect:', macAddress);

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        return await AndroidModule.disconnect(macAddress);
      } catch (err) {
        console.warn('[NativeBleService] disconnect failed:', err);
        return false;
      }
    }

    return false;
  },

  /**
   * Add device để Native monitor
   */
  async addDevice(deviceId: string, deviceName: string): Promise<boolean> {
    console.log('[NativeBleService] addDevice:', deviceId, deviceName);

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        return await AndroidModule.addDevice(deviceId, deviceName);
      } catch (err) {
        console.warn('[NativeBleService] addDevice failed:', err);
        return false;
      }
    }

    if (Platform.OS === 'ios' && IOSModule) {
      try {
        return await IOSModule.addDevice(deviceId, deviceName);
      } catch (err) {
        console.warn('[NativeBleService] addDevice failed:', err);
        return false;
      }
    }

    return false;
  },

  /**
   * Remove device khỏi Native monitor
   */
  async removeDevice(deviceId: string): Promise<boolean> {
    console.log('[NativeBleService] removeDevice:', deviceId);

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        return await AndroidModule.removeDevice(deviceId);
      } catch (err) {
        console.warn('[NativeBleService] removeDevice failed:', err);
        return false;
      }
    }

    if (Platform.OS === 'ios' && IOSModule) {
      try {
        return await IOSModule.removeDevice(deviceId);
      } catch (err) {
        console.warn('[NativeBleService] removeDevice failed:', err);
        return false;
      }
    }

    return false;
  },

  /**
   * Enable device monitoring (Native sẽ bắt đầu reconnect nếu device available)
   */
  async enableDevice(deviceId: string, enabled: boolean = true): Promise<boolean> {
    console.log('[NativeBleService] enableDevice:', deviceId, enabled);

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        if (enabled) {
          return await AndroidModule.enableDevice(deviceId);
        } else {
          return await AndroidModule.disableDevice(deviceId);
        }
      } catch (err) {
        console.warn('[NativeBleService] enableDevice failed:', err);
        return false;
      }
    }

    if (Platform.OS === 'ios' && IOSModule) {
      try {
        return await IOSModule.enableDevice(deviceId, enabled);
      } catch (err) {
        console.warn('[NativeBleService] enableDevice failed:', err);
        return false;
      }
    }

    return false;
  },

  /**
   * Disable device monitoring
   */
  async disableDevice(deviceId: string): Promise<boolean> {
    return this.enableDevice(deviceId, false);
  },

  /**
   * Update devices list
   */
  async updateDevices(deviceIds: string[], deviceNames: string[]): Promise<boolean> {
    console.log('[NativeBleService] updateDevices:', deviceIds);

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        const idsJson = JSON.stringify(deviceIds);
        const namesJson = JSON.stringify(deviceNames);
        return await AndroidModule.updateDevices(idsJson, namesJson);
      } catch (err) {
        console.warn('[NativeBleService] updateDevices failed:', err);
        return false;
      }
    }

    return false;
  },

  /**
   * Get service status - bao gồm tất cả devices và states
   */
  async getServiceStatus(): Promise<{
    isRunning: boolean;
    isScanning: boolean;
    devices: BleDevice[];
  }> {
    console.log('[NativeBleService] getServiceStatus called');

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        const status = await AndroidModule.getServiceStatus();
        return {
          isRunning: status.isRunning,
          isScanning: status.isScanning,
          devices: status.devices.map(toBleDevice),
        };
      } catch (err) {
        console.warn('[NativeBleService] getServiceStatus failed:', err);
        return { isRunning: false, isScanning: false, devices: [] };
      }
    }

    return { isRunning: false, isScanning: false, devices: [] };
  },

  /**
   * Get current state of all devices
   * QUAN TRỌNG: Gọi method này khi app resume để sync state
   */
  async getCurrentState(): Promise<BleDevice[]> {
    console.log('[NativeBleService] getCurrentState called');

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        // Native trả về object có devices array, không phải array trực tiếp
        const status = await AndroidModule.getServiceStatus();
        if (status && status.devices) {
          return status.devices.map(toBleDevice);
        }
        return [];
      } catch (err) {
        console.warn('[NativeBleService] getCurrentState failed:', err);
        return [];
      }
    }

    if (Platform.OS === 'ios' && IOSModule) {
      try {
        const devices = await IOSModule.getDevices();
        return devices.map(toBleDevice);
      } catch (err) {
        console.warn('[NativeBleService] getCurrentState failed:', err);
        return [];
      }
    }

    return [];
  },

  /**
   * Alias for getCurrentState - for backwards compatibility
   */
  async getDevices(): Promise<BleDevice[]> {
    return this.getCurrentState();
  },

  /**
   * Refresh devices state - calls native and broadcasts update to listeners
   * Use this after removeDevice to sync UI
   */
  async refreshDevices(): Promise<void> {
    console.log('[NativeBleService] refreshDevices called');
    const devices = await this.getCurrentState();
    stateChangeListeners.forEach(cb => cb(devices));
  },

  /**
   * Get Bluetooth hardware state
   */
  async getBluetoothState(): Promise<'unavailable' | 'disabled' | 'enabled'> {
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        return await AndroidModule.getBluetoothState();
      } catch (err) {
        return 'unavailable';
      }
    }
    return 'unavailable';
  },

  /**
   * Enable Bluetooth (Android only)
   */
  async enableBluetooth(): Promise<'already_enabled' | 'enabled' | 'request_sent' | 'error'> {
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        return await AndroidModule.enable();
      } catch (err) {
        console.warn('[NativeBleService] enableBluetooth failed:', err);
        return 'error';
      }
    }
    return 'error';
  },

  /**
   * Check BLE permissions
   */
  async checkPermissions(): Promise<{ hasPermissions: boolean; bluetoothEnabled: boolean }> {
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        const result = await AndroidModule.checkPermissions();
        const hasPermissions = 
          (result.bluetooth === true || result.location === true || result.scan === true);
        return { 
          hasPermissions, 
          bluetoothEnabled: result.bluetoothEnabled 
        };
      } catch (err) {
        return { hasPermissions: false, bluetoothEnabled: false };
      }
    }
    return { hasPermissions: false, bluetoothEnabled: false };
  },

  /**
   * Request BLE permissions
   */
  async requestPermissions(): Promise<boolean> {
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        return await AndroidModule.requestPermissions();
      } catch (err) {
        return false;
      }
    }
    return false;
  },
};

/**
 * Subscribe to device state changes
 */
export function onBleStateChanged(
  callback: (devices: BleDevice[]) => void
): () => void {
  stateChangeListeners.add(callback);

  return () => {
    stateChangeListeners.delete(callback);
  };
}

/**
 * Subscribe to BLE data received events
 */
export function onBleDataReceived(
  callback: (data: BleDataEvent) => void
): () => void {
  dataReceivedListeners.add(callback);

  return () => {
    dataReceivedListeners.delete(callback);
  };
}

/**
 * Subscribe to BLE device discovered events
 */
export function onBleDeviceDiscovered(
  callback: (device: { id: string; name: string; rssi?: number }) => void
): () => void {
  deviceDiscoveredListeners.add(callback);

  return () => {
    deviceDiscoveredListeners.delete(callback);
  };
}

/**
 * Subscribe to connection status change events (mới)
 */
export function onConnectionStatusChange(
  callback: (event: BleConnectionStatusEvent) => void
): () => void {
  connectionStatusListeners.add(callback);

  return () => {
    connectionStatusListeners.delete(callback);
  };
}

/**
 * Subscribe to heart rate update events (real-time)
 */
export function onHeartRateUpdate(
  callback: (data: { mac: string; bpm: number }) => void
): () => void {
  heartRateListeners.add(callback);

  return () => {
    heartRateListeners.delete(callback);
  };
}

/**
 * Subscribe to SpO2 update events (real-time)
 */
export function onSpo2Update(
  callback: (data: { mac: string; spo2: number }) => void
): () => void {
  spo2Listeners.add(callback);

  return () => {
    spo2Listeners.delete(callback);
  };
}

/**
 * Hook helper: Subscribe to BLE state và tự động sync khi app resume
 */
export function useBleStateSync(
  onStateChange: (devices: BleDevice[]) => void
): () => void {
  const unsubscribeEvents = onBleStateChanged(onStateChange);

  const subscription = AppState.addEventListener('change', async (state) => {
    if (state === 'active') {
      const devices = await NativeBleService.getCurrentState();
      onStateChange(devices);
    }
  });

  NativeBleService.getCurrentState().then(onStateChange);

  return () => {
    unsubscribeEvents();
    subscription.remove();
  };
}

export { useBleStateSync as useBleStateSyncHelper };

/**
 * Subscribe to BLE connection failed events
 */
export function onBleConnectionFailed(
  callback: (data: { deviceName: string; retryCount: number; maxRetries: number }) => void
): () => void {
  // Forward from connectionStatusChange with error
  const handler = (event: BleConnectionStatusEvent) => {
    if (event.error && event.status === 'error') {
      callback({
        deviceName: event.mac,
        retryCount: 0,
        maxRetries: 5,
      });
    }
  };
  connectionStatusListeners.add(handler);

  return () => {
    connectionStatusListeners.delete(handler);
  };
}

/**
 * Subscribe to BLE scan stopped events
 */
export function onBleScanStopped(
  callback: () => void
): () => void {
  // Could be implemented with scan state tracking
  return () => {};
}

/**
 * Subscribe to Bluetooth state change events (system-wide on/off)
 */
export function onBluetoothStateChanged(
  callback: (event: { state: string; isEnabled: boolean }) => void
): () => void {
  bluetoothStateListeners.add(callback);

  return () => {
    bluetoothStateListeners.delete(callback);
  };
}

/**
 * Helper to get connection state description
 */
export function getConnectionStateDescription(status: BleConnectionStatus): string {
  switch (status) {
    case 'pending':
      return 'Connecting...';
    case 'stabilizing':
      return 'Stabilizing...';
    case 'stable':
      return 'Connected';
    case 'disconnecting':
      return 'Disconnecting...';
    case 'disconnected':
      return 'Disconnected';
    case 'reconnecting':
      return 'Reconnecting...';
    case 'error':
      return 'Error';
    default:
      return 'Unknown';
  }
}

/**
 * Helper to check if device is in a working state
 */
export function isDeviceStable(device: BleDevice): boolean {
  return device.status === 'stable';
}

/**
 * Helper to check if device is actively trying to connect
 */
export function isDeviceConnecting(device: BleDevice): boolean {
  return ['pending', 'stabilizing', 'reconnecting'].includes(device.status);
}
