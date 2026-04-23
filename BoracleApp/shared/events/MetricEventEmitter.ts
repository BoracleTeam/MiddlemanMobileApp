/**
 * MetricEventEmitter — shared event bus for reactive UI.
 *
 * Single Source of Truth: SQLite. All hardware/OS reads go into SQLite first.
 * This emitter is only the notification layer: it tells listeners
 * "new data has landed in the DB, please re-query".
 *
 * Events:
 *   'NEW_PAYLOADS_INSERTED' — fired after batchInsert succeeds.
 *                           Payload: { metricType: string, timestamp: number }
 *                           The UI should re-query SQLite for this metric.
 *
 * Usage:
 *   import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
 *   import { emitter } from 'react-native';  // DeviceEventEmitter
 *
 *   // Listen (in component):
 *   const sub = emitter.addListener('NEW_PAYLOADS_INSERTED', (e) => { refresh(); });
 *   return () => sub.remove();
 *
 *   // Emit (in BLE stream or worker):
 *   metricEventEmitter.emitNewPayloads({ metricType, timestamp });
 */

import { type EmitterSubscription } from 'react-native';
import { NativeEventEmitter, Platform } from 'react-native';

let _emitter: ReturnType<NativeEventEmitter['addListener']> | null = null;

function getEmitter() {
  if (Platform.OS === 'ios') {
    // Use RCTDeviceEventEmitter for native cross-module events.
    // Fallback to a simple callback-based emitter for non-iOS.
  }
  // Simple callback-based emitter — works on all platforms, no native module needed.
  return _emitter ?? (_emitter = createEmitter());
}

type MetricInsertEvent = {
  metricType: string;
  timestamp: number;
  source: 'ble' | 'healthkit' | 'healthconnect' | 'manual' | 'worker';
};

type Listener = (event: MetricInsertEvent) => void;

const _listeners = new Set<Listener>();

function createEmitter() {
  return {
    addListener(_event: string, listener: Listener) {
      _listeners.add(listener);
      return {
        remove: () => _listeners.delete(listener),
      };
    },
  };
}

export const metricEventEmitter = {
  /**
   * Emit that new payload(s) have been written to SQLite.
   * Call this from BLE stream, background worker, HealthKit sync — anywhere
   * data is inserted into the DB.
   */
  emitNewPayloads(event: MetricInsertEvent) {
    for (const listener of _listeners) {
      try {
        listener(event);
      } catch (err) {
        console.warn('[MetricEventEmitter] listener threw:', err);
      }
    }
  },

  /**
   * Subscribe to new payload events.
   * Returns an EmitterSubscription-compatible object with a `remove()` method.
   */
  addListener(listener: Listener): EmitterSubscription {
    _listeners.add(listener);
    return {
      remove: () => {
        _listeners.delete(listener);
      },
    } as unknown as EmitterSubscription;
  },

  /** Remove all listeners. Useful for testing. */
  removeAllListeners() {
    _listeners.clear();
  },

  get listenerCount(): number {
    return _listeners.size;
  },
};
