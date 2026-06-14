/**
 * pushNotificationService.ts
 * Firebase Cloud Messaging lifecycle for Boracle mobile notifications.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  AuthorizationStatus,
  getInitialNotification,
  getMessaging,
  getToken,
  onMessage,
  onNotificationOpenedApp,
  onTokenRefresh,
  registerDeviceForRemoteMessages,
  requestPermission,
  type FirebaseMessagingTypes,
} from '@react-native-firebase/messaging';

import { apiCall } from '@/services/apiClient';
import {
  handleBackgroundNotification,
  handleFCMNotification,
  handleInitialNotification,
  registerNotificationHandler,
} from '@/domains/notifications/NotificationHandler';
import type { FCMNotificationData } from '@/domains/notifications/models';

const DEVICE_ID_KEY = 'APP_DEVICE_ID_V1';
const FCM_TOKEN_CACHE_KEY = 'APP_FCM_TOKEN_V1';
const REMOTE_PUSH_DISABLED = process.env.EXPO_PUBLIC_DISABLE_REMOTE_PUSH === 'true';

let unsubscribeForeground: (() => void) | null = null;
let unsubscribeOpened: (() => void) | null = null;
let unsubscribeTokenRefresh: (() => void) | null = null;
let initialized = false;
let remotePushUnavailable = false;

export async function getOrCreateDeviceId(): Promise<string> {
  let deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId = `${Platform.OS}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await AsyncStorage.setItem(DEVICE_ID_KEY, deviceId);
  }
  return deviceId;
}

function canUseNativeMessaging(): boolean {
  if (REMOTE_PUSH_DISABLED) return false;
  if (remotePushUnavailable) return false;
  if (Platform.OS === 'web') return false;
  if ((Constants as any).appOwnership === 'expo') return false;
  return true;
}

function isMissingApsEntitlementError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('aps-environment');
}

function handleNativeMessagingError(error: unknown, context: string): boolean {
  if (isMissingApsEntitlementError(error)) {
    remotePushUnavailable = true;
    console.warn(
      `[FCM] Remote push skipped (${context}): iOS build is missing aps-environment entitlement`
    );
    return true;
  }
  return false;
}

function toFcmData(remoteMessage: FirebaseMessagingTypes.RemoteMessage): FCMNotificationData {
  const data = remoteMessage.data ?? {};
  const readString = (key: string): string | undefined => {
    const value = data[key];
    if (typeof value === 'string') return value;
    if (value == null) return undefined;
    return JSON.stringify(value);
  };

  return {
    type: readString('type'),
    timestamp: readString('timestamp'),
    screen: readString('screen'),
    params: readString('params'),
    notificationId: readString('notificationId'),
    deviceId: readString('deviceId'),
    priority: readString('priority') as FCMNotificationData['priority'],
    title: remoteMessage.notification?.title ?? readString('title'),
    body: remoteMessage.notification?.body ?? readString('body'),
  };
}

async function ensurePermission(): Promise<boolean> {
  if (!canUseNativeMessaging()) return false;

  const messaging = getMessaging();
  const status = await requestPermission(messaging);
  return (
    status === AuthorizationStatus.AUTHORIZED ||
    status === AuthorizationStatus.PROVISIONAL
  );
}

async function cacheFcmToken(token: string): Promise<void> {
  await AsyncStorage.setItem(FCM_TOKEN_CACHE_KEY, token);
}

export async function initPushNotifications(): Promise<void> {
  if (!canUseNativeMessaging()) {
    console.log('[FCM] Remote push disabled or unavailable in this runtime');
    return;
  }

  if (initialized) return;
  initialized = true;

  try {
    registerNotificationHandler();

    const messaging = getMessaging();
    const granted = await ensurePermission();
    if (!granted) {
      console.log('[FCM] Notification permission not granted');
      return;
    }

    await registerDeviceForRemoteMessages(messaging);
    const token = await getToken(messaging);
    if (token) {
      await cacheFcmToken(token);
      console.log('[FCM] Token cached');
    }

    unsubscribeForeground = onMessage(messaging, async (remoteMessage) => {
      await handleFCMNotification(toFcmData(remoteMessage), 'foreground', {
        title: remoteMessage.notification?.title,
        body: remoteMessage.notification?.body,
      });
    });

    unsubscribeOpened = onNotificationOpenedApp(messaging, (remoteMessage) => {
      handleBackgroundNotification(toFcmData(remoteMessage));
    });

    unsubscribeTokenRefresh = onTokenRefresh(messaging, async (nextToken) => {
      await cacheFcmToken(nextToken);
      await registerCachedTokenWithBackend().catch((error) => {
        console.warn('[FCM] Failed to register refreshed token:', error);
      });
    });

    const initial = await getInitialNotification(messaging);
    if (initial) {
      await handleInitialNotification(toFcmData(initial));
    }
  } catch (error) {
    initialized = false;
    if (handleNativeMessagingError(error, 'init')) return;
    console.warn('[FCM] initPushNotifications failed:', error);
  }
}

export function cleanupPushNotifications(): void {
  unsubscribeForeground?.();
  unsubscribeOpened?.();
  unsubscribeTokenRefresh?.();
  unsubscribeForeground = null;
  unsubscribeOpened = null;
  unsubscribeTokenRefresh = null;
  initialized = false;
}

export async function getCachedFcmToken(): Promise<string | null> {
  return AsyncStorage.getItem(FCM_TOKEN_CACHE_KEY);
}

export async function registerCachedTokenWithBackend(): Promise<void> {
  if (!canUseNativeMessaging()) return;

  try {
    let token = await getCachedFcmToken();
    if (!token) {
      const granted = await ensurePermission();
      if (!granted) return;

      const messaging = getMessaging();
      await registerDeviceForRemoteMessages(messaging);
      token = await getToken(messaging);
      if (token) await cacheFcmToken(token);
    }

    if (!token) return;

    const deviceId = await getOrCreateDeviceId();
    await apiCall('/users/me/fcm-tokens', {
      method: 'POST',
      body: JSON.stringify({
        deviceId,
        token,
        platform: Platform.OS === 'ios' ? 'IOS' : Platform.OS === 'android' ? 'ANDROID' : 'UNKNOWN',
      }),
    });
    console.log('[FCM] Token registered with backend');
  } catch (error) {
    if (handleNativeMessagingError(error, 'register token')) return;
    console.warn('[FCM] Failed to register token with backend:', error);
  }
}

export async function deregisterTokenFromBackend(): Promise<void> {
  if (!canUseNativeMessaging()) return;

  const deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) return;

  await apiCall(`/users/me/fcm-tokens/${encodeURIComponent(deviceId)}`, {
    method: 'DELETE',
  });
  console.log('[FCM] Token deregistered from backend');
}
