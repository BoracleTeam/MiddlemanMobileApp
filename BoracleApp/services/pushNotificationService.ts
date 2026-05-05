import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ExpoNotifications from 'expo-notifications';
import { apiCall } from './apiClient';
import { getAccessToken } from './tokenManager';
import { getNotificationPreferences, isWithinQuietHours } from '@/shared/preferences/NotificationPreferencesStore';
import { showCustomBanner } from '../domains/notifications/components/NotificationBanner';
import { NotificationType } from '../domains/notifications/models';

const ANDROID_CHANNEL_ID = 'boracle_fcm_default';
const FCM_TOKEN_KEY = 'FCM_DEVICE_TOKEN_V1';
const DEVICE_ID_KEY = 'APP_DEVICE_ID_V1';

let initialized = false;
let foregroundUnsubscribe: (() => void) | null = null;
let openedUnsubscribe: (() => void) | null = null;

// Firebase functions - loaded lazily
let firebaseLoaded = false;
let getMessaging: any;
let requestPermission: any;
let getToken: any;
let onTokenRefresh: any;
let onMessage: any;
let onNotificationOpenedApp: any;
let getInitialNotification: any;
let setBackgroundMessageHandler: any;

function initializeFirebase() {
  if (firebaseLoaded) return;
  
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    try {
      const firebase = require('@react-native-firebase/messaging');
      getMessaging = firebase.getMessaging;
      requestPermission = firebase.requestPermission;
      getToken = firebase.getToken;
      onTokenRefresh = firebase.onTokenRefresh;
      onMessage = firebase.onMessage;
      onNotificationOpenedApp = firebase.onNotificationOpenedApp;
      getInitialNotification = firebase.getInitialNotification;
      setBackgroundMessageHandler = firebase.setBackgroundMessageHandler;
      firebaseLoaded = true;
      console.log('[FCM] Firebase loaded successfully');
    } catch (error) {
      console.warn('[FCM] Firebase Messaging not available', error);
      firebaseLoaded = false;
    }
  } else {
    console.log('[FCM] Not on native platform, Firebase not loaded');
  }
}

/**
 * Configure how notifications appear when the app is in the foreground.
 * Must be called once at module load so it applies before any message arrives.
 */
ExpoNotifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/** Create Android notification channel (safe to call multiple times). */
async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await ExpoNotifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: 'Boracle Notifications',
    importance: ExpoNotifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
  });
}

/** Show in-app banner notification (used for foreground FCM messages). */
async function showInAppBanner(
  type: NotificationType,
  title: string,
  body: string | undefined,
  data?: Record<string, unknown>,
): Promise<void> {
  const prefs = await getNotificationPreferences();
  if (!prefs.enabled) return;

  const normalizedCategory = String(data?.category ?? data?.type ?? '').toLowerCase();
  const isCritical = ['critical', 'urgent', 'emergency'].some((key) =>
    normalizedCategory.includes(key) || String(data?.severity ?? '').toLowerCase().includes(key)
  );
  const isGoal = normalizedCategory.includes('goal');
  const isSync = normalizedCategory.includes('sync') || normalizedCategory.includes('upload');
  const isDevice = normalizedCategory.includes('device') || normalizedCategory.includes('source');
  const isHealth = normalizedCategory.includes('health') || normalizedCategory.includes('vital') || normalizedCategory.includes('alert');

  if (isCritical && !prefs.criticalAlerts) return;
  if (isGoal && !prefs.goalAlerts) return;
  if (isSync && !prefs.syncAlerts) return;
  if (isDevice && !prefs.deviceAlerts) return;
  if (isHealth && !prefs.healthAlerts) return;
  if (isWithinQuietHours(prefs) && !(isCritical && prefs.criticalAlerts)) return;

  const screen = data?.screen as string | undefined;
  const params = data?.params as string | undefined;

  let navigationCallback: (() => void) | undefined;
  if (screen) {
    const normalizedScreen = screen.charAt(0).toLowerCase() + screen.slice(1);
    let path = `/${normalizedScreen}`;
    if (params) {
      try {
        const parsedParams = JSON.parse(params);
        const queryString = Object.entries(parsedParams)
          .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
          .join('&');
        if (queryString) path += `?${queryString}`;
      } catch {
        // ignore
      }
    }
    navigationCallback = () => {
      try {
        const { router } = require('expo-router');
        router.push(path as any);
      } catch (e) {
        console.warn('[FCM] Failed to navigate:', e);
      }
    };
  }

  showCustomBanner({
    type,
    title,
    body,
    icon: type === 'Health' ? 'heart' : type === 'Device' ? 'bluetooth' : type === 'Reminder' ? 'notifications' : 'information-circle',
    iconColor: type === 'Health' ? '#ef4444' : type === 'Device' ? '#3b82f6' : type === 'Reminder' ? '#22c55e' : '#6366f1',
    backgroundColor: type === 'Health' ? '#fef2f2' : type === 'Device' ? '#eff6ff' : type === 'Reminder' ? '#f0fdf4' : '#f5f3ff',
    onPress: navigationCallback,
  });
}

