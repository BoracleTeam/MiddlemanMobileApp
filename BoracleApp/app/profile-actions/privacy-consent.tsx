import React, { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';

function formatDateTime(ts: number | null) {
  if (!ts) return '-';
  return new Date(ts).toLocaleString();
}

function formatCount(value: number) {
  return value.toLocaleString('en-US');
}

function startOfTodayMs() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
}

export default function PrivacyConsentScreen() {
  const { t } = useAppPreferences();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const ui = useMemo(
    () => ({
      pageBackground: isDark ? '#0b1220' : '#eef3f9',
      cardBackground: isDark ? '#111827' : '#ffffff',
      cardBorder: isDark ? '#253247' : '#d8e2ee',
      textPrimary: isDark ? '#e5e7eb' : '#0f172a',
      textSecondary: isDark ? '#94a3b8' : '#475569',
    }),
    [isDark]
  );

  const store = useMemo(() => new SqlitePayloadStore(), []);
  const [working, setWorking] = useState(false);

  const handleExportSummary = useCallback(async () => {
    await store.init();
    const [totalPayloads, payloadsToday, devicesSeen, unsynced, latestPayloadAt] = await Promise.all([
      store.totalPayloadCount(),
      store.countByTimestampRange(startOfTodayMs(), Date.now() + 1),
      store.distinctDeviceCount(),
      store.unsyncedCount(),
      store.latestPayloadTimestamp(),
    ]);

    Alert.alert(
      'Local Data Summary',
      [
        `Total payloads: ${formatCount(totalPayloads)}`,
        `Payloads today: ${formatCount(payloadsToday)}`,
        `Devices seen: ${formatCount(devicesSeen)}`,
        `Pending sync: ${formatCount(unsynced)}`,
        `Last payload: ${formatDateTime(latestPayloadAt)}`,
      ].join('\n')
    );
  }, [store]);

  const handleDeleteAll = useCallback(() => {
    Alert.alert('Delete local data', 'Delete all local health payload data on this device?', [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setWorking(true);
          try {
            await store.init();
            await store.clearAllPayloads();
            Alert.alert('Done', 'Local health data has been deleted.');
          } finally {
            setWorking(false);
          }
        },
      },
    ]);
  }, [store, t]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: ui.pageBackground }} contentContainerStyle={styles.content}>
      <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <Text style={[styles.title, { color: ui.textPrimary }]}>{t('profile.title.privacy')}</Text>
        <Text style={[styles.description, { color: ui.textSecondary }]}>{t('profile.localDataHint')}</Text>

        <Pressable style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]} onPress={handleExportSummary}>
          <MaterialIcons name="summarize" size={16} color="#0a7ea4" />
          <Text style={styles.secondaryText}>{t('profile.exportSummary')}</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.dangerButton, pressed && styles.pressed, working && styles.disabled]}
          onPress={handleDeleteAll}
          disabled={working}>
          <MaterialIcons name="delete-forever" size={16} color="#fff" />
          <Text style={styles.dangerText}>{t('profile.deleteLocalData')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  description: {
    fontSize: 13,
  },
  secondaryButton: {
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  secondaryText: {
    color: '#0a7ea4',
    fontSize: 13,
    fontWeight: '700',
  },
  dangerButton: {
    minHeight: 42,
    borderRadius: 10,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  dangerText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.88,
  },
  disabled: {
    opacity: 0.7,
  },
});
