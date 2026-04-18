import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { getSharedPayloadStore, getSharedSyncManager } from '@/shared/storage/syncRuntime';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getCurrentUserProfile } from '@/shared/storage/UserProfileStore';
import { useAuth } from '@/contexts/AuthContext';

const QUICK_STATS = [{ key: 'devices' }, { key: 'latest' }, { key: 'today' }] as const;

const ACTIONS = [
  {
    icon: 'manage-accounts',
    label: 'Account settings',
    hint: 'Email, password, profile details',
    route: '/profile-actions/account-settings' as const,
  },
  {
    icon: 'devices',
    label: 'Connected devices',
    hint: 'Recent devices and sample counters',
    route: '/profile-actions/connected-devices' as const,
  },
  {
    icon: 'sync',
    label: 'Sync preferences',
    hint: 'Manual sync and backend endpoint status',
    route: '/profile-actions/sync-preferences' as const,
  },
  {
    icon: 'privacy-tip',
    label: 'Privacy and consent',
    hint: 'Export summary and clear local payloads',
    route: '/profile-actions/privacy-consent' as const,
  },
] as const;

function tr(language: 'vi' | 'en', vi: string, en: string) {
  return language === 'vi' ? vi : en;
}

function startOfTodayMs() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
}

function formatCount(value: number, language: 'vi' | 'en') {
  return value.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US');
}

function formatAgo(ts: number | null, language: 'vi' | 'en') {
  if (!ts) return '-';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return language === 'vi' ? `${s} giây trước` : `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return language === 'vi' ? `${m} phút trước` : `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return language === 'vi' ? `${h} giờ trước` : `${h}h ago`;
  const d = Math.floor(h / 24);
  return language === 'vi' ? `${d} ngày trước` : `${d}d ago`;
}

function formatDateTime(ts: number | null, language: 'vi' | 'en') {
  if (!ts) return '-';
  return new Date(ts).toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US');
}

