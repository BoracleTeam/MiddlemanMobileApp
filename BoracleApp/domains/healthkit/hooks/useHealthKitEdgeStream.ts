import { useState, useCallback, useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { UniversalHealthKitAdapter, type HealthKitQuantitySample, QUANTITY_TYPES } from '../adapters/UniversalHealthKitAdapter';
import { getSharedPayloadStore, getSharedSyncManager } from '@/shared/storage/syncRuntime';
import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';

// Lazy load HealthKit
let useHealthkitAuthorization: any;
let AuthorizationStatus: any;
let getMostRecentQuantitySample: any;
let HealthKitHookAvailable = false;

function initializeHealthKitHook() {
  if (HealthKitHookAvailable) return;
  
  if (Platform.OS === 'ios') {
    try {
      const hk = require('@kingstinct/react-native-healthkit');
      useHealthkitAuthorization = hk.useHealthkitAuthorization;
      AuthorizationStatus = hk.AuthorizationStatus;
      getMostRecentQuantitySample = hk.getMostRecentQuantitySample;
      HealthKitHookAvailable = true;
    } catch (error) {
      console.warn('[useHealthKitEdgeStream] HealthKit not available', error);
      HealthKitHookAvailable = false;
    }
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
    // Apple only returns 'sharingAuthorized' definitively; 'notDetermined' might mean they denied it, but for our UI we'll treat it as not authorized yet.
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

  const lastFetchedRef = useRef<Record<string, number>>({});

  const fetchLatestData = useCallback(async (isAuto = false) => {
    if (!isAuthorized) {
       if (!isAuto) setErrorMessage('Chưa có quyền Apple Health. Bạn hãy thử cấp quyền trước.');
       return;
    }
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
          const sample = (await getMostRecentQuantitySample(typeId as any, unit || undefined)) as unknown as HealthKitQuantitySample | null;

          if (sample) {
             const persistKey = `HK_SQL_SYNC_TS_${typeId}`;
             const lastPersistTimestampStr = await AsyncStorage.getItem(persistKey);
             const lastPersistTimestamp = lastPersistTimestampStr ? parseInt(lastPersistTimestampStr, 10) : 0;
             const memoryRefTs = lastFetchedRef.current[typeId] || 0;
             
             const payload = UniversalHealthKitAdapter.mapQuantitySample(typeId as any, sample);
             
             if (payload.timestamp > memoryRefTs) {
                 uiPayloads.push(payload);
                 lastFetchedRef.current[typeId] = payload.timestamp;
             }
             
             if (payload.timestamp > lastPersistTimestamp) {
                 newPayloadsForSqlite.push(payload);
                 await AsyncStorage.setItem(persistKey, payload.timestamp.toString());
             }
          }
        } catch (e) {
          // Ignore API limits or unit mismatch crashes natively
        }
      }
      
      if (uiPayloads.length > 0) {
        setPayloadLog(prev => [...uiPayloads, ...prev].slice(0, 350));
      }

      if (newPayloadsForSqlite.length > 0) {
        const store = getSharedPayloadStore();
        logHkSync('Bat dau flush batch vao SQLite', {
          lyDo: 'size',
          soLuongBatch: newPayloadsForSqlite.length,
        });

        const insertedCount = await store.batchInsert(newPayloadsForSqlite);
        
        const unsyncedAfterInsert = await store.unsyncedCount();
        const quarantinedAfterInsert = await store.quarantinedCount();
        logHkSync('Da luu batch vao SQLite thanh cong', {
          soLuongNhan: newPayloadsForSqlite.length,
          soLuongDaLuu: insertedCount,
          choDongBo: unsyncedAfterInsert,
          daCachLy: quarantinedAfterInsert,
        });

        updateSqliteState();

        logHkSync('Bat dau goi API dong bo ngay sau khi luu SQLite');
        const syncManager = getSharedSyncManager();
        const syncOk = await syncManager.flushOnce();
        
        const unsyncedAfterFlush = await store.unsyncedCount();
        const quarantinedAfterFlush = await store.quarantinedCount();
        logHkSync(syncOk ? 'Dong bo API thanh cong' : 'Dong bo API chua thanh cong, se retry theo chinh sach', {
          ketQua: syncOk ? 'thanh_cong' : 'that_bai_tam_thoi',
          conChoDongBo: unsyncedAfterFlush,
          daCachLy: quarantinedAfterFlush,
        });

      } else if (!isAuto) {
        logHkSync('Khong tim thay moc du lieu moi hoac da cache, bo qua dong bo');
      } else if (isAuto) {
         // Auto background execution, periodically check if there are left over queued payloads
         const syncManager = getSharedSyncManager();
         syncManager.flushOnce().catch(e => {
            logHkSync('Canh bao dong bo auto API', { loi: e.message });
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
      lastFetchedRef.current = {};
      const keys = await AsyncStorage.getAllKeys();
      const hkKeys = keys.filter(k => k.startsWith('HK_SQL_SYNC_TS_'));
      if (hkKeys.length > 0) {
        await AsyncStorage.multiRemove(hkKeys);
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
    clearSyncLog: () => setSyncLog([])
  };
}
