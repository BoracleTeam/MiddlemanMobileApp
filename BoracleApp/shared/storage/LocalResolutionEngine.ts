/**
 * Local Resolution Engine
 *
 * Applies the full resolution pipeline to raw SQLite payloads, producing
 * a resolved data layer that mirrors what the Spring Boot backend produces
 * in `health_metric_points`.
 *
 * This enables offline chart rendering (1d/1w) that closely matches
 * the backend chart API without requiring a network call.
 *
 * Pipeline:
 *  1. Load raw points from SQLite payloads table (within time window)
 *  2. Apply noise filtering (physiological plausibility)
 *  3. Group by conflict window (30s) for each metric
 *  4. Apply 5-rule resolution policy
 *  5. Store resolved points in local_resolved_points table
 *  6. Return resolved aggregation for chart rendering
 *
 * Reference: BoraclePlatform/storage-service/.../StorageService.java (saveMetricPoints)
 */

import { isPhysiologicallyPlausible, estimateConfidenceScore, normalizeSource } from './NoiseFilter';
import { resolveConflict, countRecentSimilarPoints, type ResolutionPoint, type SourceLabel } from './LocalResolutionPolicy';
import { expoSqliteService } from '@/services/ExpoSqliteService';

// ─── Types ────────────────────────────────────────────────────────────────────

export type Granularity = 'HOURLY' | 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface ResolvedPoint {
  id: number;
  metricKey: string;
  value: number;
  source: string;
  confidenceScore: number;
  quality: string | null;
  resolutionReason: string;
  timestamp: number;
  bucket: number;
}

export interface ResolvedAggregationRow {
  bucket: number;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  topSource: string;
  secondary_avg?: number | null;
}

/** A single source's stats within one bucket (for per-source comparison chart) */
export interface PerSourceRow {
  source: string;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  quality: string | null;
}

/** One bucket's per-source breakdown */
export interface PerSourceBucketRow {
  bucket: number;
  sources: PerSourceRow[];
}

// ─── Constants ────────────────────────────────────────────────────────────────

const CONFLICT_WINDOW_MS = 30 * 1000; // 30 seconds (matches BE conflict-window-seconds)
const PERSISTENCE_LOOKBACK_MS = 300 * 1000; // 5 minutes (matches BE persistence-lookback-seconds)
const CUMULATIVE_METRICS = new Set([
  'STEP_COUNT', 'ACTIVE_ENERGY_BURNED', 'DISTANCE_WALKING_RUNNING',
  'DISTANCE_CYCLING', 'FLIGHTS_CLIMBED', 'BASAL_ENERGY_BURNED',
  'EXERCISE_TIME', 'CYCLING_POWER',
]);

// ─── LocalResolutionEngine ─────────────────────────────────────────────────────

export class LocalResolutionEngine {
  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;

