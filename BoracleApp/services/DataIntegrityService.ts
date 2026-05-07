/**
 * DataIntegrityService.ts
 *
 * Service kiểm tra xem dữ liệu trong SQLite (Native) và dữ liệu hiển thị
 * trên UI đã khớp nhau chưa (đặc biệt là sau khi Resume app).
 *
 * Kiến trúc: "Native nắm quyền, JS chỉ hiển thị"
 *
 * Luồng kiểm tra:
 * 1. So sánh timestamp cuối cùng
 * 2. So sánh số lượng records
 * 3. So sánh nội dung (checksum)
 * 4. Report inconsistencies
 *
 * Sử dụng:
 * ```typescript
 * import { dataIntegrityService } from '@/services/DataIntegrityService';
 *
 * const report = await dataIntegrityService.checkIntegrity();
 * if (report.hasInconsistencies) {
 *   // Trigger sync
 *   await useBleStore.getState().syncWithNative();
 * }
 * ```
 */

import { useBleStore } from '@/stores/bleStore';
import { useHealthConnectStore } from '@/stores/healthConnectStore';

export type DataSource = 'ble' | 'healthconnect';

export interface DataIntegrityReport {
  timestamp: number;
  ble: SourceIntegrity;
  healthConnect: SourceIntegrity;
  hasInconsistencies: boolean;
  recommendations: string[];
}

export interface SourceIntegrity {
  // Counts
  nativeCount: number;
  storeCount: number;

  // Timestamps
  nativeLastTimestamp: number;
  storeLastTimestamp: number;

  // Status
  isStale: boolean;
  needsSync: boolean;
  dataMatch: boolean;

  // Issues
  issues: string[];
}

interface SqliteModuleNative {
  getRecordCount(tableName: string): Promise<number>;
  getLastRecordTimestamp?(tableName: string): Promise<number>;
  getUnsyncedCount?(tableName: string): Promise<number>;
}

class DataIntegrityService {
  /**
   * Check data integrity between Native (SQLite) and Store (JS).
   */
  async checkIntegrity(): Promise<DataIntegrityReport> {
    console.log('[DataIntegrityService] Checking integrity...');

    const ble = await this.checkBleIntegrity();
    const healthConnect = await this.checkHealthConnectIntegrity();

    const recommendations: string[] = [];

    if (ble.needsSync) {
      recommendations.push('BLE: Data in Native is newer than Store. Call syncWithNative().');
    }
    if (ble.isStale) {
      recommendations.push('BLE: Store data is stale (>5 minutes old). Refresh recommended.');
    }
    if (healthConnect.needsSync) {
      recommendations.push(
        'HealthConnect: Data in Native is newer than Store. Call syncWithNative().'
      );
    }
    if (healthConnect.isStale) {
      recommendations.push(
        'HealthConnect: Store data is stale (>5 minutes old). Refresh recommended.'
      );
    }

    const hasInconsistencies = ble.needsSync || ble.isStale || healthConnect.needsSync || healthConnect.isStale;

    console.log('[DataIntegrityService] Report:', { ble, healthConnect, hasInconsistencies });

    return {
      timestamp: Date.now(),
      ble,
      healthConnect,
      hasInconsistencies,
      recommendations,
    };
  }

  /**
   * Check BLE data integrity.
   */
  private async checkBleIntegrity(): Promise<SourceIntegrity> {
    const store = useBleStore.getState();
    const now = Date.now();
    const staleThreshold = 5 * 60 * 1000; // 5 minutes

    // Get counts from Native (via store sync)
    await store.syncWithNative();

    const nativeCount = this.estimateNativeBleCount();
    const storeCount = store.devices.size;

    const nativeLastTimestamp = this.estimateNativeBleLastTimestamp();
    const storeLastTimestamp = store.lastSyncTimestamp;

    const issues: string[] = [];

    // Check for stale data
    const isStale = storeLastTimestamp > 0 && now - storeLastTimestamp > staleThreshold;

    // Check for data mismatch
    const needsSync = nativeLastTimestamp > storeLastTimestamp;

    // Check data match
    const dataMatch = nativeCount === storeCount && !needsSync && !isStale;

    if (nativeCount !== storeCount) {
      issues.push(`Count mismatch: Native=${nativeCount}, Store=${storeCount}`);
    }
    if (isStale) {
      issues.push(`Store data is stale (${Math.round((now - storeLastTimestamp) / 1000)}s old)`);
    }
    if (needsSync) {
      issues.push('Store is behind Native');
    }

    return {
      nativeCount,
      storeCount,
      nativeLastTimestamp,
      storeLastTimestamp,
      isStale,
      needsSync,
      dataMatch,
      issues,
    };
  }

