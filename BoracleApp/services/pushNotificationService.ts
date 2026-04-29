/**
 * Enhanced Push Notification Service
 * 
 * Xử lý FCM notifications trong 3 trạng thái:
 * 1. Foreground - Hiển thị custom banner
 * 2. Background - System notification, xử lý navigation khi tap
 * 3. Quit/Killed - System notification, xử lý navigation khi tap
 * 
 * CRITICAL POINTS:
 * - getInitialNotification: Xử lý khi app mở từ trạng thái killed
 * - POST_NOTIFICATIONS permission: Android 13+ yêu cầu xin quyền thủ công
 * - actionParams: JSON.parse trước khi đưa vào navigation
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getMessaging,
  requestPermission,
  getToken,
  onTokenRefresh,
  onMessage,
  onNotificationOpenedApp,
  getInitialNotification,
  setBackgroundMessageHandler,
} from '@react-native-firebase/messaging';
import * as ExpoNotifications from 'expo-notifications';
import { apiCall } from './apiClient';
import { getAccessToken } from './tokenManager';
import { FCMNotificationData } from '@/domains/notifications/models';
import {
  handleFCMNotification,
  handleInitialNotification,
  handleBackgroundNotification,
  registerNotificationHandler,
} from '@/domains/notifications/NotificationHandler';

// Android Notification Channel IDs
const ANDROID_CHANNEL_DEFAULT = 'boracle_fcm_default';
const ANDROID_CHANNEL_HEALTH = 'boracle_health_alerts';
const ANDROID_CHANNEL_DEVICE = 'boracle_device_alerts';
const ANDROID_CHANNEL_REMINDER = 'boracle_reminders';

// Feature flag
const DISABLE_REMOTE_PUSH =
  String(process.env.EXPO_PUBLIC_DISABLE_REMOTE_PUSH || '').toLowerCase() === 'true';

// DEBUG: Log the flag status
console.log('[FCM] DISABLE_REMOTE_PUSH flag:', DISABLE_REMOTE_PUSH);
console.log('[FCM] EXPO_PUBLIC_DISABLE_REMOTE_PUSH env:', process.env.EXPO_PUBLIC_DISABLE_REMOTE_PUSH);

// Storage keys
const FCM_TOKEN_KEY = 'FCM_DEVICE_TOKEN_V1';
const DEVICE_ID_KEY = 'APP_DEVICE_ID_V1';

/**
 * Configure notification handler for foreground notifications
 */
ExpoNotifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: false, // Chặn notification mặc định trong foreground
    shouldShowList: false,
  }),
});

/**
 * Setup Android notification channels với độ ưu tiên phù hợp
 * HEALTH alerts có độ ưu tiên cao nhất (High Priority)
 */
async function setupAndroidNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;

  try {
    // Default channel
    await ExpoNotifications.setNotificationChannelAsync(ANDROID_CHANNEL_DEFAULT, {
      name: 'Boracle Notifications',
      importance: ExpoNotifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      sound: 'default',
      enableVibration: true,
      lockscreenVisibility: ExpoNotifications.AndroidVisibility.PUBLIC,
    });

    // Health alerts channel - HIGH PRIORITY cho thông báo sức khỏe
    await ExpoNotifications.setNotificationChannelAsync(ANDROID_CHANNEL_HEALTH, {
      name: 'Health Alerts',
      description: 'Critical health alerts and warnings',
      importance: ExpoNotifications.AndroidImportance.MAX, // MAX = High priority
      vibrationPattern: [0, 500, 200, 500, 200, 500],
      sound: 'default',
      enableVibration: true,
      lockscreenVisibility: ExpoNotifications.AndroidVisibility.PUBLIC,
      bypassDnd: true, // Bypass Do Not Disturb
    });

    // Device alerts channel
    await ExpoNotifications.setNotificationChannelAsync(ANDROID_CHANNEL_DEVICE, {
      name: 'Device Alerts',
      description: 'Device connection and sync alerts',
      importance: ExpoNotifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      sound: 'default',
      enableVibration: true,
      lockscreenVisibility: ExpoNotifications.AndroidVisibility.PUBLIC,
      bypassDnd: true,
    });

    // Reminder channel
    await ExpoNotifications.setNotificationChannelAsync(ANDROID_CHANNEL_REMINDER, {
      name: 'Reminders',
      description: 'Regular reminders and updates',
      importance: ExpoNotifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 250, 250, 250],
      sound: 'default',
      enableVibration: true,
      lockscreenVisibility: ExpoNotifications.AndroidVisibility.PUBLIC,
    });

    console.log('[FCM] Android notification channels setup complete');
  } catch (error) {
    console.warn('[FCM] Failed to setup notification channels:', error);
  }
}

