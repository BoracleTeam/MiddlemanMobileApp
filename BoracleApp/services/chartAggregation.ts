/**
 * Client-side Aggregation Utilities
 *
 * Implements time-bucket averaging for chart data downsampling.
 * Used for:
 *  1. Processing raw SQLite data locally (offline-first for 1d/1w ranges)
 *  2. Pre-processing backend API data before chart rendering
 *
 * Spec: vitals_chart.md section 2
 *
 * Bucket sizes:
 *  - HOURLY  (15-min averages → grouped into hourly buckets for 1d display)
 *  - DAILY   (daily averages for 1w/1m display)
 *  - WEEKLY  (weekly averages for 3m display)
 *  - MONTHLY (monthly averages for 6m/1y display)
 */

// ─── MetricKey type (mirrors app/vitals/[metricKey].tsx) ────────────────────────
type MetricKey =
  | 'HEART_RATE' | 'RESTING_HEART_RATE' | 'WALKING_HEART_RATE_AVERAGE'
  | 'BLOOD_PRESSURE' | 'BLOOD_PRESSURE_SYSTOLIC' | 'BLOOD_PRESSURE_DIASTOLIC'
  | 'SPO2' | 'TEMPERATURE'
  | 'STEP_COUNT' | 'ACTIVE_ENERGY_BURNED' | 'WEIGHT' | 'HEIGHT'
  | 'RESPIRATION_RATE' | 'HEART_RATE_VARIABILITY_SDNN' | 'BLOOD_GLUCOSE' | 'BODY_FAT_PERCENTAGE'
  | 'BODY_MASS_INDEX' | 'LEAN_BODY_MASS'
  | 'DISTANCE_WALKING_RUNNING' | 'DISTANCE_CYCLING' | 'FLIGHTS_CLIMBED'
  | 'BASAL_ENERGY_BURNED' | 'EXERCISE_TIME' | 'CYCLING_POWER';
import type { ChartDataPoint, ChartSeriesResponse } from './chartService';

const CUMULATIVE_METRICS = new Set<string>([
  'STEP_COUNT',
  'ACTIVE_ENERGY_BURNED',
  'DISTANCE_WALKING_RUNNING',
  'DISTANCE_CYCLING',
  'FLIGHTS_CLIMBED',
  'BASAL_ENERGY_BURNED',
  'EXERCISE_TIME',
  'CYCLING_POWER',
]);

// ─── Raw Point ─────────────────────────────────────────────────────────────────

export interface RawSeriesPoint {
  ts: number;         // Unix ms timestamp
  value: number;
  sourceKey: string;  // e.g. 'HEALTH_KIT', 'BLE', 'MANUAL'
  metricKey?: string;
  unit?: string;
  secondary?: string;
  note?: string;
  dbId?: number;
}

// ─── Aggregation Config ─────────────────────────────────────────────────────────

export type BucketSize = '15min' | '30min' | '1hour' | '1day' | '1week' | '1month';

export interface AggregationConfig {
  bucket: BucketSize;
  /** Max raw points to keep per bucket when rendering. */
  maxPointsPerBucket?: number;
}

// ─── Core Aggregation ────────────────────────────────────────────────────────────

/**
 * Groups raw points into time buckets and computes statistical summaries.
 * Returns ChartDataPoint-compatible objects, including gap markers.
 *
 * @param points     Raw time-series points (must be sorted ascending by ts)
 * @param bucketSize Size of each aggregation bucket
 * @param windowStart Start of the display window (Unix ms)
 * @param windowEnd   End   of the display window (Unix ms)
 */
export function aggregateRawPoints(
  points: RawSeriesPoint[],
  bucketSize: BucketSize,
  windowStart: number,
  windowEnd: number,
): ChartDataPoint[] {
  if (points.length === 0) return [];

  const sorted = [...points].sort((a, b) => a.ts - b.ts);
  const metricKey = sorted.find((p) => p.metricKey)?.metricKey;
  const useSum = metricKey ? CUMULATIVE_METRICS.has(metricKey) : false;

  // Build buckets
  const buckets = new Map<string, {
    values: number[];
    sources: Record<string, number>; // source → count
    qualities: Record<string, number>;
    rawCount: number;
    ts: number; // bucket start timestamp
  }>();

  for (const pt of sorted) {
    const bucketTs = timestampToBucketStart(pt.ts, bucketSize);
    const key     = String(bucketTs);

    if (!buckets.has(key)) {
      buckets.set(key, {
        values: [],
        sources: {},
        qualities: {},
        rawCount: 0,
        ts: bucketTs,
      });
    }

    const b = buckets.get(key)!;
    b.values.push(pt.value);
    b.rawCount++;
    b.sources[pt.sourceKey] = (b.sources[pt.sourceKey] || 0) + 1;
  }

  // Fill gap markers
  const result: ChartDataPoint[] = [];
  let cursor = timestampToBucketStart(windowStart, bucketSize);
  const windowEndBucket = timestampToBucketStart(windowEnd - 1, bucketSize);

  while (cursor <= windowEndBucket) {
    const key = String(cursor);
    const b   = buckets.get(key);

    if (!b) {
      // No data → gap marker
      result.push({
        bucket: new Date(cursor).toISOString(),
        avg: null,
        min: null,
        max: null,
        count: 0,
        topSource: null,
        topQuality: null,
        gap: true,
        secondary_avg: null,
      });
    } else {
      result.push(bucketToChartPoint(b, useSum));
    }

    cursor = nextBucketStart(cursor, bucketSize);
  }
  
  return result;
}

