import { apiCall } from '@/services/apiClient';
import {
  ApiSuccessResponse,
  APP_TYPE_TO_API,
  NotificationsResponse,
  NotificationType,
  UnreadCountResponse,
} from './models';
import { registerCachedTokenWithBackend, deregisterTokenFromBackend } from '@/services/pushNotificationService';

const BASE_PATH = '/users/notifications';

/**
 * Fetch notifications with pagination and optional type filter
 */
export async function fetchNotifications(
  page: number = 0,
  size: number = 20,
  type?: NotificationType | 'All'
): Promise<NotificationsResponse> {
  const params = new URLSearchParams({
    page: page.toString(),
    size: size.toString(),
  });

  if (type && type !== 'All') {
    params.append('type', APP_TYPE_TO_API[type]);
  }

  const response = await apiCall<NotificationsResponse>(
    `${BASE_PATH}?${params.toString()}`
  );

  return response;
}

/**
 * Get unread notification counts (total and by type)
 */
export async function fetchUnreadCount(): Promise<UnreadCountResponse> {
  return apiCall<UnreadCountResponse>(`${BASE_PATH}/unread-count`);
}

/**
 * Mark a single notification as read
 */
export async function markNotificationAsRead(id: number): Promise<ApiSuccessResponse> {
  return apiCall<ApiSuccessResponse>(`${BASE_PATH}/${id}/read`, {
    method: 'PATCH',
  });
}

/**
 * Mark all notifications as read
 */
export async function markAllNotificationsAsRead(): Promise<ApiSuccessResponse> {
  return apiCall<ApiSuccessResponse>(`${BASE_PATH}/read-all`, {
    method: 'PATCH',
  });
}

/**
 * Delete a notification
 */
export async function deleteNotification(id: number): Promise<ApiSuccessResponse> {
  return apiCall<ApiSuccessResponse>(`${BASE_PATH}/${id}`, {
    method: 'DELETE',
  });
}

// Hàm fetchNotificationCounts không còn cần thiết - đã gộp vào fetchUnreadCount

/**
 * Register FCM token with backend - call after user login
 * This ensures the FCM token is registered immediately after authentication
 */
export async function registerFCMTokenAfterLogin(): Promise<void> {
  await registerCachedTokenWithBackend();
}

/**
 * Deregister FCM token from backend - call on logout
 * This ensures the token is removed when user logs out
 */
export async function deregisterFCMTokenOnLogout(): Promise<void> {
  await deregisterTokenFromBackend();
}
