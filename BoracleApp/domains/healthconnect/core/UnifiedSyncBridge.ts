/**
 * UnifiedSyncBridge.ts
 *
 * JS interface to native WorkManager + Headless JS Task for background sync.
 *
 * Architecture:
 * - Native Layer (Kotlin): WorkManager schedules periodic work, wakes app
 * - JS Layer: Headless Task (registerHeadlessTask.ts) handles sync
 *
 * Flow:
 * 1. scheduleBackgroundSync() → Native schedules WorkManager
 * 2. WorkManager triggers every 15 minutes (even when app killed)
 * 3. Native starts HeadlessJsTaskService
 * 4. JS Headless Task runs unified sync:
 *    - Step 1: Read Health Connect (Android) / HealthKit (iOS) → SQLite
 *    - Step 2: Upload ALL pending (HC + HK + BLE) → Server
 */

import { NativeEventEmitter, Platform } from 'react-native';
import { getNativeModule } from '@/services/NativeModuleBridge';
import { DEV_BACKGROUND_SYNC_INTERVAL_MS } from '@/shared/config/DevConfig';

const BackgroundSyncModule = getNativeModule('BackgroundSyncModule');

// Dev mode: 1 minute for testing
const TEST_INTERVAL_MINUTES = 1;
const PROD_INTERVAL_MINUTES = 15;
const IS_DEV = process.env.EXPO_PUBLIC_IS_DEV === 'true';
const BG_INTERVAL_MINUTES = IS_DEV ? TEST_INTERVAL_MINUTES : PROD_INTERVAL_MINUTES;

// Event names
const EVENT_SYNC_STARTED = 'onUnifiedSyncStarted';
const EVENT_SYNC_COMPLETED = 'onUnifiedSyncCompleted';
const EVENT_SYNC_FAILED = 'onUnifiedSyncFailed';

// Type definitions
export type UnifiedSyncStatus = {
  state: 'ENQUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'NOT_SCHEDULED';
  scheduled: boolean;
  runAttemptCount?: number;
};

export type UnifiedSyncEvent = {
  timestamp: number;
  recordsCount?: number;
  error?: string;
};

// Event emitter
let eventEmitter: NativeEventEmitter | null = null;

/**
 * Get or create event emitter
 */
function getEventEmitter(): NativeEventEmitter | null {
  if (Platform.OS !== 'android' || !BackgroundSyncModule) {
    return null;
  }

  if (!eventEmitter && (BackgroundSyncModule as any).addListener) {
    eventEmitter = new NativeEventEmitter(BackgroundSyncModule);
  }

  return eventEmitter;
}

/**
 * Schedule periodic background sync using native WorkManager
 *
 * Dev mode: runs every 30 seconds
 * Prod mode: runs every 15 minutes
 * When woken, the Headless JS Task runs unified sync.
 */
export async function scheduleBackgroundSync(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    console.log('[UnifiedSyncBridge] Not Android, skipping native scheduling');
    return false;
  }

  if (!BackgroundSyncModule) {
    console.warn('[UnifiedSyncBridge] Native module not available');
    return false;
  }

  try {
    // Flex interval = 5 minutes (WorkManager allows up to 15)
    const flexMinutes = 5;
    const result = await BackgroundSyncModule.scheduleBackgroundSync(BG_INTERVAL_MINUTES, flexMinutes);
    console.log(`[UnifiedSyncBridge] Scheduled via WorkManager (${BG_INTERVAL_MINUTES}min interval):`, result);
    return result;
  } catch (err) {
    console.error('[UnifiedSyncBridge] Schedule failed:', err);
    return false;
  }
}

/**
 * Cancel scheduled background sync
 */
export async function cancelBackgroundSync(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;

  if (!BackgroundSyncModule) {
    return false;
  }

  try {
    const result = await BackgroundSyncModule.cancelBackgroundSync();
    console.log('[UnifiedSyncBridge] Cancelled:', result);
    return result;
  } catch (err) {
    console.error('[UnifiedSyncBridge] Cancel failed:', err);
    return false;
  }
}

/**
 * Trigger immediate one-time work via WorkManager (for testing)
 */
export async function triggerImmediateSyncWork(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;

  if (!BackgroundSyncModule) {
    console.warn('[UnifiedSyncBridge] Native module not available');
    return false;
  }

  try {
    const result = await BackgroundSyncModule.triggerImmediateSyncWork();
    console.log('[UnifiedSyncBridge] Immediate work triggered:', result);
    return result;
  } catch (err) {
    console.error('[UnifiedSyncBridge] Trigger work failed:', err);
    return false;
  }
}

/**
 * Trigger immediate sync (one-time)
 * Calls unified sync handler directly via BackgroundTaskManager
 */
