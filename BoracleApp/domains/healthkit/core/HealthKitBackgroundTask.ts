import { Platform } from 'react-native';
import { type HealthKitQuantitySample, QUANTITY_TYPES } from '@/domains/healthkit/adapters/UniversalHealthKitAdapter';

// Cumulative / monotonically-increasing metric types that should NOT be stored as
// separate records — only the latest value matters. Re-inserting them repeatedly
// would create duplicate cumulative snapshots that inflate totals when summed.
const CUMULATIVE_TYPES = new Set([
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
  'HKQuantityTypeIdentifierDistanceCycling',
  'HKQuantityTypeIdentifierFlightsClimbed',
  'HKQuantityTypeIdentifierActiveEnergyBurned',
  'HKQuantityTypeIdentifierBasalEnergyBurned',
]);

// These types need both systolic + diastolic together. Store them via the edge
// stream's manual poll only so we control the pairing logic.
const PAIRED_TYPES = new Set([
  'HKQuantityTypeIdentifierBloodPressureSystolic',
  'HKQuantityTypeIdentifierBloodPressureDiastolic',
]);

// Run the background task only for non-cumulative, non-paired metric types.
const BACKGROUND_TASK_TYPES = QUANTITY_TYPES.filter(
  (t) => !CUMULATIVE_TYPES.has(t) && !PAIRED_TYPES.has(t)
);

export function initHealthKitBackgroundObservers() {
  if (Platform.OS !== 'ios') {
    console.warn('[HealthKitBackgroundTask] HealthKit only available on iOS');
    return;
  }

  console.log('[HealthKitBackgroundTask] Registering background observers for foreground and headless delivery...');
  
  BACKGROUND_TASK_TYPES.forEach((typeId) => {
    try {
      // Note: These functions need to be imported from the healthkit adapter
      // For now, just log that we're skipping this setup
      console.log(`[HealthKitBackgroundTask] Would setup observer for ${typeId}`);
    } catch (e: any) {
      if (!e.message?.includes('Authorization')) {
         console.log(`[HealthKitBackgroundTask] Error setting up subscriber for ${typeId}`);
      }
    }
  });
}
