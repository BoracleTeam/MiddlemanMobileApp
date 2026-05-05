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
 * - Android: Uses WorkManager via SyncSchedulerModule
 *   - DataSyncWorker syncs data from SQLite to server
 *   - Reliable periodic work (minimum 15 min interval, 30s in dev)
 *   - Continues even if app is killed
 *   - Good for: syncing data, BLE monitoring
 * 
 * For BLE background on Android:
 * - WorkManager wakes app periodically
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

TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
  console.log('[BackgroundTaskManager] iOS BG fetch task running');
  try {
    const syncManager = await getSharedSyncManagerAsync();
    const ok = await syncManager.flushOnce({ ignoreBackoff: true });
    
    console.log('[BackgroundTaskManager] iOS BG fetch completed:', ok ? 'new data' : 'no data');
    return ok
      ? BackgroundFetch.BackgroundFetchResult.NewData
      : BackgroundFetch.BackgroundFetchResult.NoData;
  } catch (e) {
    console.warn('[BackgroundTaskManager] iOS BG fetch failed:', e);
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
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
  // Android Implementation (WorkManager via SyncSchedulerModule)
  // ─────────────────────────────────────────────────────────────────────────

  private async startAndroidWorkManager(config: SyncConfig): Promise<void> {
    console.log('[BackgroundTaskManager] Starting Android WorkManager via SyncSchedulerModule');
    
    try {
      const { NativeModules } = require('react-native');
      
      if (Platform.OS !== 'android') return;
      
      const { SyncSchedulerModule } = NativeModules;
      
      console.log('[BackgroundTaskManager] SyncSchedulerModule:', !!SyncSchedulerModule);
      
      if (!SyncSchedulerModule) {
        console.warn('[BackgroundTaskManager] SyncSchedulerModule not available - app may need rebuild');
        return;
      }
      
      // Schedule periodic sync via WorkManager (DataSyncWorker)
      // Dev: 30 seconds interval, Prod: 15 minutes interval
      await SyncSchedulerModule.schedulePeriodicSync(
        config.apiBaseUrl,
        config.authToken,
        config.userId
      );
      
      console.log('[BackgroundTaskManager] DataSyncWorker scheduled successfully');
    } catch (e) {
      console.warn('[BackgroundTaskManager] Failed to start WorkManager sync:', e);
    }
  }

  private async stopAndroidWorkManager(): Promise<void> {
    console.log('[BackgroundTaskManager] Stopping Android WorkManager via SyncSchedulerModule');
    
    try {
      const { NativeModules } = require('react-native');
      
      if (Platform.OS !== 'android') return;
      
      const { SyncSchedulerModule } = NativeModules;
      
      if (!SyncSchedulerModule) {
        console.warn('[BackgroundTaskManager] SyncSchedulerModule not available');
        return;
      }
      
      await SyncSchedulerModule.cancelPeriodicSync();
      console.log('[BackgroundTaskManager] DataSyncWorker cancelled');
    } catch (e) {
      console.warn('[BackgroundTaskManager] Failed to stop WorkManager sync:', e);
    }
  }

  private async performBackgroundSync(): Promise<void> {
    try {
      const syncManager = await getSharedSyncManagerAsync();
      const ok = await syncManager.flushOnce({ ignoreBackoff: true });
      
      if (ok) {
        this.lastSyncAt = Date.now();
        console.log('[BackgroundTaskManager] Background sync completed, records uploaded');
      }
    } catch (e) {
      console.warn('[BackgroundTaskManager] Background sync failed:', e);
    }
  }
}

// Singleton instance
export const BackgroundTaskManager = new BackgroundTaskManagerImpl();
