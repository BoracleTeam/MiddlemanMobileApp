/**
 * VitalsChartModule - TypeScript bindings cho Native Module Kotlin
 *
 * Cung cấp:
 * 1. getDownsampledChart  - Downsampling data cho biểu đồ
 * 2. getActiveSources    - Danh sách thiết bị động
 * 3. getHistorySummary   - Semantic history: cấp 1 (summary)
 * 4. getHistoryDetail    - Semantic history: cấp 2 (drill-down)
 * 5. updateManualEntry   - Edit manual entry
 * 6. deleteManualEntry   - Soft-delete manual entry
 */

import { NativeModules, Platform } from 'react-native';

// ═════════════════════════════════════════════════════════════════════════════
// TYPES
// ═════════════════════════════════════════════════════════════════════════════

export type ChartMode = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';

/**
 * Helper: Calculate UTC window for a given mode + reference timestamp.
 * JS owns timezone logic → Native just queries with these values.
 *
 * @param mode  - DAY | WEEK | MONTH | YEAR
 * @param timestamp - Unix ms (local time reference, e.g. current time or date picker value)
 * @returns { startUtc, endUtc } in Unix milliseconds (UTC)
 */
export function getChartWindow(mode: ChartMode, timestamp: number): { startUtc: number; endUtc: number } {
  const d = new Date(timestamp);
  // getTimezoneOffset() = local - UTC in minutes
  // ICT (UTC+7) → -420 minutes (local is 7h ahead of UTC)
  // To convert local midnight → UTC: UTC = local - tzOffset
  // tzOffset = getTimezoneOffset() * 60 * 1000 (negative for UTC+X zones)
  const tzOffsetMs = d.getTimezoneOffset() * 60 * 1000;

  switch (mode) {
    case 'DAY': {
      const tzOffsetMs = d.getTimezoneOffset() * 60 * 1000;
      // local midnight = UTC midnight of that date + tzOffset
      // UTC+7 (tzOffsetMs=-25200000): Date.UTC(2026,4,19) + (-25200000) = 2026-05-18T17:00 UTC
      const startUtc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0) + tzOffsetMs;
      const endUtc = startUtc + 86400000;
      return { startUtc, endUtc };
    }
    case 'WEEK': {
      const dayOfWeek = d.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
      const daysToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const mondayLocal = new Date(d);
      mondayLocal.setHours(0, 0, 0, 0);
      mondayLocal.setDate(mondayLocal.getDate() + daysToMon);
      const startUtc = mondayLocal.getTime() - tzOffsetMs;
      return { startUtc, endUtc: startUtc + 7 * 86400000 };
    }
    case 'MONTH': {
      const firstOfMonth = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
      const firstOfNextMonth = new Date(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0);
      return {
        startUtc: firstOfMonth.getTime() - tzOffsetMs,
        endUtc: firstOfNextMonth.getTime() - tzOffsetMs,
      };
    }
    case 'YEAR': {
      const firstOfYear = new Date(d.getFullYear(), 0, 1, 0, 0, 0, 0);
      const firstOfNextYear = new Date(d.getFullYear() + 1, 0, 1, 0, 0, 0, 0);
      return {
        startUtc: firstOfYear.getTime() - tzOffsetMs,
        endUtc: firstOfNextYear.getTime() - tzOffsetMs,
      };
    }
  }
}

export interface DownsampledBucket {
  timeBlock: string;    // e.g. "2026-05-18 14:00:00", "2026-05-18", "2026-05"
  timestamp: number;    // Unix ms của block
  min: number;
  max: number;
  avg: number;
  count: number;
}

export interface DownsampledChartResult {
  since: number;        // Timestamp bắt đầu window
  until: number;        // Timestamp kết thúc window
  mode: ChartMode;
  metricKey: string;
  timeBlock: string;    // SQLite date_format
  buckets: DownsampledBucket[];
}

export interface HistorySummaryBlock {
  timeBlock: string;
  timestamp: number;
  min: number;
  max: number;
  avg: number;
  count: number;
}

export interface HistorySummaryResult {
  since: number;
  until: number;
  mode: ChartMode;
  metricKey: string;
  blocks: HistorySummaryBlock[];
}

export interface HistoryRecord {
  observationId: string;
  deviceId: string;
  value: string;
  unit: string | null;
  capturedAt: number;   // Unix ms
  sourcePriority: number;
  isManual: boolean;
  resolutionStatus: string;
}

export interface HistoryDetailResult {
  blockTimestamp: number;
  blockEnd: number;
  mode: ChartMode;
  metricKey: string;
  records: HistoryRecord[];
}

export interface UpdateManualEntryResult {
  success: boolean;
  rowsUpdated: number;
}

export interface DeleteManualEntryResult {
  success: boolean;
  rowsUpdated: number;
}

export interface InsertManualEntryResult {
  observationId: string;
  success: boolean;
}

// ═════════════════════════════════════════════════════════════════════════════
// NATIVE MODULE INTERFACE
// ═════════════════════════════════════════════════════════════════════════════