/** Convert a bucket summary into a ChartDataPoint */
function bucketToChartPoint(b: {
  values: number[];
  sources: Record<string, number>;
  qualities: Record<string, number>;
  rawCount: number;
  ts: number;
}, useSum: boolean): ChartDataPoint {
  const vals = b.values;
  const sum  = vals.reduce((a, v) => a + v, 0);
  const avg  = useSum ? sum : sum / vals.length;
  const min  = Math.min(...vals);
  const max  = Math.max(...vals);

  // Most frequent source
  const topSource = Object.entries(b.sources).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return {
    bucket: new Date(b.ts).toISOString(),
    avg,
    min,
    max,
    count: b.rawCount,
    topSource,
    topQuality: null, // SQLite data doesn't carry quality labels
    gap: false,
  };
}

export function fillChartGaps(
  rows: ChartDataPoint[],
  bucketSize: BucketSize,
  windowStart: number,
  windowEnd: number,
): ChartDataPoint[] {
  const byBucket = new Map(
    rows.map((row) => [
      String(timestampToBucketStart(new Date(row.bucket).getTime(), bucketSize)),
      row,
    ]),
  );
  const result: ChartDataPoint[] = [];
  let cursor = timestampToBucketStart(windowStart, bucketSize);
  if (cursor < windowStart) {
    cursor = nextBucketStart(cursor, bucketSize);
  }
  const endBucket = timestampToBucketStart(windowEnd - 1, bucketSize);

  while (cursor <= endBucket) {
    const existing = byBucket.get(String(cursor));
    result.push(existing ?? {
      bucket: new Date(cursor).toISOString(),
      avg: null,
      min: null,
      max: null,
      count: 0,
      topSource: null,
      topQuality: null,
      gap: true,
      secondary_avg: null,
    });
    cursor = nextBucketStart(cursor, bucketSize);
  }

  return result;
}

export function bucketForRange(range: string): BucketSize {
  return range === '1d' ? '1hour' :
    range === '1w' ? '1day' :
    range === '1m' ? '1day' :
    '1month';
}

// ─── Timestamp Helpers ─────────────────────────────────────────────────────────

export function timestampToBucketStart(ts: number, bucket: BucketSize): number {
  const d = new Date(ts);
  switch (bucket) {
    case '15min': {
      const m15 = 15 * 60 * 1000;
      return Math.floor(d.getTime() / m15) * m15;
    }
    case '30min': {
      const m30 = 30 * 60 * 1000;
      return Math.floor(d.getTime() / m30) * m30;
    }
    case '1hour': {
      const h = 60 * 60 * 1000;
      return Math.floor(d.getTime() / h) * h;
    }
    case '1day': {
      return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    }
    case '1week': {
      const dow = d.getDay();
      const mondayOffset = dow === 0 ? 6 : dow - 1;
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() - mondayOffset, 0, 0, 0, 0).getTime();
    }
    case '1month': {
      return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    }
  }
}

export function nextBucketStart(ts: number, bucket: BucketSize): number {
  const d = new Date(ts);
  switch (bucket) {
    case '15min': return ts + 15 * 60 * 1000;
    case '30min': return ts + 30 * 60 * 1000;
    case '1hour': return ts + 60 * 60 * 1000;
    case '1day':  return ts + 86400000;
    case '1week':  return ts + 7 * 86400000;
    case '1month': {
      const y = d.getFullYear(), m = d.getMonth();
      return new Date(m === 11 ? y + 1 : y, m === 11 ? 0 : m + 1, 1).getTime();
    }
  }
}

// ─── Convenience: Raw SQLite Points → ChartDataPoint ────────────────────────────

