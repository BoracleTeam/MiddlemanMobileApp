import { apiCall } from './apiClient';
import { UserResponse } from './authService';

export type UpdateProfilePayload = {
  fullName?: string;
  birthDate?: string; // ISO date string "yyyy-MM-dd" — maps to backend LocalDate field
  gender?: string; // 'male' | 'female' | 'other'
  height?: number;
  weight?: number;
  goal?: string;
};

export type UpdateAvatarPayload = {
  avatarUrl: string;
};

export type ChangePhonePayload = {
  currentPassword: string;
  newPhoneNumber: string;
  firebaseIdToken: string;
};

export type ChangePasswordPayload = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

export type SecuritySession = {
  id: number;
  eventType?: string;
  deviceFingerprint?: string;
  deviceId?: string;
  deviceName?: string;
  deviceType?: string;
  platform?: string;
  ipAddress?: string;
  userAgent?: string;
  newDevice?: boolean;
  description?: string;
  createdAt?: string;
};

type ActionMessageResponse = {
  message: string;
};

/**
 * Cập nhật thông tin hồ sơ của user hiện tại
 */
export async function updateProfile(payload: UpdateProfilePayload): Promise<UserResponse> {
  return apiCall<UserResponse>('/users/me', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

/**
 * Lấy profile từ backend
 */
export async function getRemoteProfile(): Promise<UserResponse> {
   return apiCall<UserResponse>('/users/me', {
      method: 'GET'
   });
}

/**
 * Cập nhật luồng Avatar bằng URL string giả lập upload s3
 */
export async function updateAvatar(payload: UpdateAvatarPayload): Promise<UserResponse> {
  return apiCall<UserResponse>('/users/me/avatar', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function changePhoneNumber(payload: ChangePhonePayload): Promise<UserResponse> {
  return apiCall<UserResponse>('/users/me/change-phone', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function logoutCurrentSession(): Promise<ActionMessageResponse> {
  return apiCall<ActionMessageResponse>('/users/auth/logout', {
    method: 'POST',
  });
}

export async function changePassword(payload: ChangePasswordPayload): Promise<ActionMessageResponse> {
  return apiCall<ActionMessageResponse>('/users/me/password', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function getSecuritySessions(): Promise<SecuritySession[]> {
  return apiCall<SecuritySession[]>('/users/me/security-sessions', {
    method: 'GET',
  });
}

export async function deleteSecuritySession(sessionId: number): Promise<ActionMessageResponse> {
  return apiCall<ActionMessageResponse>(`/users/me/security-sessions/${sessionId}`, {
    method: 'DELETE',
  });
}

/**
 * Xoá tài khoản người dùng (yêu cầu xác thực mật khẩu trước)
 * Backend sẽ xoá user record và revoke tất cả refresh tokens
 */
export async function deleteAccount(currentPassword: string): Promise<ActionMessageResponse> {
  return apiCall<ActionMessageResponse>('/users/me', {
    method: 'DELETE',
    body: JSON.stringify({ currentPassword }),
  });
}
