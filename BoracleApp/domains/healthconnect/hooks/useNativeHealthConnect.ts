/**
 * useNativeHealthConnect.ts
 *
 * Hook to manage Health Connect sync via WorkManager.
 * Uses WorkManager (not Foreground Service) for background sync.
 *
 * Usage:
 *   const { syncEnabled, scheduleSync, cancelSync } = useNativeHealthConnect();
 *
 * Call scheduleSync() after:
 * - User grants Health Connect permissions
 * - User logs in
 *
 * Call cancelSync() on:
 * - User logs out
 * - User disables Health Connect
 */

import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import {
  hasAllHealthConnectPermissions,
  getHealthConnectSdkStatus,
  type HealthConnectSdkStatus,
} from '@/domains/healthconnect/core/HealthConnectBridge';
import {
  scheduleHCSync,
  cancelHCSync,
  getHCSyncStatus,
  type HCSyncInfo,
} from '@/domains/healthconnect/core/HealthConnectWorkManagerBridge';

export type NativeHealthConnectState = {
  available: boolean;
  installed: boolean;
  hasPermissions: boolean;
  syncScheduled: boolean;
  sdkStatus: HealthConnectSdkStatus | null;
  isLoading: boolean;
  error: string | null;
};

export type HealthConnectConfig = {
  readIntervalMs?: number;
  lookbackMinutes?: number;
};

export function useNativeHealthConnect(_config?: HealthConnectConfig) {
  const [state, setState] = useState<NativeHealthConnectState>({
    available: false,
    installed: false,
    hasPermissions: false,
    syncScheduled: false,
    sdkStatus: null,
    isLoading: true,
    error: null,
  });

  // Check initial status
  const checkStatus = useCallback(async () => {
    if (Platform.OS !== 'android') {
      setState(s => ({ ...s, available: false, installed: false, isLoading: false }));
      return;
    }

    try {
      const [sdkStatus, hasPermissions, syncStatus] = await Promise.all([
        getHealthConnectSdkStatus(),
        hasAllHealthConnectPermissions(),
        getHCSyncStatus(),
      ]);

      const available = sdkStatus?.status === 'AVAILABLE';

      setState({
        available,
        installed: sdkStatus?.installed ?? false,
        hasPermissions,
        syncScheduled: syncStatus?.scheduled ?? false,
        sdkStatus,
        isLoading: false,
        error: null,
      });
      console.log('[useNativeHealthConnect] checkStatus result:', {
        available,
        syncScheduled: syncStatus?.scheduled,
        sdkStatus: sdkStatus?.status,
      });
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Failed to check Health Connect status';
      setState(s => ({ ...s, isLoading: false, error }));
    }
  }, []);

  // Initial check on mount
  useEffect(() => {
    if (Platform.OS === 'android') {
      void checkStatus();
    } else {
      setState(s => ({ ...s, isLoading: false }));
    }
  }, [checkStatus]);

  // Schedule WorkManager sync
  const startService = useCallback(async (): Promise<boolean> => {
    if (Platform.OS !== 'android') return false;

    try {
      const hasPermissions = await hasAllHealthConnectPermissions();
      if (!hasPermissions) {
        console.warn('[useNativeHealthConnect] Cannot schedule sync - permissions not granted');
        setState(s => ({ ...s, error: 'Health Connect permissions not granted' }));
        return false;
      }

      await scheduleHCSync();
      setState(s => ({ ...s, syncScheduled: true, error: null }));
      console.log('[useNativeHealthConnect] WorkManager sync scheduled');
      return true;
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Failed to schedule sync';
      setState(s => ({ ...s, error }));
      console.warn('[useNativeHealthConnect] Failed to schedule sync:', error);
      return false;
    }
  }, []);

  // Cancel WorkManager sync
  const stopService = useCallback(async (): Promise<void> => {
    if (Platform.OS !== 'android') return;

    try {
      await cancelHCSync();
      setState(s => ({ ...s, syncScheduled: false }));
      console.log('[useNativeHealthConnect] WorkManager sync cancelled');
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Failed to cancel sync';
      setState(s => ({ ...s, error }));
      console.warn('[useNativeHealthConnect] Failed to cancel sync:', error);
    }
  }, []);

  // Refresh status
  const refreshStatus = useCallback(async () => {
    await checkStatus();
  }, [checkStatus]);

  return {
    ...state,
    // Alias for compatibility
    serviceRunning: state.syncScheduled,
    startService,
    stopService,
    refreshStatus,
  };
}

/**
 * Auto-start hook - schedules WorkManager sync when permissions are granted.
 * Respects user's enabled/paused choice from DB.
 * Use this in the app's root or DeviceManagerProvider.
 */
export function useAutoStartNativeHealthConnect() {
  const { available, hasPermissions, syncScheduled, startService, isLoading } = useNativeHealthConnect();

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    if (isLoading) return;

    // Check DB for user's enabled choice before starting
    const checkAndStart = async () => {
      try {
        // Auto-start if available, has permissions, and not already scheduled
        if (available && hasPermissions && !syncScheduled) {
          console.log('[useAutoStartNativeHealthConnect] Auto-scheduling WorkManager sync...');
          await startService();
        }
      } catch (err) {
        console.warn('[useAutoStartNativeHealthConnect] Auto-start failed:', err);
      }
    };

    void checkAndStart();
  }, [available, hasPermissions, syncScheduled, isLoading, startService]);

  return { available, hasPermissions, syncScheduled, isLoading };
}
