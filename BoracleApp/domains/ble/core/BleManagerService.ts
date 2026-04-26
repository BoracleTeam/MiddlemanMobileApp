import { PermissionsAndroid, Platform } from 'react-native';

// Guard BLE import - only load on native platforms
let BleManager: any = null;
let BleManagerAvailable = false;

if (Platform.OS === 'ios' || Platform.OS === 'android') {
  try {
    const ble = require('react-native-ble-plx');
    BleManager = ble.BleManager;
    BleManagerAvailable = true;
  } catch (error) {
    console.warn('[BLE] BLE Manager not available', error);
  }
}

export type Device = any;
export type State = string;

export class BleManagerService {
  private manager: any = null;
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private scanFallbackTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (BleManagerAvailable && BleManager) {
      try {
        this.manager = new BleManager();
      } catch (error) {
        console.warn('[BLE] Failed to initialize BleManager', error);
      }
    } else {
      console.log('[BLE] BleManager not available (Expo Go?), using stub');
    }
  }

  private formatBleError(error: unknown): string {
    if (!error) return 'Unknown BLE error';
    if (typeof error === 'string') return error;
    if (error instanceof Error) return error.message;

    const maybe = error as {
      message?: string;
      reason?: string;
      errorCode?: number;
      attErrorCode?: number;
      iosErrorCode?: number;
      androidErrorCode?: number;
    };

    const parts: string[] = [];
    if (typeof maybe.message === 'string' && maybe.message.length > 0) parts.push(maybe.message);
    if (typeof maybe.reason === 'string' && maybe.reason.length > 0) parts.push(`reason=${maybe.reason}`);
    if (typeof maybe.errorCode === 'number') parts.push(`errorCode=${maybe.errorCode}`);
    if (typeof maybe.attErrorCode === 'number') parts.push(`attErrorCode=${maybe.attErrorCode}`);
    if (typeof maybe.iosErrorCode === 'number') parts.push(`iosErrorCode=${maybe.iosErrorCode}`);
    if (typeof maybe.androidErrorCode === 'number') parts.push(`androidErrorCode=${maybe.androidErrorCode}`);

    if (parts.length > 0) return parts.join(' | ');
    return String(error);
  }

  onStateChange(listener: (state: State) => void, emitCurrentState = true) {
    return this.manager.onStateChange(listener, emitCurrentState);
  }

  async getState() {
    return this.manager.state();
  }

  /** Best-effort permission check (Android). iOS handled by Info.plist prompts. */
  async ensurePermissions() {
    if (Platform.OS !== 'android') return true;
    try {
      const scan = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN);
      const connect = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
      return scan === 'granted' && connect === 'granted';
    } catch {
      return false;
    }
  }

  /**
   * FLOW 1: DISCOVERY
   * Scan with standard GATT UUID filters to reduce noisy devices.
   */
  async startScan(options: {
    durationMs?: number;
    serviceUUIDFilters?: string[];
    onDevice: (device: Device) => void;
    onScanModeChange?: (mode: 'filtered' | 'broad') => void;
    onDone?: () => void;
    onError?: (err: Error | string) => void;
  }) {
    const { onDevice, onDone, onError, onScanModeChange, durationMs = 15000, serviceUUIDFilters = [] } = options;

    try {
      const ok = await this.ensurePermissions();
      if (!ok) {
        onError?.('Bluetooth permission denied');
        return;
      }

      const bleState = await this.getState();
      if (bleState !== 'PoweredOn') {
        onError?.(`Bluetooth chưa sẵn sàng (${bleState}). Hãy bật Bluetooth và cấp quyền cho app.`);
        return;
      }

      this.stopScan();
      let discoveredCount = 0;

      this.scanTimer = setTimeout(() => {
        this.stopScan();
        onDone?.();
      }, durationMs);

      const runScan = (filters: string[] | null, mode: 'filtered' | 'broad') => {
        onScanModeChange?.(mode);
        this.manager.startDeviceScan(filters, null, (error, device) => {
          if (error) {
            this.stopScan();
            onError?.(this.formatBleError(error));
            return;
          }
          if (!device) return;
          discoveredCount += 1;
          try {
            onDevice(device);
          } catch (e) {
            this.stopScan();
            onError?.(this.formatBleError(e));
          }
        });
      };

      const filter = serviceUUIDFilters.length > 0 ? serviceUUIDFilters : null;
      runScan(filter, filter ? 'filtered' : 'broad');

      // Some devices (including certain firmware states) may not advertise expected service UUIDs.
      // Fall back to broad scan so iPad still discovers the peripheral.
      if (filter) {
        this.scanFallbackTimer = setTimeout(() => {
          if (discoveredCount > 0) return;
          try {
            this.manager.stopDeviceScan();
            runScan(null, 'broad');
          } catch (e) {
            this.stopScan();
            onError?.(this.formatBleError(e));
          }
        }, Math.min(6000, Math.max(2500, durationMs - 2500)));
      }
    } catch (e) {
      this.stopScan();
      onError?.(this.formatBleError(e));
    }
  }

  stopScan() {
    if (this.scanTimer) {
      clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
    if (this.scanFallbackTimer) {
      clearTimeout(this.scanFallbackTimer);
      this.scanFallbackTimer = null;
    }
    try {
      this.manager.stopDeviceScan();
    } catch {
      // ignore native stop-scan race conditions
    }
  }

  /**
   * FLOW 2: CONNECTION & MAPPING
   * stop scan -> connect -> discover services/characteristics
   */
  async connectAndDiscover(deviceId: string, timeoutMs = 20000) {
    this.stopScan();
    const bleState = await this.getState();
    if (bleState !== 'PoweredOn') {
      throw new Error(`Bluetooth chưa sẵn sàng (${bleState})`);
    }
    const device = await this.manager.connectToDevice(deviceId, { timeout: timeoutMs });
    await device.discoverAllServicesAndCharacteristics();
    return device;
  }

  /** FLOW 4 prep: disconnect subscription */
  onDeviceDisconnected(
    deviceId: string,
    listener: (error: unknown, device: Device | null) => void
  ) {
    return this.manager.onDeviceDisconnected(deviceId, listener);
  }

  async autoReconnect(deviceId: string, options?: { scanMs?: number; serviceUUIDFilters?: string[] }) {
    const scanMs = options?.scanMs ?? 10000;
    const serviceUUIDFilters = options?.serviceUUIDFilters ?? [];
    return new Promise<Device>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.stopScan();
        reject(new Error('autoReconnect timeout'));
      }, scanMs);

      this.manager.startDeviceScan(serviceUUIDFilters.length ? serviceUUIDFilters : null, null, async (error, device) => {
        if (done) return;
        if (error) {
          done = true;
          clearTimeout(timer);
          this.stopScan();
          reject(error);
          return;
        }
        if (!device || device.id !== deviceId) return;
        try {
          done = true;
          clearTimeout(timer);
          this.stopScan();
          const connected = await this.connectAndDiscover(deviceId, 20000);
          resolve(connected);
        } catch (e) {
          reject(e);
        }
      });
    });
  }

  async disconnect(deviceId: string) {
    return this.manager.cancelDeviceConnection(deviceId);
  }

  destroy() {
    this.stopScan();
    this.manager.destroy();
  }
}
