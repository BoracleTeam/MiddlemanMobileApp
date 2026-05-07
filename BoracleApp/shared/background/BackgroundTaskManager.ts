/**
 * BackgroundTaskManager.ts
 * 
 * Unified background task management for both iOS and Android.
 * 
 * Architecture:
 * - iOS: Uses expo-background-fetch (BGTaskScheduler internally)
 *   - Wakes app periodically (OS decides interval, typically 15-30 min)
 *   - Runs for limited time (~30s max)
 *   - Good for: syncing pending data to backend
 * 
 * - Android: Uses expo-background-fetch (Expo wrapper around WorkManager)
 *   - DataSyncWorker syncs data from SQLite to server
 *   - Reliable periodic work (minimum 15 min interval, 1 min in dev)
 *   - Continues even if app is killed
 *   - Good for: syncing data, BLE monitoring
 * 
 * For BLE background on Android:
 * - Background task wakes app periodically
 * - App checks for BLE devices and collects data
 * - Foreground service keeps BLE alive while app is active
 * 
 * Usage:
 *   import { BackgroundTaskManager } from '@/shared/background/BackgroundTaskManager';
 *   import { checkBackgroundPermissions } from '@/shared/background/BackgroundPermissions';
 *   
 *   // Check permissions first
 *   const perms = await checkBackgroundPermissions();
 *   if (!perms.canStartBackgroundService) {
 *     // Show permission guidance
 *     return;
 *   }
 *   
 *   // Start after login
 *   await BackgroundTaskManager.startPeriodicSync(config);
 *   
 *   // Stop on logout
 *   await BackgroundTaskManager.stopPeriodicSync();
 */

import { Platform } from 'react-native';
import * as BackgroundFetch from 'expo-background-fetch';
import * as TaskManager from 'expo-task-manager';

import { getSharedSyncManagerAsync } from '@/shared/storage/syncRuntime';
import {
  checkBackgroundPermissions,
  type PermissionCheckResult
} from './BackgroundPermissions';
import { DEV_BACKGROUND_SYNC_INTERVAL_MS } from '@/shared/config/DevConfig';

export const BACKGROUND_SYNC_TASK = 'boracle-background-sync';
export const BLE_BACKGROUND_TASK = 'boracle-ble-background';

// Dev mode interval
const IS_DEV = process.env.EXPO_PUBLIC_IS_DEV === 'true';
const BG_INTERVAL_SECONDS = IS_DEV ? 1 * 60 : 15 * 60; // 1 min dev, 15 min prod

// ─────────────────────────────────────────────────────────────────────────────
// Type Definitions
// ─────────────────────────────────────────────────────────────────────────────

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
  permissions: PermissionCheckResult | null;
};

/**
 * Unified Background Sync Task Handler
 *
 * This task runs on BOTH iOS and Android:
 *
 * ═══════════════════════════════════════════════════════════════
 * BƯỚC 1: Thu thập data (platform-specific)
 *   - iOS:   HealthKit → SQLite
 *   - Android: Health Connect → SQLite
 * ═══════════════════════════════════════════════════════════════
 *
 * ═══════════════════════════════════════════════════════════════
 * BƯỚC 2: Upload TẤT CẢ pending → Server
 *   - Không phân biệt nguồn (HealthKit + HealthConnect + BLE)
 *   - Nếu không có pending → return NoData ngay
 * ═══════════════════════════════════════════════════════════════
 */
