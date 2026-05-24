/**
 * useHealthData - Custom Hook cho Chart & History Data
 *
 * Tất cả data được xử lý ở tầng SQLite/Kotlin (Native Module)
 * trước khi gửi lên React Native, tránh nghẽn cổ chai JS Bridge.
 *
 * 3 tính năng chính:
 * 1. Chart Data  - Downsampled data cho biểu đồ
 * 2. Active Sources - Danh sách thiết bị động
 * 3. History     - Semantic history (summary + detail drill-down)
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { VitalsChartModule, getChartWindow } from './VitalsChartModule';
import type {
  ChartMode,
  DownsampledBucket,
  DownsampledChartResult,
  HistoryDetailResult,
  HistoryRecord,
  HistorySummaryBlock,
  HistorySummaryResult,
} from './VitalsChartModule';

// ═════════════════════════════════════════════════════════════════════════════
// MISSING BUCKET FILLING UTILITY
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Parse timeBlock "yyyy-MM-dd HH:00:00" or "yyyy-MM-dd HH:30:00" or "yyyy-MM-dd" or "yyyy-MM" to local ms
 * timeBlock is in LOCAL timezone (Vietnam) from SQLite 'localtime'
 */
function parseTimeBlock(timeBlock: string): number {
  if (!timeBlock) return 0;

  const parts = timeBlock.split(' ');
  const datePart = parts[0];
  const timePart = parts.length > 1 ? parts[1] : '00:00:00';

  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = timePart.split(':').map(Number);

  // Create date in local timezone (matches SQLite 'localtime')
  const localDate = new Date(year, month - 1, day, hour, minute, 0, 0);
  return localDate.getTime();
}

/**
 * Format a local ms timestamp back to timeBlock string
 * Format depends on the mode:
 * - DAY: "yyyy-MM-dd HH:00:00" or "yyyy-MM-dd HH:30:00"
 * - WEEK/MONTH: "yyyy-MM-dd"
 * - YEAR: "yyyy-MM"
 */
function formatTimeBlock(ts: number, mode: ChartMode = 'DAY'): string {
  const d = new Date(ts);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');

  if (mode === 'YEAR') {
    return `${year}-${month}`;
  }

  const day = String(d.getDate()).padStart(2, '0');
  const hour = String(d.getHours()).padStart(2, '0');
  const minute = d.getMinutes() < 30 ? '00' : '30';
  return `${year}-${month}-${day} ${hour}:${minute}:00`;
}

/**
 * Parse timeBlock to local ms - handles all formats
 */
function parseTimeBlockForMode(timeBlock: string, mode: ChartMode): number {
  if (!timeBlock) return 0;

  if (mode === 'YEAR') {
    // Format: "yyyy-MM"
    const [year, month] = timeBlock.split('-').map(Number);
    return new Date(year, month - 1, 1, 0, 0, 0, 0).getTime();
  }

  // Format: "yyyy-MM-dd HH:00:00" or "yyyy-MM-dd HH:30:00" or "yyyy-MM-dd"
  const parts = timeBlock.split(' ');
  const datePart = parts[0];
  const timePart = parts.length > 1 ? parts[1] : '00:00:00';

  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = timePart.split(':').map(Number);

  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
}

/**
 * Fill missing buckets for all modes (DAY, WEEK, MONTH, YEAR)
 * DAY: 48 x 30-min slots
 * WEEK: 7 x daily slots
 * MONTH: 31 x daily slots
 * YEAR: 12 x monthly slots
 */
