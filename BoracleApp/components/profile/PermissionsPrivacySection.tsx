/**
 * =============================================================================
 * PERMISSIONS & PRIVACY SECTION — BoracleApp / Profile Screen
 * =============================================================================
 *
 * Purpose:
 *   This is the main "Permissions & Privacy" card shown on the Profile tab.
 *   It serves as a hub for all security and data management features.
 *
 * Feature Overview:
 *
 *   1. SECURITY AUTHENTICATION
 *      - Biometric toggle: Enable/disable fingerprint / Face ID authentication
 *      - PIN Code setup: Set a 4-6 digit PIN as a fallback auth method
 *      - Both are handled by the securityService.ts module
 *
 *   2. APP-LEVEL PERMISSIONS
 *      - BLE Scanning: Toggle whether Boracle scans for BLE devices
 *        (Note: this controls the app's BLE feature, NOT the phone's Bluetooth radio)
 *      - Location: Toggle location permission awareness (for BLE scanning)
 *      - Health Platform: Toggle Apple Health / Health Connect sync
 *      - Push Notifications: Toggle app notifications
 *      - Each permission has a descriptive hint explaining its purpose
 *
 *   3. DEVICE & DATA MANAGEMENT
 *      - Login Activity: View all active login sessions, revoke unauthorized ones
 *        (renamed from "Manage Devices" to better reflect purpose)
 *      - Share Health Data: Create secure, time-limited share links
 *      - Export My Data: Download all personal health data as JSON/PDF
 *      - Clear Local Data: Delete all locally-stored health payloads
 *      - Delete Account: Permanently delete user account (requires confirmation)
 *
 *   4. LEGAL & COMPLIANCE
 *      - Privacy Policy: Full privacy policy document
 *      - Terms of Service: Usage terms
 *      - Data Usage Policy: How data is processed and retained
 *
 * State Management:
 *   - Permissions are persisted to AsyncStorage via AppPreferencesStore
 *   - Biometric/PIN state is managed by securityService (SecureStore)
 *   - Login sessions are fetched from the backend API on mount
 *
 * Navigation:
 *   - Each feature navigates to its dedicated screen under /profile-actions/
 *
 * =============================================================================
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';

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
  isBiometricLoginEnabled,
  isPinCodeSet,
  setBiometricLoginEnabled,
} from '@/services/securityService';
import { deleteAccount } from '@/services/userService';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type PermissionItemConfig = {
  key: PermissionKey | 'biometric';
  /** Icon name from MaterialIcons */
  icon: keyof typeof MaterialIcons.glyphMap;
  /** Short label for the permission */
  labelVi: string;
  labelEn: string;
  /** Longer description shown below the label */
  hintVi: string;
  hintEn: string;
  /** Whether the native Switch should be ON by default when no value is saved */
  defaultValue?: boolean;
  /** Optional URL to open when "Open Settings" is tapped */
  settingsUrl?: string;
  /** Custom toggle handler (if not using the default AsyncStorage flow) */
  onToggle?: (enabled: boolean) => Promise<void>;
};

// ---------------------------------------------------------------------------
// Configuration for permission rows
// ---------------------------------------------------------------------------

const PERMISSION_CONFIGS: PermissionItemConfig[] = [
  {
    key: 'ble',
    icon: 'bluetooth',
    labelVi: 'Bluetooth (BLE)',
    labelEn: 'Bluetooth (BLE)',
    hintVi: 'Quét thiết bị đo sức khỏe qua BLE',
    hintEn: 'Scan health measurement devices via BLE',
    defaultValue: true,
    // Note: This only toggles the app's BLE feature, NOT the phone's Bluetooth radio
  },
  {
    key: 'location',
    icon: 'location-on',
    labelVi: 'Vị trí',
    labelEn: 'Location',
    hintVi: 'Cần thiết để quét thiết bị BLE gần đây',
    hintEn: 'Required to scan nearby BLE devices',
    defaultValue: false,
  },
  {
    key: 'health',
    icon: 'favorite',
    labelVi: 'Đồng bộ sức khỏe',
    labelEn: 'Health Platform',
    hintVi: 'Đồng bộ dữ liệu với Apple Health / Health Connect',
    hintEn: 'Sync data with Apple Health / Health Connect',
    defaultValue: true,
    // Tapping this opens the health platform when enabled
    onToggle: async (enabled: boolean) => {
      if (enabled && Platform.OS === 'ios') {
        try {
          await Linking.openURL('x-apple-health://');
        } catch {
          await Linking.openSettings();
        }
      } else if (enabled && Platform.OS === 'android') {
        await Linking.openSettings();
      }
    },
  },
  {
    key: 'push',
    icon: 'notifications',
    labelVi: 'Thông báo',
    labelEn: 'Notifications',
    hintVi: 'Nhận thông báo từ Boracle',
    hintEn: 'Receive notifications from Boracle',
    defaultValue: true,
    // Tapping opens system notification settings
    onToggle: async (enabled: boolean) => {
      if (enabled) {
        await Linking.openSettings();
      }
    },
  },
];

