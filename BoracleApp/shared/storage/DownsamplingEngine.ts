/**
 * Downsampling Engine
 *
 * Implements data retention and aggregation for efficient chart queries:
 *
 * Data Retention:
 * - local_resolved_points: Keep 30s data for max 7 days
 * - health_analytics (HOUR): Keep hourly aggregates for 90 days
 * - health_analytics (DAY): Keep daily aggregates forever
 *
 * Downsampling Pipeline:
 * 1. Aggregate raw 30s data → Hourly aggregates (→ health_analytics HOUR)
 * 2. Aggregate hourly data → Daily aggregates (→ health_analytics DAY)
 *
 * Smart Query Routing:
 * - Today/Week (1d/1w) → Query local_resolved_points (high granularity)
 * - Month/3M (1m/3m)  → Query health_analytics HOUR
 * - 6M/1Y             → Query health_analytics DAY
 *
 * This engine runs periodically or after sync to maintain the analytics table.
 */

import { expoSqliteService } from '@/services/ExpoSqliteService';
import { HEALTH_ANALYTICS_TABLE, ANALYTICS_DOWNSAMPLE_STATE_TABLE } from './DatabaseSchema';
import { DatabaseMigration } from './DatabaseMigration';

// ─── Constants ─────────────────────────────────────────────────────────────────

const DAY_MS = 86400000;
const HOUR_MS = 3600000;

// Data Retention Periods
export const RETENTION_HOURS = 7 * 24; // 7 days for raw 30s data
export const RETENTION_HOURS_PERIOD = 90 * 24; // 90 days for hourly aggregates

// Cumulative metrics (use SUM instead of AVG)
const CUMULATIVE_METRICS = new Set([
  'STEP_COUNT', 'ACTIVE_ENERGY_BURNED', 'DISTANCE_WALKING_RUNNING',
  'DISTANCE_CYCLING', 'FLIGHTS_CLIMBED', 'BASAL_ENERGY_BURNED',
  'EXERCISE_TIME', 'CYCLING_POWER',
]);

// ─── Types ────────────────────────────────────────────────────────────────────

export type PeriodType = 'HOUR' | 'DAY';

export interface AnalyticsRow {
  metric_key: string;
  period_type: PeriodType;
  period_start: number;
  avg_value: number | null;
  min_value: number | null;
  max_value: number | null;
  count: number;
  top_source: string | null;
  confidence_score: number | null;
  quality: string | null;
  source_breakdown: string | null;
}

export interface DownsampleState {
  metric_key: string;
  period_type: PeriodType;
  last_processed_ts: number;
  processed_count: number;
  status: 'idle' | 'running' | 'error';
}

export interface DownsampleResult {
  success: boolean;
  metricsProcessed: number;
  rowsUpserted: number;
  errors: string[];
  durationMs: number;
}

// ─── Downsampling Engine ───────────────────────────────────────────────────────

