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
import { DatabaseMigration } from './DatabaseMigration';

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

// ─── Local Resolved Points Table Schema ───────────────────────────────────────

const CREATE_RESOLVED_TABLE = `
  CREATE TABLE IF NOT EXISTS local_resolved_points (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    metric_key TEXT NOT NULL,
    value REAL NOT NULL,
    source TEXT NOT NULL,
    confidence_score REAL NOT NULL DEFAULT 0,
    quality TEXT,
    resolution_reason TEXT,
    timestamp INTEGER NOT NULL,
    bucket INTEGER NOT NULL,
    created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000)
  )
`;

const CREATE_RESOLVED_INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_resolved_metric_ts ON local_resolved_points(metric_key, timestamp)`,
  `CREATE INDEX IF NOT EXISTS idx_resolved_bucket ON local_resolved_points(metric_key, bucket)`,
];

// ─── LocalResolutionEngine ─────────────────────────────────────────────────────

export class LocalResolutionEngine {
  private db: ReturnType<DatabaseMigration['getDatabase']> | null = null;
  private migration: DatabaseMigration | null = null;

  async init(): Promise<void> {
    if (this.db && this.migration?.isInitialized()) return;

    this.migration = new DatabaseMigration();
    await this.migration.init();
    this.db = this.migration.getDatabase();

    // Create the resolved points table if it doesn't exist
    await this.db.execAsync(CREATE_RESOLVED_TABLE);
    for (const idx of CREATE_RESOLVED_INDEXES) {
      await this.db.execAsync(idx);
    }
  }

  private getDatabase() {
    if (!this.db) {
      throw new Error('[LocalResolutionEngine] Database not initialized. Call init() first.');
    }
    return this.db;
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
   *
   * @param metricType   Metric type (e.g. 'HEART_RATE')
   * @param sinceMs      Start of time window (Unix ms)
   * @param untilMs      End of time window (Unix ms)
   * @param autoResolve  If true, automatically resolve and store; if false, just return raw filtered points
   */
  async resolveForMetric(
    metricType: string,
    sinceMs: number,
    untilMs: number,
    autoResolve: boolean = true,
  ): Promise<ResolvedPoint[]> {
    const db = this.getDatabase();

    // Step 1: Load raw points from payloads table
    const rawPoints = await this.loadRawPoints(db, metricType, sinceMs, untilMs);
    if (rawPoints.length === 0) return [];

    // Step 2: Apply noise filtering
    const filteredPoints = this.applyNoiseFilter(rawPoints, metricType);
    if (filteredPoints.length === 0) return [];

    if (!autoResolve) {
      // Return filtered points as raw (unresolved) data for inspection/testing
      return filteredPoints.map((pt) => ({
        id: 0,
        metricKey: pt.metricKey,
        value: pt.value,
        source: pt.source,
        confidenceScore: pt.confidenceScore ?? 0.5, // null → BE DEFAULT_CONFIDENCE_SCORE
        quality: pt.quality,
        resolutionReason: 'NOISE_FILTER_PASS',
        timestamp: pt.timestamp,
        bucket: Math.floor(pt.timestamp / 30000) * 30000,
      }));
    }

    // Step 3: Sort by timestamp
    const sorted = [...filteredPoints].sort((a, b) => a.timestamp - b.timestamp);

    // Step 4: Find resolution anchors (previous stable point)
    const prevStable = await this.findPreviousStablePoint(
      db, metricType, sinceMs,
    );

    // Step 5: Apply resolution policy per conflict window
    const resolved = this.applyResolutionPolicy(sorted, prevStable, metricType);

    // Step 6: Store resolved points
    await this.storeResolvedPoints(db, resolved);

    return resolved;
  }

  // ─── Aggregation Queries (mirrors BE's HealthMetricPointRepository) ──────────

  /**
   * Hourly aggregates — used for "Today" (24h) chart.
   * Reads from local_resolved_points (resolved data), matching BE's
   * aggregateByHour query from health_metric_points.
   */
  async aggregateResolvedByHour(
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<ResolvedAggregationRow[]> {
    const db = this.getDatabase();

    try {
      const useSum = CUMULATIVE_METRICS.has(metricType);

      const stmt = db.prepareSync(`
        SELECT
          (timestamp / 3600000) * 3600000   AS bucket,
          CASE
            WHEN '${metricType}' IN ('STEP_COUNT','ACTIVE_ENERGY_BURNED','DISTANCE_WALKING_RUNNING','DISTANCE_CYCLING','FLIGHTS_CLIMBED','BASAL_ENERGY_BURNED','EXERCISE_TIME','CYCLING_POWER')
              THEN SUM(value)
            ELSE AVG(value)
          END AS avg_value,
          MIN(value)  AS min_value,
          MAX(value)  AS max_value,
          COUNT(*)    AS point_count,
          (
            SELECT source
            FROM local_resolved_points p2
            WHERE p2.metric_key = ?
              AND p2.timestamp >= ?
              AND p2.timestamp < ?
              AND (p2.timestamp / 3600000) * 3600000 = (local_resolved_points.timestamp / 3600000) * 3600000
            GROUP BY source
            ORDER BY COUNT(*) DESC
            LIMIT 1
          ) AS top_source
        FROM local_resolved_points
        WHERE metric_key = ?
          AND timestamp >= ?
          AND timestamp < ?
        GROUP BY (timestamp / 3600000)
        ORDER BY bucket ASC
      `);

      const result = stmt.executeSync<{
        bucket: number;
        avg_value: number | null;
        min_value: number | null;
        max_value: number | null;
        point_count: number;
        top_source: string | null;
      }>([metricType, sinceMs, untilMs, metricType, sinceMs, untilMs]);

      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows.map((row) => ({
        bucket: row.bucket,
        avg: row.avg_value ?? null,
        min: row.min_value ?? null,
        max: row.max_value ?? null,
        count: row.point_count,
        topSource: row.top_source ?? 'UNKNOWN',
      }));
    } catch (e) {
      console.error('[LocalResolutionEngine] aggregateResolvedByHour failed:', e);
      return [];
    }
  }

  /**
   * Daily aggregates — used for "Week" (7d) chart.
   * Reads from local_resolved_points (resolved data).
   */
  async aggregateResolvedByDay(
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<ResolvedAggregationRow[]> {
    const db = this.getDatabase();

    try {
      const stmt = db.prepareSync(`
        SELECT
          (timestamp / 86400000) * 86400000  AS bucket,
          CASE
            WHEN '${metricType}' IN ('STEP_COUNT','ACTIVE_ENERGY_BURNED','DISTANCE_WALKING_RUNNING','DISTANCE_CYCLING','FLIGHTS_CLIMBED','BASAL_ENERGY_BURNED','EXERCISE_TIME','CYCLING_POWER')
              THEN SUM(value)
            ELSE AVG(value)
          END AS avg_value,
          MIN(value)  AS min_value,
          MAX(value)  AS max_value,
          COUNT(*)    AS point_count,
          (
            SELECT source
            FROM local_resolved_points p2
            WHERE p2.metric_key = ?
              AND p2.timestamp >= ?
              AND p2.timestamp < ?
              AND (p2.timestamp / 86400000) * 86400000 = (local_resolved_points.timestamp / 86400000) * 86400000
            GROUP BY source
            ORDER BY COUNT(*) DESC
            LIMIT 1
          ) AS top_source
        FROM local_resolved_points
        WHERE metric_key = ?
          AND timestamp >= ?
          AND timestamp < ?
        GROUP BY (timestamp / 86400000)
        ORDER BY bucket ASC
      `);

      const result = stmt.executeSync<{
        bucket: number;
        avg_value: number | null;
        min_value: number | null;
        max_value: number | null;
        point_count: number;
        top_source: string | null;
      }>([metricType, sinceMs, untilMs, metricType, sinceMs, untilMs]);

      const rows = Array.isArray(result) ? result : Array.from(result);
      return rows.map((row) => ({
        bucket: row.bucket,
        avg: row.avg_value ?? null,
        min: row.min_value ?? null,
        max: row.max_value ?? null,
        count: row.point_count,
        topSource: row.top_source ?? 'UNKNOWN',
      }));
    } catch (e) {
      console.error('[LocalResolutionEngine] aggregateResolvedByDay failed:', e);
      return [];
    }
  }

  // ─── Per-Source Aggregation (for Comparison / X-Ray Mode) ──────────────────

  /**
   * Per-source hourly aggregates — reads directly from payloads table (not resolved).
   * Used for X-Ray / Comparison Mode when SQLite-only mode is active.
   * Returns ALL sources within each bucket (not just the winner), enabling
   * the range-bar per-source overlay to show Polar H10 vs HealthKit vs Manual.
   */
  async aggregatePerSourceByHour(
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<PerSourceBucketRow[]> {
    const db = this.getDatabase();

    try {
      const stmt = db.prepareSync(`
        SELECT
          (timestamp / 3600000) * 3600000              AS bucket,
          CASE
            WHEN device_id LIKE 'POLAR:%'             THEN 'POLAR'
            WHEN device_id LIKE 'HEALTHKIT:%'         THEN 'HEALTH_KIT'
            WHEN device_id LIKE 'HEALTHCONNECT:%'     THEN 'HEALTH_CONNECT'
            WHEN device_id LIKE 'MANUAL:%'            THEN 'MANUAL'
            WHEN device_id LIKE 'WEARABLE:%'          THEN 'WEARABLE'
            WHEN device_id LIKE '%Fitbit%'            THEN 'WEARABLE'
            WHEN device_id LIKE '%Garmin%'            THEN 'WEARABLE'
            WHEN device_id LIKE '%Apple%'             THEN 'HEALTH_KIT'
            WHEN device_id LIKE '%demo%'              THEN 'WEARABLE'
            ELSE 'WEARABLE'
          END                                          AS source,
          AVG(json_extract(payload_json, '$.value'))  AS avg_value,
          MIN(json_extract(payload_json, '$.value'))  AS min_value,
          MAX(json_extract(payload_json, '$.value'))  AS max_value,
          COUNT(*)                                    AS point_count,
          json_extract(payload_json, '$.quality')    AS quality
        FROM payloads
        WHERE metric_type = ?
          AND timestamp >= ?
          AND timestamp < ?
          AND deleted_at IS NULL
          AND quarantined_at IS NULL
        GROUP BY bucket, source
        ORDER BY bucket ASC, source ASC
      `);

      const result = stmt.executeSync<{
        bucket: number;
        source: string;
        avg_value: number | null;
        min_value: number | null;
        max_value: number | null;
        point_count: number;
        quality: string | null;
      }>([metricType, sinceMs, untilMs]);

      const rawRows = Array.isArray(result) ? result : Array.from(result);
      return this.groupPerSourceRows(rawRows);
    } catch (e) {
      console.error('[LocalResolutionEngine] aggregatePerSourceByHour failed:', e);
      return [];
    }
  }

  /**
   * Per-source daily aggregates — reads directly from payloads table.
   * Used for X-Ray / Comparison Mode on 1w chart when SQLite-only is active.
   */
  async aggregatePerSourceByDay(
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<PerSourceBucketRow[]> {
    const db = this.getDatabase();

    try {
      const stmt = db.prepareSync(`
        SELECT
          (timestamp / 86400000) * 86400000             AS bucket,
          CASE
            WHEN device_id LIKE 'POLAR:%'             THEN 'POLAR'
            WHEN device_id LIKE 'HEALTHKIT:%'         THEN 'HEALTH_KIT'
            WHEN device_id LIKE 'HEALTHCONNECT:%'       THEN 'HEALTH_CONNECT'
            WHEN device_id LIKE 'MANUAL:%'            THEN 'MANUAL'
            WHEN device_id LIKE 'WEARABLE:%'          THEN 'WEARABLE'
            WHEN device_id LIKE '%Fitbit%'            THEN 'WEARABLE'
            WHEN device_id LIKE '%Garmin%'            THEN 'WEARABLE'
            WHEN device_id LIKE '%Apple%'             THEN 'HEALTH_KIT'
            WHEN device_id LIKE '%demo%'              THEN 'WEARABLE'
            ELSE 'WEARABLE'
          END                                          AS source,
          AVG(json_extract(payload_json, '$.value'))  AS avg_value,
          MIN(json_extract(payload_json, '$.value'))  AS min_value,
          MAX(json_extract(payload_json, '$.value'))  AS max_value,
          COUNT(*)                                    AS point_count,
          json_extract(payload_json, '$.quality')    AS quality
        FROM payloads
        WHERE metric_type = ?
          AND timestamp >= ?
          AND timestamp < ?
          AND deleted_at IS NULL
          AND quarantined_at IS NULL
        GROUP BY bucket, source
        ORDER BY bucket ASC, source ASC
      `);

      const result = stmt.executeSync<{
        bucket: number;
        source: string;
        avg_value: number | null;
        min_value: number | null;
        max_value: number | null;
        point_count: number;
        quality: string | null;
      }>([metricType, sinceMs, untilMs]);

      const rawRows = Array.isArray(result) ? result : Array.from(result);
      return this.groupPerSourceRows(rawRows);
    } catch (e) {
      console.error('[LocalResolutionEngine] aggregatePerSourceByDay failed:', e);
      return [];
    }
  }

  /**
   * Groups raw per-source rows by bucket.
   * Raw rows come as one row per (bucket, source) combination.
   * This groups them into one PerSourceBucketRow per bucket.
   */
  private groupPerSourceRows(
    rawRows: Array<{
      bucket: number;
      source: string;
      avg_value: number | null;
      min_value: number | null;
      max_value: number | null;
      point_count: number;
      quality: string | null;
    }>,
  ): PerSourceBucketRow[] {
    const bucketMap = new Map<number, PerSourceBucketRow>();

    for (const row of rawRows) {
      let bucket = bucketMap.get(row.bucket);
      if (!bucket) {
        bucket = { bucket: row.bucket, sources: [] };
        bucketMap.set(row.bucket, bucket);
      }
      bucket.sources.push({
        source: row.source,
        avg: row.avg_value ?? null,
        min: row.min_value ?? null,
        max: row.max_value ?? null,
        count: row.point_count,
        quality: row.quality ?? null,
      });
    }

    return Array.from(bucketMap.values()).sort((a, b) => a.bucket - b.bucket);
  }

  // ─── Gap Filling ───────────────────────────────────────────────────────────

  /**
   * Fills gap markers between data points, matching BE's buildChartSeries gap-filling
   * logic (StorageService.java lines 686-761).
   *
   * BE Logic:
   *  - Truncate window start to bucket boundary
   *  - For each missing bucket between expected and actual, insert a gap marker
   *
   * @param rows        Existing data rows
   * @param granularity HOURLY | DAILY | WEEKLY | MONTHLY
   * @param windowStart Start of display window (Unix ms)
   * @param windowEnd   End of display window (Unix ms)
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

    // Determine bucket size in ms
    const bucketMs = this.bucketSizeMs(granularity);

    // Truncate windowStart to bucket boundary
    let cursor = Math.floor(windowStart / bucketMs) * bucketMs;

    // For HOURLY, truncate to hour boundary (matches BE truncatedTo(HOURS))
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
        // Gap marker — no data for this bucket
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
      case 'MONTHLY': return 0; // variable — handled specially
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
    db: ReturnType<DatabaseMigration['getDatabase']>,
    metricType: string,
    sinceMs: number,
    untilMs: number,
  ): Promise<ResolutionPoint[]> {
    const stmt = db.prepareSync(`
      SELECT id, device_id, payload_json, timestamp
      FROM payloads
      WHERE deleted_at IS NULL
        AND metric_type = ?
        AND timestamp >= ?
        AND timestamp < ?
      ORDER BY timestamp ASC
    `);

    const result = stmt.executeSync<{
      id: number;
      device_id: string;
      payload_json: string;
      timestamp: number;
    }>([metricType, sinceMs, untilMs]);

    const rows = Array.isArray(result) ? result : Array.from(result);
    const points: ResolutionPoint[] = [];

    for (const row of rows) {
      try {
        const payload = JSON.parse(row.payload_json);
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

    // Group points by conflict window
    const windows = new Map<number, ResolutionPoint[]>();
    for (const pt of sortedPoints) {
      const windowKey = Math.floor(pt.timestamp / CONFLICT_WINDOW_MS);
      if (!windows.has(windowKey)) {
        windows.set(windowKey, []);
      }
      windows.get(windowKey)!.push(pt);
    }

    // Sort windows by timestamp
    const sortedWindows = [...windows.entries()].sort((a, b) => a[0] - b[0]);

    for (const [windowKey, windowPoints] of sortedWindows) {
      if (windowPoints.length === 1) {
        // Only one point in window — auto-accept
        const pt = windowPoints[0];
        resolved.push(this.pointToResolved(pt, windowKey, 'INITIAL_ACCEPT'));
        continue;
      }

      // Multiple points in window — apply resolution policy
      // Start with the first point as the "current winner"
      let winner = windowPoints[0];
      let winnerIndex = 0;

      for (let i = 1; i < windowPoints.length; i++) {
        const candidate = windowPoints[i];

        // Get recent similar count from points before this window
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
          winnerIndex = i;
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
    db: ReturnType<DatabaseMigration['getDatabase']>,
    metricType: string,
    sinceMs: number,
  ): Promise<ResolutionPoint | null> {
    // Look for the most recent resolved point before the window
    const stmt = db.prepareSync(`
      SELECT value, source, confidence_score, timestamp
      FROM local_resolved_points
      WHERE metric_key = ? AND timestamp < ?
      ORDER BY timestamp DESC
      LIMIT 1
    `);

    const result = stmt.executeSync<{
      value: number;
      source: string;
      confidence_score: number;
      timestamp: number;
    }>([metricType, sinceMs]);

    const rows = Array.isArray(result) ? result : Array.from(result);
    const row = rows[0];
    if (!row) return null;

    return {
      value: row.value,
      timestamp: row.timestamp,
      source: row.source as SourceLabel,
      confidenceScore: row.confidence_score,
      quality: null,
      metricKey: metricType,
    };
  }

  private async storeResolvedPoints(
    db: ReturnType<DatabaseMigration['getDatabase']>,
    resolved: ResolvedPoint[],
  ): Promise<void> {
    if (resolved.length === 0) return;

    const stmt = db.prepareSync(`
      INSERT INTO local_resolved_points
        (metric_key, value, source, confidence_score, quality, resolution_reason, timestamp, bucket)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const pt of resolved) {
      stmt.executeSync([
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
