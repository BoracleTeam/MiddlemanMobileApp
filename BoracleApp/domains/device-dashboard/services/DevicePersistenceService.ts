/**
 * DevicePersistenceService
 *
 * Responsible for:
 * 1. Saving registered devices to local SQLite cache (registered_devices table)
 * 2. Syncing device registration to backend API (PUT /users/me/sources)
 * 3. Loading cached known devices on app start for auto-reconnect
 * 4. Marking last_connected_at on successful connection events
 */

import { apiCall } from '@/services/apiClient';
import { DATABASE_NAME } from '@/shared/storage/DatabaseSchema';
import { openDatabaseAsync } from 'expo-sqlite';
import { deviceEventEmitter } from '@/shared/events/DeviceEventEmitter';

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

      // Create BLE devices table (will be no-op if exists)
      await this.db!.execAsync(`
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
      `);

      // Create health platforms table (separate from BLE devices)
      await this.db!.execAsync(`
        CREATE TABLE IF NOT EXISTS ${HEALTH_TABLE} (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          source_type TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          last_sync_at INTEGER,
          registered_at INTEGER NOT NULL
        )
      `);

      // Migration: add enabled column only if it doesn't exist
      try {
        await this.db!.runAsync(`SELECT enabled FROM ${TABLE} LIMIT 0`);
      } catch {
        await this.db!.execAsync(`ALTER TABLE ${TABLE} ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1`);
      }

      // Migration: add serial_number column only if it doesn't exist
      try {
        await this.db!.runAsync(`SELECT serial_number FROM ${TABLE} LIMIT 0`);
      } catch {
        await this.db!.execAsync(`ALTER TABLE ${TABLE} ADD COLUMN serial_number TEXT`);
      }

      // Migration: add last_known_ble_id column only if it doesn't exist
      try {
        await this.db!.runAsync(`SELECT last_known_ble_id FROM ${TABLE} LIMIT 0`);
      } catch {
        await this.db!.execAsync(`ALTER TABLE ${TABLE} ADD COLUMN last_known_ble_id TEXT`);
      }

      // Migration: remove old health platforms from BLE table (if any exist)
      await this.db!.runAsync(
        `DELETE FROM ${TABLE} WHERE source_type = 'healthconnect' OR source_type = 'healthkit'`
      );
    })();

    await this.initPromise;
  }

  // ==================== Health Platforms ====================

  async registerHealthPlatform(platform: {
    id: string;
    name: string;
    sourceType: HealthPlatformSourceType;
  }): Promise<void> {
    await this.init();
    const now = Date.now();

    // Read the existing record first to preserve its `enabled` value.
    // This prevents a re-register (e.g. on app restart) from resetting enabled=false back to true.
    const existing = await this.db!.getFirstAsync<{ id: string; enabled: number }>(
      `SELECT id, enabled FROM ${HEALTH_TABLE} WHERE id = ?`,
      [platform.id],
    );

    console.log(`[DevicePersistence] registerHealthPlatform: id=${platform.id} existing=`, JSON.stringify(existing));

    if (existing && existing.id) {
      // Record exists — update everything EXCEPT `enabled`
      await this.db!.runAsync(
        `UPDATE ${HEALTH_TABLE} SET name = ?, source_type = ?, last_sync_at = ? WHERE id = ?`,
        [platform.name, platform.sourceType, null, platform.id],
      );
    } else {
      // New record — insert with enabled=1
      await this.db!.runAsync(
        `INSERT INTO ${HEALTH_TABLE} (id, name, source_type, enabled, last_sync_at, registered_at)
         VALUES (?, ?, ?, 1, ?, ?)`,
        [platform.id, platform.name, platform.sourceType, null, now],
      );
    }

    // Sync to backend via PUT /users/me/sources
    const sourceType = 'HEALTH_PLATFORM';
    const internalId = platform.id;
    void (async () => {
      try {
        const payload = {
          sourceType,
          internalId,
          status: 'ACTIVE',
          settings: {
            name: platform.name,
            platformType: platform.sourceType,
          },
        };
        console.log(`[DevicePersistence] Register health platform to BE: PUT /users/me/sources`, JSON.stringify(payload));
        await apiCall('/users/me/sources', {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        console.log(`[DevicePersistence] Register health platform ${platform.id}: OK`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[DevicePersistence] Register health platform ${platform.id} failed: ${msg}`);
      }
    })();
  }

  async getHealthPlatforms(): Promise<HealthPlatform[]> {
    await this.init();
    const rows = await this.db!.getAllAsync<{
      id: string;
      name: string;
      source_type: string;
      enabled: number;
      last_sync_at: number | null;
      registered_at: number;
    }>(`SELECT * FROM ${HEALTH_TABLE}`);

    console.log('[DevicePersistence] getHealthPlatforms from DB:', JSON.stringify(rows));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      sourceType: r.source_type as HealthPlatformSourceType,
      enabled: r.enabled === 1,
      lastSyncAt: r.last_sync_at,
      registeredAt: r.registered_at,
    }));
  }

  /**
   * Set whether a health platform is enabled.
   * Updates local DB and syncs to backend via PATCH.
   */
  async setHealthPlatformEnabled(platformId: string, enabled: boolean): Promise<void> {
    await this.init();

    console.log(`[DevicePersistence] setHealthPlatformEnabled: id=${platformId} enabled=${enabled}`);

    // Update local SQLite
    await this.db!.runAsync(
      `UPDATE ${HEALTH_TABLE} SET enabled = ? WHERE id = ?`,
      [enabled ? 1 : 0, platformId]
    );
    console.log(`[DevicePersistence] setHealthPlatformEnabled: DB updated for ${platformId}`);

    // Determine sourceType and internalId from platformId
    // e.g., "healthconnect:android" → sourceType="HEALTH_PLATFORM", internalId="healthconnect:android"
    // e.g., "healthkit:ios" → sourceType="HEALTH_PLATFORM", internalId="healthkit:ios"
    const sourceType = 'HEALTH_PLATFORM';
    const internalId = platformId;

    // Sync to backend via PATCH /users/me/sources/{sourceType}/{internalId}
    void (async () => {
      try {
        console.log(`[DevicePersistence] PATCH /users/me/sources/${sourceType}/${encodeURIComponent(internalId)} {enabled: ${enabled}}`);
        await apiCall(`/users/me/sources/${sourceType}/${encodeURIComponent(internalId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled }),
        });
        console.log(`[DevicePersistence] PATCH enabled=${enabled} for ${platformId}: OK`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[DevicePersistence] PATCH enabled failed for ${platformId}: ${msg}`);
      }
    })();
  }

  async updateHealthPlatformSync(platformId: string): Promise<void> {
    await this.init();
    await this.db!.runAsync(
      `UPDATE ${HEALTH_TABLE} SET last_sync_at = ? WHERE id = ?`,
      [Date.now(), platformId]
    );
  }

  async unregisterHealthPlatform(platformId: string): Promise<void> {
    await this.init();
    await this.db!.runAsync(`DELETE FROM ${HEALTH_TABLE} WHERE id = ?`, [platformId]);

    // Call DELETE /users/me/sources/{sourceType}/{internalId}
    const sourceType = 'HEALTH_PLATFORM';
    const internalId = platformId;
    void (async () => {
      try {
        console.log(`[DevicePersistence] Delete health platform from BE: DELETE /users/me/sources/${sourceType}/${encodeURIComponent(internalId)}`);
        await apiCall(`/users/me/sources/${sourceType}/${encodeURIComponent(internalId)}`, {
          method: 'DELETE',
        });
        console.log(`[DevicePersistence] Delete health platform ${platformId}: OK`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[DevicePersistence] Delete health platform ${platformId} failed: ${msg}`);
      }
    })();
  }

  // ==================== BLE Devices ====================

  /**
   * Save or update a BLE device in the local cache when a connection is made.
   * Also fires the backend API call (non-blocking – errors are logged, not thrown).
   */
  async registerDevice(device: {
    id: string;           // Serial Number (stable hardware identity)
    lastKnownBleId?: string | null; // BLE MAC/UUID address at time of registration
    serialNumber?: string | null;
    name: string;
    sourceType: 'ble';
    enabled?: boolean;
  }): Promise<void> {
    await this.init();

    const now = Date.now();
    const enabled = device.enabled !== false ? 1 : 0;
    console.log(`[DevicePersistence] Register BLE local: id=${device.id} lastKnownBleId=${device.lastKnownBleId ?? 'N/A'} name="${device.name}" enabled=${enabled}`);

    await this.db!.runAsync(
      `INSERT OR REPLACE INTO ${TABLE} (id, last_known_ble_id, serial_number, name, source_type, registered_at, last_connected_at, enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [device.id, device.lastKnownBleId ?? null, device.serialNumber ?? null, device.name, 'ble', now, now, enabled]
    );

    void this.syncDeviceToBackend(device.id, device.name, 'ble', device.lastKnownBleId, device.serialNumber);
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
   * Update the last known BLE address (MAC) for a device.
   * Called when MAC changes and re-pair succeeds via Serial Number matching.
   */
  async updateLastKnownBleId(deviceId: string, lastKnownBleId: string): Promise<void> {
    await this.init();
    console.log(`[DevicePersistence] Update lastKnownBleId: id=${deviceId} lastKnownBleId=${lastKnownBleId}`);
    await this.db!.runAsync(
      `UPDATE ${TABLE} SET last_known_ble_id = ?, last_connected_at = ? WHERE id = ?`,
      [lastKnownBleId, Date.now(), deviceId]
    );

    // Sync the MAC update to backend so other devices/clients know the new address
    void this.syncLastKnownBleIdToBackend(deviceId, lastKnownBleId);
  }

  private async syncLastKnownBleIdToBackend(deviceId: string, lastKnownBleId: string): Promise<void> {
    try {
      const payload: ApiUserSourcePayload = {
        sourceType: 'BLE',
        internalId: deviceId,
        status: 'CONNECTED',
        settings: {
          lastKnownBleId,
        },
      };
      await apiCall('/users/me/sources', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      console.log(`[DevicePersistence] Synced lastKnownBleId to BE for id=${deviceId}: lastKnownBleId=${lastKnownBleId}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[DevicePersistence] syncLastKnownBleIdToBackend failed for ${deviceId}: ${msg}`);
    }
  }

  /**
   * Set whether a device is enabled (sync on/off).
   * Updates local DB and syncs to backend via PATCH.
   */
  async setDeviceEnabled(deviceId: string, enabled: boolean): Promise<void> {
    await this.init();

    console.log(`[DevicePersistence] Set device enabled: id=${deviceId} enabled=${enabled}`);

    // Update local SQLite
    await this.db!.runAsync(
      `UPDATE ${TABLE} SET enabled = ? WHERE id = ?`,
      [enabled ? 1 : 0, deviceId]
    );

    // Sync to backend via PATCH /users/me/sources/BLE/{internalId}
    void (async () => {
      try {
        console.log(`[DevicePersistence] PATCH /users/me/sources/BLE/${encodeURIComponent(deviceId)} {enabled: ${enabled}}`);
        await apiCall(`/users/me/sources/BLE/${encodeURIComponent(deviceId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled }),
        });
        console.log(`[DevicePersistence] PATCH enabled=${enabled} for ${deviceId}: OK`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[DevicePersistence] PATCH enabled failed for ${deviceId}: ${msg}`);
        // Revert local on failure? For now, local is optimistic - server will sync on next reconcile
      }
    })();
  }

  /**
   * Remove a device from local cache (e.g. user manually removes it).
   */
  async unregisterDevice(deviceId: string): Promise<void> {
    await this.init();
    await this.db!.runAsync(`DELETE FROM ${TABLE} WHERE id = ?`, [deviceId]);

    // Emit event to block auto-reconnect in BLE service.
    deviceEventEmitter.emitDeviceBlocked({ deviceId });

    // Call DELETE /users/me/sources/BLE/{internalId}
    void (async () => {
      try {
        console.log(`[DevicePersistence] Delete from BE: DELETE /users/me/sources/BLE/${deviceId}`);
        const result = await apiCall(`/users/me/sources/BLE/${encodeURIComponent(deviceId)}`, { method: 'DELETE' });
        console.log(`[DevicePersistence] Delete from BE: OK`, result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[DevicePersistence] Delete from BE failed: DELETE /users/me/sources/BLE/${deviceId} → ${msg}`);
      }
    })();
  }

  /**
   * Load all known registered BLE devices from local cache.
   */
  async getRegisteredDevices(): Promise<RegisteredDevice[]> {
    await this.init();
    const rows = await this.db!.getAllAsync<{
      id: string;
      last_known_ble_id: string | null;
      serial_number: string | null;
      name: string;
      source_type: string;
      registered_at: number;
      last_connected_at: number | null;
      server_id: string | null;
      synced_at: number | null;
      enabled: number;
    }>(
      `SELECT * FROM ${TABLE} WHERE source_type = 'ble' ORDER BY last_connected_at DESC LIMIT 20`
    );

    return rows.map((r) => ({
      id: r.id,
      lastKnownBleId: r.last_known_ble_id ?? null,
      serialNumber: r.serial_number ?? null,
      name: r.name,
      sourceType: r.source_type as 'ble',
      registeredAt: r.registered_at,
      lastConnectedAt: r.last_connected_at,
      serverId: r.server_id,
      syncedAt: r.synced_at,
      enabled: r.enabled === 1,
    }));
  }

  /**
   * Get the most recently connected BLE device IDs (for auto-reconnect priority).
   * Only returns IDs for devices that are enabled (enabled=true).
   */
  async getKnownBleDeviceIds(): Promise<string[]> {
    const devices = await this.getRegisteredDevices();
    // Devices connected within the last 7 days AND enabled are considered "known"
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return devices
      .filter((d) => (d.lastConnectedAt ?? 0) > sevenDaysAgo && d.enabled)
      .map((d) => d.id);
  }

  /**
   * Fetch registered devices from backend and update local cache.
   * - Updates server_id for devices already in local cache
   * - INSERTs devices from BE that are NOT yet in local cache
   * Called on app start to reconcile local vs server state.
   */
  async syncFromBackend(): Promise<void> {
    try {
      console.log(`[DevicePersistence] Fetch from BE: GET /users/me/sources?sourceType=BLE`);
      const remoteSources = await apiCall<ApiUserSourceResponse[]>('/users/me/sources?sourceType=BLE', {
        method: 'GET',
      });
      console.log(`[DevicePersistence] Fetch from BE: ${remoteSources.length} sources returned`);

      await this.init();
      for (const remote of remoteSources) {
        // Guard against null/missing sourceType from BE — fall back to 'ble'.
        const sourceType = remote.sourceType?.toLowerCase() ?? 'ble';
        // Preserve local `enabled` state. The backend does not track the user's
        // local on/off toggle, so syncing must NOT overwrite it — otherwise a
        // device that the user intentionally disconnected (enabled=false) will
        // auto-reconnect after the next syncFromBackend call.
        const lastKnownBleId = remote.settings?.lastKnownBleId as string | null ?? null;
        const serialNumber = remote.settings?.serialNumber as string | null ?? remote.internalId;
        await this.db!.runAsync(
          `INSERT INTO ${TABLE} (id, last_known_ble_id, serial_number, name, source_type, registered_at, last_connected_at, server_id, synced_at, enabled)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             last_known_ble_id = COALESCE(excluded.last_known_ble_id, last_known_ble_id),
             serial_number = COALESCE(excluded.serial_number, serial_number),
             name = excluded.name,
             source_type = excluded.source_type,
             server_id = excluded.server_id,
             synced_at = excluded.synced_at,
             enabled = enabled`,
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
            -1,
          ]
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[DevicePersistence] syncFromBackend failed: ${msg}`);
      // Network unavailable – local cache is source of truth
    }
  }

  private async syncDeviceToBackend(
    deviceId: string,
    deviceName: string,
    sourceType: RegisteredDeviceSourceType,
    lastKnownBleId?: string | null,
    serialNumber?: string | null
  ): Promise<void> {
    // Map to new UserSource API format
    const payload: ApiUserSourcePayload = {
      sourceType: 'BLE',
      internalId: deviceId,
      status: 'CONNECTED',
      settings: {
        deviceName: deviceName,
        sourceType: sourceType,
        lastKnownBleId: lastKnownBleId ?? null,
        serialNumber: serialNumber ?? null,
      },
    };

    try {
      const response = await apiCall<ApiUserSourceResponse>('/users/me/sources', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      console.log(`[DevicePersistence] Sync to BE: PUT /users/me/sources → serverId=${response.id}`);
      console.log(`[DevicePersistence]   payload: ${JSON.stringify(payload)}`);
      await this.init();
      await this.db!.runAsync(
        `UPDATE ${TABLE} SET server_id = ?, synced_at = ? WHERE id = ?`,
        [String(response.id), Date.now(), deviceId]
      );
      console.log(`[DevicePersistence] Updated local DB: serverId=${response.id} for id=${deviceId}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[DevicePersistence] syncDeviceToBackend failed for ${deviceId}: ${msg}`);
    }
  }
}

export const devicePersistenceService = DevicePersistenceService.getInstance();
