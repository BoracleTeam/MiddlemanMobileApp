/**
 * DevSettings.ts
 * Stub version - no native dependencies
 */

export interface DevSettings {
  forceSQLiteMode: boolean;
  showResolutionOverlay: boolean;
  showGapMarkers: boolean;
  verboseResolution: boolean;
  simulateApiError: boolean;
  clearData(): Promise<number>;
  reset(): void;
}

class DevSettingsImpl implements DevSettings {
  forceSQLiteMode = false;
  showResolutionOverlay = false;
  showGapMarkers = false;
  verboseResolution = false;
  simulateApiError = false;

  async clearData(): Promise<number> {
    console.log('[DevSettings] clearData stub - no-op');
    return 0;
  }

  reset() {
    this.forceSQLiteMode = false;
    this.showResolutionOverlay = false;
    this.showGapMarkers = false;
    this.verboseResolution = false;
    this.simulateApiError = false;
  }
}

export const devSettings = new DevSettingsImpl();

export let dataVersion = 0;
export function bumpDataVersion() { dataVersion++; }

export async function resetLocalResolutionCache(): Promise<void> {
  bumpDataVersion();
  console.log('[DevSettings] local_resolved_points cache cleared (stub)');
}
