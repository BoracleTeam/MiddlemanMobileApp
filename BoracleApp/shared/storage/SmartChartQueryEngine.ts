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
 * For Compare Mode:
 * - 1d, 1w → health_analytics_source (per-source hourly)
 * - 1m, 3m, 6m, 1y → health_analytics_source (per-source daily)
 *
 * Offline Strategy:
 * - Online: Prefer Backend API for consistency
 * - Offline: Use local SQLite with smart fallback
 * - >30 days offline: Show error message
 *
 * This service automatically routes queries to the fastest available source
 * while maintaining data freshness and accuracy.
 */

import { Platform } from 'react-native';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { getDownsamplingEngine, DownsamplingEngine, AnalyticsRow } from './DownsamplingEngine';
import { getLocalResolutionEngine, LocalResolutionEngine } from './LocalResolutionEngine';
import { fetchChartSeries, fetchChartSeriesPerSource, ChartSeriesResponse, ChartSeriesPerSourceResponse } from '@/services/chartService';

// ─── Types ────────────────────────────────────────────────────────────────────

export type MetricRange = '1d' | '1w' | '1m' | '3m' | '6m' | '1y';

export type DataSource = 'local_resolved' | 'analytics_hourly' | 'analytics_daily' | 'backend_api';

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
  source: DataSource;
  isStale: boolean; // True if data might be outdated
  cachedAt?: number;
}

/**
 * Error thrown when offline user requests data beyond retention
 */
export class OfflineDataUnavailableError extends Error {
  constructor(
    public readonly range: MetricRange,
    public readonly rangeDays: number,
    message: string = 'Dữ liệu chi tiết quá 30 ngày yêu cầu kết nối mạng để tải.'
  ) {
    super(message);
    this.name = 'OfflineDataUnavailableError';
  }
}

/**
 * Per-source data point for Compare mode
 */
export interface PerSourceDataPoint {
  source: string;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  quality: string | null;
}

/**
 * Per-source chart result for Compare mode
 */
export interface PerSourceChartResult {
  bucket: string;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  sources: PerSourceDataPoint[];
  gap: boolean;
}

// ─── Constants ────────────────────────────────────────────────────────────────

/** Retention threshold: Local data is only reliable for 30 days */
const LOCAL_RETENTION_DAYS = 30;
const LOCAL_RETENTION_MS = LOCAL_RETENTION_DAYS * 24 * 60 * 60 * 1000;

// ─── Source Routing Logic ─────────────────────────────────────────────────────

/**
 * Determine the optimal data source for a given range and network status
 * Following the 3-Rank Resolution architecture:
 * - Online: Prefer Backend API for consistency
 * - Offline: Use local SQLite with smart fallback
 */
export function getDataSourceForRange(
  range: MetricRange,
  isOnline: boolean
): {
  primary: DataSource;
  fallback: DataSource[];
} {
  const rangeDays = getRangeDays(range);

  // Online: Prefer backend API for data consistency
  if (isOnline) {
    switch (range) {
      case '1d':
        // Backend API for 1d when online (most accurate)
        return { primary: 'backend_api', fallback: ['local_resolved'] };
      case '1w':
      case '1m':
      case '3m':
        // Backend API for longer ranges (downsampled data)
        return { primary: 'backend_api', fallback: ['analytics_hourly', 'analytics_daily'] };
      case '6m':
      case '1y':
        // Backend API for very long ranges
        return { primary: 'backend_api', fallback: ['analytics_daily'] };
      default:
        return { primary: 'backend_api', fallback: ['local_resolved'] };
    }
  }

  // Offline: Use local SQLite
  // Check if requested range exceeds local retention
  if (rangeDays > LOCAL_RETENTION_DAYS) {
    // Cannot fetch >30 days offline - will throw error
    return { primary: 'analytics_daily', fallback: [] };
  }

  // Within retention: Use local data
  switch (range) {
    case '1d':
      // High granularity needed, use raw resolved points
      return { primary: 'local_resolved', fallback: [] };
    case '1w':
      // Use daily aggregation from resolved points
      return { primary: 'local_resolved', fallback: [] };
    case '1m':
    case '3m':
      // Use hourly analytics (already downsampled)
      return { primary: 'analytics_hourly', fallback: ['local_resolved'] };
    case '6m':
    case '1y':
      // Within 30 days: Use daily analytics
      return { primary: 'analytics_daily', fallback: ['analytics_hourly', 'local_resolved'] };
    default:
      return { primary: 'local_resolved', fallback: [] };
  }
}

