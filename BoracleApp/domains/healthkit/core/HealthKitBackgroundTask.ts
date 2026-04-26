import { Platform } from 'react-native';
import { UniversalHealthKitAdapter, type HealthKitQuantitySample, QUANTITY_TYPES } from '@/domains/healthkit/adapters/UniversalHealthKitAdapter';
import { getSharedPayloadStore, getSharedSyncManager } from '@/shared/storage/syncRuntime';
import { getAuthCredentials } from '@/services/tokenManager';

// Lazy load HealthKit
let subscribeToChanges: any;
let getMostRecentQuantitySample: any;
let HealthKitBackgroundAvailable = false;

function initializeHealthKitBackground() {
  if (HealthKitBackgroundAvailable) return;
  
  if (Platform.OS === 'ios') {
    try {
      const hk = require('@kingstinct/react-native-healthkit');
      subscribeToChanges = hk.subscribeToChanges;
      getMostRecentQuantitySample = hk.getMostRecentQuantitySample;
      HealthKitBackgroundAvailable = true;
    } catch (error) {
      console.warn('[HealthKitBackgroundTask] HealthKit not available', error);
      HealthKitBackgroundAvailable = false;
    }
  }
}

export function initHealthKitBackgroundObservers() {
  if (!HealthKitBackgroundAvailable) {
    initializeHealthKitBackground();
  }

  if (!HealthKitBackgroundAvailable) {
    console.warn('[HealthKitBackgroundTask] HealthKit not available on this platform');
    return;
  }

  console.log('[HealthKitBackgroundTask] Registering background observers for foreground and headless delivery...');
  
  QUANTITY_TYPES.forEach((typeId) => {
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
          
          // Save directly to disk (SQLite)
          await store.batchInsert([payload]);
          
          // Trigger immediate flush to backend (if network allows) to guarantee Phase 4 Backend delivery
          const syncManager = getSharedSyncManager();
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
