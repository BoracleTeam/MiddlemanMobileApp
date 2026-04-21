import React from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useProfileTheme } from './useProfileTheme';

type SyncConfigSectionProps = {
  language: 'vi' | 'en';
  themeMode: string;
  setLanguage: (lang: 'vi' | 'en') => void;
  setThemeMode: (mode: 'system' | 'light' | 'dark') => void;
  stats: any;
  syncing: boolean;
  onSync: () => void;
};

export function SyncConfigSection({ language, themeMode, setLanguage, setThemeMode, stats, syncing, onSync }: SyncConfigSectionProps) {
  const ui = useProfileTheme();
  const uiString = (vi: string, en: string) => language === 'vi' ? vi : en;

  return (
    <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{uiString('Hệ Thống & Đồng Bộ', 'System & Sync')}</Text>

      {/* System Status */}
      <View style={styles.settingGroup}>
        <Text style={[styles.settingLabel, { color: ui.textSecondary }]}>{uiString('Trạng thái hệ thống', 'System Status')}</Text>
        
        <View style={styles.statusGrid}>
           <View style={[styles.statusItem, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}>
              <View style={[styles.statusDot, { backgroundColor: ui.successColor }]} />
              <Text style={[styles.statusText, { color: ui.textPrimary }]}>{uiString('Mạng Boracle ổn định', 'Boracle Network OK')}</Text>
           </View>
           
           <View style={[styles.statusItem, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}>
              <View style={[styles.statusDot, { backgroundColor: ui.successColor }]} />
              <Text style={[styles.statusText, { color: ui.textPrimary }]}>{uiString('Dịch vụ nền đang chạy', 'Background SVC Active')}</Text>
           </View>
        </View>
      </View>

      <View style={[styles.divider, { backgroundColor: ui.divider }]} />

      {/* Theme & Language Toggles */}
      <View style={styles.settingGroup}>
         <Text style={[styles.settingLabel, { color: ui.textSecondary }]}>{uiString('Giao diện & Ngôn ngữ', 'Theme & Language')}</Text>
         <View style={styles.segmentedRow}>
            <Pressable onPress={() => setThemeMode('dark')} style={[styles.segmentButtonIcon, { backgroundColor: ui.chipBackground }, themeMode === 'dark' && { backgroundColor: ui.chipActiveBackground }]}>
               <MaterialIcons name="dark-mode" size={20} color={themeMode === 'dark' ? ui.chipActiveBorder : ui.textSecondary} />
            </Pressable>
            <Pressable onPress={() => setThemeMode('light')} style={[styles.segmentButtonIcon, { backgroundColor: ui.chipBackground }, themeMode === 'light' && { backgroundColor: ui.chipActiveBackground }]}>
               <MaterialIcons name="light-mode" size={20} color={themeMode === 'light' ? ui.chipActiveBorder : ui.textSecondary} />
            </Pressable>
            <View style={[styles.vDivider, { backgroundColor: ui.divider }]} />
            <Pressable onPress={() => setLanguage('vi')} style={[styles.segmentButtonIcon, { backgroundColor: ui.chipBackground }, language === 'vi' && { backgroundColor: ui.chipActiveBackground }]}>
               <Text style={{ fontWeight: '800', fontSize: 13, color: language === 'vi' ? ui.chipActiveBorder : ui.textSecondary }}>VI</Text>
            </Pressable>
            <Pressable onPress={() => setLanguage('en')} style={[styles.segmentButtonIcon, { backgroundColor: ui.chipBackground }, language === 'en' && { backgroundColor: ui.chipActiveBackground }]}>
               <Text style={{ fontWeight: '800', fontSize: 13, color: language === 'en' ? ui.chipActiveBorder : ui.textSecondary }}>EN</Text>
            </Pressable>
         </View>
      </View>

      <View style={[styles.divider, { backgroundColor: ui.divider }]} />

      {/* Local Storage & Force Sync */}
      <View style={[styles.storageWrap, { backgroundColor: ui.inputBackground, borderColor: ui.chipBorder }]}>
         <View style={styles.storageInfo}>
            <View style={styles.storageTitleRow}>
               <MaterialIcons name="archive" size={16} color={ui.textPrimary} />
               <Text style={[styles.storageTitle, { color: ui.textPrimary }]}>{uiString('Bộ nhớ đệm', 'Local Storage')}</Text>
            </View>
            <Text style={[styles.storageStats, { color: ui.textSecondary }]}>
               <Text style={{ fontWeight: 'bold' }}>{stats.unsynced}</Text> {uiString('bản ghi chờ đẩy', 'records pending upload')}
            </Text>
         </View>
         <Pressable 
            onPress={onSync} 
            disabled={syncing}
            style={({ pressed }) => [
               styles.syncButton, 
               { backgroundColor: syncing ? ui.textMuted : ui.primaryButton },
               pressed && { opacity: 0.8 }
            ]}
         >
            {syncing ? <ActivityIndicator size="small" color="#fff" /> : <MaterialIcons name="cloud-upload" size={20} color="#fff" />}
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
    gap: 18,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 14,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  settingGroup: {
    gap: 10,
  },
  settingLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  statusGrid: {
    gap: 8,
  },
  statusItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 4,
    shadowColor: '#10b981',
  },
  statusText: {
    fontSize: 13,
    fontWeight: '600',
  },
  segmentedRow: {
    flexDirection: 'row',
    gap: 10,
  },
  segmentButtonIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vDivider: {
    width: 2,
    height: 28,
    alignSelf: 'center',
    marginHorizontal: 4,
    borderRadius: 1,
  },
  divider: {
    height: 1,
    width: '100%',
  },
  storageWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  storageInfo: {
    flex: 1,
    gap: 4,
  },
  storageTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  storageTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  storageStats: {
    fontSize: 13,
  },
  syncButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0ea5e9',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
});
