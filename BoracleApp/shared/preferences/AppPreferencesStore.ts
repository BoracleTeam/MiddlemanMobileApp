import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';

export type AppLanguage = 'vi' | 'en';
export type AppThemeMode = 'system' | 'light' | 'dark';

const LANGUAGE_KEY = 'boracle.pref.language';
const THEME_MODE_KEY = 'boracle.pref.themeMode';

// Permission preference keys
const PERM_KEYS = {
  ble: 'boracle.pref.perm.ble',
  location: 'boracle.pref.perm.location',
  health: 'boracle.pref.perm.health',
  push: 'boracle.pref.perm.push',
  research: 'boracle.pref.perm.research',
} as const;

// BLE app-level enable flag — controls whether BLE scanning runs in this app
const BLE_ENABLED_KEY = 'boracle.pref.ble.enabled';

// Health Connect app-level enable flag — controls whether HC sync is allowed
const HC_ENABLED_KEY = 'boracle.pref.healthconnect.enabled';

export type PermissionKey = keyof typeof PERM_KEYS;

export function getDeviceLanguage(): AppLanguage {
  try {
    const locale: string =
      Platform.OS === 'ios'
        ? NativeModules.SettingsManager?.settings?.AppleLocale ??
          NativeModules.SettingsManager?.settings?.AppleLanguages?.[0]
        : NativeModules.I18nManager?.localeIdentifier;
    return typeof locale === 'string' && locale.startsWith('en') ? 'en' : 'vi';
  } catch {
    return 'vi';
  }
}

export async function getLanguagePreference(): Promise<AppLanguage> {
  const value = await AsyncStorage.getItem(LANGUAGE_KEY);
  if (value === 'en' || value === 'vi') return value;
  // No saved preference — use device locale on first launch
  return getDeviceLanguage();
}

export async function setLanguagePreference(language: AppLanguage): Promise<void> {
  await AsyncStorage.setItem(LANGUAGE_KEY, language);
}

export async function getThemeModePreference(): Promise<AppThemeMode> {
  const value = await AsyncStorage.getItem(THEME_MODE_KEY);
  if (value === 'light' || value === 'dark' || value === 'system') return value;
  return 'system';
}

export async function setThemeModePreference(themeMode: AppThemeMode): Promise<void> {
  await AsyncStorage.setItem(THEME_MODE_KEY, themeMode);
}

export async function getPermissionPreference(key: PermissionKey): Promise<boolean> {
  const value = await AsyncStorage.getItem(PERM_KEYS[key]);
  return value === 'true';
}

export async function setPermissionPreference(key: PermissionKey, enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(PERM_KEYS[key], String(enabled));
}

export async function getAllPermissionPreferences(): Promise<Record<PermissionKey, boolean>> {
  const [ble, location, health, push, research] = await Promise.all([
    getPermissionPreference('ble'),
    getPermissionPreference('location'),
    getPermissionPreference('health'),
    getPermissionPreference('push'),
    getPermissionPreference('research'),
  ]);
  return { ble, location, health, push, research };
}

// BLE app-level enable — controls whether this app performs BLE scanning
const INTRO_ONBOARDING_COMPLETED_KEY = 'boracle.pref.introOnboarding.completed';

const onboardingKey = (userId: string) => `boracle.pref.onboarding.completed.${userId}`;

// Tracks whether a specific user has completed setup (first-time profile setup).
// Keyed per-user so different accounts on the same device don't share state.
export async function getOnboardingCompleted(userId: string): Promise<boolean> {
  const value = await AsyncStorage.getItem(onboardingKey(userId));
  return value === 'true';
}

export async function setOnboardingCompleted(userId: string, completed: boolean): Promise<void> {
  await AsyncStorage.setItem(onboardingKey(userId), String(completed));
}

export async function clearOnboardingCompleted(userId: string): Promise<void> {
  await AsyncStorage.removeItem(onboardingKey(userId));
}

// Tracks whether the app intro carousel has been viewed on this device.
// This is intentionally separate from first-time profile setup after signup.
export async function getIntroOnboardingCompleted(): Promise<boolean> {
  const value = await AsyncStorage.getItem(INTRO_ONBOARDING_COMPLETED_KEY);
  return value === 'true';
}

export async function setIntroOnboardingCompleted(completed: boolean): Promise<void> {
  await AsyncStorage.setItem(INTRO_ONBOARDING_COMPLETED_KEY, String(completed));
}

export async function getBleAppEnabled(): Promise<boolean> {
  const value = await AsyncStorage.getItem(BLE_ENABLED_KEY);
  return value !== 'false'; // defaults to true
}

export async function setBleAppEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(BLE_ENABLED_KEY, String(enabled));
}

export async function getHealthConnectEnabled(): Promise<boolean> {
  const value = await AsyncStorage.getItem(HC_ENABLED_KEY);
  return value === 'true'; // defaults to false
}

export async function setHealthConnectEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(HC_ENABLED_KEY, String(enabled));
}
