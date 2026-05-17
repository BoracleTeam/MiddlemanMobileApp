/**
 * vitalsService.ts
 * Stub version - no backend calls
 */

export interface MetricLatestResponse {
  metricKey: string;
  metricValue: number | null;
  healthStatus: string | null;
  dataQuality: string | null;
  confidenceScore: number | null;
  winnerSource: string | null;
  recordedAt: string;
  createdAt: string;
}

export interface MetricLatestMap {
  [metricKey: string]: MetricLatestResponse;
}

export async function fetchLatestMetrics(_metricKeys: string[]): Promise<MetricLatestMap> {
  return {};
}

export function getLatestTimestamp(_item: MetricLatestResponse): number | null {
  return null;
}

export function buildFromLatest(_latest: MetricLatestResponse): any {
  return null as any;
}
