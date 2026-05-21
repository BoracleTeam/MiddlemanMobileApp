/**
 * =============================================================================
 * PERMISSIONS & PRIVACY SECTION — BoracleApp / Profile Screen
 * =============================================================================
 *
 * Features:
 *   1. SECURITY AUTHENTICATION
 *      - Biometric toggle: Enable/disable fingerprint / Face ID authentication
 *      - PIN Code setup: Set a 4-6 digit PIN as a fallback auth method
 *      - Change Password: Update account password
 *
 *   2. APP PERMISSIONS
 *      - BLE Scanning: Toggle whether Boracle scans for BLE devices
 *      - Notification Settings: Push notification preferences
 *      - Open System Settings: Link to device settings
 *
 *   3. LEGAL & COMPLIANCE
 *      - Privacy Policy, Terms of Service, Data Usage Policy
 *
 *   4. ACCOUNT ACTIONS
 *      - Delete Account (danger zone)
 *      - Sign Out
 * =============================================================================
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';

import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { useAuth } from '@/contexts/AuthContext';
import { useProfileTheme } from '@/components/profile/useProfileTheme';
import {
  PermissionKey,
  getAllPermissionPreferences,
  setPermissionPreference,
} from '@/shared/preferences/AppPreferencesStore';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getNotificationPreferences,
  setNotificationPreferences,
  type NotificationPreferences,
} from '@/shared/preferences/NotificationPreferencesStore';
import {
  authenticateWithBiometric,
  clearBiometricLoginCredentials,
  getBiometricHardwareSupport,
  getBiometricLoginCredentials,
  isBiometricLoginEnabled,
  isPinCodeSet,
  setBiometricLoginEnabled,
} from '@/services/securityService';
import { blePermissionGuard } from '@/services/BlePermissionGuard';
import { deleteAccount } from '@/services/userService';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type PermissionItemConfig = {
  key: PermissionKey | 'biometric';
  icon: keyof typeof MaterialIcons.glyphMap;
  labelVi: string;
  labelEn: string;
  hintVi: string;
  hintEn: string;
  defaultValue?: boolean;
  settingsUrl?: string;
  onToggle?: (enabled: boolean) => Promise<void>;
};

const PERMISSION_CONFIGS: PermissionItemConfig[] = [
  {
    key: 'ble',
    icon: 'bluetooth',
    labelVi: 'Bluetooth (BLE)',
    labelEn: 'Bluetooth (BLE)',
    hintVi: 'Quét thiết bị đo sức khỏe qua BLE',
    hintEn: 'Scan health measurement devices via BLE',
    defaultValue: true,
  },
];

// ---------------------------------------------------------------------------
// Permission Row Component
// ---------------------------------------------------------------------------

type PermissionRowProps = {
  config: PermissionItemConfig;
  value: boolean;
  onChange: (key: PermissionKey, enabled: boolean) => Promise<void>;
  language: 'vi' | 'en';
  ui: ReturnType<typeof useProfileTheme>;
  customHint?: string;
};

function PermissionRow({ config, value, onChange, language, ui, customHint }: PermissionRowProps) {
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);
  const label = uiString(config.labelVi, config.labelEn);
  const hint = customHint ?? uiString(config.hintVi, config.hintEn);

  const handleToggle = useCallback(
    async (enabled: boolean) => {
      if (config.onToggle) {
        await config.onToggle(enabled);
      }
      if (config.key !== 'biometric') {
        await onChange(config.key as PermissionKey, enabled);
      }
    },
    [config, onChange]
  );

  return (
    <View style={[styles.permRow, { borderBottomColor: ui.divider }]}>
      <View style={styles.permLeft}>
        <View style={[styles.iconWrap, { backgroundColor: value ? ui.primaryButton + '20' : ui.textMuted + '20' }]}>
          <MaterialIcons name={config.icon} size={20} color={value ? ui.primaryButton : ui.textMuted} />
        </View>
        <View style={styles.permLabelCol}>
          <Text style={[styles.permLabel, { color: ui.textPrimary }]}>{label}</Text>
          <Text style={[styles.permHint, { color: ui.textMuted }]}>{hint}</Text>
        </View>
      </View>
      <Switch
        value={value}
        onValueChange={handleToggle}
        trackColor={{ false: ui.switchOffTrack, true: ui.primaryButton }}
        thumbColor={value ? '#fff' : ui.switchOffThumb}
        ios_backgroundColor={ui.switchOffTrack}
        style={{ transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] }}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Section Header Component
// ---------------------------------------------------------------------------

type SectionHeaderProps = {
  title: string;
  icon?: keyof typeof MaterialIcons.glyphMap;
  ui: ReturnType<typeof useProfileTheme>;
};

function SectionHeader({ title, icon, ui }: SectionHeaderProps) {
  return (
    <View style={styles.sectionHeader}>
      {icon && (
        <View style={[styles.sectionHeaderIcon, { backgroundColor: ui.primaryButton + '15' }]}>
          <MaterialIcons name={icon} size={15} color={ui.primaryButton} />
        </View>
      )}
      <Text style={[styles.sectionHeaderText, { color: ui.textPrimary }]}>{title}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Action Row Component
// ---------------------------------------------------------------------------

type ActionRowProps = {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  description?: string;
  badge?: string;
  badgeColor?: string;
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
  ui: ReturnType<typeof useProfileTheme>;
};

function ActionRow({ icon, label, description, badge, badgeColor, danger, disabled, onPress, ui }: ActionRowProps) {
  const iconColor = danger ? ui.dangerColor : ui.primaryButton;
  const bgColor = danger ? ui.dangerColor + '10' : ui.chipBackground;
  const borderColor = danger ? ui.dangerColor + '30' : ui.chipBorder;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.actionRow,
        { backgroundColor: bgColor, borderColor },
        pressed && { opacity: 0.7 },
        disabled && { opacity: 0.5 },
      ]}
    >
      <View style={[styles.actionRowIcon, { backgroundColor: iconColor + '20' }]}>
        <MaterialIcons name={icon} size={20} color={iconColor} />
      </View>
      <View style={styles.actionRowContent}>
        <Text style={[styles.actionRowLabel, { color: danger ? ui.dangerColor : ui.textPrimary }]}>
          {label}
        </Text>
        {description && (
          <Text style={[styles.actionRowDesc, { color: ui.textMuted }]}>{description}</Text>
        )}
      </View>
      {badge && (
        <View style={[styles.badge, { backgroundColor: (badgeColor || ui.successColor) + '20', borderColor: (badgeColor || ui.successColor) + '40' }]}>
          <Text style={[styles.badgeText, { color: badgeColor || ui.successColor }]}>{badge}</Text>
        </View>
      )}
      <MaterialIcons name={disabled ? 'lock' : 'chevron-right'} size={20} color={ui.textMuted} />
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export function PermissionsPrivacySection() {
  const { language } = useAppPreferences();
  const { logout } = useAuth();
  const ui = useProfileTheme();
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);

  // ------------------------------------------------------------------
  // Permission states
  // ------------------------------------------------------------------
  const [permissions, setPermissions] = useState<Record<PermissionKey, boolean>>({ ble: false, push: false });
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);

  // ------------------------------------------------------------------
  // BLE permission state
  // ------------------------------------------------------------------
  const [blePermissionStatus, setBlePermissionStatus] = useState<'ready' | 'bluetooth_disabled' | 'missing_permissions' | 'permanent_denied' | 'unavailable'>('missing_permissions');

  // ------------------------------------------------------------------
  // Biometric state
  // ------------------------------------------------------------------
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricLabel, setBiometricLabel] = useState('Biometric');

  // ------------------------------------------------------------------
  // PIN state
  // ------------------------------------------------------------------
  const [pinEnabled, setPinEnabled] = useState(false);

  // ------------------------------------------------------------------
  // Notification permission state
  // ------------------------------------------------------------------
  const [notificationPermissionGranted, setNotificationPermissionGranted] = useState(false);

  // ------------------------------------------------------------------
  // Research data sharing state
  // ------------------------------------------------------------------
  const [researchEnabled, setResearchEnabled] = useState(false);

  // ------------------------------------------------------------------
  // Load preferences on mount
  // ------------------------------------------------------------------
  useEffect(() => {
    const loadPreferences = async () => {
      try {
        const savedPermissions = await getAllPermissionPreferences();
        setPermissions(savedPermissions);
        setResearchEnabled(savedPermissions.research ?? false);
        const savedNotificationPrefs = await getNotificationPreferences();
        setNotificationPrefs(savedNotificationPrefs);

        const bleResult = await blePermissionGuard.checkAll();
        setBlePermissionStatus(bleResult.status);
        setPermissions(prev => ({ ...prev, ble: bleResult.canUseBluetooth }));

        const { status } = await Notifications.getPermissionsAsync();
        const notifGranted = status === 'granted';
        setNotificationPermissionGranted(notifGranted);
        if (!notifGranted) {
          setNotificationPrefs(prev => ({ ...prev, enabled: false }));
        }

        const support = await getBiometricHardwareSupport();
        setBiometricAvailable(support.isEnrolled && support.hasHardware);
        const savedBiometricEnabled = await isBiometricLoginEnabled();
        setBiometricEnabled(savedBiometricEnabled);
        if (support.supportedTypes.includes('facial')) {
          setBiometricLabel(language === 'vi' ? 'Face ID / Touch ID' : 'Face ID / Touch ID');
        } else if (support.supportedTypes.includes('fingerprint')) {
          setBiometricLabel(language === 'vi' ? 'Vân tay' : 'Fingerprint');
        } else {
          setBiometricLabel(language === 'vi' ? 'Sinh trắc học' : 'Biometric');
        }

        const hasPin = await isPinCodeSet();
        setPinEnabled(hasPin);
      } catch (err) {
        console.debug('[PermissionsPrivacy] Failed to load preferences:', err);
      }
    };

    loadPreferences();
  }, [language]);

  // ------------------------------------------------------------------
  // Handler: BLE toggle
  // ------------------------------------------------------------------
  const handleBleToggle = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        const result = await blePermissionGuard.checkAll();
        if (!result.canUseBluetooth) {
          if (result.status === 'bluetooth_disabled') {
            Alert.alert(
              uiString('Bluetooth đang tắt', 'Bluetooth is off'),
              uiString('Vui lòng bật Bluetooth trong Cài đặt để sử dụng.', 'Please turn on Bluetooth in Settings to use.'),
              [
                { text: uiString('Hủy', 'Cancel'), style: 'cancel' },
                { text: uiString('Mở Cài đặt', 'Open Settings'), onPress: () => Linking.openSettings() },
              ],
            );
          } else if (result.status === 'missing_permissions') {
            const requestResult = await blePermissionGuard.requestAllPermissions();
            if (requestResult.granted) {
              setBlePermissionStatus('ready');
              setPermissions(prev => ({ ...prev, ble: true }));
              await setPermissionPreference('ble', true);
            } else {
              const recheck = await blePermissionGuard.checkAll();
              setBlePermissionStatus(recheck.status);
            }
          } else {
            Alert.alert(
              uiString('Cần quyền Bluetooth', 'Bluetooth Permission Required'),
              uiString('Vui lòng cấp quyền Bluetooth trong Cài đặt.', 'Please grant Bluetooth permission in Settings.'),
              [
                { text: uiString('Hủy', 'Cancel'), style: 'cancel' },
                { text: uiString('Mở Cài đặt', 'Open Settings'), onPress: () => Linking.openSettings() },
              ],
            );
          }
          return;
        }
        setBlePermissionStatus('ready');
        setPermissions(prev => ({ ...prev, ble: true }));
        await setPermissionPreference('ble', true);
      } else {
        setBlePermissionStatus('missing_permissions');
        setPermissions(prev => ({ ...prev, ble: false }));
        await setPermissionPreference('ble', false);
      }
    },
    [uiString]
  );

  // ------------------------------------------------------------------
  // Handler: permission toggle
  // ------------------------------------------------------------------
  const handlePermissionToggle = useCallback(
    async (key: PermissionKey, enabled: boolean) => {
      setPermissions(prev => ({ ...prev, [key]: enabled }));
      await setPermissionPreference(key, enabled);
    },
    []
  );

  // ------------------------------------------------------------------
  // Handler: biometric toggle
  // ------------------------------------------------------------------
  const handleBiometricToggle = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        const result = await authenticateWithBiometric(
          uiString('Kích hoạt sinh trắc học', 'Enable Biometric'),
          uiString('Xác thực để bật đăng nhập bằng sinh trắc học', 'Authenticate to enable biometric login'),
        );

        if (result.success) {
          const existingCredentials = await getBiometricLoginCredentials();
          if (existingCredentials?.email && existingCredentials?.password) {
            await setBiometricLoginEnabled(true);
            setBiometricEnabled(true);
            Alert.alert(uiString('Thành công', 'Success'), uiString('Đã bật đăng nhập sinh trắc học.', 'Biometric login enabled.'));
          } else {
            await setBiometricLoginEnabled(true);
            setBiometricEnabled(true);
            Alert.alert(uiString('Thành công', 'Success'), uiString('Đã bật đăng nhập sinh trắc học. Credentials sẽ được lưu sau khi bạn đăng nhập lại.', 'Biometric login enabled. Credentials will be saved after your next sign-in.'));
          }
        } else if (result.status !== 'cancelled') {
          Alert.alert(uiString('Không thể bật', 'Cannot enable'), result.message);
        }
      } else {
        await setBiometricLoginEnabled(false);
        await clearBiometricLoginCredentials();
        setBiometricEnabled(false);
      }
    },
    [uiString]
  );

  // ------------------------------------------------------------------
  // Handler: open system settings
  // ------------------------------------------------------------------
  const handleOpenSettings = useCallback(() => {
    Linking.openSettings().catch(() => {
      Alert.alert(uiString('Không thể mở', 'Cannot open'), uiString('Vui lòng vào Cài đặt thiết bị thủ công.', 'Please open device Settings manually.'));
    });
  }, [uiString]);

  // ------------------------------------------------------------------
  // Handler: Delete Account
  // ------------------------------------------------------------------
  const handleDeleteAccount = useCallback(() => {
    Alert.prompt(
      uiString('Xoá tài khoản', 'Delete Account'),
      uiString('Nhập mật khẩu để xác nhận. Hành động này không thể hoàn tác.', 'Enter your password to confirm. This action cannot be undone.'),
      [
        { text: uiString('Hủy', 'Cancel'), style: 'cancel' },
        {
          text: uiString('Xoá tài khoản', 'Delete Account'),
          style: 'destructive',
          onPress: async (password?: string) => {
            if (!password?.trim()) {
              Alert.alert(uiString('Lỗi', 'Error'), uiString('Vui lòng nhập mật khẩu.', 'Please enter your password.'));
              return;
            }
            try {
              await deleteAccount(password);
              Alert.alert(uiString('Đã xoá', 'Account Deleted'), uiString('Tài khoản đã được xoá. Bạn sẽ được chuyển về trang đăng nhập.', 'Your account has been deleted.'), [{ text: 'OK', onPress: () => router.replace('/signin') }]);
            } catch (err: any) {
              Alert.alert(uiString('Lỗi', 'Error'), err?.message ?? uiString('Không thể xoá tài khoản. Vui lòng thử lại.', 'Unable to delete account.'));
            }
          },
        },
      ],
      'secure-text',
    );
  }, [uiString]);

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------

  return (
    <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      {/* ================================================================
          SECTION 1: SECURITY AUTHENTICATION
          ================================================================ */}
      <SectionHeader title={uiString('Bảo mật & Xác thực', 'Security & Authentication')} icon="security" ui={ui} />

      {/* Biometric Row */}
      <Pressable
        onPress={() => handleBiometricToggle(!biometricEnabled)}
        style={({ pressed }) => [
          styles.actionRow,
          { backgroundColor: biometricEnabled ? ui.primaryButton + '10' : ui.chipBackground, borderColor: biometricEnabled ? ui.primaryButton + '30' : ui.chipBorder },
          pressed && { opacity: 0.7 },
        ]}
      >
        <View style={[styles.actionRowIcon, { backgroundColor: ui.primaryButton + '20' }]}>
          <MaterialIcons name="fingerprint" size={22} color={ui.primaryButton} />
        </View>
        <View style={styles.actionRowContent}>
          <Text style={[styles.actionRowLabel, { color: ui.textPrimary }]}>{biometricLabel}</Text>
          <Text style={[styles.actionRowDesc, { color: ui.textMuted }]}>
            {uiString('Dùng vân tay hoặc Face ID để đăng nhập nhanh', 'Use fingerprint or Face ID for quick login')}
          </Text>
        </View>
        <Switch
          value={biometricEnabled}
          onValueChange={handleBiometricToggle}
          trackColor={{ false: ui.switchOffTrack, true: ui.primaryButton }}
          thumbColor={biometricEnabled ? '#fff' : ui.switchOffThumb}
          ios_backgroundColor={ui.switchOffTrack}
          style={{ transform: [{ scaleX: 0.8 }, { scaleY: 0.8 }] }}
        />
      </Pressable>

      {/* PIN Row */}
      <ActionRow
        icon="pin"
        label={pinEnabled ? uiString('Đổi mã PIN', 'Change PIN') : uiString('Thiết lập mã PIN', 'PIN Code Setup')}
        description={pinEnabled ? uiString('Mã PIN đang bật — chạm để đổi hoặc xóa', 'PIN is active — tap to change or remove') : uiString('Tạo mã PIN 4–6 chữ số để bảo vệ tài khoản', 'Create a 4–6 digit PIN to protect your account')}
        badge={pinEnabled ? uiString('Đang bật', 'Active') : undefined}
        badgeColor={ui.successColor}
        onPress={() => router.push('/profile-actions/pin-setup' as any)}
        ui={ui}
      />

      {/* Change Password Row */}
      <ActionRow
        icon="lock-reset"
        label={uiString('Đổi mật khẩu', 'Change Password')}
        description={uiString('Thay đổi mật khẩu tài khoản của bạn', 'Change your account password')}
        onPress={() => router.push('/profile-actions/change-password' as any)}
        ui={ui}
      />

      {/* ================================================================
          SECTION 2: APP PERMISSIONS
          ================================================================ */}
      <SectionHeader title={uiString('Quyền ứng dụng', 'App Permissions')} icon="policy" ui={ui} />

      <View style={[styles.permContainer, { backgroundColor: ui.inputBackground, borderColor: ui.divider }]}>
        {PERMISSION_CONFIGS.map((config) => (
          <PermissionRow
            key={config.key}
            config={config}
            value={blePermissionStatus === 'ready'}
            onChange={handleBleToggle}
            language={language}
            ui={ui}
            customHint={uiString(
              blePermissionStatus === 'ready' ? 'Đã kết nối và sẵn sàng' : blePermissionStatus === 'bluetooth_disabled' ? 'Bluetooth đang tắt — bật lên để dùng' : blePermissionStatus === 'missing_permissions' ? 'Cần cấp quyền để sử dụng' : blePermissionStatus === 'permanent_denied' ? 'Đã từ chối — vào Cài đặt để bật' : 'Không khả dụng trên thiết bị này',
              blePermissionStatus === 'ready' ? 'Connected and ready' : blePermissionStatus === 'bluetooth_disabled' ? 'Bluetooth is off — turn on to use' : blePermissionStatus === 'missing_permissions' ? 'Permission required to use' : blePermissionStatus === 'permanent_denied' ? 'Denied — open Settings to enable' : 'Not available on this device',
            )}
          />
        ))}
        {/* Research Data Sharing Row */}
        <View style={[styles.permRow, { borderBottomColor: ui.divider }]}>
          <Pressable onPress={() => router.push('/profile-actions/legal-policies' as any)} style={({ pressed }) => [styles.permLeft, pressed && { opacity: 0.72 }]}>
            <View style={[styles.iconWrap, { backgroundColor: researchEnabled ? ui.primaryButton + '20' : ui.textMuted + '20' }]}>
              <MaterialIcons name="biotech" size={20} color={researchEnabled ? ui.primaryButton : ui.textMuted} />
            </View>
            <View style={styles.permLabelCol}>
              <Text style={[styles.permLabel, { color: ui.textPrimary }]}>
                {uiString('Chia sẻ dữ liệu cho nghiên cứu', 'Share Data for Research')}
              </Text>
              <Text style={[styles.permHint, { color: ui.textMuted }]}>
                {uiString('Đóng góp dữ liệu ẩn danh cho nghiên cứu y khoa', 'Contribute anonymized data for medical research')}
              </Text>
            </View>
          </Pressable>
          <Switch
            value={researchEnabled}
            onValueChange={async (enabled) => {
              setResearchEnabled(enabled);
              await setPermissionPreference('research', enabled);
            }}
            trackColor={{ false: ui.switchOffTrack, true: ui.primaryButton }}
            thumbColor={researchEnabled ? '#fff' : ui.switchOffThumb}
            ios_backgroundColor={ui.switchOffTrack}
            style={{ transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] }}
          />
        </View>
        <View style={[styles.permRow, styles.permRowLast]}>
          <Pressable onPress={() => router.push('/profile-actions/notification-settings' as any)} style={({ pressed }) => [styles.permLeft, pressed && { opacity: 0.72 }]}>
            <View style={[styles.iconWrap, { backgroundColor: notificationPermissionGranted ? ui.primaryButton + '20' : ui.textMuted + '20' }]}>
              <MaterialIcons name={notificationPermissionGranted ? 'notifications-active' : 'notifications-off'} size={20} color={notificationPermissionGranted ? ui.primaryButton : ui.textMuted} />
            </View>
            <View style={styles.permLabelCol}>
              <Text style={[styles.permLabel, { color: ui.textPrimary }]}>{uiString('Cài đặt thông báo', 'Notification Settings')}</Text>
              <Text style={[styles.permHint, { color: ui.textMuted }]}>
                {notificationPermissionGranted ? uiString('Đang bật - chạm vào dòng để chỉnh chi tiết', 'On - tap this row to tune details') : uiString('Chưa được cấp quyền - chạm để bật', 'Not granted - tap to enable')}
              </Text>
            </View>
          </Pressable>
          <Switch
            value={notificationPermissionGranted}
            onValueChange={async () => {
              if (!notificationPermissionGranted) {
                const { status } = await Notifications.requestPermissionsAsync();
                if (status === 'granted') {
                  setNotificationPermissionGranted(true);
                  setNotificationPrefs(prev => ({ ...prev, enabled: true }));
                  await setNotificationPreferences({ ...notificationPrefs, enabled: true });
                } else {
                  Alert.alert(uiString('Không thể bật', 'Cannot enable'), uiString('Vui lòng bật thông báo trong Cài đặt thiết bị.', 'Please enable notifications in device Settings.'), [
                    { text: uiString('Hủy', 'Cancel'), style: 'cancel' },
                    { text: uiString('Mở Cài đặt', 'Open Settings'), onPress: () => Linking.openSettings() },
                  ]);
                }
              } else {
                await Linking.openSettings();
              }
            }}
            trackColor={{ false: ui.switchOffTrack, true: ui.primaryButton }}
            thumbColor={notificationPermissionGranted ? '#fff' : ui.switchOffThumb}
            ios_backgroundColor={ui.switchOffTrack}
            style={{ transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] }}
          />
        </View>
      </View>

      <ActionRow
        icon="settings"
        label={uiString('Mở cài đặt hệ thống', 'Open System Settings')}
        description={uiString('Quản lý quyền ứng dụng trong Cài đặt iOS/Android', 'Manage app permissions in iOS/Android Settings')}
        onPress={handleOpenSettings}
        ui={ui}
      />

      {/* ================================================================
          SECTION 3: LEGAL & COMPLIANCE
          ================================================================ */}
      <SectionHeader title={uiString('Pháp lý & Tuân thủ', 'Legal & Compliance')} icon="gavel" ui={ui} />

      <View style={styles.actionsList}>
        <ActionRow
          icon="description"
          label={uiString('Chính sách & Pháp lý', 'Legal & Policies')}
          description={uiString('Chính sách bảo mật, Điều khoản sử dụng, Chính sách dữ liệu', 'Privacy Policy, Terms of Service, Data Usage Policy')}
          onPress={() => router.push('/profile-actions/legal-policies' as any)}
          ui={ui}
        />
      </View>

      {/* ================================================================
          SECTION 4: ACCOUNT ACTIONS
          ================================================================ */}
      <SectionHeader title={uiString('Tài khoản', 'Account')} icon="account-circle" ui={ui} />

      <View style={[styles.dangerZone, { borderColor: ui.dangerColor + '30', backgroundColor: ui.dangerColor + '08' }]}>
        <View style={styles.dangerZoneHeader}>
          <MaterialIcons name="warning" size={16} color={ui.dangerColor} />
          <Text style={[styles.dangerZoneTitle, { color: ui.dangerColor }]}>
            {uiString('Hành động nguy hiểm', 'Danger Zone')}
          </Text>
        </View>
        <Pressable onPress={handleDeleteAccount} style={({ pressed }) => [styles.dangerButton, { backgroundColor: ui.dangerColor }, pressed && { opacity: 0.8 }]}>
          <MaterialIcons name="person-remove" size={18} color="#fff" />
          <Text style={styles.dangerButtonText}>{uiString('Xóa tài khoản vĩnh viễn', 'Permanently Delete Account')}</Text>
        </Pressable>
      </View>

      <Pressable onPress={() => {
        Alert.alert(uiString('Đăng xuất', 'Sign Out'), uiString('Bạn có chắc muốn đăng xuất?', 'Are you sure you want to sign out?'), [
          { text: uiString('Hủy', 'Cancel'), style: 'cancel' },
          { text: uiString('Đăng xuất', 'Sign Out'), style: 'destructive', onPress: async () => { try { await logout(); router.replace('/signin'); } catch { router.replace('/signin'); } } },
        ]);
      }} style={({ pressed }) => [styles.dangerButton, { backgroundColor: ui.dangerColor }, pressed && { opacity: 0.8 }]}>
        <MaterialIcons name="logout" size={18} color="#fff" />
        <Text style={styles.dangerButtonText}>{uiString('Đăng xuất khỏi tài khoản', 'Sign Out of Account')}</Text>
      </Pressable>

      {/* App Version Footer */}
      <View style={styles.versionFooter}>
        <Text style={[styles.versionText, { color: ui.textMuted }]}>BoracleApp v1.0.0</Text>
        <Text style={[styles.versionText, { color: ui.textMuted }]}>
          {uiString('Tuân thủ Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân', 'Compliant with Decree 13/2023/NĐ-CP on personal data protection')}
        </Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  card: {
    padding: 16,
    borderRadius: 24,
    borderWidth: 1.5,
    gap: 20,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 14,
  },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 4,
  },
  sectionHeaderIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeaderText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.3,
  },

  permContainer: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  permRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
  },
  permRowLast: { borderBottomWidth: 0 },
  permLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  iconWrap: { padding: 7, borderRadius: 10, flexShrink: 0 },
  permLabelCol: { flex: 1, gap: 2 },
  permLabel: { fontSize: 15, fontWeight: '600' },
  permHint: { fontSize: 11, fontWeight: '500', lineHeight: 15 },

  actionsList: { gap: 10 },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  actionRowIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  actionRowContent: { flex: 1, gap: 2 },
  actionRowLabel: { fontSize: 15, fontWeight: '700' },
  actionRowDesc: { fontSize: 12, fontWeight: '500', lineHeight: 16 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, borderWidth: 1 },
  badgeText: { fontSize: 11, fontWeight: '700' },

  dangerZone: {
    borderWidth: 1.5,
    borderRadius: 18,
    padding: 16,
    gap: 14,
  },
  dangerZoneHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dangerZoneTitle: { fontSize: 13, fontWeight: '800', letterSpacing: 0.3 },
  dangerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
  },
  dangerButtonText: { color: '#fff', fontSize: 15, fontWeight: '800' },

  versionFooter: { alignItems: 'center', paddingTop: 8, gap: 4 },
  versionText: { fontSize: 11, fontWeight: '500', textAlign: 'center' },
});
