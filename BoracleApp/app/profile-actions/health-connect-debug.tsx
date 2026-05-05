/**
 * =============================================================================
 * HEALTH CONNECT DEBUG SCREEN — BoracleApp
 * =============================================================================
 *
 * Purpose:
 *   Debug/Test screen for Health Connect integration via WorkManager.
 *   Allows testing permissions, sync status, and triggering manual sync.
 *
 * Features:
 *   1. Check Health Connect availability
 *   2. Check permissions
 *   3. View sync status (WorkManager)
 *   4. Trigger manual sync
 *
 * =============================================================================
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';

import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { useProfileTheme } from '@/components/profile/useProfileTheme';
import {
  useNativeHealthConnect,
} from '@/domains/healthconnect/hooks/useNativeHealthConnect';
import {
  hasAllHealthConnectPermissions,
  getHealthConnectSdkStatus,
  getHealthConnectRequiredPermissions,
} from '@/domains/healthconnect/core/HealthConnectBridge';
import {
  getHCSyncStatus,
  scheduleHCSync,
  cancelHCSync,
  triggerHCImmediateSync,
} from '@/domains/healthconnect/core/HealthConnectWorkManagerBridge';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type SyncStatus = {
  scheduled: boolean;
  state: string;
  isDev: boolean;
  devIntervalSeconds: number;
  prodIntervalMinutes: number;
};

// ---------------------------------------------------------------------------
// Main Screen
// ---------------------------------------------------------------------------

export default function HealthConnectDebugScreen() {
  const { language } = useAppPreferences();
  const ui = useProfileTheme();

  // Native HC hook
  const {
    available,
    installed,
    hasPermissions,
    syncScheduled,
    refreshStatus,
  } = useNativeHealthConnect();

  // Local state
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [requiredPerms, setRequiredPerms] = useState<string[]>([]);
  const [grantedPerms, setGrantedPerms] = useState<string[]>([]);
  const [loadingSync, setLoadingSync] = useState(false);
  const [loadingService, setLoadingService] = useState(false);

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);

  const getAvailabilityLabel = (avail: boolean): { text: string; color: string } => {
    if (avail) {
      return { text: tr('Duoc ho tro', 'Supported'), color: '#22c55e' };
    }
    return { text: tr('Khong ho tro', 'Not Supported'), color: '#ef4444' };
  };

  const getStatusLabel = (has: boolean): { text: string; color: string } => {
    if (has) {
      return { text: tr('Da cap quyen', 'Granted'), color: '#22c55e' };
    }
    return { text: tr('Chua cap quyen', 'Not Granted'), color: '#ef4444' };
  };

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------

  const handleRefreshPermissions = useCallback(async () => {
    try {
      const [req, granted] = await Promise.all([
        getHealthConnectRequiredPermissions(),
        hasAllHealthConnectPermissions().then(h => h ? req : []),
      ]);
      const sdkStatus = await getHealthConnectSdkStatus();
      setRequiredPerms(req);
      // granted perms would need checkPermissions
    } catch (e) {
      console.error('Failed to check permissions:', e);
    }
  }, []);

  const handleGetSyncStatus = useCallback(async () => {
    try {
      const result = await getHCSyncStatus();
      if (result) {
        setSyncStatus(result);
      }
    } catch (e) {
      console.error('Sync status error:', e);
      Alert.alert(tr('Loi', 'Error'), tr('Khong the lay trang thai dong bo', 'Cannot get sync status'));
    }
  }, []);

  const handleTriggerSync = useCallback(async () => {
    setLoadingSync(true);
    try {
      await triggerHCImmediateSync();
      Alert.alert(tr('Thanh cong', 'Success'), tr('Dong bo ngay lap tuc duoc kich hoat', 'Immediate sync triggered'));
      setTimeout(handleGetSyncStatus, 2000);
    } catch (e) {
      console.error('Trigger sync error:', e);
      Alert.alert(tr('Loi', 'Error'), tr('Khong the kich hoat dong bo', 'Cannot trigger sync'));
    } finally {
      setLoadingSync(false);
    }
  }, [handleGetSyncStatus]);

  const handleScheduleSync = useCallback(async () => {
    setLoadingSync(true);
    try {
      await scheduleHCSync();
      Alert.alert(tr('Thanh cong', 'Success'), tr('Dong bo deu duoc lich', 'Periodic sync scheduled'));
      setTimeout(handleGetSyncStatus, 1000);
    } catch (e) {
      console.error('Schedule sync error:', e);
      Alert.alert(tr('Loi', 'Error'), tr('Khong the lich hoa dong bo', 'Cannot schedule sync'));
    } finally {
      setLoadingSync(false);
    }
  }, [handleGetSyncStatus]);

  const handleCancelSync = useCallback(async () => {
    Alert.alert(
      tr('Huy dong bo', 'Cancel Sync'),
      tr('Ban co chan muon huy dong bo Health Connect WorkManager khong?', 'Are you sure you want to cancel Health Connect WorkManager sync?'),
      [
        { text: tr('Khong', 'No'), style: 'cancel' },
        {
          text: tr('Co, huy', 'Yes, cancel'),
          style: 'destructive',
          onPress: async () => {
            try {
              await cancelHCSync();
              setSyncStatus(null);
              Alert.alert(tr('Thanh cong', 'Success'), tr('Da huy dong bo', 'Sync cancelled'));
            } catch (e) {
              Alert.alert(tr('Loi', 'Error'), tr('Khong the huy dong bo', 'Cannot cancel sync'));
            }
          },
        },
      ],
    );
  }, []);

  const handleStartService = useCallback(async () => {
    setLoadingService(true);
    try {
      await scheduleHCSync();
      Alert.alert(tr('Thanh cong', 'Success'), tr('WorkManager sync da duoc lich', 'WorkManager sync scheduled'));
      refreshStatus();
    } catch (e) {
      console.error('Start service error:', e);
      Alert.alert(tr('Loi', 'Error'), tr('Khong the bat service', 'Cannot start service'));
    } finally {
      setLoadingService(false);
    }
  }, [refreshStatus]);

  const handleStopService = useCallback(async () => {
    Alert.alert(
      tr('Dung service', 'Stop Service'),
      tr('Ban co chan muon dung WorkManager sync cho Health Connect?', 'Are you sure you want to stop Health Connect WorkManager sync?'),
      [
        { text: tr('Khong', 'No'), style: 'cancel' },
        {
          text: tr('Co, dung', 'Yes, stop'),
          style: 'destructive',
          onPress: async () => {
            setLoadingService(true);
            try {
              await cancelHCSync();
              Alert.alert(tr('Thanh cong', 'Success'), tr('Da dung service', 'Service stopped'));
              refreshStatus();
            } catch (e) {
              Alert.alert(tr('Loi', 'Error'), tr('Khong the dung service', 'Cannot stop service'));
            } finally {
              setLoadingService(false);
            }
          },
        },
      ],
    );
  }, [refreshStatus]);

  // ---------------------------------------------------------------------------
  // Effects
  // ---------------------------------------------------------------------------

  useEffect(() => {
    void handleGetSyncStatus();
  }, []);

  // ---------------------------------------------------------------------------
  // Render helpers
  // ---------------------------------------------------------------------------

  const availLabel = getAvailabilityLabel(available);
  const statusLabel = getStatusLabel(hasPermissions);

  const renderCard = (title: string, children: React.ReactNode) => (
    <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      <Text style={[styles.cardTitle, { color: ui.textPrimary }]}>{title}</Text>
      {children}
    </View>
  );

  const renderButton = (
    label: string,
    icon: string,
    onPress: () => void,
    color: string,
    loading: boolean = false,
    disabled: boolean = false,
  ) => (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: disabled ? ui.textMuted : color },
        pressed && { opacity: 0.8 },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color="#fff" />
      ) : (
        <>
          <MaterialIcons name={icon as any} size={18} color="#fff" />
          <Text style={styles.buttonText}>{label}</Text>
        </>
      )}
    </Pressable>
  );

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <View style={[styles.screen, { backgroundColor: ui.pageBackground }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
          <MaterialIcons name="arrow-back-ios" size={20} color={ui.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: ui.textPrimary }]}>
          {tr('Health Connect Debug', 'Health Connect Debug')}
        </Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Info Banner */}
        <View style={[styles.infoBanner, { backgroundColor: ui.primaryButton + '15', borderColor: ui.primaryButton + '30' }]}>
          <MaterialIcons name="info" size={18} color={ui.primaryButton} />
          <Text style={[styles.infoBannerText, { color: ui.textSecondary }]}>
            {tr(
              'Su dung WorkManager cho dong bo Health Connect (khong con Foreground Service).',
              'Using WorkManager for Health Connect sync (no Foreground Service).',
            )}
          </Text>
        </View>

        {/* Availability Card */}
        {renderCard(
          tr('Kha nang ho tro', 'Availability'),
          <View style={styles.section}>
            <View style={styles.row}>
              <Text style={[styles.label, { color: ui.textSecondary }]}>
                {tr('Ho tro:', 'Available:')}
              </Text>
              <View style={[styles.statusBadge, { backgroundColor: availLabel.color + '20' }]}>
                <Text style={[styles.statusBadgeText, { color: availLabel.color }]}>
                  {availLabel.text}
                </Text>
              </View>
            </View>
            <View style={styles.row}>
              <Text style={[styles.label, { color: ui.textSecondary }]}>
                {tr('Da cai dat:', 'Installed:')}
              </Text>
              <Text style={[styles.value, { color: ui.textPrimary }]}>
                {installed ? tr('Co', 'Yes') : tr('Khong', 'No')}
              </Text>
            </View>
            {renderButton(
              tr('Lam moi', 'Refresh'),
              'refresh',
              refreshStatus,
              ui.primaryButton,
            )}
          </View>,
        )}

        {/* Permissions Card */}
        {renderCard(
          tr('Quyen truy cap', 'Permissions'),
          <View style={styles.section}>
            <View style={styles.row}>
              <Text style={[styles.label, { color: ui.textSecondary }]}>
                {tr('Da cap quyen:', 'Granted:')}
              </Text>
              <View style={[styles.statusBadge, { backgroundColor: statusLabel.color + '20' }]}>
                <Text style={[styles.statusBadgeText, { color: statusLabel.color }]}>
                  {statusLabel.text}
                </Text>
              </View>
            </View>
          </View>,
        )}

        {/* Sync Status Card */}
        {renderCard(
          tr('Trang thai dong bo (WorkManager)', 'Sync Status (WorkManager)'),
          <View style={styles.section}>
            {syncStatus ? (
              <>
                <View style={styles.row}>
                  <Text style={[styles.label, { color: ui.textSecondary }]}>
                    {tr('Da lich:', 'Scheduled:')}
                  </Text>
                  <Text style={[styles.value, { color: ui.textPrimary }]}>
                    {syncStatus.scheduled ? tr('Co', 'Yes') : tr('Khong', 'No')}
                  </Text>
                </View>

                <View style={styles.row}>
                  <Text style={[styles.label, { color: ui.textSecondary }]}>
                    {tr('Trang thai:', 'State:')}
                  </Text>
                  <Text style={[styles.value, { color: ui.textPrimary }]}>
                    {syncStatus.state}
                  </Text>
                </View>

                <View style={styles.row}>
                  <Text style={[styles.label, { color: ui.textSecondary }]}>
                    {tr('Che do:', 'Mode:')}
                  </Text>
                  <View style={[styles.statusBadge, { backgroundColor: syncStatus.isDev ? '#f59e0b20' : '#22c55e20' }]}>
                    <Text style={[styles.statusBadgeText, { color: syncStatus.isDev ? '#f59e0b' : '#22c55e' }]}>
                      {syncStatus.isDev ? 'DEV' : 'PROD'}
                    </Text>
                  </View>
                </View>

                <View style={styles.row}>
                  <Text style={[styles.label, { color: ui.textSecondary }]}>
                    {tr('Khoang thoi gian:', 'Interval:')}
                  </Text>
                  <Text style={[styles.value, { color: ui.textPrimary }]}>
                    {syncStatus.isDev
                      ? `${syncStatus.devIntervalSeconds}s`
                      : `${syncStatus.prodIntervalMinutes} phut`}
                  </Text>
                </View>
              </>
            ) : (
              <Text style={[styles.emptyText, { color: ui.textMuted }]}>
                {tr('Chua kiem tra. Nhan nut ben duoi.', 'Not checked. Tap button below.')}
              </Text>
            )}

            <View style={styles.buttonRow}>
              {renderButton(
                tr('Kiem tra', 'Check'),
                'refresh',
                handleGetSyncStatus,
                ui.primaryButton,
              )}
              {!syncStatus?.scheduled && (
                <Pressable
                  onPress={handleScheduleSync}
                  style={({ pressed }) => [
                    styles.button,
                    { backgroundColor: '#22c55e' },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <MaterialIcons name="play-arrow" size={18} color="#fff" />
                  <Text style={styles.buttonText}>
                    {tr('Lich ngay', 'Auto Schedule')}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>,
        )}

        {/* Sync Actions Card */}
        {renderCard(
          tr('Hanh dong dong bo (WorkManager)', 'Sync Actions (WorkManager)'),
          <View style={styles.section}>
            <Text style={[styles.description, { color: ui.textSecondary }]}>
              {tr(
                'Dong bo ngay: Doc du lieu HC mot lan ngay lap tuc.',
                'Immediate sync: Read HC data once immediately.',
              )}
            </Text>
            {renderButton(
              tr('Dong bo ngay', 'Sync Now'),
              'bolt',
              handleTriggerSync,
              '#f59e0b',
              loadingSync,
            )}

            <View style={[styles.divider, { backgroundColor: ui.divider }]} />

            <Text style={[styles.description, { color: ui.textSecondary }]}>
              {tr(
                'Lich dong bo: Dat lich dong bo deu (30s dev, 15p prod).',
                'Schedule sync: Set up periodic sync (30s dev, 15p prod).',
              )}
            </Text>
            {renderButton(
              tr('Lich hoa dong bo', 'Schedule Sync'),
              'schedule',
              handleScheduleSync,
              '#22c55e',
              loadingSync,
            )}

            <View style={[styles.divider, { backgroundColor: ui.divider }]} />

            {renderButton(
              tr('Huy dong bo', 'Cancel Sync'),
              'cancel',
              handleCancelSync,
              '#ef4444',
              false,
              !syncStatus?.scheduled,
            )}
          </View>,
        )}

        {/* Notes Card */}
        {renderCard(
          tr('Ghi chu', 'Notes'),
          <View style={styles.section}>
            <Text style={[styles.noteText, { color: ui.textSecondary }]}>
              {'\u2022 '}{tr('HC ho tro Android 9+ (API 28+)', 'HC requires Android 9+ (API 28+)')}
            </Text>
            <Text style={[styles.noteText, { color: ui.textSecondary }]}>
              {'\u2022 '}{tr('Can cai dat Health Connect tu Play Store', 'Need to install Health Connect from Play Store')}
            </Text>
            <Text style={[styles.noteText, { color: ui.textSecondary }]}>
              {'\u2022 '}{tr('WorkManager chay nhieu nhat 30s trong dev', 'WorkManager runs max 30s in dev')}
            </Text>
            <Text style={[styles.noteText, { color: ui.textSecondary }]}>
              {'\u2022 '}{tr('Khong con su dung Foreground Service', 'No longer using Foreground Service')}
            </Text>
          </View>,
        )}
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 60,
    paddingBottom: 16,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 40,
    gap: 16,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 19,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 16,
    gap: 12,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  section: {
    gap: 10,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
  value: {
    fontSize: 13,
    fontWeight: '600',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  buttonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  description: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 18,
  },
  divider: {
    height: 1,
    marginVertical: 4,
  },
  emptyText: {
    fontSize: 13,
    fontWeight: '500',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 8,
  },
  noteText: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 20,
  },
});