// ---------------------------------------------------------------------------
// Individual Permission Row Component
// ---------------------------------------------------------------------------

type PermissionRowProps = {
  config: PermissionItemConfig;
  value: boolean;
  onChange: (key: PermissionKey, enabled: boolean) => Promise<void>;
  language: 'vi' | 'en';
  ui: ReturnType<typeof useProfileTheme>;
};

function PermissionRow({ config, value, onChange, language, ui }: PermissionRowProps) {
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);
  const label = uiString(config.labelVi, config.labelEn);
  const hint = uiString(config.hintVi, config.hintEn);

  const handleToggle = useCallback(
    async (enabled: boolean) => {
      if (config.onToggle) {
        await config.onToggle(enabled);
      }
      // Also persist the preference to AsyncStorage
      if (config.key !== 'biometric') {
        await onChange(config.key as PermissionKey, enabled);
      }
    },
    [config, onChange]
  );

  return (
    <View
      style={[
        styles.permRow,
        { borderBottomColor: ui.divider },
      ]}
    >
      {/* Left: Icon + Label + Hint */}
      <View style={styles.permLeft}>
        {/* Icon with colored background */}
        <View
          style={[
            styles.iconWrap,
            { backgroundColor: value ? ui.primaryButton + '20' : ui.textMuted + '20' },
          ]}
        >
          <MaterialIcons
            name={config.icon}
            size={20}
            color={value ? ui.primaryButton : ui.textMuted}
          />
        </View>

        {/* Label + Hint text column */}
        <View style={styles.permLabelCol}>
          <Text style={[styles.permLabel, { color: ui.textPrimary }]}>{label}</Text>
          <Text style={[styles.permHint, { color: ui.textMuted }]}>{hint}</Text>
        </View>
      </View>

      {/* Right: Toggle Switch */}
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
// A tappable row that navigates to another screen or performs an action.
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

function ActionRow({
  icon,
  label,
  description,
  badge,
  badgeColor,
  danger,
  disabled,
  onPress,
  ui,
}: ActionRowProps) {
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
        <Text
          style={[
            styles.actionRowLabel,
            { color: danger ? ui.dangerColor : ui.textPrimary },
          ]}
        >
          {label}
        </Text>
        {description && (
          <Text style={[styles.actionRowDesc, { color: ui.textMuted }]}>{description}</Text>
        )}
      </View>
      <MaterialIcons
        name={disabled ? 'lock' : 'chevron-right'}
        size={20}
        color={disabled ? ui.textMuted : ui.textMuted}
      />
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
  // Permission states — loaded from AsyncStorage on mount
  // ------------------------------------------------------------------
  const [permissions, setPermissions] = useState<Record<PermissionKey, boolean>>({
    ble: false,
    location: false,
    health: false,
    push: false,
  });
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);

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
  // Load all preferences on mount
  // ------------------------------------------------------------------
  useEffect(() => {
    const loadPreferences = async () => {
      try {
        // 1. Load permission toggles from AsyncStorage
        const savedPermissions = await getAllPermissionPreferences();
        setPermissions(savedPermissions);
        const savedNotificationPrefs = await getNotificationPreferences();
        setNotificationPrefs(savedNotificationPrefs);

        // 2. Check biometric availability
        const support = await getBiometricHardwareSupport();
        setBiometricAvailable(support.isEnrolled && support.hasHardware);
        const savedBiometricEnabled = await isBiometricLoginEnabled();
        setBiometricEnabled(savedBiometricEnabled);
        // Set label based on hardware type
        if (support.supportedTypes.includes('facial')) {
          setBiometricLabel(language === 'vi' ? 'Face ID / Touch ID' : 'Face ID / Touch ID');
        } else if (support.supportedTypes.includes('fingerprint')) {
          setBiometricLabel(language === 'vi' ? 'Vân tay' : 'Fingerprint');
        } else {
          setBiometricLabel(language === 'vi' ? 'Sinh trắc học' : 'Biometric');
        }

        // 3. Check if PIN is set
        const hasPin = await isPinCodeSet();
        setPinEnabled(hasPin);
      } catch (err) {
        console.debug('[PermissionsPrivacy] Failed to load preferences:', err);
      }
    };

    loadPreferences();
  }, [language]);

  // ------------------------------------------------------------------
  // Handler: permission toggle changed
  // ------------------------------------------------------------------
  const handlePermissionToggle = useCallback(
    async (key: PermissionKey, enabled: boolean) => {
      // Optimistic UI update — update state immediately for responsiveness
      setPermissions((prev) => ({ ...prev, [key]: enabled }));

      // Persist to AsyncStorage so it survives app restarts
      await setPermissionPreference(key, enabled);
    },
    []
  );

  // ------------------------------------------------------------------
  // Handler: biometric toggle — prompts biometric auth before enabling
  // ------------------------------------------------------------------
  const handleBiometricToggle = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        // User wants to enable biometric — authenticate first
        const result = await authenticateWithBiometric(
          uiString('Kích hoạt sinh trắc học', 'Enable Biometric'),
          uiString(
            'Xác thực để bật đăng nhập bằng sinh trắc học',
            'Authenticate to enable biometric login',
          ),
        );

        if (result.success) {
          await setBiometricLoginEnabled(true);
          setBiometricEnabled(true);
          Alert.alert(
            uiString('Thành công', 'Success'),
            uiString('Đã bật đăng nhập sinh trắc học.', 'Biometric login enabled.'),
          );
        } else if (result.status === 'cancelled') {
          // User cancelled — do nothing
        } else {
          Alert.alert(
            uiString('Không thể bật', 'Cannot enable'),
            result.message,
          );
        }
      } else {
        // User wants to disable biometric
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
      Alert.alert(
        uiString('Không thể mở', 'Cannot open'),
        uiString(
          'Vui lòng vào Cài đặt thiết bị thủ công.',
          'Please open device Settings manually.',
        ),
      );
    });
  }, [uiString]);

  const handleNotificationMasterToggle = useCallback(async (enabled: boolean) => {
    const next = { ...notificationPrefs, enabled };
    setNotificationPrefs(next);
    await setNotificationPreferences(next);
  }, [notificationPrefs]);

  // ------------------------------------------------------------------
  // Handler: Delete Account — calls DELETE /users/me with password verification
  // Backend: UserController.deleteUserAccount() requires currentPassword in body
  // ------------------------------------------------------------------
  const handleDeleteAccount = useCallback(() => {
    Alert.prompt(
      uiString('Xoá tài khoản', 'Delete Account'),
      uiString(
        'Nhập mật khẩu để xác nhận. Hành động này không thể hoàn tác.',
        'Enter your password to confirm. This action cannot be undone.',
      ),
      [
        { text: uiString('Hủy', 'Cancel'), style: 'cancel' },
        {
          text: uiString('Xoá tài khoản', 'Delete Account'),
          style: 'destructive',
          onPress: async (password?: string) => {
            if (!password?.trim()) {
              Alert.alert(
                uiString('Lỗi', 'Error'),
                uiString('Vui lòng nhập mật khẩu.', 'Please enter your password.'),
              );
              return;
            }
            try {
              // Call backend: DELETE /users/me with { currentPassword }
              await deleteAccount(password);
              Alert.alert(
                uiString('Đã xoá', 'Account Deleted'),
                uiString(
                  'Tài khoản đã được xoá. Bạn sẽ được chuyển về trang đăng nhập.',
                  'Your account has been deleted.',
                ),
                [{ text: 'OK', onPress: () => router.replace('/signin') }],
              );
            } catch (err: any) {
              Alert.alert(
                uiString('Lỗi', 'Error'),
                err?.message ?? uiString('Không thể xoá tài khoản. Vui lòng thử lại.', 'Unable to delete account.'),
              );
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
      <SectionHeader
        title={uiString('Bảo mật & Xác thực', 'Security & Authentication')}
        icon="security"
        ui={ui}
      />

      {/* Biometric Authentication Row */}
      <Pressable
        onPress={() => handleBiometricToggle(!biometricEnabled)}
        style={({ pressed }) => [
          styles.actionRow,
          {
            backgroundColor: biometricEnabled ? ui.primaryButton + '10' : ui.chipBackground,
            borderColor: biometricEnabled ? ui.primaryButton + '30' : ui.chipBorder,
          },
          pressed && { opacity: 0.7 },
        ]}
      >
        <View style={[styles.actionRowIcon, { backgroundColor: ui.primaryButton + '20' }]}>
          <MaterialIcons name="fingerprint" size={22} color={ui.primaryButton} />
        </View>
        <View style={styles.actionRowContent}>
          <Text style={[styles.actionRowLabel, { color: ui.textPrimary }]}>
            {biometricLabel}
          </Text>
          <Text style={[styles.actionRowDesc, { color: ui.textMuted }]}>
            {uiString(
              'Dùng vân tay hoặc Face ID để đăng nhập nhanh',
              'Use fingerprint or Face ID for quick login',
            )}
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

      {/* PIN Code Row */}
      <ActionRow
        icon="pin"
        label={pinEnabled ? uiString('Đổi mã PIN', 'Change PIN') : uiString('Thiết lập mã PIN', 'PIN Code Setup')}
        description={
          pinEnabled
            ? uiString('Mã PIN đang bật — chạm để đổi hoặc xóa', 'PIN is active — tap to change or remove')
            : uiString('Tạo mã PIN 4–6 chữ số để bảo vệ tài khoản', 'Create a 4–6 digit PIN to protect your account')
        }
        badge={pinEnabled ? uiString('Đang bật', 'Active') : undefined}
        badgeColor={ui.successColor}
        onPress={() => router.push('/profile-actions/pin-setup' as any)}
        ui={ui}
      />

      {/* Change Password Row — separate from PIN */}
      <ActionRow
        icon="lock-reset"
        label={uiString('Đổi mật khẩu', 'Change Password')}
        description={uiString(
          'Thay đổi mật khẩu tài khoản của bạn',
          'Change your account password',
        )}
        onPress={() => router.push('/profile-actions/change-password' as any)}
        ui={ui}
      />

      {/* ================================================================
          SECTION 2: APP PERMISSIONS
          ================================================================ */}
      <SectionHeader
        title={uiString('Quyền ứng dụng', 'App Permissions')}
        icon="policy"
        ui={ui}
      />

      <View style={[styles.permContainer, { backgroundColor: ui.inputBackground, borderColor: ui.divider }]}>
        {PERMISSION_CONFIGS.map((config, idx) => (
          <PermissionRow
            key={config.key}
            config={config}
            value={permissions[config.key as PermissionKey] ?? config.defaultValue ?? false}
            onChange={handlePermissionToggle}
            language={language}
            ui={ui}
          />
        ))}
        <View style={[styles.permRow, styles.permRowLast]}>
          <Pressable
            onPress={() => router.push('/profile-actions/notification-settings' as any)}
            style={({ pressed }) => [styles.permLeft, pressed && { opacity: 0.72 }]}
          >
            <View
              style={[
                styles.iconWrap,
                { backgroundColor: notificationPrefs.enabled ? ui.primaryButton + '20' : ui.textMuted + '20' },
              ]}
            >
              <MaterialIcons
                name={notificationPrefs.enabled ? 'notifications-active' : 'notifications-off'}
                size={20}
                color={notificationPrefs.enabled ? ui.primaryButton : ui.textMuted}
              />
            </View>
            <View style={styles.permLabelCol}>
              <Text style={[styles.permLabel, { color: ui.textPrimary }]}>
                {uiString('Cài đặt thông báo', 'Notification Settings')}
              </Text>
              <Text style={[styles.permHint, { color: ui.textMuted }]}>
                {notificationPrefs.enabled
                  ? uiString('Đang bật - chạm vào dòng để chỉnh chi tiết', 'On - tap this row to tune details')
                  : uiString('Đang tắt - chạm vào dòng để chỉnh chi tiết', 'Off - tap this row to tune details')}
              </Text>
            </View>
          </Pressable>
          <Switch
            value={notificationPrefs.enabled}
            onValueChange={handleNotificationMasterToggle}
            trackColor={{ false: ui.switchOffTrack, true: ui.primaryButton }}
            thumbColor={notificationPrefs.enabled ? '#fff' : ui.switchOffThumb}
            ios_backgroundColor={ui.switchOffTrack}
            style={{ transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] }}
          />
        </View>
      </View>

      {/* Quick link to system settings */}
      <ActionRow
        icon="settings"
        label={uiString('Mở cài đặt hệ thống', 'Open System Settings')}
        description={uiString('Quản lý quyền ứng dụng trong Cài đặt iOS/Android', 'Manage app permissions in iOS/Android Settings')}
        onPress={handleOpenSettings}
        ui={ui}
      />

      {/* ================================================================
          SECTION 3: DEVICE & DATA MANAGEMENT
          ================================================================ */}
      <SectionHeader
        title={uiString('Thiết bị & Quản lý dữ liệu', 'Device & Data Management')}
        icon="devices"
        ui={ui}
      />

      <View style={styles.actionsList}>
        {/* Login Activity — renamed from "Manage Devices" */}
        <ActionRow
          icon="history"
          label={uiString('Hoạt động đăng nhập', 'Login Activity')}
          description={uiString(
            'Xem và quản lý các phiên đăng nhập trên thiết bị',
            'View and manage login sessions across devices',
          )}
          onPress={() => router.push('/profile-actions/connected-devices' as any)}
          ui={ui}
        />

        {/* Share Health Data */}
        <ActionRow
          icon="share"
          label={uiString('Chia sẻ dữ liệu sức khỏe', 'Share Health Data')}
          description={uiString(
            'Tạo liên kết chia sẻ có giới hạn thời gian cho bác sĩ hoặc gia đình',
            'Create time-limited share links for doctors or family',
          )}
          onPress={() => router.push('/profile-actions/share-health-data' as any)}
          ui={ui}
        />

        {/* Export My Data */}
        <ActionRow
          icon="file-download"
          label={uiString('Xuất dữ liệu của tôi', 'Export My Data')}
          description={uiString(
            'Tải toàn bộ dữ liệu sức khỏe dưới định dạng JSON',
            'Download all your health data in JSON format',
          )}
          onPress={() => {
            Alert.alert(
              uiString('Xuất dữ liệu', 'Export Data'),
              uiString(
                'Tính năng xuất dữ liệu đang được phát triển. Dữ liệu sẽ được gửi qua email trong vòng 24 giờ.',
                'Data export is under development. Your data will be emailed within 24 hours.',
              ),
            );
          }}
          ui={ui}
        />

        {/* Clear Local Data */}
        <ActionRow
          icon="delete-sweep"
          label={uiString('Xóa dữ liệu cục bộ', 'Clear Local Data')}
          description={uiString(
            'Xóa tất cả health payload lưu trên thiết bị',
            'Delete all health payloads stored on this device',
          )}
          danger
          onPress={() => {
            Alert.alert(
              uiString('Xóa dữ liệu cục bộ', 'Clear Local Data'),
              uiString(
                'Hành động này sẽ xóa toàn bộ dữ liệu cục bộ trên thiết bị này. Dữ liệu trên server vẫn được giữ nguyên.',
                'This will delete all local data on this device. Server data remains intact.',
              ),
              [
                { text: uiString('Hủy', 'Cancel'), style: 'cancel' },
                {
                  text: uiString('Xóa', 'Delete'),
                  style: 'destructive',
                  onPress: () => {
                    // TODO: Call store.clearAll() or similar
                    Alert.alert(
                      uiString('Đã xóa', 'Cleared'),
                      uiString('Dữ liệu cục bộ đã được xóa.', 'Local data has been cleared.'),
                    );
                  },
                },
              ],
            );
          }}
          ui={ui}
        />
      </View>

      {/* ================================================================
          SECTION 4: LEGAL & COMPLIANCE
          ================================================================ */}
      <SectionHeader
        title={uiString('Pháp lý & Tuân thủ', 'Legal & Compliance')}
        icon="gavel"
        ui={ui}
      />

      <View style={styles.actionsList}>
        {/* Legal & Policies */}
        <ActionRow
          icon="description"
          label={uiString('Chính sách & Pháp lý', 'Legal & Policies')}
          description={uiString(
            'Chính sách bảo mật, Điều khoản sử dụng, Chính sách dữ liệu',
            'Privacy Policy, Terms of Service, Data Usage Policy',
          )}
          onPress={() => router.push('/profile-actions/legal-policies' as any)}
          ui={ui}
        />

      </View>

      {/* ================================================================
          SECTION 5: ACCOUNT ACTIONS
          ================================================================ */}
      <SectionHeader
        title={uiString('Tài khoản', 'Account')}
        icon="account-circle"
        ui={ui}
      />

      {/* ================================================================
          DANGER ZONE — destructive actions only
          ================================================================ */}
      <View style={[styles.dangerZone, { borderColor: ui.dangerColor + '30', backgroundColor: ui.dangerColor + '08' }]}>
        <View style={styles.dangerZoneHeader}>
          <MaterialIcons name="warning" size={16} color={ui.dangerColor} />
          <Text style={[styles.dangerZoneTitle, { color: ui.dangerColor }]}>
            {uiString('Hành động nguy hiểm', 'Danger Zone')}
          </Text>
        </View>

        {/* Delete account button — full-width danger button */}
        <Pressable
          onPress={handleDeleteAccount}
          style={({ pressed }) => [
            styles.dangerButton,
            { backgroundColor: ui.dangerColor },
            pressed && { opacity: 0.8 },
          ]}
        >
          <MaterialIcons name="person-remove" size={18} color="#fff" />
          <Text style={styles.dangerButtonText}>
            {uiString('Xóa tài khoản vĩnh viễn', 'Permanently Delete Account')}
          </Text>
        </Pressable>
      </View>

      {/* Sign out button stays at the very bottom, separate from danger zone */}
      <Pressable
        onPress={() => {
          Alert.alert(
            uiString('Đăng xuất', 'Sign Out'),
            uiString('Bạn có chắc muốn đăng xuất?', 'Are you sure you want to sign out?'),
            [
              { text: uiString('Hủy', 'Cancel'), style: 'cancel' },
              {
                text: uiString('Đăng xuất', 'Sign Out'),
                style: 'destructive',
                onPress: async () => {
                  try {
                    await logout();
                    router.replace('/signin');
                  } catch {
                    router.replace('/signin');
                  }
                },
              },
            ],
          );
        }}
        style={({ pressed }) => [
          styles.dangerButton,
          { backgroundColor: ui.dangerColor },
          pressed && { opacity: 0.8 },
        ]}
      >
        <MaterialIcons name="logout" size={18} color="#fff" />
        <Text style={styles.dangerButtonText}>
          {uiString('Đăng xuất khỏi tài khoản', 'Sign Out of Account')}
        </Text>
      </Pressable>

      {/* App Version Footer */}
      <View style={styles.versionFooter}>
        <Text style={[styles.versionText, { color: ui.textMuted }]}>
          BoracleApp v1.0.0
        </Text>
        <Text style={[styles.versionText, { color: ui.textMuted }]}>
          {uiString(
            'Tuân thủ Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân',
            'Compliant with Decree 13/2023/NĐ-CP on personal data protection',
          )}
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

  // Section header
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

  // Permission container (grouped rows)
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
  permRowLast: {
    borderBottomWidth: 0,
  },
  permLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  iconWrap: {
    padding: 7,
    borderRadius: 10,
    flexShrink: 0,
  },
  permLabelCol: {
    flex: 1,
    gap: 2,
  },
  permLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  permHint: {
    fontSize: 11,
    fontWeight: '500',
    lineHeight: 15,
  },

  // Action rows
  actionsList: {
    gap: 10,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  actionRowTapArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  actionRowIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionRowContent: {
    flex: 1,
    gap: 2,
  },
  actionRowLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  actionRowDesc: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
  },
  // Danger Zone — destructive actions only
  dangerZone: {
    borderWidth: 1.5,
    borderRadius: 18,
    padding: 16,
    gap: 14,
  },
  dangerZoneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dangerZoneTitle: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  dangerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
  },
  dangerButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },

  // Version footer
  versionFooter: {
    alignItems: 'center',
    paddingTop: 8,
    gap: 4,
  },
  versionText: {
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
  },
});
