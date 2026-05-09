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

import { DatabaseMigration } from './DatabaseMigration';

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

  /** Clear all payloads from SQLite */
  clearData(): Promise<number>;

  /** Reset all dev settings to defaults */
  reset(): void;
}

class DevSettingsImpl implements DevSettings {
  forceSQLiteMode = false;
  showResolutionOverlay = false;
  showGapMarkers = false;
  verboseResolution = false;
  simulateApiError = false;

  async clearData(): Promise<number> {
    try {
      const migration = new DatabaseMigration();
      await migration.init();
      const db: any = migration.getDatabase();
      if (!db) return 0;

      const before = await db.getFirstAsync('SELECT COUNT(*) as cnt FROM payloads') as { cnt: number } | null;
      await db.execAsync('DELETE FROM payloads');
      await db.execAsync('DELETE FROM local_resolved_points');
      const after = await db.getFirstAsync('SELECT COUNT(*) as cnt FROM payloads') as { cnt: number } | null;

      bumpDataVersion();
      return (before?.cnt ?? 0) - (after?.cnt ?? 0);
    } catch {
      return 0;
    }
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

/** Current data version — increments whenever clearData/resetLocalResolutionCache is called.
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
