/**
 * Vitals Overview Service
 *
 * Fetches the latest raw point per metric from the backend.
 * Used by the Vitals overview tab to merge BE data with local SQLite:
 * - BE data: latest point per metric from PostgreSQL
 * - If BE timestamp > SQLite timestamp → use BE data
 * - Otherwise → keep SQLite data
 */

import { apiCall } from './apiClient';
import { fromBackendMetricKey, toBackendMetricKey } from './chartService';
import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';

export interface MetricLatestResponse {
  metricKey: string;
  metricValue: number | null;
  healthStatus: string | null;
  dataQuality: string | null;
  confidenceScore: number | null;
  winnerSource: string | null;
  recordedAt: string; // ISO-8601
  createdAt: string; // ISO-8601
}

/** Map keyed by app metric key (PascalCase), matching how vitals.tsx stores data. */
export interface MetricLatestMap {
  [metricKey: string]: MetricLatestResponse;
}

/**
 * Fetch latest point for each requested metric from the backend.
 *
 * @param metricKeys  Array of app metric keys (e.g. ['HEART_RATE', 'SPO2'])
 * @returns Map of app metric key (PascalCase) → MetricLatestResponse, or empty map on error
 */
export async function fetchLatestMetrics(
  metricKeys: string[],
): Promise<MetricLatestMap> {
  if (metricKeys.length === 0) return {};

  try {
    const backendKeys = (metricKeys as Parameters<typeof toBackendMetricKey>[0][]).map(toBackendMetricKey);
    const metricsParam = backendKeys.map(encodeURIComponent).join(',');

    const results = await apiCall<MetricLatestResponse[]>(
      `/storage/users/me/latest?metrics=${metricsParam}`,
      { method: 'GET' },
    );

    const map: MetricLatestMap = {};
    for (const item of results) {
      // BE returns snake_case metricKey (from DB); convert back to app key (PascalCase)
      const appKey = fromBackendMetricKey(item.metricKey);
      if (appKey) {
        map[appKey] = item;
      }
    }
    return map;
  } catch {
    return {};
  }
}

/**
 * Convert MetricLatestResponse to a timestamp in ms (Unix epoch).
 * Returns null if recordedAt is missing/invalid.
 */
export function getLatestTimestamp(item: MetricLatestResponse): number | null {
  if (!item.recordedAt) return null;
  const d = new Date(item.recordedAt);
  return isNaN(d.getTime()) ? null : d.getTime();
}

/**
 * Convert a backend MetricLatestResponse to a BoraclePayload.
 * Used for merging BE data into the SQLite-sourced latest map.
 */
export function buildFromLatest(latest: MetricLatestResponse): BoraclePayload {
  return {
    device_id: latest.winnerSource ?? 'backend',
    device_name: latest.winnerSource ?? 'Backend',
    metric_type: latest.metricKey as BoraclePayload['metric_type'],
    payload: {
      value: latest.metricValue ?? 0,
      secondary_values: {
        healthStatus: latest.healthStatus,
        dataQuality: latest.dataQuality,
        confidenceScore: latest.confidenceScore,
        source: latest.winnerSource,
      },
    },
    unit: 'raw' as BoraclePayload['unit'],
    timestamp: new Date(latest.recordedAt).getTime(),
  };
}