/**
 * Convert range to approximate days
 */
function getRangeDays(range: MetricRange): number {
  switch (range) {
    case '1d': return 1;
    case '1w': return 7;
    case '1m': return 30;
    case '3m': return 90;
    case '6m': return 180;
    case '1y': return 365;
    default: return 1;
  }
}

// ─── Smart Chart Query Engine ─────────────────────────────────────────────────

export class SmartChartQueryEngine {
  private downsamplingEngine: DownsamplingEngine | null = null;
  private localEngine: LocalResolutionEngine | null = null;
  private networkStatus: boolean = true;

  async init(): Promise<void> {
    if (!this.downsamplingEngine) {
      this.downsamplingEngine = await getDownsamplingEngine();
    }
    if (!this.localEngine) {
      this.localEngine = await getLocalResolutionEngine();
    }
    // Check initial network status
    this.networkStatus = await this.checkNetworkStatus();
  }

  /**
   * Check current network status
   */
  private async checkNetworkStatus(): Promise<boolean> {
    try {
      if (Platform.OS === 'web') {
        return typeof navigator !== 'undefined' && 'onLine' in navigator
          ? Boolean(navigator.onLine)
          : true;
      }
      const state = await NetInfo.fetch();
      return Boolean(state.isConnected && state.isInternetReachable !== false);
    } catch {
      return true; // Assume online on error
    }
  }

