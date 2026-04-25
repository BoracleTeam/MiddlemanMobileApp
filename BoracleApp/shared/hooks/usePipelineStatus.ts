/**
 * usePipelineStatus — tracks the real-time data pipeline stage on mobile.
 *
 * Pipeline stages (mobile-observable):
 *   IDLE       — No activity; system is quiet
 *   COLLECTING — Sensors actively collecting (BLE scan, HealthKit fetch in progress)
 *   QUEUED     — Data written to SQLite, waiting for sync
 *   SYNCING    — HTTP upload in flight to /processing/ingest/v1
 *   SYNCED     — Backend acknowledged (HTTP ACCEPTED / PARTIAL)
 *   ERROR      — Any stage failed
 *
 * Stage transitions:
 *   any → COLLECTING   : emitted when HealthKit/BLE activity detected
 *   COLLECTING → QUEUED : auto after 500ms quiet (data landed in SQLite)
 *   any → SYNCING      : emitted when forceSync / auto-sync begins
 *   SYNCING → SYNCED   : emitted when backend returns ACCEPTED/PARTIAL
 *   SYNCING → ERROR    : emitted on network/API failure
 *   SYNCED/ERROR → IDLE: auto after 8s on the stage
 *
 * Metrics tracked per sync cycle:
 *   recordsCount  — number of records in this sync batch
 *   latencyMs     — round-trip time from SYNCING start to SYNCED
 *   stageHistory  — last N stage transitions for debugging
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { metricEventEmitter, type PipelineStage, type PipelineStageEvent } from '@/shared/events/MetricEventEmitter';

const STAGE_AUTO_RESET_MS = 8_000;   // Fall back to IDLE after this long on SYNCED/ERROR
const COLLECTING_TIMEOUT_MS = 2_000;  // Auto-transition COLLECTING → QUEUED if no new event

const STAGE_PRIORITY: Record<PipelineStage, number> = {
  ERROR: 10,
  SYNCING: 9,
  COLLECTING: 8,
  QUEUED: 7,
  SYNCED: 6,
  PROCESSING: 5,
  STORED: 5,
  OFFLINE: 4,
  IDLE: 0,
};

export type PipelineStatus = {
  stage: PipelineStage;
  recordsCount: number;
  latencyMs: number;
  message: string;
  errorDetail: string | undefined;
  stageStartedAt: number;
  stageHistory: PipelineStageEntry[];
  isActive: boolean;        // true if stage is "in progress" (pulsing)
};

export type PipelineStageEntry = {
  stage: PipelineStage;
  timestamp: number;
  recordsCount: number;
  message: string;
};

const MAX_HISTORY = 20;

export function usePipelineStatus() {
  const [status, setStatus] = useState<PipelineStatus>({
    stage: 'IDLE',
    recordsCount: 0,
    latencyMs: 0,
    message: '',
    errorDetail: undefined,
    stageStartedAt: Date.now(),
    stageHistory: [],
    isActive: false,
  });

  const stageHistoryRef = useRef<PipelineStageEntry[]>([]);
  const syncingStartRef = useRef<number | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const collectingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const pushHistory = useCallback((entry: PipelineStageEntry) => {
    stageHistoryRef.current = [entry, ...stageHistoryRef.current].slice(0, MAX_HISTORY);
  }, []);

  const scheduleAutoReset = useCallback((ms: number) => {
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => {
      if (!mountedRef.current) return;
      setStatus(prev => {
        if (prev.stage === 'IDLE') return prev;
        const entry: PipelineStageEntry = {
          stage: 'IDLE',
          timestamp: Date.now(),
          recordsCount: prev.recordsCount,
          message: 'Auto-reset to idle',
        };
        pushHistory(entry);
        return { ...prev, stage: 'IDLE', isActive: false, message: 'System idle' };
      });
    }, ms);
  }, [pushHistory]);

  const scheduleCollectingTimeout = useCallback(() => {
    if (collectingTimerRef.current) clearTimeout(collectingTimerRef.current);
    collectingTimerRef.current = setTimeout(() => {
      if (!mountedRef.current) return;
      setStatus(prev => {
        if (prev.stage !== 'COLLECTING') return prev;
        const entry: PipelineStageEntry = {
          stage: 'QUEUED',
          timestamp: Date.now(),
          recordsCount: prev.recordsCount,
          message: 'Data queued',
        };
        pushHistory(entry);
        return { ...prev, stage: 'QUEUED', isActive: true, message: 'Data queued in SQLite' };
      });
    }, COLLECTING_TIMEOUT_MS);
  }, [pushHistory]);

  // ── Pipeline Stage Event Handler ───────────────────────────────────────────────
  const handlePipelineEvent = useCallback((event: PipelineStageEvent) => {
    if (!mountedRef.current) return;

    const entry: PipelineStageEntry = {
      stage: event.stage,
      timestamp: event.stageStartedAt,
      recordsCount: event.recordsCount,
      message: event.message ?? stageLabel(event.stage),
    };

    // Compute round-trip latency for SYNCED
    let latencyMs = event.latencyMs;
    if (event.stage === 'SYNCED' && syncingStartRef.current != null) {
      latencyMs = Date.now() - syncingStartRef.current;
      syncingStartRef.current = null;
    }

    const isActive = isPulsingStage(event.stage);

    // Cancel pending timers
    if (resetTimerRef.current) { clearTimeout(resetTimerRef.current); resetTimerRef.current = null; }
    if (collectingTimerRef.current) { clearTimeout(collectingTimerRef.current); collectingTimerRef.current = null; }

    if (event.stage === 'SYNCING') {
      syncingStartRef.current = Date.now();
      scheduleAutoReset(STAGE_AUTO_RESET_MS);
    } else if (event.stage === 'SYNCED' || event.stage === 'ERROR' || event.stage === 'OFFLINE') {
      scheduleAutoReset(STAGE_AUTO_RESET_MS);
    } else if (event.stage === 'COLLECTING') {
      scheduleCollectingTimeout();
    }

    pushHistory(entry);

    setStatus(prev => ({
      stage: event.stage,
      recordsCount: event.recordsCount ?? prev.recordsCount,
      latencyMs,
      message: event.message ?? stageLabel(event.stage),
      errorDetail: event.errorDetail,
      stageStartedAt: event.stageStartedAt,
      stageHistory: [...stageHistoryRef.current],
      isActive,
    }));
  }, [pushHistory, scheduleAutoReset, scheduleCollectingTimeout]);

  // ── Metric Insert Event Handler ───────────────────────────────────────────────
  const handleInsertEvent = useCallback((
    _event: { metricType: string; timestamp: number; count: number; source: string }
  ) => {
    if (!mountedRef.current) return;
    setStatus(prev => {
      // Only emit COLLECTING if we're currently IDLE or already COLLECTING
      // (avoid re-emitting if we're in the middle of a sync cycle)
      if (prev.stage === 'IDLE' || prev.stage === 'QUEUED') {
        const entry: PipelineStageEntry = {
          stage: 'COLLECTING',
          timestamp: Date.now(),
          recordsCount: _event.count,
          message: `Collecting from ${_event.source}`,
        };
        pushHistory(entry);

        if (collectingTimerRef.current) clearTimeout(collectingTimerRef.current);
        collectingTimerRef.current = setTimeout(() => {
          if (!mountedRef.current) return;
          setStatus(p => {
            if (p.stage !== 'COLLECTING') return p;
            const qEntry: PipelineStageEntry = {
              stage: 'QUEUED', timestamp: Date.now(),
              recordsCount: p.recordsCount, message: 'Data queued',
            };
            pushHistory(qEntry);
            return { ...p, stage: 'QUEUED', isActive: true, message: 'Data queued in SQLite' };
          });
        }, COLLECTING_TIMEOUT_MS);

        return {
          ...prev,
          stage: 'COLLECTING' as PipelineStage,
          recordsCount: prev.recordsCount + _event.count,
          stageStartedAt: Date.now(),
          stageHistory: [...stageHistoryRef.current],
          isActive: true,
          message: `Collecting from ${_event.source}`,
        };
      }
      // If already COLLECTING, just increment count
      if (prev.stage === 'COLLECTING') {
        return {
          ...prev,
          recordsCount: prev.recordsCount + _event.count,
        };
      }
      return prev;
    });
  }, [pushHistory]);

  // ── Mount / unmount ──────────────────────────────────────────────────────────
  useEffect(() => {
    mountedRef.current = true;

    const pSub = metricEventEmitter.addListener((event: any) => {
      if (event && typeof event === 'object' && 'stage' in event && 'stageStartedAt' in event) {
        handlePipelineEvent(event as PipelineStageEvent);
      } else if (event && typeof event === 'object' && 'metricType' in event) {
        handleInsertEvent(event as any);
      }
    });

    return () => {
      mountedRef.current = false;
      pSub.remove();
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      if (collectingTimerRef.current) clearTimeout(collectingTimerRef.current);
    };
  }, [handlePipelineEvent, handleInsertEvent]);

  // ── Public API ───────────────────────────────────────────────────────────────
  const recordCollecting = useCallback((count = 1, source = 'sensor') => {
    metricEventEmitter.emitCollecting(count, source);
  }, []);

  const recordSyncing = useCallback((count: number) => {
    metricEventEmitter.emitSyncing(count);
  }, []);

  const recordSynced = useCallback((count: number, latencyMs: number) => {
    metricEventEmitter.emitSynced(count, latencyMs);
  }, []);

  const recordError = useCallback((message: string, detail?: string) => {
    metricEventEmitter.emitError(message, detail);
  }, []);

  return {
    ...status,
    recordCollecting,
    recordSyncing,
    recordSynced,
    recordError,
  };
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

/** Stages that should show a pulsing animation */
export function isPulsingStage(stage: PipelineStage): boolean {
  return stage === 'COLLECTING' || stage === 'SYNCING';
}

