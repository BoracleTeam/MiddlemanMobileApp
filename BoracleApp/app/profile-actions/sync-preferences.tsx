import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { getSharedPayloadStore, getSharedSyncEndpoint, getSharedSyncManagerAsync } from '@/shared/storage/syncRuntime';
import { expoSqliteService } from '@/services/ExpoSqliteService';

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

function formatDuration(ms: number) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes}m ${seconds}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function formatMb(bytes: number) {
  return `${(Math.max(0, bytes) / (1024 * 1024)).toFixed(1)} MB`;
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

  const store = useMemo(() => getSharedPayloadStore(), []);
  const [pending, setPending] = useState(0);
  const [quarantined, setQuarantined] = useState(0);
  const [dbSizeBytes, setDbSizeBytes] = useState(0);
  const [dbCapBytes, setDbCapBytes] = useState(0);
  const [lastPolicyAppliedAt, setLastPolicyAppliedAt] = useState<number | null>(null);
  const [lastPolicyAction, setLastPolicyAction] = useState<'drop_oldest' | 'quarantine_oldest' | null>(null);
  const [lastPolicyAffected, setLastPolicyAffected] = useState(0);
  const [backoffUntil, setBackoffUntil] = useState<number>(0);
  const [clockMs, setClockMs] = useState<number>(Date.now());
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [status, setStatus] = useState('Not synced yet');

  const endpoint = getSharedSyncEndpoint();

  const refresh = useCallback(async () => {
    await store.init();
    const [pendingCount, quarantinedCount, backoffState, pressureState] = await Promise.all([
      store.unsyncedCount(),
      store.quarantinedCount(),
      store.loadSyncBackoffState(),
      store.loadStoragePressureState(),
    ]);
    setPending(pendingCount);
    setQuarantined(quarantinedCount);
    setBackoffUntil(backoffState?.nextAllowedSyncAt ?? 0);
    setDbCapBytes(store.getDbMaxSizeBytes());
    setDbSizeBytes(await store.getDatabaseSizeBytes());
    setLastPolicyAppliedAt(pressureState?.lastAppliedAt ?? null);
    setLastPolicyAction(pressureState?.action ?? null);
    setLastPolicyAffected(pressureState?.affectedCount ?? 0);
  }, [store]);

  useEffect(() => {
    refresh().catch(() => {});

    const refreshTimer = setInterval(() => {
      void refresh();
    }, 5000);

    return () => {
      clearInterval(refreshTimer);
    };
  }, [refresh]);

  useEffect(() => {
    const clockTimer = setInterval(() => {
      setClockMs(Date.now());
    }, 1000);

    return () => {
      clearInterval(clockTimer);
    };
  }, []);

  const backoffRemainingMs = Math.max(0, backoffUntil - clockMs);
  const backoffActive = backoffRemainingMs > 0;
  const pressurePercent = dbCapBytes > 0 ? Math.min(100, Math.round((dbSizeBytes / dbCapBytes) * 100)) : 0;
  const pressureHigh = dbCapBytes > 0 && dbSizeBytes >= Math.floor(dbCapBytes * 0.85);

  const handleSyncNow = useCallback(async () => {
    setSyncing(true);
    setStatus('Clearing old data...');
    try {
      // Clear ALL payloads - emergency reset
      await expoSqliteService.clearAllPayloads();
      
      setStatus('Syncing...');
      const manager = await getSharedSyncManagerAsync();
      const ok = await manager.flushOnce();
      await refresh();
      setLastSyncAt(Date.now());
      setStatus(ok ? 'Sync completed' : 'Sync failed');
    } catch {
      setStatus('Sync failed');
    } finally {
      setSyncing(false);
    }
  }, [refresh]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: ui.pageBackground }} contentContainerStyle={styles.content}>
      <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <Text style={[styles.title, { color: ui.textPrimary }]}>Sync preferences</Text>
        <Text style={[styles.meta, { color: ui.textSecondary }]}>Pending payloads: {pending.toLocaleString('en-US')}</Text>
        <Text style={[styles.meta, { color: ui.textSecondary }]}>Quarantined payloads: {quarantined.toLocaleString('en-US')}</Text>
        <Text style={[styles.meta, { color: ui.textSecondary }]}>Backoff: {backoffActive ? 'Active' : 'Idle'}</Text>
        <Text style={[styles.meta, { color: ui.textSecondary }]}>Retry in: {backoffActive ? formatDuration(backoffRemainingMs) : '-'}</Text>
        <Text style={[styles.meta, { color: ui.textSecondary }]}>DB size: {formatMb(dbSizeBytes)}</Text>
        <Text style={[styles.meta, { color: ui.textSecondary }]}>DB cap: {dbCapBytes > 0 ? formatMb(dbCapBytes) : '-'}</Text>
        <Text style={[styles.meta, { color: ui.textSecondary }]}>Storage pressure: {pressurePercent}%</Text>
        {pressureHigh ? (
          <Text style={[styles.warning, { color: '#dc2626' }]}>Warning: SQLite DB is near configured size cap.</Text>
        ) : null}
        {lastPolicyAppliedAt ? (
          <Text style={[styles.warning, { color: '#b45309' }]}>Last policy event: {lastPolicyAction ?? 'unknown'} ({lastPolicyAffected.toLocaleString('en-US')} rows), {formatAgo(lastPolicyAppliedAt)}.</Text>
        ) : null}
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
  warning: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '600',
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
