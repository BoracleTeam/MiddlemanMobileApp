/**
 * userService.ts
 */

import { apiCall } from './apiClient';

export type UpdateProfilePayload = {
  fullName?: string;
  phoneNumber?: string;
  birthDate?: string;
  gender?: string;
  height?: number;
  weight?: number;
  goal?: string;
};

export type UpdateAvatarPayload = { avatarUrl: string };
export type ChangePhonePayload = { currentPassword: string; newPhoneNumber: string; firebaseIdToken: string };
export type ChangePasswordPayload = { currentPassword: string; newPassword: string; confirmPassword: string };

export type SecuritySession = {
  id: number;
};

type ActionMessageResponse = { message: string };

export async function updateProfile(payload: UpdateProfilePayload): Promise<any> {
  return apiCall('/users/me', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function getRemoteProfile(): Promise<any> {
  return apiCall('/users/me');
}

export async function updateAvatar(payload: UpdateAvatarPayload): Promise<any> {
  return apiCall('/users/me/avatar', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function changePhoneNumber(_payload: ChangePhonePayload): Promise<any> {
  return {};
}

export async function logoutCurrentSession(): Promise<ActionMessageResponse> {
  return { message: 'ok' };
}

export async function changePassword(_payload: ChangePasswordPayload): Promise<ActionMessageResponse> {
  return { message: 'ok' };
}

export async function getSecuritySessions(): Promise<SecuritySession[]> {
  return [];
}

export async function deleteSecuritySession(_sessionId: number): Promise<ActionMessageResponse> {
  return { message: 'ok' };
}

export async function deleteAccount(_currentPassword: string): Promise<ActionMessageResponse> {
  return { message: 'ok' };
}
