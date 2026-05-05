/**
 * HealthConnectBridge.ts
 *
 * TypeScript wrapper for HealthConnectModule (Android).
 * Chỉ dùng để check permissions và availability.
 * Sync data được thực hiện qua WorkManager (HealthConnectWorkManagerBridge).
 */

import { NativeModules, Platform } from "react-native";

export type HealthConnectStatus = "AVAILABLE" | "NOT_INSTALLED" | "UPDATE_REQUIRED" | "UNKNOWN" | "ERROR";

export type HealthConnectSdkStatus = {
  status: HealthConnectStatus;
  installed: boolean;
};

export type HealthConnectPermissionResult = {
  grantedPermissions: string[];
  hasAllPermissions: boolean;
};

const { HealthConnectModule } = NativeModules as {
  HealthConnectModule?: HealthConnectModuleNative;
};

const isAndroid = Platform.OS === "android";

// ─── Native Module Interface ──────────────────────────────────────────────────

interface HealthConnectModuleNative {
  isAvailable(): Promise<boolean>;
  getSdkStatus(): Promise<HealthConnectSdkStatus>;
  checkPermissions(): Promise<HealthConnectPermissionResult>;
  requestPermissions(permissions: string[]): Promise<{ needsRequest: boolean; requiredPermissions: string[] }>;
  getPermissionsRequired(): Promise<string[]>;
  startService(): Promise<boolean>;
  stopService(): Promise<boolean>;
  isRunning(): Promise<boolean>;
  triggerImmediateRead(): Promise<boolean>;
  setConfig(readIntervalMs: number, lookbackMinutes: number): Promise<boolean>;
}

// ─── Health Connect Availability ─────────────────────────────────────────────

/**
 * Check if Health Connect is available on this device.
 */
export async function isHealthConnectAvailable(): Promise<boolean> {
  if (!isAndroid || !HealthConnectModule) return false;
  try {
    return await HealthConnectModule.isAvailable();
  } catch (err) {
    console.warn("[HealthConnectBridge] isAvailable failed:", err);
    return false;
  }
}

/**
 * Get detailed Health Connect SDK status.
 */
export async function getHealthConnectSdkStatus(): Promise<HealthConnectSdkStatus | null> {
  if (!isAndroid || !HealthConnectModule) return null;
  try {
    return await HealthConnectModule.getSdkStatus();
  } catch (err) {
    console.warn("[HealthConnectBridge] getSdkStatus failed:", err);
    return null;
  }
}

// ─── Permissions ────────────────────────────────────────────────────────────

/**
 * Check which Health Connect permissions are currently granted.
 */
export async function checkHealthConnectPermissions(): Promise<HealthConnectPermissionResult | null> {
  if (!isAndroid || !HealthConnectModule) return null;
  try {
    return await HealthConnectModule.checkPermissions();
  } catch (err) {
    console.warn("[HealthConnectBridge] checkPermissions failed:", err);
    return null;
  }
}

/**
 * Get the list of required Health Connect permissions.
 */
export async function getHealthConnectRequiredPermissions(): Promise<string[]> {
  if (!isAndroid || !HealthConnectModule) return [];
  try {
    return await HealthConnectModule.getPermissionsRequired();
  } catch (err) {
    console.warn("[HealthConnectBridge] getPermissionsRequired failed:", err);
    return [];
  }
}

/**
 * Request Health Connect permissions.
 */
export async function requestHealthConnectPermissions(): Promise<{ needsRequest: boolean; requiredPermissions: string[] } | null> {
  if (!isAndroid || !HealthConnectModule) return null;
  try {
    return await HealthConnectModule.requestPermissions([]);
  } catch (err) {
    console.warn("[HealthConnectBridge] requestPermissions failed:", err);
    return null;
  }
}

// ─── Utility Functions ───────────────────────────────────────────────────────

/**
 * Check if all required permissions are granted.
 */
export async function hasAllHealthConnectPermissions(): Promise<boolean> {
  const result = await checkHealthConnectPermissions();
  return result?.hasAllPermissions ?? false;
}

/**
 * Full setup check - returns everything needed to decide next steps.
 */
export async function getHealthConnectSetupStatus(): Promise<{
  available: boolean;
  installed: boolean;
  hasPermissions: boolean;
  serviceRunning: boolean;
  status: HealthConnectStatus | null;
}> {
  const [available, sdkStatus, permissions] = await Promise.all([
    isHealthConnectAvailable(),
    getHealthConnectSdkStatus(),
    checkHealthConnectPermissions(),
  ]);

  return {
    available,
    installed: sdkStatus?.installed ?? false,
    hasPermissions: permissions?.hasAllPermissions ?? false,
    serviceRunning: false, // Foreground service deprecated - use WorkManager instead
    status: sdkStatus?.status ?? null,
  };
}
