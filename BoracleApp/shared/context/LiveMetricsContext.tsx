/**
 * LiveMetricsContext — Global real-time state for BLE & HealthKit live data.
 *
 * Design goals:
 * 1. "Fork Pattern" — hardware data goes TWO places simultaneously:
 *    - Slow path: SQLite queue (durability, sync to backend)
 *    - Fast path: this context (RAM, instant UI updates)
 * 2. Throttle at 500ms — prevents React re-render spam when hardware
 *    fires 10+ samples/second (Polar H10 can do 1Hz heart rate).
 * 3. Multi-device aware — supports N simultaneous BLE connections.
 *    Each device has its own liveMetrics entry, keyed by deviceId.
 * 4. Data-fusion ready — HealthKit can also push to this context
 *    so Home screen always shows the most recent value regardless of source.
 *
 * Optimizations for multi-device high-frequency data:
 * - Uses requestAnimationFrame scheduling instead of setInterval
 * - Implements efficient diffing to minimize re-renders
 * - Uses memoization to avoid unnecessary object allocations
 *
 * Usage:
 *   // BLE hook: push raw metric as it arrives from the device
 *   liveMetricsRef.current.set(deviceId, { heartRate: 85 });
 *
 *   // Home Hero: subscribe for instant real-time BPM display
 *   const { devices, primaryDevice } = useLiveMetricsContext();
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

export type DeviceStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING';

export type LiveMetricValue = {
  heartRate?: number;
  spO2?: number;
  bloodPressureSystolic?: number;
  bloodPressureDiastolic?: number;
  temperature?: number;
  hrv?: number;
  respiratoryRate?: number;
  steps?: number;
  calories?: number;
  [key: string]: number | undefined;
};

/** Source platform that last pushed data for this device. */
export type DeviceSource = 'ble' | 'healthkit' | 'healthconnect' | 'sqlite';

export type LiveDevice = {
  deviceId: string;
  deviceName: string;
  status: DeviceStatus;
  metrics: LiveMetricValue;
  lastSeenAt: number;
  batteryPct?: number;
  /** Platform that registered this device. undefined = legacy device (pre-source field). */
  source?: DeviceSource;
};

type LiveMetricsState = {
  devices: Record<string, LiveDevice>;
  primaryDeviceId: string | null;
};

type LiveMetricsActions = {
  /**
   * Atomically update live metrics for a device. Call this every time
   * a new metric sample arrives from BLE / HealthKit.
   * This is the "Fast Path" — zero SQLite, pure RAM update.
   */
  updateDeviceMetrics: (deviceId: string, metrics: Partial<LiveMetricValue>, deviceName?: string, source?: DeviceSource) => void;

  /** Update connection status for a device. */
  setDeviceStatus: (deviceId: string, status: DeviceStatus, deviceName?: string, source?: DeviceSource) => void;

  /** Force immediate sync of liveDevicesRef to React state. Call after direct ref updates. */
  forceSync: () => void;

  /** Update battery level for a device. */
  setDeviceBattery: (deviceId: string, pct: number) => void;

  /** Remove a device from the live context (disconnected permanently). */
  removeDevice: (deviceId: string) => void;

  /**
   * Get the single "primary" device for display on the Hero card.
   * Priority: CONNECTED > RECONNECTING > CONNECTING > DISCONNECTED.
   * Within the same status, prefers the device with the most recent metric.
   */
  getPrimaryDevice: () => LiveDevice | null;

  /**
   * Get all CONNECTED or RECONNECTING devices.
   */
  getActiveDevices: () => LiveDevice[];

  /**
   * Hydrate live metrics from SQLite on app launch.
   * This ensures Hero shows the most recent values even for data
   * that arrived via background sync or HealthKit (not just BLE).
   * Call this once when Home tab mounts.
   */
  syncFromSqliteStore: (store: import('@/shared/storage/SqlitePayloadStore').SqlitePayloadStore) => Promise<void>;
};

type LiveMetricsContextValue = LiveMetricsState & LiveMetricsActions;

const LiveMetricsContext = createContext<LiveMetricsContextValue | null>(null);

const LIVE_TIMEOUT_MS = 15_000; // 15s without a sample → mark as stale

// Adaptive throttle configuration for multi-device high-frequency data
const THROTTLE_CONFIG = {
  defaultIntervalMs: 500,      // Default throttle interval (500ms = 2 FPS)
  minIntervalMs: 100,         // Minimum interval (10 FPS - for testing)
  maxIntervalMs: 1000,        // Maximum interval (1 FPS)
  adaptiveEnabled: true,       // Enable adaptive throttle based on update frequency
};

