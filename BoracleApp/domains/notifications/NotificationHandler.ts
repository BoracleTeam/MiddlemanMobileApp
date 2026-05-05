/**
 * NotificationHandler
 * 
 * Quản lý tất cả notification events từ FCM trong 3 trạng thái:
 * 1. Foreground - App đang mở
 * 2. Background - App đang chạy ngầm  
 * 3. Quit/Killed - App đã bị đóng hoàn toàn
 * 
 * CRITICAL: Xử lý getInitialNotification để đảm bảo user nhấn vào notification
 * khi app đang ở trạng thái killed vẫn nhảy đúng màn hình.
 */

import { router } from 'expo-router';
import { Platform } from 'react-native';
import type { RelativePathString } from 'expo-router';
import {
  FCMNotificationData,
  NotificationAction,
  NotificationDisplayConfig,
  NotificationType,
  NOTIFICATION_DISPLAY_CONFIG,
  extractNotificationAction,
  mapApiTypeToNotificationType,
} from './models';
import { showCustomBanner } from '@/domains/notifications/components/NotificationBanner';

/** Global reference for navigation handler - set by app entry point */
let navigationHandler: ((action: NotificationAction) => void) | null = null;

/**
 * Set navigation handler - call this once at app startup
 */
export function setNotificationNavigationHandler(
  handler: (action: NotificationAction) => void
): void {
  navigationHandler = handler;
}

/**
 * Navigate to screen based on notification action
 * Handles all navigation scenarios including nested routes
 */
export function navigateFromNotification(action: NotificationAction): void {
  console.log('[NotificationHandler] navigateFromNotification called with action:', action);
  
  if (!action.screen) {
    console.log('[NotificationHandler] No screen in action, skipping');
    return;
  }

  const { screen, params } = action;

  // Map notification screen names to app routes
  const routeMap: Record<string, string> = {
    // Direct routes
    'Notifications': '/notifications',
    'Vitals': '/(tabs)/vitals',
    'Devices': '/(tabs)/devices',
    'Profile': '/(tabs)/profile',
    'Home': '/(tabs)',
    'home': '/(tabs)',
    
    // Detail routes with params
    'VitalsDetail': '/vitals/[metricKey]',
    'DeviceInfo': '/profile-actions/connected-devices',
    'NotificationDetail': '/notifications',
    
    // Health data detail
    'HeartRateDetail': '/vitals/heart_rate',
    'BloodPressureDetail': '/vitals/blood_pressure',
    'OxygenDetail': '/vitals/blood_oxygen',
    'TemperatureDetail': '/vitals/body_temperature',
    'StepsDetail': '/vitals/step_count',
  };

  const route = routeMap[screen];
  console.log('[NotificationHandler] Screen mapping:', { screen, route });
  
  if (!route) {
    console.warn('[NotificationHandler] Unknown screen:', screen);
    router.push('/notifications');
    return;
  }

  console.log('[NotificationHandler] Navigating to:', route, 'with params:', params);
  
  // Handle routes with path params (like [metricKey])
  if (route.includes('[') && params) {
    // For dynamic routes, use push with params
    router.push({
      pathname: route as RelativePathString,
      params: params as Record<string, string>,
    });
  } else {
    router.push(route as RelativePathString);
  }
  
  console.log('[NotificationHandler] router.push completed');
}

/**
 * Get display configuration based on notification type
 */
export function getDisplayConfig(type: NotificationType): NotificationDisplayConfig {
  return NOTIFICATION_DISPLAY_CONFIG[type] || NOTIFICATION_DISPLAY_CONFIG.System;
}

/**
 * Parse notification data to extract type
 */
export function parseNotificationType(data: FCMNotificationData): NotificationType {
  return mapApiTypeToNotificationType(data.type);
}

/**
 * Main handler for incoming FCM notifications
 * Called from all 3 app states (foreground, background, killed)
 */