export class DownsamplingEngine {
  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;
    const migration = new DatabaseMigration();
    await migration.init();
    this.initialized = true;
    console.log('[DownsamplingEngine] Initialized');
  }

  /**
   * Main entry point: Run full downsampling pipeline
   * Call this periodically (e.g., every 15 minutes) or after sync
   */
  async performDownsampling(options?: {
    metricKeys?: string[];
    force?: boolean;
  }): Promise<DownsampleResult> {
    const startTime = Date.now();
    const errors: string[] = [];
    let totalRowsUpserted = 0;
    let metricsProcessed = 0;

    try {
      await this.init();

      const metrics = options?.metricKeys ?? this.getDefaultMetricKeys();
      const force = options?.force ?? false;

      console.log(`[DownsamplingEngine] Starting downsampling for ${metrics.length} metrics (force=${force})`);

      // Step 1: Cleanup old data first
      const cleaned = await this.cleanupOldData();
      if (cleaned > 0) {
        console.log(`[DownsamplingEngine] Cleaned ${cleaned} old records`);
      }

      // Step 2: Aggregate 30s → Hourly
      for (const metric of metrics) {
        try {
          const hourlyResult = await this.aggregateToHourly(metric, force);
          if (hourlyResult > 0) {
            metricsProcessed++;
            totalRowsUpserted += hourlyResult;
            console.log(`[DownsamplingEngine] ${metric}: upserted ${hourlyResult} hourly rows`);
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          errors.push(`${metric} HOUR: ${msg}`);
          console.error(`[DownsamplingEngine] ${metric} HOUR failed:`, e);
        }
      }

      // Step 3: Aggregate Hourly → Daily
      for (const metric of metrics) {
        try {
          const dailyResult = await this.aggregateToDaily(metric, force);
          if (dailyResult > 0) {
            totalRowsUpserted += dailyResult;
            console.log(`[DownsamplingEngine] ${metric}: upserted ${dailyResult} daily rows`);
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          errors.push(`${metric} DAY: ${msg}`);
          console.error(`[DownsamplingEngine] ${metric} DAY failed:`, e);
        }
      }

      const durationMs = Date.now() - startTime;
      console.log(`[DownsamplingEngine] Completed in ${durationMs}ms: ${metricsProcessed} metrics, ${totalRowsUpserted} rows`);

      return {
        success: errors.length === 0,
        metricsProcessed,
        rowsUpserted: totalRowsUpserted,
        errors,
        durationMs,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`Fatal: ${msg}`);
      console.error('[DownsamplingEngine] performDownsampling failed:', e);
      return {
        success: false,
        metricsProcessed,
        rowsUpserted: totalRowsUpserted,
        errors,
        durationMs: Date.now() - startTime,
      };
    }
  }

  /**
   * Aggregate 30s resolved data → Hourly analytics
   * Only processes new data since last run (incremental)
   */
  private async aggregateToHourly(metricKey: string, force: boolean): Promise<number> {
    const now = Date.now();
    const retentionMs = RETENTION_HOURS * HOUR_MS;
    const earliestAllowed = now - retentionMs;

    // Get last processed timestamp for this metric
    let sinceTs: number;
    if (force) {
      sinceTs = earliestAllowed;
    } else {
      const state = await this.getDownsampleState(metricKey, 'HOUR');
      sinceTs = state?.last_processed_ts ?? earliestAllowed;
    }

    // Ensure we don't go before retention period
    sinceTs = Math.max(sinceTs, earliestAllowed);

    // Calculate hour boundaries
    const hourStart = Math.floor(sinceTs / HOUR_MS) * HOUR_MS;
    const hourEnd = Math.floor(now / HOUR_MS) * HOUR_MS + HOUR_MS;

    if (hourStart >= hourEnd) return 0;

    const useSum = CUMULATIVE_METRICS.has(metricKey);
    const batchSize = 24 * 7; // Max 1 week of hourly batches per run

    let rowsUpserted = 0;

    for (let hour = hourStart; hour < hourEnd && rowsUpserted < batchSize; hour += HOUR_MS) {
      const hourUntil = hour + HOUR_MS;

      try {
        // Simplified query without complex JSON functions that cause syntax errors
        const aggRows = await expoSqliteService.executeSql(`
          SELECT
            '${metricKey}' as metric_key,
            'HOUR' as period_type,
            ${hour} as period_start,
            ${useSum ? 'SUM(value)' : 'AVG(value)'} as avg_value,
            MIN(value) as min_value,
            MAX(value) as max_value,
            COUNT(*) as count,
            NULL as top_source,
            AVG(confidence_score) as confidence_score,
            MAX(quality) as quality,
            NULL as source_breakdown,
            ${now} as updated_at
          FROM local_resolved_points
          WHERE metric_key = '${metricKey}'
            AND timestamp >= ${hour}
            AND timestamp < ${hourUntil}
        `) as any[];

        for (const row of aggRows) {
          if (row.count > 0) {
            await this.upsertAnalytics(row);
            rowsUpserted++;
          }
        }
      } catch (e) {
        console.error(`[DownsamplingEngine] Hourly aggregate failed for ${metricKey} at ${hour}:`, e);
      }
    }

    // Update state
    if (rowsUpserted > 0 || force) {
      await this.updateDownsampleState(metricKey, 'HOUR', hourEnd, rowsUpserted, 'idle');
    }

    return rowsUpserted;
  }

  /**
   * Aggregate Hourly analytics → Daily analytics
   */
  private async aggregateToDaily(metricKey: string, force: boolean): Promise<number> {
    const now = Date.now();
    const dayStart = Math.floor(now / DAY_MS) * DAY_MS;
    const lookback = 2; // Process 2 days back to catch late data

    // Get last processed timestamp
    let sinceTs: number;
    if (force) {
      sinceTs = dayStart - (lookback * DAY_MS);
    } else {
      const state = await this.getDownsampleState(metricKey, 'DAY');
      sinceTs = state?.last_processed_ts ?? (dayStart - (lookback * DAY_MS));
    }

    // Calculate day boundaries
    const startDay = Math.floor(sinceTs / DAY_MS) * DAY_MS;
    const endDay = dayStart + DAY_MS;

    if (startDay >= endDay) return 0;

    const useSum = CUMULATIVE_METRICS.has(metricKey);
    let rowsUpserted = 0;

    for (let day = startDay; day < endDay; day += DAY_MS) {
      const dayUntil = day + DAY_MS;

      try {
        const aggRows = await expoSqliteService.executeSql(`
          SELECT
            '${metricKey}' as metric_key,
            'DAY' as period_type,
            ${day} as period_start,
            ${useSum ? 'SUM(avg_value)' : 'AVG(avg_value)'} as avg_value,
            MIN(min_value) as min_value,
            MAX(max_value) as max_value,
            SUM(count) as count,
            NULL as top_source,
            AVG(confidence_score) as confidence_score,
            MAX(quality) as quality,
            NULL as source_breakdown,
            ${now} as updated_at
          FROM health_analytics
          WHERE metric_key = '${metricKey}'
            AND period_type = 'HOUR'
            AND period_start >= ${day}
            AND period_start < ${dayUntil}
            AND avg_value IS NOT NULL
        `) as any[];

        for (const row of aggRows) {
          if (row.count > 0) {
            await this.upsertAnalytics(row);
            rowsUpserted++;
          }
        }
      } catch (e) {
        console.error(`[DownsamplingEngine] Daily aggregate failed for ${metricKey} at ${day}:`, e);
      }
    }

    // Update state
    if (rowsUpserted > 0 || force) {
      await this.updateDownsampleState(metricKey, 'DAY', endDay, rowsUpserted, 'idle');
    }

    return rowsUpserted;
  }

  /**
   * Upsert a single analytics row
   */
  private async upsertAnalytics(row: Record<string, any>): Promise<void> {
    await expoSqliteService.executeSql(
      `INSERT INTO ${HEALTH_ANALYTICS_TABLE} (
        metric_key, period_type, period_start, avg_value, min_value, max_value,
        count, top_source, confidence_score, quality, source_breakdown, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(metric_key, period_type, period_start) DO UPDATE SET
        avg_value = excluded.avg_value,
        min_value = excluded.min_value,
        max_value = excluded.max_value,
        count = excluded.count,
        top_source = excluded.top_source,
        confidence_score = excluded.confidence_score,
        quality = excluded.quality,
        source_breakdown = excluded.source_breakdown,
        updated_at = excluded.updated_at`,
      [
        row.metric_key,
        row.period_type,
        row.period_start,
        row.avg_value,
        row.min_value,
        row.max_value,
        row.count,
        row.top_source,
        row.confidence_score,
        row.quality,
        row.source_breakdown,
        row.updated_at,
      ]
    );
  }

  /**
   * Get downsampling state for a metric/period_type
   */
  private async getDownsampleState(
    metricKey: string,
    periodType: PeriodType
  ): Promise<DownsampleState | null> {
    const rows = await expoSqliteService.executeSql(
      `SELECT * FROM ${ANALYTICS_DOWNSAMPLE_STATE_TABLE} WHERE metric_key = ? AND period_type = ?`,
      [metricKey, periodType]
    ) as any[];

    return rows.length > 0 ? rows[0] : null;
  }

  /**
   * Update downsampling state
   */
  private async updateDownsampleState(
    metricKey: string,
    periodType: PeriodType,
    lastProcessedTs: number,
    processedCount: number,
    status: 'idle' | 'running' | 'error'
  ): Promise<void> {
    const now = Date.now();
    await expoSqliteService.executeSql(
      `INSERT INTO ${ANALYTICS_DOWNSAMPLE_STATE_TABLE} (
        metric_key, period_type, last_processed_ts, processed_count, status, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(metric_key, period_type) DO UPDATE SET
        last_processed_ts = excluded.last_processed_ts,
        processed_count = processed_count + excluded.processed_count,
        status = excluded.status,
        updated_at = excluded.updated_at`,
      [metricKey, periodType, lastProcessedTs, processedCount, status, now]
    );
  }

  /**
   * Cleanup old data based on retention policy
   * - local_resolved_points: Delete data older than 7 days
   * - health_analytics HOUR: Delete data older than 90 days
   * - health_analytics DAY: Keep forever
   */
  async cleanupOldData(): Promise<number> {
    const now = Date.now();
    const cutoff7Days = now - (RETENTION_HOURS * HOUR_MS);
    const cutoff90Days = now - (RETENTION_HOURS_PERIOD * HOUR_MS);
    let totalDeleted = 0;

    // Cleanup local_resolved_points (older than 7 days)
    try {
      const deleted1 = await expoSqliteService.executeSql(
        `DELETE FROM local_resolved_points WHERE timestamp < ?`,
        [cutoff7Days]
      ) as number;
      if (typeof deleted1 === 'number' && deleted1 > 0) {
        console.log(`[DownsamplingEngine] Deleted ${deleted1} old local_resolved_points records`);
        totalDeleted += deleted1;
      }
    } catch (e) {
      console.error('[DownsamplingEngine] Cleanup local_resolved_points failed:', e);
    }

    // Cleanup health_analytics HOUR (older than 90 days)
    try {
      const deleted2 = await expoSqliteService.executeSql(
        `DELETE FROM ${HEALTH_ANALYTICS_TABLE} WHERE period_type = 'HOUR' AND period_start < ?`,
        [cutoff90Days]
      ) as number;
      if (typeof deleted2 === 'number' && deleted2 > 0) {
        console.log(`[DownsamplingEngine] Deleted ${deleted2} old hourly analytics records`);
        totalDeleted += deleted2;
      }
    } catch (e) {
      console.error('[DownsamplingEngine] Cleanup health_analytics HOUR failed:', e);
    }

    return totalDeleted;
  }

  /**
   * Query analytics for chart display using smart routing
   *
   * Range → Source mapping:
   * - 1d, 1w → local_resolved_points (high granularity)
   * - 1m, 3m → health_analytics HOUR
   * - 6m, 1y → health_analytics DAY
   */
  async queryForChart(
    metricKey: string,
    range: '1d' | '1w' | '1m' | '3m' | '6m' | '1y',
    sinceMs: number,
    untilMs: number
  ): Promise<AnalyticsRow[]> {
    await this.init();

    // Smart routing based on range
    if (range === '1d' || range === '1w') {
      return this.queryResolvedPoints(metricKey, sinceMs, untilMs);
    }

    const periodType: PeriodType = (range === '1m' || range === '3m') ? 'HOUR' : 'DAY';
    return this.queryAnalytics(metricKey, periodType, sinceMs, untilMs);
  }

  /**
   * Query raw resolved points (30s data) for Today/Week
   */
  private async queryResolvedPoints(
    metricKey: string,
    sinceMs: number,
    untilMs: number
  ): Promise<AnalyticsRow[]> {
    const useSum = CUMULATIVE_METRICS.has(metricKey);

    // Determine group by based on time span
    const spanMs = untilMs - sinceMs;
    const shouldGroupByDay = spanMs > 3 * DAY_MS;
    const bucketMs = shouldGroupByDay ? DAY_MS : HOUR_MS;
    const periodType: PeriodType = shouldGroupByDay ? 'DAY' : 'HOUR';

    const rows = await expoSqliteService.executeSql(`
      SELECT
        metric_key,
        '${periodType}' as period_type,
        (timestamp / ${bucketMs}) * ${bucketMs} as period_start,
        ${useSum ? 'SUM(value)' : 'AVG(value)'} as avg_value,
        MIN(value) as min_value,
        MAX(value) as max_value,
        COUNT(*) as count,
        NULL as top_source,
        AVG(confidence_score) as confidence_score,
        MAX(quality) as quality,
        NULL as source_breakdown
      FROM local_resolved_points
      WHERE metric_key = '${metricKey}'
        AND timestamp >= ${sinceMs}
        AND timestamp < ${untilMs}
      GROUP BY (timestamp / ${bucketMs})
      ORDER BY period_start ASC
    `) as any[];

    return rows as AnalyticsRow[];
  }

  /**
   * Query analytics table for Month+
   */
  private async queryAnalytics(
    metricKey: string,
    periodType: PeriodType,
    sinceMs: number,
    untilMs: number
  ): Promise<AnalyticsRow[]> {
    const rows = await expoSqliteService.executeSql(
      `SELECT * FROM ${HEALTH_ANALYTICS_TABLE}
       WHERE metric_key = ? AND period_type = ? AND period_start >= ? AND period_start < ?
       ORDER BY period_start ASC`,
      [metricKey, periodType, sinceMs, untilMs]
    ) as any[];

    return rows;
  }

  /**
   * Get default metric keys for downsampling
   */
  private getDefaultMetricKeys(): string[] {
    return [
      'HEART_RATE',
      'RESTING_HEART_RATE',
      'WALKING_HEART_RATE_AVERAGE',
      'BLOOD_PRESSURE',
      'BLOOD_PRESSURE_SYSTOLIC',
      'BLOOD_PRESSURE_DIASTOLIC',
      'SPO2',
      'TEMPERATURE',
      'STEP_COUNT',
      'ACTIVE_ENERGY_BURNED',
      'RESPIRATION_RATE',
      'HEART_RATE_VARIABILITY_SDNN',
      'BLOOD_GLUCOSE',
      'WEIGHT',
      'HEIGHT',
      'BODY_FAT_PERCENTAGE',
      'BODY_MASS_INDEX',
      'LEAN_BODY_MASS',
    ];
  }

  /**
   * Get analytics statistics
   */
  async getStats(): Promise<{
    analyticsRows: Record<PeriodType, number>;
    lastDownsample: Record<string, number>;
    retentionInfo: { rawDays: number; hourlyDays: number; dailyForever: boolean };
  }> {
    await this.init();

    // Count analytics by period type
    const counts = await expoSqliteService.executeSql(
      `SELECT period_type, COUNT(*) as cnt FROM ${HEALTH_ANALYTICS_TABLE} GROUP BY period_type`
    ) as any[];

    const analyticsRows: Record<PeriodType, number> = { HOUR: 0, DAY: 0 };
    for (const row of counts) {
      analyticsRows[row.period_type as PeriodType] = row.cnt;
    }

    // Get last downsample times
    const states = await expoSqliteService.executeSql(
      `SELECT metric_key, last_processed_ts FROM ${ANALYTICS_DOWNSAMPLE_STATE_TABLE}`
    ) as any[];

    const lastDownsample: Record<string, number> = {};
    for (const row of states) {
      lastDownsample[row.metric_key] = row.last_processed_ts;
    }

    return {
      analyticsRows,
      lastDownsample,
      retentionInfo: {
        rawDays: RETENTION_HOURS / 24,
        hourlyDays: RETENTION_HOURS_PERIOD / 24,
        dailyForever: true,
      },
    };
  }
}

// ─── Singleton Export ───────────────────────────────────────────────────────────

let _engine: DownsamplingEngine | null = null;

export async function getDownsamplingEngine(): Promise<DownsamplingEngine> {
  if (!_engine) {
    _engine = new DownsamplingEngine();
    await _engine.init();
  }
  return _engine;
}

export default DownsamplingEngine;