export async function unifiedBackgroundSyncHandler(): Promise<BackgroundFetch.BackgroundFetchResult> {
  console.log('[UnifiedSync] Starting background sync...');
  const startTime = Date.now();

  try {
    // ═══════════════════════════════════════════════════════════════
    // BƯỚC 1: Thu thập data theo platform
    // ═══════════════════════════════════════════════════════════════

    if (Platform.OS === 'android') {
      // Android: Health Connect → SQLite
      await collectHealthConnectData();
    } else if (Platform.OS === 'ios') {
      // iOS: HealthKit → SQLite (use foreground sync via HKHealthStore observers)
      // Note: HealthKit background delivery requires HealthKit framework
      console.log('[UnifiedSync] iOS - HealthKit data collected via foreground observers');
    }

    // ═══════════════════════════════════════════════════════════════
    // BƯỚC 2: Upload TẤT CẢ pending → Server
    // ═══════════════════════════════════════════════════════════════

    console.log('[UnifiedSync] Checking for pending records to upload...');

    const syncManager = await getSharedSyncManagerAsync();
    const synced = await syncManager.flushOnce({ ignoreBackoff: true });

    const elapsed = Date.now() - startTime;

    if (synced) {
      console.log(`[UnifiedSync] ✅ Synced in ${elapsed}ms`);
      return BackgroundFetch.BackgroundFetchResult.NewData;
    } else {
      console.log(`[UnifiedSync] ⏭️ No pending records (elapsed: ${elapsed}ms)`);
      return BackgroundFetch.BackgroundFetchResult.NoData;
    }

  } catch (error) {
    console.error('[UnifiedSync] Background sync failed:', error);
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
}

/**
 * Collect Health Connect data on Android
 */
async function collectHealthConnectData(): Promise<void> {
  if (Platform.OS !== 'android') return;

  try {
    // Check user preference first - skip if disabled by user
    const { getHealthConnectEnabled } = await import('@/shared/preferences/AppPreferencesStore');
    const isEnabled = await getHealthConnectEnabled();
    if (!isEnabled) {
      console.log('[UnifiedSync] Health Connect sync disabled by user preference, skipping');
      return;
    }

    // Dynamic import to avoid issues on iOS
    const { initialize, getGrantedPermissions, readRecords } = await import('react-native-health-connect');
    const { getSdkStatus, SdkAvailabilityStatus } = await import('react-native-health-connect');

    // Check availability
    const status = await getSdkStatus();
    if (status !== SdkAvailabilityStatus.SDK_AVAILABLE) {
      console.log('[UnifiedSync] Health Connect not available:', status);
      return;
    }

    // Initialize
    await initialize();

    // Check permissions
    const granted = await getGrantedPermissions();
    if (granted.length === 0) {
      console.log('[UnifiedSync] No Health Connect permissions');
      return;
    }

    // Import adapter and store
    const { UniversalHealthConnectAdapter } = await import('@/domains/healthconnect/adapters/UniversalHealthConnectAdapter');
    const { sqlitePayloadStore } = await import('@/shared/storage/SqlitePayloadStore');
    const { getAuthCredentials } = await import('@/services/tokenManager');

    // Initialize SQLite
    await sqlitePayloadStore.init();

    // Get userId
    const credentials = await getAuthCredentials();
    const userId = credentials?.userId?.trim() ?? null;
    if (userId) {
      sqlitePayloadStore.setCurrentUserId(userId);
    }

    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;

    const recordTypes = [
      'Steps',
      'ActiveCaloriesBurned',
      'HeartRate',
      'SleepSession',
      'BodyTemperature',
      'BloodPressure',
      'BloodGlucose',
      'OxygenSaturation',
      'Height',
      'Weight',
    ] as const;

    const allMetrics: any[] = [];

    for (const recordType of recordTypes) {
      try {
        const data = await readRecords(recordType, {
          timeRangeFilter: {
            operator: 'between',
            startTime: new Date(dayAgo).toISOString(),
            endTime: new Date(now).toISOString(),
          },
        });

        const records = data.records ?? data ?? [];

        for (const record of records) {
          const metric = mapHCRecordToMetric(recordType, record);
          if (metric && metric.value > 0) {
            allMetrics.push(metric);
          }
        }
      } catch (_) {
        // Skip failed record types
      }
    }

    // Insert to SQLite
    if (allMetrics.length > 0) {
      const payloads = allMetrics.map(m => UniversalHealthConnectAdapter.mapMetric(m));
      await sqlitePayloadStore.batchInsert(payloads, {
        skipContractValidation: true,
        userId: userId ?? undefined,
      });
      console.log(`[UnifiedSync] Inserted ${allMetrics.length} Health Connect records to SQLite`);
    }

  } catch (error) {
    console.error('[UnifiedSync] Health Connect collection failed:', error);
  }
}

/**
 * Map Health Connect record to generic metric format
 */
function mapHCRecordToMetric(recordType: string, record: any): any | null {
  const timestamp = new Date(record.endTime ?? record.startTime ?? record.time ?? Date.now()).getTime();

  const typeMap: Record<string, string> = {
    Steps: 'STEPS',
    ActiveCaloriesBurned: 'ACTIVE_CALORIES',
    HeartRate: 'HEART_RATE',
    SleepSession: 'SLEEP',
    BodyTemperature: 'BODY_TEMPERATURE',
    BloodPressure: 'BLOOD_PRESSURE',
    BloodGlucose: 'BLOOD_GLUCOSE',
    OxygenSaturation: 'SPO2',
    Height: 'HEIGHT',
    Weight: 'WEIGHT',
  };

  const metricType = typeMap[recordType];
  if (!metricType) return null;

  switch (metricType) {
    case 'STEPS':
      return { type: 'STEPS', value: Math.round(record.count ?? 0), unit: 'steps', timestamp, source: 'Health Connect' };
    case 'ACTIVE_CALORIES':
      return { type: 'ACTIVE_CALORIES', value: record.energy?.inKilocalories ?? 0, unit: 'kcal', timestamp, source: 'Health Connect' };
    case 'HEART_RATE':
      return { type: 'HEART_RATE', value: record.samples?.[0]?.beatsPerMinute ?? record.heartRate ?? 0, unit: 'bpm', timestamp, source: 'Health Connect' };
    case 'SLEEP':
      return { type: 'SLEEP', value: Math.round((new Date(record.endTime).getTime() - new Date(record.startTime).getTime()) / 60000), unit: 'minutes', timestamp, source: 'Health Connect' };
    case 'SPO2':
      return { type: 'SPO2', value: record.saturationPercentage ?? 0, unit: '%', timestamp, source: 'Health Connect' };
    case 'BLOOD_PRESSURE':
      return { type: 'BLOOD_PRESSURE', value: record.systolic?.inMillimetersOfMercury ?? 0, unit: 'mmHg', timestamp, source: 'Health Connect' };
    case 'BLOOD_GLUCOSE':
      return { type: 'BLOOD_GLUCOSE', value: record.level?.inMillimolesPerLiter ?? 0, unit: 'mmol/L', timestamp, source: 'Health Connect' };
    case 'BODY_TEMPERATURE':
      return { type: 'BODY_TEMPERATURE', value: record.temperature?.inDegreesCelsius ?? 0, unit: '°C', timestamp, source: 'Health Connect' };
    case 'HEIGHT':
      return { type: 'HEIGHT', value: record.height?.inMeters ?? 0, unit: 'm', timestamp, source: 'Health Connect' };
    case 'WEIGHT':
      return { type: 'WEIGHT', value: record.weight?.inKilograms ?? 0, unit: 'kg', timestamp, source: 'Health Connect' };
    default:
      return null;
  }
}

// Register the unified background task
TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
  return unifiedBackgroundSyncHandler();
});

