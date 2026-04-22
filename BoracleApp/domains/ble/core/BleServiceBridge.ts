/**
 * BleServiceBridge
 *
 * TypeScript wrapper for the Android native BleServiceModule.
 * Provides a safe, cross-platform API with graceful fallback on iOS/Web.
 *
 * The Android Foreground Service keeps the BLE connection alive and
 * fires data sync even when the app is in the background.
 */

import { NativeModules, Platform } from 'react-native';

interface BleServiceModuleNative {
  startService(deviceName: string): Promise<boolean>;
  stopService(): Promise<boolean>;
  isRunning(): Promise<boolean>;
}

const { BleServiceModule } = NativeModules as {
  BleServiceModule?: BleServiceModuleNative;
};

const isAndroid = Platform.OS === 'android';

/**
 * Start the Android Foreground Service to maintain BLE connection in background.
 * No-op on iOS (BLE background is handled by Core Bluetooth + background mode plist).
 */
export async function startBleForegroundService(deviceName: string): Promise<void> {
  if (!isAndroid || !BleServiceModule) return;
  try {
    await BleServiceModule.startService(deviceName);
  } catch (err) {
    // Service failed to start – app still works in foreground
    console.warn('[BleServiceBridge] startService failed:', err);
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
    console.warn('[BleServiceBridge] stopService failed:', err);
  }
}

/**
 * Check whether the Foreground Service is currently running.
 */
export async function isBleForegroundServiceRunning(): Promise<boolean> {
  if (!isAndroid || !BleServiceModule) return false;
  try {
    return await BleServiceModule.isRunning();
  } catch {
    return false;
  }
}
