import { Platform } from 'react-native';
import {
  requestAuthorization,
  enableBackgroundDelivery,
  authorizationStatusFor,
  AuthorizationStatus,
} from '@kingstinct/react-native-healthkit';
import { QUANTITY_TYPES } from '../adapters/UniversalHealthKitAdapter';

/** Mapping from HK quantity type identifiers to DeviceMetricKind */
const HK_TYPE_TO_KIND: Record<string, string> = {
  HKQuantityTypeIdentifierHeartRate: 'heart',
  HKQuantityTypeIdentifierRestingHeartRate: 'heart',
  HKQuantityTypeIdentifierWalkingHeartRateAverage: 'heart',
  HKQuantityTypeIdentifierBloodPressureSystolic: 'pressure',
  HKQuantityTypeIdentifierBloodPressureDiastolic: 'pressure',
  HKQuantityTypeIdentifierOxygenSaturation: 'spo2',
  HKQuantityTypeIdentifierBodyTemperature: 'temperature',
  HKQuantityTypeIdentifierRespiratoryRate: 'heart',
  HKQuantityTypeIdentifierStepCount: 'steps',
  HKQuantityTypeIdentifierDistanceWalkingRunning: 'steps',
  HKQuantityTypeIdentifierActiveEnergyBurned: 'calories',
  HKQuantityTypeIdentifierBasalEnergyBurned: 'calories',
  HKQuantityTypeIdentifierFlightsClimbed: 'steps',
  HKQuantityTypeIdentifierHeartRateVariabilitySDNN: 'heart',
};

/** HK category types (not in QUANTITY_TYPES) */
const HK_CATEGORY_TYPES = [
  'HKCategoryTypeIdentifierSleepAnalysis',
  'HKCategoryTypeIdentifierAppleStandHour',
];

/** HK category type to DeviceMetricKind mapping */
const HK_CATEGORY_TYPE_TO_KIND: Record<string, string> = {
  HKCategoryTypeIdentifierSleepAnalysis: 'sleep',
};

// HealthKit availability flag - set to true when module is available
let HealthKitAvailable = false;

function initializeHealthKit() {
  if (HealthKitAvailable) return;
  
  if (Platform.OS === 'ios') {
    HealthKitAvailable = true;
  }
}

export class HealthKitManagerService {
  private readonly toRead = QUANTITY_TYPES;

  constructor() {
    initializeHealthKit();
  }

  /**
   * Request read permissions for all needed HealthKit metrics.
   */
  public async requestPermissions(): Promise<boolean> {
    if (!HealthKitAvailable) {
      console.warn('[HealthKitManagerService] HealthKit not available on this platform');
      return false;
    }

    try {
      const status = await requestAuthorization({ read: this.toRead } as any);
      // Authorization success if we get to this point without throwing.
      return true;
    } catch (e) {
      console.error('[HealthKitManagerService] Error requesting permissions', e);
      return false;
    }
  }

  /**
   * Determine authorization state. True if we are allowed to read tracking data.
   */
  public async getAuthorizationStatus(): Promise<boolean> {
    if (!HealthKitAvailable) {
      return false;
    }

    try {
      const status = await authorizationStatusFor('HKQuantityTypeIdentifierHeartRate');
      return status === AuthorizationStatus.sharingAuthorized;
    } catch {
      return false;
    }
  }

  /**
   * Returns the list of DeviceMetricKind values for which the user has granted
   * read permission. Reads authorization status per type and maps to metric kinds.
   */
  public async getGrantedMetricTypes(): Promise<string[]> {
    try {
      const kinds = new Set<string>();

      // Check quantity types
      for (const typeId of this.toRead) {
        try {
          const status = await authorizationStatusFor(typeId as any);
          if (status === AuthorizationStatus.sharingAuthorized) {
            const kind = HK_TYPE_TO_KIND[typeId];
            if (kind) kinds.add(kind);
          }
        } catch {
          // Silently ignore per-type errors
        }
      }

      // Check category types
      for (const typeId of HK_CATEGORY_TYPES) {
        try {
          const status = await authorizationStatusFor(typeId as any);
          if (status === AuthorizationStatus.sharingAuthorized) {
            const kind = HK_CATEGORY_TYPE_TO_KIND[typeId];
            if (kind) kinds.add(kind);
          }
        } catch {
          // Silently ignore per-type errors
        }
      }

      return Array.from(kinds);
    } catch (err) {
      console.error('[HealthKitManagerService] getGrantedMetricTypes error:', err);
      return [];
    }
  }

  /**
   * Registers observers to wake up the app when new metrics are pushed into HealthKit.
   */
  public async setupBackgroundDelivery(): Promise<void> {
    if (!HealthKitAvailable) {
      console.warn('[HealthKitManagerService] HealthKit not available on this platform');
      return;
    }

    try {
      if (globalThis) {
        (globalThis as any).__HEALTHKIT_BACKGROUND_DELIVERY_ENABLED__ = true;
      }
      
      console.log('[HealthKitManagerService] Setting up background deliveries for health types...');
      const promises = this.toRead.map(metric => enableBackgroundDelivery(metric as any, 1)); // 1 is UpdateFrequency.immediate
      await Promise.allSettled(promises);
      
      console.log('[HealthKitManagerService] Background deliveries setup completed.');
    } catch (error) {
      console.error('[HealthKitManagerService] Failed to enable background delivery', error);
      if (globalThis) {
        (globalThis as any).__HEALTHKIT_BACKGROUND_DELIVERY_ENABLED__ = false;
      }
    }
  }
}
