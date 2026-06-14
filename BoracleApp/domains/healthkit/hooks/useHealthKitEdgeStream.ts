import { Platform, AppState, AppStateStatus } from 'react-native';
import { useState, useCallback, useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useHealthkitAuthorization, AuthorizationStatus, getMostRecentQuantitySample, queryQuantitySamples, queryStatisticsForQuantity } from '@kingstinct/react-native-healthkit';
import { UniversalHealthKitAdapter, type HealthKitQuantitySample, QUANTITY_TYPES } from '../adapters/UniversalHealthKitAdapter';
import {
  getSharedPayloadStore,
  getSharedSyncManagerAsync,
  uploadHealthKitPayloadsDirect,
} from '@/shared/storage/syncRuntime';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import {
  startObserving,
  stopObserving,
  resolveBackgroundDelivery,
  onHealthKitDataChanged,
  onHealthKitObserverError,
} from '../core/HealthKitObserverBridge';
import {
  registerBackgroundTasks,
  scheduleProcessingTask,
  scheduleRefreshTask,
  cancelAllTasks,
  setupBgTaskAppStateHandler,
} from '../core/HealthKitSyncTaskBridge';

// Cumulative / monotonically-increasing types that are best represented by a single latest
// record. Re-inserting them on every poll creates duplicate snapshots whose sum inflates
// the total when summed in the UI. Exclude them from auto-poll inserts; the manual
// fetch will always refresh them with the latest value.
const CUMULATIVE_TYPES = new Set([
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
  'HKQuantityTypeIdentifierDistanceCycling',
  'HKQuantityTypeIdentifierFlightsClimbed',
  'HKQuantityTypeIdentifierActiveEnergyBurned',
  'HKQuantityTypeIdentifierBasalEnergyBurned',
]);

// ── Persistent dedup keys for AsyncStorage ────────────────────────────────────

const PREFIX = 'HK_';
const KEY_LAST_SYNC_TS = `${PREFIX}lastSyncTimestamp`;
const KEY_LAST_VALUES  = `${PREFIX}lastValues`;

// ── Persistent dedup helpers ────────────────────────────────────────────────────

type LastValueEntry = { ts: number; val: number | string | boolean };

async function loadLastValues(): Promise<Record<string, LastValueEntry>> {
  try {
    const raw = await AsyncStorage.getItem(KEY_LAST_VALUES);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function saveLastValues(vals: Record<string, LastValueEntry>): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY_LAST_VALUES, JSON.stringify(vals));
  } catch { /* ignore */ }
}

async function getLastSyncTimestamp(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(KEY_LAST_SYNC_TS);
    return raw ? parseInt(raw, 10) : 0;
  } catch {
    return 0;
  }
}

async function setLastSyncTimestamp(ts: number): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY_LAST_SYNC_TS, String(ts));
  } catch { /* ignore */ }
}

// ── Adaptive polling state ─────────────────────────────────────────────────────
// For foreground use only (when app is open). Background uses HKObserverQuery.
const POLL_INTERVALS_MS = [15_000, 30_000, 60_000, 300_000] as const;
const NO_DATA_STEPS_TO_BACKOFF = 3;

// Fetches today's total for a cumulative type (steps, calories, distance…) using
// HealthKit's built-in statistics engine.
async function fetchDailyCumulative(
  typeId: string,
  unit: string
): Promise<HealthKitQuantitySample | null> {
  try {
    const now = new Date();
    const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const tomorrowLocal = new Date(todayLocal);
    tomorrowLocal.setDate(tomorrowLocal.getDate() + 1);

    const stats = await queryStatisticsForQuantity(
      typeId as any,
      ['cumulativeSum'],
      {
        unit: unit || undefined,
        filter: {
          date: { startDate: todayLocal, endDate: now },
        },
      }
    );

    const total = stats.sumQuantity?.quantity;
    const mostRecentDate = stats.mostRecentQuantityDateInterval ?? now;

    if (total === undefined || !Number.isFinite(total)) {
      return null;
    }

    return {
      id: `${typeId}-daily-${todayLocal.getTime()}`,
      quantityType: typeId,
      startDate: todayLocal.toISOString(),
      endDate: (mostRecentDate instanceof Date ? mostRecentDate.toISOString() : now.toISOString()),
      quantity: total,
      metadata: {},
    };
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e));
    err.message = `[fetchDailyCumulative ${typeId}] ${err.message}`;
    throw err;
  }
}

