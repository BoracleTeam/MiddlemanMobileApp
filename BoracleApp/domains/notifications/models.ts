// API type - matches backend response
export type ApiNotificationType = 'HEALTH' | 'DEVICE' | 'REMINDER' | 'SYSTEM';

// App type - matches current UI code (capitalized)
export type NotificationType = 'Health' | 'Device' | 'Reminder' | 'System';

// Mapping from API type to app type
export const API_TYPE_TO_APP: Record<ApiNotificationType, NotificationType> = {
  HEALTH: 'Health',
  DEVICE: 'Device',
  REMINDER: 'Reminder',
  SYSTEM: 'System',
};

// Mapping from app type to API type
export const APP_TYPE_TO_API: Record<NotificationType, ApiNotificationType> = {
  Health: 'HEALTH',
  Device: 'DEVICE',
  Reminder: 'REMINDER',
  System: 'SYSTEM',
};

// All possible type values for filtering
export const ALL_TYPES: Array<NotificationType | 'All'> = ['All', 'Health', 'Device', 'Reminder', 'System'];

export interface NotificationItem {
  id: number;
  type: NotificationType | string; // Allow raw API type strings
  title: string;
  description: string;
  timestamp: string; // ISO 8601 string from API
  isRead: boolean;
  metadata?: Record<string, string>;
  deviceId?: string;
  actionData?: Record<string, unknown>;
}

// FCM Push Notification Data Structure
export interface FCMNotificationData {
  // Base fields from backend
  type?: string; // HEALTH | DEVICE | REMINDER
  timestamp?: string;
  // Deep linking fields
  screen?: string; // Target screen name (e.g., 'VitalsDetail', 'DeviceInfo')
  params?: string; // JSON string of navigation params - MUST be parsed before use
  // Optional additional data
  notificationId?: string;
  deviceId?: string;
  priority?: 'high' | 'normal';
  // Notification content (may come from notification payload)
  title?: string;
  body?: string;
}

// Parsed navigation action from FCM notification
export interface NotificationAction {
  screen: string;
  params?: Record<string, unknown>;
}

// Notification display configuration based on type
export interface NotificationDisplayConfig {
  icon: string; // Ionicons name
  iconColor: string;
  backgroundColor: string;
  priority: 'high' | 'normal' | 'low';
  sound: boolean;
}

// Mapping notification type to display configuration
export const NOTIFICATION_DISPLAY_CONFIG: Record<NotificationType, NotificationDisplayConfig> = {
  Health: {
    icon: 'heart',
    iconColor: '#ef4444',
    backgroundColor: '#fef2f2',
    priority: 'high',
    sound: true,
  },
  Device: {
    icon: 'bluetooth',
    iconColor: '#3b82f6',
    backgroundColor: '#eff6ff',
    priority: 'high',
    sound: true,
  },
  Reminder: {
    icon: 'notifications',
    iconColor: '#22c55e',
    backgroundColor: '#f0fdf4',
    priority: 'normal',
    sound: true,
  },
  System: {
    icon: 'information-circle',
    iconColor: '#8b5cf6',
    backgroundColor: '#f5f3ff',
    priority: 'normal',
    sound: true,
  },
};

// Map API type string to NotificationType
export function mapApiTypeToNotificationType(apiType: string | undefined): NotificationType {
  if (!apiType) return 'System';
  const upperType = apiType.toUpperCase();
  switch (upperType) {
    case 'HEALTH':
      return 'Health';
    case 'DEVICE':
      return 'Device';
    case 'REMINDER':
      return 'Reminder';
    case 'SYSTEM':
      return 'System';
    default:
      return 'System';
  }
}

// Parse FCM data params from string to object
export function parseActionParams(paramsString: string | undefined): Record<string, unknown> | undefined {
  if (!paramsString) return undefined;
  try {
    return JSON.parse(paramsString);
  } catch {
    console.warn('[Notification] Failed to parse actionParams:', paramsString);
    return undefined;
  }
}

// Extract navigation action from FCM data
export function extractNotificationAction(data: FCMNotificationData): NotificationAction | null {
  console.log('[Models] extractNotificationAction input:', data);
  console.log('[Models] data.screen:', data.screen, 'type:', typeof data.screen);
  
  const screen = data.screen;
  if (!screen) {
    console.log('[Models] No screen in data, returning null');
    return null;
  }
  
  const params = parseActionParams(data.params);
  const result = { screen, params };
  console.log('[Models] extractNotificationAction result:', result);
  return result;
}

// Parse ISO timestamp to milliseconds for formatting
// Handles both UTC (no Z suffix) and explicit timezone formats
export function parseTimestamp(isoString: string): number {
  // If no timezone info, assume UTC and add 'Z' suffix for proper parsing
  const normalizedString = isoString.endsWith('Z') || isoString.includes('+') || /\+\d{2}:\d{2}$/.test(isoString)
    ? isoString
    : isoString + 'Z';
  return new Date(normalizedString).getTime();
}

export const NOTIFICATION_COLORS: Record<NotificationType, { primary: string; bg: string; icon: string }> = {
  Health: {
    primary: '#ef4444',
    bg: '#fef2f2',
    icon: '#f87171',
  },
  Device: {
    primary: '#3b82f6',
    bg: '#eff6ff',
    icon: '#60a5fa',
  },
  Reminder: {
    primary: '#22c55e',
    bg: '#f0fdf4',
    icon: '#4ade80',
  },
  System: {
    primary: '#8b5cf6',
    bg: '#f5f3ff',
    icon: '#a78bfa',
  },
};

// API response types
export interface NotificationsResponse {
  content: NotificationItem[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
}

export interface UnreadCountResponse {
  unreadAll: number;
  unreadByTypes: Record<NotificationType, number>;
}

export interface ApiSuccessResponse {
  success: boolean;
  message: string;
}
