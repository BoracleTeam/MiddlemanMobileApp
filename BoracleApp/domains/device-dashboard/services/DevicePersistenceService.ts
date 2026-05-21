/**
 * DevicePersistenceService.ts
 * Handles device persistence using DataModule for SQLite access
 */

import { NativeBleService, updateDeviceNameCache } from '@/domains/ble/core/NativeBleService';
import { getDataModule } from '@/services/NativeModuleBridge';
import { VIRTUAL_DEVICE_IDS } from '@/services/BleService';
import type { DeviceRecord, DeviceMode } from '@/services/BleService';

export type DeviceSourceType = 'ble' | 'healthkit' | 'healthconnect' | 'manual';

export type ManagedDevice = {
  id: string;
  lastKnownBleId: string | null;
  serialNumber: string | null;
  name: string;
  sourceType: DeviceSourceType;
  mode: DeviceMode;
  registeredAt: number;
  lastConnectedAt: number | null;
  serverId: string | null;
  syncedAt: number | null;
  enabled: boolean;
};

export type RegisteredDevice = ManagedDevice;

export type HealthPlatform = {
  id: string;
  name: string;
  sourceType: 'healthkit' | 'healthconnect';
  enabled: boolean;
  lastSyncAt: number | null;
  registeredAt: number;
  grantedMetricKinds?: string[];
};

export const VIRTUAL_DEVICES = {
  HEALTH_CONNECT: {
    id: VIRTUAL_DEVICE_IDS.HEALTH_CONNECT,
    name: 'Health Connect',
    mode: 'HEALTH_CONNECT' as DeviceMode,
    deviceType: 'HEALTH_CONNECT',
    manufacturer: 'Google',
  },
  HEALTH_KIT: {
    id: VIRTUAL_DEVICE_IDS.HEALTH_KIT,
    name: 'Apple Health',
    mode: 'HEALTH_KIT' as DeviceMode,
    deviceType: 'HEALTH_KIT',
    manufacturer: 'Apple',
  },
  MANUAL: {
    id: VIRTUAL_DEVICE_IDS.MANUAL,
    name: 'Manual Entry',
    mode: 'MANUAL' as DeviceMode,
    deviceType: 'MANUAL',
    manufacturer: null,
  },
} as const;

export class DevicePersistenceService {
  private static sharedInstance: DevicePersistenceService | null = null;
  private initialized = false;
  private virtualDevicesSeeded = false;

  static getInstance(): DevicePersistenceService {
    if (!DevicePersistenceService.sharedInstance) {
      DevicePersistenceService.sharedInstance = new DevicePersistenceService();
    }
    return DevicePersistenceService.sharedInstance;
  }

  private async init(): Promise<void> {
    if (this.initialized) return;
    try {
      // Seed virtual devices using NativeBleService
      await this.seedVirtualDevices();
      this.initialized = true;
    } catch (e) {
      console.error('[DevicePersistence] Init failed:', e);
    }
  }

  private async seedVirtualDevices(): Promise<void> {
    if (this.virtualDevicesSeeded) return;
    try {
      const DataModule = getDataModule();
      const existingDevices = await DataModule.getAllDevices();

      for (const [, vDevice] of Object.entries(VIRTUAL_DEVICES)) {
        const exists = existingDevices.some((d: any) => d.deviceId === vDevice.id);
        if (!exists) {
          await NativeBleService.upsertDeviceToDb(
            vDevice.id,
            vDevice.deviceType,
            vDevice.manufacturer,
            vDevice.name,
            vDevice.mode,
            false
          );
        }
      }
      this.virtualDevicesSeeded = true;
    } catch (e) {
      console.error('[DevicePersistence] Failed to seed virtual devices:', e);
    }
  }

  async registerHealthPlatform(_platform: any): Promise<void> {
    await this.init();
  }

  async getHealthPlatforms(): Promise<HealthPlatform[]> {
    await this.init();
    return [];
  }

  async getHealthPlatformById(_platformId: string): Promise<HealthPlatform | null> {
    await this.init();
    return null;
  }

  async setHealthPlatformEnabled(_platformId: string, _enabled: boolean): Promise<void> {
    await this.init();
  }

  async unlinkHealthPlatform(_platformId: string): Promise<void> {
    await this.init();
  }

  async updateHealthPlatformSync(_platformId: string): Promise<void> {
    await this.init();
  }

  async unregisterHealthPlatform(_platformId: string): Promise<void> {
    await this.init();
  }

  async clearAllHealthPlatforms(): Promise<void> {
    await this.init();
  }

  async deleteDevice(deviceId: string): Promise<void> {
    await this.init();
    await NativeBleService.deleteDeviceFromDb(deviceId);
  }