// ─────────────────────────────────────────────────────────────────────────────
// BackgroundTaskManager - Platform agnostic API
// ─────────────────────────────────────────────────────────────────────────────

class BackgroundTaskManagerImpl {
  private syncConfig: SyncConfig | null = null;
  private lastSyncAt: number | null = null;

  /**
   * Start periodic background sync on both platforms.
   * Call after user logs in.
   * 
   * Note: On Android, permissions are checked before starting.
   */
  async startPeriodicSync(config: SyncConfig): Promise<{ success: boolean; error?: string }> {
    this.syncConfig = config;
    
    // Check permissions first
    const perms = await checkBackgroundPermissions();
    
    if (!perms.canStartBackgroundSync && Platform.OS === 'android') {
      console.warn('[BackgroundTaskManager] Permissions not granted:', perms.missingPermissions);
      return { 
        success: false, 
        error: `Missing permissions: ${perms.missingPermissions.join(', ')}` 
      };
    }
    
    if (Platform.OS === 'ios') {
      await this.startIosBackgroundFetch();
    } else if (Platform.OS === 'android') {
      await this.startAndroidWorkManager(config);
    }
    
    console.log('[BackgroundTaskManager] Started periodic sync');
    return { success: true };
  }

  /**
   * Stop all background tasks.
   * Call on logout.
   */
  async stopPeriodicSync(): Promise<void> {
    if (Platform.OS === 'ios') {
      await this.stopIosBackgroundFetch();
    } else if (Platform.OS === 'android') {
      await this.stopAndroidWorkManager();
    }
    
    this.syncConfig = null;
    console.log('[BackgroundTaskManager] Stopped periodic sync');
  }

  /**
   * Check current background task status.
   */
  async getStatus(): Promise<BackgroundTaskStatus> {
    let syncTaskRegistered = false;
    let permissionResult: PermissionCheckResult | null = null;
    
    if (Platform.OS === 'ios') {
      try {
        syncTaskRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
      } catch {
        syncTaskRegistered = false;
      }
    }
    
    // Check permissions
    try {
      permissionResult = await checkBackgroundPermissions();
    } catch {
      // Ignore permission check errors
    }
    
    return {
      platform: Platform.OS,
      syncTaskRegistered,
      bleTaskRegistered: false, // Android only feature
      lastSyncAt: this.lastSyncAt,
      permissions: permissionResult,
    };
  }
  
