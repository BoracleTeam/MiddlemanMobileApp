/**
 * Chart Configuration - Cấu hình giao diện cho các chart components
 *
 * File này chỉ chứa cấu hình UI:
 * - chartType: loại chart (bar, area, vital-range, range)
 * - ranges: cấu hình slots, labels, dimensions
 *
 * NOTE: Các giá trị yDomain, goal, baseline, alert được load từ native database.
 * Xem MetricInitConfig.ts cho initial values và MetricConfigService.ts cho runtime.
 */

import type { MetricKey, MetricRange } from "./types";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface RangeChartConfig {
  totalSlots: number;
  slotWidth: number;
  dotSize: number;
  barWidth?: number; // Chỉ dùng cho BarChart
  xTickCount: number;
  yTickCount: number;
  xAxisLabels?: string[];
  tooltipLabels?: string[];
  chartHeight?: number;
}

export interface MetricChartConfig {
  chartType: "bar" | "area" | "vital-range" | "range";
  ranges: Record<MetricRange, RangeChartConfig>;
}

// ─── Helper functions ─────────────────────────────────────────────────────────

export interface BucketDataPoint {
  bucket: string;
  avg: number | null;
  sum: number | null; // Tổng giá trị (dùng cho activity metrics)
  min: number | null;
  max: number | null;
  count?: number;
}

export function fillMissingBuckets<T extends BucketDataPoint>(
  data: T[],
  totalSlots: number,
  range: MetricRange,
): T[] {
  if (!data || data.length === 0) return [];

  const now = new Date();

  let startDate: Date;
  let endDate: Date;
  let slotCount: number;

  switch (range) {
    case "1d":
      startDate = new Date(now);
      startDate.setHours(0, 0, 0, 0);
      endDate = new Date(now);
      endDate.setHours(23, 59, 59, 999);
      slotCount = 48;
      break;
    case "1w": {
      // Tính từ CN của tuần hiện tại
      const dayOfWeek = now.getDay();
      const sunday = new Date(now);
      sunday.setDate(now.getDate() - dayOfWeek);
      sunday.setHours(0, 0, 0, 0);
      startDate = sunday;
      endDate = new Date(sunday);
      endDate.setDate(sunday.getDate() + 6);
      endDate.setHours(23, 59, 59, 999);
      slotCount = 7;
      break;
    }
    case "1m": {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      endDate = new Date(
        now.getFullYear(),
        now.getMonth() + 1,
        0,
        23,
        59,
        59,
        999,
      );
      slotCount = 31;
      break;
    }
    case "1y": {
      startDate = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      endDate = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
      slotCount = 12;
      break;
    }
    default:
      return data;
  }

  const existingBuckets = new Map(data.map((d) => [d.bucket, d]));

  const filledData: T[] = [];

  // YEAR mode: fill by month
  if (range === "1y") {
    for (let month = 0; month < 12; month++) {
      const bucketStr = `${now.getFullYear()}-${String(month + 1).padStart(2, "0")}`;
      const existingData = existingBuckets.get(bucketStr);
      if (existingData) {
        filledData.push(existingData);
      } else {
        filledData.push({
          ...data[0],
          bucket: bucketStr,
          avg: null,
          sum: null,
          min: null,
          max: null,
          count: 0,
        } as T);
      }
    }
    return filledData;
  }

  // 1D mode: fill 48 x 30-minute slots (format: "YYYY-MM-DD HH:MM:00")
  if (range === "1d") {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");
    const datePrefix = `${year}-${month}-${day}`;
    for (let slot = 0; slot < 48; slot++) {
      const hour = Math.floor(slot / 2);
      const min = slot % 2 === 0 ? "00" : "30";
      const bucketStr = `${datePrefix} ${String(hour).padStart(2, "0")}:${min}:00`;
      const existingData = existingBuckets.get(bucketStr);
      if (existingData) {
        filledData.push(existingData);
      } else {
        filledData.push({
          ...data[0],
          bucket: bucketStr,
          avg: null,
          sum: null,
          min: null,
          max: null,
          count: 0,
        } as T);
      }
    }
    return filledData;
  }

  // WEEK/MONTH mode: fill by day
  const currentDate = new Date(startDate);

  while (currentDate <= endDate && filledData.length < slotCount) {
    // Format date in LOCAL time (not UTC)
    const year = currentDate.getFullYear();
    const month = String(currentDate.getMonth() + 1).padStart(2, "0");
    const day = String(currentDate.getDate()).padStart(2, "0");
    const bucketStr = `${year}-${month}-${day}`;
    const existingData = existingBuckets.get(bucketStr);

    if (existingData) {
      filledData.push(existingData);
    } else {
      filledData.push({
        ...data[0],
        bucket: bucketStr,
        avg: null,
        sum: null,
        min: null,
        max: null,
        count: 0,
      } as T);
    }

    currentDate.setDate(currentDate.getDate() + 1);
  }

  return filledData;
}

// ─── Shared i18n constants ───────────────────────────────────────────────────

export const EN_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const VI_MONTHS = [
  "Tháng 1",
  "Tháng 2",
  "Tháng 3",
  "Tháng 4",
  "Tháng 5",
  "Tháng 6",
  "Tháng 7",
  "Tháng 8",
  "Tháng 9",
  "Tháng 10",
  "Tháng 11",
  "Tháng 12",
];

// ─── Default configs ───────────────────────────────────────────────────────────

