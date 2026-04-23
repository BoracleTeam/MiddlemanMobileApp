/**
 * BleServiceBridge
 *
 * TypeScript wrapper for:
 * - BleServiceModule (Android): start/stop/isRunning for BLE Foreground Service
 * - SyncSchedulerModule (Android): schedule WorkManager background sync job
 *
 * Both modules are no-ops on iOS/Web with graceful fallback.
 */

import { NativeModules, Platform } from "react-native";

interface BleServiceModuleNative {
  startService(deviceName: string): Promise<boolean>;
  stopService(): Promise<boolean>;
  isRunning(): Promise<boolean>;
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
}

const { BleServiceModule, SyncSchedulerModule } = NativeModules as {
  BleServiceModule?: BleServiceModuleNative;
  SyncSchedulerModule?: SyncSchedulerModuleNative;
};

const isAndroid = Platform.OS === "android";

// ─── BLE Foreground Service ─────────────────────────────────────────────────

/**
 * Start the Android Foreground Service to maintain BLE connection in background.
 * No-op on iOS (BLE background is handled by Core Bluetooth + background mode plist).
 */
export async function startBleForegroundService(
  deviceName: string,
): Promise<void> {
  if (!isAndroid || !BleServiceModule) return;
  try {
    await BleServiceModule.startService(deviceName);
  } catch (err) {
    console.warn("[BleServiceBridge] startService failed:", err);
  }
}

/**
 * Stop the Android Foreground Service when BLE disconnects or app closes.
 */
export async function stopBleForegroundService(): Promise<void> {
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
