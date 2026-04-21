import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { deleteSecuritySession, getSecuritySessions, type SecuritySession } from '@/services/userService';
import { getAccessToken } from '@/services/tokenManager';

function formatAgo(value: string | undefined) {
  if (!value) return '-';
  const ts = new Date(value).getTime();
  if (!Number.isFinite(ts)) return '-';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function base64UrlDecode(input: string): string {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
  if (typeof globalThis.atob === 'function') {
    return globalThis.atob(padded);
  }
  return '';
}

function extractCurrentSessionHint(token: string | null): string | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const payloadRaw = base64UrlDecode(parts[1]);
    if (!payloadRaw) return null;
    const payload = JSON.parse(payloadRaw) as Record<string, any>;
    const candidate = payload.sid ?? payload.sessionId ?? payload.session_id ?? payload.jti;
    return candidate != null ? String(candidate) : null;
  } catch {
    return null;
  }
}

function isCurrentSession(session: SecuritySession, currentHint: string | null): boolean {
  if (!currentHint) return false;
  const id = session.id != null ? String(session.id) : '';
  const deviceFingerprint = session.deviceFingerprint ?? '';
  const eventType = session.eventType ?? '';
  return currentHint === id || currentHint === deviceFingerprint || currentHint === eventType;
}

export default function ConnectedDevicesScreen() {
  const { t, language } = useAppPreferences();
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);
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
      danger: '#ef4444',
      dangerSoft: isDark ? 'rgba(239, 68, 68, 0.15)' : 'rgba(239, 68, 68, 0.08)',
    }),
    [isDark]
  );

  const [sessions, setSessions] = useState<SecuritySession[]>([]);
  const [currentSessionHint, setCurrentSessionHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [revokingId, setRevokingId] = useState<number | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const accessToken = await getAccessToken();
      setCurrentSessionHint(extractCurrentSessionHint(accessToken));
      const rows = await getSecuritySessions();
      setSessions(rows);
    } catch (error: any) {
      Alert.alert(
        uiString('Không thể tải phiên đăng nhập', 'Unable to load sessions'),
        error?.message || uiString('Vui lòng thử lại.', 'Please try again.')
      );
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [language]);

  const handleRevokeSession = useCallback((session: SecuritySession) => {
    if (isCurrentSession(session, currentSessionHint)) {
      Alert.alert(
        uiString('Phiên hiện tại', 'Current session'),
        uiString('Không thể đăng xuất phiên đang dùng trên thiết bị này.', 'You cannot revoke the active session on this device.')
      );
      return;
    }

    Alert.alert(
      uiString('Đăng xuất thiết bị', 'Sign out device'),
      uiString('Bạn muốn đăng xuất phiên này?', 'Do you want to revoke this session?'),
      [
        { text: uiString('Hủy', 'Cancel'), style: 'cancel' },
        {
          text: uiString('Đăng xuất', 'Revoke'),
          style: 'destructive',
          onPress: async () => {
            if (!session.id) return;
            setRevokingId(session.id);
            try {
              await deleteSecuritySession(session.id);
              setSessions((prev) => prev.filter((it) => it.id !== session.id));
            } catch (error: any) {
              Alert.alert(
                uiString('Không thể đăng xuất phiên', 'Unable to revoke session'),
                error?.message || uiString('Vui lòng thử lại.', 'Please try again.')
              );
            } finally {
              setRevokingId(null);
            }
          },
        },
      ]
    );
  }, [language, currentSessionHint]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: ui.pageBackground }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
    >
      <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <Text style={[styles.title, { color: ui.textPrimary }]}>{uiString('Phiên đăng nhập', 'Security Sessions')}</Text>

        {loading ? (
          <Text style={[styles.empty, { color: ui.textMuted }]}>{uiString('Đang tải...', 'Loading...')}</Text>
        ) : sessions.length === 0 ? (
          <Text style={[styles.empty, { color: ui.textMuted }]}>{uiString('Chưa có phiên đăng nhập nào.', 'No active sessions found.')}</Text>
        ) : (
          sessions.map((session, idx) => (
            (() => {
              const current = isCurrentSession(session, currentSessionHint);
              return (
            <View key={`${session.id}-${session.createdAt || idx}`} style={[styles.row, idx !== sessions.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: ui.divider }]}> 
              <Text style={[styles.deviceName, { color: ui.textPrimary }]}>
                {session.deviceName || session.deviceType || uiString('Thiết bị không rõ', 'Unknown device')}
              </Text>

              {current && (
                <View style={[styles.currentBadge, { backgroundColor: `${ui.textPrimary}14`, borderColor: ui.divider }]}>
                  <MaterialIcons name="smartphone" size={12} color={ui.textPrimary} />
                  <Text style={[styles.currentBadgeText, { color: ui.textPrimary }]}>{uiString('Thiết bị hiện tại', 'Current device')}</Text>
                </View>
              )}

              <Text style={[styles.meta, { color: ui.textMuted }]}>
                {uiString('Nền tảng', 'Platform')}: {session.platform || '-'}
              </Text>
              <Text style={[styles.meta, { color: ui.textMuted }]}>
                {uiString('IP', 'IP')}: {session.ipAddress || '-'}
              </Text>
              <Text style={[styles.meta, { color: ui.textMuted }]}>
                {uiString('Lần cuối', 'Last seen')}: {formatAgo(session.createdAt)}
              </Text>

              <Pressable
                onPress={() => handleRevokeSession(session)}
                disabled={revokingId === session.id || current}
                style={({ pressed }) => [
                  styles.revokeButton,
                  {
                    backgroundColor: current ? `${ui.divider}` : ui.dangerSoft,
                    borderColor: current ? ui.divider : `${ui.danger}55`,
                  },
                  pressed && { opacity: 0.75 },
                ]}
              >
                <MaterialIcons name={current ? 'check-circle' : 'logout'} size={14} color={current ? ui.textMuted : ui.danger} />
                <Text style={[styles.revokeButtonText, { color: current ? ui.textMuted : ui.danger }]}> 
                  {current
                    ? uiString('Phiên đang dùng', 'Active session')
                    : revokingId === session.id
                    ? uiString('Đang xử lý...', 'Processing...')
                    : uiString('Đăng xuất phiên này', 'Sign out this session')}
                </Text>
              </Pressable>
            </View>
              );
            })()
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
  currentBadge: {
    marginTop: 8,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  currentBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  revokeButton: {
    marginTop: 10,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  revokeButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  empty: {
    fontSize: 13,
  },
});
