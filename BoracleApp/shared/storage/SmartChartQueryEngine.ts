/**
 * Smart Chart Query Service
 *
 * Provides fast chart data queries using the optimal data source:
 *
 * Range → Data Source:
 * - 1d, 1w → local_resolved_points (high granularity, recent data)
 * - 1m, 3m → health_analytics HOUR (downsampled hourly)
 * - 6m, 1y → health_analytics DAY (downsampled daily)
 *
 * This service automatically routes queries to the fastest available source
 * while maintaining data freshness and accuracy.
 */

import { getDownsamplingEngine, DownsamplingEngine, AnalyticsRow } from './DownsamplingEngine';
import { getLocalResolutionEngine, LocalResolutionEngine } from './LocalResolutionEngine';

// ─── Types ────────────────────────────────────────────────────────────────────

export type MetricRange = '1d' | '1w' | '1m' | '3m' | '6m' | '1y';

export interface ChartDataPoint {
  bucket: string; // ISO-8601 timestamp
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  topSource: string | null;
  topQuality: string | null;
  gap: boolean;
  secondary_avg?: number | null;
}

export interface ChartQueryResult {
  points: ChartDataPoint[];
  source: 'local_resolved' | 'analytics_hourly' | 'analytics_daily';
  isStale: boolean; // True if data might be outdated
  cachedAt?: number;
}

// ─── Source Routing Logic ─────────────────────────────────────────────────────

/**
 * Determine the optimal data source for a given range
 */
export function getDataSourceForRange(range: MetricRange): {
  primary: 'local_resolved' | 'analytics_hourly' | 'analytics_daily';
  fallback: ('local_resolved' | 'analytics_hourly' | 'analytics_daily')[];
} {
  switch (range) {
    case '1d':
    case '1w':
      // High granularity needed, use raw resolved points
      return { primary: 'local_resolved', fallback: [] };

    case '1m':
    case '3m':
      // Use hourly analytics (already downsampled)
      return { primary: 'analytics_hourly', fallback: ['local_resolved'] };

    case '6m':
    case '1y':
      // Use daily analytics (maximum compression)
      return { primary: 'analytics_daily', fallback: ['analytics_hourly', 'local_resolved'] };

    default:
      return { primary: 'local_resolved', fallback: [] };
  }
}

// ─── Smart Chart Query Engine ─────────────────────────────────────────────────

export class SmartChartQueryEngine {
  private downsamplingEngine: DownsamplingEngine | null = null;
  private localEngine: LocalResolutionEngine | null = null;

  async init(): Promise<void> {
    if (!this.downsamplingEngine) {
      this.downsamplingEngine = await getDownsamplingEngine();
    }
    if (!this.localEngine) {
      this.localEngine = await getLocalResolutionEngine();
    }
  }

  /**
   * Query chart data using smart routing
   * Automatically selects the best data source based on range
   */
  async queryChartData(
    metricKey: string,
    range: MetricRange,
    sinceMs: number,
    untilMs: number
  ): Promise<ChartQueryResult> {
    await this.init();

    const routing = getDataSourceForRange(range);

    // Try primary source first
    try {
      const points = await this.queryFromSource(
        routing.primary,
        metricKey,
        range,
        sinceMs,
        untilMs
      );

      if (points.length > 0) {
        return {
          points,
          source: routing.primary,
          isStale: false,
        };
      }
    } catch (e) {
      console.warn(`[SmartChartQuery] Primary source ${routing.primary} failed:`, e);
    }

    // Try fallback sources
    for (const fallback of routing.fallback) {
      try {
        const points = await this.queryFromSource(
          fallback,
          metricKey,
          range,
          sinceMs,
          untilMs
        );

        if (points.length > 0) {
          return {
            points,
            source: fallback,
            isStale: true, // Using older/higher granularity data
          };
        }
      } catch (e) {
        console.warn(`[SmartChartQuery] Fallback source ${fallback} failed:`, e);
      }
    }

    // No data found
    return {
      points: [],
      source: routing.primary,
      isStale: true,
    };
  }

