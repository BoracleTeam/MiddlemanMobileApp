import React, { PropsWithChildren, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ColorSchemeName, useColorScheme as useNativeColorScheme } from 'react-native';
import {
  AppLanguage,
  AppThemeMode,
  getLanguagePreference,
  getThemeModePreference,
  setLanguagePreference,
  setThemeModePreference,
} from './AppPreferencesStore';

type AppTranslationKey =
  | 'tab.home'
  | 'tab.explore'
  | 'tab.ble'
  | 'tab.healthkit'
  | 'tab.profile'
  | 'profile.settings'
  | 'profile.language'
  | 'profile.theme'
  | 'profile.theme.system'
  | 'profile.theme.light'
  | 'profile.theme.dark'
  | 'profile.language.vi'
  | 'profile.language.en'
  | 'profile.title.profileInfo'
  | 'profile.title.overview'
  | 'profile.title.actions'
  | 'profile.title.connectedDevices'
  | 'profile.title.privacy'
  | 'profile.emptyDevices'
  | 'profile.exportSummary'
  | 'profile.deleteLocalData'
  | 'profile.localDataHint'
  | 'profile.syncNow'
  | 'profile.syncing'
  | 'profile.logout'
  | 'profile.confirmLogoutTitle'
  | 'profile.confirmLogoutMessage'
  | 'common.cancel'
  | 'common.save';

const MESSAGES: Record<AppLanguage, Record<AppTranslationKey, string>> = {
  vi: {
    'tab.home': 'Trang chủ',
    'tab.explore': 'Khám phá',
    'tab.ble': 'BLE',
    'tab.healthkit': 'HealthKit',
    'tab.profile': 'Hồ sơ',
    'profile.settings': 'Hiển thị',
    'profile.language': 'Ngôn ngữ',
    'profile.theme': 'Giao diện',
    'profile.theme.system': 'Theo hệ thống',
    'profile.theme.light': 'Sáng',
    'profile.theme.dark': 'Tối',
    'profile.language.vi': 'Tiếng Việt',
    'profile.language.en': 'English',
    'profile.title.profileInfo': 'Thông tin hồ sơ',
    'profile.title.overview': 'Tổng quan',
    'profile.title.actions': 'Hành động hồ sơ',
    'profile.title.connectedDevices': 'Thiết bị đã kết nối (local)',
    'profile.title.privacy': 'Quyền riêng tư & dữ liệu local',
    'profile.emptyDevices': 'Chưa có thiết bị nào trong dữ liệu local.',
    'profile.exportSummary': 'Xuất tóm tắt local',
    'profile.deleteLocalData': 'Xóa dữ liệu sức khỏe local',
    'profile.localDataHint': 'Mọi payload sức khỏe được lưu trên thiết bị trước khi sync.',
    'profile.syncNow': 'Đồng bộ ngay',
    'profile.syncing': 'Đang đồng bộ...',
    'profile.logout': 'Đăng xuất',
    'profile.confirmLogoutTitle': 'Đăng xuất',
    'profile.confirmLogoutMessage': 'Bạn có chắc muốn đăng xuất?',
    'common.cancel': 'Hủy',
    'common.save': 'Lưu',
  },
  en: {
    'tab.home': 'Home',
    'tab.explore': 'Explore',
    'tab.ble': 'BLE',
    'tab.healthkit': 'HealthKit',
    'tab.profile': 'Profile',
    'profile.settings': 'Display',
    'profile.language': 'Language',
    'profile.theme': 'Theme',
    'profile.theme.system': 'System',
    'profile.theme.light': 'Light',
    'profile.theme.dark': 'Dark',
    'profile.language.vi': 'Vietnamese',
    'profile.language.en': 'English',
    'profile.title.profileInfo': 'Profile info',
    'profile.title.overview': 'Overview',
    'profile.title.actions': 'Profile actions',
    'profile.title.connectedDevices': 'Connected devices (local)',
    'profile.title.privacy': 'Privacy & local data',
    'profile.emptyDevices': 'No local devices found yet.',
    'profile.exportSummary': 'Export local summary',
    'profile.deleteLocalData': 'Delete local health data',
    'profile.localDataHint': 'All health payloads are stored on-device before sync.',
    'profile.syncNow': 'Sync now',
    'profile.syncing': 'Syncing...',
    'profile.logout': 'Log out',
    'profile.confirmLogoutTitle': 'Log out',
    'profile.confirmLogoutMessage': 'Are you sure you want to log out?',
    'common.cancel': 'Cancel',
    'common.save': 'Save',
  },
};

type AppPreferencesContextValue = {
  language: AppLanguage;
  setLanguage: (language: AppLanguage) => Promise<void>;
  themeMode: AppThemeMode;
  setThemeMode: (mode: AppThemeMode) => Promise<void>;
  resolvedColorScheme: NonNullable<ColorSchemeName>;
  t: (key: AppTranslationKey) => string;
};

const defaultContext: AppPreferencesContextValue = {
  language: 'vi',
  setLanguage: async () => {},
  themeMode: 'system',
  setThemeMode: async () => {},
  resolvedColorScheme: 'light',
  t: (key) => MESSAGES.vi[key] ?? key,
};

const AppPreferencesContext = createContext<AppPreferencesContextValue>(defaultContext);

export function AppPreferencesProvider({ children }: PropsWithChildren) {
  const nativeColorScheme = useNativeColorScheme() ?? 'light';
  const [language, setLanguageState] = useState<AppLanguage>('vi');
  const [themeMode, setThemeModeState] = useState<AppThemeMode>('system');

  useEffect(() => {
    let cancelled = false;
    const loadPreferences = async () => {
      const [savedLanguage, savedThemeMode] = await Promise.all([
        getLanguagePreference(),
        getThemeModePreference(),
      ]);
      if (cancelled) return;
      setLanguageState(savedLanguage);
      setThemeModeState(savedThemeMode);
    };

    loadPreferences().catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const setLanguage = useCallback(async (nextLanguage: AppLanguage) => {
    setLanguageState(nextLanguage);
    await setLanguagePreference(nextLanguage);
  }, []);

  const setThemeMode = useCallback(async (nextMode: AppThemeMode) => {
    setThemeModeState(nextMode);
    await setThemeModePreference(nextMode);
  }, []);

  const resolvedColorScheme: NonNullable<ColorSchemeName> =
    themeMode === 'system' ? nativeColorScheme : themeMode;

  const t = useCallback(
    (key: AppTranslationKey) => MESSAGES[language][key] ?? key,
    [language]
  );

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      themeMode,
      setThemeMode,
      resolvedColorScheme,
      t,
    }),
    [language, resolvedColorScheme, setLanguage, setThemeMode, t, themeMode]
  );

  return <AppPreferencesContext.Provider value={value}>{children}</AppPreferencesContext.Provider>;
}

export function useAppPreferences() {
  return useContext(AppPreferencesContext);
}