function logMessage(prefix: string, payload: unknown) {
  // Keep logs for dev-client verification.
  // eslint-disable-next-line no-console
  console.log(`[FCM] ${prefix}`, payload);
}

/** Returns a stable per-installation device ID, creating one if needed. */
export async function getOrCreateDeviceId(): Promise<string> {
  let deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId = `${Platform.OS}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await AsyncStorage.setItem(DEVICE_ID_KEY, deviceId);
  }
  return deviceId;
}

/** Register or refresh the FCM token in the backend. */
async function registerTokenWithBackend(token: string): Promise<void> {
  try {
    const deviceId = await getOrCreateDeviceId();
    await apiCall('/users/me/fcm-tokens', {
      method: 'POST',
      body: JSON.stringify({
        deviceId,
        token,
      }),
    });
    logMessage('token-registered-backend', { deviceId });
  } catch (error) {
    // Non-critical — the token will be retried on next init.
    // eslint-disable-next-line no-console
    console.warn('[FCM] Failed to register token with backend', error);
  }
}

/** Deactivate the FCM token in the backend (call on logout). */
export async function deregisterTokenFromBackend(): Promise<void> {
  try {
    const deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (!deviceId) return;
    await apiCall(`/users/me/fcm-tokens/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
    });
    logMessage('token-deregistered-backend', { deviceId });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn('[FCM] Failed to deregister token from backend', error);
  }
}

export async function initPushNotifications() {
  if (initialized) return;

  // Initialize Firebase (lazy load)
  initializeFirebase();
  
  // Skip Firebase init on Expo Go or if Firebase not available
  if (!firebaseLoaded || !getMessaging) {
    console.log('[FCM] Firebase not available (Expo Go?), skipping FCM init');
    initialized = true;
    return;
  }
  
  initialized = true;

  try {
    // Ensure Android channel exists before any notification is shown
    await ensureAndroidChannel();

    const messagingInstance = getMessaging();

    // Setup background handler first so it is ready before app transitions
    setBackgroundMessageHandler(messagingInstance, async (remoteMessage: any) => {
      logMessage('background-message', {
        platform: Platform.OS,
        messageId: remoteMessage.messageId,
        data: remoteMessage.data,
        notification: remoteMessage.notification,
      });
      // Show local notification for both notification-messages and data-only messages
      const title = remoteMessage.notification?.title ?? (remoteMessage.data?.title ? String(remoteMessage.data.title) : undefined);
      const body = remoteMessage.notification?.body ?? (remoteMessage.data?.body ? String(remoteMessage.data.body) : undefined);
      if (title || body) {
        showInAppBanner('System', title!, body, remoteMessage.data as Record<string, unknown>);
      }
    });

    // Request expo-notifications permission (required for Android 13+ and iOS)
    await ExpoNotifications.requestPermissionsAsync();

    const authStatus = await requestPermission(messagingInstance);
    logMessage('permission-status', authStatus);

    const token = await getToken(messagingInstance);
    if (token) {
      await AsyncStorage.setItem(FCM_TOKEN_KEY, token);
      logMessage('token', token);

      // Only attempt to register with backend if we have a valid access token
      const accessToken = await getAccessToken();
      if (accessToken) {
        await registerTokenWithBackend(token);
      }
    }

    onTokenRefresh(messagingInstance, async (newToken: string) => {
      await AsyncStorage.setItem(FCM_TOKEN_KEY, newToken);
      logMessage('token-refresh', newToken);

      const accessToken = await getAccessToken();
      if (accessToken) {
        await registerTokenWithBackend(newToken);
      }
    });

    foregroundUnsubscribe = onMessage(messagingInstance, async (remoteMessage: any) => {
      logMessage('foreground-message', {
        messageId: remoteMessage.messageId,
        data: remoteMessage.data,
        notification: remoteMessage.notification,
      });
      // FCM suppresses notification UI when app is in foreground — show it manually
      const { title, body } = remoteMessage.notification ?? {};
      if (title || body) {
        showInAppBanner('System', title!, body, remoteMessage.data as Record<string, unknown>);
      }
    });

    openedUnsubscribe = onNotificationOpenedApp(messagingInstance, (remoteMessage: any) => {
      logMessage('opened-from-background', {
        messageId: remoteMessage.messageId,
        data: remoteMessage.data,
      });
    });

    const initialNotification = await getInitialNotification(messagingInstance);
    if (initialNotification) {
      logMessage('opened-from-quit', {
        messageId: initialNotification.messageId,
        data: initialNotification.data,
      });
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn('[FCM] init failed', error);
  }
}

export function cleanupPushNotifications() {
  foregroundUnsubscribe?.();
  openedUnsubscribe?.();
  foregroundUnsubscribe = null;
  openedUnsubscribe = null;
  initialized = false;
}

export async function getCachedFcmToken(): Promise<string | null> {
  return AsyncStorage.getItem(FCM_TOKEN_KEY);
}

/** Register cached token (if any) with backend. Useful to call after user login. */
export async function registerCachedTokenWithBackend(): Promise<void> {
  const token = await getCachedFcmToken();
  if (!token) return;

  await registerTokenWithBackend(token);
}

