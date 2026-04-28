import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Device } from 'react-native-ble-plx';

import { type BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { UniversalGattAdapter } from '@/domains/ble/adapters/UniversalGattAdapter';
import { BleManagerService } from '@/domains/ble/core/BleManagerService';
import { GattDiscoveryServiceUUIDs } from '@/domains/ble/adapters/GattRegistry';
import { DataBuffer } from '@/shared/storage/DataBuffer';
import { getSharedPayloadStore } from '@/shared/storage/syncRuntime';
import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { getSharedSyncManagerAsync } from '@/shared/storage/syncRuntime';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';
import { liveDevicesRef, forceLiveMetricsSync, metricTypeToLiveKey } from '@/shared/context/LiveMetricsContext';
import { deviceEventEmitter } from '@/shared/events/DeviceEventEmitter';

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

  /** Devices that should not auto-reconnect (user intentionally removed them). */
  const blockedDeviceIdsRef = useRef<Set<string>>(new Set());
  /** Devices that are paused (user toggled off) — should not auto-reconnect. */
  const pausedDeviceIdsRef = useRef<Set<string>>(new Set());
  /** Set to true once destroy() is called; prevents any new async work after unmount. */
  const abortedRef = useRef(false);

  // Debounce error messages during reconnect phase to prevent UI jitter.
  // Instead of immediately showing "Disconnected. Reconnecting…", we delay
  // the error message so brief disconnects don't cause visible flickering.
  const errorMessageTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingErrorMessageRef = useRef<string | null>(null);

  const showErrorMessageDebounced = useCallback((msg: string, delayMs = 1500) => {
    pendingErrorMessageRef.current = msg;
    if (errorMessageTimerRef.current) {
      clearTimeout(errorMessageTimerRef.current);
    }
    errorMessageTimerRef.current = setTimeout(() => {
      // Only show if still in reconnecting state
      if (pendingErrorMessageRef.current === msg) {
        setErrorMessage(msg);
        pendingErrorMessageRef.current = null;
      }
    }, delayMs);
  }, []);

  const clearErrorMessageDebounced = useCallback(() => {
    pendingErrorMessageRef.current = null;
    if (errorMessageTimerRef.current) {
      clearTimeout(errorMessageTimerRef.current);
      errorMessageTimerRef.current = null;
    }
    setErrorMessage(null);
  }, []);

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
        const syncManager = await getSharedSyncManagerAsync();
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
    [logBleSync, store, metricEventEmitter]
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

  /** Reset all data buffers — call when disconnecting or tearing down. */
  const resetAllDataBuffers = useCallback((deviceId?: string) => {
    console.log('[useBleEdgeStream] resetAllDataBuffers START', { deviceId });
    stopUiThrottle();
    uiQueueRef.current = [];
    dbBatchRef.current = [];
    // Clear the React state payload log so stale data no longer drives the UI.
    setPayloadLog([]);
    // Hard-delete payload records from SQLite for the disconnected device.
    // Without this, a disconnected device still shows a growing sparkline from
    // old DB records that were never removed.
    if (deviceId) {
      void store.deleteByDeviceId(deviceId);
    }
    console.log('[useBleEdgeStream] resetAllDataBuffers END', { deviceId });
  }, [stopUiThrottle, store]);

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
    clearErrorMessageDebounced();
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
          showErrorMessageDebounced(
            'Không tìm thấy thiết bị BLE. Kiểm tra Bluetooth đang bật, thiết bị đã quảng bá service GATT tương thích, và app có quyền Bluetooth.',
            3000
          );
        }
      },
      onError: (e) => {
        showErrorMessageDebounced(String(e), 2000);
        setStatus('idle');
      },
    }).catch((e) => {
      showErrorMessageDebounced(String(e), 2000);
      setStatus('idle');
    });
  }, [bleService, showErrorMessageDebounced, clearErrorMessageDebounced]);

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
    async (deviceId: string): Promise<boolean> => {
      if (abortedRef.current) return false;
      if (connectingDeviceIdsRef.current.has(deviceId)) return false;
      if (connectedRef.current.has(deviceId)) {
        refreshConnectedSummary();
        return true;
      }

      // If device is not in scan list, start scanning and wait for it to appear
      // Add to connecting set immediately so UI shows "connecting" right away,
      // before we even wait for the device to appear in scan results.
      connectingDeviceIdsRef.current.add(deviceId);

      if (!scanMapRef.current.has(deviceId)) {
        console.log(`[BLE] Device ${deviceId} not in scan list, starting scan...`);
        startScan();
        // Wait up to 10 seconds for device to appear in scan results
        const maxWaitMs = 10_000;
        const checkInterval = 500;
        let waited = 0;
        await new Promise<void>((resolve) => {
          const check = () => {
            if (scanMapRef.current.has(deviceId)) {
              resolve();
              return;
            }
            waited += checkInterval;
            if (waited >= maxWaitMs) {
              console.log(`[BLE] Device ${deviceId} not found after ${maxWaitMs}ms, clearing connecting state`);
              connectingDeviceIdsRef.current.delete(deviceId);
              resolve();
              return;
            }
            setTimeout(check, checkInterval);
          };
          check();
        });
      }

      connectingDeviceIdsRef.current.add(deviceId);
      try {
        setErrorMessage(null);
        setStatus('connecting');
        if (abortedRef.current) {
          connectingDeviceIdsRef.current.delete(deviceId);
          return false;
        }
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
        if (abortedRef.current) {
          connectingDeviceIdsRef.current.delete(deviceId);
          return false;
        }
        connectedRef.current.set(d.id, d);
        await updateDeviceServicesInScanList(d);

        // Persist device to backend so auto-reconnect list stays up-to-date.
        // (DevicePersistenceService.registerDevice handles backend sync; no duplicate needed here)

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

          // Skip auto-reconnect if device was blocked (user intentionally removed it)
          // or paused (user toggled off via Disconnect button).
          if (blockedDeviceIdsRef.current.has(d.id) || pausedDeviceIdsRef.current.has(d.id)) {
            liveDevicesRef.current[d.id] = {
              ...(liveDevicesRef.current[d.id] ?? { deviceId: d.id, metrics: {}, lastSeenAt: Date.now() }),
              deviceId: d.id,
              status: 'DISCONNECTED',
              source: 'ble',
            };
            forceLiveMetricsSync();
            clearErrorMessageDebounced();
            if (pausedDeviceIdsRef.current.has(d.id)) {
              setErrorMessage('Device paused. Toggle on to reconnect.');
            } else {
              setErrorMessage('Device removed. Auto-reconnect disabled.');
            }
            refreshConnectedSummary();
            return;
          }

          // Prevent duplicate reconnect attempts: only proceed if not already connecting/reconnecting.
          if (connectingDeviceIdsRef.current.has(d.id)) {
            return;
          }

          connectingDeviceIdsRef.current.add(d.id);
          // Debounce error message so brief disconnects don't cause UI jitter.
          showErrorMessageDebounced('Disconnected. Reconnecting…', 2000);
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
            forceLiveMetricsSync();
            await adapter.attachToDevice(re, pushPayload, (line) => {
              clearErrorMessageDebounced();
              setErrorMessage(line);
            });
            // Restart UI throttle and DB batch workers so live data resumes on reconnect.
            startUiThrottle();
            startDbBatchWorker();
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
            forceLiveMetricsSync();
            clearErrorMessageDebounced();
            setErrorMessage(`Reconnect failed: ${String(e)}`);
            refreshConnectedSummary();
            if (connectedRef.current.size === 0) {
              setStatus('idle');
            }
          }
        });
        disconnectSubByDeviceRef.current.set(d.id, disconnectSub);

        startUiThrottle();
        startDbBatchWorker();
        await adapter.attachToDevice(d, pushPayload, (line) => {
          clearErrorMessageDebounced();
          setErrorMessage(line);
        });
        // Mark as CONNECTED in LiveMetricsContext.
        liveDevicesRef.current[d.id] = {
          ...(liveDevicesRef.current[d.id] ?? { deviceId: d.id, metrics: {}, lastSeenAt: Date.now() }),
          deviceId: d.id,
          status: 'CONNECTED',
          source: 'ble',
        };
        forceLiveMetricsSync();
        connectingDeviceIdsRef.current.delete(d.id);
        refreshConnectedSummary();
        return true;
      } catch (e) {
        connectingDeviceIdsRef.current.delete(deviceId);
        // Mark as DISCONNECTED on connect failure.
        liveDevicesRef.current[deviceId] = {
          ...(liveDevicesRef.current[deviceId] ?? { deviceId, metrics: {}, lastSeenAt: Date.now() }),
          deviceId,
          status: 'DISCONNECTED',
          source: 'ble',
        };
        forceLiveMetricsSync();
        clearErrorMessageDebounced();
        setErrorMessage(String(e));
        refreshConnectedSummary();
        if (connectedRef.current.size === 0) {
          setStatus('idle');
        }
        return false;
      }
    },
    [adapter, bleService, pushPayload, refreshConnectedSummary, startUiThrottle, startDbBatchWorker, updateDeviceServicesInScanList, showErrorMessageDebounced, clearErrorMessageDebounced]
  );

  const disconnect = useCallback(
    async (deviceId?: string, paused = false) => {
      if (abortedRef.current) return;
      const targets =
        typeof deviceId === 'string' && deviceId.length > 0
          ? [deviceId]
          : Array.from(connectedRef.current.keys());

      console.log('[useBleEdgeStream] disconnect START', { deviceId, paused, targetCount: targets.length, targets });
      // Reset all data buffers for the disconnected device(s).
      // This clears pending UI queue entries so stale payloads
      // don't continue to appear in the live chat after disconnect.
      resetAllDataBuffers();
      // Hard-delete all payload records from SQLite for each disconnected device
      // so sparkline data from a device that is offline does not persist in the DB.
      for (const id of targets) {
        console.log('[useBleEdgeStream] disconnect: deleting DB records for', { id });
        void store.deleteByDeviceId(id);
      }

      for (const id of targets) {
        // Mark as paused BEFORE disconnect fires the onDeviceDisconnected callback
        if (paused) {
          console.log('[useBleEdgeStream] disconnect: marking paused', { id });
          pausedDeviceIdsRef.current.add(id);
        }

        adapter.detachDevice(id);
        disconnectSubByDeviceRef.current.get(id)?.remove();
        disconnectSubByDeviceRef.current.delete(id);
        connectedRef.current.delete(id);
        connectingDeviceIdsRef.current.delete(id);

        // Mark as DISCONNECTED in LiveMetricsContext so Hero immediately updates.
        console.log('[useBleEdgeStream] Setting device status to DISCONNECTED:', id);
        liveDevicesRef.current[id] = {
          ...(liveDevicesRef.current[id] ?? { deviceId: id, metrics: {}, lastSeenAt: Date.now() }),
          deviceId: id,
          status: 'DISCONNECTED',
          source: 'ble',
        };
        console.log('[useBleEdgeStream] Calling forceLiveMetricsSync');
        // Force immediate UI sync so Hero card updates right away
        forceLiveMetricsSync();
        console.log('[useBleEdgeStream] After forceLiveMetricsSync, ref status:', liveDevicesRef.current[id]?.status);

        try {
          await bleService.disconnect(id);
          console.log('[useBleEdgeStream] disconnect: bleService.disconnect DONE', { id });
        } catch {
          // ignore disconnect errors
        }
      }

      refreshConnectedSummary();

      if (connectedRef.current.size === 0 && connectingDeviceIdsRef.current.size === 0) {
        console.log('[useBleEdgeStream] disconnect: no more connected devices, stopping workers');
        stopUiThrottle();
        stopDbBatchWorker();
      }
      console.log('[useBleEdgeStream] disconnect END', { deviceId, paused });
    },
    [adapter, bleService, refreshConnectedSummary, stopDbBatchWorker, stopUiThrottle, store]
  );

  const clearPayloadLog = useCallback(() => setPayloadLog([]), []);
  const clearSyncLog = useCallback(() => setSyncLog([]), []);

  /**
   * Block a device from auto-reconnecting.
   * Call this when user intentionally removes a device.
   */
  const blockDevice = useCallback((deviceId: string) => {
    blockedDeviceIdsRef.current.add(deviceId);
    bleService.blockDevice(deviceId);
  }, [bleService]);

  /**
   * Pause a device: prevent auto-reconnect on disconnect.
   * Call this when user taps "Disconnect" to pause sync.
   */
  const pauseDevice = useCallback((deviceId: string) => {
    pausedDeviceIdsRef.current.add(deviceId);
  }, []);

  /**
   * Unpause a device: allow auto-reconnect on disconnect.
   * Call this when user toggles the device back on.
   */
  const unpauseDevice = useCallback((deviceId: string) => {
    pausedDeviceIdsRef.current.delete(deviceId);
  }, []);

  /**
   * Clean up all BLE resources and reset state.
   * Call this when the hook is unmounting or user intentionally tears down.
   */
  const teardown = useCallback(() => {
    adapter.detachAll();
    abortedRef.current = true;
    // Clear debounced error message timer
    if (errorMessageTimerRef.current) {
      clearTimeout(errorMessageTimerRef.current);
      errorMessageTimerRef.current = null;
    }
    pendingErrorMessageRef.current = null;
    for (const sub of disconnectSubByDeviceRef.current.values()) {
      sub.remove();
    }
    disconnectSubByDeviceRef.current.clear();
    connectedRef.current.clear();
    connectingDeviceIdsRef.current.clear();
    setConnectedDeviceIds([]);
    setConnectedDeviceId(null);
    setErrorMessage(null);
    // Reset all data buffers so no stale data leaks to UI.
    resetAllDataBuffers();
    bleService.destroy();
  }, [adapter, bleService, resetAllDataBuffers]);

  useEffect(() => {
    store
      .init()
      .then(() => setSqliteState('ready'))
      .catch((e) => {
        setSqliteState('error');
        console.error('Failed to init SQLite store:', e);
      });
  }, [store]);

  // Listen for device blocked events from DevicePersistenceService.
  useEffect(() => {
    const sub = deviceEventEmitter.addBlockedListener((event) => {
      blockDevice(event.deviceId);
    });
    return () => sub.remove();
  }, [blockDevice]);

  useEffect(() => {
    const sub = bleService.onStateChange((state) => setBleRadioState(state), true);
    return () => sub.remove();
  }, [bleService]);

  useEffect(() => () => teardown(), []);

  /**
   * Read a GATT characteristic from a connected device.
   * Returns decoded UTF-8 string value, or null on failure.
   */
  const readCharacteristic = useCallback(
    async (deviceId: string, serviceUUID: string, characteristicUUID: string): Promise<string | null> => {
      return bleService.readCharacteristicById(deviceId, serviceUUID, characteristicUUID);
    },
    [bleService],
  );

  return {
    status,
    sqliteState,
    errorMessage,
    bleRadioState,
    scanMode,
    connectedDeviceId,
    connectedDeviceIds,
    connectingDeviceIds: Array.from(connectingDeviceIdsRef.current),
    scanList,
    payloadLog,
    syncLog,
    bufferSize: buffer.size(),
    startScan,
    stopScan,
    connectById,
    readCharacteristic,
    disconnect,
    blockDevice,
    pauseDevice,
    unpauseDevice,
    clearPayloadLog,
    clearSyncLog,
    resetAllDataBuffers,
  };
}