/** Stages that are "terminal" and don't pulse */
export function isTerminalStage(stage: PipelineStage): boolean {
  return stage === 'SYNCED' || stage === 'ERROR' || stage === 'OFFLINE' || stage === 'IDLE';
}

/** Human-readable label for each stage (for i18n keys) */
export function stageLabel(stage: PipelineStage): string {
  switch (stage) {
    case 'IDLE':       return 'IDLE';
    case 'COLLECTING': return 'COLLECTING';
    case 'QUEUED':     return 'QUEUED';
    case 'SYNCING':    return 'SYNCING';
    case 'SYNCED':     return 'SYNCED';
    case 'PROCESSING':  return 'PROCESSING';
    case 'STORED':     return 'STORED';
    case 'ERROR':      return 'ERROR';
    case 'OFFLINE':    return 'OFFLINE';
  }
}

/** Icon name for each stage */
export function stageIcon(stage: PipelineStage): string {
  switch (stage) {
    case 'IDLE':       return 'radio-button-unchecked';
    case 'COLLECTING': return 'sensors';
    case 'QUEUED':     return 'storage';
    case 'SYNCING':    return 'sync';
    case 'SYNCED':     return 'check-circle';
    case 'PROCESSING': return 'memory';
    case 'STORED':     return 'cloud-done';
    case 'ERROR':      return 'error';
    case 'OFFLINE':    return 'wifi-off';
  }
}

/** Color for each stage */
export function stageColor(stage: PipelineStage): string {
  switch (stage) {
    case 'IDLE':       return '#9ca3af';  // gray-400
    case 'COLLECTING': return '#38bdf8';  // sky-400 (active blue)
    case 'QUEUED':     return '#fbbf24';  // amber-400 (pending yellow)
    case 'SYNCING':    return '#a78bfa';  // violet-400 (uploading purple)
    case 'SYNCED':     return '#4ade80';  // green-400 (success)
    case 'PROCESSING': return '#f472b6';  // pink-400 (processing)
    case 'STORED':     return '#34d399';  // emerald-400 (stored)
    case 'ERROR':      return '#f87171';  // red-400
    case 'OFFLINE':    return '#f97316';  // orange-400
  }
}
