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
  private destroyed = false;

  /** Devices that should NOT be auto-reconnected (e.g., after user deletes them). */
  private blockedDeviceIds = new Set<string>();

  private getManager(): InstanceType<typeof BleManager> | null {
    return this.destroyed ? null : this.manager;
  }

  private isDestroyed(): boolean {
    return this.destroyed;
  }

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
    const m = this.getManager();
    if (!m) return { remove: () => {} };
    return m.onStateChange(listener, emitCurrentState);
  }

  async getState() {
    const m = this.getManager();
    if (!m) return 'Unknown';
    try {
      return await m.state();
    } catch {
      return 'Unknown';
    }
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
    if (this.isDestroyed()) {
      options.onError?.('BLE manager is no longer available');
      return;
    }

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
        if (this.isDestroyed()) return;
        this.stopScan();
        onDone?.();
      }, durationMs);

      const runScan = (filters: string[] | null, mode: 'filtered' | 'broad') => {
        if (this.isDestroyed()) return;
        onScanModeChange?.(mode);
        this.manager.startDeviceScan(filters, null, (error: any, device: Device | null) => {
          if (this.isDestroyed()) return;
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
          if (this.isDestroyed() || discoveredCount > 0) return;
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
    if (this.destroyed) return;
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
    if (this.isDestroyed()) throw new Error('BLE manager is no longer available');
    this.stopScan();
    const bleState = await this.getState();
    if (bleState !== 'PoweredOn') {
      throw new Error(`Bluetooth chưa sẵn sàng (${bleState})`);
    }
    const m = this.getManager();
    if (!m) throw new Error('BLE manager is no longer available');
    const device = await m.connectToDevice(deviceId, { timeout: timeoutMs });
    await device.discoverAllServicesAndCharacteristics();
    return device;
  }

  /**
   * Read a specific GATT characteristic from a connected device.
   * Used to extract hardware identity (e.g. Serial Number 0x2A25).
   */
  async readCharacteristic(
    device: Device,
    serviceUUID: string,
    characteristicUUID: string
  ): Promise<string | null> {
    try {
      const chars = await device.characteristicsForService(serviceUUID);
      const char = chars.find((c: any) => c.uuid.toLowerCase() === characteristicUUID.toLowerCase());
      if (!char) return null;
      const result = await char.read();
      return result.value ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Read a GATT characteristic by device ID (looks up the connected Device object internally).
   * Returns decoded UTF-8 string value, or null on failure.
   */
  async readCharacteristicById(
    deviceId: string,
    serviceUUID: string,
    characteristicUUID: string
  ): Promise<string | null> {
    try {
      const m = this.getManager();
      if (!m) return null;
      const devices = await (m as any).devicesByIdentifiers([deviceId]);
      const device = devices?.[0];
      if (!device) return null;
      return this.readCharacteristic(device, serviceUUID, characteristicUUID);
    } catch {
      return null;
    }
  }

  /** FLOW 4 prep: disconnect subscription */
  onDeviceDisconnected(
    deviceId: string,
    listener: (error: unknown, device: Device | null) => void
  ) {
    const m = this.getManager();
    if (!m) return { remove: () => {} };
    return m.onDeviceDisconnected(deviceId, listener);
  }

  async autoReconnect(deviceId: string, options?: { scanMs?: number; serviceUUIDFilters?: string[] }) {
    if (this.blockedDeviceIds.has(deviceId)) {
      return Promise.reject(new Error('Device is blocked from auto-reconnect'));
    }
    if (this.isDestroyed()) {
      return Promise.reject(new Error('BLE manager is no longer available'));
    }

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

      const m = this.getManager();
      if (!m) {
        done = true;
        clearTimeout(timer);
        reject(new Error('BLE manager is no longer available'));
        return;
      }

      m.startDeviceScan(serviceUUIDFilters.length ? serviceUUIDFilters : null, null, async (error: any, device: Device | null) => {
        if (done || this.isDestroyed()) return;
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
    if (this.isDestroyed()) return;
    return this.manager.cancelDeviceConnection(deviceId);
  }

  /**
   * Block a device from auto-reconnect attempts.
   * Call this when user intentionally removes a device.
   */
  blockDevice(deviceId: string): void {
    this.blockedDeviceIds.add(deviceId);
  }

  /**
   * Check if a device is blocked from auto-reconnect.
   */
  isDeviceBlocked(deviceId: string): boolean {
    return this.blockedDeviceIds.has(deviceId);
  }

  /**
   * Remove a device from the blocked list (allows auto-reconnect again).
   */
  unblockDevice(deviceId: string): void {
    this.blockedDeviceIds.delete(deviceId);
  }

  destroy() {
    this.destroyed = true;
    this.stopScan();
    try {
      const m = this.manager as unknown as { destroy?: () => void };
      m.destroy?.();
    } catch {
      // ignore if already destroyed or method unavailable
    }
  }
}
