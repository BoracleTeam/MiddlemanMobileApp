/**
 * notificationService.ts
 * Quản lý notifications và FCM token với backend
 */

import {
  registerCachedTokenWithBackend,
  deregisterTokenFromBackend,
} from '../../services/pushNotificationService';

export interface NotificationsResponse {
  items: any[];
  page: number;
  size: number;
  total: number;
}

export interface ApiSuccessResponse {
  success: boolean;
}

export interface UnreadCountResponse {
  total: number;
  byType: Record<string, number>;
}

export type NotificationType = 'DEVICE' | 'SYNC' | 'ALERT' | 'SYSTEM';

const APP_TYPE_TO_API: Record<string, string> = {};

async function stub(): Promise<any> {
  return {};
}

export async function fetchNotifications(
  _page: number = 0,
  _size: number = 20,
  _type?: NotificationType | 'All'
): Promise<NotificationsResponse> {
  return { items: [], page: 0, size: 20, total: 0 };
}

export async function fetchUnreadCount(): Promise<UnreadCountResponse> {
  return { total: 0, byType: {} };
}

export async function markNotificationAsRead(_id: number): Promise<ApiSuccessResponse> {
  return { success: true };
}

export async function markAllNotificationsAsRead(): Promise<ApiSuccessResponse> {
  return { success: true };
}

export async function deleteNotification(_id: number): Promise<ApiSuccessResponse> {
  return { success: true };
}

export async function registerFCMTokenAfterLogin(): Promise<void> {
  await registerCachedTokenWithBackend();
}

export async function deregisterFCMTokenOnLogout(): Promise<void> {
  await deregisterTokenFromBackend();
}
