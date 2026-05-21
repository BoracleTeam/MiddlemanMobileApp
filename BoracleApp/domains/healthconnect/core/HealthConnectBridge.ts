/**
 * HealthConnectBridge.ts
 * 
 * TypeScript bridge to native HCSyncModule for Health Connect permissions & availability.
 * All actual data reading is done by native HCSyncService.
 */
import { Platform, AppState } from 'react-native';
import { HCSyncBridge } from '@/domains/healthconnect/native/HCSyncBridge';

export type HealthConnectStatus = 'available' | 'unavailable' | 'update_required' | 'unknown';
export type SyncState = 'idle' | 'syncing' | 'synced' | 'error' | 'permission_required';
export type HealthConnectSdkStatus = {
  status: 'AVAILABLE' | 'NOT_AVAILABLE' | 'NOT_INSTALLED' | 'NOT_SUPPORTED' | 'UNKNOWN';
  installed: boolean;
};

export interface HealthConnectState {
  isEnabled: boolean;
  lastSyncTime: number;
  state: SyncState;
  recordsToday: number;
}

export interface HealthConnectPermissionResult {
  hasAllPermissions: boolean;
  grantedPermissions: string[];
  requiredPermissions: string[];
}

const REQUIRED_PERMISSIONS = [
  // Activity
  'Steps',
  'Distance',
  'FloorsClimbed',
  'ExerciseSession',
  // Body
  'Height',
  'Weight',
  'BodyTemperature',
  // Circulation
  'HeartRate',
  'RestingHeartRate',
  'BloodPressure',
  // Nutrition
  'ActiveCaloriesBurned',
  'TotalCaloriesBurned',
  'BasalMetabolicRate',
  'Hydration',
  // Sleep
  'SleepSession',
  // Blood
  'BloodGlucose',
  'OxygenSaturation',
];

const isAndroid = Platform.OS === 'android';

// ─── Availability ─────────────────────────────────────────────────────────────

export async function isHealthConnectAvailable(): Promise<boolean> {
  if (!isAndroid) return false;
  try {
    return await HCSyncBridge.isAvailable();
  } catch (err) {
    console.warn('[HealthConnectBridge] isAvailable failed:', err);
    return false;
  }
}

export async function getHealthConnectSdkStatus(): Promise<HealthConnectSdkStatus> {
  if (!isAndroid) {
    return { status: 'NOT_AVAILABLE', installed: false };
  }
  try {
    const isAvailable = await HCSyncBridge.isAvailable();
    const isInstalled = await HCSyncBridge.isInstalled();

    return {
      status: isAvailable ? 'AVAILABLE' : (isInstalled ? 'NOT_AVAILABLE' : 'NOT_INSTALLED'),
      installed: isInstalled,
    };
  } catch (err) {
    console.warn('[HealthConnectBridge] getSdkStatus failed:', err);
    return { status: 'UNKNOWN', installed: false };
  }
}

// ─── Permissions ─────────────────────────────────────────────────────────────

export async function checkHealthConnectPermissions(): Promise<HealthConnectPermissionResult | null> {
  if (!isAndroid) return null;
  try {
    const hasAll = await HCSyncBridge.hasPermissions();
    // TODO: Get detailed permission list from native if needed
    
    return {
      hasAllPermissions: hasAll,
      grantedPermissions: hasAll ? REQUIRED_PERMISSIONS.map(p => `read:${p}`) : [],
      requiredPermissions: REQUIRED_PERMISSIONS.map(p => `read:${p}`),
    };
  } catch (err) {
    console.warn('[HealthConnectBridge] checkPermissions failed:', err);
    return null;
  }
}

export async function hasAllHealthConnectPermissions(): Promise<boolean> {
  if (!isAndroid) return false;
  try {
    return await HCSyncBridge.hasPermissions();
  } catch {
    return false;
  }
}

export async function requestHealthConnectPermissions(): Promise<boolean> {
  if (!isAndroid) return false;
  try {
    // Open Health Connect settings for user to grant permissions
    return await HCSyncBridge.requestPermissions();
  } catch (err) {
    console.warn('[HealthConnectBridge] requestPermission failed:', err);
    return false;
  }
}

// ─── State ──────────────────────────────────────────────────────────────────

export async function getHealthConnectState(): Promise<HealthConnectState | null> {
  if (!isAndroid) return null;
  try {
    const available = await isHealthConnectAvailable();
    const perms = await checkHealthConnectPermissions();
    const syncInfo = await HCSyncBridge.getSyncInfo();

    return {
      isEnabled: available && (perms?.hasAllPermissions ?? false),
      lastSyncTime: syncInfo.lastReadTime,
      state: perms?.hasAllPermissions ? 'idle' : 'permission_required',
      recordsToday: syncInfo.pendingCount,
    };
  } catch (err) {
    console.warn('[HealthConnectBridge] getState failed:', err);
    return null;
  }
}

// ─── Events ─────────────────────────────────────────────────────────────────

type StateCallback = (state: HealthConnectState) => void;
const stateChangeListeners = new Set<StateCallback>();

export function onHealthConnectStateChanged(callback: StateCallback): () => void {
  stateChangeListeners.add(callback);
  return () => stateChangeListeners.delete(callback);
}

export async function ensureInitialized(): Promise<void> {
  // Native module doesn't need JS initialization
}

export function useHealthConnectStateSync(onStateChange: StateCallback): () => void {
  const subscription = AppState.addEventListener('change', async (state) => {
    if (state === 'active') {
      const hcState = await getHealthConnectState();
      if (hcState) onStateChange(hcState);
    }
  });

  getHealthConnectState().then((hcState) => {
    if (hcState) onStateChange(hcState);
  });

  return () => {
    subscription.remove();
  };
}
