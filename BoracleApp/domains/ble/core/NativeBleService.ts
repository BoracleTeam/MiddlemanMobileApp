/**
 * NativeBleService.ts
 *
 * TypeScript wrapper cho BLE Native Module (Android/iOS).
 * Kiến trúc: "Native nắm quyền, JS chỉ hiển thị"
 *
 * Android sử dụng:
 * - BleModule + BleForegroundService (Singleton)
 * - Intent-based communication
 * - Room Database cho persistence (Single Source of Truth) via BleDataRouter Y-Split
 *
 * Nordic Architecture Integration (Phase 1-3):
 * - PHASE 1: connect() truyền GATT config JSON → Native dùng BoracleBleManager
 * - PHASE 2: BoracleBleManager.onDataReceived() → BleCharacteristicRegistry.parse() → BleDataRouter.processObservation()
 * - PHASE 3: BleDataRouter Y-Split → Live UI (SharedFlow) + Room DB (Buffer 50 items/10s)
 *
 * Events:
 * - onBleStateChanged - Khi device state thay đổi
 * - onBleDataReceived - Khi có data từ device
 * - onBleDeviceDiscovered - Khi device được discovered
 * - onConnectionStatusChange - Khi connection status thay đổi (pending, stabilizing, stable, etc.)
 * - onBoracleBleData - Raw BLE data từ Nordic (for UI display only, DB handled by Native)
 */

import { NativeEventEmitter, Platform, AppState } from 'react-native';
import { getNativeModule, getDataModule } from '@/services/NativeModuleBridge';
import {
  GattRegistry,
  GattRegistryByService,
  normalizeUuid,
  type BoraclePayload,
  type BoracleMetricType,
  type CharacteristicRule,
  type ServiceRule,
  isIndicateMode,
  isNotifyMode,
  isReadMode,
  getPollingInterval,
} from '@/domains/ble/adapters/GattRegistry';
import {
  UUID,
  validateAndNormalizeBoraclePayload,
  makeRawStubPayload,
} from '@/domains/ble/adapters/gatt';
import { Buffer } from 'buffer';

/**
 * Normalize metric type string to uppercase with underscores.
 * Used for legacy batch data processing (onBleMetricsBatch).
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
  isRegistered: boolean; // Device is in persistent registry (saved to SQLite)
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

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 1: Nordic GATT Config Types & Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * DeviceGattConfig - JSON config truyền xuống Native cho BoracleBleManager
 * Match với Kotlin data class DeviceGattConfig trong BoracleBleManager.kt
 */
export interface DeviceGattConfig {
  deviceId: string;
  deviceName?: string;
  characteristics: CharacteristicConfig[];
}

/**
 * CharacteristicConfig - Cấu hình cho một GATT characteristic
 * Match với Kotlin data class CharacteristicConfig trong BoracleBleManager.kt
 */
export interface CharacteristicConfig {
  characteristicUUID: string;
  mode: CharacteristicMode;
  pollingIntervalMs?: number;
}

// Android Native Module Interface - dựa trên BleModule.kt
interface AndroidBleModule {
  // Service control
  startService(devices: any[]): Promise<boolean>;
  stopService(): Promise<boolean>;

  // Scanning
  startScan(options?: { duration?: number }): Promise<boolean>;
  stopScan(): Promise<boolean>;

  // Device management
  connect(macAddress: string, deviceName?: string): Promise<boolean>;
  connectDevice(macAddress: string, gattConfigJson: string | null): Promise<boolean>;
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

// PHASE 2: BoraclePayload listeners - new canonical event format
const boraclePayloadListeners = new Set<(payload: BoraclePayload) => void>();

// Live metric listeners - from BleDataRouter (individual metric keys: SYSTOLIC, DIASTOLIC, HEART_RATE, etc.)
const liveMetricReceivedListeners = new Set<(data: { deviceId: string; metricKey: string; value: number; unit: string; timestamp: number; rawRef?: string }) => void>();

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
  if (Platform.OS === 'android' && AndroidModule && (AndroidModule as any).addListener) {
    if (!eventEmitter) {
      eventEmitter = new NativeEventEmitter(AndroidModule as any);
    }
    return eventEmitter;
  }
  if (Platform.OS === 'ios' && IOSModule && (IOSModule as any).addListener) {
    if (!eventEmitter) {
      eventEmitter = new NativeEventEmitter(IOSModule as any);
    }
    return eventEmitter;
  }
  return null;
}