  async registerDevice(device: { id: string; name: string; enabled?: boolean }): Promise<void> {
    await this.init();
    console.log('[DevicePersistence] registerDevice:', device.id, device.name);
    await NativeBleService.upsertDeviceToDb(
      device.id,
      'BLE_UNKNOWN',
      '', // manufacturer - empty string for BLE devices
      device.name,
      'BLE',
      device.enabled !== false
    );
  }

  async touchLastConnected(deviceId: string, _deviceName?: string): Promise<void> {
    await this.init();
    await NativeBleService.updateLastConnectedInDb(deviceId, Date.now());
  }

  async updateLastKnownBleId(_deviceId: string, _lastKnownBleId: string): Promise<void> {
    await this.init();
  }

  async setDeviceEnabled(deviceId: string, enabled: boolean): Promise<void> {
    await this.init();
    await NativeBleService.setDeviceEnabledInDb(deviceId, enabled);
  }

  async unregisterDevice(deviceId: string): Promise<void> {
    await this.init();
    await NativeBleService.deleteDeviceFromDb(deviceId);
  }

  private normalizeDevice(device: any): any {
    // Native returns camelCase, JS expects snake_case
    return {
      device_id: device.deviceId,
      device_type: device.deviceType,
      manufacturer: device.manufacturer,
      name: device.name,
      mode: device.mode,
      is_enabled: device.isEnabled,
      is_deleted: device.isDeleted,
      created_at: device.createdAt,
      last_connected: device.lastConnected,
      last_seen: device.lastSeen,
      total_readings: device.totalReadings,
    };
  }

  async getRegisteredDevices(): Promise<ManagedDevice[]> {
    await this.init();
    const DataModule = getDataModule();
    const devices = await DataModule.getAllDevices();
    const normalized = devices.map((d: any) => this.normalizeDevice(d));

    // Populate device name cache for BLE data events
    const bleDevices = normalized.filter(d => !d.is_deleted && d.mode === 'BLE');
    updateDeviceNameCache(bleDevices.map((d: any) => ({ id: d.device_id, name: d.name })));

    console.log('[DevicePersistence] getRegisteredDevices - all devices from DB:', normalized.map((d: any) => ({ id: d.device_id, name: d.name, mode: d.mode, is_deleted: d.is_deleted })));
    console.log('[DevicePersistence] getRegisteredDevices - filtered BLE devices:', bleDevices.map((d: any) => ({ id: d.device_id, name: d.name })));
    return bleDevices.map((d: any) => ({
      id: String(d.device_id),
      lastKnownBleId: null,
      serialNumber: null,
      name: String(d.name || d.device_id),
      sourceType: 'ble' as DeviceSourceType,
      mode: d.mode,
      registeredAt: d.created_at,
      lastConnectedAt: d.last_connected,
      serverId: null,
      syncedAt: null,
      enabled: d.is_enabled,
    }));
  }

  async getAllDevices(): Promise<ManagedDevice[]> {
    await this.init();
    const DataModule = getDataModule();
    const devices = await DataModule.getAllDevices();
    const normalized = devices.map((d: any) => this.normalizeDevice(d));

    // Populate device name cache for BLE data events
    updateDeviceNameCache(normalized.filter((d: any) => !d.is_deleted).map((d: any) => ({ id: d.device_id, name: d.name })));

    return normalized
      .filter((d: any) => !d.is_deleted)
      .map((d: any) => ({
        id: String(d.device_id),
        lastKnownBleId: null,
        serialNumber: null,
        name: String(d.name || d.device_id),
        sourceType: this.modeToSourceType(d.mode),
        mode: d.mode,
        registeredAt: d.created_at,
        lastConnectedAt: d.last_connected,
        serverId: null,
        syncedAt: null,
        enabled: d.is_enabled,
      }));
  }

  async getKnownBleDeviceIds(): Promise<string[]> {
    const devices = await this.getAllDevices();
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return devices
      .filter((d) => (d.lastConnectedAt ?? 0) > sevenDaysAgo && d.enabled)
      .map((d) => d.id);
  }

  async syncFromBackend(): Promise<void> {
    // Stub: no backend sync
  }

  private modeToSourceType(mode: DeviceMode): DeviceSourceType {
    switch (mode) {
      case 'BLE': return 'ble';
      case 'HEALTH_CONNECT': return 'healthconnect';
      case 'HEALTH_KIT': return 'healthkit';
      case 'MANUAL': return 'manual';
      default: return 'ble';
    }
  }
}

export const devicePersistenceService = DevicePersistenceService.getInstance();
export default devicePersistenceService;
