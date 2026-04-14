import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';

function formatAgo(ts: number | null) {
  if (!ts) return '-';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function formatCount(value: number) {
  return value.toLocaleString('en-US');
}

export default function ConnectedDevicesScreen() {
  const { t } = useAppPreferences();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const ui = useMemo(
    () => ({
      pageBackground: isDark ? '#0b1220' : '#eef3f9',
      cardBackground: isDark ? '#111827' : '#ffffff',
      cardBorder: isDark ? '#253247' : '#d8e2ee',
      textPrimary: isDark ? '#e5e7eb' : '#0f172a',
      textMuted: isDark ? '#64748b' : '#64748b',
      divider: isDark ? '#334155' : '#d1d5db',
    }),
    [isDark]
  );

  const store = useMemo(() => new SqlitePayloadStore(), []);
  const [devices, setDevices] = useState<Array<{ deviceId: string; deviceName: string | null; lastSeen: number; samples: number }>>([]);

  const load = useCallback(async () => {
    await store.init();
    const rows = await store.recentDevices(30);
    setDevices(rows);
  }, [store]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: ui.pageBackground }} contentContainerStyle={styles.content}>
      <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <Text style={[styles.title, { color: ui.textPrimary }]}>{t('profile.title.connectedDevices')}</Text>
        {devices.length === 0 ? (
          <Text style={[styles.empty, { color: ui.textMuted }]}>{t('profile.emptyDevices')}</Text>
        ) : (
          devices.map((device, idx) => (
            <View key={device.deviceId} style={[styles.row, idx !== devices.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: ui.divider }]}>
              <Text style={[styles.deviceName, { color: ui.textPrimary }]}>{device.deviceName ?? 'Unknown device'}</Text>
              <Text style={[styles.meta, { color: ui.textMuted }]}>ID: {device.deviceId}</Text>
              <Text style={[styles.meta, { color: ui.textMuted }]}>Last seen: {formatAgo(device.lastSeen)} · Samples: {formatCount(device.samples)}</Text>
            </View>
          ))
        )}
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
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 10,
  },
  row: {
    paddingVertical: 10,
  },
  deviceName: {
    fontSize: 13,
    fontWeight: '700',
  },
  meta: {
    marginTop: 2,
    fontSize: 12,
  },
  empty: {
    fontSize: 13,
  },
});
