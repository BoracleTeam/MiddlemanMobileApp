/**
 * BackgroundSyncService.ts
 * 
 * Service to trigger WorkManager-based background sync for data upload.
 * Uses SyncSchedulerModule (DataSyncWorker) instead of Foreground Service.
 * 
 * Usage:
 *   import { backgroundSyncService } from '@/services/BackgroundSyncService';
 *   
 *   // Trigger immediate sync
 *   await backgroundSyncService.triggerSync();
 *   
 *   // Get sync status
 *   const status = await backgroundSyncService.getStatus();
 */

import { NativeModules, Platform } from "react-native";

const { SyncSchedulerModule } = NativeModules;

export type SyncServiceStatus = {
  lastSyncTime: string | null;
  status: string;
  recordsSynced: number;
  nextRunMs: number;
};

class BackgroundSyncService {
  /**
   * Get the current sync status from WorkManager.
   */
  async getStatus(): Promise<SyncServiceStatus | null> {
    if (Platform.OS !== "android") {
      return null;
    }

    if (!SyncSchedulerModule) {
      console.warn("[BackgroundSyncService] SyncSchedulerModule not available");
      return null;
    }

    try {
      const result = await SyncSchedulerModule.getWorkManagerStatus();
      return {
        lastSyncTime: null,
        status: result.lastSyncStatus || "Unknown",
        recordsSynced: result.lastSyncCount || 0,
        nextRunMs: result.nextRunMs || 0,
      };
    } catch (error) {
      console.error("[BackgroundSyncService] Failed to get status:", error);
      return null;
    }
  }

  /**
   * Trigger an immediate sync via WorkManager.
   */
  async triggerSync(): Promise<boolean> {
    if (Platform.OS !== "android") {
      return false;
    }

    if (!SyncSchedulerModule) {
      console.warn("[BackgroundSyncService] SyncSchedulerModule not available");
      return false;
    }

    try {
      const result = await SyncSchedulerModule.triggerImmediateSync();
      console.log("[BackgroundSyncService] Immediate sync triggered:", result);
      return result;
    } catch (error) {
      console.error("[BackgroundSyncService] Failed to trigger sync:", error);
      return false;
    }
  }

  /**
   * Insert BLE payloads directly into SQLite for later sync.
   */
  async insertBlePayloads(payloadsJson: string): Promise<number> {
    if (Platform.OS !== "android") {
      return 0;
    }

    if (!SyncSchedulerModule) {
      console.warn("[BackgroundSyncService] SyncSchedulerModule not available");
      return 0;
    }

    try {
      const inserted = await SyncSchedulerModule.insertBlePayloads(payloadsJson);
      console.log("[BackgroundSyncService] Inserted BLE payloads:", inserted);
      return inserted;
    } catch (error) {
      console.error("[BackgroundSyncService] Failed to insert payloads:", error);
      return 0;
    }
  }
}

export const backgroundSyncService = new BackgroundSyncService();
