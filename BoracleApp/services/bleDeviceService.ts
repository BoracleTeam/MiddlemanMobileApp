import { apiCall } from './apiClient';

/**
 * UserSource types aligned with backend schema
 */
export type UserSourceStatus = 'CONNECTED' | 'ACTIVE' | 'DISCONNECTED' | 'PENDING';

export type UserSourceType = 'BLE' | 'HEALTH_PLATFORM' | 'WEARABLE' | 'STRAVA' | 'GARMIN';

/**
 * UserSource entry from backend API
 */
export type UserSourceEntry = {
  id: number;
  userId: number;
  sourceType: UserSourceType;
  internalId: string;
  status: UserSourceStatus;
  settings: Record<string, unknown> | null;
  lastConnectedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/**
 * Payload for upserting a UserSource (PUT /users/me/sources)
 */
export type UserSourceUpsertPayload = {
  sourceType: UserSourceType;
  internalId: string;
  status?: UserSourceStatus;
  settings?: Record<string, unknown>;
};

/**
 * Legacy BLE device types - kept for internal compatibility
 */
export type BleDeviceEntry = {
  id: number;
  deviceId: string;
  manufacturer: string | null;
  model: string | null;
  serviceUuid: string | null;
  deviceName: string | null;
  lastConnectedAt: string;
  createdAt: string;
};

export type BleDeviceUpsertPayload = {
  deviceId: string;
  manufacturer?: string;
  model?: string;
  serviceUuid?: string;
  deviceName?: string;
};

/**
 * Convert UserSourceEntry to legacy BleDeviceEntry format for backward compatibility
 */
function toLegacyBleDeviceEntry(entry: UserSourceEntry): BleDeviceEntry {
  return {
    id: entry.id,
    deviceId: entry.internalId,
    manufacturer: null,
    model: null,
    serviceUuid: null,
    deviceName: entry.settings?.deviceName as string | null ?? null,
    lastConnectedAt: entry.lastConnectedAt ?? entry.createdAt,
    createdAt: entry.createdAt,
  };
}

/**
 * Convert legacy BleDeviceUpsertPayload to new UserSourceUpsertPayload
 */
function toUserSourcePayload(payload: BleDeviceUpsertPayload): UserSourceUpsertPayload {
  return {
    sourceType: 'BLE',
    internalId: payload.deviceId,
    status: 'CONNECTED',
    settings: {
      deviceName: payload.deviceName,
      manufacturer: payload.manufacturer,
      model: payload.model,
      serviceUuid: payload.serviceUuid,
    },
  };
}

/**
 * Fetch all user sources from backend.
 * Optionally filter by sourceType.
 */
export async function getUserSources(sourceType?: UserSourceType): Promise<UserSourceEntry[]> {
  const endpoint = sourceType
    ? `/users/me/sources?sourceType=${encodeURIComponent(sourceType)}`
    : '/users/me/sources';
  return apiCall<UserSourceEntry[]>(endpoint, { method: 'GET' });
}

/**
 * Fetch the list of BLE devices previously connected by the current user.
 * Sorted by lastConnectedAt DESC — use this on app startup to auto-reconnect.
 */
export async function getSavedBleDevices(): Promise<BleDeviceEntry[]> {
  const sources = await getUserSources('BLE');
  return sources.map(toLegacyBleDeviceEntry);
}

/**
 * Upsert a BLE device. Call this every time the app successfully connects
 * to a device so lastConnectedAt stays fresh.
 * Uses PUT /users/me/sources (creates or updates)
 */
export async function upsertBleDevice(payload: BleDeviceUpsertPayload): Promise<UserSourceEntry> {
  const userSourcePayload = toUserSourcePayload(payload);
  return apiCall<UserSourceEntry>('/users/me/sources', {
    method: 'PUT',
    body: JSON.stringify(userSourcePayload),
  });
}

/**
 * Remove a device from the saved list (user "forgets" the device).
 * Uses DELETE /users/me/sources/{sourceType}/{internalId}
 */
export async function removeSavedBleDevice(deviceId: string): Promise<void> {
  await apiCall(`/users/me/sources/BLE/${encodeURIComponent(deviceId)}`, {
    method: 'DELETE',
  });
}

/**
 * Toggle source status (e.g., CONNECTED -> DISCONNECTED)
 * Uses PATCH /users/me/sources/{sourceType}/{internalId}
 */
export async function toggleSourceStatus(
  sourceType: UserSourceType,
  internalId: string,
  status: UserSourceStatus,
  settings?: Record<string, unknown>,
): Promise<UserSourceEntry> {
  const body: Record<string, unknown> = { status };
  if (settings) {
    body.settings = settings;
  }
  return apiCall<UserSourceEntry>(
    `/users/me/sources/${encodeURIComponent(sourceType)}/${encodeURIComponent(internalId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  );
}