export async function triggerImmediateSync(): Promise<{
  success: boolean;
  recordsCount: number;
  insertedCount: number;
  timestamp: number;
  error?: string;
}> {
  if (Platform.OS !== 'android') {
    return { success: false, recordsCount: 0, insertedCount: 0, timestamp: Date.now(), error: 'NOT_ANDROID' };
  }

  console.log('[UnifiedSyncBridge] Triggering immediate sync...');

  try {
    const { performManualSync } = await import('@/shared/background/BackgroundTaskManager');
    const result = await performManualSync();
    console.log('[UnifiedSyncBridge] Immediate sync completed:', result);
    return result;
  } catch (err) {
    console.error('[UnifiedSyncBridge] Trigger failed:', err);
    return { success: false, recordsCount: 0, insertedCount: 0, timestamp: Date.now(), error: String(err) };
  }
}

/**
 * Get current sync status from native WorkManager
 */
export async function getSyncStatus(): Promise<UnifiedSyncStatus> {
  if (Platform.OS !== 'android') {
    return { state: 'NOT_SCHEDULED', scheduled: false };
  }

  if (!BackgroundSyncModule) {
    return { state: 'NOT_SCHEDULED', scheduled: false };
  }

  try {
    const status = await BackgroundSyncModule.getSyncStatus();
    return {
      state: status.state || 'NOT_SCHEDULED',
      scheduled: status.scheduled || false,
      runAttemptCount: status.runAttemptCount,
    };
  } catch (err) {
    console.error('[UnifiedSyncBridge] Get status failed:', err);
    return { state: 'NOT_SCHEDULED', scheduled: false };
  }
}

/**
 * Add listener for sync events
 */
export function addSyncListener(
  event: 'syncStarted' | 'syncCompleted' | 'syncFailed',
  callback: (data: UnifiedSyncEvent) => void
): () => void {
  const emitter = getEventEmitter();
  if (!emitter) {
    return () => {};
  }

  const eventName =
    event === 'syncStarted'
      ? EVENT_SYNC_STARTED
      : event === 'syncCompleted'
      ? EVENT_SYNC_COMPLETED
      : EVENT_SYNC_FAILED;

  const subscription = emitter.addListener(eventName, callback);

  return () => {
    subscription.remove();
  };
}

export type UnifiedSyncPayloadEvent = {
  count: number;
  records: Array<Record<string, unknown>>;
};

// Alias for compatibility
export type HCPayloadEvent = UnifiedSyncPayloadEvent;

export type HCSyncInfo = {
  scheduled: boolean;
  state: string;
  lastSyncTime?: number;
};

/**
 * Add listener for new payloads
 */
export function addHCNewPayloadsListener(
  callback: (event: UnifiedSyncPayloadEvent) => void
): () => void {
  const emitter = getEventEmitter();
  if (!emitter) {
    return () => {};
  }

  const subscription = emitter.addListener('onUnifiedSyncNewPayloads', callback);

  return () => {
    subscription.remove();
  };
}

/**
 * Check if native WorkManager is available
 */
export function isWorkManagerAvailable(): boolean {
  return Platform.OS === 'android' && !!BackgroundSyncModule;
}

// ─── Aliases for compatibility ─────────────────────────────────────────────────

export const scheduleHCSync = scheduleBackgroundSync;
export const cancelHCSync = cancelBackgroundSync;
export const triggerHCImmediateSync = triggerImmediateSync;
export const triggerImmediateSyncWorkTest = triggerImmediateSyncWork;

// ─── Permission checks ────────────────────────────────────────────────────────

export async function hasHCRequiredPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const { hasAllHealthConnectPermissions, ensureInitialized } = await import('./HealthConnectBridge');
    await ensureInitialized();
    return await hasAllHealthConnectPermissions();
  } catch {
    return false;
  }
}

export async function requestPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const { requestHealthConnectPermissions, ensureInitialized } = await import('./HealthConnectBridge');
    await ensureInitialized();
    return await requestHealthConnectPermissions();
  } catch {
    return false;
  }
}

export async function getHCSyncStatus(): Promise<{
  scheduled: boolean;
  state: string;
}> {
  try {
    const status = await getSyncStatus();
    return {
      scheduled: status.scheduled,
      state: status.state,
    };
  } catch {
    return { scheduled: false, state: 'UNKNOWN' };
  }
}

/**
 * Lưu credentials vào SharedPreferences để WorkManager đọc được (kể cả khi app bị kill)
 */
export async function setSyncCredentials(userId: string, token: string): Promise<boolean> {
  if (Platform.OS !== 'android' || !BackgroundSyncModule) {
    return false;
  }

  try {
    await BackgroundSyncModule.setSyncCredentials(userId, token);
    console.log('[UnifiedSyncBridge] Saved sync credentials');
    return true;
  } catch (err) {
    console.error('[UnifiedSyncBridge] Failed to save credentials:', err);
    return false;
  }
}