// Convert native device to BleDevice (for backward compatibility)
function toBleDevice(native: any): BleDevice {
  // Cache device name for later use in batch data events
  if (native.id && native.name) {
    deviceNameCache.set(native.id, native.name);
  }
  if (native.mac && native.name) {
    deviceNameCache.set(native.mac, native.name);
  }

  // Map status from Native
  let status: BleConnectionStatus = 'disconnected';
  if (native.status) {
    const statusStr = String(native.status).toLowerCase();
    switch (statusStr) {
      case 'pending': status = 'pending'; break;
      case 'stabilizing': status = 'stabilizing'; break;
      case 'stable': status = 'stable'; break;
      case 'disconnecting': status = 'disconnecting'; break;
      case 'disconnected': status = 'disconnected'; break;
      case 'reconnecting': status = 'reconnecting'; break;
      case 'error': status = 'error'; break;
      default:
        status = native.isConnected ? 'stable' : native.isConnecting ? 'pending' : 'disconnected';
    }
  }

  // Parse dynamic metrics from native (object format)
  const metrics: Record<string, number> = {};
  if (native.metrics && typeof native.metrics === 'object') {
    Object.assign(metrics, native.metrics);
  }

  return {
    id: native.id || native.mac || '',
    name: native.name || native.id || '',
    status,
    isEnabled: native.isEnabled ?? true,
    isRegistered: native.isRegistered ?? false,
    isConnected: native.isConnected ?? false,
    isConnecting: native.isConnecting ?? false,
    metrics,
    lastHeartRate: metrics['heart_rate'] ?? 0,
    lastBattery: metrics['battery'] ?? 0,
    lastSpo2: metrics['spo2'] ?? 0,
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

  // onBleStateChanged (backward compatibility)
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

  // onBleDeviceDiscovered (backward compatibility)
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
      isRegistered: true, // onConnectionStatusChange only fires for managed (registered) devices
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

  // ─────────────────────────────────────────────────────────────────────────────
  // PHASE 2: Nordic BoracleBleManager Event Handler
  // Handle raw BLE data events từ Nordic callback
  // ─────────────────────────────────────────────────────────────────────────────
  emitter.addListener('onBoracleBleData', async (data: {
    deviceId: string;
    uuid: string;
    value: number[];
    timestamp: number;
  }) => {
    console.log('[NativeBleService] === PHASE 2: Nordic BLE Data ===');
    console.log('[NativeBleService] onBoracleBleData:', {
      deviceId: data.deviceId,
      uuid: data.uuid,
      byteCount: data.value?.length || 0,
      timestamp: data.timestamp,
    });

    // Guard: validate data
    if (!data.value || data.value.length === 0) {
      console.warn('[NativeBleService] onBoracleBleData: empty value, skipping');
      return;
    }

    const deviceId = data.deviceId;
    const charUuid = data.uuid;
    const cachedName = deviceNameCache.get(deviceId) || deviceId;

    // Step 1: Convert byte array to base64 (native sends number[])
    const bytes = new Uint8Array(data.value);
    let base64Value: string;
    try {
      // Convert number[] to base64 string
      base64Value = Buffer.from(bytes).toString('base64');
      console.log('[NativeBleService] Decoded base64:', base64Value.substring(0, 50) + '...');
    } catch (e) {
      console.error('[NativeBleService] Failed to convert bytes to base64:', e);
      return;
    }

    // Step 2: Try to decode using GattRegistry
    // Find the service that contains this characteristic
    let decodedPayload: BoraclePayload | null = null;

    for (const [, serviceRule] of GattRegistryByService) {
      const matchingChar = serviceRule.characteristics.find(
        (c) => normalizeUuid(c.characteristicUUID) === normalizeUuid(charUuid)
      );

      if (matchingChar) {
        console.log(`[NativeBleService] Found matching char rule for ${charUuid} in service ${serviceRule.serviceUUID}`);

        const ctx = {
          deviceId,
          deviceName: cachedName,
          serviceUuid: serviceRule.serviceUUID,
          characteristicUuid: charUuid,
          sensorType: charUuid,
          vendorMetricKey: charUuid,
        };

        try {
          decodedPayload = matchingChar.decode(base64Value, ctx);

          if (decodedPayload) {
            console.log('[NativeBleService] Successfully decoded payload:', {
              metricType: decodedPayload.metric_type,
              value: decodedPayload.payload.value,
              unit: decodedPayload.unit,
            });

            // Step 3: Validate payload (Phase 3)
            const validation = validateAndNormalizeBoraclePayload(decodedPayload);
            if (validation.ok && validation.normalizedPayload) {
              decodedPayload = validation.normalizedPayload;
              console.log('[NativeBleService] Payload validated successfully');
            } else {
              console.warn('[NativeBleService] Payload validation issues:', validation.issues);
              // Still use the payload even with warnings
              if (!validation.normalizedPayload) {
                decodedPayload = null;
              } else {
                decodedPayload = validation.normalizedPayload;
              }
            }
          } else {
            console.warn('[NativeBleService] Decoder returned null for', charUuid);
          }
        } catch (e) {
          console.error('[NativeBleService] Decoder error:', e);
        }

        break; // Found matching characteristic, stop searching
      }
    }

    if (!decodedPayload) {
      console.warn(`[NativeBleService] No matching decoder for characteristic ${charUuid}, creating raw stub`);
      // Create raw stub payload using the helper function
      const ctx = {
        deviceId,
        deviceName: cachedName,
        serviceUuid: '',
        characteristicUuid: charUuid,
        sensorType: charUuid,
        vendorMetricKey: charUuid,
      };
      decodedPayload = makeRawStubPayload(
        ctx,
        'DEVICE_INFO',
        'Unknown characteristic - no decoder found',
        base64Value,
        { charUuid }
      ) as BoraclePayload;

      if (!decodedPayload) {
        console.error('[NativeBleService] makeRawStubPayload returned null, skipping');
        return;
      }
    }

    // Step 4: Emit to dataReceivedListeners (backward compatibility)
    const bleEvent: BleDataEvent = {
      deviceId,
      deviceName: cachedName,
      metricType: decodedPayload.metric_type,
      value: typeof decodedPayload.payload.value === 'number' ? decodedPayload.payload.value : 0,
      timestamp: decodedPayload.timestamp,
    };
    dataReceivedListeners.forEach(cb => cb(bleEvent));

    // Step 5: Also emit BoraclePayload for new consumers (Phase 2+)
    // This is the canonical payload format used throughout the Boracle system
    boraclePayloadListeners.forEach(cb => cb(decodedPayload));

    // NOTE: Room DB save is now handled by Native (BoracleBleManager → BleDataRouter)
    // No need to save again here to avoid duplicate inserts

    console.log('[NativeBleService] === PHASE 2: Nordic BLE Data END ===');
  });

  // Live Metric Update from BleDataRouter (individual metric keys: SYSTOLIC, DIASTOLIC, HEART_RATE, etc.)
  emitter.addListener('onLiveMetricUpdate', (data: {
    deviceId: string;
    metricKey: string;
    value: number;
    unit: string;
    timestamp: number;
    rawRef?: string;
  }) => {
    liveMetricReceivedListeners.forEach(cb => cb(data));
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

/**
 * Helper function to proactively fetch connected device state and notify listeners
 * Used after connect() to immediately update UI instead of waiting for async events
 * 
 * IMPORTANT: Validates that device is actually connected.
 * If native returns "success" but device remains disconnected, this indicates
 * a native layer issue (e.g., device not found, pairing required, or GATT error).
 * 
 * TROUBLESHOOTING GUIDE FOR "CRITICAL: Native reported connectDevice=true but device status is disconnected":
 * 
 * 1. VERIFY MAC ADDRESS:
 *    - Check if you're using the correct MAC address
 *    - Compare with discovered devices in scan results
 *    - Example: If scan shows "3C:CA:43:5C:5B:A6" but you connect to "C4:18:E9:8C:BE:BC", that's wrong
 *    
 * 2. CHECK DEVICE PAIRING:
 *    - Go to Android Settings → Bluetooth → Paired devices
 *    - Is "Galaxy S20+" (or your device) in the list?
 *    - If not, pair it first before trying to connect
 *    
 * 3. VERIFY DEVICE IS ON:
 *    - Is Bluetooth enabled on the target device?
 *    - Is the device in discovery mode?
 *    - Try moving device closer (range issue)
 *    
 * 4. CHECK ANDROID LOGCAT:
 *    - adb logcat | grep -E "BLE|ConnectGatt|GATT"
 *    - Look for GATT connection errors
 *    - Check if connection is being established but then immediately disconnected
 *    
 * 5. NATIVE CODE ISSUE:
 *    - connectDevice() might have a bug
 *    - Check if AndroidModule.connectDevice() is async and waiting properly
 *    - Verify GATT callback handling in native code
 */
async function proactiveFetchConnectedDeviceState(macAddress: string): Promise<void> {
  try {
    console.log('[NativeBleService] Proactively fetching state for', macAddress);
    
    if (Platform.OS === 'android' && AndroidModule) {
      const status = await AndroidModule.getServiceStatus();
      if (status && status.devices && Array.isArray(status.devices)) {
        const devices = status.devices.map(toBleDevice);
        console.log('[NativeBleService] Notifying listeners of state:', devices.map(d => `${d.id} (${d.status})`).join(', '));
        
        // Find the device we just tried to connect to
        const connectedDevice = devices.find(d => d.id === macAddress);
        
        if (connectedDevice) {
          // Check if connection actually succeeded
          const isReallyConnected = connectedDevice.status === 'stable' || 
                                   connectedDevice.status === 'stabilizing' || 
                                   connectedDevice.status === 'pending' ||
                                   connectedDevice.isConnected;
          
          if (!isReallyConnected) {
            // CRITICAL: Native reported success but device is not connected!
            console.warn('[NativeBleService] ⚠️ CRITICAL: Native reported connectDevice=true but device status is', connectedDevice.status);
            console.warn('[NativeBleService] Device:', {
              id: connectedDevice.id,
              status: connectedDevice.status,
              isConnected: connectedDevice.isConnected,
              isConnecting: connectedDevice.isConnecting,
            });
            console.warn('[NativeBleService] Possible causes:');
            console.warn('  1. Device not found (wrong MAC address)');
            console.warn('  2. Device not paired in Android settings');
            console.warn('  3. Device out of range or turned off');
            console.warn('  4. GATT connection timeout or error in native layer');
            console.warn('  5. Native BLE module has a bug in connectDevice()');
            console.warn('[NativeBleService] 👉 SEE TROUBLESHOOTING GUIDE IN NativeBleService.ts proactiveFetchConnectedDeviceState()');
          } else {
            console.log('[NativeBleService] ✅ Device connection confirmed:', connectedDevice.status);
          }
        } else {
          console.warn('[NativeBleService] Device not found in native state after connect:', macAddress);
          console.warn('[NativeBleService] Available devices:', devices.map(d => `${d.id} (${d.status})`).join(', '));
        }
        
        // Notify all listeners regardless - UI will show actual status
        stateChangeListeners.forEach(cb => cb(devices));
      }
    }
  } catch (e) {
    console.warn('[NativeBleService] Failed to fetch device state after connect:', e);
  }
}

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
  async startScan(options?: { duration?: number }): Promise<boolean> {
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
  /**
   * Connect to a BLE device.
   * Native layer auto-discovers services and enables notifications.
   * JS only passes device info - no GATT config needed.
   * 
   * FIX: After successful connection, proactively fetch state from native
   * to trigger UI update immediately, instead of waiting for async events.
   * Also validates that connection actually succeeded.
   */
  async connect(macAddress: string, deviceName?: string): Promise<boolean> {
    console.log('[NativeBleService] === Connect ===');
    console.log('[NativeBleService] connect:', macAddress, '| deviceName:', deviceName);

    // Cache device name for future use
    if (deviceName) {
      deviceNameCache.set(macAddress, deviceName);
    }

    if (Platform.OS === 'android' && AndroidModule) {
      try {
        // Pre-check: Verify device exists in current state
        const currentState = await this.getCurrentState();
        const deviceInState = currentState.find(d => d.id === macAddress);

        if (!deviceInState) {
          console.warn('[NativeBleService] ⚠️ Device not in current state:', macAddress);
          console.warn('[NativeBleService] Known devices:', currentState.map(d => d.id).join(', '));
        }

        // Re-enable device if it was disabled (from a previous disconnect).
        // Without this, the connect call times out because the disabled device
        // won't respond to GATT connection attempts.
        if (deviceInState && !deviceInState.isEnabled) {
          console.log('[NativeBleService] Device is disabled, re-enabling before connect...');
          await AndroidModule.enableDevice(macAddress);
          // Give native a moment to process the enable
          await new Promise(r => setTimeout(r, 200));
        } else if (!deviceInState) {
          // Device not in native state at all — add it first so native knows about it
          console.log('[NativeBleService] Device not in native state, adding device...');
          await AndroidModule.addDevice(macAddress, deviceName || macAddress);
          await new Promise(r => setTimeout(r, 200));
        }

        // Native handles auto-discovery - JS just passes null config
        console.log('[NativeBleService] Calling AndroidModule.connectDevice...');
        if (typeof AndroidModule.connectDevice === 'function') {
          // Timeout wrapper to prevent Promise from hanging forever
          const connectWithTimeout = Promise.race([
            AndroidModule.connectDevice(macAddress, null),
            new Promise<boolean>((_, reject) =>
              setTimeout(() => reject(new Error('connectDevice timeout after 10s')), 10_000)
            ),
          ]);
          const result = await connectWithTimeout;
          console.log('[NativeBleService] connectDevice result:', result);
          
          // FIX: After successful connection, proactively fetch state
          // Wait a bit for native to update internal state, then fetch
          if (result) {
            console.log('[NativeBleService] Connection successful, scheduling state fetch to update UI...');
            // Use setTimeout to defer state fetch, allowing this Promise to resolve first
            setTimeout(() => {
              proactiveFetchConnectedDeviceState(macAddress);
            }, 500); // Wait 500ms for native to stabilize state
          }
          
          return result;
        } else {
          console.warn('[NativeBleService] connectDevice not available');
          return false;
        }
      } catch (err) {
        console.warn('[NativeBleService] connect failed:', err);
        return false;
      }
    }

    console.warn('[NativeBleService] connect: AndroidModule not available!');
    console.warn('[NativeBleService] Platform.OS:', Platform.OS);
    console.warn('[NativeBleService] AndroidModule exists:', !!AndroidModule);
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

  // getAllDevicesFromDb - Removed, use DataModule.getAllDevices instead

  /**
   * Insert or update device in SQLite database (Android only) - uses DataModule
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
    try {
      const DataModule = getDataModule();
      return await DataModule.upsertDevice(deviceId, deviceType, manufacturer, name, mode, isEnabled);
    } catch (err) {
      console.warn('[NativeBleService] upsertDeviceToDb failed:', err);
      return false;
    }
  },

  /**
   * Delete device from SQLite database (Android only) - uses DataModule
   */
  async deleteDeviceFromDb(deviceId: string): Promise<boolean> {
    console.log('[NativeBleService] deleteDeviceFromDb:', deviceId);
    try {
      const DataModule = getDataModule();
      return await DataModule.deleteDevice(deviceId);
    } catch (err) {
      console.warn('[NativeBleService] deleteDeviceFromDb failed:', err);
      return false;
    }
  },

  /**
   * Update device enabled status in SQLite database (Android only) - uses DataModule
   */
  async setDeviceEnabledInDb(deviceId: string, enabled: boolean): Promise<boolean> {
    console.log('[NativeBleService] setDeviceEnabledInDb:', deviceId, enabled);
    try {
      const DataModule = getDataModule();
      return await DataModule.setDeviceEnabled(deviceId, enabled);
    } catch (err) {
      console.warn('[NativeBleService] setDeviceEnabledInDb failed:', err);
      return false;
    }
  },

  /**
   * Update device last connected timestamp in SQLite database (Android only) - uses DataModule
   */
  async updateLastConnectedInDb(deviceId: string, timestamp: number): Promise<boolean> {
    console.log('[NativeBleService] updateLastConnectedInDb:', deviceId, timestamp);
    try {
      const DataModule = getDataModule();
      return await DataModule.updateDeviceLastConnected(deviceId, timestamp);
    } catch (err) {
      console.warn('[NativeBleService] updateLastConnectedInDb failed:', err);
      return false;
    }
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
 * PHASE 2: Subscribe to BoraclePayload events
 *
 * Subscribe to decoded, validated BLE payload events from Nordic BoracleBleManager.
 * These payloads have been:
 * 1. Decoded from raw bytes using GattRegistry decoders
 * 2. Validated and normalized via validateAndNormalizeBoraclePayload()
 *
 * Use this for new code that needs the canonical BoraclePayload format.
 * Existing code can continue using onBleDataReceived for legacy BleDataEvent format.
 */
export function onBoraclePayload(
  callback: (payload: BoraclePayload) => void
): () => void {
  boraclePayloadListeners.add(callback);
  console.log('[NativeBleService] onBoraclePayload: subscribed, total listeners:', boraclePayloadListeners.size);

  return () => {
    boraclePayloadListeners.delete(callback);
    console.log('[NativeBleService] onBoraclePayload: unsubscribed, total listeners:', boraclePayloadListeners.size);
  };
}

/**
 * Subscribe to live metric events from BleDataRouter.
 * These are individual metric samples with specific keys (SYSTOLIC, DIASTOLIC, HEART_RATE, etc.)
 * emitted immediately as they arrive from BLE, before normalization.
 */
export function onLiveMetricReceived(
  callback: (data: { deviceId: string; metricKey: string; value: number; unit: string; timestamp: number; rawRef?: string }) => void
): () => void {
  liveMetricReceivedListeners.add(callback);

  return () => {
    liveMetricReceivedListeners.delete(callback);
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
