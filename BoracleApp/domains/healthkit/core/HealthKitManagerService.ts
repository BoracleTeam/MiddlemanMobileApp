import { Platform } from 'react-native';
import { QUANTITY_TYPES } from '../adapters/UniversalHealthKitAdapter';

// Lazy load HealthKit (only on iOS, and only if available)
let requestAuthorization: any;
let enableBackgroundDelivery: any;
let authorizationStatusFor: any;
let AuthorizationStatus: any;
let HealthKitAvailable = false;

function initializeHealthKit() {
  if (HealthKitAvailable) return;
  
  if (Platform.OS === 'ios') {
    try {
      const hk = require('@kingstinct/react-native-healthkit');
      requestAuthorization = hk.requestAuthorization;
      enableBackgroundDelivery = hk.enableBackgroundDelivery;
      authorizationStatusFor = hk.authorizationStatusFor;
      AuthorizationStatus = hk.AuthorizationStatus;
      HealthKitAvailable = true;
    } catch (error) {
      console.warn('[HealthKitManagerService] HealthKit not available', error);
      HealthKitAvailable = false;
    }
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
