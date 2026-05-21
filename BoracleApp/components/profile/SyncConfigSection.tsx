import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useProfileTheme } from './useProfileTheme';

type SyncConfigSectionProps = {
  language: 'vi' | 'en';
  themeMode: string;
  setLanguage: (lang: 'vi' | 'en') => void;
  setThemeMode: (mode: 'system' | 'light' | 'dark') => void;
};

export function SyncConfigSection({ language, themeMode, setLanguage, setThemeMode }: SyncConfigSectionProps) {
  const ui = useProfileTheme();
  const uiString = (vi: string, en: string) => language === 'vi' ? vi : en;

  return (
    <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{uiString('Giao diện & Ngôn ngữ', 'Theme & Language')}</Text>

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
});