// 1 ngày = 48 slots (30 phút/slot), hiển thị 8 label (mỗi 3 tiếng)
const DEFAULT_1D: RangeChartConfig = {
  totalSlots: 48,
  slotWidth: 5,
  barWidth: 5,
  dotSize: 4,
  xTickCount: 12,
  yTickCount: 5,
  // tickValues=[0,12,24,36], xTickCount=12 → idx=Math.round(val/47*11): 0→0, 12→3, 24→6, 36→8
  xAxisLabels: ["12AM", "", "", "6AM", "", "", "12PM", "", "6PM", "", "", "12AM"],
  tooltipLabels: [...Array(48).keys()].map((i) => {
    const startHour = Math.floor(i / 2);
    const endHour = Math.floor((i + 1) / 2);
    const startMin = i % 2 === 0 ? "00" : "30";
    const endMin = i % 2 === 0 ? "30" : "00";
    return `${String(startHour).padStart(2, "0")}:${startMin}-${String(endHour).padStart(2, "0")}:${endMin}`;
  }),
  chartHeight: 200,
};

// 1 tuần = 7 slots, hiển thị full 7 label
const DEFAULT_1W: RangeChartConfig = {
  totalSlots: 7,
  slotWidth: 15,
  barWidth: 12,
  dotSize: 6,
  xTickCount: 7,
  yTickCount: 5,
  xAxisLabels: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  tooltipLabels: [], // Sẽ generate từ data thực tế trong component
  chartHeight: 200,
};

// ─── Helper: Generate tooltip labels từ bucket data ───────────────────────────

/**
 * Generate tooltip labels cho 1W từ bucket data (format: DD/MM)
 */
export function generate1WTooltipLabels(buckets: string[]): string[] {
  return buckets.map((bucket) => {
    const date = new Date(bucket);
    const day = String(date.getDate()).padStart(2, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    return `${day}/${month}`;
  });
}

// 1 tháng = 31 slots, hiển thị khoảng 7-8 label (~4-5 ngày mỗi label)
const DEFAULT_1M: RangeChartConfig = {
  totalSlots: 31,
  slotWidth: 4,
  barWidth: 3,
  dotSize: 4,
  xTickCount: 7,
  yTickCount: 5,
  xAxisLabels: [...Array(31).keys()].map((i) => `${i + 1}`),
  tooltipLabels: (() => {
    const now = new Date();
    const monthNum = String(now.getMonth() + 1).padStart(2, "0");
    return [...Array(31).keys()].map(
      (i) => `${(i + 1).toString().padStart(2, "0")}/${monthNum}`,
    );
  })(),
  chartHeight: 180,
};

// 1 năm = 12 slots, hiển thị full 12 label
const DEFAULT_1Y: RangeChartConfig = {
  totalSlots: 12,
  slotWidth: 8,
  barWidth: 6,
  dotSize: 6,
  xTickCount: 12,
  yTickCount: 5,
  xAxisLabels: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
  tooltipLabels: EN_MONTHS,
  chartHeight: 180,
};

// ─── Metric-specific configs ───────────────────────────────────────────────────

export const CHART_CONFIGS: Partial<Record<MetricKey, MetricChartConfig>> = {
  // ── Huyết áp ──────────────────────────────────────────────────────────────
  BLOOD_PRESSURE: {
    chartType: "range",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },

  // ── Body metrics (AreaChart) ───────────────────────────────────────────────
  WEIGHT: {
    chartType: "area",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  HEIGHT: {
    chartType: "area",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  BODY_MASS_INDEX: {
    chartType: "area",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  LEAN_BODY_MASS: {
    chartType: "area",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  BODY_FAT_PERCENTAGE: {
    chartType: "area",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },

  // ── Vitals (HourlyRangeChart) ─────────────────────────────────────────────
  HEART_RATE: {
    chartType: "vital-range",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  RESTING_HEART_RATE: {
    chartType: "vital-range",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  WALKING_HEART_RATE_AVERAGE: {
    chartType: "vital-range",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  SPO2: {
    chartType: "vital-range",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  TEMPERATURE: {
    chartType: "vital-range",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  RESPIRATION_RATE: {
    chartType: "vital-range",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  HEART_RATE_VARIABILITY_SDNN: {
    chartType: "vital-range",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  BLOOD_GLUCOSE: {
    chartType: "vital-range",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },

  // ── Activity (BarChart) ───────────────────────────────────────────────────
  STEP_COUNT: {
    chartType: "bar",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  DISTANCE_WALKING_RUNNING: {
    chartType: "bar",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  DISTANCE_CYCLING: {
    chartType: "bar",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  FLIGHTS_CLIMBED: {
    chartType: "bar",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  EXERCISE_TIME: {
    chartType: "bar",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  ACTIVE_ENERGY_BURNED: {
    chartType: "bar",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  BASAL_ENERGY_BURNED: {
    chartType: "bar",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
  CYCLING_POWER: {
    chartType: "bar",
    ranges: {
      "1d": DEFAULT_1D,
      "1w": DEFAULT_1W,
      "1m": DEFAULT_1M,
      "1y": DEFAULT_1Y,
    },
  },
};

// ─── Helper functions ─────────────────────────────────────────────────────────

export function getRangeConfig(
  metricKey: MetricKey,
  range: MetricRange,
): RangeChartConfig {
  const metricConfig = CHART_CONFIGS[metricKey];
  return metricConfig?.ranges[range] ?? DEFAULT_1D;
}
