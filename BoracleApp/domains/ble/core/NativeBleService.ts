/**
 * NativeBleService.ts
 *
 * Universal interface cho BLE trên cả Android và iOS.
 * Native quản lý scan/connect/reconnect, JS chỉ gọi commands và hiển thị state.
 *
 * Interface:
 * - addDevice(deviceId, name) → thêm device để monitor
 * - removeDevice(deviceId) → xóa device khỏi monitor
 * - getDevices() → lấy danh sách devices và state
 * - onDeviceStateChanged → callback khi state thay đổi
 */

import { NativeModules, NativeEventEmitter, Platform } from 'react-native';

export interface BleDevice {
  id: string;
  name: string;
  connectionState: 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED';
  enabled: boolean;
  rssi?: number;
  lastSeen?: number;
}

export interface NativeBleServiceInterface {
  // Add device để monitor
  addDevice(deviceId: string, deviceName: string): Promise<boolean>;

  // Remove device khỏi monitor
  removeDevice(deviceId: string): Promise<boolean>;

  // Get all devices và states
  getDevices(): Promise<BleDevice[]>;

  // Enable/disable device (tạm dừng monitor)
  enableDevice(deviceId: string, enabled: boolean): Promise<boolean>;

  // Kiểm tra service có đang chạy không
  isRunning(): Promise<boolean>;

  // Discovery - scan for nearby devices
  startScan(): Promise<void>;
  stopScan(): Promise<void>;
}

// Android Native Module
interface AndroidNativeBleModule {
  addDevice(deviceId: string, deviceName: string): Promise<boolean>;
  removeDevice(deviceId: string): Promise<boolean>;
  getDevices(): Promise<AndroidBleDevice[]>;
  enableDevice(deviceId: string, enabled: boolean): Promise<boolean>;
  isRunning(): Promise<boolean>;
  startDiscovery?(): Promise<boolean>;
  stopDiscovery?(): Promise<boolean>;
}

interface AndroidBleDevice {
  id: string;
  name: string;
  connectionState: string;
  enabled: boolean;
}

// iOS Native Module
interface IOSNativeBleModule {
  addDevice(deviceId: string, deviceName: string): Promise<boolean>;
  removeDevice(deviceId: string): Promise<boolean>;
  getDevices(): Promise<IOSBleDevice[]>;
  enableDevice(deviceId: string, enabled: boolean): Promise<boolean>;
  isRunning(): Promise<boolean>;
}

interface IOSBleDevice {
  id: string;
  name: string;
  connectionState: string;
  enabled: boolean;
}

// Native Modules
const AndroidModule = NativeModules.BleServiceModule as AndroidNativeBleModule | undefined;
const IOSModule = NativeModules.NativeBleService as IOSNativeBleModule | undefined;

// Event emitter
let eventEmitter: NativeEventEmitter | null = null;
const stateChangeListeners = new Set<(devices: BleDevice[]) => void>();
const connectionFailedListeners = new Set<(data: {
  deviceId: string;
  deviceName: string;
  retryCount: number;
  maxRetries: number;
}) => void>();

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
function toBleDevice(native: AndroidBleDevice | IOSBleDevice): BleDevice {
  return {
    id: native.id,
    name: native.name,
    connectionState: native.connectionState as BleDevice['connectionState'],
    enabled: native.enabled,
    rssi: (native as any).rssi,
  };
}

/**
 * NativeBleService - Universal BLE Service
 *
 * Sử dụng:
 * ```typescript
 * import { NativeBleService } from './NativeBleService';
 *
 * // Subscribe to state changes
 * NativeBleService.onStateChanged((devices) => {
 *   console.log('Devices:', devices);
 * });
 *
 * // Add device để monitor
 * await NativeBleService.addDevice('XX:XX:XX:XX:XX:XX', 'My Device');
 *
 * // Get all devices
 * const devices = await NativeBleService.getDevices();
 *
 * // Remove device
 * await NativeBleService.removeDevice('XX:XX:XX:XX:XX:XX');
 * ```
 */