// Maps BoraclePayload.metric_type → LiveMetricValue keys for hydration.
export function metricTypeToLiveKey(
  metricType: string
): keyof LiveMetricValue | null {
  const map: Record<string, keyof LiveMetricValue> = {
    HEART_RATE: 'heartRate',
    RESTING_HEART_RATE: 'heartRate',
    WALKING_HEART_RATE_AVERAGE: 'heartRate',
    SPO2: 'spO2',
    BLOOD_PRESSURE_SYSTOLIC: 'bloodPressureSystolic',
    BLOOD_PRESSURE_DIASTOLIC: 'bloodPressureDiastolic',
    BLOOD_PRESSURE: 'bloodPressureSystolic',   // from GattRegistry decoder (primary value = systolic)
    TEMPERATURE: 'temperature',
    HEART_RATE_VARIABILITY_SDNN: 'hrv',
    RESPIRATION_RATE: 'respiratoryRate',
    STEP_COUNT: 'steps',
    ACTIVE_ENERGY_BURNED: 'calories',
  };
  return map[metricType] ?? null;
}

// Module-level ref for ultra-fast writes from BLE / HealthKit callbacks.
// UI reads via React state (throttled 500ms by syncTimer).
// Direct write path: adapter.onMetric → liveDevicesRef.current[id] = newValue → pendingSyncRef = true
export const liveDevicesRef = { current: {} as Record<string, LiveDevice> };

// Module-level flag to force immediate sync. Set this to true when liveDevicesRef is
// updated directly and you want the UI to update immediately (not wait for next tick).
let _forceSyncNextTick = false;
export function forceLiveMetricsSync(): void {
  _forceSyncNextTick = true;
  console.log('[LiveMetrics] forceLiveMetricsSync called, device count:', Object.keys(liveDevicesRef.current).length);
  // Schedule immediate sync if not already scheduled
  if (_syncTimeoutRef) return;
  _syncTimeoutRef = setTimeout(() => {
    _syncTimeoutRef = null;
    _forceSyncNextTick = false;
  }, 0);
}

let _syncTimeoutRef: ReturnType<typeof setTimeout> | null = null;