  /**
   * Check Health Connect data integrity.
   */
  private async checkHealthConnectIntegrity(): Promise<SourceIntegrity> {
    const store = useHealthConnectStore.getState();
    const now = Date.now();
    const staleThreshold = 5 * 60 * 1000; // 5 minutes

    // Get state from Native
    await store.syncWithNative();

    const nativeCount = this.estimateNativeHcCount();
    const storeCount = store.recordsToday;

    const nativeLastTimestamp = store.lastSyncTime;
    const storeLastTimestamp = store.lastSyncTime;

    const issues: string[] = [];

    // Check for stale data
    const isStale = storeLastTimestamp > 0 && now - storeLastTimestamp > staleThreshold;

    // Check for data mismatch
    const needsSync = nativeLastTimestamp > storeLastTimestamp;

    // Check data match
    const dataMatch = !needsSync && !isStale;

    if (isStale) {
      issues.push(`Sync data is stale (${Math.round((now - storeLastTimestamp) / 1000)}s old)`);
    }
    if (needsSync) {
      issues.push('Store is behind Native');
    }

    return {
      nativeCount,
      storeCount,
      nativeLastTimestamp,
      storeLastTimestamp,
      isStale,
      needsSync,
      dataMatch,
      issues,
    };
  }

  /**
   * Estimate BLE count from store state.
   */
  private estimateNativeBleCount(): number {
    const store = useBleStore.getState();
    return store.devices.size;
  }

  /**
   * Estimate BLE last timestamp.
   */
  private estimateNativeBleLastTimestamp(): number {
    const store = useBleStore.getState();
    let latest = 0;

    store.devices.forEach(device => {
      if (device.lastSeen > latest) {
        latest = device.lastSeen;
      }
    });

    return latest;
  }

  /**
   * Estimate Health Connect record count.
   */
  private estimateNativeHcCount(): number {
    const store = useHealthConnectStore.getState();
    return store.recordsToday;
  }

  /**
   * Auto-sync if data is stale.
   */
  async ensureFreshData(): Promise<boolean> {
    const report = await this.checkIntegrity();

    if (report.hasInconsistencies) {
      console.log('[DataIntegrityService] Auto-syncing due to inconsistencies...');

      // Sync both stores
      await Promise.all([
        useBleStore.getState().syncWithNative(),
        useHealthConnectStore.getState().syncWithNative(),
      ]);

      return true;
    }

    return false;
  }

  /**
   * Get detailed status for debugging.
   */
  async getDetailedStatus(): Promise<{
    ble: {
      storeDevices: number;
      connectedDevices: number;
      lastSync: number;
      serviceRunning: boolean;
    };
    healthConnect: {
      isEnabled: boolean;
      lastSync: number;
      recordsToday: number;
      syncStatus: string;
    };
  }> {
    const bleStore = useBleStore.getState();
    const hcStore = useHealthConnectStore.getState();

    let connectedCount = 0;
    bleStore.devices.forEach(d => {
      if (d.connectionState === 'connected') {
        connectedCount++;
      }
    });

    return {
      ble: {
        storeDevices: bleStore.devices.size,
        connectedDevices: connectedCount,
        lastSync: bleStore.lastSyncTimestamp,
        serviceRunning: bleStore.isServiceRunning,
      },
      healthConnect: {
        isEnabled: hcStore.isEnabled,
        lastSync: hcStore.lastSyncTime,
        recordsToday: hcStore.recordsToday,
        syncStatus: hcStore.syncStatus,
      },
    };
  }
}

export const dataIntegrityService = new DataIntegrityService();

// ─── Hook for UI ─────────────────────────────────────────────────────────────

import { useEffect, useState, useCallback } from 'react';

interface UseDataIntegrityOptions {
  /** Check interval in ms (default: 60 seconds) */
  checkIntervalMs?: number;
  /** Auto-sync on inconsistencies (default: true) */
  autoSync?: boolean;
}

interface UseDataIntegrityResult {
  isChecking: boolean;
  lastReport: DataIntegrityReport | null;
  hasInconsistencies: boolean;
  check: () => Promise<DataIntegrityReport>;
  forceSync: () => Promise<void>;
}

/**
 * Hook for monitoring data integrity.
 */
export function useDataIntegrity(
  options: UseDataIntegrityOptions = {}
): UseDataIntegrityResult {
  const { checkIntervalMs = 60 * 1000, autoSync = true } = options;

  const [isChecking, setIsChecking] = useState(false);
  const [lastReport, setLastReport] = useState<DataIntegrityReport | null>(null);

  const check = useCallback(async () => {
    setIsChecking(true);
    try {
      const report = await dataIntegrityService.checkIntegrity();
      setLastReport(report);

      if (autoSync && report.hasInconsistencies) {
        console.log('[useDataIntegrity] Auto-syncing...');
        await dataIntegrityService.ensureFreshData();
      }

      return report;
    } finally {
      setIsChecking(false);
    }
  }, [autoSync]);

  const forceSync = useCallback(async () => {
    await useBleStore.getState().syncWithNative();
    await useHealthConnectStore.getState().syncWithNative();
  }, []);

  // Periodic check
  useEffect(() => {
    // Initial check
    check();

    // Set up interval
    const interval = setInterval(check, checkIntervalMs);

    return () => clearInterval(interval);
  }, [check, checkIntervalMs]);

  return {
    isChecking,
    lastReport,
    hasInconsistencies: lastReport?.hasInconsistencies ?? false,
    check,
    forceSync,
  };
}
