/**
 * HealthKitBackgroundTask.ts
 *
 * Background task setup for HealthKit. In the Apple-compliant pattern,
 * background updates are delivered via HKObserverQuery + background delivery
 * (registered in HealthKitObserverModule), NOT via JS polling.
 *
 * This file now serves as a placeholder/adapter. The actual background
 * delivery is handled by HealthKitObserverBridge → native HealthKitObserverModule.
 *
 * HKObserverQuery is registered once when the user grants permissions.
 * When HealthKit detects new data, it wakes the app and emits
 * "onHealthKitDataChanged" → JS receives → fetches → inserts → syncs.
 */
import { Platform } from 'react-native';

export function initHealthKitBackgroundObservers(): void {
  if (Platform.OS !== 'ios') {
    console.warn('[HealthKitBackgroundTask] HealthKit only available on iOS');
    return;
  }

  // Observer registration is now handled by useHealthKitEdgeStream via
  // HealthKitObserverBridge.startObserving() when isAuthorized becomes true.
  // HKObserverQuery is long-running — it stays active across app launches
  // until explicitly stopped via HealthKitObserverBridge.stopObserving().
  console.log('[HealthKitBackgroundTask] Background observers delegated to HealthKitObserverBridge');
}
