/**
 * userService.ts
 * Stub version - profile data stored locally, no backend calls
 */

export type UpdateProfilePayload = {
  fullName?: string;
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

export async function updateProfile(_payload: UpdateProfilePayload): Promise<any> {
  console.log('[userService] updateProfile stub - data stored locally');
  return {};
}

export async function getRemoteProfile(): Promise<any> {
  console.log('[userService] getRemoteProfile stub - data stored locally');
  return {};
}

export async function updateAvatar(_payload: UpdateAvatarPayload): Promise<any> {
  console.log('[userService] updateAvatar stub - data stored locally');
  return {};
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
