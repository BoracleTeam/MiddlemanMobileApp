/**
 * CanonicalSyncService.ts
 *
 * Reconcile flow: app-sync-refactor.md §4.3
 *
 * Mental model:
 *   App local resolution = "good enough" cho offline UX (LOCAL_PENDING)
 *   Server /canonical/sync = source of truth (SERVER_CONFIRMED)
 *
 * Khi nào gọi:
 *   - App foreground sau khi mất kết nối
 *   - App launch (1 lần với since = lastSyncAt)
 *   - Background refresh
 */

import { apiCall } from './apiClient';
import { NativeModules, Platform } from 'react-native';
import { VIRTUAL_DEVICE_IDS } from './BleService';

const WINNER_SOURCE_TO_DEVICE_ID: Record<string, string> = {
  HEALTH_CONNECT: VIRTUAL_DEVICE_IDS.HEALTH_CONNECT,
  HEALTH_KIT: VIRTUAL_DEVICE_IDS.HEALTH_KIT,
  MANUAL: VIRTUAL_DEVICE_IDS.MANUAL,
};

function resolveDeviceId(winnerSource: string): string {
  return WINNER_SOURCE_TO_DEVICE_ID[winnerSource] ?? winnerSource;
}

interface CanonicalSyncItem {
  metricKey: string;
  metricValue: number;
  winnerSource?: string;
  resolutionVersion?: string;
  idempotencyKey: string;
  recordedAt: string;   // ISO-8601
  updatedAt: string;    // ISO-8601
}

interface CanonicalSyncResponse {
  syncedAt: string;
  items: CanonicalSyncItem[];
}

const DataModule = Platform.OS === 'android' ? NativeModules.DataModule : null;

class CanonicalSyncService {
  private isRunning = false;

  /**
   * Fetch /canonical/sync and apply server-authoritative records locally.
   * Safe to call concurrently — subsequent calls are no-ops while one is running.
   */
  async reconcile(metrics?: string[]): Promise<{ applied: number; skipped: number } | null> {
    if (!DataModule) return null;
    if (this.isRunning) return null;

    this.isRunning = true;
    try {
      const since = await this.getLastSyncAt();
      const query = new URLSearchParams({ since });
      if (metrics && metrics.length > 0) {
        query.set('metrics', metrics.join(','));
      }

      const url = `/storage/users/me/canonical/sync?${query.toString()}`;
      console.log(`[CanonicalSync] → GET ${url}`);
      const response = await apiCall<CanonicalSyncResponse>(url);
      console.log(`[CanonicalSync] ← ${response.items?.length ?? 0} item(s), syncedAt=${response.syncedAt}`);

      if (!response.items || response.items.length === 0) {
        await DataModule.setLastCanonicalSyncAt(response.syncedAt);
        return { applied: 0, skipped: 0 };
      }

      let applied = 0;
      let skipped = 0;

      for (const item of response.items) {
        const recordedAtMs = new Date(item.recordedAt.includes('Z') ? item.recordedAt : item.recordedAt + 'Z').getTime();
        const serverUpdatedAtMs = new Date(item.updatedAt.includes('Z') ? item.updatedAt : item.updatedAt + 'Z').getTime();

        const didApply: boolean = await DataModule.upsertServerCanonical(
          JSON.stringify({
            metricKey: item.metricKey.toUpperCase(),
            metricValue: item.metricValue,
            winnerSource: resolveDeviceId(item.winnerSource ?? 'UNKNOWN'),
            serverIdempotencyKey: item.idempotencyKey,
            serverResolutionVersion: item.resolutionVersion ?? null,
            recordedAt: recordedAtMs,
            serverUpdatedAt: serverUpdatedAtMs,
          })
        );

        if (didApply) applied++;
        else skipped++;
      }

      // persist syncedAt for next call
      await DataModule.setLastCanonicalSyncAt(response.syncedAt);

      console.log(`[CanonicalSync] done: applied=${applied} skipped=${skipped} since=${since}`);
      return { applied, skipped };
    } catch (e: any) {
      console.warn('[CanonicalSync] reconcile failed:', e?.message ?? e);
      return null;
    } finally {
      this.isRunning = false;
    }
  }

  private async getLastSyncAt(): Promise<string> {
    if (!DataModule) return '1970-01-01T00:00:00';
    try {
      const value: string | null = await DataModule.getLastCanonicalSyncAt();
      return value ?? '1970-01-01T00:00:00';
    } catch {
      return '1970-01-01T00:00:00';
    }
  }
}

export const canonicalSyncService = new CanonicalSyncService();
export default canonicalSyncService;
