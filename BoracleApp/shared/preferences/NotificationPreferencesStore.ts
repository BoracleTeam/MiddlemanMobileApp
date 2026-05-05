import AsyncStorage from '@react-native-async-storage/async-storage';

export type NotificationPreferences = {
  enabled: boolean;
  healthAlerts: boolean;
  criticalAlerts: boolean;
  goalAlerts: boolean;
  syncAlerts: boolean;
  deviceAlerts: boolean;
  quietHoursEnabled: boolean;
  quietStartHour: number;
  quietEndHour: number;
};

const NOTIFICATION_PREF_KEY = 'boracle.pref.notifications.v1';

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: true,
  healthAlerts: true,
  criticalAlerts: true,
  goalAlerts: true,
  syncAlerts: true,
  deviceAlerts: true,
  quietHoursEnabled: false,
  quietStartHour: 22,
  quietEndHour: 7,
};

function normalizeHour(hour: unknown, fallback: number): number {
  if (typeof hour !== 'number' || !Number.isFinite(hour)) return fallback;
  return Math.max(0, Math.min(23, Math.round(hour)));
}

function normalizePreferences(value: unknown): NotificationPreferences {
  const raw = typeof value === 'object' && value != null ? value as Partial<NotificationPreferences> : {};
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_NOTIFICATION_PREFERENCES.enabled,
    healthAlerts: typeof raw.healthAlerts === 'boolean' ? raw.healthAlerts : DEFAULT_NOTIFICATION_PREFERENCES.healthAlerts,
    criticalAlerts: typeof raw.criticalAlerts === 'boolean' ? raw.criticalAlerts : DEFAULT_NOTIFICATION_PREFERENCES.criticalAlerts,
    goalAlerts: typeof raw.goalAlerts === 'boolean' ? raw.goalAlerts : DEFAULT_NOTIFICATION_PREFERENCES.goalAlerts,
    syncAlerts: typeof raw.syncAlerts === 'boolean' ? raw.syncAlerts : DEFAULT_NOTIFICATION_PREFERENCES.syncAlerts,
    deviceAlerts: typeof raw.deviceAlerts === 'boolean' ? raw.deviceAlerts : DEFAULT_NOTIFICATION_PREFERENCES.deviceAlerts,
    quietHoursEnabled: typeof raw.quietHoursEnabled === 'boolean' ? raw.quietHoursEnabled : DEFAULT_NOTIFICATION_PREFERENCES.quietHoursEnabled,
    quietStartHour: normalizeHour(raw.quietStartHour, DEFAULT_NOTIFICATION_PREFERENCES.quietStartHour),
    quietEndHour: normalizeHour(raw.quietEndHour, DEFAULT_NOTIFICATION_PREFERENCES.quietEndHour),
  };
}

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  try {
    const stored = await AsyncStorage.getItem(NOTIFICATION_PREF_KEY);
    if (!stored) return DEFAULT_NOTIFICATION_PREFERENCES;
    return normalizePreferences(JSON.parse(stored));
  } catch {
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
}

export async function setNotificationPreferences(preferences: NotificationPreferences): Promise<void> {
  await AsyncStorage.setItem(NOTIFICATION_PREF_KEY, JSON.stringify(normalizePreferences(preferences)));
}

export function isWithinQuietHours(preferences: NotificationPreferences, date = new Date()): boolean {
  if (!preferences.quietHoursEnabled) return false;
  const hour = date.getHours();
  const start = preferences.quietStartHour;
  const end = preferences.quietEndHour;
  if (start === end) return true;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}
