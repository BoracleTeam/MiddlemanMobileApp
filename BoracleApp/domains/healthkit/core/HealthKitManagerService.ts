import { 
  requestAuthorization, 
  enableBackgroundDelivery, 
  authorizationStatusFor,
  AuthorizationStatus
} from '@kingstinct/react-native-healthkit';
import { QUANTITY_TYPES } from '../adapters/UniversalHealthKitAdapter';

export class HealthKitManagerService {
  private readonly toRead = QUANTITY_TYPES;

  /**
   * Request read permissions for all needed HealthKit metrics.
   */
  public async requestPermissions(): Promise<boolean> {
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