  /**
   * Check and verify all required permissions.
   * Call this before starting background services.
   */
  async checkPermissions(): Promise<PermissionCheckResult> {
    const result = await checkBackgroundPermissions();
    console.log('[BackgroundTaskManager] Permission check:', result);
    return result;
  }

  /**
   * Trigger an immediate sync (e.g., when app comes to foreground).
   */
  async syncNow(): Promise<boolean> {
    try {
      const syncManager = await getSharedSyncManagerAsync();
      const ok = await syncManager.flushOnce({ ignoreBackoff: true });
      if (ok) {
        this.lastSyncAt = Date.now();
      }
      return ok;
    } catch (e) {
      console.warn('[BackgroundTaskManager] Immediate sync failed:', e);
      return false;
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // iOS Implementation
  // ─────────────────────────────────────────────────────────────────────────

  private async startIosBackgroundFetch(): Promise<void> {
    try {
      const status = await BackgroundFetch.getStatusAsync();

      if (
        status === BackgroundFetch.BackgroundFetchStatus.Restricted ||
        status === BackgroundFetch.BackgroundFetchStatus.Denied
      ) {
        console.warn('[BackgroundTaskManager] iOS background fetch is disabled');
        return;
      }

      await BackgroundFetch.registerTaskAsync(BACKGROUND_SYNC_TASK, {
        minimumInterval: DEV_BACKGROUND_SYNC_INTERVAL_MS / 1000, // Convert ms to seconds
        stopOnTerminate: false,
        startOnBoot: false,
      });

      console.log('[BackgroundTaskManager] iOS background fetch registered with interval:', DEV_BACKGROUND_SYNC_INTERVAL_MS, 'ms');
    } catch (e) {
      console.warn('[BackgroundTaskManager] iOS background fetch registration failed:', e);
    }
  }

  private async stopIosBackgroundFetch(): Promise<void> {
    try {
      const registered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
      if (registered) {
        await BackgroundFetch.unregisterTaskAsync(BACKGROUND_SYNC_TASK);
        console.log('[BackgroundTaskManager] iOS background fetch unregistered');
      }
    } catch (e) {
      console.warn('[BackgroundTaskManager] iOS background fetch unregister failed:', e);
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Android Implementation (Expo Background Fetch / WorkManager)
  // ─────────────────────────────────────────────────────────────────────────

  private async startAndroidWorkManager(config: SyncConfig): Promise<void> {
    console.log('[BackgroundTaskManager] Starting Android background sync via Expo Background Fetch');
    
    this.syncConfig = config;
    
    try {
      // Check if task is already defined
      const isDefined = TaskManager.isTaskDefined(BACKGROUND_SYNC_TASK);
      if (!isDefined) {
        // Define the task
        TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
          console.log('[BackgroundTaskManager] Android BG sync task running');
          try {
            const syncManager = await getSharedSyncManagerAsync();
            const ok = await syncManager.flushOnce({ ignoreBackoff: true });
            this.lastSyncAt = ok ? Date.now() : this.lastSyncAt;
            
            console.log('[BackgroundTaskManager] Android BG sync completed:', ok ? 'new data' : 'no data');
            return ok
              ? BackgroundFetch.BackgroundFetchResult.NewData
              : BackgroundFetch.BackgroundFetchResult.NoData;
          } catch (e) {
            console.warn('[BackgroundTaskManager] Android BG sync failed:', e);
            return BackgroundFetch.BackgroundFetchResult.Failed;
          }
        });
      }

      // Register the task
      const status = await BackgroundFetch.getStatusAsync();
      if (status === BackgroundFetch.BackgroundFetchStatus.Available) {
        await BackgroundFetch.registerTaskAsync(BACKGROUND_SYNC_TASK, {
          minimumInterval: BG_INTERVAL_SECONDS,
          stopOnTerminate: false,
          startOnBoot: true,
          enableHeadless: true,
        });
        console.log(`[BackgroundTaskManager] Android BG sync registered with interval: ${BG_INTERVAL_SECONDS}s`);
      } else {
        console.warn('[BackgroundTaskManager] Background fetch not available on Android');
      }
    } catch (e) {
      console.warn('[BackgroundTaskManager] Failed to start Android background sync:', e);
    }
  }

  private async stopAndroidWorkManager(): Promise<void> {
    console.log('[BackgroundTaskManager] Stopping Android background sync');
    
    try {
      const registered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
      if (registered) {
        await BackgroundFetch.unregisterTaskAsync(BACKGROUND_SYNC_TASK);
        console.log('[BackgroundTaskManager] Android background sync cancelled');
      }
    } catch (e) {
      console.warn('[BackgroundTaskManager] Failed to stop Android background sync:', e);
    }
  }
}

// Singleton instance
export const BackgroundTaskManager = new BackgroundTaskManagerImpl();

// ─────────────────────────────────────────────────────────────────────────────
// Utility exports for debugging and health-connect-debug.tsx
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Register background task (called from _layout.tsx)
 * Simplified API for Android - uses native WorkManager via BackgroundSyncModule
 */
export async function registerBackgroundTask(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    // iOS uses safeRegisterBackgroundSyncTask in _layout.tsx
    return false;
  }

  try {
    const { scheduleBackgroundSync } = await import('@/domains/healthconnect/core/UnifiedSyncBridge');
    const result = await scheduleBackgroundSync();
    console.log('[BackgroundTaskManager] Background task registered:', result);
    return result;
  } catch (error) {
    console.warn('[BackgroundTaskManager] Failed to register background task:', error);
    return false;
  }
}

/**
 * Unregister background task (called from _layout.tsx)
 * Simplified API for Android - cancels native WorkManager
 */
export async function unregisterBackgroundTask(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }

