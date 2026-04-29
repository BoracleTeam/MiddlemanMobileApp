import { Platform } from 'react-native';
import { useState, useCallback, useEffect, useRef } from 'react';
import { useHealthkitAuthorization, AuthorizationStatus, getMostRecentQuantitySample, queryQuantitySamples, queryStatisticsForQuantity } from '@kingstinct/react-native-healthkit';
import { UniversalHealthKitAdapter, type HealthKitQuantitySample, QUANTITY_TYPES } from '../adapters/UniversalHealthKitAdapter';
import { getSharedPayloadStore, getSharedSyncManagerAsync } from '@/shared/storage/syncRuntime';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';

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

// Fetches today's total for a cumulative type (steps, calories, distance…) using
// HealthKit's built-in statistics engine. This aggregates all sources (iPhone + Apple
// Watch + 3rd-party apps) into a single accurate daily total, without the need to
// manually sum individual samples (which is unreliable because step samples are
// delta intervals, not running totals).
async function fetchDailyCumulative(
  typeId: string,
  unit: string
): Promise<HealthKitQuantitySample | null> {
  try {
    const now = new Date();
    const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const tomorrowLocal = new Date(todayLocal);
    tomorrowLocal.setDate(tomorrowLocal.getDate() + 1);

    // Use queryStatisticsForQuantity with cumulativeSum — HealthKit aggregates all
    // sources automatically and returns the true daily total.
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
    // mostRecentQuantityDateInterval is the date range of the most recent sample.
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

  useEffect(() => {
    let auth = false;
    if (authorizationStatusMap && typeof authorizationStatusMap === 'object') {
       auth = Object.entries(authorizationStatusMap).some(([key, val]) => val === AuthorizationStatus.sharingAuthorized || val === 2);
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

  /** In-memory dedup for SQLite insert: only insert if we haven't already inserted
   *  this typeId+timestamp pair in this session. Reset when user clears memory.
   *  This is SESSION-ONLY — does NOT survive app restarts, so stale data on disk
   *  (from background tasks) is always re-presented to the UI. */
  const insertedDedupRef = useRef<Record<string, { ts: number; key: string; val?: number | string | boolean }>>({});
  const hasSetStartedOnFirstFetchRef = useRef(false);

  const fetchLatestData = useCallback(async (isAuto = false) => {
    if (!isAuthorized) {
       if (!isAuto) setErrorMessage('Chưa có quyền Apple Health. Bạn hãy thử cấp quyền trước.');
       logHkSync('BI LOI: isAuthorized=false, bo qua fetch. isAuto=' + String(isAuto));
       return;
    }

    logHkSync('BAT DAU fetchLatestData, isAuto=' + String(isAuto));

    // Emit COLLECTING pipeline event when HealthKit fetch starts
    metricEventEmitter.emitCollecting(0, 'HealthKit');

    try {
      if (!isAuto) {
         setHasStartedSync(true);
         setStatus('fetching');
      }
      setErrorMessage(null);

      const uiPayloads: BoraclePayload[] = [];
      const newPayloadsForSqlite: BoraclePayload[] = [];

      for (const typeId of QUANTITY_TYPES) {
        try {
          const unit = UniversalHealthKitAdapter.getAppleHealthUnitForType(typeId as any);

          // For cumulative types (steps, calories, distance…), use the statistics API to get the
          // true daily cumulative sum. For non-cumulative types, use the most recent sample.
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

             // Always add to UI log so Latest Realtime Metrics always shows fresh data.
             uiPayloads.push(payload);

             // For cumulative types, check if value has changed from last known value.
             // This lets us update SQLite with the latest total even if the sample timestamp
             // stays the same (HealthKit resets the counter at midnight, but within the day
             // the timestamp of the "most recent" sample may not change).
             if (CUMULATIVE_TYPES.has(typeId)) {
               const prevVal = insertedDedupRef.current[typeId]?.val;
               const val = payload.payload.value;
               if (prevVal !== val) {
                 insertedDedupRef.current[typeId] = { ts: payload.timestamp, key: String(val), val: val };
                 newPayloadsForSqlite.push(payload);
                 logHkSync(`  ${typeId}: dailySum=${val}, ts=${payload.timestamp} -> insert SQLite`);
               } else {
                 logHkSync(`  ${typeId}: dailySum=${val}, ts=${payload.timestamp} -> skip SQLite (value unchanged)`);
               }
               continue;
             }

             // Dedup for SQLite: only insert if we haven't already inserted this exact
             // typeId+timestamp+value triple in this session. This prevents redundant
             // SQLite writes when HealthKit returns the same sample across consecutive polls.
             const dedupKey = `${typeId}:${payload.timestamp}:${payload.payload.value}`;
             const prevTs = insertedDedupRef.current[typeId]?.ts ?? 0;
             if (payload.timestamp > prevTs) {
                 insertedDedupRef.current[typeId] = { ts: payload.timestamp, key: dedupKey };
                 newPayloadsForSqlite.push(payload);
                 logHkSync(`  ${typeId}: value=${payload.payload.value}, ts=${payload.timestamp} -> insert SQLite`);
             } else {
                 logHkSync(`  ${typeId}: value=${payload.payload.value}, ts=${payload.timestamp} -> skip SQLite (dedup)`);
             }
          }
        } catch (e: any) {
          // Ignore API limits or unit mismatch crashes natively
        }
      }

      // Always update UI log so Latest Realtime Metrics reflects fresh data.
      if (uiPayloads.length > 0) {
        setPayloadLog(prev => [...uiPayloads, ...prev].slice(0, 350));
        if (!hasSetStartedOnFirstFetchRef.current) {
          hasSetStartedOnFirstFetchRef.current = true;
          setHasStartedSync(true);
        }
      }

      if (newPayloadsForSqlite.length > 0) {
        const store = getSharedPayloadStore();
        const prefix = isAuto ? '[AUTO-POLL]' : '[MANUAL]';
        logHkSync(`${prefix} Bat dau flush batch vao SQLite`, {
          soLuongBatch: newPayloadsForSqlite.length,
        });

        const insertedCount = await store.batchInsert(newPayloadsForSqlite, { skipContractValidation: true });

        // Emit pipeline stage events
        metricEventEmitter.emitQueued(newPayloadsForSqlite.length);

        // Emit event so reactive UI re-queries SQLite immediately.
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
        const quarantinedAfterInsert = await store.quarantinedCount();
        logHkSync(`${prefix} Da luu batch vao SQLite thanh cong`, {
          soLuongNhan: newPayloadsForSqlite.length,
          soLuongDaLuu: insertedCount,
          choDongBo: unsyncedAfterInsert,
          daCachLy: quarantinedAfterInsert,
        });

        updateSqliteState();
      }

      // Always attempt API sync — both manual and auto-poll.
      const syncManager = await getSharedSyncManagerAsync();
      const syncOk = await syncManager.flushOnce();

      const store = getSharedPayloadStore();
      const unsyncedAfterFlush = await store.unsyncedCount();
      const quarantinedAfterFlush = await store.quarantinedCount();

      if (isAuto) {
        logHkSync(syncOk ? '[AUTO-POLL] Dong bo API thanh cong' : '[AUTO-POLL] Dong bo API ket thuc', {
          ketQua: syncOk ? 'thanh_cong' : 'khong_co_data_hoac_that_bai',
          conChoDongBo: unsyncedAfterFlush,
          daCachLy: quarantinedAfterFlush,
        });
      } else {
        logHkSync(syncOk ? 'Dong bo API thanh cong' : 'Dong bo API chua thanh cong, se retry theo chinh sach', {
          ketQua: syncOk ? 'thanh_cong' : 'that_bai_tam_thoi',
          conChoDongBo: unsyncedAfterFlush,
          daCachLy: quarantinedAfterFlush,
        });
      }

    } catch (e: any) {
      if (!isAuto) setErrorMessage(e.message);
      logHkSync('Loi fetch dong bo', { loi: e.message });
    } finally {
      if (!isAuto) setStatus('idle');
    }
  }, [isAuthorized, updateSqliteState, logHkSync]);

  useEffect(() => {
    if (!isAuthorized) return;
    const autoFetchPoll = setInterval(() => {
       fetchLatestData(true);
    }, 5000);
    return () => clearInterval(autoFetchPoll);
  }, [isAuthorized, fetchLatestData]);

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
      insertedDedupRef.current = {};
      hasSetStartedOnFirstFetchRef.current = false;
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
    clearSyncLog: () => setSyncLog([])
  };
}
