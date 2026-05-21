/**
 * BackgroundTaskManager.ts
 * Stub version - no native dependencies
 */
import { Platform } from 'react-native';
import * as BackgroundFetch from 'expo-background-fetch';
import * as TaskManager from 'expo-task-manager';

export const BACKGROUND_SYNC_TASK = 'boracle-background-sync';
export const BLE_BACKGROUND_TASK = 'boracle-ble-background';

export type SyncConfig = {
  apiBaseUrl: string;
  authToken: string;
  userId: string;
};

export type BackgroundTaskStatus = {
  platform: string;
  syncTaskRegistered: boolean;
  bleTaskRegistered: boolean;
  lastSyncAt: number | null;
  permissions: null;
};

export async function unifiedBackgroundSyncHandler(): Promise<BackgroundFetch.BackgroundFetchResult> {
  return BackgroundFetch.BackgroundFetchResult.NoData;
}

export async function startPeriodicSync(_config: SyncConfig): Promise<void> {
  console.log('[BackgroundTaskManager] Stub - sync disabled');
}

export async function stopPeriodicSync(): Promise<void> {
  console.log('[BackgroundTaskManager] Stub - sync disabled');
}

export async function registerBackgroundTasks(): Promise<void> {
  console.log('[BackgroundTaskManager] Stub - tasks disabled');
}

export async function getBackgroundTaskStatus(): Promise<BackgroundTaskStatus> {
  return {
    platform: Platform.OS,
    syncTaskRegistered: false,
    bleTaskRegistered: false,
    lastSyncAt: null,
    permissions: null,
  };
}

// Alias for compatibility
export const BackgroundTaskManager = {
  async getStatus(): Promise<BackgroundTaskStatus> {
    return getBackgroundTaskStatus();
  },
  async syncNow(): Promise<boolean> {
    return false;
  },
};

// ─── Manual Sync ────────────────────────────────────────────────────────────────

export type ManualSyncResult = {
  success: boolean;
  recordsCount: number;
  insertedCount: number;
  timestamp: number;
  error?: string;
};

export async function performManualSync(): Promise<ManualSyncResult> {
  console.log('[BackgroundTaskManager] performManualSync called');
  try {
    const { HCSyncBridge } = await import('@/domains/healthconnect/native/HCSyncBridge');

    console.log('[BackgroundTaskManager] Syncing Health Connect...');
    const result = await HCSyncBridge.readAndStore();

    console.log('[BackgroundTaskManager] Sync result:', result);

    return {
      success: !result.error,
      recordsCount: result.recordCount,
      insertedCount: result.recordCount,
      timestamp: Date.now(),
      error: result.error,
    };
  } catch (err) {
    console.error('[BackgroundTaskManager] performManualSync failed:', err);
    return { success: false, recordsCount: 0, insertedCount: 0, timestamp: Date.now(), error: String(err) };
  }
}
