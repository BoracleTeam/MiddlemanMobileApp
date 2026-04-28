/**
 * BackgroundMonitor
 *
 * Auto-reconnect logic for known BLE devices.
 *
 * Architecture (revised):
 * - Reads enabled device IDs from DeviceStateService (in-memory, always current)
 * - Subscribes to state changes via deviceEventEmitter
 * - Watch scanList from useBleEdgeStream
 * - When a known device appears in scan results but is NOT yet connected → auto-connect
 * - Exponential backoff: 5s → 10s → 20s → 40s → 60s max between retries
 * - Stops retrying after MAX_ATTEMPTS or until device is discovered
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";

import { deviceEventEmitter } from "@/shared/events/DeviceEventEmitter";
import { deviceStateService } from "@/domains/device-dashboard/services/DeviceStateService";

const BASE_RETRY_MS = 5_000;
const MAX_RETRY_MS = 60_000;
const MAX_ATTEMPTS = 8;

export type BackgroundMonitorStatus =
  | "idle"
  | "watching"
  | "reconnecting"
  | "paused";

type BackgroundMonitorArgs = {
  /** IDs of currently connected devices (from useBleEdgeStream) */
  connectedDeviceIds: string[];
  /** Current scan list from useBleEdgeStream */
  scanList: Array<{
    id: string;
    name?: string | null;
    localName?: string | null;
  }>;
  /** Whether BLE is actively scanning */
  isScanning: boolean;
  /** Connect by device ID – from useBleEdgeStream */
  connectById: (deviceId: string) => void | Promise<unknown>;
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
  const [status, setStatus] = useState<BackgroundMonitorStatus>("idle");
  const [lastReconnectAttemptAt, setLastReconnectAttemptAt] = useState<
    number | null
  >(null);
  const [reconnectAttempts, setReconnectAttempts] = useState(0);

  const attemptsRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  // Track whether we're returning from background so we can fast-path the scan
  const returningFromBackgroundRef = useRef(false);

  // Load known devices from DeviceStateService on mount
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await deviceStateService.initialize();
      if (cancelled) return;

      const ids = deviceStateService.getEnabledDeviceIds();
      if (!cancelled) {
        setKnownDeviceIds(ids);
        if (ids.length > 0) {
          setStatus("watching");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Subscribe to deviceEventEmitter for state changes
  useEffect(() => {
    const unsubscribe = deviceEventEmitter.addStateChangedListener(() => {
      // Re-read all enabled device IDs from service
      const ids = deviceStateService.getEnabledDeviceIds();
      setKnownDeviceIds(ids);
    });

    return () => unsubscribe.remove();
  }, []);

  // Track foreground/background app state
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;
      if (nextState === "active") {
        // Returning from background: reset attempt counter so we get a fresh reconnect window
        if (prevState === "background" || prevState === "inactive") {
          attemptsRef.current = 0;
          setReconnectAttempts(0);
          returningFromBackgroundRef.current = true;
        }
        // Re-read enabled devices on foreground return
        const ids = deviceStateService.getEnabledDeviceIds();
        setKnownDeviceIds(ids);
        if (ids.length > 0 && enabled) {
          setStatus("watching");
        }
      } else if (nextState === "background") {
        // Keep status as 'watching' — the native Android Foreground Service manages
        // the actual BLE connection while JS is suspended. We only pause JS-side
        // retry timers since the JS thread isn't running anyway.
        setStatus("watching");
      }
    });
    return () => subscription.remove();
  }, [enabled]);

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
    if (!enabled || status === "paused") return;
    if (knownDeviceIds.length === 0) return;
    // Find known devices visible in scan but not connected
    // Use DeviceStateService.isEnabled() for accurate, real-time state check
    const reconnectCandidates = scanList.filter(
      (d) =>
        knownDeviceIds.includes(d.id) &&
        !connectedDeviceIds.includes(d.id) &&
        deviceStateService.isEnabled(d.id),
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
      setStatus("reconnecting");
      // connectById is async; swallow BLE errors here — BackgroundMonitor will
      // retry on the next scan cycle via the exponential-backoff timer.
      void (connectById(target.id) as unknown as Promise<unknown>).catch(() => {
        setStatus("watching");
      });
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

  // When a device connects successfully, reset attempt counter
  useEffect(() => {
    const justConnected = connectedDeviceIds.filter((id) =>
      knownDeviceIds.includes(id),
    );
    if (justConnected.length === 0) return;

    attemptsRef.current = 0;
    setReconnectAttempts(0);
    setStatus("watching");
    clearRetryTimer();
  }, [clearRetryTimer, connectedDeviceIds, knownDeviceIds]);

  // When not scanning and we have known devices but none connected → start scan
  useEffect(() => {
    if (!enabled) return;
    if (appStateRef.current !== "active") return;
    // Re-check enabled devices from service (in case they changed)
    const currentEnabled = deviceStateService.getEnabledDeviceIds();
    if (currentEnabled.length === 0) return;

    const allKnownConnected = currentEnabled.every((id) =>
      connectedDeviceIds.includes(id),
    );
    if (allKnownConnected) return;
    if (isScanning) return;

    // When returning from background, fast-path the scan start (500ms).
    // In steady-state foreground, use a 3s debounce to avoid scan storms.
    const delay = returningFromBackgroundRef.current ? 500 : 3_000;
    returningFromBackgroundRef.current = false;

    const timer = setTimeout(() => {
      startScan();
    }, delay);

    return () => clearTimeout(timer);
  }, [connectedDeviceIds, enabled, isScanning, startScan]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearRetryTimer();
    };
  }, [clearRetryTimer]);

  /**
   * Public API: refresh known device list from DeviceStateService
   */
  const refreshKnownDevices = useCallback(async () => {
    await deviceStateService.initialize();
    const ids = deviceStateService.getEnabledDeviceIds();
    setKnownDeviceIds(ids);
    if (ids.length > 0) {
      setStatus("watching");
    }
    console.log('[BackgroundMonitor] refreshKnownDevices:', ids);
  }, []);

  return {
    status,
    knownDeviceIds,
    lastReconnectAttemptAt,
    reconnectAttempts,
    refreshKnownDevices,
  };
}