export function fillMissingBuckets(
  buckets: DownsampledBucket[],
  mode: ChartMode,
  windowStart: number,
  windowEnd: number,
): DownsampledBucket[] {
  if (!buckets || buckets.length === 0) return [];

  const SLOT_MS_30MIN = 30 * 60 * 1000;

  // Build lookup map with mode-specific keys
  const bucketMap = new Map<string, DownsampledBucket>();
  for (const b of buckets) {
    if (!b.timeBlock) continue;
    const ts = parseTimeBlockForMode(b.timeBlock, mode);
    bucketMap.set(String(ts), b);
  }

  const result: DownsampledBucket[] = [];
  let cursor = windowStart;

  if (mode === 'DAY') {
    // 48 x 30-min slots (24 hours)
    const maxSlots = 48;
    for (let i = 0; i < maxSlots; i++) {
      const existing = bucketMap.get(String(cursor));
      result.push(existing || createGapBucket(cursor, mode));
      cursor += SLOT_MS_30MIN;
    }
  } else if (mode === 'WEEK') {
    // 7 daily slots
    const dayMs = 86400000;
    for (let i = 0; i < 7; i++) {
      const existing = bucketMap.get(String(cursor));
      result.push(existing || createGapBucket(cursor, mode));
      cursor += dayMs;
    }
  } else if (mode === 'MONTH') {
    // 31 daily slots
    const dayMs = 86400000;
    for (let i = 0; i < 31; i++) {
      const existing = bucketMap.get(String(cursor));
      result.push(existing || createGapBucket(cursor, mode));
      cursor += dayMs;
    }
  } else if (mode === 'YEAR') {
    // 12 monthly slots - start from Jan 1st
    const year = new Date(windowStart).getFullYear();
    for (let month = 0; month < 12; month++) {
      cursor = new Date(year, month, 1, 0, 0, 0, 0).getTime();
      const existing = bucketMap.get(String(cursor));
      result.push(existing || createGapBucket(cursor, mode));
    }
    return result;
  } else {
    // fallback: return as-is
    return buckets;
  }

  return result;
}