export default function ProfileScreen() {
  const { language, setLanguage, themeMode, setThemeMode, t } = useAppPreferences();
  const { logout } = useAuth();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const ui = useMemo(
    () => ({
      pageBackground: isDark ? '#0b1220' : '#eef3f9',
      cardBackground: isDark ? '#111827' : '#ffffff',
      cardBorder: isDark ? '#253247' : '#d8e2ee',
      heroBackground: isDark ? '#10233a' : '#e5f2fa',
      heroBorder: isDark ? '#1f3b58' : '#b8d8ea',
      avatarBackground: isDark ? '#0f172a' : '#ffffff',
      avatarBorder: isDark ? '#374151' : '#c6d9e8',
      textPrimary: isDark ? '#e5e7eb' : '#0f172a',
      textSecondary: isDark ? '#94a3b8' : '#475569',
      textMuted: isDark ? '#64748b' : '#64748b',
      inputBackground: isDark ? '#0f172a' : '#f8fafc',
      inputBorder: isDark ? '#334155' : '#d1d5db',
      chipBackground: isDark ? '#0f172a' : '#f8fafc',
      chipBorder: isDark ? '#334155' : '#d1d5db',
      chipActiveBackground: isDark ? '#0b3150' : '#e0f2fe',
      divider: isDark ? '#334155' : '#d1d5db',
      secondaryButtonBackground: isDark ? '#0b3150' : '#eff6ff',
      secondaryButtonBorder: isDark ? '#2563eb' : '#bfdbfe',
    }),
    [isDark]
  );
  const store = useMemo(() => getSharedPayloadStore(), []);
  const [userProfile, setUserProfile] = useState<{
    fullName: string;
    email: string;
    phoneNumber?: string;
    role: string;
    lastSignInAt?: number;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [stats, setStats] = useState({
    devicesSeen: 0,
    payloadsToday: 0,
    unsynced: 0,
    quarantined: 0,
    latestPayloadAt: null as number | null,
    totalPayloads: 0,
  });
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [syncStatus, setSyncStatus] = useState<string>(tr(language, 'Chưa đồng bộ', 'Not synced yet'));

  const actionItems = useMemo(
    () =>
      ACTIONS.map((item) => {
        if (item.icon === 'manage-accounts') {
          return {
            ...item,
            label: tr(language, 'Cài đặt tài khoản', 'Account settings'),
            hint: tr(language, 'Email, mật khẩu, thông tin hồ sơ', 'Email, password, profile details'),
          };
        }
        if (item.icon === 'devices') {
          return {
            ...item,
            label: tr(language, 'Thiết bị đã kết nối', 'Connected devices'),
            hint: tr(language, 'Thiết bị gần đây và số lượng mẫu', 'Recent devices and sample counters'),
          };
        }
        if (item.icon === 'sync') {
          return {
            ...item,
            label: tr(language, 'Tùy chọn đồng bộ', 'Sync preferences'),
            hint: tr(language, 'Đồng bộ thủ công và trạng thái endpoint backend', 'Manual sync and backend endpoint status'),
          };
        }
        return {
          ...item,
          label: tr(language, 'Riêng tư và đồng thuận', 'Privacy and consent'),
          hint: tr(language, 'Xuất tóm tắt và xóa payload local', 'Export summary and clear local payloads'),
        };
      }),
    [language]
  );

  const refreshStats = useCallback(async () => {
    const start = startOfTodayMs();
    const end = Date.now() + 1;

    const [devicesSeen, payloadsToday, unsynced, quarantined, latestPayloadAt, totalPayloads] = await Promise.all([
      store.distinctDeviceCount(),
      store.countByTimestampRange(start, end),
      store.unsyncedCount(),
      store.quarantinedCount(),
      store.latestPayloadTimestamp(),
      store.totalPayloadCount(),
    ]);

    setStats({ devicesSeen, payloadsToday, unsynced, quarantined, latestPayloadAt, totalPayloads });
  }, [store]);

  useEffect(() => {
    let cancelled = false;
    const setup = async () => {
      try {
        await store.init();
        if (cancelled) return;
        await refreshStats();
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    setup().catch(() => {
      if (!cancelled) setIsLoading(false);
    });

    const timer = setInterval(() => {
      void refreshStats();
    }, 5000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [refreshStats, store]);

  useEffect(() => {
    let cancelled = false;
    const loadUser = async () => {
      const profile = await getCurrentUserProfile();
      if (!cancelled) {
        setUserProfile(profile);
      }
    };

    loadUser().catch(() => {
      if (!cancelled) setUserProfile(null);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const quickStatValues = {
    devices: isLoading ? '...' : formatCount(stats.devicesSeen, language),
    latest: isLoading ? '...' : formatAgo(stats.latestPayloadAt, language),
    today: isLoading ? '...' : formatCount(stats.payloadsToday, language),
  } as const;

  const quickStatLabels = {
    devices: tr(language, 'Thiết bị đã thấy', 'Devices seen'),
    latest: tr(language, 'Payload gần nhất', 'Last payload'),
    today: tr(language, 'Payload hôm nay', 'Payloads today'),
  } as const;

  const handleLogout = useCallback(() => {
    Alert.alert(t('profile.confirmLogoutTitle'), t('profile.confirmLogoutMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('profile.logout'),
        style: 'destructive',
        onPress: async () => {
          try {
            await logout();
            router.replace('/signin');
          } catch {
            Alert.alert(
              tr(language, 'Lỗi đăng xuất', 'Logout Error'),
              tr(language, 'Không thể đăng xuất. Vui lòng thử lại.', 'Unable to log out. Please try again.')
            );
          }
        },
      },
    ]);
  }, [language, t]);

  const handleSyncNow = useCallback(async () => {
    setSyncing(true);
    setSyncStatus(t('profile.syncing'));

    try {
      const manager = getSharedSyncManager();
      const ok = await manager.flushOnce();
      await refreshStats();
      setLastSyncAt(Date.now());
      setSyncStatus(ok ? tr(language, 'Đồng bộ thành công', 'Sync completed') : tr(language, 'Đồng bộ thất bại', 'Sync failed'));
    } catch {
      setSyncStatus(tr(language, 'Đồng bộ thất bại', 'Sync failed'));
    } finally {
      setSyncing(false);
    }
  }, [language, refreshStats, store, t]);

  const handlePullRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    try {
      const profile = await getCurrentUserProfile();
      setUserProfile(profile);
      await refreshStats();
    } finally {
      setIsPullRefreshing(false);
    }
  }, [refreshStats]);

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: ui.pageBackground }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={isPullRefreshing} onRefresh={handlePullRefresh} />}>
      <View style={[styles.heroCard, { backgroundColor: ui.heroBackground, borderColor: ui.heroBorder }]}>
        <View style={[styles.avatarWrap, { backgroundColor: ui.avatarBackground, borderColor: ui.avatarBorder }]}>
          <MaterialIcons name="person" size={36} color="#0a7ea4" />
        </View>
        <View style={styles.heroInfo}>
          <Text style={[styles.name, { color: ui.textPrimary }]}>{userProfile?.fullName ?? tr(language, 'Người dùng Boracle', 'Boracle User')}</Text>
          <Text style={[styles.email, { color: ui.textSecondary }]}>{userProfile?.email ?? 'user@boracle.app'}</Text>
          <Text style={styles.role}>{userProfile?.role ?? tr(language, 'Điều phối viên Middleman Mobile', 'Middleman Mobile Operator')}</Text>
          {!!userProfile?.phoneNumber && <Text style={[styles.phone, { color: ui.textMuted }]}>{tr(language, 'Điện thoại', 'Phone')}: {userProfile.phoneNumber}</Text>}
        </View>
      </View>

      <View style={[styles.sectionCard, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{t('profile.title.overview')}</Text>
        <View style={styles.statsRow}>
          {QUICK_STATS.map((item) => (
            <View key={item.key} style={[styles.statItem, { backgroundColor: ui.inputBackground, borderColor: ui.cardBorder }]}>
              <Text style={[styles.statValue, { color: ui.textPrimary }]}>{quickStatValues[item.key]}</Text>
              <Text style={[styles.statLabel, { color: ui.textMuted }]}>{quickStatLabels[item.key]}</Text>
            </View>
          ))}
        </View>
        <View style={[styles.syncRow, { borderTopColor: ui.divider }]}>
          <MaterialIcons name="cloud-sync" size={16} color="#0a7ea4" />
          <Text style={[styles.syncText, { color: ui.textSecondary }]}>{tr(language, 'Đang chờ đồng bộ', 'Pending sync')}: {isLoading ? '...' : formatCount(stats.unsynced, language)} {tr(language, 'payload', 'payloads')}</Text>
        </View>
        <View style={styles.syncRowSecondary}>
          <Text style={[styles.syncMeta, { color: ui.textMuted }]}>{tr(language, 'Đã cách ly', 'Quarantined')}: {isLoading ? '...' : formatCount(stats.quarantined, language)} {tr(language, 'payload', 'payloads')}</Text>
        </View>
        <View style={styles.syncRowSecondary}>
          <Text style={[styles.syncMeta, { color: ui.textMuted }]}>{tr(language, 'Lần đồng bộ cuối', 'Last sync')}: {lastSyncAt ? formatAgo(lastSyncAt, language) : '-'}</Text>
          <Text style={[styles.syncMeta, { color: ui.textMuted }]}>{tr(language, 'Trạng thái', 'Status')}: {syncStatus}</Text>
        </View>
        <Pressable
          style={({ pressed }) => [styles.syncNowButton, pressed && styles.primaryButtonPressed, syncing && styles.disabledButton]}
          onPress={handleSyncNow}
          disabled={syncing}>
          <MaterialIcons name="sync" size={16} color="#ffffff" />
          <Text style={styles.primaryButtonText}>{syncing ? t('profile.syncing') : t('profile.syncNow')}</Text>
        </Pressable>
      </View>

      <View style={[styles.sectionCard, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{t('profile.settings')}</Text>

        <Text style={[styles.inputLabel, { color: ui.textSecondary }]}>{t('profile.language')}</Text>
        <View style={styles.optionRow}>
          <Pressable
            onPress={() => void setLanguage('vi')}
            style={[
              styles.optionButton,
              { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
              language === 'vi' && [styles.optionButtonActive, { backgroundColor: ui.chipActiveBackground }],
            ]}>
            <Text style={[styles.optionText, { color: ui.textSecondary }, language === 'vi' && styles.optionTextActive]}>{t('profile.language.vi')}</Text>
          </Pressable>
          <Pressable
            onPress={() => void setLanguage('en')}
            style={[
              styles.optionButton,
              { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
              language === 'en' && [styles.optionButtonActive, { backgroundColor: ui.chipActiveBackground }],
            ]}>
            <Text style={[styles.optionText, { color: ui.textSecondary }, language === 'en' && styles.optionTextActive]}>{t('profile.language.en')}</Text>
          </Pressable>
        </View>

        <Text style={[styles.inputLabel, { marginTop: 8, color: ui.textSecondary }]}>{t('profile.theme')}</Text>
        <View style={styles.optionRow}>
          <Pressable
            onPress={() => void setThemeMode('system')}
            style={[
              styles.optionButton,
              { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
              themeMode === 'system' && [styles.optionButtonActive, { backgroundColor: ui.chipActiveBackground }],
            ]}>
            <Text style={[styles.optionText, { color: ui.textSecondary }, themeMode === 'system' && styles.optionTextActive]}>{t('profile.theme.system')}</Text>
          </Pressable>
          <Pressable
            onPress={() => void setThemeMode('light')}
            style={[
              styles.optionButton,
              { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
              themeMode === 'light' && [styles.optionButtonActive, { backgroundColor: ui.chipActiveBackground }],
            ]}>
            <Text style={[styles.optionText, { color: ui.textSecondary }, themeMode === 'light' && styles.optionTextActive]}>{t('profile.theme.light')}</Text>
          </Pressable>
          <Pressable
            onPress={() => void setThemeMode('dark')}
            style={[
              styles.optionButton,
              { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
              themeMode === 'dark' && [styles.optionButtonActive, { backgroundColor: ui.chipActiveBackground }],
            ]}>
            <Text style={[styles.optionText, { color: ui.textSecondary }, themeMode === 'dark' && styles.optionTextActive]}>{t('profile.theme.dark')}</Text>
          </Pressable>
        </View>
      </View>

      <View style={[styles.sectionCard, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{t('profile.title.actions')}</Text>
        {actionItems.map((item, idx) => (
          <Pressable
            key={item.label}
            onPress={() => router.push(item.route)}
            style={[styles.actionRow, idx !== actionItems.length - 1 && [styles.actionDivider, { borderBottomColor: ui.divider }]]}>
            <View style={styles.actionLeft}>
              <View style={[styles.actionIconWrap, { backgroundColor: ui.chipBackground }]}>
                <MaterialIcons name={item.icon} size={20} color="#0a7ea4" />
              </View>
              <View>
                <Text style={[styles.actionLabel, { color: ui.textPrimary }]}>{item.label}</Text>
                <Text style={[styles.actionHint, { color: ui.textMuted }]}>{item.hint}</Text>
              </View>
            </View>
            <MaterialIcons name="chevron-right" size={22} color={ui.textMuted} />
          </Pressable>
        ))}
      </View>

      <View style={styles.footerNote}>
        <MaterialIcons name="verified-user" size={16} color="#0a7ea4" />
        <Text style={[styles.footerText, { color: ui.textSecondary }]}>Your health payloads are buffered locally and synced in batches.</Text>
      </View>

      <Pressable style={({ pressed }) => [styles.logoutButton, pressed && styles.logoutButtonPressed]} onPress={handleLogout}>
        <MaterialIcons name="logout" size={18} color="#ffffff" />
        <Text style={styles.logoutText}>{t('profile.logout')}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#eef3f9',
  },
  content: {
    padding: 16,
    gap: 12,
  },
  heroCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#b8d8ea',
    backgroundColor: '#e5f2fa',
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#c6d9e8',
  },
  heroInfo: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
  },
  email: {
    fontSize: 13,
    color: '#475569',
  },
  role: {
    marginTop: 2,
    fontSize: 12,
    color: '#0a7ea4',
    fontWeight: '600',
  },
  phone: {
    marginTop: 2,
    fontSize: 12,
    color: '#64748b',
  },
  sectionCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#d8e2ee',
    backgroundColor: '#ffffff',
    padding: 14,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 10,
  },
  inputLabel: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
    marginBottom: 6,
  },
  optionRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  optionButton: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#f8fafc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionButtonActive: {
    borderColor: '#0a7ea4',
    backgroundColor: '#e0f2fe',
  },
  optionText: {
    fontSize: 12,
    color: '#334155',
    fontWeight: '600',
  },
  optionTextActive: {
    color: '#0a7ea4',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statItem: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
  },
  statValue: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
  },
  statLabel: {
    marginTop: 3,
    fontSize: 12,
    color: '#64748b',
  },
  syncRow: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#d1d5db',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  syncText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
  },
  syncRowSecondary: {
    marginTop: 8,
    gap: 4,
  },
  syncMeta: {
    fontSize: 12,
    color: '#64748b',
  },
  syncNowButton: {
    marginTop: 10,
    backgroundColor: '#0a7ea4',
    borderRadius: 10,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  primaryButton: {
    marginTop: 4,
    backgroundColor: '#0a7ea4',
    borderRadius: 10,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  primaryButtonPressed: {
    opacity: 0.88,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  disabledButton: {
    opacity: 0.65,
  },
  actionRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  actionDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#d1d5db',
  },
  actionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  actionIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
  },
  actionHint: {
    fontSize: 12,
    color: '#64748b',
  },
  footerNote: {
    marginTop: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 6,
  },
  footerText: {
    flex: 1,
    fontSize: 12,
    color: '#475569',
  },
  logoutButton: {
    marginTop: 4,
    backgroundColor: '#dc2626',
    borderRadius: 12,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  logoutButtonPressed: {
    opacity: 0.85,
  },
  logoutText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