// HealthKit availability flag
let HealthKitHookAvailable = false;

function initializeHealthKitHook() {
  if (HealthKitHookAvailable) return;
  if (Platform.OS === 'ios') {
    HealthKitHookAvailable = true;
  }
}

export function useHealthKitEdgeStream() {
  initializeHealthKitHook();

  const [authorizationStatusMap, requestAuthorization] = HealthKitHookAvailable
    ? useHealthkitAuthorization({ toRead: QUANTITY_TYPES as any[] })
    : [{}, async () => {}];
  const [isAuthorized, setIsAuthorized] = useState<boolean>(false);
  const [status, setStatus] = useState<'idle' | 'fetching'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasStartedSync, setHasStartedSync] = useState(false);

  const [payloadLog, setPayloadLog] = useState<BoraclePayload[]>([]);
  const [sqliteState, setSqliteState] = useState<string>('Đang truy xuất...');
  const [syncLog, setSyncLog] = useState<Array<{id: string, timestamp: number, message: string, context?: any}>>([]);
  const syncLogSeqRef = useRef(0);

  // ── State refs (avoid stale closures in callbacks) ──────────────────────────
  const pollIntervalIdxRef = useRef(0);
  const noDataConsecutiveRef = useRef(0);
  const currentPollMsRef = useRef<number>(POLL_INTERVALS_MS[0]);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);
  const lastValuesRef = useRef<Record<string, LastValueEntry>>({});
  const hasLoadedLastValuesRef = useRef(false);
  const observerStartedRef = useRef(false);
  const hasSetStartedOnFirstFetchRef = useRef(false);
  const bgTaskRegisteredRef = useRef(false);

  const logHkSync = useCallback((message: string, context?: Record<string, unknown>) => {
    const timestamp = Date.now();
    const id = `${timestamp}-${syncLogSeqRef.current++}`;
    setSyncLog((prev) => [{ id, timestamp, message, context }, ...prev].slice(0, 80));
    if (context) {
      console.info(`[HealthKit][Dong bo] ${message}`, context);
      return;
    }
    console.info(`[HealthKit][Dong bo] ${message}`);
  }, []);

  const updateSqliteState = useCallback(async () => {
    try {
      const store = getSharedPayloadStore();
      const count = await store.unsyncedCount();
      const total = await store.totalPayloadCount();
      setSqliteState(`Chưa đồng bộ: ${count} | Tổng bộ đệm: ${total}`);
    } catch (e) {
      setSqliteState('Lỗi truy cập SQLite');
    }
  }, []);

  // Load persistent dedup values once
  useEffect(() => {
    if (!hasLoadedLastValuesRef.current) {
      hasLoadedLastValuesRef.current = true;
      loadLastValues().then(v => { lastValuesRef.current = v; });
    }
  }, []);

  useEffect(() => {
    let auth = false;
    if (authorizationStatusMap && typeof authorizationStatusMap === 'object') {
       auth = Object.entries(authorizationStatusMap).some(([, val]) =>
         val === AuthorizationStatus.sharingAuthorized || val === 2
       );
    } else if (authorizationStatusMap === 2) {
       auth = true;
    }
    setIsAuthorized(auth);
  }, [authorizationStatusMap]);

  const grantPermission = useCallback(async () => {
    try {
      setStatus('fetching');
      await requestAuthorization();
      setTimeout(() => setStatus('idle'), 1000);
    } catch (e: any) {
      setErrorMessage(e.message);
      setStatus('idle');
    }
  }, [requestAuthorization]);

  // ── Retry backoff ─────────────────────────────────────────────────────────
  const MAX_RETRIES = 5;
  const RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 120_000, 300_000] as const;

  const cancelRetryTimer = () => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

  const scheduleRetry = (isAuto: boolean) => {
    cancelRetryTimer();
    const count = retryCountRef.current;
    if (count >= MAX_RETRIES) {
      logHkSync(`[RETRY] Da dat max retries (${MAX_RETRIES}), nghi toi.`);
      return;
    }
    const delay = RETRY_DELAYS_MS[count] ?? RETRY_DELAYS_MS[MAX_RETRIES - 1];
    logHkSync(`[RETRY] Loi #${count + 1}, retry sau ${delay / 1000}s...`);
    retryTimerRef.current = setTimeout(() => {
      retryCountRef.current = Math.min(count + 1, MAX_RETRIES);
      fetchLatestData(isAuto);
    }, delay);
  };

  const resetRetryCount = () => {
    if (retryCountRef.current > 0) {
      retryCountRef.current = 0;
      cancelRetryTimer();
      logHkSync('[RETRY] Da reset retry count (sync thanh cong)');
    }
  };

  // ── Adaptive polling (foreground only) ───────────────────────────────────
  const cancelPollTimer = () => {
    if (pollTimerRef.current !== null) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const scheduleNextPoll = () => {
    cancelPollTimer();
    const ms = currentPollMsRef.current;
    pollTimerRef.current = setTimeout(() => {
      fetchLatestData(true);
    }, ms);
  };

  const adjustPollInterval = (hasNewData: boolean) => {
    if (hasNewData) {
      noDataConsecutiveRef.current = 0;
      const fastest = POLL_INTERVALS_MS[0];
      if (currentPollMsRef.current !== fastest) {
        currentPollMsRef.current = fastest;
        pollIntervalIdxRef.current = 0;
        logHkSync(`[POLL] Co data moi, reset interval ve ${fastest / 1000}s`);
      }
    } else {
      noDataConsecutiveRef.current += 1;
      if (noDataConsecutiveRef.current >= NO_DATA_STEPS_TO_BACKOFF) {
        const nextIdx = Math.min(pollIntervalIdxRef.current + 1, POLL_INTERVALS_MS.length - 1);
        if (nextIdx !== pollIntervalIdxRef.current) {
          pollIntervalIdxRef.current = nextIdx;
          currentPollMsRef.current = POLL_INTERVALS_MS[nextIdx];
          logHkSync(`[POLL] ${NO_DATA_STEPS_TO_BACKOFF} lan khong co data, tang interval len ${currentPollMsRef.current / 1000}s`);
        }
        noDataConsecutiveRef.current = 0;
      }
    }
  };

  // ── Main fetch (shared by observer events and foreground polling) ─────────
  const fetchLatestData = useCallback(async (isAuto = false) => {
    if (!isAuthorized) {
       if (!isAuto) setErrorMessage('Chưa có quyền Apple Health. Bạn hãy thử cấp quyền trước.');
       logHkSync('BI LOI: isAuthorized=false, bo qua fetch. isAuto=' + String(isAuto));
       return;
    }

    logHkSync('BAT DAU fetchLatestData, isAuto=' + String(isAuto));

    metricEventEmitter.emitCollecting(0, 'HealthKit');

    try {
      if (!isAuto) {
         setHasStartedSync(true);
         setStatus('fetching');
         noDataConsecutiveRef.current = 0;
         currentPollMsRef.current = POLL_INTERVALS_MS[0];
         pollIntervalIdxRef.current = 0;
      }
      setErrorMessage(null);

      const uiPayloads: BoraclePayload[] = [];
      const newPayloadsForSqlite: BoraclePayload[] = [];

      for (const typeId of QUANTITY_TYPES) {
        try {
          const unit = UniversalHealthKitAdapter.getAppleHealthUnitForType(typeId as any);

          let sample: HealthKitQuantitySample | null = null;
          let fetchError: Error | null = null;
          if (CUMULATIVE_TYPES.has(typeId)) {
            try {
              sample = await fetchDailyCumulative(typeId, unit ?? '');
            } catch (e: any) {
              fetchError = e;
            }
            if (!sample) {
              logHkSync(`  ${typeId}: fetchDailyCumulative returned null${fetchError ? `, err=${fetchError.message}` : ''}`);
            }
          } else {
            sample = (await getMostRecentQuantitySample(typeId as any, unit || undefined)) as unknown as HealthKitQuantitySample | null;
          }

          if (sample) {
             const payload = UniversalHealthKitAdapter.mapQuantitySample(typeId as any, sample);

             uiPayloads.push(payload);

             if (CUMULATIVE_TYPES.has(typeId)) {
               const prevVal = lastValuesRef.current[typeId]?.val;
               const val = payload.payload.value;
               if (prevVal !== val) {
                 lastValuesRef.current[typeId] = { ts: payload.timestamp, val: val };
                 newPayloadsForSqlite.push(payload);
                 logHkSync(`  ${typeId}: dailySum=${val}, ts=${payload.timestamp} -> insert SQLite`);
               } else {
                 logHkSync(`  ${typeId}: dailySum=${val}, ts=${payload.timestamp} -> skip SQLite (value unchanged)`);
               }
               continue;
             }

             const prevTs = lastValuesRef.current[typeId]?.ts ?? 0;
             if (payload.timestamp > prevTs) {
                 lastValuesRef.current[typeId] = { ts: payload.timestamp, val: payload.payload.value };
                 newPayloadsForSqlite.push(payload);
                 logHkSync(`  ${typeId}: value=${payload.payload.value}, ts=${payload.timestamp} -> insert SQLite`);
             } else {
                 logHkSync(`  ${typeId}: value=${payload.payload.value}, ts=${payload.timestamp} -> skip SQLite (dedup)`);
             }
          }
        } catch (e: any) {
          // Ignore per-type errors (API limits, unit mismatch, etc.)
        }
      }

      if (uiPayloads.length > 0) {
        setPayloadLog(prev => [...uiPayloads, ...prev].slice(0, 350));
        if (!hasSetStartedOnFirstFetchRef.current) {
          hasSetStartedOnFirstFetchRef.current = true;
          setHasStartedSync(true);
        }
      }

      const hasNewData = newPayloadsForSqlite.length > 0;
      adjustPollInterval(hasNewData);

      if (hasNewData) {
        const store = getSharedPayloadStore();
        const prefix = isAuto ? '[OBSERVER]' : '[MANUAL]';
        logHkSync(`${prefix} Bat dau flush batch vao SQLite`, {
          soLuongBatch: newPayloadsForSqlite.length,
        });

        const insertedCount = await store.batchInsert(newPayloadsForSqlite, { skipContractValidation: true });
        await saveLastValues(lastValuesRef.current);
        await setLastSyncTimestamp(Date.now());

        metricEventEmitter.emitQueued(newPayloadsForSqlite.length);

        const metricTypesSeen = [...new Set(newPayloadsForSqlite.map((p) => p.metric_type))];
        for (const metricType of metricTypesSeen) {
          metricEventEmitter.emitNewPayloads({
            metricType,
            timestamp: Date.now(),
            count: newPayloadsForSqlite.filter((p) => p.metric_type === metricType).length,
            source: 'healthkit',
          });
        }

        const unsyncedAfterInsert = await store.unsyncedCount();
        logHkSync(`${prefix} Da luu batch vao SQLite thanh cong`, {
          soLuongNhan: newPayloadsForSqlite.length,
          soLuongDaLuu: insertedCount,
          choDongBo: unsyncedAfterInsert,
        });

        updateSqliteState();

        if (Platform.OS === 'ios' && insertedCount === 0 && newPayloadsForSqlite.length > 0) {
          logHkSync(`${prefix} iOS SQLite native module chua luu record, upload truc tiep len API`, {
            soLuongBatch: newPayloadsForSqlite.length,
          });
          const directOk = await uploadHealthKitPayloadsDirect(newPayloadsForSqlite);
          logHkSync(`${prefix} Upload truc tiep API ${directOk ? 'thanh cong' : 'that bai'}`);
        }
      }

      // API sync + retry backoff
      const syncManager = await getSharedSyncManagerAsync();
      const syncOk = await syncManager.flushOnce();

      const store = getSharedPayloadStore();
      const unsyncedAfterFlush = await store.unsyncedCount();

      if (syncOk) {
        resetRetryCount();
        logHkSync(isAuto ? `[OBSERVER] Dong bo API thanh cong` : 'Dong bo API thanh cong', {
          conChoDongBo: unsyncedAfterFlush,
        });
      } else {
        if (isAuto) {
          scheduleRetry(true);
          logHkSync(`[OBSERVER] Dong bo API that bai, da schedule retry`, {
            conChoDongBo: unsyncedAfterFlush,
          });
        } else {
          logHkSync(`Dong bo API that bai`, {
            conChoDongBo: unsyncedAfterFlush,
          });
        }
      }

      if (isAuto) {
        scheduleNextPoll();
      }

    } catch (e: any) {
      if (!isAuto) setErrorMessage(e.message);
      logHkSync('Loi fetch dong bo', { loi: e.message });
      if (isAuto) {
        scheduleRetry(true);
      }
    } finally {
      if (!isAuto) setStatus('idle');
    }
  }, [isAuthorized, updateSqliteState, logHkSync]);

  // ── HKObserverQuery event subscription (Apple-compliant background updates) ──
  // When HealthKit detects new data, native emits "onHealthKitDataChanged".
  // We fetch the new data, insert into SQLite, sync to API, then call
  // resolveBackgroundDelivery() so iOS knows we handled the delivery.
  useEffect(() => {
    if (!isAuthorized) return;

    // Subscribe to HKObserverQuery events from native
    const unsubDataChanged = onHealthKitDataChanged(async (event) => {
      logHkSync(`[OBSERVER] Nhan su kien HealthKit data changed: ${event.typeId}`);

      // Fetch new data — this is the "server query" that gets the actual samples
      await fetchLatestData(true);

      // CRITICAL: Tell iOS we finished processing so it doesn't stop delivering
      // background updates. Must be called within ~4-15s runtime budget.
      await resolveBackgroundDelivery();
    });

    const unsubError = onHealthKitObserverError((event) => {
      logHkSync(`[OBSERVER] Loi tu HealthKit observer: ${event.error}`);
    });

    return () => {
      unsubDataChanged();
      unsubError();
    };
  }, [isAuthorized, fetchLatestData, logHkSync]);

  // ── Start/stop HKObserverQuery when authorization changes ───────────────────
  useEffect(() => {
    if (!isAuthorized || observerStartedRef.current) return;

    observerStartedRef.current = true;
    logHkSync('[OBSERVER] Bat dau dang ky HKObserverQuery...');

    // ── BGTaskScheduler: register once, then schedule on each authorization ──
    if (Platform.OS === 'ios' && !bgTaskRegisteredRef.current) {
      bgTaskRegisteredRef.current = true;
      registerBackgroundTasks()
        .then(ok => { if (ok) logHkSync('[BGTask] Da dang ky BGTaskScheduler'); })
        .catch(() => { bgTaskRegisteredRef.current = false; });
    }

    startObserving(QUANTITY_TYPES as unknown as string[]).then((result) => {
      if (result) {
        logHkSync(`[OBSERVER] Da dang ky ${result.observerCount} HKObserverQuery thanh cong`, {
          types: result.registered,
        });
      }
    }).catch((err) => {
      logHkSync(`[OBSERVER] Loi dang ky HKObserverQuery: ${err}`);
      observerStartedRef.current = false;
    });

    return () => {
      if (observerStartedRef.current) {
        observerStartedRef.current = false;
        stopObserving().then(() => {
          logHkSync('[OBSERVER] Da stop HKObserverQuery');
        });
      }
    };
  }, [isAuthorized, logHkSync]);

  // ── BGTaskScheduler: schedule tasks when app goes to background ─────────────
  // When app enters background → schedule BGProcessingTask + BGAppRefreshTask.
  // This ensures sync runs even if user force-quits the app.
  // BG tasks survive app termination — iOS will re-launch the app to run them.
  useEffect(() => {
    if (Platform.OS !== 'ios' || !isAuthorized) return;

    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'background' && observerStartedRef.current) {
        scheduleProcessingTask()
          .then(ok => { if (ok) logHkSync('[BGTask] Da schedule BGProcessingTask'); })
          .catch(() => {});
        scheduleRefreshTask()
          .then(ok => { if (ok) logHkSync('[BGTask] Da schedule BGAppRefreshTask'); })
          .catch(() => {});
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, [isAuthorized, logHkSync]);

  // ── BGTaskScheduler: handle BG task events from native ──────────────────────
  // When iOS triggers a background task, JS receives the event and does the actual work.
  useEffect(() => {
    const cleanup = setupBgTaskAppStateHandler(
      // BGProcessingTask: full sync
      async () => {
        logHkSync('[BGTask] BGProcessingTask fired — running full sync');
        await fetchLatestData(true);
        logHkSync('[BGTask] BGProcessingTask done');
      },
      // BGAppRefreshTask: quick check
      async () => {
        logHkSync('[BGTask] BGAppRefreshTask fired — running quick check');
        await fetchLatestData(true);
        logHkSync('[BGTask] BGAppRefreshTask done');
      }
    );
    return cleanup;
  }, [fetchLatestData, logHkSync]);

  // ── Foreground polling (legacy UX: keeps UI fresh when app is open) ─────────
  // HKObserverQuery only fires in background. For foreground UX freshness,
  // we also poll at adaptive intervals. This is purely UX — not required by Apple.
  useEffect(() => {
    if (!isAuthorized) return;
    // Kick off first foreground poll after observer is registered
    const timer = setTimeout(() => {
      if (!observerStartedRef.current) return;
      fetchLatestData(true);
    }, 2000);
    return () => clearTimeout(timer);
  }, [isAuthorized, fetchLatestData]);

  // ── SQLite state ──────────────────────────────────────────────────────────
  useEffect(() => {
    updateSqliteState();
    const interval = setInterval(updateSqliteState, 10000);
    return () => clearInterval(interval);
  }, [updateSqliteState]);

  const clearMemory = useCallback(async () => {
    try {
      setHasStartedSync(false);
      setPayloadLog([]);
      setSyncLog([]);
      lastValuesRef.current = {};
      hasSetStartedOnFirstFetchRef.current = false;
      hasLoadedLastValuesRef.current = false;
      bgTaskRegisteredRef.current = false;
      currentPollMsRef.current = POLL_INTERVALS_MS[0];
      pollIntervalIdxRef.current = 0;
      noDataConsecutiveRef.current = 0;
      await AsyncStorage.multiRemove([KEY_LAST_VALUES, KEY_LAST_SYNC_TS]);
      if (Platform.OS === 'ios') {
        cancelAllTasks();
      }
      setSyncLog([{ id: 'reset', timestamp: Date.now(), message: 'Đã xóa toàn bộ bộ nhớ Cache HealthKit Local!' }]);
    } catch (e) {
      // ignore
    }
  }, []);

  return {
    isAuthorized,
    status,
    errorMessage,
    sqliteState,
    payloadLog,
    syncLog,
    hasStartedSync,
    grantPermission,
    fetchLatestData,
    clearMemory,
    clearPayloadLog: () => setPayloadLog([]),
    clearSyncLog: () => setSyncLog([]),
  };
}
