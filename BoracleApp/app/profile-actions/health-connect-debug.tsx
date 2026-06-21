/**
 * =============================================================================
 * HEALTH CONNECT DEBUG SCREEN — BoracleApp
 * =============================================================================
 *
 * Purpose:
 *   Debug/Test screen for Health Connect integration via Background Tasks.
 *   Allows testing permissions, sync status, and triggering manual sync.
 *
 * Features:
 *   1. Check Health Connect SDK status
 *   2. Check permissions
 *   3. View background task status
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
  getHealthConnectSdkStatus,
  checkHealthConnectPermissions,
  type HealthConnectSdkStatus,
} from '@/domains/healthconnect/core/HealthConnectBridge';
import {
  scheduleHCSync,
  cancelHCSync,
  triggerHCImmediateSync,
  triggerImmediateSyncWorkTest,
} from '@/domains/healthconnect/core/UnifiedSyncBridge';
import {
  HCSyncBridge,
} from '@/domains/healthconnect/native/HCSyncBridge';
import {
  getLastSyncResult,
  isBackgroundFetchAvailable,
  isBackgroundTaskRegistered,
  getNativeSyncStatus,
} from '@/shared/background/BackgroundTaskManager';
import { VitalsChartModule } from '@/shared/vitals/native/VitalsChartModule';

// ---------------------------------------------------------------------------
// Main Screen
// ---------------------------------------------------------------------------

export default function HealthConnectDebugScreen() {
  const { language } = useAppPreferences();
  const ui = useProfileTheme();

  // State
  const [loadingSync, setLoadingSync] = useState(false);
  const [loadingFlow, setLoadingFlow] = useState(false);
  const [bgFetchAvailable, setBgFetchAvailable] = useState<boolean | null>(null);
  const [bgTaskRegistered, setBgTaskRegistered] = useState<boolean | null>(null);
  const [nativeSyncStatus, setNativeSyncStatus] = useState<{scheduled: boolean; state: string; runAttemptCount?: number} | null>(null);
  const [sdkStatusDetail, setSdkStatusDetail] = useState<HealthConnectSdkStatus | null>(null);
  const [grantedPermsCount, setGrantedPermsCount] = useState<number>(0);
  const [requiredPermsCount, setRequiredPermsCount] = useState<number>(0);
  const [grantedPermsRaw, setGrantedPermsRaw] = useState<string[]>([]);
  const [lastSyncResult, setLastSyncResult] = useState<{
    success: boolean;
    recordsCount: number;
    insertedCount: number;
    error?: string;
    timestamp: number;
    isManualSync?: boolean;
  } | null>(null);

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------

  const handleCheckFlowStatus = useCallback(async () => {
    setLoadingFlow(true);
    try {
      // Check 1: Background Fetch Availability
      const fetchAvailable = await isBackgroundFetchAvailable();
      setBgFetchAvailable(fetchAvailable);

      // Check 2: Background Task Registration
      const taskRegistered = await isBackgroundTaskRegistered();
      setBgTaskRegistered(taskRegistered);

      // Check 3: Native WorkManager Status (Android only)
      const nativeStatus = await getNativeSyncStatus();
      setNativeSyncStatus(nativeStatus);

      // Check 4: Last Sync Result
      const syncResult = getLastSyncResult();
      setLastSyncResult(syncResult);

      // Check 5: SDK Status
      const sdkStatus = await getHealthConnectSdkStatus();
      setSdkStatusDetail(sdkStatus);

      // Check 6: Permission details - log raw permissions for debugging
      const permResult = await checkHealthConnectPermissions();
      if (permResult) {
        setGrantedPermsCount(permResult.grantedPermissions.length);
        setRequiredPermsCount(permResult.requiredPermissions.length);
        setGrantedPermsRaw(permResult.grantedPermissions);
        console.log('[HC Debug] Granted permissions (raw):', permResult.grantedPermissions);
        console.log('[HC Debug] Required permissions:', permResult.requiredPermissions);
      }
    } catch (e) {
      console.error('Flow status error:', e);
    } finally {
      setLoadingFlow(false);
    }
  }, []);

  const handleTriggerSync = useCallback(async () => {
    setLoadingSync(true);
    try {
      const result = await triggerHCImmediateSync();

      setLastSyncResult({
        success: result.success,
        recordsCount: result.recordsCount,
        insertedCount: result.insertedCount,
        timestamp: Date.now(),
        isManualSync: true,
        error: result.error,
      });

      if (result.success) {
        if (result.recordsCount > 0) {
          Alert.alert(
            tr('Thanh cong', 'Success'),
            tr(`Doc ${result.recordsCount} records, chen ${result.insertedCount} vao SQLite`, `Read ${result.recordsCount} records, inserted ${result.insertedCount} to SQLite`),
          );
        } else {
          Alert.alert(tr('Thanh cong', 'Success'), tr('Khong co du lieu moi', 'No new data'));
        }
      } else {
        Alert.alert(tr('Loi', 'Error'), result.error || tr('Sync that bai', 'Sync failed'));
      }

      setTimeout(() => {
        void handleCheckFlowStatus();
      }, 1000);
    } catch (e) {
      console.error('Trigger sync error:', e);
      setLastSyncResult({
        success: false,
        recordsCount: 0,
        insertedCount: 0,
        error: e instanceof Error ? e.message : 'Unknown error',
        timestamp: Date.now(),
        isManualSync: true,
      });
      Alert.alert(tr('Loi', 'Error'), tr('Khong the kich hoat dong bo', 'Cannot trigger sync'));
    } finally {
      setLoadingSync(false);
    }
  }, [handleCheckFlowStatus]);

  const handleForceRefresh = useCallback(async () => {
    setLoadingSync(true);
    try {
      console.log('[HC Debug] Force refreshing Health Connect data...');
      const result = await HCSyncBridge.readAndStore(true); // forceRefresh = true

      setLastSyncResult({
        success: !result.error,
        recordsCount: result.recordCount,
        insertedCount: result.recordCount,
        timestamp: Date.now(),
        isManualSync: true,
        error: result.error,
      });

      if (!result.error && result.recordCount > 0) {
        Alert.alert(
          tr('Thanh cong', 'Success'),
          tr(`Doc ${result.recordCount} records (force refresh)`, `Read ${result.recordCount} records (force refresh)`),
        );
      } else if (!result.error) {
        Alert.alert(tr('Thanh cong', 'Success'), tr('Khong co du lieu moi', 'No new data'));
      } else {
        Alert.alert(tr('Loi', 'Error'), result.error || tr('Sync that bai', 'Sync failed'));
      }

      setTimeout(() => {
        void handleCheckFlowStatus();
      }, 1000);
    } catch (e) {
      console.error('Force refresh error:', e);
      Alert.alert(tr('Loi', 'Error'), tr('Khong the force refresh', 'Cannot force refresh'));
    } finally {
      setLoadingSync(false);
    }
  }, [handleCheckFlowStatus]);

  const handleTriggerWorkManagerNow = useCallback(async () => {
    setLoadingSync(true);
    try {
      const result = await triggerImmediateSyncWorkTest();
      if (result) {
        Alert.alert(
          tr('Thanh cong', 'Success'),
          tr('WorkManager da duoc trigger. Kiem tra log de xem ket qua.', 'WorkManager triggered. Check logs for result.'),
        );
      } else {
        Alert.alert(tr('Loi', 'Error'), tr('Khong the trigger WorkManager', 'Cannot trigger WorkManager'));
      }
    } catch (e) {
      console.error('Trigger WorkManager error:', e);
      Alert.alert(tr('Loi', 'Error'), tr('WorkManager trigger failed', 'WorkManager trigger failed'));
    } finally {
      setLoadingSync(false);
    }
  }, []);

  const handleScheduleSync = useCallback(async () => {
    setLoadingSync(true);
    try {
      await scheduleHCSync();
      Alert.alert(tr('Thanh cong', 'Success'), tr('Dong bo deu duoc lich', 'Periodic sync scheduled'));
      setTimeout(() => {
        void handleCheckFlowStatus();
      }, 1000);
    } catch (e) {
      console.error('Schedule sync error:', e);
      Alert.alert(tr('Loi', 'Error'), tr('Khong the lich hoa dong bo', 'Cannot schedule sync'));
    } finally {
      setLoadingSync(false);
    }
  }, [handleCheckFlowStatus]);

  const handleCancelSync = useCallback(async () => {
    Alert.alert(
      tr('Huy dong bo', 'Cancel Sync'),
      tr('Ban co chan muon huy dong bo Health Connect?', 'Are you sure you want to cancel Health Connect sync?'),
      [
        { text: tr('Khong', 'No'), style: 'cancel' },
        {
          text: tr('Co, huy', 'Yes, cancel'),
          style: 'destructive',
          onPress: async () => {
            try {
              await cancelHCSync();
              await handleCheckFlowStatus();
              Alert.alert(tr('Thanh cong', 'Success'), tr('Da huy dong bo', 'Sync cancelled'));
            } catch (e) {
              Alert.alert(tr('Loi', 'Error'), tr('Khong the huy dong bo', 'Cannot cancel sync'));
            }
          },
        },
      ],
    );
  }, [handleCheckFlowStatus]);

  const handleDebugPrintObservations = useCallback(async () => {
    setLoadingSync(true);
    try {
      console.log('[HC Debug] Calling debugPrintAllObservations...');
      const count = await VitalsChartModule.debugPrintAllObservations();
      Alert.alert(
        tr('Debug', 'Debug'),
        tr(`Da in ${count} records vao log. Xem logcat de xem chi tiet.`, `Printed ${count} records to log. Check logcat for details.`),
      );
    } catch (e) {
      console.error('Debug print error:', e);
      Alert.alert(tr('Loi', 'Error'), e instanceof Error ? e.message : 'Unknown error');
    } finally {
      setLoadingSync(false);
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Effects
  // ---------------------------------------------------------------------------

  useEffect(() => {
    void handleCheckFlowStatus();
  }, []);

  // ---------------------------------------------------------------------------
  // Render helpers
  // ---------------------------------------------------------------------------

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

  const getSdkStatusColor = () => {
    if (!sdkStatusDetail) return '#64748b';
    switch (sdkStatusDetail.status) {
      case 'AVAILABLE':
        return '#22c55e';
      case 'NOT_AVAILABLE':
      case 'NOT_INSTALLED':
        return '#f59e0b';
      default:
        return '#ef4444';
    }
  };

  const getSdkStatusBgColor = () => {
    if (!sdkStatusDetail) return '#64748b20';
    switch (sdkStatusDetail.status) {
      case 'AVAILABLE':
        return '#22c55e20';
      case 'NOT_AVAILABLE':
      case 'NOT_INSTALLED':
        return '#f59e0b20';
      default:
        return '#ef444420';
    }
  };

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
              'Su dung Background Tasks cho dong bo Health Connect.',
              'Using Background Tasks for Health Connect sync.',
            )}
          </Text>
        </View>

        {/* Flow Status Card */}
        {renderCard(
          tr('Trang thai', 'Status'),
          <View style={styles.section}>
            {/* SDK Status */}
            <View style={styles.row}>
              <Text style={[styles.label, { color: ui.textSecondary }]}>
                {tr('SDK Status:', 'SDK Status:')}
              </Text>
              <View style={[styles.statusBadge, { backgroundColor: getSdkStatusBgColor() }]}>
                <Text style={[styles.statusBadgeText, { color: getSdkStatusColor() }]}>
                  {sdkStatusDetail?.status ?? '?'}
                </Text>
              </View>
            </View>

            {/* Installed */}
            <View style={styles.row}>
              <Text style={[styles.label, { color: ui.textSecondary }]}>
                {tr('Da cai dat:', 'Installed:')}
              </Text>
              <Text style={[styles.value, { color: ui.textPrimary }]}>
                {sdkStatusDetail?.installed ? tr('Co', 'Yes') : tr('Khong', 'No')}
              </Text>
            </View>

            {/* Permissions */}
            <View style={styles.row}>
              <Text style={[styles.label, { color: ui.textSecondary }]}>
                {tr('Quyen:', 'Permissions:')}
              </Text>
              <Text style={[styles.value, { color: ui.textPrimary }]}>
                {grantedPermsCount} granted
              </Text>
            </View>

            {/* Core permissions status */}
            <View style={styles.row}>
              <Text style={[styles.label, { color: ui.textSecondary }]}>
                {tr('Core perms:', 'Core perms:')}
              </Text>
              <View style={[
                styles.statusBadge,
                {
                  backgroundColor: grantedPermsCount >= 3 ? '#22c55e20' : '#ef444420',
                },
              ]}>
                <Text style={[
                  styles.statusBadgeText,
                  {
                    color: grantedPermsCount >= 3 ? '#22c55e' : '#ef4444',
                  },
                ]}>
                  {grantedPermsCount >= 3 ? 'OK' : 'MISSING'}
                </Text>
              </View>
            </View>

            {/* Raw Permissions (for debugging) */}
            {grantedPermsRaw.length > 0 && (
              <View style={[styles.debugPermsContainer, { backgroundColor: ui.divider }]}>
                <Text style={[styles.debugPermsText, { color: ui.textMuted }]}>
                  {grantedPermsRaw.slice(0, 5).join(', ')}
                  {grantedPermsRaw.length > 5 ? '...' : ''}
                </Text>
              </View>
            )}

            <View style={[styles.divider, { backgroundColor: ui.divider }]} />

            {/* Background Fetch */}
            <View style={styles.row}>
              <Text style={[styles.label, { color: ui.textSecondary }]}>
                {tr('Background Fetch:', 'Background Fetch:')}
              </Text>
              <View style={[
                styles.statusBadge,
                {
                  backgroundColor: bgFetchAvailable === null
                    ? '#64748b20'
                    : bgFetchAvailable
                      ? '#22c55e20'
                      : '#ef444420',
                },
              ]}>
                <Text style={[
                  styles.statusBadgeText,
                  {
                    color: bgFetchAvailable === null
                      ? '#64748b'
                      : bgFetchAvailable
                        ? '#22c55e'
                        : '#ef4444',
                  },
                ]}>
                  {bgFetchAvailable === null ? '?' : bgFetchAvailable ? 'AVAILABLE' : 'NOT AVAILABLE'}
                </Text>
              </View>
            </View>

            {/* Task Registered */}
            <View style={styles.row}>
              <Text style={[styles.label, { color: ui.textSecondary }]}>
                {tr('Task:', 'Task:')}
              </Text>
              <View style={[
                styles.statusBadge,
                {
                  backgroundColor: bgTaskRegistered === null
                    ? '#64748b20'
                    : bgTaskRegistered
                      ? '#22c55e20'
                      : '#ef444420',
                },
              ]}>
                <Text style={[
                  styles.statusBadgeText,
                  {
                    color: bgTaskRegistered === null
                      ? '#64748b'
                      : bgTaskRegistered
                        ? '#22c55e'
                        : '#ef4444',
                  },
                ]}>
                  {bgTaskRegistered === null ? '?' : bgTaskRegistered ? 'REGISTERED' : 'NOT REGISTERED'}
                </Text>
              </View>
            </View>

            {/* Native WorkManager Status (Android only) */}
            {nativeSyncStatus && (
              <View style={styles.row}>
                <Text style={[styles.label, { color: ui.textSecondary }]}>
                  {tr('WorkManager:', 'WorkManager:')}
                </Text>
                <View style={[
                  styles.statusBadge,
                  {
                    backgroundColor: nativeSyncStatus.scheduled
                      ? '#22c55e20'
                      : '#64748b20',
                  },
                ]}>
                  <Text style={[
                    styles.statusBadgeText,
                    {
                      color: nativeSyncStatus.scheduled
                        ? '#22c55e'
                        : '#64748b',
                    },
                  ]}>
                    {nativeSyncStatus.scheduled ? `SCHEDULED (${nativeSyncStatus.state})` : nativeSyncStatus.state}
                  </Text>
                </View>
              </View>
            )}

            {/* Last Sync Result */}
            {lastSyncResult && (
              <>
                <View style={[styles.divider, { backgroundColor: ui.divider }]} />
                <Text style={[styles.subCardTitle, { color: ui.textPrimary }]}>
                  {lastSyncResult.isManualSync
                    ? tr('Ket qua sync thu cong:', 'Manual Sync Result:')
                    : tr('Ket qua sync gan nhat:', 'Last Sync Result:')}
                </Text>
                <View style={styles.row}>
                  <Text style={[styles.label, { color: ui.textSecondary }]}>
                    {tr('Thanh cong:', 'Success:')}
                  </Text>
                  <Text style={[styles.value, { color: lastSyncResult.success ? '#22c55e' : '#ef4444' }]}>
                    {lastSyncResult.success ? 'YES' : 'NO'}
                  </Text>
                </View>
                <View style={styles.row}>
                  <Text style={[styles.label, { color: ui.textSecondary }]}>
                    {tr('Doc duoc:', 'Read:')}
                  </Text>
                  <Text style={[styles.value, { color: ui.textPrimary }]}>
                    {lastSyncResult.recordsCount}
                  </Text>
                </View>
                <View style={styles.row}>
                  <Text style={[styles.label, { color: ui.textSecondary }]}>
                    {tr('Da chen:', 'Inserted:')}
                  </Text>
                  <Text style={[styles.value, { color: ui.textPrimary }]}>
                    {lastSyncResult.insertedCount}
                  </Text>
                </View>
                <View style={styles.row}>
                  <Text style={[styles.label, { color: ui.textSecondary }]}>
                    {tr('Thoi gian:', 'Time:')}
                  </Text>
                  <Text style={[styles.value, { color: ui.textMuted, fontSize: 11 }]}>
                    {lastSyncResult.timestamp > 0
                      ? new Date(lastSyncResult.timestamp).toLocaleString()
                      : '-'}
                  </Text>
                </View>
                {lastSyncResult.error && (
                  <View style={styles.row}>
                    <Text style={[styles.label, { color: ui.textSecondary }]}>
                      {tr('Loi:', 'Error:')}
                    </Text>
                    <Text style={[styles.value, { color: '#ef4444', fontSize: 11 }]}>
                      {lastSyncResult.error}
                    </Text>
                  </View>
                )}
              </>
            )}

            <View style={styles.buttonRow}>
              {renderButton(
                tr('Kiem tra', 'Check'),
                'refresh',
                handleCheckFlowStatus,
                '#38bdf8',
                loadingFlow,
              )}
            </View>
          </View>,
        )}

        {/* Sync Actions Card */}
        {renderCard(
          tr('Hanh dong', 'Actions'),
          <View style={styles.section}>
            <Text style={[styles.description, { color: ui.textSecondary }]}>
              {tr(
                'Dong bo ngay: Doc du lieu HC mot lan.',
                'Immediate sync: Read HC data once.',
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
                'Force Refresh: Doc lai toan bo du lieu tu 7 ngay truoc (bo qua lastReadTime).',
                'Force Refresh: Re-read all data from last 7 days (ignore lastReadTime).',
              )}
            </Text>
            {renderButton(
              tr('Force Refresh', 'Force Refresh'),
              'restart-alt',
              handleForceRefresh,
              '#ec4899',
              loadingSync,
            )}

            <View style={[styles.divider, { backgroundColor: ui.divider }]} />

            <Text style={[styles.description, { color: ui.textSecondary }]}>
              {tr(
                'Lich dong bo: Dat lich dong bo deu (1min dev, 15min prod).',
                'Schedule sync: Set up periodic sync (1min dev, 15min prod).',
              )}
            </Text>
            {renderButton(
              tr('Lich hoa', 'Schedule'),
              'schedule',
              handleScheduleSync,
              '#22c55e',
              loadingSync,
              !bgTaskRegistered,
            )}

            <View style={[styles.divider, { backgroundColor: ui.divider }]} />

            <Text style={[styles.description, { color: ui.textSecondary }]}>
              {tr(
                'Test WorkManager: Trigger sync qua native WorkManager ngay (khong cho phep app chet).',
                'Test WorkManager: Trigger sync via native WorkManager now (allows app to be killed).',
              )}
            </Text>
            {renderButton(
              tr('Test WorkManager', 'Test WorkManager'),
              'bolt',
              handleTriggerWorkManagerNow,
              '#a855f7',
              loadingSync,
            )}

            <View style={[styles.divider, { backgroundColor: ui.divider }]} />

            {renderButton(
              tr('Huy dong bo', 'Cancel'),
              'cancel',
              handleCancelSync,
              '#ef4444',
              false,
              !bgTaskRegistered,
            )}

            <View style={[styles.divider, { backgroundColor: ui.divider }]} />

            <Text style={[styles.description, { color: ui.textSecondary }]}>
              {tr(
                'Debug: In tat ca records trong health_observations ra log.',
                'Debug: Print all health_observations records to log.',
              )}
            </Text>
            {renderButton(
              tr('Debug DB', 'Debug DB'),
              'storage',
              handleDebugPrintObservations,
              '#8b5cf6',
              loadingSync,
            )}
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
  subCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 4,
  },
  debugPermsContainer: {
    padding: 8,
    borderRadius: 8,
    marginTop: 4,
  },
  debugPermsText: {
    fontSize: 10,
    fontFamily: 'monospace',
  },
});
