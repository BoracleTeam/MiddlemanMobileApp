/**
 * HealthConnectWorkManagerBridge.ts
 *
 * TypeScript bridge cho HealthConnectBridge native module (WorkManager-based).
 * Đây là bridge mới thay thế foreground service cũ.
 *
 * Dev: 30 giây | Product: 15 phút
 *
 * Bridge này chỉ dùng WorkManager - không foreground service.
 * Khi WorkManager chạy, nó đọc HC → write SQLite → gửi broadcast → JS refresh UI.
 */

import { NativeModules, Platform, NativeEventEmitter } from "react-native";

export type HCSyncStatus = "ENQUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "BLOCKED" | "NOT_SCHEDULED" | "CANCELLED";

export type HCSyncInfo = {
  scheduled: boolean;
  state: HCSyncStatus;
  isDev: boolean;
  devIntervalSeconds: number;
  prodIntervalMinutes: number;
};

export type HCAvailabilityInfo = {
  sdkStatus: number;
  isAvailable: boolean;
  statusText: string;
};

const { HealthConnectBridge: NativeHealthConnectBridge } = NativeModules as {
  HealthConnectBridge?: HealthConnectBridgeNative;
};

const isAndroid = Platform.OS === "android";

// ─── Native Module Interface ──────────────────────────────────────────────────

interface HealthConnectBridgeNative {
  scheduleSync(): Promise<boolean>;
  cancelSync(): Promise<boolean>;
  getSyncStatus(): Promise<HCSyncInfo>;
  triggerImmediateSync(): Promise<boolean>;
  getRequiredPermissions(): Promise<string[]>;
  checkAvailability(): Promise<HCAvailabilityInfo>;
}

// ─── WorkManager Sync ─────────────────────────────────────────────────────────

/**
 * Schedule periodic Health Connect sync via WorkManager.
 * Dev: 30 giây | Product: 15 phút
 *
 * Call this after user grants HC permissions.
 */
export async function scheduleHCSync(): Promise<boolean> {
  if (!isAndroid || !NativeHealthConnectBridge) {
    console.warn("[HCWorkManager] Not on Android or bridge not available");
    return false;
  }
  try {
    const result = await NativeHealthConnectBridge.scheduleSync();
    console.log("[HCWorkManager] Sync scheduled:", result);
    return result;
  } catch (err) {
    console.warn("[HCWorkManager] scheduleSync failed:", err);
    return false;
  }
}

/**
 * Cancel periodic Health Connect sync.
 */
export async function cancelHCSync(): Promise<boolean> {
  if (!isAndroid || !NativeHealthConnectBridge) return false;
  try {
    return await NativeHealthConnectBridge.cancelSync();
  } catch (err) {
    console.warn("[HCWorkManager] cancelSync failed:", err);
    return false;
  }
}

/**
 * Get current sync status from WorkManager.
 */
export async function getHCSyncStatus(): Promise<HCSyncInfo | null> {
  if (!isAndroid || !NativeHealthConnectBridge) return null;
  try {
    return await NativeHealthConnectBridge.getSyncStatus();
  } catch (err) {
    console.warn("[HCWorkManager] getSyncStatus failed:", err);
    return null;
  }
}

/**
 * Trigger immediate sync (one-time WorkManager job).
 */
export async function triggerHCImmediateSync(): Promise<boolean> {
  if (!isAndroid || !NativeHealthConnectBridge) return false;
  try {
    return await NativeHealthConnectBridge.triggerImmediateSync();
  } catch (err) {
    console.warn("[HCWorkManager] triggerImmediateSync failed:", err);
    return false;
  }
}

// ─── Health Connect Availability ───────────────────────────────────────────────

/**
 * Get required permissions for Health Connect.
 */
export async function getHCRequiredPermissions(): Promise<string[]> {
  if (!isAndroid || !NativeHealthConnectBridge) return [];
  try {
    return await NativeHealthConnectBridge.getRequiredPermissions();
  } catch (err) {
    console.warn("[HCWorkManager] getRequiredPermissions failed:", err);
    return [];
  }
}

/**
 * Check if Health Connect is installed and available.
 */
export async function checkHCAvailability(): Promise<HCAvailabilityInfo | null> {
  if (!isAndroid || !NativeHealthConnectBridge) return null;
  try {
    return await NativeHealthConnectBridge.checkAvailability();
  } catch (err) {
    console.warn("[HCWorkManager] checkAvailability failed:", err);
    return null;
  }
}

// ─── Event Emitter ────────────────────────────────────────────────────────────

const HC_NEW_PAYLOADS_ACTION = "com.sangquangnqs.BoracleApp.HC_NEW_PAYLOADS";

export type HCPayloadEvent = {
  count: number;
  timestamp: number;
};

/**
 * Add listener for new HC payloads inserted by WorkManager.
 * This is how the UI knows to refresh after WorkManager writes to SQLite.
 */
export function addHCNewPayloadsListener(
  callback: (event: HCPayloadEvent) => void
): () => void {
  if (!isAndroid) return () => {};

  try {
    const eventEmitter = new NativeEventEmitter();
    const subscription = eventEmitter.addListener(HC_NEW_PAYLOADS_ACTION, callback);
    return () => subscription.remove();
  } catch (err) {
    console.warn("[HCWorkManager] addListener failed:", err);
    return () => {};
  }
}