/**
 * Request notification permissions
 * CRITICAL: Android 13+ requires manual permission request for POST_NOTIFICATIONS
 */
async function requestNotificationPermissions(): Promise<boolean> {
  try {
    // Expo notifications permission
    const expoStatus = await ExpoNotifications.requestPermissionsAsync();
    console.log('[FCM] Expo notification permission:', expoStatus.granted);

    // Firebase Cloud Messaging permission
    const messagingInstance = getMessaging();
    const fcmStatus = await requestPermission(messagingInstance);
    console.log('[FCM] FCM permission status:', fcmStatus);

    // For Android 13+, we need to check the result
    if (Platform.OS === 'android') {
      if (expoStatus.granted) {
        return true;
      }
      
      // If Android 13+ denied or not determined, try requesting again
      // The system will show the permission dialog
      if (!expoStatus.granted) {
        console.log('[FCM] Android notification permission not granted');
        return false;
      }
    }

    return expoStatus.granted || fcmStatus === 1; // 1 = AUTHORIZED
  } catch (error) {
    console.warn('[FCM] Permission request failed:', error);
    return false;
  }
}

/**
 * Get the appropriate channel ID based on notification type
 */
function getChannelIdForType(type?: string): string {
  switch (type?.toUpperCase()) {
    case 'HEALTH':
      return ANDROID_CHANNEL_HEALTH;
    case 'DEVICE':
      return ANDROID_CHANNEL_DEVICE;
    case 'REMINDER':
      return ANDROID_CHANNEL_REMINDER;
    default:
      return ANDROID_CHANNEL_DEFAULT;
  }
}

/**
 * Show a local notification for foreground FCM messages
 * CRITICAL: Custom banner sẽ được hiển thị bởi NotificationHandler
 */
async function showForegroundNotification(
  title: string | undefined,
  body: string | undefined,
  data?: Record<string, string>
): Promise<void> {
  const fcmData = data as FCMNotificationData;
  const channelId = getChannelIdForType(fcmData?.type);

  // CRITICAL: Trong foreground, chúng ta KHÔNG hiển thị system notification
  // Thay vào đó, NotificationHandler sẽ hiển thị custom banner
  // Nhưng chúng ta vẫn cần trigger notification event để handler nhận được
  
  // The custom banner is shown via handleFCMNotification in foreground mode
  console.log('[FCM] Foreground notification received:', { title, body, type: fcmData?.type });
}

/**
 * Show local notification for background/quit state
 */
async function showBackgroundNotification(
  title: string | undefined,
  body: string | undefined,
  data?: Record<string, string>
): Promise<void> {
  const fcmData = data as FCMNotificationData;
  const channelId = getChannelIdForType(fcmData?.type);

  // Use Expo Notifications to display the notification
  await ExpoNotifications.scheduleNotificationAsync({
    content: {
      title: title ?? 'Boracle',
      body: body ?? '',
      data: fcmData ?? {},
      sound: true,
      priority: fcmData?.type === 'HEALTH' 
        ? ExpoNotifications.AndroidNotificationPriority.HIGH 
        : ExpoNotifications.AndroidNotificationPriority.DEFAULT,
      ...(Platform.OS === 'android' && {
        channelId,
        autoDismiss: true,
        sticky: false,
      }),
    },
    trigger: null, // Immediate
  });
}

/**
 * Register or refresh the FCM token with backend
 */