interface VitalsChartModuleInterface {
  // Feature 1: Downsampled Chart Data
  // startUtc/endUtc = UTC milliseconds for the query window
  // deviceId = null → Tab "Tất cả" (CHỈ canonical=1)
  // deviceId = string → Tab "Nguồn Cụ Thể" (lấy đúng device, bỏ canonical)
  getDownsampledChart(params: {
    metricKey: string;
    mode: ChartMode;
    startUtc: number;
    endUtc: number;
    deviceId: string | null;
  }): Promise<DownsampledChartResult>;

  // Feature 2: Dynamic Source List
  // Trả về device_id có dữ liệu trong khoảng thời gian
  // Luôn CHỈ canonical=1
  getActiveSources(params: {
    metricKey: string;
    startUtc: number;
    endUtc: number;
  }): Promise<string[]>;

  // Feature 2b: Dynamic Source List with device info (name)
  getActiveSourcesWithInfo(params: {
    metricKey: string;
    startUtc: number;
    endUtc: number;
  }): Promise<Array<{
    deviceId: string;
    name: string;
    deviceType: string | null;
  }>>;

  // Feature 3a: History Summary (Cấp 1)
  // Trả về summary blocks (giờ/ngày/tháng)
  // Luôn CHỈ canonical=1
  getHistorySummary(params: {
    metricKey: string;
    mode: ChartMode;
    startUtc: number;
    endUtc: number;
  }): Promise<HistorySummaryResult>;

  // Feature 3b: History Detail (Cấp 2 - Drill-down)
  // Trả về raw records trong 1 block
  // Luôn CHỈ canonical=1
  getHistoryDetail(params: {
    metricKey: string;
    blockTimestamp: number;
    mode: ChartMode;
  }): Promise<HistoryDetailResult>;

  // Feature 4: Update Manual Entry
  // Chỉ cho phép update manual entries (device_id = 'MANUAL_ENTRY')
  updateManualEntry(params: {
    observationId: string;
    newValue: string;
    newUnit: string | null;
    newTimestamp: number;
  }): Promise<UpdateManualEntryResult>;

  // Feature 4b: Delete Manual Entry
  deleteManualEntry(observationId: string): Promise<DeleteManualEntryResult>;

  // Feature 5: Insert Manual Entry
  insertManualEntry(params: {
    metricKey: string;
    value: string;
    unit: string | null;
    timestamp: number;
  }): Promise<InsertManualEntryResult>;

  // Debug: In tất cả records trong DB (chỉ log, không trả về data)
  debugPrintAllObservations(): Promise<number>;
}

// ═════════════════════════════════════════════════════════════════════════════
// MODULE ACCESS
// ═════════════════════════════════════════════════════════════════════════════

const NativeVitalsChart: VitalsChartModuleInterface | undefined =
  Platform.OS === 'android' ? NativeModules.VitalsChartModule : undefined;

export const VitalsChartModule: VitalsChartModuleInterface = {
  getDownsampledChart: (params) => {
    if (!NativeVitalsChart) {
      return Promise.reject(new Error('VitalsChartModule is only available on Android'));
    }
    return NativeVitalsChart.getDownsampledChart(params);
  },

  getActiveSources: (params) => {
    if (!NativeVitalsChart) {
      return Promise.reject(new Error('VitalsChartModule is only available on Android'));
    }
    return NativeVitalsChart.getActiveSources(params);
  },

  getActiveSourcesWithInfo: (params) => {
    if (!NativeVitalsChart) {
      return Promise.reject(new Error('VitalsChartModule is only available on Android'));
    }
    return NativeVitalsChart.getActiveSourcesWithInfo(params);
  },

  getHistorySummary: (params) => {
    if (!NativeVitalsChart) {
      return Promise.reject(new Error('VitalsChartModule is only available on Android'));
    }
    return NativeVitalsChart.getHistorySummary(params);
  },

  getHistoryDetail: (params) => {
    if (!NativeVitalsChart) {
      return Promise.reject(new Error('VitalsChartModule is only available on Android'));
    }
    return NativeVitalsChart.getHistoryDetail(params);
  },

  updateManualEntry: (params) => {
    if (!NativeVitalsChart) {
      return Promise.reject(new Error('VitalsChartModule is only available on Android'));
    }
    return NativeVitalsChart.updateManualEntry(params);
  },

  deleteManualEntry: (observationId) => {
    if (!NativeVitalsChart) {
      return Promise.reject(new Error('VitalsChartModule is only available on Android'));
    }
    return NativeVitalsChart.deleteManualEntry(observationId);
  },

  insertManualEntry: (params) => {
    if (!NativeVitalsChart) {
      return Promise.reject(new Error('VitalsChartModule is only available on Android'));
    }
    return NativeVitalsChart.insertManualEntry(params);
  },

  debugPrintAllObservations: () => {
    if (!NativeVitalsChart) {
      return Promise.reject(new Error('VitalsChartModule is only available on Android'));
    }
    return NativeVitalsChart.debugPrintAllObservations();
  },
};
