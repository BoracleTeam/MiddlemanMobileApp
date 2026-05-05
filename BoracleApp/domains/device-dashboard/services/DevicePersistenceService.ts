/**
 * DevicePersistenceService
 *
 * Responsible for:
 * 1. Saving registered devices to local SQLite cache (registered_devices table)
 * 2. Syncing device registration to backend API (PUT /users/me/sources)
 * 3. Loading cached known devices on app start for auto-reconnect
 * 4. Marking last_connected_at on successful connection events
 *
 * Uses NativeSqliteModule for SQLite access (no expo-sqlite dependency).
 */

import { NativeModules } from 'react-native';
import { apiCall } from '@/services/apiClient';
import { deviceEventEmitter } from '@/shared/events/DeviceEventEmitter';
import { getAuthCredentials } from '@/services/tokenManager';

const { NativeSqliteModule } = NativeModules;

export type RegisteredDeviceSourceType = 'ble' | 'healthkit' | 'healthconnect';

export type RegisteredDevice = {
  id: string;            // Serial Number (stable hardware identity)
  lastKnownBleId: string | null; // Last known BLE MAC/UUID address (may change after unpair/repair)
  serialNumber: string | null;   // Redundant with id; kept for backward compat / display
  name: string;
  sourceType: 'ble';
  registeredAt: number;
  lastConnectedAt: number | null;
  serverId: string | null;
  syncedAt: number | null;
  enabled: boolean;
};

export type HealthPlatformSourceType = 'healthkit' | 'healthconnect';

export type HealthPlatform = {
  id: string;            // 'healthconnect:android' or 'healthkit:ios'
  name: string;
  sourceType: HealthPlatformSourceType;
  enabled: boolean;
  lastSyncAt: number | null;
  registeredAt: number;
  /** Metric kinds granted by the user (e.g. ['heart', 'steps', 'sleep']). Empty if not yet fetched. */
  grantedMetricKinds?: string[];
};

type ApiUserSourcePayload = {
  sourceType: string;
  internalId: string;
  status?: string;
  settings?: {
    deviceName?: string;
    sourceType?: string;
    lastKnownBleId?: string | null;
    [key: string]: unknown;
  };
};