/**
 * Convert raw SeriesPoint[] from SqlitePayloadStore into ChartDataPoint[]
 * using a bucket size inferred from the range.
 */
export function processRawSeriesForChart(
  rawPoints: RawSeriesPoint[],
  range: string,
  windowStart: number,
  windowEnd: number,
): ChartDataPoint[] {
  const bucket = bucketForRange(range);

  return aggregateRawPoints(rawPoints, bucket, windowStart, windowEnd);
}

// ─── Merge Backend + Local Data ────────────────────────────────────────────────

/**
 * Merges locally-cached raw points (e.g. today's live BLE readings)
 * with data returned from the backend API.
 *
 * This ensures the chart always shows the freshest local data
 * alongside historical data from the server.
 */
export function mergeChartSeries(
  localPoints: RawSeriesPoint[],
  apiResponse: ChartSeriesResponse,
): ChartSeriesResponse {
  const mergedPoints: ChartDataPoint[] = [...apiResponse.points];

  // Add local raw points (which may be more granular than the backend aggregation)
  if (localPoints.length > 0) {
    const localAggregated = aggregateRawPoints(
      localPoints,
      apiResponse.granularity === 'HOURLY' ? '1hour' :
      apiResponse.granularity === 'DAILY'   ? '1day'  :
      apiResponse.granularity === 'WEEKLY'  ? '1week' :
      '1month',
      new Date(apiResponse.windowStart).getTime(),
      new Date(apiResponse.windowEnd).getTime(),
    );

    // Merge: local points override backend points for the same bucket
    for (const lp of localAggregated) {
      const existingIdx = mergedPoints.findIndex(
        (p) => p.bucket === lp.bucket,
      );
      if (existingIdx >= 0) {
        // If local has actual data and backend had a gap or stale data, prefer local
        if (!lp.gap && (mergedPoints[existingIdx].gap || mergedPoints[existingIdx].avg === null)) {
          mergedPoints[existingIdx] = lp;
        }
      } else {
        mergedPoints.push(lp);
      }
    }

    // Sort by bucket time
    mergedPoints.sort((a, b) =>
      new Date(a.bucket).getTime() - new Date(b.bucket).getTime(),
    );
  }

  return {
    ...apiResponse,
    points: mergedPoints,
  };
}

// ─── Downsample for Display ────────────────────────────────────────────────────

/**
 * Reduces the number of display points when the chart container is very wide
 * but data is sparse. Uses largest-triangle-three-buckets (LTTB) algorithm
 * for visually accurate downsampling.
 *
 * @param points  ChartDataPoint[] (sorted by bucket ascending)
 * @param maxPoints Maximum number of points to keep
 */
export function downsampleLTTB(
  points: ChartDataPoint[],
  maxPoints: number,
): ChartDataPoint[] {
  if (points.length <= maxPoints) return points;
  if (maxPoints < 3) maxPoints = 3;

  const sampled: ChartDataPoint[] = [];
  sampled.push(points[0]); // always keep first

  const bucketSize = (points.length - 2) / (maxPoints - 2);
  let prevIdx = 0;

  for (let i = 0; i < maxPoints - 2; i++) {
    const bucketStart = Math.floor((i + 0) * bucketSize) + 1;
    const bucketEnd   = Math.floor((i + 1) * bucketSize) + 1;

    // Next bucket average
    const nextBucketStart = Math.floor((i + 1) * bucketSize) + 1;
    const nextBucketEnd   = Math.min(Math.floor((i + 2) * bucketSize) + 1, points.length);
    let avgX = 0, avgY = 0;
    for (let j = nextBucketStart; j < nextBucketEnd; j++) {
      avgX += j;
      avgY += points[j].avg ?? 0;
    }
    avgX /= (nextBucketEnd - nextBucketStart);
    avgY /= (nextBucketEnd - nextBucketStart);

    // Find point in current bucket with largest triangle area
    let maxArea = -1;
    let maxIdx  = bucketStart;

    const aX = sampled.length > 1
      ? points.findIndex((p) => p === sampled[sampled.length - 2])
      : sampled.length - 1;
    const aY = points[aX]?.avg ?? 0;

    for (let j = bucketStart; j < Math.min(bucketEnd, points.length); j++) {
      if (points[j].gap) continue;
      const area = Math.abs(
        (aX - avgX) * ((points[j].avg ?? 0) - aY) -
        (aX - j)     * (avgY - aY)
      );
      if (area > maxArea) {
        maxArea = area;
        maxIdx  = j;
      }
    }

    sampled.push(points[maxIdx]);
    prevIdx = maxIdx;
  }

  sampled.push(points[points.length - 1]); // always keep last

  return sampled;
}