    await expoSqliteService.init();
    this.initialized = true;
    console.log('[LocalResolutionEngine] Initialized with Expo SQLite');
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.initialized) {
      await this.init();
    }
  }

  // ─── Main Entry Point ──────────────────────────────────────────────────────

  /**
   * Resolves raw payloads for a metric within a time window.
   *
   * This is the main method that replicates BE's saveMetricPoints() logic:
   * 1. Loads raw points from payloads table
   * 2. Filters physiologically implausible values
   * 3. For each conflict window, applies the 5-rule resolution policy
   * 4. Stores resolved points locally
   * 5. Returns resolved aggregation
   */
  async resolveForMetric(
    metricType: string,
    sinceMs: number,
    untilMs: number,
    autoResolve: boolean = true,
  ): Promise<ResolvedPoint[]> {
    await this.ensureInitialized();

    const rawPoints = await this.loadRawPoints(metricType, sinceMs, untilMs);
    if (rawPoints.length === 0) return [];

    const filteredPoints = this.applyNoiseFilter(rawPoints, metricType);
    if (filteredPoints.length === 0) return [];

    if (!autoResolve) {
      return filteredPoints.map((pt) => ({
        id: 0,
        metricKey: pt.metricKey,
        value: pt.value,
        source: pt.source,
        confidenceScore: pt.confidenceScore ?? 0.5,
        quality: pt.quality,
        resolutionReason: 'NOISE_FILTER_PASS',
        timestamp: pt.timestamp,
        bucket: Math.floor(pt.timestamp / 30000) * 30000,
      }));
    }

    const sorted = [...filteredPoints].sort((a, b) => a.timestamp - b.timestamp);
    const prevStable = await this.findPreviousStablePoint(metricType, sinceMs);
    const resolved = this.applyResolutionPolicy(sorted, prevStable, metricType);
    await this.storeResolvedPoints(resolved);

    return resolved;
  }

  // ─── Aggregation Queries (mirrors BE's HealthMetricPointRepository) ──────────

  /**
   * Hourly aggregates — used for "Today" (24h) chart.
   */
  async aggregateResolvedByHour(
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<ResolvedAggregationRow[]> {
    await this.ensureInitialized();

    try {
      const rows = await expoSqliteService.executeSql(`
        SELECT
          (timestamp / 3600000) * 3600000   AS bucket,
          CASE
            WHEN '${metricType}' IN ('STEP_COUNT','ACTIVE_ENERGY_BURNED','DISTANCE_WALKING_RUNNING','DISTANCE_CYCLING','FLIGHTS_CLIMBED','BASAL_ENERGY_BURNED','EXERCISE_TIME','CYCLING_POWER')
              THEN SUM(value)
            ELSE AVG(value)
          END AS avg_value,
          MIN(value)  AS min_value,
          MAX(value)  AS max_value,
          COUNT(*)    AS point_count
        FROM local_resolved_points
        WHERE metric_key = ?
          AND timestamp >= ?
          AND timestamp < ?
        GROUP BY (timestamp / 3600000)
        ORDER BY bucket ASC
      `, [metricType, sinceMs, untilMs]) as any[];

      const result: ResolvedAggregationRow[] = [];
      for (const row of rows) {
        result.push({
          bucket: row.bucket,
          avg: row.avg_value ?? null,
          min: row.min_value ?? null,
          max: row.max_value ?? null,
          count: row.point_count,
          topSource: 'UNKNOWN',
        });
      }
      return result;
    } catch (e) {
      console.error('[LocalResolutionEngine] aggregateResolvedByHour failed:', e);
      return [];
    }
  }

  /**
   * Daily aggregates — used for "Week" (7d) chart.
   */
  async aggregateResolvedByDay(
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<ResolvedAggregationRow[]> {
    await this.ensureInitialized();

    try {
      const rows = await expoSqliteService.executeSql(`
        SELECT
          (timestamp / 86400000) * 86400000  AS bucket,
          CASE
            WHEN '${metricType}' IN ('STEP_COUNT','ACTIVE_ENERGY_BURNED','DISTANCE_WALKING_RUNNING','DISTANCE_CYCLING','FLIGHTS_CLIMBED','BASAL_ENERGY_BURNED','EXERCISE_TIME','CYCLING_POWER')
              THEN SUM(value)
            ELSE AVG(value)
          END AS avg_value,
          MIN(value)  AS min_value,
          MAX(value)  AS max_value,
          COUNT(*)    AS point_count
        FROM local_resolved_points
        WHERE metric_key = ?
          AND timestamp >= ?
          AND timestamp < ?
        GROUP BY (timestamp / 86400000)
        ORDER BY bucket ASC
      `, [metricType, sinceMs, untilMs]) as any[];

      const result: ResolvedAggregationRow[] = [];
      for (const row of rows) {
        result.push({
          bucket: row.bucket,
          avg: row.avg_value ?? null,
          min: row.min_value ?? null,
          max: row.max_value ?? null,
          count: row.point_count,
          topSource: 'UNKNOWN',
        });
      }
      return result;
    } catch (e) {
      console.error('[LocalResolutionEngine] aggregateResolvedByDay failed:', e);
      return [];
    }
  }

  /**
   * Weekly aggregates — used for "Month" (1m) and "3 months" (3m) charts.
   */
  async aggregateResolvedByWeek(
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<ResolvedAggregationRow[]> {
    await this.ensureInitialized();

    try {
      const MONDAY_EPOCH_OFFSET = 3 * 24 * 60 * 60 * 1000;
      const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

      const rows = await expoSqliteService.executeSql(`
        SELECT
          ((timestamp - ${MONDAY_EPOCH_OFFSET}) / ${WEEK_MS}) * ${WEEK_MS} + ${MONDAY_EPOCH_OFFSET}  AS bucket,
          CASE
            WHEN '${metricType}' IN ('STEP_COUNT','ACTIVE_ENERGY_BURNED','DISTANCE_WALKING_RUNNING','DISTANCE_CYCLING','FLIGHTS_CLIMBED','BASAL_ENERGY_BURNED','EXERCISE_TIME','CYCLING_POWER')
              THEN SUM(value)
            ELSE AVG(value)
          END AS avg_value,
          MIN(value)  AS min_value,
          MAX(value)  AS max_value,
          COUNT(*)    AS point_count
        FROM local_resolved_points
        WHERE metric_key = ?
          AND timestamp >= ?
          AND timestamp < ?
        GROUP BY ((timestamp - ${MONDAY_EPOCH_OFFSET}) / ${WEEK_MS})
        ORDER BY bucket ASC
      `, [metricType, sinceMs, untilMs]) as any[];

      const result: ResolvedAggregationRow[] = [];
      for (const row of rows) {
        result.push({
          bucket: row.bucket,
          avg: row.avg_value ?? null,
          min: row.min_value ?? null,
          max: row.max_value ?? null,
          count: row.point_count,
          topSource: 'UNKNOWN',
        });
      }
      return result;
    } catch (e) {
      console.error('[LocalResolutionEngine] aggregateResolvedByWeek failed:', e);
      return [];
    }
  }

  /**
   * Monthly aggregates — used for "6 months" (6m) and "1 year" (1y) charts.
   */
  async aggregateResolvedByMonth(
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<ResolvedAggregationRow[]> {
    await this.ensureInitialized();

    try {
      const MONTH_MS = 30 * 86400000;

      const rows = await expoSqliteService.executeSql(`
        SELECT
          (strftime('%Y', timestamp / 1000, 'unixepoch', 'localtime') * 12
           + strftime('%m', timestamp / 1000, 'unixepoch', 'localtime')
           - 1) * ${MONTH_MS}  AS bucket,
          CASE
            WHEN '${metricType}' IN ('STEP_COUNT','ACTIVE_ENERGY_BURNED','DISTANCE_WALKING_RUNNING','DISTANCE_CYCLING','FLIGHTS_CLIMBED','BASAL_ENERGY_BURNED','EXERCISE_TIME','CYCLING_POWER')
              THEN SUM(value)
            ELSE AVG(value)
          END AS avg_value,
          MIN(value)  AS min_value,
          MAX(value)  AS max_value,
          COUNT(*)    AS point_count
        FROM local_resolved_points
        WHERE metric_key = ?
          AND timestamp >= ?
          AND timestamp < ?
        GROUP BY strftime('%Y-%m', timestamp / 1000, 'unixepoch', 'localtime')
        ORDER BY bucket ASC
      `, [metricType, sinceMs, untilMs]) as any[];

      const result: ResolvedAggregationRow[] = [];
      for (const row of rows) {
        result.push({
          bucket: row.bucket,
          avg: row.avg_value ?? null,
          min: row.min_value ?? null,
          max: row.max_value ?? null,
          count: row.point_count,
          topSource: 'UNKNOWN',
        });
      }
      return result;
    } catch (e) {
      console.error('[LocalResolutionEngine] aggregateResolvedByMonth failed:', e);
      return [];
    }
  }

  // ─── Per-Source Aggregates ──────────────────────────────────────────────────

  /**
   * Per-source hourly aggregates for comparison mode (1d range)
   */
  async aggregatePerSourceByHour(
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<PerSourceBucketRow[]> {
    await this.ensureInitialized();

    try {
      const rows = await expoSqliteService.executeSql(`
        SELECT
          (timestamp / 3600000) * 3600000  AS bucket,
          source,
          AVG(value) AS avg,
          MIN(value) AS min,
          MAX(value) AS max,
          COUNT(*) AS count,
          MAX(quality) AS quality
        FROM local_resolved_points
        WHERE metric_key = ?
          AND timestamp >= ?
          AND timestamp < ?
        GROUP BY bucket, source
        ORDER BY bucket ASC
      `, [metricType, sinceMs, untilMs]) as any[];

      // Group by bucket
      const bucketMap = new Map<number, PerSourceBucketRow>();
      for (const row of rows) {
        if (!bucketMap.has(row.bucket)) {
          bucketMap.set(row.bucket, { bucket: row.bucket, sources: [] });
        }
        bucketMap.get(row.bucket)!.sources.push({
          source: row.source,
          avg: row.avg ?? null,
          min: row.min ?? null,
          max: row.max ?? null,
          count: row.count,
          quality: row.quality,
        });
      }

      return Array.from(bucketMap.values()).sort((a, b) => a.bucket - b.bucket);
    } catch (e) {
      console.error('[LocalResolutionEngine] aggregatePerSourceByHour failed:', e);
      return [];
    }
  }

  /**
   * Per-source daily aggregates for comparison mode (1w+ ranges)
   */
  async aggregatePerSourceByDay(
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<PerSourceBucketRow[]> {
    await this.ensureInitialized();

    try {
      const rows = await expoSqliteService.executeSql(`
        SELECT
          (timestamp / 86400000) * 86400000  AS bucket,
          source,
          AVG(value) AS avg,
          MIN(value) AS min,
          MAX(value) AS max,
          COUNT(*) AS count,
          MAX(quality) AS quality
        FROM local_resolved_points
        WHERE metric_key = ?
          AND timestamp >= ?
          AND timestamp < ?
        GROUP BY bucket, source
        ORDER BY bucket ASC
      `, [metricType, sinceMs, untilMs]) as any[];

      // Group by bucket
      const bucketMap = new Map<number, PerSourceBucketRow>();
      for (const row of rows) {
        if (!bucketMap.has(row.bucket)) {
          bucketMap.set(row.bucket, { bucket: row.bucket, sources: [] });
        }
        bucketMap.get(row.bucket)!.sources.push({
          source: row.source,
          avg: row.avg ?? null,
          min: row.min ?? null,
          max: row.max ?? null,
          count: row.count,
          quality: row.quality,
        });
      }

      return Array.from(bucketMap.values()).sort((a, b) => a.bucket - b.bucket);
    } catch (e) {
      console.error('[LocalResolutionEngine] aggregatePerSourceByDay failed:', e);
      return [];
    }
  }

  // ─── Gap Filling ───────────────────────────────────────────────────────────

  /**
   * Fills gap markers between data points.
   */
  fillGaps(
    rows: ResolvedAggregationRow[],
    granularity: Granularity,
    windowStart: number,
    windowEnd: number,
  ): ResolvedAggregationRow[] {
    if (rows.length === 0) {
      return this.generateFullGapSeries(granularity, windowStart, windowEnd);
    }

    const result: ResolvedAggregationRow[] = [];
    const bucketMs = this.bucketSizeMs(granularity);
    let cursor = Math.floor(windowStart / bucketMs) * bucketMs;

    if (granularity === 'HOURLY') {
      cursor = Math.floor(windowStart / 3600000) * 3600000;
    }

    const windowEndBucket = this.bucketEndMs(windowEnd, granularity);
    const rowMap = new Map<number, ResolvedAggregationRow>();

    for (const row of rows) {
      rowMap.set(row.bucket, row);
    }

    while (cursor <= windowEndBucket) {
      const existing = rowMap.get(cursor);
      if (existing) {
        result.push(existing);
      } else {
        result.push({
          bucket: cursor,
          avg: null,
          min: null,
          max: null,
          count: 0,
          topSource: 'UNKNOWN',
        });
      }
      cursor = this.nextBucket(cursor, granularity);
    }

    return result;
  }

  // ─── Private Helpers ───────────────────────────────────────────────────────

  private bucketSizeMs(granularity: Granularity): number {
    switch (granularity) {
      case 'HOURLY':  return 3600000;
      case 'DAILY':   return 86400000;
      case 'WEEKLY':  return 604800000;
      case 'MONTHLY': return 0;
    }
  }

  private bucketEndMs(ts: number, granularity: Granularity): number {
    switch (granularity) {
      case 'HOURLY':  return Math.floor(ts / 3600000) * 3600000 - 1;
      case 'DAILY':   return Math.floor(ts / 86400000) * 86400000 - 1;
      case 'WEEKLY':  return Math.floor(ts / 604800000) * 604800000 - 1;
      case 'MONTHLY': {
        const d = new Date(ts);
        const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
        return lastDay.getTime();
      }
    }
  }

  private nextBucket(ts: number, granularity: Granularity): number {
    switch (granularity) {
      case 'HOURLY':  return ts + 3600000;
      case 'DAILY':   return ts + 86400000;
      case 'WEEKLY':  return ts + 604800000;
      case 'MONTHLY': {
        const d = new Date(ts);
        return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
      }
    }
  }

  private generateFullGapSeries(
    granularity: Granularity,
    windowStart: number,
    windowEnd: number,
  ): ResolvedAggregationRow[] {
    const result: ResolvedAggregationRow[] = [];
    const bucketMs = this.bucketSizeMs(granularity);
    let cursor = Math.floor(windowStart / bucketMs) * bucketMs;

    if (granularity === 'HOURLY') {
      cursor = Math.floor(windowStart / 3600000) * 3600000;
    }

    const endBucket = this.bucketEndMs(windowEnd, granularity);

    while (cursor <= endBucket) {
      result.push({
        bucket: cursor,
        avg: null,
        min: null,
        max: null,
        count: 0,
        topSource: 'UNKNOWN',
      });
      cursor = this.nextBucket(cursor, granularity);
    }
    return result;
  }

  private async loadRawPoints(
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<ResolutionPoint[]> {
    const rows = await expoSqliteService.executeSql(`
      SELECT id, device_id, payload_json, timestamp
      FROM payloads
      WHERE deleted_at IS NULL
        AND metric_type = ?
        AND timestamp >= ?
        AND timestamp < ?
      ORDER BY timestamp ASC
    `, [metricType, sinceMs, untilMs]) as any[];

    const points: ResolutionPoint[] = [];

    for (const row of rows) {
      try {
        const payload = typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json;
        const value = Number(payload?.value);
        if (!Number.isFinite(value)) continue;

        points.push({
          value,
          timestamp: row.timestamp,
          source: normalizeSource(row.device_id) as SourceLabel,
          confidenceScore: estimateConfidenceScore(row.device_id),
          quality: null,
          metricKey: metricType,
        });
      } catch {
        // Skip malformed payloads
      }
    }

    return points;
  }

  private applyNoiseFilter(
    points: ResolutionPoint[],
    metricKey: string,
  ): ResolutionPoint[] {
    return points.filter((pt) => {
      const result = isPhysiologicallyPlausible(metricKey, pt.value);
      if (!result.ok) {
        console.debug(`[LocalResolutionEngine] Noise filter rejected ${metricKey}=${pt.value}: ${result.reason}`);
      }
      return result.ok;
    });
  }

  private applyResolutionPolicy(
    sortedPoints: ResolutionPoint[],
    prevStable: ResolutionPoint | null,
    metricKey: string,
  ): ResolvedPoint[] {
    const resolved: ResolvedPoint[] = [];

    const windows = new Map<number, ResolutionPoint[]>();
    for (const pt of sortedPoints) {
      const windowKey = Math.floor(pt.timestamp / CONFLICT_WINDOW_MS);
      if (!windows.has(windowKey)) {
        windows.set(windowKey, []);
      }
      windows.get(windowKey)!.push(pt);
    }

    const sortedWindows = [...windows.entries()].sort((a, b) => a[0] - b[0]);

    for (const [windowKey, windowPoints] of sortedWindows) {
      if (windowPoints.length === 1) {
        const pt = windowPoints[0];
        resolved.push(this.pointToResolved(pt, windowKey, 'INITIAL_ACCEPT'));
        continue;
      }

      let winner = windowPoints[0];

      for (let i = 1; i < windowPoints.length; i++) {
        const candidate = windowPoints[i];

        const lookbackCutoff = windowKey * CONFLICT_WINDOW_MS - PERSISTENCE_LOOKBACK_MS;
        const lookbackPoints = sortedPoints.filter(
          (pt) => pt.timestamp >= lookbackCutoff && pt.timestamp < windowKey * CONFLICT_WINDOW_MS,
        );
        const recentSimilarCount = countRecentSimilarPoints(
          lookbackPoints,
          metricKey,
          candidate.value,
          PERSISTENCE_LOOKBACK_MS,
        );

        const decision = resolveConflict(
          winner,
          candidate,
          prevStable,
          recentSimilarCount,
          metricKey,
        );

        if (decision.action === 'REPLACE') {
          winner = candidate;
        }
      }

      resolved.push(this.pointToResolved(winner, windowKey, 'RESOLVED'));
    }

    return resolved;
  }

  private pointToResolved(
    pt: ResolutionPoint,
    windowKey: number,
    reason: string,
  ): ResolvedPoint {
    return {
      id: 0,
      metricKey: pt.metricKey,
      value: pt.value,
      source: pt.source,
      confidenceScore: pt.confidenceScore ?? 0.5,
      quality: pt.quality,
      resolutionReason: reason,
      timestamp: pt.timestamp,
      bucket: windowKey * CONFLICT_WINDOW_MS,
    };
  }

  private async findPreviousStablePoint(
    metricType: string,
    sinceMs: number,
  ): Promise<ResolutionPoint | null> {
    const row = await expoSqliteService.executeSql(`
      SELECT value, source, confidence_score, timestamp
      FROM local_resolved_points
      WHERE metric_key = ? AND timestamp < ?
      ORDER BY timestamp DESC
      LIMIT 1
    `, [metricType, sinceMs]) as any[];

    if (!row || row.length === 0) return null;

    return {
      value: row[0].value,
      timestamp: row[0].timestamp,
      source: row[0].source as SourceLabel,
      confidenceScore: row[0].confidence_score,
      quality: null,
      metricKey: metricType,
    };
  }

  private async storeResolvedPoints(resolved: ResolvedPoint[]): Promise<void> {
    if (resolved.length === 0) return;

    for (const pt of resolved) {
      await expoSqliteService.executeSql(`
        INSERT INTO local_resolved_points
          (metric_key, value, source, confidence_score, quality, resolution_reason, timestamp, bucket)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        pt.metricKey,
        pt.value,
        pt.source,
        pt.confidenceScore,
        pt.quality,
        pt.resolutionReason,
        pt.timestamp,
        pt.bucket,
      ]);
    }
  }
}

// ─── Singleton Export ───────────────────────────────────────────────────────────

let _engine: LocalResolutionEngine | null = null;

export async function getLocalResolutionEngine(): Promise<LocalResolutionEngine> {
  if (!_engine) {
    _engine = new LocalResolutionEngine();
    await _engine.init();
  }
  return _engine;
}
