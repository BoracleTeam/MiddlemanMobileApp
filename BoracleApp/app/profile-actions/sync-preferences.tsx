import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import Constants from 'expo-constants';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { SyncManager } from '@/shared/storage/SyncManager';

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

export default function SyncPreferencesScreen() {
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
      textMuted: isDark ? '#64748b' : '#64748b',
    }),
    [isDark]
  );

  const store = useMemo(() => new SqlitePayloadStore(), []);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [status, setStatus] = useState('Not synced yet');

  const endpoint =
    (Constants.expoConfig?.extra as { syncEndpoint?: string } | undefined)?.syncEndpoint ??
    process.env.EXPO_PUBLIC_SYNC_ENDPOINT ??
    '';

  const refresh = useCallback(async () => {
    await store.init();
    setPending(await store.unsyncedCount());
  }, [store]);

  useEffect(() => {
    refresh().catch(() => {});
  }, [refresh]);

  const handleSyncNow = useCallback(async () => {
    if (!endpoint) {
      Alert.alert('Sync not configured', 'Set EXPO_PUBLIC_SYNC_ENDPOINT or expo.extra.syncEndpoint first.');
      return;
    }

    setSyncing(true);
    setStatus('Syncing...');
    try {
      const manager = new SyncManager({ endpoint, store, batchSize: 100 });
      const ok = await manager.flushOnce();
      await refresh();
      setLastSyncAt(Date.now());
      setStatus(ok ? 'Sync completed' : 'Sync failed');
    } catch {
      setStatus('Sync failed');
    } finally {
      setSyncing(false);
    }
  }, [endpoint, refresh, store]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: ui.pageBackground }} contentContainerStyle={styles.content}>
      <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <Text style={[styles.title, { color: ui.textPrimary }]}>Sync preferences</Text>
        <Text style={[styles.meta, { color: ui.textSecondary }]}>Pending payloads: {pending.toLocaleString('en-US')}</Text>
        <Text style={[styles.meta, { color: ui.textSecondary }]}>Last sync: {lastSyncAt ? formatAgo(lastSyncAt) : '-'}</Text>
        <Text style={[styles.meta, { color: ui.textSecondary }]}>Status: {status}</Text>
        <Text style={[styles.metaSmall, { color: ui.textMuted }]}>Endpoint: {endpoint || '(not configured)'}</Text>

        <Pressable
          style={({ pressed }) => [styles.syncButton, pressed && styles.pressed, syncing && styles.disabled]}
          disabled={syncing}
          onPress={handleSyncNow}>
          <MaterialIcons name="sync" size={16} color="#fff" />
          <Text style={styles.syncText}>{syncing ? t('profile.syncing') : t('profile.syncNow')}</Text>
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
    gap: 6,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 4,
  },
  meta: {
    fontSize: 13,
  },
  metaSmall: {
    marginTop: 4,
    fontSize: 12,
  },
  syncButton: {
    marginTop: 10,
    minHeight: 42,
    borderRadius: 10,
    backgroundColor: '#0a7ea4',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  syncText: {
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
