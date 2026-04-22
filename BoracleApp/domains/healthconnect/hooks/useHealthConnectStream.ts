import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, AppStateStatus } from "react-native";

import { getApiBaseUrl } from "@/config/api";
import { getAccessToken } from "@/services/tokenManager";
import {
  mapHCMetricsToIngestPayloadV1,
  type HCIngestResponse,
} from "@/shared/ingest/hcIngestMapper";
import {
  healthConnectService,
  type HealthConnectMetric,
  type SyncStatus,
} from "../services/HealthConnectService";

// ─── Scheduling constants ────────────────────────────────────────────────────

/**
 * HC data is written by health apps at human-scale intervals (minutes/hours),
 * so polling every 5 min is more than sufficient. The 30s default was wasteful.
 */
const HC_POLL_MS_DEFAULT = 5 * 60 * 1000; // 5 min

/**
 * Minimum gap between automatic HC re-fetches on foreground resume.
 * Prevents hammering HC when the user background-switches rapidly.
 */
const MIN_FOREGROUND_REFETCH_MS = 60 * 1000; // 1 min

/** Backoff base for failed BE uploads. Doubles each failure, capped at MAX. */
const BE_BACKOFF_BASE_MS = 60 * 1000; // 1 min
const BE_BACKOFF_MAX_MS = 30 * 60 * 1000; // 30 min

/** Ingest endpoint (same as BLE). */
const INGEST_ENDPOINT = "/processing/ingest/v1";

// ─── Types ───────────────────────────────────────────────────────────────────

export type SyncLogEntry = {
  ts: number;
  status: "success" | "error" | "skipped";
  count: number;
  error?: string;
};

export type BeUploadLogEntry = {
  ts: number;
  status: "success" | "error" | "skipped";
  count: number;
  retryCount: number;
  error?: string;
};

export type HealthConnectStreamState = {
  isAuthorized: boolean;
  metrics: HealthConnectMetric[];
  lastSyncTime: number | null;
  syncStatus: SyncStatus;
  isLoading: boolean;
  error: string | null;
  requestSync: (options?: { daysBack?: number; forceUploadAll?: boolean }) => Promise<void>;
  syncLog: SyncLogEntry[];
  // BE upload
  beUploadStatus: "idle" | "uploading" | "success" | "error";
  beUploadLog: BeUploadLogEntry[];
  lastBeUploadTime: number | null;
};

// ─── Hook ────────────────────────────────────────────────────────────────────

