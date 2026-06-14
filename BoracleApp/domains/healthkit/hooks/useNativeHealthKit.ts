/**
 * useNativeHealthKit.ts
 *
 * Hook to manage HealthKit sync on iOS.
 * Mirrors the interface of useNativeHealthConnect for consistent UI consumption.
 */

import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import {
  useHealthkitAuthorization,
  AuthorizationStatus,
} from '@kingstinct/react-native-healthkit';
import { QUANTITY_TYPES } from '@/domains/healthkit/adapters/UniversalHealthKitAdapter';
import { HealthKitManagerService } from '@/domains/healthkit/core/HealthKitManagerService';
import { useHealthKitEdgeStream } from '@/domains/healthkit/hooks/useHealthKitEdgeStream';

export type NativeHealthKitState = {
  available: boolean;
  hasPermissions: boolean;
  enabled: boolean;
  isLoading: boolean;
  error: string | null;
};

export function useNativeHealthKit() {
  const hkStream = useHealthKitEdgeStream();

  const [state, setState] = useState<NativeHealthKitState>({
    available: Platform.OS === 'ios',
    hasPermissions: false,
    enabled: false,
    isLoading: true,
    error: null,
  });

  // Sync isAuthorized from the stream hook
  useEffect(() => {
    setState(s => ({ ...s, hasPermissions: hkStream.isAuthorized, isLoading: false }));
  }, [hkStream.isAuthorized]);

  // Grant permission via the stream hook
  const grantPermission = useCallback(async (): Promise<boolean> => {
    try {
      await hkStream.grantPermission();
      return true;
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Failed to grant HealthKit permissions';
      setState(s => ({ ...s, error }));
      return false;
    }
  }, [hkStream]);

  // Manual sync trigger
  const sync = useCallback(async () => {
    await hkStream.fetchLatestData(false);
  }, [hkStream]);

  // Toggle enabled state (mirrors HC pattern)
  const toggleEnabled = useCallback(async (enabled: boolean) => {
    setState(s => ({ ...s, enabled }));
  }, []);

  // Check current authorization status
  const checkStatus = useCallback(async () => {
    if (Platform.OS !== 'ios') {
      setState(s => ({ ...s, available: false, isLoading: false }));
      return;
    }
    try {
      const hkService = new HealthKitManagerService();
      const authorized = await hkService.getAuthorizationStatus();
      setState(s => ({ ...s, hasPermissions: authorized, isLoading: false }));
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Failed to check HealthKit status';
      setState(s => ({ ...s, isLoading: false, error }));
    }
  }, []);

  return {
    ...state,
    grantPermission,
    sync,
    toggleEnabled,
    refreshStatus: checkStatus,
  };
}