async function registerTokenWithBackend(token: string): Promise<void> {
  try {
    console.log('[FCM] Registering token with backend...');
    const deviceId = await getOrCreateDeviceId();
    console.log('[FCM] Device ID:', deviceId);
    console.log('[FCM] Token to register:', token.substring(0, 30) + '...');
    
    const response = await apiCall('/users/me/fcm-tokens', {
      method: 'POST',
      body: JSON.stringify({
        deviceId,
        token,
        platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID',
      }),
    });
    console.log('[FCM] Token registered with backend SUCCESS:', { deviceId, response });
  } catch (error) {
    // Non-critical - will retry on next init
    console.error('[FCM] Failed to register token with backend:', error);
  }
}

/**
 * Deregister FCM token from backend (call on logout)
 */
export async function deregisterTokenFromBackend(): Promise<void> {
  try {
    const deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (!deviceId) return;

    await apiCall(`/users/me/fcm-tokens/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
    });
    console.log('[FCM] Token deregistered from backend');
  } catch (error) {
    console.warn('[FCM] Failed to deregister token:', error);
  }
}

/**
 * Get or create a stable device ID
 */
export async function getOrCreateDeviceId(): Promise<string> {
  let deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId = `${Platform.OS}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await AsyncStorage.setItem(DEVICE_ID_KEY, deviceId);
  }
  return deviceId;
}

/**
 * Get cached FCM token
 */
export async function getCachedFcmToken(): Promise<string | null> {
  return AsyncStorage.getItem(FCM_TOKEN_KEY);
}

/**
 * Register cached token with backend (call after login)
 */
export async function registerCachedTokenWithBackend(): Promise<void> {
  if (DISABLE_REMOTE_PUSH) return;

  const token = await getCachedFcmToken();
  if (!token) {
    console.log('[FCM] No cached token to register');
    return;
  }

  const accessToken = await getAccessToken();
  if (accessToken) {
    await registerTokenWithBackend(token);
  }
}

// State tracking
let initialized = false;
let foregroundUnsubscribe: (() => void) | null = null;
let openedUnsubscribe: (() => void) | null = null;
let notificationResponseSubscription: ReturnType<typeof ExpoNotifications.addNotificationReceivedListener> | null = null;

/**
 * Initialize push notifications
 * Call this once at app startup
 */
export async function initPushNotifications(): Promise<void> {
  console.log('[FCM] initPushNotifications called');
  console.log('[FCM] DISABLE_REMOTE_PUSH check:', DISABLE_REMOTE_PUSH);
  
  if (DISABLE_REMOTE_PUSH) {
    console.log('[FCM] Remote push disabled - skipping initialization');
    return;
  }

  if (initialized) {
    console.log('[FCM] Already initialized');
    return;
  }
  
  console.log('[FCM] Starting initialization...');
  initialized = true;

  try {
    // 1. Setup Android notification channels
    await setupAndroidNotificationChannels();

    // 2. Register notification handler for navigation
    registerNotificationHandler();

    const messagingInstance = getMessaging();

    // 3. Setup background message handler FIRST
    // This is CRITICAL - must be set before any other handlers
    setBackgroundMessageHandler(messagingInstance, async (remoteMessage) => {
      console.log('[FCM] Background message received:', remoteMessage.messageId);
      
      const title = remoteMessage.notification?.title ?? 
        (remoteMessage.data?.title ? String(remoteMessage.data.title) : undefined);
      const body = remoteMessage.notification?.body ?? 
        (remoteMessage.data?.body ? String(remoteMessage.data.body) : undefined);
      
      if (title || body) {
        await showBackgroundNotification(title, body, remoteMessage.data as Record<string, string>);
      }

      // Also trigger notification handler for any foreground-like processing
      await handleFCMNotification(
        remoteMessage.data as FCMNotificationData,
        'background'
      );
    });

    // 4. Request permissions (Android 13+ requires POST_NOTIFICATIONS)
    await requestNotificationPermissions();

    // 5. Get and store FCM token
    console.log('[FCM] Step 5: Getting FCM token...');
    try {
      const token = await getToken(messagingInstance);
      console.log('[FCM] Token result:', token ? `Got token: ${token.substring(0, 30)}...` : 'No token returned');
      
      if (token) {
        await AsyncStorage.setItem(FCM_TOKEN_KEY, token);
        console.log('[FCM] Token obtained:', token.substring(0, 20) + '...');
        console.log('[FCM] Full token:', token);

        // Register with backend if user is logged in
        const accessToken = await getAccessToken();
        console.log('[FCM] Access token available:', !!accessToken);
        if (accessToken) {
          await registerTokenWithBackend(token);
        }
      } else {
        console.log('[FCM] WARNING: No FCM token received!');
      }
    } catch (tokenError) {
      console.error('[FCM] ERROR getting token:', tokenError);
    }

    // 6. Handle token refresh
    onTokenRefresh(messagingInstance, async (newToken) => {
      await AsyncStorage.setItem(FCM_TOKEN_KEY, newToken);
      console.log('[FCM] Token refreshed');

      const accessToken = await getAccessToken();
      if (accessToken) {
        await registerTokenWithBackend(newToken);
      }
    });

    // 7. FOREGROUND handler - CRITICAL for custom banner
    foregroundUnsubscribe = onMessage(messagingInstance, async (remoteMessage) => {
      console.log('[FCM] Foreground message received:', remoteMessage.messageId);
      console.log('[FCM] Foreground message data:', JSON.stringify(remoteMessage.data));
      console.log('[FCM] Foreground message notification:', JSON.stringify(remoteMessage.notification));
      
      // CRITICAL: Chặn notification mặc định trong foreground
      // Thay vào đó hiển thị custom banner qua NotificationHandler
      await handleFCMNotification(
        remoteMessage.data as FCMNotificationData,
        'foreground',
        { 
          title: remoteMessage.notification?.title,
          body: remoteMessage.notification?.body,
        }
      );
    });

    // 8. BACKGROUND handler - when user taps notification while app is in background
    openedUnsubscribe = onNotificationOpenedApp(messagingInstance, (remoteMessage) => {
      console.log('[FCM] App opened from background:', remoteMessage.messageId);
      console.log('[FCM] Background message data:', JSON.stringify(remoteMessage.data));
      
      // CRITICAL: Handle navigation when app comes from background
      handleBackgroundNotification(remoteMessage.data as FCMNotificationData);
    });

    // 9. CRITICAL: Handle notification tap when app was KILLED/QUIT
    // This is the most common bug - MUST be handled properly
    const initialNotification = await getInitialNotification(messagingInstance);
    if (initialNotification) {
      console.log('[FCM] App opened from killed state:', initialNotification.messageId);
      console.log('[FCM] Killed state message data:', JSON.stringify(initialNotification.data));
      
      // CRITICAL: Small delay to ensure navigation is ready
      setTimeout(() => {
        handleInitialNotification(initialNotification.data as FCMNotificationData);
      }, 100);
    } else {
      console.log('[FCM] No initial notification (app opened normally)');
    }

    // 10. Also listen to Expo notification responses for local notifications
    notificationResponseSubscription = ExpoNotifications.addNotificationReceivedListener(
      (notification) => {
        console.log('[FCM] Expo notification received:', notification.request.identifier);
      }
    );

    initialized = true;
    console.log('[FCM] Initialization complete');
  } catch (error) {
    console.warn('[FCM] Initialization failed:', error);
  }
}

/**
 * Cleanup push notification handlers
 * Call on app unmount or logout
 */
export function cleanupPushNotifications(): void {
  console.log('[FCM] Cleaning up');

  if (foregroundUnsubscribe) {
    foregroundUnsubscribe();
    foregroundUnsubscribe = null;
  }

  if (openedUnsubscribe) {
    openedUnsubscribe();
    openedUnsubscribe = null;
  }

  if (notificationResponseSubscription) {
    notificationResponseSubscription.remove();
    notificationResponseSubscription = null;
  }

  initialized = false;
}

/**
 * Check if push notifications are initialized
 */
export function isPushNotificationsInitialized(): boolean {
  return initialized;
}
