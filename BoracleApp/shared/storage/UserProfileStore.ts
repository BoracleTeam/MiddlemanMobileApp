/**
 * UserProfileStore.ts
 * Stub version - no native dependencies
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const PROFILE_KEY = 'user_profile_v1';

export type AppUserProfile = {
  fullName: string;
  email: string;
  phoneNumber?: string;
  avatarUri?: string;
  gender?: 'male' | 'female' | 'other';
  dateOfBirth?: string;
  birthDate?: string;
  height?: number;
  weight?: number;
  goal?: string;
  role?: string;
  passwordHash?: string;
  updatedAt: number;
};

export async function getCurrentUserProfile(): Promise<AppUserProfile | null> {
  try {
    const data = await AsyncStorage.getItem(PROFILE_KEY);
    if (__DEV__) {
      console.log('[UserProfileStore] getCurrentUserProfile:', data ? 'found' : 'null');
    }
    return data ? JSON.parse(data) : null;
  } catch { return null; }
}

export async function setCurrentUserProfile(profile: AppUserProfile): Promise<boolean> {
  try {
    const updated = { ...profile, updatedAt: Date.now() };
    if (__DEV__) {
      console.log('[UserProfileStore] setCurrentUserProfile:', JSON.stringify(updated, null, 2));
    }
    await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(updated));
    return true;
  } catch (e) {
    if (__DEV__) {
      console.log('[UserProfileStore] setCurrentUserProfile FAILED:', e);
    }
    return false;
  }
}

export async function saveCurrentUserProfile(profile: AppUserProfile): Promise<boolean> {
  try {
    await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    return true;
  } catch { return false; }
}

export async function clearCurrentUserProfile(): Promise<void> {
  await AsyncStorage.removeItem(PROFILE_KEY);
}

// Pending signup data (used between signup form and OTP verification)
const PENDING_SIGNUP_KEY = 'pending_signup_data';

export type PendingSignupData = {
  fullName: string;
  email: string;
  phoneNumber: string;
  password: string;
  createdAt: number;
};

export async function getPendingSignupData(): Promise<PendingSignupData | null> {
  try {
    const data = await AsyncStorage.getItem(PENDING_SIGNUP_KEY);
    return data ? JSON.parse(data) : null;
  } catch { return null; }
}

export async function setPendingSignupData(data: PendingSignupData): Promise<boolean> {
  try {
    await AsyncStorage.setItem(PENDING_SIGNUP_KEY, JSON.stringify(data));
    return true;
  } catch { return false; }
}

export async function clearPendingSignupData(): Promise<void> {
  await AsyncStorage.removeItem(PENDING_SIGNUP_KEY);
}

// Registered user profile (for biometric login)
const REGISTERED_PROFILE_KEY = 'registered_user_profile';

export async function getRegisteredUserProfile(): Promise<AppUserProfile | null> {
  try {
    const data = await AsyncStorage.getItem(REGISTERED_PROFILE_KEY);
    return data ? JSON.parse(data) : null;
  } catch { return null; }
}

export async function setRegisteredUserProfile(profile: AppUserProfile): Promise<boolean> {
  try {
    await AsyncStorage.setItem(REGISTERED_PROFILE_KEY, JSON.stringify(profile));
    return true;
  } catch { return false; }
}

export function deriveNameFromEmail(email: string): string {
  if (!email) return 'User';
  const localPart = email.split('@')[0];
  const namePart = localPart.replace(/[._-]/g, ' ');
  return namePart
    .split(' ')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function hashPassword(password: string): string {
  let hash = 0;
  for (let i = 0; i < password.length; i++) {
    const char = password.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return hash.toString(16);
}
