/**
 * HealthKitObserverBridge.ts
 *
 * JS bridge to the native HealthKitObserverModule (Swift LocalPod).
 *
 * This module implements the Apple-compliant pattern:
 *  1. startObserving() → native registers HKObserverQuery + enableBackgroundDelivery
 *  2. iOS HealthKit detects new data → wakes app → calls updateHandler
 *  3. Native emits "onHealthKitDataChanged" event → JS receives
 *  4. JS fetches new data from HealthKit
 *  5. JS calls resolveBackgroundDelivery() → native invokes completionHandler()
 *     (must be called within ~4-15s runtime budget)
 *
 * Reference: https://developer.apple.com/documentation/healthkit/hkobserverquery
 */

import { NativeModules, NativeEventEmitter, Platform } from 'react-native';
import { QUANTITY_TYPES } from '../adapters/UniversalHealthKitAdapter';

const { HealthKitObserverModule } = NativeModules;

// ── Types ────────────────────────────────────────────────────────────────────

export interface HealthKitDataChangedEvent {
  typeId: string;
  timestamp: number;
}

export interface HealthKitObserverStatus {
  isObserving: boolean;
  observerCount: number;
  observedTypes: string[];
  hasPendingHandler: boolean;
}

// ── Event emitter ───────────────────────────────────────────────────────────

let emitter: NativeEventEmitter | null = null;

function getEmitter(): NativeEventEmitter | null {
  if (Platform.OS !== 'ios') return null;
  if (!emitter && HealthKitObserverModule) {
    emitter = new NativeEventEmitter(HealthKitObserverModule);
  }
  return emitter;
}

// ── Public API ─────────────────────────────────────────────────────────────

/**
 * Checks if HealthKit is available on this device.
 */
export async function isHealthKitAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  if (!HealthKitObserverModule?.isAvailable) return false;
  try {
    return await HealthKitObserverModule.isAvailable();
  } catch {
    return false;
  }
}

/**
 * Registers HKObserverQuery for all QUANTITY_TYPES and enables background delivery.
 * Must be called AFTER user grants HealthKit read permissions.
 *
 * Once registered, the native module will emit "onHealthKitDataChanged" events
 * whenever HealthKit detects new data from Apple Watch / 3rd-party apps.
 *
 * The completionHandler is resolved automatically when JS calls resolveBackgroundDelivery().
 */
export async function startObserving(
  typeIds: string[] = QUANTITY_TYPES as unknown as string[]
): Promise<{ registered: string[]; observerCount: number } | null> {
  if (Platform.OS !== 'ios') return null;
  if (!HealthKitObserverModule?.startObserving) {
    console.warn('[HealthKitObserverBridge] startObserving not available (native module not linked)');
    return null;
  }
  try {
    const result = await HealthKitObserverModule.startObserving(typeIds);
    console.info('[HealthKitObserverBridge] HKObserverQuery registered for', result?.observerCount, 'types');
    return result;
  } catch (e) {
    console.error('[HealthKitObserverBridge] startObserving failed:', e);
    return null;
  }
}

/**
 * Stops all HKObserverQuery instances.
 */
export async function stopObserving(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  if (!HealthKitObserverModule?.stopObserving) return false;
  try {
    await HealthKitObserverModule.stopObserving();
    console.info('[HealthKitObserverBridge] HKObserverQuery stopped');
    return true;
  } catch (e) {
    console.error('[HealthKitObserverBridge] stopObserving failed:', e);
    return false;
  }
}

/**
 * Called by JS after it finishes processing a background update event.
 * This invokes the completionHandler so iOS knows the app handled the delivery.
 *
 * CRITICAL: Must be called within ~4-15 seconds of receiving onHealthKitDataChanged.
 * If not called, iOS will stop delivering background updates for this app.
 *
 * @param timeoutMs If no pending handler after this ms, resolve anyway (default 15000ms)
 */
export async function resolveBackgroundDelivery(timeoutMs = 15_000): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  if (!HealthKitObserverModule?.resolveBackgroundDelivery) return false;

  try {
    // Add a safety timeout — if JS is killed by iOS before calling this,
    // we don't want to hang forever waiting for a handler that may never come.
    const result = await Promise.race([
      HealthKitObserverModule.resolveBackgroundDelivery(),
      new Promise<{ resolved: boolean; reason?: string }>((resolve) =>
        setTimeout(() => resolve({ resolved: false, reason: 'timeout' }), timeoutMs)
      ),
    ]);
    return result?.resolved === true;
  } catch (e) {
    console.warn('[HealthKitObserverBridge] resolveBackgroundDelivery failed:', e);
    return false;
  }
}

/**
 * Returns current observer state from native.
 */
export async function getObserverStatus(): Promise<HealthKitObserverStatus | null> {
  if (Platform.OS !== 'ios') return null;
  if (!HealthKitObserverModule?.getStatus) return null;
  try {
    return await HealthKitObserverModule.getStatus();
  } catch {
    return null;
  }
}

/**
 * Subscribe to HealthKit data change events.
 * Native emits this when HKObserverQuery detects new data from Apple Watch.
 *
 * @param callback Called with the typeId that has new data
 * @returns Cleanup function (call to remove listener)
 */
export function onHealthKitDataChanged(
  callback: (event: HealthKitDataChangedEvent) => void
): () => void {
  const e = getEmitter();
  if (!e) return () => {};

  const sub = e.addListener('onHealthKitDataChanged', callback);
  return () => sub.remove();
}

/**
 * Subscribe to HealthKit observer errors.
 *
 * @param callback Called with error details
 * @returns Cleanup function
 */
export function onHealthKitObserverError(
  callback: (event: { error: string; timestamp: number }) => void
): () => void {
  const e = getEmitter();
  if (!e) return () => {};

  const sub = e.addListener('onHealthKitObserverError', callback);
  return () => sub.remove();
}