export async function handleFCMNotification(
  data: FCMNotificationData,
  source: 'foreground' | 'background' | 'initial',
  notificationData?: { title?: string; body?: string }
): Promise<void> {
  console.log(`[NotificationHandler] ${source} notification received:`, data);
  console.log(`[NotificationHandler] notification payload:`, notificationData);

  const type = parseNotificationType(data);
  console.log('[NotificationHandler] Parsed type:', type);
  
  const displayConfig = getDisplayConfig(type);
  const action = extractNotificationAction(data);
  console.log('[NotificationHandler] Extracted action:', action);

  // Log the action for debugging
  if (action) {
    console.log('[NotificationHandler] Navigation action:', action);
  }

  switch (source) {
    case 'foreground':
      // FOREGROUND: Hiển thị custom banner thay vì system notification
      // Ưu tiên lấy title từ notification payload, fallback vào data hoặc default
      const title = notificationData?.title || data.title || getDefaultTitle(type);
      const body = notificationData?.body || data.body || '';
      
      console.log('[NotificationHandler] Displaying banner with:', { title, body, type });
      console.log('[NotificationHandler] Action before passing to banner:', action);
      
      showCustomBanner({
        type,
        title,
        body,
        icon: displayConfig.icon,
        iconColor: displayConfig.iconColor,
        backgroundColor: displayConfig.backgroundColor,
        onPress: () => {
          console.log('[NotificationHandler] onPress callback called, action:', action);
          if (action && navigationHandler) {
            console.log('[NotificationHandler] Using navigationHandler');
            navigationHandler(action);
          } else if (action) {
            console.log('[NotificationHandler] Calling navigateFromNotification');
            navigateFromNotification(action);
          } else {
            console.log('[NotificationHandler] No action, fallback to /notifications');
            router.push('/notifications');
          }
        },
      });
      break;

    case 'background':
    case 'initial':
      // BACKGROUND/KILLED: System notification đã được hiển thị bởi FCM
      // Chỉ cần handle navigation khi user nhấn vào notification
      // Action sẽ được xử lý bởi onNotificationOpenedApp hoặc getInitialNotification
      console.log('[NotificationHandler] Background/Initial - notification will be handled by system');
      break;
  }
}

/**
 * Get default title based on notification type
 */
function getDefaultTitle(type: NotificationType): string {
  switch (type) {
    case 'Health':
      return 'Health Alert';
    case 'Device':
      return 'Device Update';
    case 'Reminder':
      return 'Reminder';
    case 'System':
      return 'System Notification';
    default:
      return 'Notification';
  }
}

/**
 * Handle notification when app is opened from killed state
 * CRITICAL: This handles the case when user taps notification while app is completely closed
 */
export async function handleInitialNotification(
  data: FCMNotificationData | null
): Promise<void> {
  if (!data) {
    console.log('[NotificationHandler] No initial notification data');
    return;
  }

  console.log('[NotificationHandler] App opened from killed state via notification:', data);
  
  // Small delay to ensure navigation is ready
  await new Promise(resolve => setTimeout(resolve, 100));
  
  const action = extractNotificationAction(data);
  
  if (action && navigationHandler) {
    navigationHandler(action);
  } else if (action) {
    navigateFromNotification(action);
  } else {
    // Default to notifications screen
    router.push('/notifications');
  }
}

/**
 * Handle notification when app is in background and user taps it
 * CRITICAL: This is called by onNotificationOpenedApp
 */
export function handleBackgroundNotification(
  data: FCMNotificationData
): void {
  console.log('[NotificationHandler] App opened from background via notification:', data);
  
  const action = extractNotificationAction(data);
  
  if (action && navigationHandler) {
    navigationHandler(action);
  } else if (action) {
    navigateFromNotification(action);
  } else {
    router.push('/notifications');
  }
}

/**
 * Register navigation handler with the notification system
 * Call this in your app's root layout or navigation setup
 */
export function registerNotificationHandler(): void {
  setNotificationNavigationHandler((action) => {
    console.log('[NotificationHandler] Handling navigation:', action);
    navigateFromNotification(action);
  });
}
