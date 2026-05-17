/**
 * NativeBleService.ts
 *
 * TypeScript wrapper cho BLE Native Module (Android/iOS).
 * Kiến trúc: "Native nắm quyền, JS chỉ hiển thị"
 *
 * Android sử dụng:
 * - BleModule + BleForegroundService (Singleton)
 * - Intent-based communication
 * - Room Database cho persistence (Single Source of Truth)
 *
 * Events:
 * - onBleStateChanged - Khi device state thay đổi
 * - onBleDataReceived - Khi có data từ device
 * - onBleDeviceDiscovered - Khi device được discovered
 * - onConnectionStatusChange - Khi connection status thay đổi (pending, stabilizing, stable, etc.)
 */

import { NativeEventEmitter, Platform, AppState } from 'react-native';
import { getNativeModule } from '@/services/NativeModuleBridge';

/**
 * Normalize metric type to uppercase with underscores
 */
function normalizeMetricType(type: string): string {
  const typeMap: Record<string, string> = {
    'heart_rate': 'HEART_RATE',
    'heartrate': 'HEART_RATE',
    'spo2': 'SPO2',
    'spO2': 'SPO2',
    'temperature': 'TEMPERATURE',
    'body_temperature': 'TEMPERATURE',
    'blood_pressure': 'BLOOD_PRESSURE',
    'bloodpressure': 'BLOOD_PRESSURE',
    'step_count': 'STEP_COUNT',
    'steps': 'STEP_COUNT',
    'stepcount': 'STEP_COUNT',
    'blood_glucose': 'BLOOD_GLUCOSE',
    'glucose': 'BLOOD_GLUCOSE',
  };
  return typeMap[type.toLowerCase()] || type.toUpperCase();
}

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

  // Dynamic metrics map - supports any metric type
  // Key: metric type (e.g., "heart_rate", "spo2", "temperature")
  // Value: last known value
  metrics: Record<string, number>;

  // Legacy individual fields for backward compatibility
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

  // Device persistence (SQLite via Room) - TurboModule: returns Promise directly
  upsertDevice(
    deviceId: string,
    deviceType: string,
    manufacturer: string,
    name: string,
    mode: string,
    isEnabled: boolean
  ): Promise<boolean>;
  deleteDevice(deviceId: string): Promise<boolean>;
  setDeviceEnabled(deviceId: string, enabled: boolean): Promise<boolean>;
  updateDeviceLastConnected(deviceId: string, timestamp: number): Promise<boolean>;

  // Device query
  getAllDevices(): Promise<any[]>;

  // Payload persistence (native Room) - using health_observations table
  upsertPayloads(payloadsJson: string): Promise<number>;
  getUnsyncedObservations(limit: number): Promise<any[]>;
  markObservationsSynced(idsJson: string): Promise<number>;
  getUnsyncedObservationCount(): Promise<number>;
  deleteObservationsByDevice(deviceId: string): Promise<boolean>;
  getTodayLatestObservations(): Promise<any[]>;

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

// Native Modules - Using lazy accessor to avoid Metro bundler freeze issues
const AndroidModule = getNativeModule<AndroidBleModule>('BleModule');
const IOSModule = getNativeModule<IOSBleModule>('NativeBleService');

// Event emitter
let eventEmitter: NativeEventEmitter | null = null;
const stateChangeListeners = new Set<(devices: BleDevice[]) => void>();
const batchDataReceivedListeners = new Set<(batch: { mac: string; types: string[]; values: number[]; count: number; timestamp: number }) => void>();
// Legacy: Keep dataReceivedListeners for backward compatibility with existing code
const dataReceivedListeners = new Set<(data: BleDataEvent) => void>();
const deviceDiscoveredListeners = new Set<(device: { id: string; name: string; rssi?: number }) => void>();
const connectionStatusListeners = new Set<(event: BleConnectionStatusEvent) => void>();
const bluetoothStateListeners = new Set<(event: { state: string; isEnabled: boolean }) => void>();

// Cache device names by MAC address
const deviceNameCache = new Map<string, string>();

/**
 * Update device name cache from loaded devices
 */
