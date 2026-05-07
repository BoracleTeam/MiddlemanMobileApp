/**
 * NotificationEngine.ts
 *
 * Notification Engine cho Local Notifications và Alert Modals.
 * Sử dụng Expo Notifications để hiển thị local notifications.
 *
 * Responsibilities:
 * 1. Bắn Local Notification (kể cả khi app closed/background)
 * 2. Bắn Event về EventBus cho UI (khi app đang mở)
 * 3. Quản lý notification channels (Android)
 * 4. Handle notification actions
 *
 * Kiến trúc:
 * - App open → Show Modal Alert (qua EventBus)
 * - App closed/background → Show Local Notification
 */

import { Platform, AppState, AppStateStatus } from 'react-native';
import * as ExpoNotifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { eventBus, EVENT_TYPES, SystemEvent, AlertSeverity } from './GlobalEventBus';

// ─── Constants ────────────────────────────────────────────────────────────────

const ANDROID_CHANNEL_ID = 'boracle_system_alerts';
const NOTIFICATION_CATEGORY_ID = 'system_alert';
const BADGE_COUNT_KEY = '@notification_badge_count';

// ─── Types ────────────────────────────────────────────────────────────────────

export type NotificationPriority = 'low' | 'normal' | 'high' | 'urgent';
export type NotificationChannel = 'device_alerts' | 'health_alerts' | 'sync_status' | 'system';

export interface NotificationPayload {
  id?: string;
  title: string;
  body: string;
  type: string;
  data?: Record<string, any>;
  priority?: NotificationPriority;
  channel?: NotificationChannel;
  sound?: boolean;
  vibrate?: boolean;
  badge?: number;
  ongoing?: boolean;
  autoDismiss?: number;
}

export interface NotificationAction {
  id: string;
  title: string;
  data?: any;
}

export interface Notification {
  id: string;
  payload: NotificationPayload;
  timestamp: number;
  dismissed: boolean;
}

// ─── Notification Templates ───────────────────────────────────────────────────

export const NOTIFICATION_TEMPLATES = {
  LOW_BATTERY: (deviceName: string, level: number): NotificationPayload => ({
    title: 'Low Battery Warning',
    body: `${deviceName} battery is at ${level}%. Please charge soon.`,
    type: EVENT_TYPES.LOW_BATTERY,
    priority: level <= 5 ? 'urgent' : 'high',
    channel: 'device_alerts',
  }),

  ABNORMAL_HEART_RATE: (heartRate: number, isHigh: boolean): NotificationPayload => ({
    title: 'Abnormal Heart Rate Detected',
    body: isHigh
      ? `Heart rate is unusually high: ${heartRate} BPM`
      : `Heart rate is unusually low: ${heartRate} BPM`,
    type: EVENT_TYPES.ABNORMAL_HEART_RATE,
    priority: 'urgent',
    channel: 'health_alerts',
    sound: true,
    vibrate: true,
  }),

  CONNECTION_LOST: (deviceName: string): NotificationPayload => ({
    title: 'Device Disconnected',
    body: `Lost connection to ${deviceName}. Check if device is in range.`,
    type: EVENT_TYPES.CONNECTION_LOST,
    priority: 'normal',
    channel: 'device_alerts',
  }),

  SYNC_COMPLETE: (count: number): NotificationPayload => ({
    title: 'Sync Complete',
    body: `${count} records synced successfully.`,
    type: EVENT_TYPES.SYNC_COMPLETE,
    priority: 'low',
    channel: 'sync_status',
    autoDismiss: 5,
  }),

  SYNC_FAILED: (retryable: boolean): NotificationPayload => ({
    title: 'Sync Failed',
    body: retryable
      ? 'Sync failed. Will retry automatically.'
      : 'Sync failed. Please check your connection.',
    type: EVENT_TYPES.SYNC_FAILED,
    priority: retryable ? 'low' : 'high',
    channel: 'sync_status',
  }),

  CRITICAL_ALERT: (message: string): NotificationPayload => ({
    title: 'Critical Alert',
    body: message,
    type: EVENT_TYPES.CRITICAL_ALERT,
    priority: 'urgent',
    channel: 'health_alerts',
    sound: true,
    vibrate: true,
  }),
} as const;

// ─── Event Types ─────────────────────────────────────────────────────────────

type NotificationTapCallback = (notification: Notification) => void;
type NotificationActionCallback = (notification: Notification, action: NotificationAction) => void;

// ─── Notification Engine ──────────────────────────────────────────────────────

class NotificationEngine {
  private isInitialized: boolean = false;
  private pendingNotifications: Notification[] = [];
  private tapCallbacks: NotificationTapCallback[] = [];
  private actionCallbacks: NotificationActionCallback[] = [];
  private appState: AppStateStatus = 'active';
  private foregroundSubscription: ExpoNotifications.Subscription | null = null;
  private backgroundSubscription: ExpoNotifications.Subscription | null = null;

  constructor() {
    this._setupAppStateListener();
    this._setupEventBusIntegration();
  }

