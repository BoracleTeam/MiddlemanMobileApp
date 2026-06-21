import { Platform } from 'react-native';

export type BackgroundTaskStatus = {
  platform: string;
  syncTaskRegistered: boolean;
  bleTaskRegistered: boolean;
  lastSyncAt: number | null;
  permissions: null;
};

export const BackgroundTaskManager = {
  async getStatus(): Promise<BackgroundTaskStatus> {
    return {
      platform: Platform.OS,
      syncTaskRegistered: false,
      bleTaskRegistered: false,
      lastSyncAt: null,
      permissions: null,
    };
  },
  async syncNow(): Promise<boolean> {
    return false;
  },
};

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
