import { Platform } from 'react-native';
import { UniversalHealthKitAdapter, type HealthKitQuantitySample, QUANTITY_TYPES } from '@/domains/healthkit/adapters/UniversalHealthKitAdapter';
import { getSharedPayloadStore, getSharedSyncManagerAsync } from '@/shared/storage/syncRuntime';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
import { getAuthCredentials } from '@/services/tokenManager';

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
  if (!HealthKitBackgroundAvailable) {
    initializeHealthKitBackground();
  }

  if (!HealthKitBackgroundAvailable) {
    console.warn('[HealthKitBackgroundTask] HealthKit not available on this platform');
    return;
  }

  console.log('[HealthKitBackgroundTask] Registering background observers for foreground and headless delivery...');
  
  BACKGROUND_TASK_TYPES.forEach((typeId) => {
    try {
      subscribeToChanges(typeId as any, async () => {
        console.log(`[HealthKitBackgroundTask] OS trigger received for ${typeId}`);
        try {
          const credentials = await getAuthCredentials();
          const userId = credentials?.userId?.trim();
          if (!userId) {
            console.log(`[HealthKitBackgroundTask] Skip ${typeId}: no signed-in user`);
            return;
          }

          const store = getSharedPayloadStore();
          // Ensure store is ready in case app awoke in background
          await store.init();
          
          // Fetch new data
          const sample = (await getMostRecentQuantitySample(typeId as any)) as unknown as HealthKitQuantitySample | null;
          if (!sample) return;

          // Map it optimally
          const payload = UniversalHealthKitAdapter.mapQuantitySample(typeId as any, sample);
          
          // Save directly to disk (SQLite) — skip contract validation since HealthKit
          // may use metric types not yet in BORACLE_PAYLOAD_CONTRACTS.
          await store.batchInsert([payload], { skipContractValidation: true });

          // Emit event so reactive UI re-queries SQLite immediately.
          metricEventEmitter.emitNewPayloads({
            metricType: payload.metric_type,
            timestamp: Date.now(),
            source: 'worker',
          });

          // Trigger immediate flush to backend (if network allows) to guarantee Phase 4 Backend delivery
          const syncManager = await getSharedSyncManagerAsync();
          await syncManager.flushOnce();
          
          console.log(`[HealthKitBackgroundTask] Successfully mapped and stored background sample for ${typeId}`);
        } catch (e: any) {
          if (!e.message?.includes('Authorization')) {
            console.log(`[HealthKitBackgroundTask] Failed processing trigger for ${typeId}`);
          }
        }
      });
    } catch (e: any) {
      if (!e.message?.includes('Authorization')) {
         console.log(`[HealthKitBackgroundTask] Error setting up subscriber for ${typeId}`);
      }
    }
  });
}