export const NativeBleService: NativeBleServiceInterface = {
  /**
   * Add device để Native monitor
   */
  async addDevice(deviceId: string, deviceName: string): Promise<boolean> {
    console.log('[NativeBleService] addDevice:', deviceId, deviceName);
    console.log('[NativeBleService] AndroidModule:', !!AndroidModule);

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

    console.warn('[NativeBleService] addDevice: no native module available');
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

    console.warn('[NativeBleService] removeDevice: no native module available');
    return false;
  },

  /**
   * Get all devices từ Native
   */
  async getDevices(): Promise<BleDevice[]> {
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        const devices = await AndroidModule.getDevices();
        return devices.map(toBleDevice);
      } catch (err) {
        console.warn('[NativeBleService] getDevices failed:', err);
        return [];
      }
    }

    if (Platform.OS === 'ios' && IOSModule) {
      try {
        const devices = await IOSModule.getDevices();
        return devices.map(toBleDevice);
      } catch (err) {
        console.warn('[NativeBleService] getDevices failed:', err);
        return [];
      }
    }

    console.warn('[NativeBleService] getDevices: no native module available');
    return [];
  },

  /**
   * Enable/disable device monitoring
   */
  async enableDevice(deviceId: string, enabled: boolean): Promise<boolean> {
    console.log('[NativeBleService] enableDevice:', deviceId, enabled);

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        return await AndroidModule.enableDevice(deviceId, enabled);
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

    console.warn('[NativeBleService] enableDevice: no native module available');
    return false;
  },

  /**
   * Check if service is running
   */
  async isRunning(): Promise<boolean> {
    if (Platform.OS === 'android' && AndroidModule) {
      try {
        return await AndroidModule.isRunning();
      } catch (err) {
        console.warn('[NativeBleService] isRunning failed:', err);
        return false;
      }
    }

    if (Platform.OS === 'ios' && IOSModule) {
      try {
        return await IOSModule.isRunning();
      } catch (err) {
        console.warn('[NativeBleService] isRunning failed:', err);
        return false;
      }
    }

    return false;
  },

  /**
   * Start BLE discovery scan
   */
  async startScan(): Promise<void> {
    console.log('[NativeBleService] startScan');

    if (Platform.OS === 'android' && AndroidModule?.startDiscovery) {
      try {
        await AndroidModule.startDiscovery();
      } catch (err) {
        console.warn('[NativeBleService] startScan failed:', err);
      }
      return;
    }

    console.warn('[NativeBleService] startScan: not available on this platform');
  },

  /**
   * Stop BLE discovery scan
   */
  async stopScan(): Promise<void> {
    console.log('[NativeBleService] stopScan');

    if (Platform.OS === 'android' && AndroidModule?.stopDiscovery) {
      try {
        await AndroidModule.stopDiscovery();
      } catch (err) {
        console.warn('[NativeBleService] stopScan failed:', err);
      }
      return;
    }

    console.warn('[NativeBleService] stopScan: not available on this platform');
  },
};

/**
 * Subscribe to device state changes
 * Gọi callback mỗi khi có device connect/disconnect
 *
 * @param callback - function được gọi khi state thay đổi
 * @returns unsubscribe function
 */
export function onBleStateChanged(
  callback: (devices: BleDevice[]) => void
): () => void {
  stateChangeListeners.add(callback);

  // Setup listener nếu chưa có
  const emitter = getEventEmitter();
  if (emitter) {
    emitter.addListener('onBleDeviceStateChanged', (event: any) => {
      console.log('[NativeBleService] State changed event:', event);

      // Parse event thành BleDevice[]
      const devices: BleDevice[] = [];
      if (Array.isArray(event.devices)) {
        event.devices.forEach((d: any) => {
          devices.push({
            id: d.id,
            name: d.name || d.id,
            connectionState: d.connectionState || 'DISCONNECTED',
            enabled: d.enabled !== false,
          });
        });
      } else if (event.deviceId) {
        // Single device update
        devices.push({
          id: event.deviceId,
          name: event.deviceName || event.deviceId,
          connectionState: event.state || 'DISCONNECTED',
          enabled: event.enabled !== false,
        });
      }

      // Notify all listeners
      stateChangeListeners.forEach(cb => cb(devices));
    });
  }

  // Return unsubscribe
  return () => {
    stateChangeListeners.delete(callback);
  };
}

/**
 * Subscribe to BLE data (heart rate, battery, etc.)
 * @param callback - function được gọi khi có data mới
 */
export function onBleDataReceived(
  callback: (data: {
    deviceId: string;
    deviceName: string;
    metricType: string;
    value: number;
    timestamp: number;
  }) => void
): () => void {
  const emitter = getEventEmitter();
  if (!emitter) return () => {};

  const subscription = emitter.addListener('onBleDataReceived', (event: any) => {
    callback({
      deviceId: event.deviceId,
      deviceName: event.deviceName || event.deviceId,
      metricType: event.metricType || 'unknown',
      value: event.value,
      timestamp: event.timestamp || Date.now(),
    });
  });

  return () => subscription.remove();
}

// Discovery listeners
const discoveryListeners = new Set<(device: { id: string; name: string; rssi: number }) => void>();

/**
 * Subscribe to BLE discovery events.
 * Called when a new BLE device is discovered during scan.
 */
export function onBleDeviceDiscovered(
  callback: (device: { id: string; name: string; rssi: number }) => void
): () => void {
  discoveryListeners.add(callback);

  const emitter = getEventEmitter();
  if (emitter) {
    emitter.addListener('onBleDeviceDiscovered', (event: any) => {
      const device = {
        id: event.deviceId,
        name: event.deviceName || event.deviceId,
        rssi: event.rssi ?? -100,
      };
      discoveryListeners.forEach(cb => cb(device));
    });
  }

  return () => discoveryListeners.delete(callback);
}

/**
 * Subscribe to BLE connection failed events.
 * Called when a device fails to connect after multiple retries.
 */
export function onBleConnectionFailed(
  callback: (data: {
    deviceId: string;
    deviceName: string;
    retryCount: number;
    maxRetries: number;
  }) => void
): () => void {
  connectionFailedListeners.add(callback);

  const emitter = getEventEmitter();
  if (emitter) {
    emitter.addListener('onBleConnectionFailed', (event: any) => {
      const data = {
        deviceId: event.deviceId,
        deviceName: event.deviceName || event.deviceId,
        retryCount: event.retryCount || 0,
        maxRetries: event.maxRetries || 3,
      };
      console.log('[NativeBleService] Connection failed event:', data);
      connectionFailedListeners.forEach(cb => cb(data));
    });
  }

  return () => connectionFailedListeners.delete(callback);
}
