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
// TYPES
// ═════════════════════════════════════════════════════════════════════════════

export interface ChartDataPoint {
  bucket: string;       // ISO timestamp string
  timestamp: number;    // Unix ms
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  topSource: string | null;
  topQuality: string | null;  // match chartService ChartDataPoint
  gap: boolean;
  secondary_avg?: number | null;
}

export interface UseHealthDataOptions {
  metricKey: string;
  mode: ChartMode;
  /** timestamp ms - thời điểm user đang xem */
  timestamp: number;
  /** null = Tab "Tất cả" (CHỈ canonical=1) | string = Tab "Nguồn Cụ Thể" (lấy đúng device) */
  deviceId: string | null;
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
  const { metricKey, mode, timestamp, deviceId } = options;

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
    const startDate = new Date(startUtc).toISOString();
    const endDate = new Date(endUtc).toISOString();
    console.log('[useHealthData] loadChartData:', {
      metricKey, mode,
      timestamp,
      startUtc,
      endUtc,
      startDateUTC: startDate,
      endDateUTC: endDate,
    });
    try {
      const result = await VitalsChartModule.getDownsampledChart({
        metricKey,
        mode,
        startUtc,
        endUtc,
        deviceId,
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
  }, [metricKey, mode, timestamp, deviceId]);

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
      setHistorySummary(result.blocks);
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
      const result = await VitalsChartModule.getHistoryDetail({
        metricKey,
        blockTimestamp: block.timestamp,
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
      console.log(`[useHealthData] bucket[${i}]: timeBlock=${b.timeBlock}, timestamp=${b.timestamp}, avg=${b.avg}, min=${b.min}, max=${b.max}, count=${b.count}`);
    });

    const data = chartResult.buckets.map((bucket: DownsampledBucket) => ({
      // bucket.timeBlock is already local time (ICT), JS parses timestamp back to ms
      bucket: bucket.timeBlock,
      timestamp: bucket.timestamp,
      avg: bucket.avg,
      min: bucket.min,
      max: bucket.max,
      count: bucket.count,
      topSource: null,
      topQuality: null,
      gap: bucket.count === 0,
      secondary_avg: undefined,
    }));

    console.log('[useHealthData] chartData: returning', data.length, 'points');
    console.log('[useHealthData] chartData: gap counts:', data.filter(d => d.gap).length, 'gaps,', data.filter(d => !d.gap).length, 'real points');
    return data;
  }, [chartResult]);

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
