import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import type { Device } from 'react-native-ble-plx';

import { type BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { UniversalGattAdapter } from '@/domains/ble/adapters/UniversalGattAdapter';
import { BleManagerService } from '@/domains/ble/core/BleManagerService';
import { GattDiscoveryServiceUUIDs } from '@/domains/ble/adapters/GattRegistry';
import { DataBuffer } from '@/shared/storage/DataBuffer';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { getSharedSyncManager } from '@/shared/storage/syncRuntime';
import { upsertBleDevice } from '@/services/bleDeviceService';

export type DiscoveredDevice = {
  id: string;
  name: string | null;
  localName: string | null;
  rssi: number | null;
  serviceUUIDs: string[];
  lastSeenMs: number;
};

export type BleSyncLogEntry = {
  id: string;
  timestamp: number;
  message: string;
  context?: Record<string, unknown>;
};

export function useBleEdgeStream() {
  // BLE not supported on web/Expo Go - return stub
  const isBleSupported = Platform.OS === 'ios' || Platform.OS === 'android';
  
  const bleService = useMemo(() => isBleSupported ? new BleManagerService() : null, [isBleSupported]);
  const buffer = useMemo(() => isBleSupported ? new DataBuffer(5000) : null, [isBleSupported]);
  const store = useMemo(() => isBleSupported ? new SqlitePayloadStore() : null, [isBleSupported]);
  const adapter = useMemo(() => isBleSupported ? new UniversalGattAdapter() : null, [isBleSupported]);
  const syncManager = useMemo(() => isBleSupported ? getSharedSyncManager() : null, [isBleSupported]);

  const [status, setStatus] = useState<'idle' | 'scanning' | 'connecting' | 'listening' | 'error'>('idle');
  const [sqliteState, setSqliteState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [bleRadioState, setBleRadioState] = useState<string>('Unknown');
  const [scanMode, setScanMode] = useState<'filtered' | 'broad' | null>(null);
  const [connectedDeviceId, setConnectedDeviceId] = useState<string | null>(null);
  const [connectedDeviceIds, setConnectedDeviceIds] = useState<string[]>([]);
  const [payloadLog, setPayloadLog] = useState<BoraclePayload[]>([]);
  const [scanList, setScanList] = useState<DiscoveredDevice[]>([]);
  const [syncLog, setSyncLog] = useState<BleSyncLogEntry[]>([]);

  const scanMapRef = useRef<Map<string, DiscoveredDevice>>(new Map());
  const connectedRef = useRef<Map<string, Device>>(new Map());
  const disconnectSubByDeviceRef = useRef<Map<string, { remove: () => void }>>(new Map());
  const connectingDeviceIdsRef = useRef<Set<string>>(new Set());

  // FLOW 3: UI throttle (500ms) — keep UI responsive while collecting raw BLE data.
  const uiQueueRef = useRef<BoraclePayload[]>([]);
  const uiTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // FLOW 3-4: DB batch worker (10s / 50 items) — persist to SQLite for durability
  const dbBatchRef = useRef<BoraclePayload[]>([]);
  const dbBatchTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dbBatchFlushInFlightRef = useRef(false);
  const syncLogSeqRef = useRef(0);

  const logBleSync = useCallback((message: string, context?: Record<string, unknown>) => {
    const timestamp = Date.now();
    const id = `${timestamp}-${syncLogSeqRef.current++}`;
    setSyncLog((prev) => [{ id, timestamp, message, context }, ...prev].slice(0, 80));

    if (context) {
      console.info(`[BLE][Dong bo] ${message}`, context);
      return;
    }
    console.info(`[BLE][Dong bo] ${message}`);
  }, []);

  const refreshConnectedSummary = useCallback(() => {
    const ids = Array.from(connectedRef.current.keys());
    setConnectedDeviceIds(ids);
    setConnectedDeviceId((current) => {
      if (ids.length === 0) return null;
      if (current && ids.includes(current)) return current;
      return ids[0] ?? null;
    });

    if (connectingDeviceIdsRef.current.size > 0) {
      setStatus('connecting');
      return;
    }

    setStatus((prev) => {
      if (ids.length > 0) return 'listening';
      if (prev === 'scanning') return prev;
      return 'idle';
    });
  }, []);

  const flushDbBatch = useCallback(
    async (reason: 'timer' | 'size') => {
      if (dbBatchFlushInFlightRef.current) return;
      if (dbBatchRef.current.length === 0) return;

      if (reason === 'size' && dbBatchRef.current.length < 50) return;

      dbBatchFlushInFlightRef.current = true;
      const batch = dbBatchRef.current.slice();
      dbBatchRef.current = [];

      try {
        logBleSync('Bat dau flush batch vao SQLite', {
          lyDo: reason,
          soLuongBatch: batch.length,
        });

        const insertedCount = await store.batchInsert(batch);

        const unsyncedAfterInsert = await store.unsyncedCount();
        const quarantinedAfterInsert = await store.quarantinedCount();
        logBleSync('Da luu batch vao SQLite thanh cong', {
          soLuongNhan: batch.length,
          soLuongDaLuu: insertedCount,
          choDongBo: unsyncedAfterInsert,
          daCachLy: quarantinedAfterInsert,
        });

        // Trigger an immediate upload attempt right after durable local persistence.
        // This avoids waiting for the periodic 60s sync tick when network is already available.
        logBleSync('Bat dau goi API dong bo ngay sau khi luu SQLite');
        const syncOk = await syncManager.flushOnce();

        const unsyncedAfterFlush = await store.unsyncedCount();
        const quarantinedAfterFlush = await store.quarantinedCount();
        logBleSync(syncOk ? 'Dong bo API thanh cong' : 'Dong bo API chua thanh cong, se retry theo chinh sach', {
          ketQua: syncOk ? 'thanh_cong' : 'that_bai_tam_thoi',
          conChoDongBo: unsyncedAfterFlush,
          daCachLy: quarantinedAfterFlush,
        });
      } catch (e) {
        dbBatchRef.current = [...batch, ...dbBatchRef.current];
        logBleSync('Flush batch that bai, da tra batch ve hang doi de retry', {
          soLuongTraLai: batch.length,
          loi: e instanceof Error ? e.message : String(e),
        });
        console.error('Failed to batch insert payloads:', e);
      } finally {
        dbBatchFlushInFlightRef.current = false;
      }
    },
    [logBleSync, store, syncManager]
  );

  const pushPayload = useCallback(
    (p: BoraclePayload) => {
      buffer.push(p);
      uiQueueRef.current.push(p);
      dbBatchRef.current.push(p);
      if (dbBatchRef.current.length >= 50) {
        void flushDbBatch('size');
      }
    },
    [buffer, flushDbBatch]
  );

  const startUiThrottle = useCallback(() => {
    if (uiTimerRef.current) return;
    uiTimerRef.current = setInterval(() => {
      const queued = uiQueueRef.current;
      if (queued.length === 0) return;
      uiQueueRef.current = [];
      // Put newest first in UI log
      setPayloadLog((prev) => [...queued.reverse(), ...prev].slice(0, 120));
    }, 500);
  }, []);

  const stopUiThrottle = useCallback(() => {
    if (!uiTimerRef.current) return;
    clearInterval(uiTimerRef.current);
    uiTimerRef.current = null;
    uiQueueRef.current = [];
  }, []);

  const startDbBatchWorker = useCallback(() => {
    if (dbBatchTimerRef.current) return;
    dbBatchTimerRef.current = setInterval(() => {
      void flushDbBatch('timer');
    }, 10000);
  }, [flushDbBatch]);

  const stopDbBatchWorker = useCallback(() => {
    if (!dbBatchTimerRef.current) return;
    clearInterval(dbBatchTimerRef.current);
    dbBatchTimerRef.current = null;
    // Flush remaining items
    void flushDbBatch('timer');
  }, [flushDbBatch]);

  const startScan = useCallback(() => {
    if (!bleService) {
      setErrorMessage('BLE không được hỗ trợ trên platform này');
      return;
    }
    
    setErrorMessage(null);
    setScanMode('filtered');
    setStatus('scanning');
    scanMapRef.current.clear();
    setScanList([]);
    void bleService.startScan({
      durationMs: 20000,
      // FLOW 1: filter by all mapped registry services first, then fall back to broad scan.
      serviceUUIDFilters: GattDiscoveryServiceUUIDs,
      onScanModeChange: (mode) => setScanMode(mode),
      onDevice: (d) => {
        scanMapRef.current.set(d.id, {
          id: d.id,
          name: d.name,
          localName: d.localName,
          rssi: d.rssi,
          serviceUUIDs: Array.isArray(d.serviceUUIDs)
            ? d.serviceUUIDs.filter((it): it is string => typeof it === 'string' && it.length > 0)
            : [],
          lastSeenMs: Date.now(),
        });
        const sorted = Array.from(scanMapRef.current.values()).sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999));
        setScanList(sorted);
      },
      onDone: () => {
        setStatus((s) => (s === 'scanning' ? 'idle' : s));
        if (scanMapRef.current.size === 0) {
          setErrorMessage(
            'Không tìm thấy thiết bị BLE. Kiểm tra Bluetooth đang bật, thiết bị đã quảng bá service GATT tương thích, và app có quyền Bluetooth.'
          );
        }
      },
      onError: (e) => {
        setErrorMessage(String(e));
        setStatus('error');
      },
    }).catch((e) => {
      setErrorMessage(String(e));
      setStatus('error');
    });
  }, [bleService]);

  const stopScan = useCallback(() => {
    if (!bleService) return;
    
    bleService.stopScan();
    setScanMode(null);
    setStatus((s) => (s === 'scanning' ? 'idle' : s));
  }, [bleService]);

  const updateDeviceServicesInScanList = useCallback(async (device: Device) => {
    try {
      const services = await device.services();
      const discoveredServiceUUIDs = services
        .map((svc) => svc.uuid)
        .filter((uuid): uuid is string => typeof uuid === 'string' && uuid.length > 0);

      const existing = scanMapRef.current.get(device.id);
      scanMapRef.current.set(device.id, {
        id: device.id,
        name: device.name,
        localName: device.localName,
        rssi: existing?.rssi ?? null,
        serviceUUIDs: discoveredServiceUUIDs,
        lastSeenMs: Date.now(),
      });

      const sorted = Array.from(scanMapRef.current.values()).sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999));
      setScanList(sorted);
    } catch {
      // Ignore service refresh failures; adapter attach path remains authoritative.
    }
  }, []);

  const connectById = useCallback(
    async (deviceId: string) => {
      if (!bleService || !adapter) {
        setErrorMessage('BLE không được hỗ trợ trên platform này');
        return;
      }
      
      if (connectingDeviceIdsRef.current.has(deviceId)) return;
      if (connectedRef.current.has(deviceId)) {
        refreshConnectedSummary();
        return;
      }

      connectingDeviceIdsRef.current.add(deviceId);
      try {
        setErrorMessage(null);
        setStatus('connecting');
        // FLOW 2: stop scan -> connect -> discover services/characteristics
        const d = await bleService.connectAndDiscover(deviceId, 20000);
        connectedRef.current.set(d.id, d);
        await updateDeviceServicesInScanList(d);

        // Persist device to backend so auto-reconnect list stays up-to-date.
        const scannedInfo = scanMapRef.current.get(d.id);
        upsertBleDevice({
          deviceId: d.id,
          deviceName: d.name ?? d.localName ?? scannedInfo?.name ?? scannedInfo?.localName ?? undefined,
          serviceUuid: scannedInfo?.serviceUUIDs?.[0] ?? undefined,
        }).catch(() => {
          // Non-critical — offline or unauthenticated; silently ignore.
        });

        // FLOW 4 prep: handle disconnect -> auto reconnect
        disconnectSubByDeviceRef.current.get(d.id)?.remove();
        const disconnectSub = bleService.onDeviceDisconnected(d.id, async () => {
          adapter.detachDevice(d.id);
          connectedRef.current.delete(d.id);
          disconnectSubByDeviceRef.current.get(d.id)?.remove();
          disconnectSubByDeviceRef.current.delete(d.id);

          connectingDeviceIdsRef.current.add(d.id);
          setErrorMessage('Disconnected. Reconnecting…');
          refreshConnectedSummary();

          try {
            const re = await bleService.autoReconnect(d.id, {
              scanMs: 12000,
              serviceUUIDFilters: GattDiscoveryServiceUUIDs,
            });
            connectedRef.current.set(re.id, re);
            await updateDeviceServicesInScanList(re);
            await adapter.attachToDevice(re, pushPayload, (line) => setErrorMessage(line));
            setErrorMessage(null);
            connectingDeviceIdsRef.current.delete(re.id);
            refreshConnectedSummary();
          } catch (e) {
            connectingDeviceIdsRef.current.delete(d.id);
            setErrorMessage(`Reconnect failed: ${String(e)}`);
            refreshConnectedSummary();
            if (connectedRef.current.size === 0) {
              setStatus('error');
            }
          }
        });
        disconnectSubByDeviceRef.current.set(d.id, disconnectSub);

        startUiThrottle();
        startDbBatchWorker();
        await adapter.attachToDevice(d, pushPayload, (line) => setErrorMessage(line));
        connectingDeviceIdsRef.current.delete(d.id);
        refreshConnectedSummary();
      } catch (e) {
        connectingDeviceIdsRef.current.delete(deviceId);
        setErrorMessage(String(e));
        refreshConnectedSummary();
        if (connectedRef.current.size === 0) {
          setStatus('error');
        }
      }
    },
    [adapter, bleService, pushPayload, refreshConnectedSummary, startUiThrottle, startDbBatchWorker, updateDeviceServicesInScanList]
  );

  const disconnect = useCallback(
    async (deviceId?: string) => {
      if (!bleService || !adapter) return;
      
      const targets =
        typeof deviceId === 'string' && deviceId.length > 0
          ? [deviceId]
          : Array.from(connectedRef.current.keys());

      for (const id of targets) {
        adapter.detachDevice(id);
        disconnectSubByDeviceRef.current.get(id)?.remove();
        disconnectSubByDeviceRef.current.delete(id);
        connectedRef.current.delete(id);
        connectingDeviceIdsRef.current.delete(id);

        try {
          await bleService.disconnect(id);
        } catch {
          // ignore disconnect errors
        }
      }

      refreshConnectedSummary();

      if (connectedRef.current.size === 0 && connectingDeviceIdsRef.current.size === 0) {
        stopUiThrottle();
        stopDbBatchWorker();
      }
    },
    [adapter, bleService, refreshConnectedSummary, stopDbBatchWorker, stopUiThrottle]
  );

  const clearPayloadLog = useCallback(() => setPayloadLog([]), []);
  const clearSyncLog = useCallback(() => setSyncLog([]), []);
  const destroy = useCallback(() => {
    adapter.detachAll();
    for (const sub of disconnectSubByDeviceRef.current.values()) {
      sub.remove();
    }
    disconnectSubByDeviceRef.current.clear();
    connectedRef.current.clear();
    connectingDeviceIdsRef.current.clear();
    setConnectedDeviceIds([]);
    setConnectedDeviceId(null);
    stopUiThrottle();
    stopDbBatchWorker();
    bleService.destroy();
  }, [adapter, bleService, stopUiThrottle, stopDbBatchWorker]);

  useEffect(() => {
    if (!store) {
      setSqliteState('error');
      return;
    }
    
    store
      .init()
      .then(() => setSqliteState('ready'))
      .catch((e) => {
        setSqliteState('error');
        console.error('Failed to init SQLite store:', e);
      });
  }, [store]);

  useEffect(() => {
    if (!bleService) return;
    
    const sub = bleService.onStateChange((state) => setBleRadioState(state), true);
    return () => sub.remove();
  }, [bleService]);

  useEffect(() => destroy, [destroy]);

  return {
    status,
    sqliteState,
    errorMessage,
    bleRadioState,
    scanMode,
    connectedDeviceId,
    connectedDeviceIds,
    scanList,
    payloadLog,
    syncLog,
    bufferSize: buffer.size(),
    startScan,
    stopScan,
    connectById,
    disconnect,
    clearPayloadLog,
    clearSyncLog,
  };
}
