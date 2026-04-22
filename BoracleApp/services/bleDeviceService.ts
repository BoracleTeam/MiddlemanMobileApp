import { apiCall } from './apiClient';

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
 * Fetch the list of BLE devices previously connected by the current user.
 * Sorted by lastConnectedAt DESC — use this on app startup to auto-reconnect.
 */
export async function getSavedBleDevices(): Promise<BleDeviceEntry[]> {
  return apiCall<BleDeviceEntry[]>('/users/me/ble-devices', { method: 'GET' });
}

/**
 * Upsert a BLE device. Call this every time the app successfully connects
 * to a device so lastConnectedAt stays fresh.
 */
export async function upsertBleDevice(payload: BleDeviceUpsertPayload): Promise<BleDeviceEntry> {
  return apiCall<BleDeviceEntry>('/users/me/ble-devices', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

/**
 * Remove a device from the saved list (user "forgets" the device).
 */
export async function removeSavedBleDevice(deviceId: string): Promise<void> {
  await apiCall(`/users/me/ble-devices/${encodeURIComponent(deviceId)}`, {
    method: 'DELETE',
  });
}
