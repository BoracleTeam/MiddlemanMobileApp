import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable, Platform, Switch, Linking, Alert } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useProfileTheme } from './useProfileTheme';
import {
  getAllPermissionPreferences,
  setPermissionPreference,
  getBleAppEnabled,
  setBleAppEnabled,
} from '@/shared/preferences/AppPreferencesStore';

type PermissionKeyType = 'ble' | 'location' | 'health' | 'push';

type PermissionItem = {
  key: PermissionKeyType;
  labelKey: 'bluetooth' | 'location' | 'health_platform' | 'notifications';
  icon: keyof typeof MaterialIcons.glyphMap;
};

const PERMISSION_ITEMS: PermissionItem[] = [
  { key: 'ble', labelKey: 'bluetooth', icon: 'bluetooth' },
  { key: 'location', labelKey: 'location', icon: 'location-on' },
  { key: 'health', labelKey: 'health_platform', icon: 'favorite' },
  { key: 'push', labelKey: 'notifications', icon: 'notifications' },
];

type PermissionsPrivacySectionProps = {
  language: 'vi' | 'en';
  onLogout: () => void;
  onClearData: () => void;
  onManageDevices: () => void;
};

const openLocationSettings = (lang: 'vi' | 'en') => {
  if (Platform.OS === 'ios') {
    Linking.openURL('App-prefs:Privacy&path=LOCATION');
  } else {
    Linking.openSettings();
  }
};

const openHealthApp = () => {
  if (Platform.OS === 'ios') {
    Linking.openURL('x-apple-health://').catch(() => {
      Linking.openURL('x-apps://apple-health');
    });
  } else {
    try {
      Linking.openSettings();
    } catch {
      // fallback
    }
  }
};

const openNotificationSettings = (lang: 'vi' | 'en') => {
  if (Platform.OS === 'ios') {
    Linking.openURL('App-prefs:Notifications');
  } else {
    Linking.openSettings();
  }
};