  /**
   * Query from a specific data source
   */
  private async queryFromSource(
    source: 'local_resolved' | 'analytics_hourly' | 'analytics_daily',
    metricKey: string,
    range: MetricRange,
    sinceMs: number,
    untilMs: number
  ): Promise<ChartDataPoint[]> {
    if (!this.downsamplingEngine) {
      await this.init();
    }

    switch (source) {
      case 'local_resolved':
        return this.queryLocalResolved(metricKey, range, sinceMs, untilMs);

      case 'analytics_hourly':
      case 'analytics_daily':
        return this.queryAnalytics(source, metricKey, sinceMs, untilMs);

      default:
        return [];
    }
  }

  /**
   * Query from local_resolved_points (raw 30s data)
   */
  private async queryLocalResolved(
    metricKey: string,
    range: MetricRange,
    sinceMs: number,
    untilMs: number
  ): Promise<ChartDataPoint[]> {
    if (!this.localEngine) {
      await this.init();
    }

    // Determine aggregation granularity based on range
    const granularity = this.getGranularityForRange(range);

    let rows;
    switch (granularity) {
      case 'HOURLY':
        rows = await this.localEngine!.aggregateResolvedByHour(metricKey, sinceMs, untilMs);
        break;
      case 'DAILY':
        rows = await this.localEngine!.aggregateResolvedByDay(metricKey, sinceMs, untilMs);
        break;
      case 'WEEKLY':
        rows = await this.localEngine!.aggregateResolvedByWeek(metricKey, sinceMs, untilMs);
        break;
      case 'MONTHLY':
        rows = await this.localEngine!.aggregateResolvedByMonth(metricKey, sinceMs, untilMs);
        break;
      default:
        rows = await this.localEngine!.aggregateResolvedByHour(metricKey, sinceMs, untilMs);
    }

    return this.rowsToChartPoints(rows);
  }

  /**
   * Query from health_analytics table
   */
  private async queryAnalytics(
    periodType: 'analytics_hourly' | 'analytics_daily',
    metricKey: string,
    sinceMs: number,
    untilMs: number
  ): Promise<ChartDataPoint[]> {
    if (!this.downsamplingEngine) {
      await this.init();
    }

    const pt = periodType === 'analytics_hourly' ? 'HOUR' : 'DAY';
    const rows = await this.downsamplingEngine!.queryForChart(metricKey, this.periodTypeToRange(pt), sinceMs, untilMs);

    return rows.map((row) => ({
      bucket: new Date(row.period_start).toISOString(),
      avg: row.avg_value,
      min: row.min_value,
      max: row.max_value,
      count: row.count,
      topSource: row.top_source,
      topQuality: row.quality,
      gap: row.avg_value === null && row.count === 0,
      secondary_avg: null,
    }));
  }

  /**
   * Convert period type to range string
   */
  private periodTypeToRange(periodType: 'HOUR' | 'DAY'): MetricRange {
    return periodType === 'HOUR' ? '1m' : '1y';
  }

  /**
   * Get granularity for range
   */
  private getGranularityForRange(range: MetricRange): 'HOURLY' | 'DAILY' | 'WEEKLY' | 'MONTHLY' {
    switch (range) {
      case '1d':
        return 'HOURLY';
      case '1w':
      case '1m':
        return 'DAILY';
      case '3m':
      case '6m':
        return 'WEEKLY';
      case '1y':
        return 'MONTHLY';
      default:
        return 'HOURLY';
    }
  }

  /**
   * Convert ResolvedAggregationRow to ChartDataPoint
   */
  private rowsToChartPoints(
    rows: Array<{
      bucket: number;
      avg: number | null;
      min: number | null;
      max: number | null;
      count: number;
      topSource: string;
      secondary_avg?: number | null;
    }>
  ): ChartDataPoint[] {
    return rows.map((r) => ({
      bucket: new Date(r.bucket).toISOString(),
      avg: r.avg,
      min: r.min,
      max: r.max,
      count: r.count,
      topSource: r.topSource,
      topQuality: null,
      gap: r.avg === null && r.count === 0,
      secondary_avg: r.secondary_avg ?? null,
    }));
  }
}

// ─── Singleton Export ───────────────────────────────────────────────────────────

let _engine: SmartChartQueryEngine | null = null;

export async function getSmartChartQueryEngine(): Promise<SmartChartQueryEngine> {
  if (!_engine) {
    _engine = new SmartChartQueryEngine();
    await _engine.init();
  }
  return _engine;
}

export default SmartChartQueryEngine;
