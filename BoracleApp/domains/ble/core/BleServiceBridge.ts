/**
 * BleServiceBridge
 *
 * TypeScript wrapper for:
 * - BleServiceModule (Android): start/stop/isRunning for BLE Foreground Service
 * - SyncSchedulerModule (Android): schedule WorkManager background sync job
 *
 * Both modules are no-ops on iOS/Web with graceful fallback.
 *
 * Architecture: "Native nắm quyền, JS chỉ hiển thị"
 * - Native Foreground Service giữ kết nối BLE 24/7
 * - JS chỉ pull state khi resume hoặc nhận push events để cập nhật UI
 */

import { NativeModules, NativeEventEmitter, Platform } from "react-native";

export interface BleDeviceState {
  id: string;
  name: string;
  connectionState: 'CONNECTED' | 'DISCONNECTED' | 'CONNECTING';
  enabled: boolean;
}

export interface DiscoveredDevice {
  id: string;
  name: string;
  rssi: number;
}

interface BleServiceModuleNative {
  startServiceWithDevices(deviceIds: string, deviceNames: string): Promise<boolean>;
  stopService(): Promise<boolean>;
  isRunning(): Promise<boolean>;
  updateTargetDevices?(deviceIds: string, deviceNames: string): Promise<boolean>;
  getDeviceStates?(): Promise<BleDeviceState[]>;
  getCurrentState?(): Promise<string>;
  enableDevice?(deviceId: string): Promise<boolean>;
  disableDevice?(deviceId: string): Promise<boolean>;
  startDiscovery?(): Promise<boolean>;
  stopDiscovery?(): Promise<boolean>;
  pauseSmartScan?(): Promise<boolean>;
  resumeSmartScan?(): Promise<boolean>;
}

interface SyncSchedulerModuleNative {
  schedulePeriodicSync(
    apiBaseUrl: string,
    authToken: string,
    userId: string,
  ): Promise<boolean>;
  saveSyncConfig(
    apiBaseUrl: string,
    authToken: string,
    userId: string,
  ): Promise<boolean>;
  cancelPeriodicSync(): Promise<boolean>;
  getWorkManagerStatus(): Promise<{
    scheduled: boolean;
    state:
      | "ENQUEUED"
      | "RUNNING"
      | "SUCCEEDED"
      | "FAILED"
      | "BLOCKED"
      | "CANCELLED"
      | "NONE";
    nextRunMs: number;
    hasCredentials: boolean;
    bleServiceRunning: boolean;
  }>;
  updateUnsyncedPayloads(payloadsJson: string): void;
  insertBlePayloads(payloadsJson: string): Promise<number>;
  triggerImmediateSync(): Promise<boolean>;
}

const { BleServiceModule, SyncSchedulerModule } = NativeModules as {
  BleServiceModule?: BleServiceModuleNative;
  SyncSchedulerModule?: SyncSchedulerModuleNative;
};

const isAndroid = Platform.OS === "android";

// Event emitter for BLE state changes from Native
let bleEventEmitter: NativeEventEmitter | null = null;
const bleStateListeners = new Map<string, (devices: BleDeviceState[]) => void>();

function getBleEventEmitter(): NativeEventEmitter | null {
  if (!isAndroid || !BleServiceModule) return null;
  if (!bleEventEmitter) {
    bleEventEmitter = new NativeEventEmitter(BleServiceModule as unknown as import('react-native').NativeModule);
  }
  return bleEventEmitter;
}

/**
 * Subscribe to BLE device state changes from Native Foreground Service.
 * Returns unsubscribe function.
 */
export function onBleDeviceStateChanged(
  callback: (devices: BleDeviceState[]) => void
): () => void {
  const emitter = getBleEventEmitter();
  if (!emitter) return () => {};

  // Store callback
  const listenerId = Math.random().toString(36);
  bleStateListeners.set(listenerId, callback);

  // Subscribe to native event
  const subscription = emitter.addListener('onBleDeviceStateChanged', (event) => {
    console.log('[BleServiceBridge] BLE state changed:', event);
    // Notify all listeners
    bleStateListeners.forEach(cb => cb([{
      id: event.deviceId,
      name: event.deviceId,
      connectionState: event.state as BleDeviceState['connectionState'],
      enabled: true,
    }]));
  });

  // Return unsubscribe function
  return () => {
    bleStateListeners.delete(listenerId);
    subscription.remove();
  };
}

