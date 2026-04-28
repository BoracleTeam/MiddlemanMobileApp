/**
 * DeviceStateService
 *
 * Single source of truth for BLE device enabled/disabled state.
 *
 * Architecture:
 * - This is a singleton service that maintains an in-memory Map of device states
 * - All reads (BackgroundMonitor, UI) come from this service
 * - All writes (user toggles, disconnect) go through this service
 * - SQLite is the persistence layer but NOT the source of truth at runtime
 * - Uses deviceEventEmitter for cross-module communication
 *
 * This separation ensures:
 * 1. BackgroundMonitor always has the latest state without re-querying SQLite
 * 2. UI state updates are immediate and reliable
 * 3. No race conditions between sync and UI updates
 */

import { deviceEventEmitter } from '@/shared/events/DeviceEventEmitter';
import { devicePersistenceService } from './DevicePersistenceService';

class DeviceStateServiceImpl {
  private static instance: DeviceStateServiceImpl | null = null;
  /** In-memory state: deviceId -> enabled */
  private deviceStates = new Map<string, boolean>();
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  static getInstance(): DeviceStateServiceImpl {
    if (!DeviceStateServiceImpl.instance) {
      DeviceStateServiceImpl.instance = new DeviceStateServiceImpl();
    }
    return DeviceStateServiceImpl.instance;
  }

  /**
   * Initialize by loading state from SQLite.
   * Safe to call multiple times - subsequent calls return immediately.
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) {
      await this.initPromise;
      return;
    }

    this.initPromise = (async () => {
      console.log('[DeviceStateService] Initializing from SQLite...');
      try {
        const devices = await devicePersistenceService.getRegisteredDevices();

        for (const device of devices) {
          if (device.sourceType === 'ble') {
            this.deviceStates.set(device.id, device.enabled);
          }
        }
        console.log(`[DeviceStateService] Loaded ${this.deviceStates.size} BLE device states`);
        this.initialized = true;
      } catch (err) {
        console.error('[DeviceStateService] Failed to initialize:', err);
        throw err;
      }
    })();

    await this.initPromise;
  }

  /**
   * Check if a device is enabled.
   * Returns true by default if device is not in memory yet.
   */
  isEnabled(deviceId: string): boolean {
    const enabled = this.deviceStates.get(deviceId);
    // Default to enabled if we haven't seen this device yet
    return enabled ?? true;
  }

  /**
   * Get all device states.
   */
  getAllStates(): Map<string, boolean> {
    return new Map(this.deviceStates);
  }

  /**
   * Get enabled device IDs only (for BackgroundMonitor).
   */
  getEnabledDeviceIds(): string[] {
    const enabled: string[] = [];
    for (const [id, isEnabled] of this.deviceStates) {
      if (isEnabled) {
        enabled.push(id);
      }
    }
    return enabled;
  }

  /**
   * Set device enabled/disabled state.
   * Updates both in-memory state AND SQLite.
   * Emits stateChanged event for subscribers.
   */
  async setEnabled(deviceId: string, enabled: boolean): Promise<void> {
    // Update in-memory state FIRST (before SQLite)
    this.deviceStates.set(deviceId, enabled);

    // Persist to SQLite
    await devicePersistenceService.setDeviceEnabled(deviceId, enabled);

    // Emit event for BackgroundMonitor and other subscribers
    deviceEventEmitter.emitDeviceStateChanged({ deviceId, enabled });
    console.log(`[DeviceStateService] Device ${deviceId} set to enabled=${enabled}`);
  }

  /**
   * Bulk update device states (e.g., on app start after loading from backend).
   * Does NOT persist to SQLite - assumes data is already in SQLite.
   */
  setStates(states: Map<string, boolean>): void {
    for (const [id, enabled] of states) {
      this.deviceStates.set(id, enabled);
    }
    // Emit bulk event
    const statesRecord: Record<string, boolean> = {};
    for (const [id, enabled] of states) {
      statesRecord[id] = enabled;
    }
    deviceEventEmitter.emitBulkStateChanged({ states: statesRecord });
    console.log(`[DeviceStateService] Bulk updated ${states.size} device states`);
  }

  /**
   * Remove a device from state tracking.
   */
  removeDevice(deviceId: string): void {
    this.deviceStates.delete(deviceId);
    deviceEventEmitter.emitDeviceStateChanged({ deviceId, enabled: false });
  }

  /**
   * Get debug info.
   */
  getDebugInfo(): Record<string, unknown> {
    const states: Record<string, boolean> = {};
    for (const [id, enabled] of this.deviceStates) {
      states[id] = enabled;
    }
    return {
      initialized: this.initialized,
      deviceCount: this.deviceStates.size,
      states,
    };
  }
}

// Export singleton
export const deviceStateService = DeviceStateServiceImpl.getInstance();
