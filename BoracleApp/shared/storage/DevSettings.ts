/**
 * DevSettings — Developer Mode Persistent Preferences
 *
 * Stores developer-mode flags and preferences in memory (not persisted).
 * All settings reset on app restart.
 *
 * Access anywhere via:
 *   import { devSettings } from '@/shared/storage/DevSettings';
 *   devSettings.forceSQLiteMode;   // boolean
 *   devSettings.showResolutionOverlay; // boolean
 */

import { seedMockData, seedHeartRateQuick, seedHeartRateBEMock, clearAllPayloads, getMockDataStats, MOCK_DEVICE_IDS } from './MockDataSeeder';
import { DatabaseMigration } from './DatabaseMigration';

export type SeedMode = 'full' | 'hr_quick' | 'hr_be_mock';

export interface DevSettings {
  /** Force ALL chart ranges (1d/1w/1m/3m/6m/1y) to use Local BE (SQLite) instead of backend API */
  forceSQLiteMode: boolean;

  /** Show resolution overlay on chart: winner source + reason for each bucket */
  showResolutionOverlay: boolean;

  /** Show gap markers explicitly in chart (even if chart library handles it) */
  showGapMarkers: boolean;

  /** If true, log every resolution decision to console */
  verboseResolution: boolean;

  /** Simulate API error for testing fallback logic */
  simulateApiError: boolean;

  /** Seed data into SQLite and trigger chart refresh */
  seedData(mode: SeedMode): Promise<{ inserted?: number }>;

  /** Clear all payloads from SQLite */
  clearData(): Promise<number>;

  /** Get mock data stats */
  getStats(): Promise<Record<string, { total: number; bySource: Record<string, number> }>>;

  /** Reset all dev settings to defaults */
  reset(): void;
}

class DevSettingsImpl implements DevSettings {
  forceSQLiteMode = false;
  showResolutionOverlay = false;
  showGapMarkers = false;
  verboseResolution = false;
  simulateApiError = false;

  async seedData(mode: SeedMode): Promise<{ inserted?: number }> {
    let result: { inserted?: number } = { inserted: 0 };
    switch (mode) {
      case 'full':
        await seedMockData();
        result = { inserted: 0 };
        break;
      case 'hr_quick': {
        const r = await seedHeartRateQuick();
        result = { inserted: r.inserted };
        break;
      }
      case 'hr_be_mock': {
        result = await seedHeartRateBEMock();
        break;
      }
    }
    bumpDataVersion();
    return result;
  }

  async clearData(): Promise<number> {
    const count = await clearAllPayloads();
    bumpDataVersion();
    return count;
  }

  async getStats() {
    return getMockDataStats();
  }

  reset() {
    this.forceSQLiteMode = false;
    this.showResolutionOverlay = false;
    this.showGapMarkers = false;
    this.verboseResolution = false;
    this.simulateApiError = false;
  }
}

/** Singleton instance — shared across the app */
export const devSettings = new DevSettingsImpl();

/** Mock device IDs (for filtering/display in dev tools) */
export { MOCK_DEVICE_IDS };

/** Current data version — increments whenever seedData/clearData/resetLocalResolutionCache is called.
 * Chart components can poll this to know when to invalidate their local React state. */
export let dataVersion = 0;
export function bumpDataVersion() { dataVersion++; }

/**
 * Resets the LocalResolutionEngine singleton so next chart load
 * re-resolves from scratch (clears local_resolved_points).
 */
export async function resetLocalResolutionCache(): Promise<void> {
  const migration = new DatabaseMigration();
  await migration.init();
  const db: any = migration.getDatabase();
  if (db) {
    await db.execAsync('DELETE FROM local_resolved_points');
  }
  bumpDataVersion();
  console.log('[DevSettings] local_resolved_points cache cleared');
}