  /**
   * Query chart data using smart routing with network-aware fallback
   *
   * @throws OfflineDataUnavailableError when offline and requesting >30 days
   */
  async queryChartData(
    metricKey: string,
    range: MetricRange,
    sinceMs: number,
    untilMs: number,
    options?: {
      forceLocal?: boolean; // Skip backend, use local only
      forceOnline?: boolean; // Force online check
    }
  ): Promise<ChartQueryResult> {
    await this.init();

    const rangeDays = getRangeDays(range);
    const isOnline = options?.forceOnline
      ? await this.checkNetworkStatus()
      : this.networkStatus;

    // If forceLocal, skip backend entirely
    if (options?.forceLocal) {
      return this.queryLocalOnly(metricKey, range, sinceMs, untilMs, rangeDays);
    }

    const routing = getDataSourceForRange(range, isOnline);

    // Check if we're trying to fetch >30 days while offline
    if (!isOnline && rangeDays > LOCAL_RETENTION_DAYS) {
      throw new OfflineDataUnavailableError(range, rangeDays);
    }

    // Try sources in order
    for (const source of [routing.primary, ...routing.fallback]) {
      try {
        const points = await this.queryFromSource(source, metricKey, range, sinceMs, untilMs);

        if (points.length > 0) {
          return {
            points,
            source,
            isStale: source !== 'backend_api',
            cachedAt: source !== 'backend_api' ? Date.now() : undefined,
          };
        }
      } catch (e) {
        // Re-throw OfflineDataUnavailableError
        if (e instanceof OfflineDataUnavailableError) {
          throw e;
        }
        console.warn(`[SmartChartQuery] Source ${source} failed:`, e);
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
   * Query chart data from local sources only (offline mode)
   */
  private async queryLocalOnly(
    metricKey: string,
    range: MetricRange,
    sinceMs: number,
    untilMs: number,
    rangeDays: number
  ): Promise<ChartQueryResult> {
    // Check if within retention
    if (rangeDays > LOCAL_RETENTION_DAYS) {
      throw new OfflineDataUnavailableError(range, rangeDays);
    }

    const routing = getDataSourceForRange(range, false);

    for (const source of [routing.primary, ...routing.fallback]) {
      try {
        const points = await this.queryFromSource(source, metricKey, range, sinceMs, untilMs);

        if (points.length > 0) {
          return {
            points,
            source,
            isStale: true,
            cachedAt: Date.now(),
          };
        }
      } catch (e) {
        console.warn(`[SmartChartQuery] Local source ${source} failed:`, e);
      }
    }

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
    source: DataSource,
    metricKey: string,
    range: MetricRange,
    sinceMs: number,
    untilMs: number
  ): Promise<ChartDataPoint[]> {
    if (!this.downsamplingEngine || !this.localEngine) {
      await this.init();
    }

    switch (source) {
      case 'backend_api':
        return this.queryFromBackend(metricKey, range, sinceMs, untilMs);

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
   * Query from Backend API
   */
  private async queryFromBackend(
    metricKey: string,
    range: MetricRange,
    sinceMs: number,
    untilMs: number
  ): Promise<ChartDataPoint[]> {
    try {
      const response = await fetchChartSeries(
        metricKey as any,
        sinceMs,
        untilMs,
        this.getGranularityForRange(range)
      );

      return response.points.map((pt) => ({
        bucket: pt.bucket,
        avg: pt.avg,
        min: pt.min,
        max: pt.max,
        count: pt.count,
        topSource: pt.topSource,
        topQuality: pt.topQuality,
        gap: pt.gap,
        secondary_avg: pt.secondary_avg,
      }));
    } catch (e) {
      console.warn(`[SmartChartQuery] Backend query failed:`, e);
      throw e; // Re-throw to trigger fallback
    }
  }

  /**
   * Query from local_resolved_points (resolved 30s data)
   * Note: Data should already be resolved via LocalResolutionEngine after batchInsert.
   * This only queries the pre-resolved data for chart display.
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

  // ─── Compare Mode Support ───────────────────────────────────────────────────

  /**
   * Query chart data with per-source breakdown for Compare mode.
   * Uses health_analytics_source table to show data from each source separately.
   *
   * @throws OfflineDataUnavailableError when offline and requesting >30 days
   */
  async queryChartDataPerSource(
    metricKey: string,
    range: MetricRange,
    sinceMs: number,
    untilMs: number,
    options?: {
      forceLocal?: boolean;
      forceOnline?: boolean;
    }
  ): Promise<{
    points: PerSourceChartResult[];
    source: DataSource;
    isStale: boolean;
  }> {
    await this.init();

    const rangeDays = getRangeDays(range);
    const isOnline = options?.forceOnline
      ? await this.checkNetworkStatus()
      : this.networkStatus;

    // Offline: Check retention
    if (!isOnline && rangeDays > LOCAL_RETENTION_DAYS) {
      throw new OfflineDataUnavailableError(range, rangeDays);
    }

    // Try backend first when online
    if (isOnline && !options?.forceLocal) {
      try {
        const response = await fetchChartSeriesPerSource(
          metricKey as any,
          sinceMs,
          untilMs,
          this.getGranularityForRange(range)
        );

        const points: PerSourceChartResult[] = response.points.map((pt) => ({
          bucket: pt.bucket,
          avg: pt.avg,
          min: pt.min,
          max: pt.max,
          count: pt.count,
          sources: pt.sources?.map((s) => ({
            source: s.source,
            avg: s.avg,
            min: s.min,
            max: s.max,
            count: s.count,
            quality: s.quality,
          })) ?? [],
          gap: pt.gap,
        }));

        return { points, source: 'backend_api', isStale: false };
      } catch (e) {
        console.warn(`[SmartChartQuery] Backend per-source query failed:`, e);
        // Fall through to local query
      }
    }

    // Local query with per-source breakdown
    return this.queryLocalPerSource(metricKey, range, sinceMs, untilMs, rangeDays);
  }

  /**
   * Query per-source data from local SQLite
   */
  private async queryLocalPerSource(
    metricKey: string,
    range: MetricRange,
    sinceMs: number,
    untilMs: number,
    rangeDays: number
  ): Promise<{
    points: PerSourceChartResult[];
    source: DataSource;
    isStale: boolean;
  }> {
    // Check retention
    if (rangeDays > LOCAL_RETENTION_DAYS) {
      throw new OfflineDataUnavailableError(range, rangeDays);
    }

    // Use LocalResolutionEngine's per-source aggregation
    const granularity = this.getGranularityForRange(range);

    let rows;
    if (granularity === 'HOURLY' || granularity === 'DAILY') {
      // Use per-source aggregation from LocalResolutionEngine
      const perSourceRows = granularity === 'HOURLY'
        ? await this.localEngine!.aggregatePerSourceByHour(metricKey, sinceMs, untilMs)
        : await this.localEngine!.aggregatePerSourceByDay(metricKey, sinceMs, untilMs);

      const points: PerSourceChartResult[] = perSourceRows.map((row) => ({
        bucket: new Date(row.bucket).toISOString(),
        avg: this.calculateAvgFromSources(row.sources),
        min: this.calculateMinFromSources(row.sources),
        max: this.calculateMaxFromSources(row.sources),
        count: row.sources.reduce((sum, s) => sum + s.count, 0),
        sources: row.sources.map((s) => ({
          source: s.source,
          avg: s.avg,
          min: s.min,
          max: s.max,
          count: s.count,
          quality: s.quality,
        })),
        gap: row.sources.length === 0,
      }));

      return {
        points,
        source: granularity === 'HOURLY' ? 'analytics_hourly' : 'analytics_daily',
        isStale: true,
      };
    }

    // For WEEKLY/MONTHLY, aggregate from daily data
    const dailyRows = await this.localEngine!.aggregatePerSourceByDay(metricKey, sinceMs, untilMs);

    const points: PerSourceChartResult[] = dailyRows.map((row) => ({
      bucket: new Date(row.bucket).toISOString(),
      avg: this.calculateAvgFromSources(row.sources),
      min: this.calculateMinFromSources(row.sources),
      max: this.calculateMaxFromSources(row.sources),
      count: row.sources.reduce((sum, s) => sum + s.count, 0),
      sources: row.sources.map((s) => ({
        source: s.source,
        avg: s.avg,
        min: s.min,
        max: s.max,
        count: s.count,
        quality: s.quality,
      })),
      gap: row.sources.length === 0,
    }));

    return {
      points,
      source: 'analytics_daily',
      isStale: true,
    };
  }

  /**
   * Calculate average from per-source rows
   */
  private calculateAvgFromSources(sources: Array<{ avg: number | null; count: number }>): number | null {
    const withData = sources.filter((s) => s.avg !== null && s.count > 0);
    if (withData.length === 0) return null;
    const totalCount = withData.reduce((sum, s) => sum + s.count, 0);
    const weightedSum = withData.reduce((sum, s) => sum + (s.avg! * s.count), 0);
    return totalCount > 0 ? weightedSum / totalCount : null;
  }

  /**
   * Calculate min from per-source rows
   */
  private calculateMinFromSources(sources: Array<{ min: number | null }>): number | null {
    const withData = sources.filter((s) => s.min !== null);
    if (withData.length === 0) return null;
    return Math.min(...withData.map((s) => s.min!));
  }

  /**
   * Calculate max from per-source rows
   */
  private calculateMaxFromSources(sources: Array<{ max: number | null }>): number | null {
    const withData = sources.filter((s) => s.max !== null);
    if (withData.length === 0) return null;
    return Math.max(...withData.map((s) => s.max!));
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