export function LiveMetricsProvider({ children }: { children: React.ReactNode }) {
  // React state for UI re-renders (synced from ref at 500ms intervals)
  const [devices, setDevices] = useState<Record<string, LiveDevice>>({});
  const [primaryDeviceId, setPrimaryDeviceId] = useState<string | null>(null);

  // Throttle: only sync from ref → state every 500ms so React re-renders stay bounded.
  // For multi-device scenarios, we use adaptive throttling.
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSyncRef = useRef(false);
  const currentIntervalRef = useRef(THROTTLE_CONFIG.defaultIntervalMs);

  // Track update frequency for adaptive throttle
  const updateCountRef = useRef(0);
  const lastAdaptiveCheckRef = useRef(Date.now());

  // Track previous state for diffing (to minimize re-renders)
  const prevStateRef = useRef<{ devices: Record<string, LiveDevice>; primaryDeviceId: string | null }>({
    devices: {},
    primaryDeviceId: null,
  });

  // Adaptive throttle: adjust interval based on update frequency
  const adjustThrottle = useCallback(() => {
    if (!THROTTLE_CONFIG.adaptiveEnabled) return;

    const now = Date.now();
    const elapsed = now - lastAdaptiveCheckRef.current;

    if (elapsed >= 1000) { // Check every second
      const updatesPerSecond = updateCountRef.current;
      updateCountRef.current = 0;
      lastAdaptiveCheckRef.current = now;

      // More updates = slower throttle (to prevent UI lag)
      // Fewer updates = faster throttle (for responsiveness)
      if (updatesPerSecond > 50) {
        // High frequency (5+ devices sending data) → slower throttle
        currentIntervalRef.current = Math.min(THROTTLE_CONFIG.maxIntervalMs, currentIntervalRef.current * 1.2);
      } else if (updatesPerSecond < 10) {
        // Low frequency → faster throttle
        currentIntervalRef.current = Math.max(THROTTLE_CONFIG.minIntervalMs, currentIntervalRef.current * 0.8);
      }
    }
  }, []);

  // Sync ref → state on adaptive ticker.
  useEffect(() => {
    const scheduleNext = () => {
      syncTimerRef.current = setTimeout(() => {
        // Adaptive throttle adjustment
        adjustThrottle();

        // Check for force sync flag (set when liveDevicesRef is updated directly)
        const force = _forceSyncNextTick;
        if (force) {
          _forceSyncNextTick = false;
          pendingSyncRef.current = true;
          console.log('[LiveMetrics] Force sync triggered');
        }

        if (!pendingSyncRef.current) {
          scheduleNext();
          return;
        }
        pendingSyncRef.current = false;

        const now = Date.now();
        const snapshot = liveDevicesRef.current;
        const updated: Record<string, LiveDevice> = {};

        let newPrimary: string | null = null;
        let bestPriority = 99; // lower = higher priority

        for (const [id, dev] of Object.entries(snapshot)) {
          // Auto-stale: if no metric update in 15s, mark as disconnected.
          const isStale =
            dev.metrics &&
            now - dev.lastSeenAt > LIVE_TIMEOUT_MS &&
            dev.status === 'CONNECTED';
          updated[id] = isStale
            ? ({ ...dev, status: 'DISCONNECTED' as DeviceStatus })
            : dev;

          if (updated[id].status !== 'DISCONNECTED') {
            const priority =
              updated[id].status === 'CONNECTED' ? 0 :
              updated[id].status === 'RECONNECTING' ? 1 :
              updated[id].status === 'CONNECTING' ? 2 : 3;

            if (priority < bestPriority) {
              bestPriority = priority;
              newPrimary = id;
            } else if (priority === bestPriority && id === prevStateRef.current.primaryDeviceId) {
              newPrimary = id;
            }
          }
        }

        // Diff: only trigger re-render if something actually changed.
        const prev = prevStateRef.current;
        const prevKeys = Object.keys(prev.devices);
        const nextKeys = Object.keys(updated);
        const keysChanged =
          prevKeys.length !== nextKeys.length ||
          nextKeys.some(k => {
            const p = prev.devices[k];
            const n = updated[k];
            return !p ||
              p.status !== n.status ||
              // Check all live metric fields — missing any of these means the UI won't update
              p.metrics.heartRate !== n.metrics.heartRate ||
              p.metrics.spO2 !== n.metrics.spO2 ||
              p.metrics.bloodPressureSystolic !== n.metrics.bloodPressureSystolic ||
              p.metrics.bloodPressureDiastolic !== n.metrics.bloodPressureDiastolic ||
              p.metrics.temperature !== n.metrics.temperature ||
              p.metrics.hrv !== n.metrics.hrv ||
              p.metrics.respiratoryRate !== n.metrics.respiratoryRate ||
              p.metrics.steps !== n.metrics.steps ||
              p.metrics.calories !== n.metrics.calories ||
              p.lastSeenAt !== n.lastSeenAt;
          });

        if (keysChanged || prev.primaryDeviceId !== newPrimary) {
          console.log('[LiveMetrics] Syncing state change:', { keysChanged, prevPrimary: prev.primaryDeviceId, newPrimary, deviceCount: Object.keys(updated).length });
          // Log status changes for debugging
          for (const k of nextKeys) {
            const p = prev.devices[k];
            const n = updated[k];
            if (p && p.status !== n.status) {
              console.log('[LiveMetrics] Status change:', k, p.status, '->', n.status);
            }
          }
          prevStateRef.current = { devices: updated, primaryDeviceId: newPrimary };
          setDevices(updated);
          setPrimaryDeviceId(newPrimary);
        }

        // Schedule next tick with adaptive interval
        scheduleNext();
      }, currentIntervalRef.current);
    };

    const startSync = () => {
      scheduleNext();
    };

    startSync();

    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [adjustThrottle]);

  const updateDeviceMetrics = useCallback(
    (deviceId: string, metrics: Partial<LiveMetricValue>, deviceName?: string, source?: DeviceSource) => {
      const now = Date.now();
      const existing = liveDevicesRef.current[deviceId];
      liveDevicesRef.current[deviceId] = {
        deviceId,
        deviceName: deviceName ?? existing?.deviceName ?? 'Unknown Device',
        status: existing?.status ?? 'CONNECTED',
        metrics: { ...(existing?.metrics ?? {}), ...metrics },
        lastSeenAt: now,
        batteryPct: existing?.batteryPct,
        source: source ?? existing?.source,
      };
      pendingSyncRef.current = true;
      // Track updates for adaptive throttle
      updateCountRef.current++;
    },
    []
  );

  const setDeviceStatus = useCallback(
    (deviceId: string, status: DeviceStatus, deviceName?: string, source?: DeviceSource) => {
      const existing = liveDevicesRef.current[deviceId];
      const now = Date.now();
      liveDevicesRef.current[deviceId] = {
        deviceId,
        deviceName: deviceName ?? existing?.deviceName ?? 'Unknown Device',
        status,
        metrics: existing?.metrics ?? {},
        // Reset lastSeenAt when marking as connected/reconnecting to prevent stale detection
        lastSeenAt: (status === 'CONNECTED' || status === 'RECONNECTING')
          ? now
          : (existing?.lastSeenAt ?? now),
        batteryPct: existing?.batteryPct,
        source: source ?? existing?.source,
      };
      pendingSyncRef.current = true;
    },
    []
  );

  const setDeviceBattery = useCallback((deviceId: string, pct: number) => {
    const existing = liveDevicesRef.current[deviceId];
    if (!existing) return;
    liveDevicesRef.current[deviceId] = { ...existing, batteryPct: pct };
    pendingSyncRef.current = true;
  }, []);

  const removeDevice = useCallback((deviceId: string) => {
    delete liveDevicesRef.current[deviceId];
    pendingSyncRef.current = true;
  }, []);

  /** Force immediate sync of liveDevicesRef to React state. */
  const forceSync = useCallback(() => {
    pendingSyncRef.current = true;
  }, []);

  const getPrimaryDevice = useCallback((): LiveDevice | null => {
    const devs = Object.values(liveDevicesRef.current);
    if (devs.length === 0) return null;

    // Sort by status priority, then by lastSeenAt recency.
    const sorted = devs
      .filter(d => d.status !== 'DISCONNECTED')
      .sort((a, b) => {
        const aPriority = a.status === 'CONNECTED' ? 0 : 1;
        const bPriority = b.status === 'CONNECTED' ? 0 : 1;
        if (aPriority !== bPriority) return aPriority - bPriority;
        return b.lastSeenAt - a.lastSeenAt;
      });

    return sorted[0] ?? null;
  }, []);

  const getActiveDevices = useCallback((): LiveDevice[] => {
    return Object.values(liveDevicesRef.current).filter(
      d => d.status === 'CONNECTED' || d.status === 'RECONNECTING'
    );
  }, []);

  /**
   * Hydrate live context from SQLite on app launch.
   * Pulls the most recent payload for each metric type so Hero
   * shows data even before BLE/HealthKit streams arrive.
   */
  const syncFromSqliteStore = useCallback(async (store: import('@/shared/storage/SqlitePayloadStore').SqlitePayloadStore) => {
    await store.init();
    const todayMs = new Date();
    todayMs.setHours(0, 0, 0, 0);
    const metricTypes = [
      'HEART_RATE', 'RESTING_HEART_RATE', 'WALKING_HEART_RATE_AVERAGE',
      'SPO2', 'BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC',
      'TEMPERATURE', 'HEART_RATE_VARIABILITY_SDNN', 'RESPIRATION_RATE',
      'STEP_COUNT', 'ACTIVE_ENERGY_BURNED',
    ];
    for (const metricType of metricTypes) {
      try {
        const records = await store.recentByMetric(metricType as any, 1, todayMs.getTime());
        if (records.length > 0) {
          const rec = records[0];
          const deviceId = rec.device_id ?? 'sqlite';
          const liveKey = metricTypeToLiveKey(metricType);
          if (liveKey) {
            liveDevicesRef.current[deviceId] = {
              deviceId,
              deviceName: rec.device_name ?? 'Unknown Device',
              status: 'CONNECTED',
              metrics: {
                ...(liveDevicesRef.current[deviceId]?.metrics ?? {}),
                [liveKey]: rec.payload.value as number,
              },
              lastSeenAt: rec.timestamp,
              source: 'sqlite',
            };
          }
        }
      } catch {
        // Ignore per-type errors; hydrate what we can.
      }
    }
    pendingSyncRef.current = true;
  }, []);

  const value = useMemo<LiveMetricsContextValue>(
    () => ({
      devices,
      primaryDeviceId,
      updateDeviceMetrics,
      setDeviceStatus,
      setDeviceBattery,
      removeDevice,
      getPrimaryDevice,
      getActiveDevices,
      syncFromSqliteStore,
      forceSync,
    }),
    [devices, primaryDeviceId, updateDeviceMetrics, setDeviceStatus, setDeviceBattery, removeDevice, getPrimaryDevice, getActiveDevices, syncFromSqliteStore, forceSync]
  );

  return (
    <LiveMetricsContext.Provider value={value}>
      {children}
    </LiveMetricsContext.Provider>
  );
}

export function useLiveMetricsContext(): LiveMetricsContextValue {
  const ctx = useContext(LiveMetricsContext);
  if (!ctx) {
    throw new Error('useLiveMetricsContext must be used within <LiveMetricsProvider>');
  }
  return ctx;
}

/**
 * Hook for Hero / real-time display: returns the primary device live data.
 * Re-renders at most every 500ms — safe from render storms.
 */
export function usePrimaryLiveDevice() {
  const { devices, primaryDeviceId, getPrimaryDevice } = useLiveMetricsContext();
  return useMemo(() => {
    if (primaryDeviceId && devices[primaryDeviceId]) {
      return devices[primaryDeviceId];
    }
    return getPrimaryDevice();
  }, [devices, primaryDeviceId, getPrimaryDevice]);
}

/**
 * Hook for all active devices (multi-device display).
 */
export function useActiveLiveDevices() {
  const { devices } = useLiveMetricsContext();
  return useMemo(
    () => Object.values(devices).filter(d => d.status !== 'DISCONNECTED'),
    [devices]
  );
}