export function PermissionsPrivacySection({ language, onLogout, onClearData, onManageDevices }: PermissionsPrivacySectionProps) {
  const ui = useProfileTheme();
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);

  const labelMap: Record<PermissionItem['labelKey'], { vi: string; en: string }> = {
    bluetooth: { vi: 'Bluetooth (BLE)', en: 'Bluetooth (BLE)' },
    location: { vi: 'Vị trí', en: 'Location' },
    health_platform: { vi: 'Nền tảng sức khỏe', en: 'Health Platform' },
    notifications: { vi: 'Thông báo', en: 'Notifications' },
  };

  const hintMap: Record<PermissionKeyType, { vi: string; en: string }> = {
    ble: {
      vi: 'Cho phép app quét thiết bị BLE',
      en: 'Allow app to scan for BLE devices',
    },
    location: {
      vi: 'Cho phép định vị để quét BLE',
      en: 'Allow location to scan for BLE',
    },
    health: {
      vi: 'Đồng bộ dữ liệu Apple Health',
      en: 'Sync Apple Health data',
    },
    push: {
      vi: 'Nhận thông báo từ app',
      en: 'Receive app notifications',
    },
  };

  const guideMap: Record<PermissionKeyType, { vi: string; en: string }> = {
    ble: {
      vi: 'Vào Cài đặt → Bluetooth để bật',
      en: 'Go to Settings → Bluetooth to enable',
    },
    location: {
      vi: 'Nhấn để mở Cài đặt Vị trí',
      en: 'Tap to open Location Settings',
    },
    health: {
      vi: 'Nhấn để mở app Sức khỏe',
      en: 'Tap to open Health app',
    },
    push: {
      vi: 'Vào Cài đặt → Thông báo để bật',
      en: 'Go to Settings → Notifications to enable',
    },
  };

  // Permissions state — tracks user's app-level preference.
  // Note: system-level permissions (Location, Bluetooth, Push) cannot be toggled by the app.
  // Tapping the row opens the appropriate system settings page directly.
  const [permissions, setPermissions] = useState<Record<PermissionKeyType, boolean>>({
    ble: false,
    location: false,
    health: false,
    push: false,
  });

  // Separate BLE app-level toggle (controls whether app performs BLE scanning)
  const [bleEnabled, setBleEnabled] = useState(false);

  useEffect(() => {
    Promise.all([getAllPermissionPreferences(), getBleAppEnabled()]).then(([savedPerms, savedBle]) => {
      setPermissions({
        ble: savedPerms.ble,
        location: savedPerms.location,
        health: savedPerms.health,
        push: savedPerms.push,
      });
      setBleEnabled(savedBle);
    });
  }, []);

  const handleRowPress = useCallback(
    async (key: PermissionKeyType) => {
      if (key === 'location') {
        openLocationSettings(language);
      } else if (key === 'health') {
        openHealthApp();
      } else if (key === 'push') {
        openNotificationSettings(language);
      } else if (key === 'ble') {
        Linking.openSettings();
      }
    },
    [language]
  );

  const handlePermissionToggle = useCallback(
    async (key: PermissionKeyType, enabled: boolean) => {
      setPermissions((prev) => ({ ...prev, [key]: enabled }));
      await setPermissionPreference(key, enabled);

      if (key === 'health' && enabled) {
        openHealthApp();
      }

      if (key === 'push' && Platform.OS === 'ios' && enabled) {
        openNotificationSettings(language);
      }
    },
    [language]
  );

  const handleBleToggle = useCallback(
    async (enabled: boolean) => {
      setBleEnabled(enabled);
      await setBleAppEnabled(enabled);

      if (enabled) {
        setPermissions((prev) => ({ ...prev, ble: true }));
        await setPermissionPreference('ble', true);
        Alert.alert(
          uiString('Đã bật BLE', 'BLE Enabled'),
          uiString(
            'App đã sẵn sàng quét thiết bị BLE. Vào tab BLE để bắt đầu.',
            'App is ready to scan for BLE devices. Go to the BLE tab to start.'
          ),
          [{ text: 'OK' }]
        );
      }
    },
    [uiString]
  );

  const handleOpenSettings = useCallback(() => {
    Linking.openSettings().catch(() => {
      Alert.alert(
        uiString('Không thể mở', 'Cannot open'),
        uiString('Vui lòng vào Cài đặt thiết bị thủ công.', 'Please open device Settings manually.')
      );
    });
  }, [uiString]);

  return (
    <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>
        {uiString('Quyền & Bảo Mật', 'Permissions & Privacy')}
      </Text>

      {/* Permission toggles */}
      <View style={[styles.permContainer, { backgroundColor: ui.inputBackground, borderColor: ui.divider }]}>
        {PERMISSION_ITEMS.map((item, idx) => {
          const isBle = item.key === 'ble';
          const isActive = isBle ? bleEnabled : permissions[item.key];

          return (
            <Pressable
              key={item.key}
              onPress={() => handleRowPress(item.key)}
              style={[
                styles.permRow,
                idx < PERMISSION_ITEMS.length - 1 && {
                  borderBottomWidth: 1,
                  borderBottomColor: ui.divider,
                },
              ]}
            >
              <View style={styles.permLeft}>
                <View
                  style={[
                    styles.iconWrap,
                    { backgroundColor: isActive ? ui.primaryButton + '20' : ui.textMuted + '20' },
                  ]}
                >
                  <MaterialIcons
                    name={item.icon}
                    size={20}
                    color={isActive ? ui.primaryButton : ui.textMuted}
                  />
                </View>
                <View style={styles.permLabelCol}>
                  <Text style={[styles.permText, { color: ui.textPrimary }]}>
                    {labelMap[item.labelKey][language]}
                  </Text>
                  <Text style={[styles.permHint, { color: ui.textMuted }]}>
                    {hintMap[item.key][language]}
                  </Text>
                  {/* Guide text — tells user where to go */}
                  <Text style={[styles.permGuide, { color: ui.primaryButton }]}>
                    {guideMap[item.key][language]} ›
                  </Text>
                </View>
              </View>
              <Switch
                value={isActive}
                onValueChange={(val) =>
                  isBle ? handleBleToggle(val) : handlePermissionToggle(item.key, val)
                }
                trackColor={{ false: ui.chipBorder, true: ui.primaryButton }}
                thumbColor={Platform.OS === 'ios' ? '#fff' : isActive ? '#fff' : '#f4f3f4'}
                ios_backgroundColor={ui.chipBorder}
                style={{ transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] }}
              />
            </Pressable>
          );
        })}
      </View>

      {/* Quick link to system settings */}
      <Pressable
        onPress={handleOpenSettings}
        style={({ pressed }) => [
          styles.settingsLink,
          { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
          pressed && { opacity: 0.7 },
        ]}
      >
        <MaterialIcons name="settings" size={18} color={ui.primaryButton} />
        <Text style={[styles.settingsLinkText, { color: ui.textPrimary }]}>
          {uiString('Mở cài đặt hệ thống', 'Open system settings')}
        </Text>
        <MaterialIcons name="open-in-new" size={16} color={ui.textMuted} />
      </Pressable>

      {/* Export & Devices */}
      <View style={styles.actionsGrid}>
        <Pressable
          onPress={onManageDevices}
          style={({ pressed }) => [
            styles.actionHalfButton,
            { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
            pressed && { opacity: 0.7 },
          ]}
        >
          <MaterialIcons name="devices" size={22} color={ui.primaryButton} />
          <Text style={[styles.actionHalfLabel, { color: ui.textPrimary }]}>
            {uiString('Quản lý thiết bị', 'Manage Devices')}
          </Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.actionHalfButton,
            { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
            pressed && { opacity: 0.7 },
          ]}
        >
          <MaterialIcons name="file-download" size={22} color={ui.primaryButton} />
          <Text style={[styles.actionHalfLabel, { color: ui.textPrimary }]}>
            {uiString('Xuất PDF', 'Export PDF')}
          </Text>
        </Pressable>
      </View>

      <View style={[styles.divider, { backgroundColor: ui.divider }]} />

      {/* Danger zone */}
      <View style={styles.dangerZone}>
        <Pressable
          style={({ pressed }) => [
            styles.dangerBtn,
            { backgroundColor: ui.warningColor + '15', borderColor: ui.warningColor + '40' },
            pressed && { backgroundColor: ui.warningColor + '30' },
          ]}
          onPress={onClearData}
        >
          <MaterialIcons name="delete-sweep" size={20} color={ui.warningColor} />
          <Text style={[styles.dangerBtnText, { color: ui.warningColor }]}>
            {uiString('Xoá dữ liệu cục bộ', 'Clear Local Data')}
          </Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.dangerBtn,
            { backgroundColor: ui.dangerColor + '15', borderColor: ui.dangerColor + '40' },
            pressed && { backgroundColor: ui.dangerColor + '30' },
          ]}
          onPress={onLogout}
        >
          <MaterialIcons name="logout" size={20} color={ui.dangerColor} />
          <Text style={[styles.dangerBtnText, { color: ui.dangerColor }]}>
            {uiString('Đăng xuất', 'Logout')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    borderRadius: 24,
    borderWidth: 1.5,
    gap: 16,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 14,
  },
  sectionTitle: {
    fontSize: 18,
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
  },
  permLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    flex: 1,
  },
  iconWrap: {
    padding: 7,
    borderRadius: 10,
    flexShrink: 0,
    marginTop: 2,
  },
  permLabelCol: {
    flex: 1,
    gap: 1,
  },
  permText: {
    fontSize: 15,
    fontWeight: '600',
  },
  permHint: {
    fontSize: 11,
    fontWeight: '500',
  },
  permGuide: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  settingsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  settingsLinkText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  actionsGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  actionHalfButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
  },
  actionHalfLabel: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  divider: {
    height: 1,
    width: '100%',
  },
  dangerZone: {
    gap: 10,
  },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  dangerBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
