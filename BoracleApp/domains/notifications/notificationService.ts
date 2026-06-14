/**
 * notificationService.ts
 * API client for in-app notifications.
 */
import { apiCall } from '@/services/apiClient';
import {
  deregisterTokenFromBackend,
  registerCachedTokenWithBackend,
} from '@/services/pushNotificationService';
import {
  APP_TYPE_TO_API,
  ApiSuccessResponse,
  NotificationType,
  NotificationsResponse,
  UnreadCountResponse,
} from './models';

export async function fetchNotifications(
  page: number = 0,
  size: number = 20,
  type?: NotificationType | 'All'
): Promise<NotificationsResponse> {
  const params = new URLSearchParams({
    page: String(page),
    size: String(size),
  });

  if (type && type !== 'All') {
    params.set('type', APP_TYPE_TO_API[type]);
  }

  return apiCall<NotificationsResponse>(`/users/notifications?${params.toString()}`);
}

export async function fetchUnreadCount(): Promise<UnreadCountResponse> {
  return apiCall<UnreadCountResponse>('/users/notifications/unread-count');
}

export async function markNotificationAsRead(id: number): Promise<ApiSuccessResponse> {
  return apiCall<ApiSuccessResponse>(`/users/notifications/${id}/read`, {
    method: 'PATCH',
  });
}

export async function markAllNotificationsAsRead(): Promise<ApiSuccessResponse> {
  return apiCall<ApiSuccessResponse>('/users/notifications/read-all', {
    method: 'PATCH',
  });
}

export async function deleteNotification(id: number): Promise<ApiSuccessResponse> {
  return apiCall<ApiSuccessResponse>(`/users/notifications/${id}`, {
    method: 'DELETE',
  });
}

export async function registerFCMTokenAfterLogin(): Promise<void> {
  await registerCachedTokenWithBackend();
}

export async function deregisterFCMTokenOnLogout(): Promise<void> {
  await deregisterTokenFromBackend();
}
