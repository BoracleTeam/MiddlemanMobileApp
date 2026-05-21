/**
 * pushNotificationService.ts
 * Quản lý FCM token và đăng ký với backend
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiCall } from './apiClient';

const DEVICE_ID_KEY = 'APP_DEVICE_ID_V1';
const FCM_TOKEN_KEY = 'FCM_TOKEN_V1';

export interface FCMTokenRegistration {
  deviceId: string;
  token: string;
}

export async function getOrCreateDeviceId(): Promise<string> {
  let deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId = `${Platform.OS}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await AsyncStorage.setItem(DEVICE_ID_KEY, deviceId);
  }
  return deviceId;
}

export async function initPushNotifications(): Promise<string | null> {
  try {
    const deviceId = await getOrCreateDeviceId();
    console.log('[FCM] initPushNotifications', { deviceId });

    // Firebase đã được setup qua react-native-firebase
    // Import dynamic để tránh crash khi Firebase chưa ready
    try {
      const messaging = require('@react-native-firebase/messaging').default;
      const hasPermission = await messaging().hasPermission();

      if (hasPermission === 1) {
        const token = await messaging().getToken();
        if (token) {
          await AsyncStorage.setItem(FCM_TOKEN_KEY, token);
          console.log('[FCM] Token obtained:', token.substring(0, 20) + '...');
          return token;
        }
      } else {
        const authStatus = await messaging().requestPermission();
        if (authStatus === 1) {
          const token = await messaging().getToken();
          if (token) {
            await AsyncStorage.setItem(FCM_TOKEN_KEY, token);
            console.log('[FCM] Token obtained after permission:', token.substring(0, 20) + '...');
            return token;
          }
        }
      }
    } catch (firebaseError) {
      console.log('[FCM] Firebase not available, using stub mode');
    }

    return null;
  } catch (error) {
    console.error('[FCM] initPushNotifications error:', error);
    return null;
  }
}

export function cleanupPushNotifications() {
  console.log('[FCM] cleanupPushNotifications');
}

export async function getCachedFcmToken(): Promise<string | null> {
  return await AsyncStorage.getItem(FCM_TOKEN_KEY);
}

export async function registerCachedTokenWithBackend(): Promise<void> {
  try {
    const deviceId = await getOrCreateDeviceId();
    let token = await getCachedFcmToken();

    if (!token) {
      token = await initPushNotifications();
    }

    if (!token) {
      console.log('[FCM] No token available to register');
      return;
    }

    console.log('[FCM] Registering token with backend:', { deviceId, token: token.substring(0, 20) + '...' });

    await apiCall('/users/me/fcm-tokens', {
      method: 'POST',
      body: JSON.stringify({ deviceId, token }),
    });

    console.log('[FCM] Token registered successfully');
  } catch (error) {
    console.error('[FCM] Failed to register token with backend:', error);
  }
}

export async function deregisterTokenFromBackend(): Promise<void> {
  try {
    const deviceId = await getOrCreateDeviceId();

    console.log('[FCM] Deregistering token from backend:', { deviceId });

    await apiCall(`/users/me/fcm-tokens/${deviceId}`, {
      method: 'DELETE',
    });

    console.log('[FCM] Token deregistered successfully');
  } catch (error) {
    console.error('[FCM] Failed to deregister token from backend:', error);
  }
}
