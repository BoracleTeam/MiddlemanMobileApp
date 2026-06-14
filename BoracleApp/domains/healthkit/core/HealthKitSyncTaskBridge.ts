/**
 * HealthKitSyncTaskBridge.ts
 *
 * JS bridge to the BGTaskScheduler portion of HealthKitObserverModule.
 *
 * Background task types:
 * - BGProcessingTask: runs for several minutes, when system decides (e.g. charging).
 *   Used for full sync: HealthKit fetch → SQLite → API upload.
 * - BGAppRefreshTask: lightweight, ~30s limit. Used for quick HealthKit check.
 *
 * Apple limits:
 * - BGProcessingTask: ~several minutes per run
 * - BGAppRefreshTask: ~30 seconds per run
 * - iOS controls when tasks run — no guarantee on timing
 *
 * Reference: https://developer.apple.com/documentation/backgroundtasks/bgtaskscheduler
 */

import { NativeModules, Platform, AppState, AppStateStatus } from 'react-native';

const rawModule = NativeModules.HealthKitObserverModule;
const moduleAvailable = Platform.OS === 'ios' && rawModule != null;

export interface BGTaskStatus {
  pendingCount: number;
  pending: Array<{ identifier: string; earliestBegin: number }>;
}

/**
 * Checks if the native BGTaskScheduler module is available.
 */
export function isModuleAvailable(): boolean {
  return moduleAvailable;
}

/**
 * Registers BGTaskScheduler task handlers with the system.
 * Must be called once before scheduling any tasks.
 */
export async function registerBackgroundTasks(): Promise<boolean> {
  if (!moduleAvailable) {
    console.warn('[BGTaskBridge] Native module not available — skipping registerBackgroundTasks');
    return false;
  }
  try {
    await rawModule.registerBackgroundTasks();
    return true;
  } catch (e) {
    console.warn('[BGTaskBridge] registerBackgroundTasks failed:', e);
    return false;
  }
}

/**
 * Schedules a BGProcessingTask to run in ~15 minutes.
 * Call this when the app goes to background so sync continues
 * even if the app is killed by the user.
 */
export async function scheduleProcessingTask(): Promise<boolean> {
  if (!moduleAvailable) {
    console.warn('[BGTaskBridge] Native module not available — skipping scheduleProcessingTask');
    return false;
  }
  try {
    await rawModule.scheduleProcessingTask();
    return true;
  } catch (e) {
    console.warn('[BGTaskBridge] scheduleProcessingTask failed:', e);
    return false;
  }
}

/**
 * Schedules a BGAppRefreshTask to run in ~15 minutes.
 * Lightweight refresh for quick HealthKit check.
 */
export async function scheduleRefreshTask(): Promise<boolean> {
  if (!moduleAvailable) {
    console.warn('[BGTaskBridge] Native module not available — skipping scheduleRefreshTask');
    return false;
  }
  try {
    await rawModule.scheduleRefreshTask();
    return true;
  } catch (e) {
    console.warn('[BGTaskBridge] scheduleRefreshTask failed:', e);
    return false;
  }
}

/**
 * Cancels all pending background tasks.
 */
export async function cancelAllTasks(): Promise<boolean> {
  if (!moduleAvailable) {
    console.warn('[BGTaskBridge] Native module not available — skipping cancelAllTasks');
    return false;
  }
  try {
    await rawModule.cancelAllTasks();
    return true;
  } catch (e) {
    console.warn('[BGTaskBridge] cancelAllTasks failed:', e);
    return false;
  }
}

/**
 * Returns current pending background task status.
 */
export async function getTaskStatus(): Promise<BGTaskStatus | null> {
  if (!moduleAvailable) {
    return null;
  }
  try {
    return await rawModule.getTaskStatus();
  } catch {
    return null;
  }
}

// ── Event subscription for BGTaskScheduler ──────────────────────────────────

type BGTaskCallback = (event: { type: string; identifier: string; timestamp: number }) => void;

let bgTaskEmitter: any = null;
const bgTaskListeners: BGTaskCallback[] = [];

function getBgTaskEmitter(): any {
  if (Platform.OS !== 'ios') return null;
  if (!bgTaskEmitter && rawModule) {
    try {
      const { NativeEventEmitter } = require('react-native');
      bgTaskEmitter = new NativeEventEmitter(rawModule);
    } catch {
      return null;
    }
  }
  return bgTaskEmitter;
}

/**
 * Subscribe to BGTaskScheduled events from native.
 * Native emits this when iOS triggers a background task.
 *
 * @param callback Called when a BGProcessingTask or BGAppRefreshTask fires
 * @returns Cleanup function
 */
export function onBGTaskScheduled(callback: BGTaskCallback): () => void {
  const emitter = getBgTaskEmitter();
  if (!emitter) return () => {};

  const sub = emitter.addListener('onBGTaskScheduled', callback);
  bgTaskListeners.push(callback);

  return () => {
    sub.remove();
    const idx = bgTaskListeners.indexOf(callback);
    if (idx > -1) bgTaskListeners.splice(idx, 1);
  };
}

/**
 * Subscribe to BGTask completion events.
 *
 * @param callback Called when a BG task reports completion
 * @returns Cleanup function
 */
export function onBGTaskCompleted(
  callback: (event: { identifier: string; success: boolean }) => void
): () => void {
  const emitter = getBgTaskEmitter();
  if (!emitter) return () => {};

  const sub = emitter.addListener('onBGTaskCompleted', callback);
  return () => sub.remove();
}

// ── Re-schedule tasks after app launch (BG tasks survive app termination) ─────

let hasRegisteredAppStateHandler = false;

export function setupBgTaskAppStateHandler(
  onProcessingTask: () => Promise<void>,
  onRefreshTask: () => Promise<void>
): () => void {
  if (!moduleAvailable || hasRegisteredAppStateHandler) return () => {};

  hasRegisteredAppStateHandler = true;

  const unsubScheduled = onBGTaskScheduled((event) => {
    console.info(`[BGTaskBridge] onBGTaskScheduled: ${event.type} (${event.identifier})`);

    if (event.identifier.includes('processing')) {
      onProcessingTask().catch((e) => console.error('[BGTaskBridge] ProcessingTask error:', e));
    } else if (event.identifier.includes('refresh')) {
      onRefreshTask().catch((e) => console.error('[BGTaskBridge] RefreshTask error:', e));
    }
  });

  return () => {
    unsubScheduled();
    hasRegisteredAppStateHandler = false;
  };
}
