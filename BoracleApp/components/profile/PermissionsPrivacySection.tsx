import React from 'react';
import { View, Text, StyleSheet, Pressable, Platform, Switch } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useProfileTheme } from './useProfileTheme';

type PermissionsPrivacySectionProps = {
  language: 'vi' | 'en';
  onLogout: () => void;
  onClearData: () => void;
  onManageDevices: () => void;
};

export function PermissionsPrivacySection({ language, onLogout, onClearData, onManageDevices }: PermissionsPrivacySectionProps) {
  const ui = useProfileTheme();
  
  const uiString = (vi: string, en: string) => language === 'vi' ? vi : en;

  // Mock permission states.
  const permissions = [
    { key: 'ble', label: 'Bluetooth (BLE)', active: true, icon: 'bluetooth' as const },
    { key: 'location', label: uiString('Vị trí', 'Location'), active: false, icon: 'location-on' as const },
    { key: 'health', label: 'Health Platform', active: true, icon: 'favorite' as const },
    { key: 'push', label: uiString('Thông báo', 'Notifications'), active: true, icon: 'notifications' as const },
  ];

  return (
    <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{uiString('Quyền & Bảo Mật', 'Permissions & Privacy')}</Text>

      {/* Modern Permission Checkers using native iOS/Android Switches for "wow" factor */}
      <View style={[styles.permContainer, { backgroundColor: ui.inputBackground, borderColor: ui.divider }]}>
        {permissions.map((p, idx) => (
          <View 
            key={p.key} 
            style={[styles.permRow, idx < permissions.length - 1 && { borderBottomWidth: 1, borderBottomColor: ui.divider }]}
          >
            <View style={styles.permLeft}>
              <View style={[styles.iconWrap, { backgroundColor: p.active ? ui.successColor + '20' : ui.textMuted + '20' }]}>
                 <MaterialIcons name={p.icon} size={20} color={p.active ? ui.successColor : ui.textMuted} />
              </View>
              <Text style={[styles.permText, { color: ui.textPrimary }]}>{p.label}</Text>
            </View>
            <Switch
               value={p.active}
               onValueChange={() => { /* In reality, open settings */ }}
               trackColor={{ false: ui.chipBorder, true: ui.successColor }}
               thumbColor={Platform.OS === 'ios' ? '#fff' : (p.active ? '#fff' : '#f4f3f4')}
               ios_backgroundColor={ui.chipBorder}
               style={{ transform: [{ scaleX: 0.9 }, { scaleY: 0.9 }] }}
            />
          </View>
        ))}
      </View>

      {/* Export & Devices */}
      <View style={styles.actionsGrid}>
        <Pressable
          onPress={onManageDevices}
          style={({pressed}) => [styles.actionHalfButton, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }, pressed && { opacity: 0.7 }]}
        >
            <MaterialIcons name="devices" size={22} color={ui.primaryButton} />
            <Text style={[styles.actionHalfLabel, { color: ui.textPrimary }]}>{uiString('Quản lý thiết bị', 'Manage Devices')}</Text>
         </Pressable>
         <Pressable style={({pressed}) => [styles.actionHalfButton, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }, pressed && { opacity: 0.7 }]}>
            <MaterialIcons name="file-download" size={22} color={ui.primaryButton} />
            <Text style={[styles.actionHalfLabel, { color: ui.textPrimary }]}>{uiString('Xuất PDF', 'Export PDF')}</Text>
         </Pressable>
      </View>

      <View style={[styles.divider, { backgroundColor: ui.divider }]} />

      {/* Separated Threat/Danger actions */}
      <View style={styles.dangerZone}>
         <Pressable 
           style={({ pressed }) => [
             styles.dangerBtn, 
             { backgroundColor: ui.warningColor + '15', borderColor: ui.warningColor + '40' },
             pressed && { backgroundColor: ui.warningColor + '30' }
           ]}
           onPress={onClearData}
         >
           <MaterialIcons name="delete-sweep" size={20} color={ui.warningColor} />
           <Text style={[styles.dangerBtnText, { color: ui.warningColor }]}>{uiString('Xoá dữ liệu cục bộ', 'Clear Local Data')}</Text>
         </Pressable>

         <Pressable 
           style={({ pressed }) => [
             styles.dangerBtn, 
             { backgroundColor: ui.dangerColor + '15', borderColor: ui.dangerColor + '40' },
             pressed && { backgroundColor: ui.dangerColor + '30' }
           ]}
           onPress={onLogout}
         >
           <MaterialIcons name="logout" size={20} color={ui.dangerColor} />
           <Text style={[styles.dangerBtnText, { color: ui.dangerColor }]}>{uiString('Đăng xuất', 'Logout')}</Text>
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
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  permLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  iconWrap: {
    padding: 6,
    borderRadius: 10,
  },
  permText: {
    fontSize: 15,
    fontWeight: '600',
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