// ─── BLE Foreground Service ─────────────────────────────────────────────────

/**
 * Start the Android Foreground Service to maintain BLE connection in background.
 * No-op on iOS (BLE background is handled by Core Bluetooth + background mode plist).
 *
 * Native nắm quyền: Foreground Service sẽ tự động:
 * - Scan và connect đến các device
 * - Giữ kết nối khi app background
 * - Auto-reconnect khi device xuất hiện
 */
export async function startBleForegroundService(
  deviceId: string,
  deviceName?: string,
): Promise<void> {
  console.log('[BleServiceBridge] startBleForegroundService called:', deviceId, deviceName);
  console.log('[BleServiceBridge] isAndroid:', isAndroid, 'BleServiceModule:', !!BleServiceModule);
  if (!isAndroid || !BleServiceModule) {
    console.log('[BleServiceBridge] Skipping - not Android or BleServiceModule not available');
    return;
  }
  try {
    const deviceIds = JSON.stringify([deviceId]);
    const deviceNames = JSON.stringify([deviceName ?? deviceId]);
    console.log('[BleServiceBridge] Calling native startServiceWithDevices...');
    await BleServiceModule.startServiceWithDevices(deviceIds, deviceNames);
    console.log('[BleServiceBridge] Native service started successfully');
  } catch (err) {
    console.warn("[BleServiceBridge] startService failed:", err);
  }
}

/**
 * Start BLE Foreground Service with multiple devices
 */
export async function startBleForegroundServiceWithDevices(
  deviceIds: string[],
  deviceNames: string[],
): Promise<void> {
  console.log('[BleServiceBridge] startBleForegroundServiceWithDevices:', deviceIds);
  if (!isAndroid || !BleServiceModule) return;

  try {
    const idsJson = JSON.stringify(deviceIds);
    const namesJson = JSON.stringify(deviceNames);
    await BleServiceModule.startServiceWithDevices(idsJson, namesJson);
    console.log('[BleServiceBridge] Native service started with', deviceIds.length, 'devices');
  } catch (err) {
    console.warn("[BleServiceBridge] startServiceWithDevices failed:", err);
  }
}

/**
 * PULL: Get current state of all registered BLE devices from Native.
 * Called when app resumes to sync state.
 *
 * Returns array of device states from Native Foreground Service.
 */
export async function getBleDeviceStates(): Promise<BleDeviceState[]> {
  if (!isAndroid || !BleServiceModule?.getDeviceStates) {
    console.log('[BleServiceBridge] getDeviceStates not available');
    return [];
  }

  try {
    const states = await BleServiceModule.getDeviceStates();
    console.log('[BleServiceBridge] getBleDeviceStates:', states);
    return states;
  } catch (err) {
    console.warn("[BleServiceBridge] getDeviceStates failed:", err);
    return [];
  }
}

/**
 * Enable a BLE device (Native will connect)
 */
export async function enableBleDevice(deviceId: string): Promise<void> {
  if (!isAndroid || !BleServiceModule?.enableDevice) return;
  try {
    await BleServiceModule.enableDevice(deviceId);
    console.log('[BleServiceBridge] enableBleDevice:', deviceId);
  } catch (err) {
    console.warn("[BleServiceBridge] enableDevice failed:", err);
  }
}

/**
 * Disable a BLE device (Native will disconnect)
 */
export async function disableBleDevice(deviceId: string): Promise<void> {
  if (!isAndroid || !BleServiceModule?.disableDevice) return;
  try {
    await BleServiceModule.disableDevice(deviceId);
    console.log('[BleServiceBridge] disableBleDevice:', deviceId);
  } catch (err) {
    console.warn("[BleServiceBridge] disableDevice failed:", err);
  }
}

/**
 * Stop the Android Foreground Service when BLE disconnects or app closes.
 */
export async function stopBleForegroundService(): Promise<void> {
  console.log('[BleServiceBridge] stopBleForegroundService called');
  if (!isAndroid || !BleServiceModule) return;
  try {
    await BleServiceModule.stopService();
  } catch (err) {
    console.warn("[BleServiceBridge] stopService failed:", err);
  }
}

/**
 * Check whether the Foreground Service is currently running.
 * Uses the static BleForegroundService.isRunning flag — always accurate.
 */