  try {
    const { cancelBackgroundSync } = await import('@/domains/healthconnect/core/UnifiedSyncBridge');
    const result = await cancelBackgroundSync();
    console.log('[BackgroundTaskManager] Background task unregistered:', result);
    return result;
  } catch (error) {
    console.warn('[BackgroundTaskManager] Failed to unregister background task:', error);
    return false;
  }
}

export type UnifiedSyncResult = {
  success: boolean;
  recordsCount: number;
  insertedCount: number;
  error?: string;
  timestamp: number;
};

let lastSyncResult: UnifiedSyncResult | null = null;

/**
 * Get last sync result (for debugging)
 */
export function getLastSyncResult(): UnifiedSyncResult | null {
  return lastSyncResult;
}

/**
 * Check if background fetch is available
 */
export async function isBackgroundFetchAvailable(): Promise<boolean> {
  try {
    const status = await BackgroundFetch.getStatusAsync();
    return status === BackgroundFetch.BackgroundFetchStatus.Available;
  } catch {
    return false;
  }
}

/**
 * Check if the background task is actually registered
 */
export async function isBackgroundTaskRegistered(): Promise<boolean> {
  try {
    return await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
  } catch {
    return false;
  }
}

/**
 * Get native WorkManager sync status (Android only)
 */
export async function getNativeSyncStatus(): Promise<{
  scheduled: boolean;
  state: string;
  runAttemptCount?: number;
}> {
  if (Platform.OS !== 'android') {
    return { scheduled: false, state: 'NOT_ANDROID' };
  }

  try {
    const { getSyncStatus } = await import('@/domains/healthconnect/core/UnifiedSyncBridge');
    const status = await getSyncStatus();
    return {
      scheduled: status.scheduled,
      state: status.state,
      runAttemptCount: status.runAttemptCount,
    };
  } catch (error) {
    console.warn('[BackgroundTaskManager] Failed to get native sync status:', error);
    return { scheduled: false, state: 'ERROR' };
  }
}

/**
 * Request necessary permissions for background fetch (Android)
 */
export async function requestBackgroundPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;

  try {
    const status = await BackgroundFetch.getStatusAsync();
    return status === BackgroundFetch.BackgroundFetchStatus.Available;
  } catch (error) {
    console.warn('[BackgroundTaskManager] Permission request failed:', error);
    return false;
  }
}

/**
 * Perform sync manually (for manual trigger from UI)
 */
export async function performManualSync(): Promise<UnifiedSyncResult> {
  console.log('[BackgroundTaskManager] Performing manual sync...');
  const startTime = Date.now();

  try {
    const result = await unifiedBackgroundSyncHandler();

    lastSyncResult = {
      success: result !== BackgroundFetch.BackgroundFetchResult.Failed,
      recordsCount: 0,
      insertedCount: 0,
      timestamp: Date.now(),
    };

    console.log(`[BackgroundTaskManager] Manual sync completed in ${Date.now() - startTime}ms`);
    return lastSyncResult;
  } catch (error) {
    console.error('[BackgroundTaskManager] Manual sync failed:', error);
    lastSyncResult = {
      success: false,
      recordsCount: 0,
      insertedCount: 0,
      error: String(error),
      timestamp: Date.now(),
    };
    return lastSyncResult;
  }
}