function createGapBucket(timestamp: number, mode: ChartMode = 'DAY'): DownsampledBucket {
  return {
    timeBlock: formatTimeBlock(timestamp, mode),
    timestamp,
    min: null as unknown as number,
    max: null as unknown as number,
    avg: null as unknown as number,
    sum: null as unknown as number,
    count: 0,
    secondary_avg: undefined,
    secondary_min: undefined,
    secondary_max: undefined,
    secondary_sum: undefined,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TYPES
// ═════════════════════════════════════════════════════════════════════════════

export interface ChartDataPoint {
  bucket: string;       // ISO timestamp string
  timestamp: number;    // Unix ms
  avg: number | null;
  sum: number | null;   // Tổng giá trị (dùng cho activity metrics)
  min: number | null;
  max: number | null;
  count: number;
  topSource: string | null;
  topQuality: string | null;  // match chartService ChartDataPoint
  gap: boolean;
  secondary_avg?: number | null;  // Giá trị trung bình phụ (dùng cho blood pressure diastolic)
  secondary_min?: number | null;
  secondary_max?: number | null;
  secondary_sum?: number | null;
}

export interface UseHealthDataOptions {
  metricKey: string;
  mode: ChartMode;
  /** timestamp ms - thời điểm user đang xem */
  timestamp: number;
  /** null = Tab "Tất cả" (CHỈ canonical=1) | string = Tab "Nguồn Cụ Thể" (lấy đúng device) */
  deviceId: string | null;
  /** metric_key của secondary value (ví dụ: "BLOOD_PRESSURE_DIASTOLIC" cho blood pressure) */
  secondaryMetricKey?: string | null;
}

export interface UseHealthDataResult {
  // Loading states
  isLoadingChart: boolean;
  isLoadingHistory: boolean;
  isLoadingSources: boolean;

  // Error states
  chartError: string | null;
  historyError: string | null;
  sourcesError: string | null;

  // Feature 1: Chart Data
  chartData: ChartDataPoint[];
  chartResult: DownsampledChartResult | null;

  // Feature 2: Active Sources
  activeSources: string[];
  activeSourcesWithInfo: Array<{ deviceId: string; name: string; deviceType: string | null }>;

  // Feature 3: History
  historySummary: HistorySummaryBlock[];
  historyDetail: HistoryDetailResult | null;
  selectedBlock: HistorySummaryBlock | null;

  // Actions
  refresh: () => void;
  loadHistoryDetail: (block: HistorySummaryBlock) => void;
  clearHistoryDetail: () => void;
}

// ═════════════════════════════════════════════════════════════════════════════
// HOOK
// ═════════════════════════════════════════════════════════════════════════════

export function useHealthData(options: UseHealthDataOptions): UseHealthDataResult {
  const { metricKey, mode, timestamp, deviceId, secondaryMetricKey } = options;

  // ── Loading states ──────────────────────────────────────────────
  const [isLoadingChart, setIsLoadingChart] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isLoadingSources, setIsLoadingSources] = useState(false);

  // ── Error states ───────────────────────────────────────────────
  const [chartError, setChartError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [sourcesError, setSourcesError] = useState<string | null>(null);

  // ── Feature 1: Chart Data ──────────────────────────────────────
  const [chartResult, setChartResult] = useState<DownsampledChartResult | null>(null);

  // ── Feature 2: Active Sources ──────────────────────────────────
  const [activeSources, setActiveSources] = useState<string[]>([]);
  const [activeSourcesWithInfo, setActiveSourcesWithInfo] = useState<Array<{ deviceId: string; name: string; deviceType: string | null }>>([]);

  // ── Feature 3: History ─────────────────────────────────────────
  const [historySummary, setHistorySummary] = useState<HistorySummaryBlock[]>([]);
  const [historyDetail, setHistoryDetail] = useState<HistoryDetailResult | null>(null);
  const [selectedBlock, setSelectedBlock] = useState<HistorySummaryBlock | null>(null);

  // ═════════════════════════════════════════════════════════════════════════════
  // FEATURE 1: loadChartData
  // ═════════════════════════════════════════════════════════════════════════════
  const loadChartData = useCallback(async () => {
    setIsLoadingChart(true);
    setChartError(null);
    const { startUtc, endUtc } = getChartWindow(mode, timestamp);
    const startDate = new Date(startUtc);
    const endDate = new Date(endUtc);
    console.log('[useHealthData] loadChartData:', {
      metricKey, mode,
      timestamp,
      windowTimestampLocal: new Date(timestamp).toISOString(),
      startUtc,
      endUtc,
      startDateUTC: startDate.toISOString(),
      endDateUTC: endDate.toISOString(),
    });
    try {
      const result = await VitalsChartModule.getDownsampledChart({
        metricKey,
        mode,
        startUtc,
        endUtc,
        deviceId,
        secondaryMetricKey: secondaryMetricKey ?? null,
      });
      console.log('[useHealthData] loadChartData: got result', { bucketsCount: result?.buckets?.length });
      console.log('[useHealthData] loadChartData: result =', JSON.stringify(result, null, 2));
      setChartResult(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load chart data';
      setChartError(msg);
      console.warn('[useHealthData] loadChartData error:', err);
    } finally {
      setIsLoadingChart(false);
    }
  }, [metricKey, mode, timestamp, deviceId, secondaryMetricKey]);

  // ═════════════════════════════════════════════════════════════════════════════
  // FEATURE 2: loadActiveSources
  // ═════════════════════════════════════════════════════════════════════════════
  const loadActiveSources = useCallback(async () => {
    setIsLoadingSources(true);
    setSourcesError(null);
    const { startUtc, endUtc } = getChartWindow(mode, timestamp);
    console.log('[useHealthData] loadActiveSources: calling with', { metricKey, startUtc, endUtc });
    try {
      // Gọi API mới trả về cả name
      const sourcesWithInfo = await VitalsChartModule.getActiveSourcesWithInfo({
        metricKey,
        startUtc,
        endUtc,
      });
      console.log('[useHealthData] loadActiveSources: got sourcesWithInfo =', sourcesWithInfo);

      // Extract deviceIds cho backward compatibility
      const deviceIds = sourcesWithInfo.map(s => s.deviceId);
      setActiveSources(deviceIds);
      setActiveSourcesWithInfo(sourcesWithInfo);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load active sources';
      setSourcesError(msg);
      console.warn('[useHealthData] loadActiveSources error:', err);
    } finally {
      setIsLoadingSources(false);
    }
  }, [metricKey, mode, timestamp]);

  // ═════════════════════════════════════════════════════════════════════════════
  // FEATURE 3a: loadHistorySummary
  // ═════════════════════════════════════════════════════════════════════════════
  const loadHistorySummary = useCallback(async () => {
    setIsLoadingHistory(true);
    setHistoryError(null);
    const { startUtc, endUtc } = getChartWindow(mode, timestamp);
    try {
      const result = await VitalsChartModule.getHistorySummary({
        metricKey,
        mode,
        startUtc,
        endUtc,
      });
      // Parse timeBlock to timestamp for each block
      const blocks = result.blocks.map(block => ({
        ...block,
        timestamp: parseTimeBlock(block.timeBlock),
      }));
      setHistorySummary(blocks);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load history';
      setHistoryError(msg);
      console.warn('[useHealthData] loadHistorySummary error:', err);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [metricKey, mode, timestamp]);

  // ═════════════════════════════════════════════════════════════════════════════
  // FEATURE 3b: loadHistoryDetail (drill-down)
  // ═════════════════════════════════════════════════════════════════════════════
  const loadHistoryDetail = useCallback(async (block: HistorySummaryBlock) => {
    setSelectedBlock(block);
    try {
      // Parse timeBlock (local time) to timestamp
      const blockTimestamp = parseTimeBlock(block.timeBlock);
      const result = await VitalsChartModule.getHistoryDetail({
        metricKey,
        blockTimestamp,
        mode,
      });
      setHistoryDetail(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load detail';
      setHistoryError(msg);
      console.warn('[useHealthData] loadHistoryDetail error:', err);
    }
  }, [metricKey, mode]);

  const clearHistoryDetail = useCallback(() => {
    setHistoryDetail(null);
    setSelectedBlock(null);
  }, []);

  // ═════════════════════════════════════════════════════════════════════════════
  // COMBINED REFRESH
  // ═════════════════════════════════════════════════════════════════════════════
  const refresh = useCallback(() => {
    console.log('[useHealthData] refresh called');
    loadChartData();
    loadActiveSources();
    loadHistorySummary();
  }, [loadChartData, loadActiveSources, loadHistorySummary]);

  // ═════════════════════════════════════════════════════════════════════════════
  // AUTO-LOAD when dependencies change
  // ═════════════════════════════════════════════════════════════════════════════
  useEffect(() => {
    refresh();
  }, [refresh]);

  // Clear detail when mode/timestamp changes
  useEffect(() => {
    clearHistoryDetail();
  }, [mode, timestamp, clearHistoryDetail]);

  // ═════════════════════════════════════════════════════════════════════════════
  // DERIVED: chartData (transform DownsampledBucket → ChartDataPoint)
  // ═════════════════════════════════════════════════════════════════════════════
  const chartData = useMemo((): ChartDataPoint[] => {
    if (!chartResult) {
      console.log('[useHealthData] chartData: chartResult is null, returning []');
      return [];
    }

    console.log('[useHealthData] chartData: chartResult.buckets.length =', chartResult.buckets.length);
    chartResult.buckets.forEach((b, i) => {
      console.log(`[useHealthData] bucket[${i}]: timeBlock=${b.timeBlock}, avg=${b.avg}, min=${b.min}, max=${b.max}, count=${b.count}`);
    });

    // Fill missing buckets for ALL modes (DAY: 48 slots, WEEK: 7 slots, MONTH: 31 slots, YEAR: 12 slots)
    const processedBuckets = fillMissingBuckets(chartResult.buckets, mode, chartResult.since, chartResult.until);
    console.log(`[useHealthData] chartData: after fillMissingBuckets (${mode}), total buckets =`, processedBuckets.length);

    const data = processedBuckets.map((bucket: DownsampledBucket) => ({
      // Parse timeBlock (local time) to timestamp for ChartDataPoint
      bucket: bucket.timeBlock,
      timestamp: parseTimeBlock(bucket.timeBlock),
      avg: bucket.avg,
      sum: bucket.sum,
      min: bucket.min,
      max: bucket.max,
      count: bucket.count,
      topSource: null,
      topQuality: null,
      gap: bucket.count === 0,
      secondary_avg: bucket.secondary_avg ?? null,
      secondary_min: bucket.secondary_min ?? null,
      secondary_max: bucket.secondary_max ?? null,
      secondary_sum: bucket.secondary_sum ?? null,
    }));

    console.log('[useHealthData] chartData: returning', data.length, 'points');
    console.log('[useHealthData] chartData: gap counts:', data.filter(d => d.gap).length, 'gaps,', data.filter(d => !d.gap).length, 'real points');
    return data;
  }, [chartResult, mode]);

  return {
    // Loading
    isLoadingChart,
    isLoadingHistory,
    isLoadingSources,

    // Errors
    chartError,
    historyError,
    sourcesError,

    // Chart
    chartData,
    chartResult,

    // Sources
    activeSources,
    activeSourcesWithInfo,

    // History
    historySummary,
    historyDetail,
    selectedBlock,

    // Actions
    refresh,
    loadHistoryDetail,
    clearHistoryDetail,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// UTILITY: Update Manual Entry
// ═════════════════════════════════════════════════════════════════════════════

export async function updateManualEntry(
  observationId: string,
  newValue: string,
  newUnit: string | null,
  newTimestamp: number
): Promise<{ success: boolean; rowsUpdated: number }> {
  return VitalsChartModule.updateManualEntry({
    observationId,
    newValue,
    newUnit,
    newTimestamp,
  });
}

export async function deleteManualEntry(
  observationId: string
): Promise<{ success: boolean; rowsUpdated: number }> {
  return VitalsChartModule.deleteManualEntry(observationId);
}

export async function insertManualEntry(
  metricKey: string,
  value: string,
  unit: string | null,
  timestamp: number
): Promise<{ observationId: string; success: boolean }> {
  return VitalsChartModule.insertManualEntry({ metricKey, value, unit, timestamp });
}

// ═════════════════════════════════════════════════════════════════════════════
// UTILITY: Convert HistoryRecord → display format
// ═════════════════════════════════════════════════════════════════════════════

export function formatHistoryRecord(record: HistoryRecord): {
  displayValue: string;
  displayTime: string;
  isManual: boolean;
  sourceLabel: string;
} {
  const displayValue = record.value;
  const displayTime = new Date(record.capturedAt).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const isManual = record.isManual;

  // Source label
  let sourceLabel = record.deviceId;
  if (record.deviceId === 'MANUAL_ENTRY') {
    sourceLabel = 'Nhập tay';
  } else if (record.deviceId.includes('HEALTHKIT') || record.deviceId.includes('HEALTH_KIT')) {
    sourceLabel = 'Apple Health';
  } else if (record.deviceId.includes('HEALTH_CONNECT')) {
    sourceLabel = 'Health Connect';
  } else if (record.deviceId.includes('POLAR') || record.deviceId.includes('HR10')) {
    sourceLabel = 'Polar H10';
  } else if (record.deviceId.includes('BLE') || record.deviceId.includes('WEARABLE')) {
    sourceLabel = 'Thiết bị BLE';
  }

  return { displayValue, displayTime, isManual, sourceLabel };
}
