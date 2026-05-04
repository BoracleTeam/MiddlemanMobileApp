import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { NotificationSettingsSection } from '@/components/profile/NotificationSettingsSection';
import { useProfileTheme } from '@/components/profile/useProfileTheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';

export default function NotificationSettingsScreen() {
  const ui = useProfileTheme();
  const { language } = useAppPreferences();

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: ui.pageBackground }]}
      contentContainerStyle={styles.content}
    >
      <NotificationSettingsSection language={language} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
});