export async function isBleForegroundServiceRunning(): Promise<boolean> {
  if (!isAndroid || !BleServiceModule) return false;
  try {
    return await BleServiceModule.isRunning();
  } catch {
    return false;
  }
}

/**
 * Get BLE service status including running and scanning state.
 */
export async function getBleServiceStatus(): Promise<{ running: boolean; scanning: boolean }> {
  const running = await isBleForegroundServiceRunning();
  return { running, scanning: false };
}

// ─── BLE Discovery ───────────────────────────────────────────────────────────

const discoveryListeners = new Set<(device: DiscoveredDevice) => void>();
const discoveryCompleteListeners = new Set<() => void>();
const scanStoppedListeners = new Set<() => void>();

function setupDiscoveryListeners() {
  const emitter = getBleEventEmitter();
  if (!emitter) return;

  emitter.addListener('onBleDeviceDiscovered', (event: { deviceId: string; deviceName: string; rssi: number }) => {
    const device: DiscoveredDevice = {
      id: event.deviceId,
      name: event.deviceName,
      rssi: event.rssi,
    };
    discoveryListeners.forEach(cb => cb(device));
  });

  emitter.addListener('onBleDiscoveryComplete', () => {
    discoveryCompleteListeners.forEach(cb => cb());
  });

  emitter.addListener('onBleScanStopped', () => {
    console.log('[BleServiceBridge] onBleScanStopped received');
    scanStoppedListeners.forEach(cb => cb());
  });
}

// Setup listeners once
setupDiscoveryListeners();

/**
 * Start BLE discovery scan.
 * Scans for nearby BLE devices and emits events for each device found.
 */
export async function startBleDiscovery(): Promise<void> {
  console.log('[BleServiceBridge] startBleDiscovery called');
  if (!isAndroid || !BleServiceModule?.startDiscovery) {
    console.log('[BleServiceBridge] startDiscovery not available');
    return;
  }
  try {
    await BleServiceModule.startDiscovery();
    console.log('[BleServiceBridge] Discovery started');
  } catch (err) {
    console.warn("[BleServiceBridge] startDiscovery failed:", err);
  }
}

/**
 * Stop BLE discovery scan.
 */
export async function stopBleDiscovery(): Promise<void> {
  console.log('[BleServiceBridge] stopBleDiscovery called');
  if (!isAndroid || !BleServiceModule?.stopDiscovery) {
    console.log('[BleServiceBridge] stopDiscovery not available');
    return;
  }
  try {
    await BleServiceModule.stopDiscovery();
    console.log('[BleServiceBridge] Discovery stopped');
  } catch (err) {
    console.warn("[BleServiceBridge] stopDiscovery failed:", err);
  }
}

/**
 * Pause smart scan when modal is open.
 * Smart scan will not auto-restart until resumeSmartScan is called.
 */
export async function pauseSmartScan(): Promise<void> {
  console.log('[BleServiceBridge] pauseSmartScan called');
  if (!isAndroid || !BleServiceModule?.pauseSmartScan) return;
  try {
    await BleServiceModule.pauseSmartScan();
    console.log('[BleServiceBridge] Smart scan paused');
  } catch (err) {
    console.warn("[BleServiceBridge] pauseSmartScan failed:", err);
  }
}

/**
 * Resume smart scan when modal is closed.
 */
export async function resumeSmartScan(): Promise<void> {
  console.log('[BleServiceBridge] resumeSmartScan called');
  if (!isAndroid || !BleServiceModule?.resumeSmartScan) return;
  try {
    await BleServiceModule.resumeSmartScan();
    console.log('[BleServiceBridge] Smart scan resumed');
  } catch (err) {
    console.warn("[BleServiceBridge] resumeSmartScan failed:", err);
  }
}

/**
 * Subscribe to discovered devices.
 * Returns unsubscribe function.
 */
export function onBleDeviceDiscovered(callback: (device: DiscoveredDevice) => void): () => void {
  discoveryListeners.add(callback);
  return () => discoveryListeners.delete(callback);
}

/**
 * Subscribe to discovery complete event.
 * Returns unsubscribe function.
 */
export function onBleDiscoveryComplete(callback: () => void): () => void {
  discoveryCompleteListeners.add(callback);
  return () => discoveryCompleteListeners.delete(callback);
}

/**
 * Subscribe to scan stopped event (when smart scan auto-stops).
 * Returns unsubscribe function.
 */