  /**
   * Initialize the notification engine
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      console.log('[NotificationEngine] Already initialized');
      return;
    }

    console.log('[NotificationEngine] Initializing...');

    try {
      // Request permissions
      const { status } = await ExpoNotifications.requestPermissionsAsync();
      if (status !== 'granted') {
        console.warn('[NotificationEngine] Notification permission denied');
        return;
      }

      // Setup Android channel
      if (Platform.OS === 'android') {
        await ExpoNotifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
          name: 'System Alerts',
          importance: ExpoNotifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250, 250, 250],
        });
      }

      // Setup notification categories
      await ExpoNotifications.setNotificationCategoryAsync(NOTIFICATION_CATEGORY_ID, [
        {
          actionId: 'view',
          title: 'View',
          buttonTitle: 'View',
          identifier: 'view',
          options: { opensAppToForeground: true },
        },
        {
          actionId: 'dismiss',
          title: 'Dismiss',
          buttonTitle: 'Dismiss',
          identifier: 'dismiss',
          options: { opensAppToForeground: false },
        },
      ]);

      // Listen to foreground notifications
      this.foregroundSubscription = ExpoNotifications.addNotificationReceivedListener(
        (notification) => {
          this._handleForegroundNotification(notification);
        }
      );

      // Listen to notification responses (tap)
      this.backgroundSubscription = ExpoNotifications.addNotificationResponseReceivedListener(
        (response) => {
          this._handleNotificationTap(response);
        }
      );

      this.isInitialized = true;
      console.log('[NotificationEngine] Initialized successfully');
    } catch (error) {
      console.error('[NotificationEngine] Initialize failed:', error);
    }
  }

  /**
   * Show a notification
   */
  async show(payload: NotificationPayload): Promise<string> {
    const id = payload.id || `notif_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const notification: Notification = {
      id,
      payload: { ...payload, id },
      timestamp: Date.now(),
      dismissed: false,
    };

    // Check if app is in foreground
    if (this.appState === 'active') {
      // App is open → Emit to EventBus for Modal Alert instead
      console.log('[NotificationEngine] App active, emitting to EventBus instead of notification');
      this._emitToEventBus(notification);
    } else {
      // App is background/closed → Show native notification
      await this._showNativeNotification(notification);
    }

    return id;
  }

  /**
   * Show notification using template
   */
  async showTemplate(
    template: keyof typeof NOTIFICATION_TEMPLATES,
    ...args: any[]
  ): Promise<string> {
    const payload = NOTIFICATION_TEMPLATES[template](...args);
    return this.show(payload);
  }

  /**
   * Cancel a notification
   */
  async cancel(notificationId: string): Promise<void> {
    try {
      await ExpoNotifications.dismissNotificationAsync(notificationId);
    } catch (error) {
      console.warn(`[NotificationEngine] Cancel failed for ${notificationId}:`, error);
    }

    const index = this.pendingNotifications.findIndex(n => n.id === notificationId);
    if (index !== -1) {
      this.pendingNotifications[index].dismissed = true;
    }

    console.log(`[NotificationEngine] Cancelled: ${notificationId}`);
  }

  /**
   * Cancel all notifications
   */
  async cancelAll(): Promise<void> {
    try {
      await ExpoNotifications.dismissAllNotificationsAsync();
    } catch (error) {
      console.warn('[NotificationEngine] CancelAll failed:', error);
    }

    this.pendingNotifications.forEach(n => n.dismissed = true);
    console.log('[NotificationEngine] Cancelled all notifications');
  }

  /**
   * Set app badge count
   */
  async setBadge(count: number): Promise<void> {
    try {
      await ExpoNotifications.setBadgeCountAsync(count);
      await AsyncStorage.setItem(BADGE_COUNT_KEY, String(count));
    } catch (error) {
      console.warn('[NotificationEngine] setBadge failed:', error);
    }
  }

  /**
   * Get current badge count
   */
  async getBadge(): Promise<number> {
    try {
      return await ExpoNotifications.getBadgeCountAsync();
    } catch (error) {
      return 0;
    }
  }

  /**
   * Subscribe to notification tap events
   */
  onNotificationTap(callback: NotificationTapCallback): () => void {
    this.tapCallbacks.push(callback);
    return () => {
      const index = this.tapCallbacks.indexOf(callback);
      if (index !== -1) this.tapCallbacks.splice(index, 1);
    };
  }

  /**
   * Subscribe to notification action events
   */
  onNotificationAction(callback: NotificationActionCallback): () => void {
    this.actionCallbacks.push(callback);
    return () => {
      const index = this.actionCallbacks.indexOf(callback);
      if (index !== -1) this.actionCallbacks.splice(index, 1);
    };
  }

  /**
   * Get pending notifications
   */
  getPendingNotifications(): Notification[] {
    return this.pendingNotifications.filter(n => !n.dismissed);
  }

  /**
   * Cleanup resources
   */
  cleanup(): void {
    this.foregroundSubscription?.remove();
    this.backgroundSubscription?.remove();
    this.foregroundSubscription = null;
    this.backgroundSubscription = null;
    this.isInitialized = false;
  }

  // ─── Private Methods ───────────────────────────────────────────────────────

  private async _showNativeNotification(notification: Notification): Promise<void> {
    try {
      const importance = this._priorityToImportance(notification.payload.priority || 'normal');

      await ExpoNotifications.scheduleNotificationAsync({
        identifier: notification.id,
        content: {
          title: notification.payload.title,
          body: notification.payload.body,
          data: {
            notificationId: notification.id,
            ...notification.payload.data,
          },
          sound: notification.payload.sound ? 'default' : undefined,
          badge: notification.payload.badge,
          categoryId: NOTIFICATION_CATEGORY_ID,
        },
        trigger: null, // Show immediately
      });

      this.pendingNotifications.push(notification);
      console.log(`[NotificationEngine] Displayed: ${notification.payload.title}`);
    } catch (error) {
      console.error('[NotificationEngine] Display failed:', error);
    }
  }

  private _emitToEventBus(notification: Notification): void {
    const eventType = notification.payload.type;
    const severity = this._priorityToSeverity(notification.payload.priority || 'normal');

    // Emit to global event bus
    eventBus.emit(
      eventType,
      {
        notificationId: notification.id,
        ...notification.payload.data,
      },
      severity,
      'native'
    );

    // Emit generic notification event
    eventBus.emit(
      'notification:shown',
      notification,
      severity,
      'native'
    );

    // Store in pending
    this.pendingNotifications.push(notification);
  }

  private _priorityToImportance(priority: NotificationPriority): ExpoNotifications.AndroidImportance {
    switch (priority) {
      case 'urgent':
        return ExpoNotifications.AndroidImportance.MAX;
      case 'high':
        return ExpoNotifications.AndroidImportance.HIGH;
      case 'normal':
        return ExpoNotifications.AndroidImportance.DEFAULT;
      case 'low':
        return ExpoNotifications.AndroidImportance.LOW;
      default:
        return ExpoNotifications.AndroidImportance.DEFAULT;
    }
  }

  private _priorityToSeverity(priority: NotificationPriority): AlertSeverity {
    switch (priority) {
      case 'urgent':
        return 'critical';
      case 'high':
        return 'warning';
      default:
        return 'info';
    }
  }

  private _setupAppStateListener(): void {
    AppState.addEventListener('change', (state: AppStateStatus) => {
      this.appState = state;
      console.log(`[NotificationEngine] App state changed to: ${state}`);

      if (state === 'active') {
        // App came to foreground - clear badge
        this.setBadge(0);
      }
    });
  }

  private _setupEventBusIntegration(): void {
    // Listen to global events and auto-generate notifications

    eventBus.subscribe(EVENT_TYPES.LOW_BATTERY, (event) => {
      this.showTemplate('LOW_BATTERY', event.data.deviceName, event.data.batteryLevel);
    });

    eventBus.subscribe(EVENT_TYPES.ABNORMAL_HEART_RATE, (event) => {
      this.showTemplate('ABNORMAL_HEART_RATE', event.data.heartRate, event.data.isHigh);
    });

    eventBus.subscribe(EVENT_TYPES.CONNECTION_LOST, (event) => {
      this.showTemplate('CONNECTION_LOST', event.data.deviceName || 'Device');
    });

    eventBus.subscribe(EVENT_TYPES.SYNC_COMPLETE, (event) => {
      this.showTemplate('SYNC_COMPLETE', event.data.recordsSynced);
    });

    eventBus.subscribe(EVENT_TYPES.SYNC_FAILED, (event) => {
      this.showTemplate('SYNC_FAILED', event.data.retryable);
    });

    eventBus.subscribe(EVENT_TYPES.CRITICAL_ALERT, (event) => {
      this.showTemplate('CRITICAL_ALERT', event.data.message);
    });
  }

  private _handleForegroundNotification(notification: ExpoNotifications.Notification): void {
    console.log('[NotificationEngine] Foreground notification received:', notification.request.content.title);
    // Already handled by EventBus integration
  }

  private _handleNotificationTap(response: ExpoNotifications.NotificationResponse): void {
    const notificationRequest = response.notification.request;
    const notificationId = notificationRequest.identifier;
    const data = notificationRequest.content.data as Record<string, any>;

    const notification: Notification = {
      id: notificationId,
      payload: {
        title: notificationRequest.content.title || '',
        body: notificationRequest.content.body || '',
        type: data?.type || 'unknown',
        data: data,
      },
      timestamp: notificationRequest.date,
      dismissed: false,
    };

    console.log(`[NotificationEngine] Notification tapped: ${notificationId}`);

    // Handle action if any
    if (response.actionIdentifier !== ExpoNotifications.NotificationAction.DefaultIdentifier) {
      const action: NotificationAction = {
        id: response.actionIdentifier,
        title: response.actionIdentifier,
        data: data,
      };
      this.actionCallbacks.forEach(cb => cb(notification, action));
    }

    // Notify tap callbacks
    this.tapCallbacks.forEach(cb => cb(notification));
  }
}

// ─── Export Singleton ─────────────────────────────────────────────────────────

export const notificationEngine = new NotificationEngine();

export default notificationEngine;
