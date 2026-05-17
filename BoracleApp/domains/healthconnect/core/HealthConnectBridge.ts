/**
 * HealthConnectBridge.ts
 *
 * JS-only bridge using react-native-health-connect v3 API.
 */
import { Platform, AppState } from 'react-native';
import {
  initialize,
  requestPermission,
  getGrantedPermissions,
  revokeAllPermissions,
} from 'react-native-health-connect';
import { getSdkStatus } from 'react-native-health-connect';
import { isHealthConnectInstalled } from './HealthConnectSettingsModule';

// SDK status constants for react-native-health-connect v3
// getSdkStatus() returns a NUMBER: 1=SDK_UNAVAILABLE, 2=SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED, 3=SDK_AVAILABLE
const SDK_AVAILABLE = 3;
const SDK_UNAVAILABLE = 1;
const SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED = 2;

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
  { accessType: 'read' as const, recordType: 'ActiveCaloriesBurned' },
  { accessType: 'read' as const, recordType: 'Steps' },
  { accessType: 'read' as const, recordType: 'HeartRate' },
  { accessType: 'read' as const, recordType: 'SleepSession' },
  { accessType: 'read' as const, recordType: 'BodyTemperature' },
  { accessType: 'read' as const, recordType: 'BloodPressure' },
  { accessType: 'read' as const, recordType: 'BloodGlucose' },
  { accessType: 'read' as const, recordType: 'OxygenSaturation' },
  { accessType: 'read' as const, recordType: 'Height' },
  { accessType: 'read' as const, recordType: 'Weight' },
];

const isAndroid = Platform.OS === 'android';

// ─── Availability ─────────────────────────────────────────────────────────────

export async function isHealthConnectAvailable(): Promise<boolean> {
  if (!isAndroid) return false;
  try {
    return await isAvailable();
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
    // Initialize first
    await ensureInitialized();
    const status = await getSdkStatus();
    const installed = await isHealthConnectInstalled();

    // getSdkStatus returns a NUMBER: 1=SDK_UNAVAILABLE, 2=SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED, 3=SDK_AVAILABLE
    const statusNum = Number(status);
    let sdkStatus: 'AVAILABLE' | 'NOT_AVAILABLE' | 'NOT_INSTALLED' | 'NOT_SUPPORTED' | 'UNKNOWN' | 'UPDATE_REQUIRED' = 'UNKNOWN';
    if (statusNum === SDK_AVAILABLE) {
      sdkStatus = 'AVAILABLE';
    } else if (statusNum === SDK_UNAVAILABLE) {
      sdkStatus = 'NOT_AVAILABLE';
    } else if (statusNum === SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
      sdkStatus = 'UPDATE_REQUIRED';
    } else {
      console.log('[HealthConnectBridge] Unknown SDK status number:', statusNum);
    }

    return {
      status: sdkStatus,
      installed,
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
    const granted = await getGrantedPermissions();
    const grantedSet = new Set(granted.map(p => `${p.accessType}:${p.recordType}`));

    // Check core permissions - if these are granted, we can sync
    const corePermissions = REQUIRED_PERMISSIONS.filter(p =>
      ['Steps', 'HeartRate', 'SleepSession', 'ActiveCaloriesBurned'].includes(p.recordType)
    );

    const allGranted = corePermissions.every(
      p => grantedSet.has(`${p.accessType}:${p.recordType}`)
    );

    return {
      hasAllPermissions: allGranted,
      grantedPermissions: granted.map(p => `${p.accessType}:${p.recordType}`),
      requiredPermissions: REQUIRED_PERMISSIONS.map(p => `${p.accessType}:${p.recordType}`),
    };
  } catch (err) {
    console.warn('[HealthConnectBridge] checkPermissions failed:', err);
    return null;
  }
}

export async function hasAllHealthConnectPermissions(): Promise<boolean> {
  const result = await checkHealthConnectPermissions();
  return result?.hasAllPermissions ?? false;
}

export async function requestHealthConnectPermissions(): Promise<boolean> {
  if (!isAndroid) return false;
  try {
    const granted = await requestPermission(REQUIRED_PERMISSIONS as any);
    console.log('[HealthConnectBridge] Granted permissions:', granted);
    return granted.length > 0;
  } catch (err) {
    console.warn('[HealthConnectBridge] requestPermission failed:', err);
    return false;
  }
}

// ─── State ──────────────────────────────────────────────────────────────────

export async function getHealthConnectState(): Promise<HealthConnectState | null> {
  if (!isAndroid) return null;
  const available = await isHealthConnectAvailable();
  const perms = await checkHealthConnectPermissions();

  return {
    isEnabled: available && (perms?.hasAllPermissions ?? false),
    lastSyncTime: 0,
    state: perms?.hasAllPermissions ? 'idle' : 'permission_required',
    recordsToday: 0,
  };
}

// ─── Events ─────────────────────────────────────────────────────────────────

type StateCallback = (state: HealthConnectState) => void;
const stateChangeListeners = new Set<StateCallback>();
let initialized = false;

async function ensureInitialized() {
  if (initialized) return;
  try {
    await initialize();
    initialized = true;
  } catch (err) {
    console.warn('[HealthConnectBridge] init failed:', err);
  }
}

export { ensureInitialized };

export function onHealthConnectStateChanged(callback: StateCallback): () => void {
  ensureInitialized();
  stateChangeListeners.add(callback);
  return () => stateChangeListeners.delete(callback);
}

export function useHealthConnectStateSync(onStateChange: StateCallback): () => void {
  ensureInitialized();

  const unsubscribe = onHealthConnectStateChanged(onStateChange);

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
    unsubscribe();
    subscription.remove();
  };
}
