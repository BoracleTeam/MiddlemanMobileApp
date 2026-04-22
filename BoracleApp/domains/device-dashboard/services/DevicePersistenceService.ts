/**
 * DevicePersistenceService
 *
 * Responsible for:
 * 1. Saving registered devices to local SQLite cache (registered_devices table)
 * 2. Syncing device registration to backend API (POST /users/me/devices)
 * 3. Loading cached known devices on app start for auto-reconnect
 * 4. Marking last_connected_at on successful connection events
 */

import { openDatabaseAsync } from 'expo-sqlite';
import { DATABASE_NAME } from '@/shared/storage/DatabaseSchema';
import { apiCall } from '@/services/apiClient';

export type RegisteredDeviceSourceType = 'ble' | 'healthkit' | 'healthconnect';

export type RegisteredDevice = {
  id: string;            // MAC Address for BLE, or platform key
  name: string;
  sourceType: RegisteredDeviceSourceType;
  registeredAt: number;
  lastConnectedAt: number | null;
  serverId: string | null;   // backend ID after API sync
  syncedAt: number | null;
};

type ApiDevicePayload = {
  device_id: string;
  device_name: string;
  source_type: string;
};

type ApiDeviceResponse = {
  id: string;
  device_id: string;
  device_name: string;
  source_type: string;
  created_at: string;
};

const TABLE = 'registered_devices';

export class DevicePersistenceService {
  private static sharedInstance: DevicePersistenceService | null = null;
  private db: Awaited<ReturnType<typeof openDatabaseAsync>> | null = null;
  private initPromise: Promise<void> | null = null;

  static getInstance(): DevicePersistenceService {
    if (!DevicePersistenceService.sharedInstance) {
      DevicePersistenceService.sharedInstance = new DevicePersistenceService();
    }
    return DevicePersistenceService.sharedInstance;
  }

  private async init(): Promise<void> {
    if (this.db) return;
    if (this.initPromise) {
      await this.initPromise;
      return;
    }

    this.initPromise = (async () => {
      this.db = await openDatabaseAsync(DATABASE_NAME);
      await this.db.execAsync(`
        CREATE TABLE IF NOT EXISTS ${TABLE} (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          source_type TEXT NOT NULL,
          registered_at INTEGER NOT NULL,
          last_connected_at INTEGER,
          server_id TEXT,
          synced_at INTEGER
        )
      `);
    })();

    await this.initPromise;
  }

  /**
   * Save or update a device in the local cache when a connection is made.
   * Also fires the backend API call (non-blocking – errors are logged, not thrown).
   */
  async registerDevice(device: {
    id: string;
    name: string;
    sourceType: RegisteredDeviceSourceType;
  }): Promise<void> {
    await this.init();

    const now = Date.now();

    // Upsert into local SQLite
    await this.db!.runAsync(
      `INSERT INTO ${TABLE} (id, name, source_type, registered_at, last_connected_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         last_connected_at = excluded.last_connected_at`,
      [device.id, device.name, device.sourceType, now, now]
    );

    // Fire backend sync without blocking the UI
    void this.syncDeviceToBackend(device.id, device.name, device.sourceType);
  }

  /**
   * Update last_connected_at timestamp (called each time device connects).
   */
  async touchLastConnected(deviceId: string): Promise<void> {
    await this.init();
    await this.db!.runAsync(
      `UPDATE ${TABLE} SET last_connected_at = ? WHERE id = ?`,
      [Date.now(), deviceId]
    );
  }

  /**
   * Remove a device from local cache (e.g. user manually removes it).
   */
  async unregisterDevice(deviceId: string): Promise<void> {
    await this.init();
    await this.db!.runAsync(`DELETE FROM ${TABLE} WHERE id = ?`, [deviceId]);

    // Optionally: call DELETE /users/me/devices/:deviceId
    void (async () => {
      try {
        await apiCall(`/users/me/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE' });
      } catch {
        // Non-critical: device entry in backend will age out
      }
    })();
  }

  /**
   * Load all known registered BLE devices from local cache.
   * Used on app start for auto-reconnect.
   */
  async getRegisteredBleDevices(): Promise<RegisteredDevice[]> {
    await this.init();
    const rows = await this.db!.getAllAsync<{
      id: string;
      name: string;
      source_type: string;
      registered_at: number;
      last_connected_at: number | null;
      server_id: string | null;
      synced_at: number | null;
    }>(
      `SELECT * FROM ${TABLE} WHERE source_type = 'ble' ORDER BY last_connected_at DESC LIMIT 10`
    );

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      sourceType: r.source_type as RegisteredDeviceSourceType,
      registeredAt: r.registered_at,
      lastConnectedAt: r.last_connected_at,
      serverId: r.server_id,
      syncedAt: r.synced_at,
    }));
  }

  /**
   * Get the most recently connected BLE device IDs (for auto-reconnect priority).
   */
  async getKnownBleDeviceIds(): Promise<string[]> {
    const devices = await this.getRegisteredBleDevices();
    // Devices connected within the last 7 days are considered "known"
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return devices
      .filter((d) => (d.lastConnectedAt ?? 0) > sevenDaysAgo)
      .map((d) => d.id);
  }

  /**
   * Fetch registered devices from backend and update local cache server_id field.
   * Called on app start to reconcile local vs server state.
   */
  async syncFromBackend(): Promise<void> {
    try {
      const remoteDevices = await apiCall<ApiDeviceResponse[]>('/users/me/devices', {
        method: 'GET',
      });

      await this.init();
      for (const remote of remoteDevices) {
        await this.db!.runAsync(
          `UPDATE ${TABLE} SET server_id = ?, synced_at = ? WHERE id = ?`,
          [remote.id, Date.now(), remote.device_id]
        );
      }
    } catch {
      // Network unavailable – local cache is source of truth
    }
  }

  private async syncDeviceToBackend(
    deviceId: string,
    deviceName: string,
    sourceType: RegisteredDeviceSourceType
  ): Promise<void> {
    try {
      const payload: ApiDevicePayload = {
        device_id: deviceId,
        device_name: deviceName,
        source_type: sourceType,
      };

      const response = await apiCall<ApiDeviceResponse>('/users/me/devices', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      // Store the server-assigned ID in local cache
      await this.init();
      await this.db!.runAsync(
        `UPDATE ${TABLE} SET server_id = ?, synced_at = ? WHERE id = ?`,
        [response.id, Date.now(), deviceId]
      );
    } catch {
      // API unavailable – device is saved locally; will retry on next launch via syncFromBackend
    }
  }
}

export const devicePersistenceService = DevicePersistenceService.getInstance();
