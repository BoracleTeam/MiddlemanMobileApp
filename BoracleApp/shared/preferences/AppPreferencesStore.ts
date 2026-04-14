import AsyncStorage from '@react-native-async-storage/async-storage';

export type AppLanguage = 'vi' | 'en';
export type AppThemeMode = 'system' | 'light' | 'dark';

const LANGUAGE_KEY = 'boracle.pref.language';
const THEME_MODE_KEY = 'boracle.pref.themeMode';

export async function getLanguagePreference(): Promise<AppLanguage> {
  const value = await AsyncStorage.getItem(LANGUAGE_KEY);
  return value === 'en' ? 'en' : 'vi';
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
