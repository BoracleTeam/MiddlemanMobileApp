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
  | 'home.greeting'
  | 'home.userFallback'
  | 'home.subtitle'
  | 'home.healthScoreLabel'
  | 'home.searchPlaceholder'
  | 'home.zone.realtimeStatus'
  | 'home.zone.dataControl'
  | 'home.zone.quickActions'
  | 'home.device.noActive'
  | 'home.device.connectNew'
  | 'home.device.macId'
  | 'home.live'
  | 'home.idle'
  | 'home.tag.medicalSensor'
  | 'home.tag.battery'
  | 'home.tag.liveStream'
  | 'home.tag.idle'
  | 'home.sync.unsyncedRecords'
  | 'home.sync.cloudSynced'
  | 'home.sync.pending'
  | 'home.sync.error'
  | 'home.sync.now'
  | 'home.sync.syncing'
  | 'home.sync.notConfiguredTitle'
  | 'home.sync.notConfiguredMessage'
  | 'home.section.healthScore'
  | 'home.overall.title'
  | 'home.overall.subtitle'
  | 'home.overall.excellent'
  | 'home.overall.trendingUp'
  | 'home.quick.bodyFat'
  | 'home.quick.vo2max'
  | 'home.section.smartMetrics'
  | 'home.seeAll'
  | 'home.metric.heartRate'
  | 'home.metric.bloodPressure'
  | 'home.metric.spo2'
  | 'home.metric.temperature'
  | 'home.metric.normal'
  | 'home.metric.updated'
  | 'home.metric.noData'
  | 'home.metric.agoSuffix'
  | 'home.quick.addDeviceManual'
  | 'home.quick.detailReport'
  | 'home.quick.connectionHistory'
  | 'home.pipeline.title'
  | 'home.pipeline.subtitle'
  | 'home.pipeline.collect'
  | 'home.pipeline.process'
  | 'home.pipeline.store'
  | 'home.pipeline.lastSync'
  | 'home.pipeline.justNow'
  | 'home.pipeline.fewSecAgo'
  | 'home.pipeline.syncNowWithCount'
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
    'home.greeting': 'Xin chào',
    'home.userFallback': 'Người dùng Boracle',
    'home.subtitle': 'Dữ liệu của bạn - Tiến độ của bạn - Hành trình của bạn',
    'home.healthScoreLabel': 'Điểm sức khỏe',
    'home.searchPlaceholder': 'Tìm kiếm ...',
    'home.zone.realtimeStatus': 'Trạng thái thiết bị thời gian thực',
    'home.zone.dataControl': 'Trạm điều phối dữ liệu',
    'home.zone.quickActions': 'Thao tác nhanh',
    'home.device.noActive': 'Chưa có thiết bị hoạt động',
    'home.device.connectNew': 'Khám phá & kết nối thiết bị mới',
    'home.device.macId': 'MAC/ID',
    'home.live': 'TRỰC TUYẾN',
    'home.idle': 'TẠM NGƯNG',
    'home.tag.medicalSensor': 'CẢM BIẾN Y TẾ',
    'home.tag.battery': 'PIN',
    'home.tag.liveStream': 'TRUYỀN THỜI GIAN THỰC',
    'home.tag.idle': 'KHÔNG HOẠT ĐỘNG',
    'home.sync.unsyncedRecords': 'Dữ liệu chưa đồng bộ',
    'home.sync.cloudSynced': 'Đám mây đã đồng bộ',
    'home.sync.pending': 'Đang chờ mạng / chờ tải lên',
    'home.sync.error': 'Lỗi kết nối máy chủ',
    'home.sync.now': 'Đồng bộ ngay',
    'home.sync.syncing': 'ĐANG ĐỒNG BỘ...',
    'home.sync.notConfiguredTitle': 'Chưa cấu hình đồng bộ',
    'home.sync.notConfiguredMessage': 'Hãy đặt EXPO_PUBLIC_SYNC_ENDPOINT trước khi đồng bộ.',
    'home.section.healthScore': 'Điểm sức khỏe',
    'home.overall.title': 'Sức khỏe tổng quan',
    'home.overall.subtitle': 'Dựa trên dữ liệu hiện tại, trạng thái sức khỏe của bạn đang tốt hơn mức trung bình.',
    'home.overall.excellent': 'Xuất sắc',
    'home.overall.trendingUp': 'Xu hướng tăng (+2%)',
    'home.quick.bodyFat': 'MỠ CƠ THỂ',
    'home.quick.vo2max': 'VO2 TỐI ĐA',
    'home.section.smartMetrics': 'Chỉ số sức khỏe thông minh',
    'home.seeAll': 'Xem tất cả',
    'home.metric.heartRate': 'Nhịp tim',
    'home.metric.bloodPressure': 'Huyết áp',
    'home.metric.spo2': 'SpO2',
    'home.metric.temperature': 'Nhiệt độ',
    'home.metric.normal': 'BÌNH THƯỜNG',
    'home.metric.updated': 'Cập nhật',
    'home.metric.noData': 'Chưa có dữ liệu',
    'home.metric.agoSuffix': 'trước',
    'home.quick.addDeviceManual': 'Thêm thiết bị thủ công',
    'home.quick.detailReport': 'Xem báo cáo chi tiết',
    'home.quick.connectionHistory': 'Lịch sử kết nối',
    'home.pipeline.title': 'Boracle Data Pipeline',
    'home.pipeline.subtitle': 'Trạng thái đồng bộ dữ liệu hệ thống',
    'home.pipeline.collect': 'Thu thập dữ liệu',
    'home.pipeline.process': 'Xử lý dữ liệu',
    'home.pipeline.store': 'Lưu trữ dữ liệu',
    'home.pipeline.lastSync': 'LẦN ĐỒNG BỘ CUỐI',
    'home.pipeline.justNow': 'VỪA XONG',
    'home.pipeline.fewSecAgo': 'VÀI GIÂY TRƯỚC',
    'home.pipeline.syncNowWithCount': 'ĐỒNG BỘ NGAY',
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
    'home.greeting': 'Hi',
    'home.userFallback': 'Boracle User',
    'home.subtitle': 'Your data - Your progress - Your path',
    'home.healthScoreLabel': 'Health Score',
    'home.searchPlaceholder': 'Search ...',
    'home.zone.realtimeStatus': 'Realtime Device Status',
    'home.zone.dataControl': 'Data Control Station',
    'home.zone.quickActions': 'Quick Actions',
    'home.device.noActive': 'No active device',
    'home.device.connectNew': 'Discover & connect a new device',
    'home.device.macId': 'MAC/ID',
    'home.live': 'LIVE',
    'home.idle': 'IDLE',
    'home.tag.medicalSensor': 'MEDICAL SENSOR',
    'home.tag.battery': 'BATTERY',
    'home.tag.liveStream': 'LIVE STREAM',
    'home.tag.idle': 'IDLE',
    'home.sync.unsyncedRecords': 'Unsynced records',
    'home.sync.cloudSynced': 'Cloud synced',
    'home.sync.pending': 'Waiting network / pending upload',
    'home.sync.error': 'Backend connection error',
    'home.sync.now': 'Sync Now',
    'home.sync.syncing': 'SYNCING...',
    'home.sync.notConfiguredTitle': 'Sync not configured',
    'home.sync.notConfiguredMessage': 'Set EXPO_PUBLIC_SYNC_ENDPOINT before syncing.',
    'home.section.healthScore': 'Health Score',
    'home.overall.title': 'Overall Wellness',
    'home.overall.subtitle': 'Based on your data, we think your health status is above average.',
    'home.overall.excellent': 'Excellent',
    'home.overall.trendingUp': 'Trending up (+2%)',
    'home.quick.bodyFat': 'BODY FAT',
    'home.quick.vo2max': 'VO2 MAX',
    'home.section.smartMetrics': 'Smart Health Metrics',
    'home.seeAll': 'See All',
    'home.metric.heartRate': 'Heart Rate',
    'home.metric.bloodPressure': 'Blood Pressure',
    'home.metric.spo2': 'SpO2',
    'home.metric.temperature': 'Temperature',
    'home.metric.normal': 'NORMAL',
    'home.metric.updated': 'Updated',
    'home.metric.noData': 'No data',
    'home.metric.agoSuffix': 'ago',
    'home.quick.addDeviceManual': 'Add device manually',
    'home.quick.detailReport': 'View detailed report',
    'home.quick.connectionHistory': 'Connection history',
    'home.pipeline.title': 'Boracle Data Pipeline',
    'home.pipeline.subtitle': 'System data synchronization status',
    'home.pipeline.collect': 'Data Collection',
    'home.pipeline.process': 'Data Processing',
    'home.pipeline.store': 'Data Storage',
    'home.pipeline.lastSync': 'LAST SYNC',
    'home.pipeline.justNow': 'JUST NOW',
    'home.pipeline.fewSecAgo': 'A FEW SEC AGO',
    'home.pipeline.syncNowWithCount': 'SYNC NOW',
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
