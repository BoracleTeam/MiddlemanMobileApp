/**
 * BackgroundMonitor
 *
 * Auto-reconnect logic for known BLE devices.
 *
 * Strategy:
 * - On mount: load known device IDs from DevicePersistenceService
 * - Watch scanList from useBleEdgeStream
 * - When a known device appears in scan results but is NOT yet connected → auto-connect
 * - Exponential backoff: 5s → 10s → 20s → 40s → 60s max between retries
 * - Stops retrying after MAX_ATTEMPTS or until device is discovered
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { devicePersistenceService } from '@/domains/device-dashboard/services/DevicePersistenceService';

const BASE_RETRY_MS = 5_000;
const MAX_RETRY_MS = 60_000;
const MAX_ATTEMPTS = 8;

export type BackgroundMonitorStatus =
  | 'idle'
  | 'watching'
  | 'reconnecting'
  | 'paused';

type BackgroundMonitorArgs = {
  /** IDs of currently connected devices (from useBleEdgeStream) */
  connectedDeviceIds: string[];
  /** Current scan list from useBleEdgeStream */
  scanList: Array<{ id: string; name?: string | null; localName?: string | null }>;
  /** Whether BLE is actively scanning */
  isScanning: boolean;
  /** Connect by device ID – from useBleEdgeStream */
  connectById: (deviceId: string) => void;
  /** Start scanning – from useBleEdgeStream */
  startScan: () => void;
  /** Whether auto-reconnect is enabled (from user preference) */
  enabled: boolean;
};

export type BackgroundMonitorResult = {
  status: BackgroundMonitorStatus;
  knownDeviceIds: string[];
  lastReconnectAttemptAt: number | null;
  reconnectAttempts: number;
  refreshKnownDevices: () => Promise<void>;
};

export function useBackgroundMonitor({
  connectedDeviceIds,
  scanList,
  isScanning,
  connectById,
  startScan,
  enabled,
}: BackgroundMonitorArgs): BackgroundMonitorResult {
  const [knownDeviceIds, setKnownDeviceIds] = useState<string[]>([]);
  const [status, setStatus] = useState<BackgroundMonitorStatus>('idle');
  const [lastReconnectAttemptAt, setLastReconnectAttemptAt] = useState<number | null>(null);
  const [reconnectAttempts, setReconnectAttempts] = useState(0);

  const attemptsRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  // Load known devices from local cache on mount
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const ids = await devicePersistenceService.getKnownBleDeviceIds();
      if (!cancelled) {
        setKnownDeviceIds(ids);
        if (ids.length > 0) {
          setStatus('watching');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Track foreground/background app state
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      appStateRef.current = nextState;
      if (nextState === 'active') {
        // App came back to foreground – resume watching
        if (knownDeviceIds.length > 0 && enabled) {
          setStatus('watching');
        }
      } else if (nextState === 'background') {
        setStatus('paused');
      }
    });
    return () => subscription.remove();
  }, [enabled, knownDeviceIds.length]);

  // Calculate next retry delay (exponential backoff)
  const nextRetryDelayMs = useCallback((attempt: number): number => {
    const delay = BASE_RETRY_MS * Math.pow(2, attempt);
    return Math.min(delay, MAX_RETRY_MS);
  }, []);

  // Clear any pending retry timer
  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  // Core: watch scanList for known devices that are not connected
  useEffect(() => {
    if (!enabled || status === 'paused') return;
    if (knownDeviceIds.length === 0) return;

    // Find known devices visible in scan but not connected
    const reconnectCandidates = scanList.filter(
      (d) => knownDeviceIds.includes(d.id) && !connectedDeviceIds.includes(d.id)
    );

    if (reconnectCandidates.length === 0) return;
    if (attemptsRef.current >= MAX_ATTEMPTS) return;

    // Attempt reconnect with first candidate
    const target = reconnectCandidates[0];
    const attempt = attemptsRef.current;
    const delay = attempt === 0 ? 1_500 : nextRetryDelayMs(attempt - 1);

    clearRetryTimer();
    retryTimerRef.current = setTimeout(() => {
      attemptsRef.current += 1;
      setReconnectAttempts(attemptsRef.current);
      setLastReconnectAttemptAt(Date.now());
      setStatus('reconnecting');
      connectById(target.id);
    }, delay);
  }, [
    clearRetryTimer,
    connectedDeviceIds,
    connectById,
    enabled,
    knownDeviceIds,
    nextRetryDelayMs,
    scanList,
    status,
  ]);

  // When a device connects successfully, reset attempt counter and update persistence
  useEffect(() => {
    const justConnected = connectedDeviceIds.filter((id) => knownDeviceIds.includes(id));
    if (justConnected.length === 0) return;

    attemptsRef.current = 0;
    setReconnectAttempts(0);
    setStatus('watching');
    clearRetryTimer();

    // Update lastConnectedAt in local cache for reconnected devices
    for (const deviceId of justConnected) {
      void devicePersistenceService.touchLastConnected(deviceId);
    }
  }, [clearRetryTimer, connectedDeviceIds, knownDeviceIds]);

  // When not scanning and we have known devices but none connected → start scan
  useEffect(() => {
    if (!enabled) return;
    if (appStateRef.current !== 'active') return;
    if (knownDeviceIds.length === 0) return;

    const allKnownConnected = knownDeviceIds.every((id) => connectedDeviceIds.includes(id));
    if (allKnownConnected) return;
    if (isScanning) return;

    // Debounce scan start: only trigger after 3s of not scanning
    const timer = setTimeout(() => {
      startScan();
    }, 3_000);

    return () => clearTimeout(timer);
  }, [connectedDeviceIds, enabled, isScanning, knownDeviceIds, startScan]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearRetryTimer();
    };
  }, [clearRetryTimer]);

  /**
   * Public API: refresh known device list (call after a new device is registered)
   */
  const refreshKnownDevices = useCallback(async () => {
    const ids = await devicePersistenceService.getKnownBleDeviceIds();
    setKnownDeviceIds(ids);
    if (ids.length > 0) {
      setStatus('watching');
    }
  }, []);

  // Expose refreshKnownDevices via a ref so callers can trigger it
  // (stored in a ref to avoid dep array issues)
  const refreshRef = useRef(refreshKnownDevices);
  refreshRef.current = refreshKnownDevices;

  return {
    status,
    knownDeviceIds,
    lastReconnectAttemptAt,
    reconnectAttempts,
    refreshKnownDevices,
  };
}
