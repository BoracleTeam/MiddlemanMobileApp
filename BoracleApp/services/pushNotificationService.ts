/**
 * pushNotificationService.ts
 * Stub version - no backend push notifications
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const DEVICE_ID_KEY = 'APP_DEVICE_ID_V1';

export async function getOrCreateDeviceId(): Promise<string> {
  let deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId = `${Platform.OS}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await AsyncStorage.setItem(DEVICE_ID_KEY, deviceId);
  }
  return deviceId;
}

export async function initPushNotifications() {
  console.log('[FCM] Stub initPushNotifications - no Firebase');
}

export function cleanupPushNotifications() {
  console.log('[FCM] Stub cleanupPushNotifications');
}

export async function getCachedFcmToken(): Promise<string | null> {
  return null;
}

export async function registerCachedTokenWithBackend(): Promise<void> {
  console.log('[FCM] registerCachedTokenWithBackend stub - no backend');
}

export async function deregisterTokenFromBackend(): Promise<void> {
  console.log('[FCM] deregisterTokenFromBackend stub - no backend');
}
