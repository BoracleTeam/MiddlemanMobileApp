/**
 * MetricEventEmitter — shared event bus for reactive UI.
 *
 * Single Source of Truth: SQLite. All hardware/OS reads go into SQLite first.
 * This emitter is only the notification layer: it tells listeners
 * "new data has landed in the DB, please re-query".
 *
 * Events:
 *   'NEW_PAYLOADS_INSERTED' — fired after batchInsert succeeds.
 *     Payload: { metricType: string, timestamp: number, count: number, source: string }
 *
 *   'PIPELINE_STAGE_CHANGED' — fired when the data pipeline moves to a new stage.
 *     Payload: PipelineStageEvent
 *
 * Usage:
 *   import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
 *
 *   // Listen (in component):
 *   const sub = metricEventEmitter.addListener('NEW_PAYLOADS_INSERTED', (e) => { refresh(); });
 *   return () => sub.remove();
 *
 *   // Emit (in BLE stream or worker):
 *   metricEventEmitter.emitNewPayloads({ metricType, timestamp });
 *
 *   // Pipeline events:
 *   metricEventEmitter.emitPipelineStage({ stage: 'SYNCING', recordsCount: 5, latencyMs: 0 });
 */

import { type EmitterSubscription } from 'react-native';
import { Platform } from 'react-native';

// ─── Pipeline Stage Types ────────────────────────────────────────────────────

export type PipelineStage =
  | 'IDLE'          // No activity, all quiet
  | 'COLLECTING'    // Sensors actively collecting data (BLE scan, HK fetch)
  | 'QUEUED'        // Data written to SQLite, waiting for sync
  | 'SYNCING'       // HTTP upload in progress to backend
  | 'SYNCED'        // Backend acknowledged (HTTP 200 ACCEPTED/PARTIAL)
  | 'PROCESSING'    // Backend processing-service is handling the data
  | 'STORED'        // Backend storage-service confirmed persistence
  | 'ERROR'          // Any stage failed
  | 'OFFLINE';      // No network connectivity

export type PipelineStageEvent = {
  stage: PipelineStage;
  recordsCount: number;
  /** Latency in ms for SYNCING→SYNCED transitions */
  latencyMs: number;
  /** Human-readable message for this stage transition */
  message?: string;
  /** Error detail when stage === 'ERROR' */
  errorDetail?: string;
  /** Timestamp when this stage began */
  stageStartedAt: number;
};

// ─── Event Types ─────────────────────────────────────────────────────────────

type MetricInsertEvent = {
  metricType: string;
  timestamp: number;
  count: number;
  source: 'ble' | 'healthkit' | 'healthconnect' | 'manual' | 'worker';
};

type ListenerFn = (event: MetricInsertEvent | PipelineStageEvent) => void;

// ─── Emitter Implementation ──────────────────────────────────────────────────

let _emitter: ReturnType<typeof createEmitter> | null = null;

function getEmitter() {
  if (Platform.OS === 'ios') {
    // Use RCTDeviceEventEmitter for native cross-module events.
    // Fallback to a simple callback-based emitter for non-iOS.
  }
  // Simple callback-based emitter — works on all platforms, no native module needed.
  return _emitter ?? (_emitter = createEmitter());
}

const _listeners = new Set<ListenerFn>();

function createEmitter() {
  return {
    addListener(_event: string, listener: ListenerFn) {
      _listeners.add(listener);
      return {
        remove: () => _listeners.delete(listener),
      };
    },
  };
}

function emit(event: MetricInsertEvent | PipelineStageEvent, eventName: string) {
  for (const listener of _listeners) {
    try {
      listener(event as any);
    } catch (err) {
      console.warn(`[MetricEventEmitter] listener threw (${eventName}):`, err);
    }
  }
}

export const metricEventEmitter = {
  // ── Metric Insert Events ───────────────────────────────────────────────────

  /**
   * Emit that new payload(s) have been written to SQLite.
   * Call this from BLE stream, background worker, HealthKit sync — anywhere
   * data is inserted into the DB.
   */
  emitNewPayloads(event: Omit<MetricInsertEvent, 'timestamp' | 'count'> & { timestamp?: number; count?: number }) {
    const fullEvent: MetricInsertEvent = {
      metricType: event.metricType,
      timestamp: event.timestamp ?? Date.now(),
      count: event.count ?? 1,
      source: event.source,
    };
    emit(fullEvent, 'NEW_PAYLOADS_INSERTED');
  },

  /**
   * Emit that the pipeline has moved to a new stage.
   * Call this from SyncManager, BLE stream, HealthKit sync — anywhere
   * the pipeline transitions stages.
   *
   * @param stage   - The new pipeline stage
   * @param extras  - Additional metadata (records count, latency, message, error)
   */
  emitPipelineStage(
    stage: PipelineStage,
    extras?: Partial<Omit<PipelineStageEvent, 'stage'>>
  ) {
    const event: PipelineStageEvent = {
      stage,
      recordsCount: extras?.recordsCount ?? 0,
      latencyMs: extras?.latencyMs ?? 0,
      message: extras?.message,
      errorDetail: extras?.errorDetail,
      stageStartedAt: extras?.stageStartedAt ?? Date.now(),
    };
    emit(event, 'PIPELINE_STAGE_CHANGED');
  },

  /**
   * Convenience: emit COLLECTING stage when sensor activity is detected.
   */
  emitCollecting(count = 1, source?: string) {
    this.emitPipelineStage('COLLECTING', {
      recordsCount: count,
      message: source ? `Collecting from ${source}` : 'Sensor data arriving',
    });
  },

  /**
   * Convenience: emit QUEUED stage when data is written to SQLite.
   */
  emitQueued(count: number) {
    this.emitPipelineStage('QUEUED', {
      recordsCount: count,
      message: `${count} record${count !== 1 ? 's' : ''} queued in SQLite`,
    });
  },

  /**
   * Convenience: emit SYNCING stage when HTTP upload begins.
   */
  emitSyncing(count: number) {
    this.emitPipelineStage('SYNCING', {
      recordsCount: count,
      message: `Uploading ${count} record${count !== 1 ? 's' : ''} to backend`,
    });
  },

  /**
   * Convenience: emit SYNCED stage when backend acknowledges.
   */
  emitSynced(count: number, latencyMs: number) {
    this.emitPipelineStage('SYNCED', {
      recordsCount: count,
      latencyMs,
      message: `${count} record${count !== 1 ? 's' : ''} synced in ${latencyMs}ms`,
    });
  },

  /**
   * Convenience: emit ERROR stage.
   */
  emitError(message: string, detail?: string) {
    this.emitPipelineStage('ERROR', {
      recordsCount: 0,
      message,
      errorDetail: detail,
    });
  },

  /**
   * Subscribe to all events.
   * Returns an EmitterSubscription-compatible object with a `remove()` method.
   */
  addListener(listener: ListenerFn): EmitterSubscription {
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