type ApiUserSourceResponse = {
  id: number;
  userId: number;
  sourceType: string;
  internalId: string;
  status: string;
  settings: Record<string, unknown> | null;
  lastConnectedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const TABLE = 'registered_devices';
const HEALTH_TABLE = 'health_platforms';

// Type for NativeSqliteModule
interface NativeSqliteModuleType {
  runAsync(query: string, args: (string | number | null)[]): Promise<unknown[] | boolean>;
  getFirstAsync(query: string, args: (string | number | null)[]): Promise<Record<string, unknown> | null>;
  getAllAsync(query: string, args: (string | number | null)[]): Promise<Record<string, unknown>[]>;
  databaseExists(): Promise<boolean>;
}

const sqlite = NativeSqliteModule as NativeSqliteModuleType | undefined;

export class DevicePersistenceService {
  private static sharedInstance: DevicePersistenceService | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  static getInstance(): DevicePersistenceService {
    if (!DevicePersistenceService.sharedInstance) {
      DevicePersistenceService.sharedInstance = new DevicePersistenceService();
    }
    return DevicePersistenceService.sharedInstance;
  }

  private async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) {
      await this.initPromise;
      return;
    }

    this.initPromise = (async () => {
      if (!sqlite) {
        console.warn('[DevicePersistence] NativeSqliteModule not available');
        return;
      }

      try {
        // Create BLE devices table
        await sqlite.runAsync(`
          CREATE TABLE IF NOT EXISTS ${TABLE} (
            id TEXT PRIMARY KEY,
            last_known_ble_id TEXT,
            serial_number TEXT,
            name TEXT NOT NULL,
            source_type TEXT NOT NULL,
            registered_at INTEGER NOT NULL,
            last_connected_at INTEGER,
            server_id TEXT,
            synced_at INTEGER,
            enabled INTEGER NOT NULL DEFAULT 1
          )
        `, []);

        // Create health platforms table
        await sqlite.runAsync(`
          CREATE TABLE IF NOT EXISTS ${HEALTH_TABLE} (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            source_type TEXT NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1,
            last_sync_at INTEGER,
            registered_at INTEGER NOT NULL,
            user_id TEXT NOT NULL DEFAULT ''
          )
        `, []);

        // Migration: add user_id column to health_platforms if it doesn't exist
        try {
          await sqlite.getFirstAsync(`SELECT user_id FROM ${HEALTH_TABLE} LIMIT 0`, []);
        } catch {
          await sqlite.runAsync(`ALTER TABLE ${HEALTH_TABLE} ADD COLUMN user_id TEXT NOT NULL DEFAULT ''`, []);
        }

        this.initialized = true;
        console.log('[DevicePersistence] Initialized with Native SQLite');
      } catch (e) {
        console.error('[DevicePersistence] Init failed:', e);
      }
    })();

    await this.initPromise;
  }

  // ==================== Health Platforms ====================

  async registerHealthPlatform(platform: {
    id: string;
    name: string;
    sourceType: HealthPlatformSourceType;
    enabled?: boolean;
  }): Promise<void> {
    await this.init();
    const now = Date.now();
    const isEnabled = platform.enabled ?? true;

    const credentials = await getAuthCredentials();
    const userId = credentials?.userId?.toString() ?? '';

    const existing = await sqlite?.getFirstAsync(
      `SELECT id, enabled, user_id FROM ${HEALTH_TABLE} WHERE id = ?`,
      [platform.id]
    );

    if (existing) {
      if (existing.user_id === userId) {
        await sqlite?.runAsync(
          `UPDATE ${HEALTH_TABLE} SET name = ?, source_type = ?, enabled = ?, last_sync_at = ? WHERE id = ? AND user_id = ?`,
          [platform.name, platform.sourceType, isEnabled ? 1 : 0, null, platform.id, userId]
        );
      } else {
        await sqlite?.runAsync(
          `UPDATE ${HEALTH_TABLE} SET name = ?, source_type = ?, user_id = ?, enabled = ?, last_sync_at = ? WHERE id = ?`,
          [platform.name, platform.sourceType, userId, isEnabled ? 1 : 0, null, platform.id]
        );
      }
    } else {
      await sqlite?.runAsync(
        `INSERT INTO ${HEALTH_TABLE} (id, name, source_type, enabled, last_sync_at, registered_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [platform.id, platform.name, platform.sourceType, isEnabled ? 1 : 0, null, now, userId]
      );
    }
  }

  async getHealthPlatforms(): Promise<HealthPlatform[]> {
    await this.init();
    const credentials = await getAuthCredentials();
    const userId = credentials?.userId?.toString() ?? '';

    const rows = await sqlite?.getAllAsync(
      `SELECT * FROM ${HEALTH_TABLE} WHERE user_id = ? OR user_id = '' OR user_id = '__LEGACY__' OR user_id = 'anonymous'`,
      [userId]
    ) ?? [];

    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      sourceType: String(r.source_type) as HealthPlatformSourceType,
      enabled: Number(r.enabled) === 1,
      lastSyncAt: r.last_sync_at ? Number(r.last_sync_at) : null,
      registeredAt: Number(r.registered_at),
    }));
  }

  async setHealthPlatformEnabled(platformId: string, enabled: boolean): Promise<void> {
    await this.init();
    const credentials = await getAuthCredentials();
    const userId = credentials?.userId?.toString() ?? '';

    await sqlite?.runAsync(
      `UPDATE ${HEALTH_TABLE} SET enabled = ? WHERE id = ? AND user_id = ?`,
      [enabled ? 1 : 0, platformId, userId]
    );
  }

  async unlinkHealthPlatform(platformId: string): Promise<void> {
    await this.init();
    const credentials = await getAuthCredentials();
    const userId = credentials?.userId?.toString() ?? '';

    await sqlite?.runAsync(
      `UPDATE ${HEALTH_TABLE} SET enabled = 0, last_sync_at = NULL WHERE id = ? AND user_id = ?`,
      [platformId, userId]
    );
  }

  async updateHealthPlatformSync(platformId: string): Promise<void> {
    await this.init();
    const credentials = await getAuthCredentials();
    const userId = credentials?.userId?.toString() ?? '';

    await sqlite?.runAsync(
      `UPDATE ${HEALTH_TABLE} SET last_sync_at = ? WHERE id = ? AND user_id = ?`,
      [Date.now(), platformId, userId]
    );
  }

  async unregisterHealthPlatform(platformId: string): Promise<void> {
    await this.init();
    const credentials = await getAuthCredentials();
    const userId = credentials?.userId?.toString() ?? '';

    await sqlite?.runAsync(
      `DELETE FROM ${HEALTH_TABLE} WHERE id = ? AND user_id = ?`,
      [platformId, userId]
    );
  }

  async clearAllHealthPlatforms(): Promise<void> {
    await this.init();
    const credentials = await getAuthCredentials();
    const userId = credentials?.userId?.toString() ?? '';

    await sqlite?.runAsync(
      `DELETE FROM ${HEALTH_TABLE} WHERE user_id = ?`,
      [userId]
    );
  }

  // ==================== BLE Devices ====================

  async deleteDevice(deviceId: string): Promise<void> {
    await this.init();
    const credentials = await getAuthCredentials();
    const userId = credentials?.userId?.toString() ?? '';

    await sqlite?.runAsync(
      `DELETE FROM ${TABLE} WHERE id = ? AND user_id = ?`,
      [deviceId, userId]
    );
    console.log('[DevicePersistenceService] Device deleted:', deviceId);
  }

  async registerDevice(device: {
    id: string;
    lastKnownBleId?: string | null;
    serialNumber?: string | null;
    name: string;
    sourceType: 'ble';
    enabled?: boolean;
  }): Promise<void> {
    await this.init();
    const now = Date.now();
    const enabled = device.enabled !== false ? 1 : 0;

    await sqlite?.runAsync(
      `INSERT OR REPLACE INTO ${TABLE} (id, last_known_ble_id, serial_number, name, source_type, registered_at, last_connected_at, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [device.id, device.lastKnownBleId ?? null, device.serialNumber ?? null, device.name, 'ble', now, now, enabled]
    );

    void this.syncDeviceToBackend(device.id, device.name, 'ble', device.lastKnownBleId, device.serialNumber);
  }

  async touchLastConnected(deviceId: string): Promise<void> {
    await this.init();
    await sqlite?.runAsync(
      `UPDATE ${TABLE} SET last_connected_at = ? WHERE id = ?`,
      [Date.now(), deviceId]
    );
  }

  async updateLastKnownBleId(deviceId: string, lastKnownBleId: string): Promise<void> {
    await this.init();
    await sqlite?.runAsync(
      `UPDATE ${TABLE} SET last_known_ble_id = ?, last_connected_at = ? WHERE id = ?`,
      [lastKnownBleId, Date.now(), deviceId]
    );

    void this.syncLastKnownBleIdToBackend(deviceId, lastKnownBleId);
  }

  async setDeviceEnabled(deviceId: string, enabled: boolean): Promise<void> {
    await this.init();
    await sqlite?.runAsync(
      `UPDATE ${TABLE} SET enabled = ? WHERE id = ?`,
      [enabled ? 1 : 0, deviceId]
    );

    void (async () => {
      try {
        await apiCall(`/users/me/sources/BLE/${encodeURIComponent(deviceId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled }),
        });
      } catch (err) {
        console.warn(`[DevicePersistence] PATCH enabled failed for ${deviceId}:`, err);
      }
    })();
  }

  async unregisterDevice(deviceId: string): Promise<void> {
    await this.init();
    await sqlite?.runAsync(`DELETE FROM ${TABLE} WHERE id = ?`, [deviceId]);

    deviceEventEmitter.emitDeviceBlocked({ deviceId });

    void (async () => {
      try {
        await apiCall(`/users/me/sources/BLE/${encodeURIComponent(deviceId)}`, { method: 'DELETE' });
      } catch (err) {
        console.warn(`[DevicePersistence] Delete from BE failed:`, err);
      }
    })();
  }

  async getRegisteredDevices(): Promise<RegisteredDevice[]> {
    await this.init();
    const rows = await sqlite?.getAllAsync(
      `SELECT * FROM ${TABLE} WHERE source_type = 'ble' ORDER BY last_connected_at DESC LIMIT 20`,
      []
    ) ?? [];

    return rows.map((r) => ({
      id: String(r.id),
      lastKnownBleId: r.last_known_ble_id ? String(r.last_known_ble_id) : null,
      serialNumber: r.serial_number ? String(r.serial_number) : null,
      name: String(r.name),
      sourceType: 'ble' as const,
      registeredAt: Number(r.registered_at),
      lastConnectedAt: r.last_connected_at ? Number(r.last_connected_at) : null,
      serverId: r.server_id ? String(r.server_id) : null,
      syncedAt: r.synced_at ? Number(r.synced_at) : null,
      enabled: Number(r.enabled) === 1,
    }));
  }

  async getKnownBleDeviceIds(): Promise<string[]> {
    const devices = await this.getRegisteredDevices();
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return devices
      .filter((d) => (d.lastConnectedAt ?? 0) > sevenDaysAgo && d.enabled)
      .map((d) => d.id);
  }

  async syncFromBackend(): Promise<void> {
    try {
      const remoteSources = await apiCall<ApiUserSourceResponse[]>('/users/me/sources?sourceType=BLE', {
        method: 'GET',
      });

      await this.init();

      for (const remote of remoteSources) {
        const sourceType = remote.sourceType?.toLowerCase() ?? 'ble';
        const lastKnownBleId = remote.settings?.lastKnownBleId as string | null ?? null;
        const serialNumber = remote.settings?.serialNumber as string | null ?? remote.internalId;

        await sqlite?.runAsync(
          `INSERT INTO ${TABLE} (id, last_known_ble_id, serial_number, name, source_type, registered_at, last_connected_at, server_id, synced_at, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET last_known_ble_id = COALESCE(excluded.last_known_ble_id, last_known_ble_id), serial_number = COALESCE(excluded.serial_number, serial_number), name = excluded.name, server_id = excluded.server_id, synced_at = excluded.synced_at, last_connected_at = excluded.last_connected_at, enabled = CASE WHEN enabled = -1 THEN 1 ELSE enabled END`,
          [
            remote.internalId,
            lastKnownBleId,
            serialNumber,
            (remote.settings?.deviceName as string) ?? remote.internalId,
            sourceType,
            Date.now(),
            remote.lastConnectedAt ? new Date(remote.lastConnectedAt).getTime() : Date.now(),
            String(remote.id),
            Date.now(),
            1,
          ]
        );
      }
    } catch (err) {
      console.warn('[DevicePersistence] syncFromBackend failed:', err);
    }
  }

  private async syncLastKnownBleIdToBackend(deviceId: string, lastKnownBleId: string): Promise<void> {
    try {
      await apiCall('/users/me/sources', {
        method: 'PUT',
        body: JSON.stringify({
          sourceType: 'BLE',
          internalId: deviceId,
          status: 'CONNECTED',
          settings: { lastKnownBleId },
        }),
      });
    } catch (err) {
      console.warn('[DevicePersistence] syncLastKnownBleIdToBackend failed:', err);
    }
  }

  private async syncDeviceToBackend(
    deviceId: string,
    deviceName: string,
    sourceType: RegisteredDeviceSourceType,
    lastKnownBleId?: string | null,
    serialNumber?: string | null
  ): Promise<void> {
    try {
      const response = await apiCall<ApiUserSourceResponse>('/users/me/sources', {
        method: 'PUT',
        body: JSON.stringify({
          sourceType: 'BLE',
          internalId: deviceId,
          status: 'CONNECTED',
          settings: { deviceName, sourceType, lastKnownBleId, serialNumber },
        }),
      });

      await sqlite?.runAsync(
        `UPDATE ${TABLE} SET server_id = ?, synced_at = ? WHERE id = ?`,
        [String(response.id), Date.now(), deviceId]
      );
    } catch (err) {
      console.warn('[DevicePersistence] syncDeviceToBackend failed:', err);
    }
  }
}

export const devicePersistenceService = DevicePersistenceService.getInstance();
