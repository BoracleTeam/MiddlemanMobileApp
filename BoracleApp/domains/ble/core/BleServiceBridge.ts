/**
 * BleServiceBridge
 *
 * TypeScript wrapper cho BLE Native Module.
 * Kiến trúc: "Native nắm quyền, JS chỉ hiển thị"
 *
 * Android sử dụng:
 * - BleServiceModule + BleForegroundService (Singleton)
 * - Intent-based communication
 * - SharedPreferences cho persistence
 *
 * Sử dụng NativeBleService thay vì module này trực tiếp.
 * Module này chỉ chứa các helpers bổ sung.
 */

import { NativeModules, NativeEventEmitter, Platform, AppState } from 'react-native';
import { NativeBleService, BleDevice, onBleStateChanged } from './NativeBleService';

export { BleDevice };
export { NativeBleService };
export { onBleStateChanged };

const isAndroid = Platform.OS === 'android';

/**
 * Aliases for backwards compatibility
 */
export const startBleForegroundService = NativeBleService.startService;
export const stopBleForegroundService = NativeBleService.stopService;
export const isBleForegroundServiceRunning = NativeBleService.isServiceRunning;
export const addBleDevice = NativeBleService.addDevice;
export const removeBleDevice = NativeBleService.removeDevice;
export const enableBleDevice = NativeBleService.enableDevice;
export const disableBleDevice = NativeBleService.disableDevice;
export const getBleDevices = NativeBleService.getCurrentState;
export const getBleBluetoothState = NativeBleService.getBluetoothState;
export const checkBlePermissions = NativeBleService.checkPermissions;

/**
 * Cancel sync work (for Android WorkManager).
 * Called when user logs out.
 */
export async function cancelSyncWork(): Promise<void> {
  if (!isAndroid) return;
  console.log('[BleServiceBridge] cancelSyncWork called');
  // No-op placeholder - actual WorkManager cancel handled elsewhere
}

/**
 * Get WorkManager sync status.
 */
export interface WorkManagerStatus {
  isRunning: boolean;
  lastSyncTime?: number;
  bleServiceRunning?: boolean;
  scheduled?: boolean;
  state?: string;
  hasCredentials?: boolean;
  nextRunMs?: number;
}

export async function getWorkManagerStatus(): Promise<WorkManagerStatus> {
  if (!isAndroid) return { isRunning: false };
  console.log('[BleServiceBridge] getWorkManagerStatus called');
  return { isRunning: false };
}

/**
 * Trigger immediate sync from native side (for Android WorkManager).
 * No-op on other platforms.
 */
export async function triggerImmediateSyncNative(): Promise<void> {
  if (!isAndroid) return;
  console.log('[BleServiceBridge] triggerImmediateSyncNative called');
  // TODO: implement native trigger
}

/**
 * Schedule sync work (for Android WorkManager).
 * Called when user logs in.
 */
export async function scheduleSyncWork(
  apiBaseUrl: string,
  token: string,
  userId: string
): Promise<void> {
  if (!isAndroid) return;
  console.log('[BleServiceBridge] scheduleSyncWork called with:', { apiBaseUrl, userId });
  // No-op placeholder - actual WorkManager scheduling handled elsewhere
}

/**
 * Update native sync cache with payloads for background sync.
 * Called by SyncManager to provide data to native background service.
 */
export async function updateNativeSyncCache(payloadsJson: string): Promise<void> {
  if (!isAndroid) return;
  console.log('[BleServiceBridge] updateNativeSyncCache called with', payloadsJson.length, 'chars');
  // No-op - actual implementation would call native module to store payloads
}

/**
 * Resume smart scan after app resume.
 * Called by UnifiedDeviceDashboard when app comes to foreground.
 */
export async function resumeSmartScan(): Promise<void> {
  if (!isAndroid) return;
  console.log('[BleServiceBridge] resumeSmartScan called');
  // No-op - actual implementation would call native module to resume scanning
}

/**
 * Pause smart scan when modal opens.
 * Called by UnifiedDeviceDashboard when scan modal opens.
 */
export async function pauseSmartScan(): Promise<void> {
  if (!isAndroid) return;
  console.log('[BleServiceBridge] pauseSmartScan called');
  // No-op - actual implementation would call native module to pause scanning
}

/**
 * Get BLE service status.
 * Returns running state and device list.
 */
export async function getBleServiceStatus(): Promise<{
  running: boolean;
  devices: BleDevice[];
}> {
  if (!isAndroid) return { running: false, devices: [] };
  
  try {
    const devices = await NativeBleService.getCurrentState();
    return { running: true, devices };
  } catch (e) {
    console.error('[BleServiceBridge] getBleServiceStatus failed:', e);
    return { running: false, devices: [] };
  }
}

/**
 * Called when BLE scan is stopped by native side.
 */
export function onBleScanStopped(callback: () => void): () => void {
  if (!isAndroid) return () => {};
  console.log('[BleServiceBridge] onBleScanStopped registered');
  // No-op placeholder
  return () => {};
}

/**
 * Hook: Auto-sync BLE state khi app resume.
 *
 * Sử dụng:
 * ```typescript
 * function MyComponent() {
 *   const [devices, setDevices] = useState<BleDevice[]>([]);
 *
 *   useBleServiceSync((devices) => {
 *     setDevices(devices);
 *   });
 *
 *   return <DeviceList devices={devices} />;
 * }
 * ```
 */
export function useBleServiceSync(
  onStateChange: (devices: BleDevice[]) => void
): () => void {
  // Subscribe to native events
  const unsubscribeEvents = onBleStateChanged(onStateChange);

  // Sync state on app resume
  const subscription = AppState.addEventListener('change', async (state) => {
    if (state === 'active') {
      const devices = await NativeBleService.getCurrentState();
      onStateChange(devices);
    }
  });

  // Initial sync
  NativeBleService.getCurrentState().then(onStateChange);

  // Return cleanup function
  return () => {
    unsubscribeEvents();
    subscription.remove();
  };
}

/**
 * Initialize BLE service với device list.
 * Gọi khi app start hoặc khi user login.
 */
export async function initializeBleService(
  devices: Array<{ id: string; name: string; enabled?: boolean }>
): Promise<void> {
  if (!isAndroid) return;

  // Start service
  await NativeBleService.startService();

  // Add all devices
  for (const device of devices) {
    await NativeBleService.addDevice(device.id, device.name);
    if (device.enabled === false) {
      await NativeBleService.disableDevice(device.id);
    }
  }
}

/**
 * Cleanup BLE service.
 * Gọi khi user logout.
 */
export async function cleanupBleService(): Promise<void> {
  if (!isAndroid) return;
  await NativeBleService.stopService();
}

/**
 * Get all connected devices.
 */
export async function getConnectedDevices(): Promise<BleDevice[]> {
  const devices = await NativeBleService.getCurrentState();
  return devices.filter(d => d.isConnected);
}

/**
 * Get device by ID.
 */
export async function getDeviceById(deviceId: string): Promise<BleDevice | undefined> {
  const devices = await NativeBleService.getCurrentState();
  return devices.find(d => d.id === deviceId);
}