export function useHealthConnectStream({
  pollEveryMs = HC_POLL_MS_DEFAULT,
} = {}) {
  // HC fetch state
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [metrics, setMetrics] = useState<HealthConnectMetric[]>([]);
  const [lastSyncTime, setLastSyncTime] = useState<number | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("idle");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncLog, setSyncLog] = useState<SyncLogEntry[]>([]);

  // BE upload state
  const [beUploadStatus, setBeUploadStatus] = useState<
    "idle" | "uploading" | "success" | "error"
  >("idle");
  const [beUploadLog, setBeUploadLog] = useState<BeUploadLogEntry[]>([]);
  const [lastBeUploadTime, setLastBeUploadTime] = useState<number | null>(null);

  // Refs
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const isAuthorizedRef = useRef(false);
  const pendingSettingsReturnRef = useRef(false);
  const lastHcFetchAtRef = useRef<number>(0);
  const cancelledRef = useRef(false);

  /**
   * lastUploadedRef tracks, per metric type, the timestamp that was last
   * successfully uploaded. We use this for dedup: skip BE push when metrics
   * haven't changed since the last successful upload.
   */
  const lastUploadedRef = useRef<Map<string, number>>(new Map());

  /** BE upload backoff state. */
  const beBackoffMsRef = useRef<number>(BE_BACKOFF_BASE_MS);
  const beRetryCountRef = useRef<number>(0);
  const beNextAllowedAtRef = useRef<number>(0);
  const beUploadInFlightRef = useRef(false);

  // ─── BE upload ─────────────────────────────────────────────────────────────

  /**
   * Filters metrics to those newer than last successfully uploaded timestamp.
   * Returns only the "new" metrics to avoid re-posting stale data.
   */
  const filterNewMetrics = useCallback(
    (candidates: HealthConnectMetric[]): HealthConnectMetric[] => {
      return candidates.filter((m) => {
        const lastTs = lastUploadedRef.current.get(m.type);
        return lastTs === undefined || m.timestamp > lastTs;
      });
    },
    [],
  );

  /**
   * POST new metrics to the Boracle ingest endpoint.
   * Handles backoff on error and dedup on success.
   *
   * @param newMetrics - already filtered to only "new" readings
   * @param retryCount - pass current retry count for the envelope
   */
  const performBeUpload = useCallback(
    async (newMetrics: HealthConnectMetric[], retryCount = 0) => {
      if (beUploadInFlightRef.current) return;
      if (newMetrics.length === 0) return;

      const now = Date.now();
      if (now < beNextAllowedAtRef.current) {
        // Still in backoff window — skip silently
        setBeUploadLog((prev) =>
          [
            {
              ts: now,
              status: "skipped",
              count: 0,
              retryCount,
              error: "backoff",
            },
            ...prev,
          ].slice(0, 50),
        );
        return;
      }

      beUploadInFlightRef.current = true;
      setBeUploadStatus("uploading");

      try {
        const payload = await mapHCMetricsToIngestPayloadV1(newMetrics, {
          retryCount,
        });

        // Use raw fetch to capture full error body for debugging.
        const baseUrl = getApiBaseUrl();
        const token = await getAccessToken();
        const url = `${baseUrl}${INGEST_ENDPOINT}`;
        const rawResponse = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-Idempotency-Key": payload.envelope.idempotencyKey,
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(payload.envelope),
        });

        let responseBody: HCIngestResponse | null = null;
        try {
          responseBody = (await rawResponse.json()) as HCIngestResponse;
        } catch {
          // non-json body
        }

        if (!rawResponse.ok) {
          console.error(
            "[HC ingest] 422 full response body:",
            JSON.stringify(responseBody, null, 2),
          );
          throw new Error(
            `HTTP ${rawResponse.status}: ${JSON.stringify(responseBody)}`,
          );
        }

        const response = responseBody;

        if (response.status === "ACCEPTED" || response.status === "PARTIAL") {
          // Mark each uploaded metric as "sent" for dedup
          for (const m of newMetrics) {
            const prev = lastUploadedRef.current.get(m.type) ?? 0;
            if (m.timestamp > prev) {
              lastUploadedRef.current.set(m.type, m.timestamp);
            }
          }

          // Reset backoff on success
          beBackoffMsRef.current = BE_BACKOFF_BASE_MS;
          beRetryCountRef.current = 0;
          beNextAllowedAtRef.current = 0;

          const ts = Date.now();
          if (!cancelledRef.current) {
            setBeUploadStatus("success");
            setLastBeUploadTime(ts);
            setBeUploadLog((prev) =>
              [
                { ts, status: "success", count: newMetrics.length, retryCount },
                ...prev,
              ].slice(0, 50),
            );
          }
          setTimeout(() => {
            if (!cancelledRef.current) setBeUploadStatus("idle");
          }, 3000);
        } else {
          throw new Error(`Ingest returned status: ${response.status}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "BE upload failed";
        console.warn("[useHealthConnectStream] BE upload error:", msg);

        // Exponential backoff
        beRetryCountRef.current += 1;
        beBackoffMsRef.current = Math.min(
          beBackoffMsRef.current * 2,
          BE_BACKOFF_MAX_MS,
        );
        beNextAllowedAtRef.current = Date.now() + beBackoffMsRef.current;

        if (!cancelledRef.current) {
          setBeUploadStatus("error");
          setBeUploadLog((prev) =>
            [
              {
                ts: Date.now(),
                status: "error",
                count: 0,
                retryCount: beRetryCountRef.current,
                error: msg,
              },
              ...prev,
            ].slice(0, 50),
          );
        }
        setTimeout(() => {
          if (!cancelledRef.current) setBeUploadStatus("idle");
        }, 3000);
      } finally {
        beUploadInFlightRef.current = false;
      }
    },
    [],
  );

  // ─── HC fetch ──────────────────────────────────────────────────────────────

  /**
   * Fetches latest metrics from Health Connect, updates UI state,
   * then triggers BE upload if new metrics are found.
   */
  const performHcFetch = useCallback(async () => {
    try {
      const freshMetrics = await healthConnectService.fetchLatestMetrics();
      lastHcFetchAtRef.current = Date.now();

      if (!cancelledRef.current) {
        setMetrics(freshMetrics);
        setLastSyncTime(healthConnectService.getLastSyncTime());
      }

      // Upload only metrics newer than last successful upload
      const newMetrics = filterNewMetrics(freshMetrics);
      if (newMetrics.length > 0) {
        performBeUpload(newMetrics, beRetryCountRef.current).catch(() => {});
      }
    } catch (err) {
      if (!cancelledRef.current) {
        setError(err instanceof Error ? err.message : "HC fetch failed");
      }
    }
  }, [filterNewMetrics, performBeUpload]);

  // ─── Main effect ───────────────────────────────────────────────────────────

  useEffect(() => {
    cancelledRef.current = false;

    const init = async () => {
      try {
        setIsLoading(true);
        setError(null);

        const hasPermission = await healthConnectService.hasPermissions();
        if (cancelledRef.current) return;

        isAuthorizedRef.current = hasPermission;
        setIsAuthorized(hasPermission);

        if (hasPermission) {
          await performHcFetch();

          // Start periodic HC poll (every pollEveryMs, default 5 min)
          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          pollTimerRef.current = setInterval(() => {
            if (!cancelledRef.current) {
              performHcFetch().catch(() => {});
            }
          }, pollEveryMs);
        }

        if (!cancelledRef.current) setIsLoading(false);
      } catch (err) {
        if (!cancelledRef.current) {
          setError(
            err instanceof Error ? err.message : "Initialization failed",
          );
          setIsLoading(false);
        }
      }
    };

    init().catch(() => {});

    // Foreground resume handler:
    // - Re-check permissions (catches HC Settings grants)
    // - Re-fetch HC data only if MIN_FOREGROUND_REFETCH_MS has elapsed since last fetch
    const subscription = AppState.addEventListener(
      "change",
      async (nextState: AppStateStatus) => {
        const prevState = appStateRef.current;
        appStateRef.current = nextState;

        if (!prevState.match(/inactive|background/) || nextState !== "active")
          return;

        pendingSettingsReturnRef.current = false;
        const hasPermission = await healthConnectService.hasPermissions();

        if (!isAuthorizedRef.current && hasPermission) {
          // Newly authorized — start polling
          isAuthorizedRef.current = true;
          setIsAuthorized(true);
          setError(null);

          await performHcFetch();

          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          pollTimerRef.current = setInterval(() => {
            if (!cancelledRef.current) performHcFetch().catch(() => {});
          }, pollEveryMs);
          return;
        }

        if (hasPermission) {
          const elapsed = Date.now() - lastHcFetchAtRef.current;
          if (elapsed >= MIN_FOREGROUND_REFETCH_MS) {
            performHcFetch().catch(() => {});
          }
        }
      },
    );

    return () => {
      cancelledRef.current = true;
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      subscription.remove();
    };
  }, [pollEveryMs, performHcFetch]);

  // ─── Manual sync (user-triggered) ─────────────────────────────────────────

  const requestSync = async (options?: {
    daysBack?: number;
    forceUploadAll?: boolean;
  }) => {
    try {
      const daysBack = options?.daysBack ?? 1;
      const forceUploadAll = options?.forceUploadAll ?? false;
      setSyncStatus("syncing");
      setError(null);

      let authorized = isAuthorized;
      if (!authorized) {
        authorized = await healthConnectService.requestPermissions();
        if (!authorized) {
          pendingSettingsReturnRef.current = true;
        }
        isAuthorizedRef.current = authorized;
        setIsAuthorized(authorized);
      }

      if (!authorized) {
        if (pendingSettingsReturnRef.current) {
          setSyncStatus("idle");
          setError(
            "Opening Health Connect settings. Please grant permissions and return to the app.",
          );
          return;
        }
        setSyncStatus("error");
        setError("Permission is required to read Health Connect data.");
        setTimeout(() => setSyncStatus("idle"), 2000);
        return;
      }

      // Manual sync: always fetch + always push all current metrics (bypass dedup)
      const result = await healthConnectService.syncData(daysBack);
      setSyncStatus(result.success ? "success" : "error");
      if (!result.success && result.error) setError(result.error);

      const newMetrics = await healthConnectService.fetchLatestMetrics(daysBack);
      lastHcFetchAtRef.current = Date.now();
      setMetrics(newMetrics);
      setLastSyncTime(healthConnectService.getLastSyncTime());

      setSyncLog((prev) =>
        [
          {
            ts: Date.now(),
            status: (result.success
              ? "success"
              : "error") as SyncLogEntry["status"],
            count: result.count ?? newMetrics.length,
            error: result.error,
          },
          ...prev,
        ].slice(0, 30),
      );

      // Force BE upload of all metrics (reset dedup refs for this call)
      if (newMetrics.length > 0 && forceUploadAll) {
        // Reset lastUploaded temporarily so all metrics are considered "new"
        const savedUploaded = new Map(lastUploadedRef.current);
        lastUploadedRef.current = new Map();
        beNextAllowedAtRef.current = 0;
        try {
          await performBeUpload(newMetrics, 0);
        } finally {
          // Restore any timestamps that may have been set during upload
          for (const [k, v] of savedUploaded) {
            if (!lastUploadedRef.current.has(k)) {
              lastUploadedRef.current.set(k, v);
            }
          }
        }
      }

      setTimeout(() => setSyncStatus("idle"), 2000);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Sync request failed";
      setSyncStatus("error");
      setError(message);
      setSyncLog((prev) =>
        [
          {
            ts: Date.now(),
            status: "error" as const,
            count: 0,
            error: message,
          },
          ...prev,
        ].slice(0, 30),
      );
      setTimeout(() => setSyncStatus("idle"), 2000);
    }
  };

  return {
    isAuthorized,
    metrics,
    lastSyncTime,
    syncStatus,
    isLoading,
    error,
    requestSync,
    syncLog,
    beUploadStatus,
    beUploadLog,
    lastBeUploadTime,
  } as HealthConnectStreamState;
}