export function updateDeviceNameCache(devices: Array<{ id: string; name: string }>): void {
  for (const device of devices) {
    if (device.id && device.name) {
      deviceNameCache.set(device.id, device.name);
    }
  }
}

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
  // Cache device name for later use in batch data events
  if (native.id && native.name) {
    deviceNameCache.set(native.id, native.name);
  }
  if (native.mac && native.name) {
    deviceNameCache.set(native.mac, native.name);
  }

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

  // Debug logging
  console.log('[NativeBleService] toBleDevice - native.metrics:', native.metrics, 'native.lastHeartRate:', native.lastHeartRate);

  // Parse dynamic metrics - support both string format and pre-parsed object
  const metrics: Record<string, number> = {};

  if (native.metrics) {
    if (typeof native.metrics === 'string') {
      // Parse JSON string format: "heart_rate:84,spo2:98,battery:75"
      native.metrics.split(',').forEach((pair: string) => {
        const [key, value] = pair.split(':');
        if (key && value) {
          metrics[key.trim()] = parseFloat(value);
        }
      });
    } else if (typeof native.metrics === 'object') {
      // Already parsed by React Native bridge - use directly
      Object.assign(metrics, native.metrics);
    }
  }

  // Fallback: try legacy individual fields if metrics object is empty
  if (Object.keys(metrics).length === 0) {
    console.log('[NativeBleService] Metrics empty, trying legacy fields:', { lastHeartRate: native.lastHeartRate, lastSpo2: native.lastSpo2, lastBattery: native.lastBattery });
    if (native.lastHeartRate > 0) metrics['heart_rate'] = native.lastHeartRate;
    if (native.lastSpo2 > 0) metrics['spo2'] = native.lastSpo2;
    if (native.lastBattery > 0) metrics['battery'] = native.lastBattery;
  }

  console.log('[NativeBleService] Final metrics:', metrics);

  return {
    id: native.id || native.mac || '',
    name: native.name || native.id || '',
    status: status,
    isEnabled: native.isEnabled ?? true,
    isConnected: native.isConnected ?? false,
    isConnecting: native.isConnecting ?? false,
    metrics: metrics,
    // Legacy individual fields
    lastHeartRate: metrics['heart_rate'] ?? native.lastHeartRate ?? 0,
    lastBattery: metrics['battery'] ?? native.lastBattery ?? 0,
    lastSpo2: metrics['spo2'] ?? native.lastSpo2 ?? 0,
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

  // Handle batch data from native buffer
  emitter.addListener('onBleBatchDataReceived', (data: any) => {
    const batch = {
      mac: data.mac,
      types: data.types || [],
      values: data.values || [],
      count: data.count || 0,
      timestamp: data.timestamp || Date.now(),
    };

    console.log('[NativeBleService] Batch data received:', batch.count, 'items from', batch.mac);

    // Notify batch listeners for efficient processing
    batchDataReceivedListeners.forEach(cb => cb(batch));

    // Also emit individual events for backward compatibility with existing listeners
    // Use cached device name if available
    const cachedName = deviceNameCache.get(batch.mac) || '';
    for (let i = 0; i < batch.types.length; i++) {
      const event: BleDataEvent = {
        deviceId: batch.mac,
        deviceName: cachedName,
        metricType: batch.types[i],
        value: batch.values[i],
        timestamp: batch.timestamp,
      };
      dataReceivedListeners.forEach(cb => cb(event));
    }
  });

  // Handle metrics batch from native - insert directly into native Room DB
  emitter.addListener('onBleMetricsBatch', async (data: any) => {
    const count = data.count || 0;
    const deviceIds = data.deviceIds || [];
    const types = data.types || [];
    const values = data.values || [];
    const units = data.units || [];
    const timestamps = data.timestamps || [];

    if (count === 0) return;

    console.log('[NativeBleService] Metrics batch for native insertion:', count, 'items');

    // Build payloads for native Room DB
    const payloads = [];
    for (let i = 0; i < count; i++) {
      // Use cached device name if available
      const cachedName = deviceNameCache.get(deviceIds[i]) || deviceIds[i];
      payloads.push({
        deviceId: deviceIds[i],
        deviceName: cachedName,
        metricType: normalizeMetricType(types[i]),
        value: values[i],
        unit: units[i] || '',
        timestamp: timestamps[i],
      });
    }

    // Insert into native Room DB
    try {
      const payloadsJson = JSON.stringify(payloads);
      const inserted = await AndroidModule?.upsertPayloads(payloadsJson);
      console.log('[NativeBleService] Inserted', inserted, 'payloads into native DB');
    } catch (e) {
      console.error('[NativeBleService] Failed to insert payloads:', e);
    }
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
    const deviceId = device.address || device.mac || device.id;
    const deviceName = device.name || '';

    // Cache device name
    if (deviceId && deviceName) {
      deviceNameCache.set(deviceId, deviceName);
    }

    const normalizedDevice = {
      id: deviceId,
      name: deviceName,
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
      metrics: {},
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

    // Cache device name before connecting
    if (deviceName) {
      deviceNameCache.set(macAddress, deviceName);
    }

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

    // Cache device name
    if (deviceId && deviceName) {
      deviceNameCache.set(deviceId, deviceName);
    }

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

  /**
   * Get all devices from SQLite database (Android only)
   */
  async getAllDevicesFromDb(): Promise<any[]> {
    console.log('[NativeBleService] getAllDevicesFromDb called');
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        const devices = await AndroidModule.getAllDevices();
        console.log('[NativeBleService] getAllDevicesFromDb result:', devices);
        return devices || [];
      } catch (err) {
        console.warn('[NativeBleService] getAllDevicesFromDb failed:', err);
        return [];
      }
    }
    return [];
  },

  /**
   * Insert or update device in SQLite database (Android only)
   */
  async upsertDeviceToDb(
    deviceId: string,
    deviceType: string,
    manufacturer: string,
    name: string,
    mode: string,
    isEnabled: boolean
  ): Promise<boolean> {
    console.log('[NativeBleService] upsertDeviceToDb:', deviceId, name, mode);
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        // TurboModule: direct Promise return
        return await AndroidModule.upsertDevice(deviceId, deviceType, manufacturer, name, mode, isEnabled);
      } catch (err) {
        console.warn('[NativeBleService] upsertDeviceToDb failed:', err);
        return false;
      }
    }
    return false;
  },

  /**
   * Delete device from SQLite database (Android only)
   */
  async deleteDeviceFromDb(deviceId: string): Promise<boolean> {
    console.log('[NativeBleService] deleteDeviceFromDb:', deviceId);
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        // TurboModule: direct Promise return
        return await AndroidModule.deleteDevice(deviceId);
      } catch (err) {
        console.warn('[NativeBleService] deleteDeviceFromDb failed:', err);
        return false;
      }
    }
    return false;
  },

  /**
   * Update device enabled status in SQLite database (Android only)
   */
  async setDeviceEnabledInDb(deviceId: string, enabled: boolean): Promise<boolean> {
    console.log('[NativeBleService] setDeviceEnabledInDb:', deviceId, enabled);
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        // TurboModule: direct Promise return
        return await AndroidModule.setDeviceEnabled(deviceId, enabled);
      } catch (err) {
        console.warn('[NativeBleService] setDeviceEnabledInDb failed:', err);
        return false;
      }
    }
    return false;
  },

  /**
   * Update device last connected timestamp in SQLite database (Android only)
   */
  async updateLastConnectedInDb(deviceId: string, timestamp: number): Promise<boolean> {
    console.log('[NativeBleService] updateLastConnectedInDb:', deviceId, timestamp);
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        // TurboModule: direct Promise return
        return await AndroidModule.updateDeviceLastConnected(deviceId, timestamp);
      } catch (err) {
        console.warn('[NativeBleService] updateLastConnectedInDb failed:', err);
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
 * Subscribe to BLE batch data events (efficient processing from native buffer)
 */
export function onBleBatchDataReceived(
  callback: (batch: { mac: string; types: string[]; values: number[]; count: number; timestamp: number }) => void
): () => void {
  batchDataReceivedListeners.add(callback);

  return () => {
    batchDataReceivedListeners.delete(callback);
  };
}

/**
 * Subscribe to BLE data received events (legacy - for backward compatibility)
 * Note: Prefer using onBleBatchDataReceived for better performance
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