export function onBleScanStopped(callback: () => void): () => void {
  scanStoppedListeners.add(callback);
  return () => scanStoppedListeners.delete(callback);
}

// ─── WorkManager Background Sync ────────────────────────────────────────────

/**
 * Save API credentials to SharedPreferences so the WorkManager SyncWorker
 * can upload pending SQLite payloads even when the JS thread is not running.
 * Call this every time the auth token changes (login, token refresh).
 */
export async function saveSyncConfig(
  apiBaseUrl: string,
  authToken: string,
  userId: string,
): Promise<void> {
  if (!isAndroid || !SyncSchedulerModule) return;
  try {
    await SyncSchedulerModule.saveSyncConfig(apiBaseUrl, authToken, userId);
  } catch (err) {
    console.warn("[BleServiceBridge] saveSyncConfig failed:", err);
  }
}

/**
 * Save credentials AND schedule a periodic WorkManager job (15-min interval).
 * Should be called once after the user logs in on Android.
 */
export async function scheduleSyncWork(
  apiBaseUrl: string,
  authToken: string,
  userId: string,
): Promise<void> {
  if (!isAndroid || !SyncSchedulerModule) return;
  try {
    await SyncSchedulerModule.schedulePeriodicSync(
      apiBaseUrl,
      authToken,
      userId,
    );
  } catch (err) {
    console.warn("[BleServiceBridge] schedulePeriodicSync failed:", err);
  }
}

export type WorkManagerStatus = {
  scheduled: boolean;
  state:
    | "ENQUEUED"
    | "RUNNING"
    | "SUCCEEDED"
    | "FAILED"
    | "BLOCKED"
    | "CANCELLED"
    | "NONE";
  nextRunMs: number;
  hasCredentials: boolean;
  bleServiceRunning: boolean;
};

/**
 * Query WorkManager periodic sync job status (Android only).
 * Returns null on iOS/Web.
 */
export async function getWorkManagerStatus(): Promise<WorkManagerStatus | null> {
  if (!isAndroid || !SyncSchedulerModule) return null;
  try {
    return await SyncSchedulerModule.getWorkManagerStatus();
  } catch {
    return null;
  }
}

/**
 * Cancel the WorkManager periodic sync job and clear stored credentials.
 * Call on logout.
 */
export async function cancelSyncWork(): Promise<void> {
  if (!isAndroid || !SyncSchedulerModule) return;
  try {
    await SyncSchedulerModule.cancelPeriodicSync();
  } catch (err) {
    console.warn("[BleServiceBridge] cancelPeriodicSync failed:", err);
  }
}

// ─── Native SyncService Data Bridge ────────────────────────────────────────

/**
 * Update cached payloads for Native SyncService.
 * JS calls this periodically to cache unsynced payloads for native code.
 * Native SyncService cannot access expo-sqlite directly.
 */
export function updateNativeSyncCache(payloadsJson: string): void {
  if (!isAndroid || !SyncSchedulerModule) return;
  try {
    SyncSchedulerModule.updateUnsyncedPayloads(payloadsJson);
    console.log("[BleServiceBridge] Updated native sync cache");
  } catch (err) {
    console.warn("[BleServiceBridge] updateUnsyncedPayloads failed:", err);
  }
}

/**
 * Insert BLE payloads directly into SQLite from native code.
 * Can be called from JS or native BLE service to persist data.
 */
export async function insertBlePayloadsNative(payloadsJson: string): Promise<number> {
  if (!isAndroid || !SyncSchedulerModule) {
    console.warn("[BleServiceBridge] insertBlePayloadsNative: not available on this platform");
    return 0;
  }
  try {
    const count = await SyncSchedulerModule.insertBlePayloads(payloadsJson);
    console.log(`[BleServiceBridge] insertBlePayloadsNative: inserted ${count} records`);
    return count;
  } catch (err) {
    console.warn("[BleServiceBridge] insertBlePayloadsNative failed:", err);
    return 0;
  }
}

/**
 * Trigger immediate sync from native background service.
 */
export async function triggerImmediateSyncNative(): Promise<boolean> {
  if (!isAndroid || !SyncSchedulerModule) return false;
  try {
    return await SyncSchedulerModule.triggerImmediateSync();
  } catch (err) {
    console.warn("[BleServiceBridge] triggerImmediateSyncNative failed:", err);
    return false;
  }
}
