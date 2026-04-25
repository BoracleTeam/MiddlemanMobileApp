import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Device } from 'react-native-ble-plx';

import { type BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { UniversalGattAdapter } from '@/domains/ble/adapters/UniversalGattAdapter';
import { BleManagerService } from '@/domains/ble/core/BleManagerService';
import { GattDiscoveryServiceUUIDs } from '@/domains/ble/adapters/GattRegistry';
import { DataBuffer } from '@/shared/storage/DataBuffer';
import { getSharedPayloadStore } from '@/shared/storage/syncRuntime';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { getSharedSyncManager } from '@/shared/storage/syncRuntime';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
import { upsertBleDevice } from '@/services/bleDeviceService';
import { liveDevicesRef, metricTypeToLiveKey } from '@/shared/context/LiveMetricsContext';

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
  const bleService = useMemo(() => new BleManagerService(), []);
  const buffer = useMemo(() => new DataBuffer(5000), []);
  const store = useMemo(() => getSharedPayloadStore(), []);
  const adapter = useMemo(() => new UniversalGattAdapter(), []);
  const syncManager = useMemo(() => getSharedSyncManager(), []);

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

      if (reason === 'size' && dbBatchRef.current.length < 5) return;

      dbBatchFlushInFlightRef.current = true;
      const batch = dbBatchRef.current.slice();
      dbBatchRef.current = [];

      try {
        logBleSync('Bat dau flush batch vao SQLite', {
          lyDo: reason,
          soLuongBatch: batch.length,
        });

        const insertedCount = await store.batchInsert(batch);

        // Emit event so reactive UI re-queries SQLite immediately.
        // Collect unique metric types from the batch so each card updates independently.
        const metricTypesSeen = [...new Set(batch.map((p) => p.metric_type))];
        for (const metricType of metricTypesSeen) {
          metricEventEmitter.emitNewPayloads({
            metricType,
            timestamp: Date.now(),
            count: 1,
            source: 'ble',
          });
        }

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
    [logBleSync, store, syncManager, metricEventEmitter]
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

      // Push live metrics to global context for Hero display (fast RAM path).
      // Each payload maps to a device + metric key in LiveMetricsContext.
      for (const p of queued) {
        const deviceId = p.device_id ?? 'unknown';
        const metricKey = metricTypeToLiveKey(p.metric_type);
        if (metricKey) {
          liveDevicesRef.current[deviceId] = {
            deviceId,
            deviceName: p.device_name ?? 'BLE Device',
            status: 'CONNECTED',
            metrics: { ...(liveDevicesRef.current[deviceId]?.metrics ?? {}), [metricKey]: p.payload.value as number },
            lastSeenAt: p.timestamp,
            batteryPct: liveDevicesRef.current[deviceId]?.batteryPct,
            source: 'ble',
          };
        }
      }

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
    }, 2000);
  }, [flushDbBatch]);

  const stopDbBatchWorker = useCallback(() => {
    if (!dbBatchTimerRef.current) return;
    clearInterval(dbBatchTimerRef.current);
    dbBatchTimerRef.current = null;
    // Flush remaining items
    void flushDbBatch('timer');
  }, [flushDbBatch]);

  const startScan = useCallback(() => {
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
      if (connectingDeviceIdsRef.current.has(deviceId)) return;
      if (connectedRef.current.has(deviceId)) {
        refreshConnectedSummary();
        return;
      }

      connectingDeviceIdsRef.current.add(deviceId);
      try {
        setErrorMessage(null);
        setStatus('connecting');
        // Update LiveMetricsContext so Hero shows CONNECTING state immediately.
        liveDevicesRef.current[deviceId] = {
          deviceId,
          deviceName: scanMapRef.current.get(deviceId)?.name ?? scanMapRef.current.get(deviceId)?.localName ?? deviceId,
          status: 'CONNECTING',
          metrics: liveDevicesRef.current[deviceId]?.metrics ?? {},
          lastSeenAt: Date.now(),
          source: 'ble',
        };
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

          // Mark device as RECONNECTING in LiveMetricsContext for Hero display.
          liveDevicesRef.current[d.id] = {
            ...(liveDevicesRef.current[d.id] ?? { deviceId: d.id, metrics: {}, lastSeenAt: Date.now() }),
            deviceId: d.id,
            status: 'RECONNECTING',
            source: 'ble',
          };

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
            // Mark as CONNECTED in LiveMetricsContext.
            liveDevicesRef.current[re.id] = {
              ...(liveDevicesRef.current[re.id] ?? { deviceId: re.id, metrics: {}, lastSeenAt: Date.now() }),
              deviceId: re.id,
              status: 'CONNECTED',
              source: 'ble',
            };
            await adapter.attachToDevice(re, pushPayload, (line) => setErrorMessage(line));
            setErrorMessage(null);
            connectingDeviceIdsRef.current.delete(re.id);
            refreshConnectedSummary();
          } catch (e) {
            connectingDeviceIdsRef.current.delete(d.id);
            // Mark as DISCONNECTED in LiveMetricsContext.
            liveDevicesRef.current[d.id] = {
              ...(liveDevicesRef.current[d.id] ?? { deviceId: d.id, metrics: {}, lastSeenAt: Date.now() }),
              deviceId: d.id,
              status: 'DISCONNECTED',
              source: 'ble',
            };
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
        // Mark as CONNECTED in LiveMetricsContext.
        liveDevicesRef.current[d.id] = {
          ...(liveDevicesRef.current[d.id] ?? { deviceId: d.id, metrics: {}, lastSeenAt: Date.now() }),
          deviceId: d.id,
          status: 'CONNECTED',
          source: 'ble',
        };
        connectingDeviceIdsRef.current.delete(d.id);
        refreshConnectedSummary();
      } catch (e) {
        connectingDeviceIdsRef.current.delete(deviceId);
        // Mark as DISCONNECTED on connect failure.
        liveDevicesRef.current[deviceId] = {
          ...(liveDevicesRef.current[deviceId] ?? { deviceId, metrics: {}, lastSeenAt: Date.now() }),
          deviceId,
          status: 'DISCONNECTED',
          source: 'ble',
        };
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

        // Mark as DISCONNECTED in LiveMetricsContext so Hero immediately updates.
        liveDevicesRef.current[id] = {
          ...(liveDevicesRef.current[id] ?? { deviceId: id, metrics: {}, lastSeenAt: Date.now() }),
          deviceId: id,
          status: 'DISCONNECTED',
          source: 'ble',
        };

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
    store
      .init()
      .then(() => setSqliteState('ready'))
      .catch((e) => {
        setSqliteState('error');
        console.error('Failed to init SQLite store:', e);
      });
  }, [store]);

  useEffect(() => {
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
