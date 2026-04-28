/**
 * DeviceEventEmitter — shared event bus for device management.
 *
 * Events:
 *   'DEVICE_BLOCKED' — fired when a device is blocked from auto-reconnect.
 *     Payload: { deviceId: string }
 *   'DEVICE_STATE_CHANGED' — fired when a device's enabled/disabled state changes.
 *     Payload: { deviceId: string, enabled: boolean }
 *   'BULK_STATE_CHANGED' — fired when multiple device states are updated.
 *     Payload: { states: Record<string, boolean> }
 *
 * Usage:
 *   import { deviceEventEmitter } from '@/shared/events/DeviceEventEmitter';
 *
 *   // Listen (in BLE hook):
 *   const sub = deviceEventEmitter.addListener('DEVICE_BLOCKED', (e) => { blockDevice(e.deviceId); });
 *   return () => sub.remove();
 *
 *   // Emit (in DevicePersistenceService when user removes a device):
 *   deviceEventEmitter.emitDeviceBlocked({ deviceId: 'XX:XX:XX:XX:XX:XX' });
 */

import { type EmitterSubscription } from 'react-native';

// ─── Event Types ─────────────────────────────────────────────────────────────

export type DeviceBlockedEvent = {
  deviceId: string;
};

export type DeviceStateChangedEvent = {
  deviceId: string;
  enabled: boolean;
};

export type BulkStateChangedEvent = {
  states: Record<string, boolean>;
};

type DeviceBlockedListener = (event: DeviceBlockedEvent) => void;
type DeviceStateChangedListener = (event: DeviceStateChangedEvent) => void;
type BulkStateChangedListener = (event: BulkStateChangedEvent) => void;

type AnyListener = DeviceBlockedListener | DeviceStateChangedListener | BulkStateChangedListener;

// ─── Emitter Implementation ──────────────────────────────────────────────────

let _blockedListeners = new Set<DeviceBlockedListener>();
let _stateChangedListeners = new Set<DeviceStateChangedListener>();
let _bulkStateChangedListeners = new Set<BulkStateChangedListener>();

function safeCall<T>(listeners: Set<T>, fn: (l: T) => void) {
  for (const listener of listeners) {
    try {
      fn(listener as AnyListener as DeviceBlockedListener);
    } catch (err) {
      console.warn('[DeviceEventEmitter] listener threw:', err);
    }
  }
}

export const deviceEventEmitter = {
  /**
   * Emit that a device has been blocked from auto-reconnect.
   * Call this from DevicePersistenceService.unregisterDevice().
   */
  emitDeviceBlocked(event: DeviceBlockedEvent) {
    for (const listener of _blockedListeners) {
      try {
        listener(event);
      } catch (err) {
        console.warn('[DeviceEventEmitter] DEVICE_BLOCKED listener threw:', err);
      }
    }
  },

  /**
   * Emit that a device's enabled/disabled state has changed.
   * Call this from DeviceStateService when state changes.
   */
  emitDeviceStateChanged(event: DeviceStateChangedEvent) {
    for (const listener of _stateChangedListeners) {
      try {
        listener(event);
      } catch (err) {
        console.warn('[DeviceEventEmitter] DEVICE_STATE_CHANGED listener threw:', err);
      }
    }
  },

  /**
   * Emit that multiple device states have been updated.
   * Call this from DeviceStateService when bulk state changes.
   */
  emitBulkStateChanged(event: BulkStateChangedEvent) {
    for (const listener of _bulkStateChangedListeners) {
      try {
        listener(event);
      } catch (err) {
        console.warn('[DeviceEventEmitter] BULK_STATE_CHANGED listener threw:', err);
      }
    }
  },

  /**
   * Subscribe to device blocked events.
   */
  addBlockedListener(listener: DeviceBlockedListener): EmitterSubscription {
    _blockedListeners.add(listener);
    return {
      remove: () => _blockedListeners.delete(listener),
    } as unknown as EmitterSubscription;
  },

  /**
   * Subscribe to device state changed events.
   */
  addStateChangedListener(listener: DeviceStateChangedListener): EmitterSubscription {
    _stateChangedListeners.add(listener);
    return {
      remove: () => _stateChangedListeners.delete(listener),
    } as unknown as EmitterSubscription;
  },

  /**
   * Subscribe to bulk state changed events.
   */
  addBulkStateChangedListener(listener: BulkStateChangedListener): EmitterSubscription {
    _bulkStateChangedListeners.add(listener);
    return {
      remove: () => _bulkStateChangedListeners.delete(listener),
    } as unknown as EmitterSubscription;
  },

  /**
   * Remove all listeners. Useful for testing.
   */
  removeAllListeners() {
    _blockedListeners.clear();
    _stateChangedListeners.clear();
    _bulkStateChangedListeners.clear();
  },

  get listenerCount(): number {
    return _blockedListeners.size + _stateChangedListeners.size + _bulkStateChangedListeners.size;
  },
};
