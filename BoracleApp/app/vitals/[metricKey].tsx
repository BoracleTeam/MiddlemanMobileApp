/**
 * VitalsScreen — "Cuốn Sổ Tay Sức Khỏe"
 * Philosophy: Health tracking for everyday people. No jargon, just clarity.
 * Features: hero metric summary, sectioned cards, interactive chart,
 * manual entry sheet, swipe-to-delete, color-coded sources.
 */
/* eslint-disable @typescript-eslint/no-unused-vars */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useFocusEffect } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Animated,
    Dimensions,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { AreaChartDataPoint } from "@/components/charts/AreaChart";
import { AreaChart } from "@/components/charts/AreaChart";
import type { BarChartDataPoint } from "@/components/charts/BarChart";
import { BarChart } from "@/components/charts/BarChart";
import type { DualRangeDataPoint } from "@/components/charts/DualRangeChart";
import { DualRangeChart } from "@/components/charts/DualRangeChart";
import type { HourlyRangeDataPoint } from "@/components/charts/HourlyRangeChart";
import { HourlyRangeChart } from "@/components/charts/HourlyRangeChart";
import { HistoryLogCard } from "@/components/HistoryLogCard";
import { RangePicker } from "@/components/RangePicker";
import { useAuth } from "@/contexts/AuthContext";
import type { BoraclePayload } from "@/domains/ble/adapters/GattRegistry";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { type ChartDataPoint } from "@/services/chartService";
import {
    getOrCreateSourceConfig,
    resolveSourceKey,
} from "@/shared/constants/sourceColors";
import { useSyncHub } from "@/shared/context/SyncHubContext";
import { useAppPreferences } from "@/shared/preferences/AppPreferencesContext";
import {
    CHART_CONFIGS,
    EN_MONTHS,
    VI_MONTHS,
    generate1WTooltipLabels,
} from "@/shared/vitals/chartConfig";
import {
    getMetricConfig,
    shouldShowGoalLine
} from "@/shared/vitals/native/MetricConfigService";
import { getInitConfig } from "@/shared/vitals/native/MetricInitConfig";
// SqlitePayloadStore removed - using native module via useHealthData hook
import { AlertThresholdModal } from "./AlertThresholdModal";
import { ExportReportModal } from "./ExportReportModal";
import { GoalModal } from "./GoalModal";
import { ManualEntrySheet } from "./ManualEntrySheet";
import {
    deleteManualEntry,
    insertManualEntry,
    useHealthData,
} from "@/shared/vitals/native/useHealthData";
import type { ChartMode } from "@/shared/vitals/native/VitalsChartModule";
// Storage stub - no native dependencies

export type MetricRange = "1d" | "1w" | "1m" | "1y";
export type MetricKey =
  | "HEART_RATE"
  | "RESTING_HEART_RATE"
  | "WALKING_HEART_RATE_AVERAGE"
  | "BLOOD_PRESSURE"
  | "SPO2"
  | "TEMPERATURE"
  | "STEP_COUNT"
  | "ACTIVE_ENERGY_BURNED"
  | "WEIGHT"
  | "HEIGHT"
  | "RESPIRATION_RATE"
  | "HEART_RATE_VARIABILITY_SDNN"
  | "BLOOD_GLUCOSE"
  | "BODY_FAT_PERCENTAGE"
  | "BODY_MASS_INDEX"
  | "LEAN_BODY_MASS"
  | "DISTANCE_WALKING_RUNNING"
  | "DISTANCE_CYCLING"
  | "FLIGHTS_CLIMBED"
  | "BASAL_ENERGY_BURNED"
  | "EXERCISE_TIME"
  | "CYCLING_POWER";

type SeriesPoint = {
  ts: number;
  value: number;
  label: string;
  source: string;
  sourceKey: string;
  unit: string;
  secondary?: string | number;
  note?: string;
  dbId?: number | string;
  idempotencyKey?: string;
  // Range bar data (for bucket aggregations: 1w / 1m / 3m / 6m / 1y)
  min?: number;
  max?: number;
  count?: number;
  topSource?: string;
  isRangeBar?: boolean;
};

// ─── Source Color Palette ──────────────────────────────────────────────────────

// Source colors are now centralized in @/shared/constants/sourceColors
// ─── Metric Config ────────────────────────────────────────────────────────────

type MetricConfig = {
  key: MetricKey;
  labelVi: string;
  labelEn: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  accent: string;
  accentLight: string;
  unitVi: string;
  unitEn: string;
  sectionKey: string;
  hasSecondary?: boolean;
  primaryLabelVi?: string;
  primaryLabelEn?: string;
  secondaryLabelVi?: string;
  secondaryLabelEn?: string;
  secondaryPlaceholder?: string;
  range?: [number, number];
  hero?: boolean;
  alertType?: "threshold" | "goal" | "none";
};

const METRICS: MetricConfig[] = [
  {
    key: "HEART_RATE",
    labelVi: "Nhịp tim",
    labelEn: "Heart Rate",
    icon: "favorite",
    accent: "#ef4444",
    accentLight: "#fff1f2",
    unitVi: "bpm",
    unitEn: "bpm",
    sectionKey: "cardio",
    hero: true,
    range: [40, 200],
    primaryLabelVi: "Nhịp tim",
    primaryLabelEn: "Heart Rate",
    alertType: "threshold",
  },
  {
    key: "RESTING_HEART_RATE",
    labelVi: "Nhịp tim nghỉ",
    labelEn: "Resting Heart Rate",
    icon: "hotel",
    accent: "#fb7185",
    accentLight: "#fff1f2",
    unitVi: "bpm",
    unitEn: "bpm",
    sectionKey: "cardio",
    range: [35, 140],
    primaryLabelVi: "Nhịp tim nghỉ",
    primaryLabelEn: "Resting Heart Rate",
    alertType: "none",
  },
  {
    key: "WALKING_HEART_RATE_AVERAGE",
    labelVi: "Nhịp tim khi đi bộ",
    labelEn: "Walking Heart Rate",
    icon: "directions-walk",
    accent: "#f43f5e",
    accentLight: "#fff1f2",
    unitVi: "bpm",
    unitEn: "bpm",
    sectionKey: "cardio",
    range: [50, 190],
    primaryLabelVi: "Nhịp tim khi đi bộ",
    primaryLabelEn: "Walking Heart Rate",
    alertType: "none",
  },
  {
    key: "BLOOD_PRESSURE",
    labelVi: "Huyết áp",
    labelEn: "Blood Pressure",
    icon: "monitor-heart",
    accent: "#f97316",
    accentLight: "#fff7ed",
    unitVi: "mmHg",
    unitEn: "mmHg",
    sectionKey: "cardio",
    hero: true,
    hasSecondary: true,
    primaryLabelVi: "Tâm thu",
    primaryLabelEn: "Systolic",
    secondaryLabelVi: "Tâm trương",
    secondaryLabelEn: "Diastolic",
    secondaryPlaceholder: "80",
    range: [70, 220],
    alertType: "threshold",
  },
  {
    key: "SPO2",
    labelVi: "Oxy trong máu",
    labelEn: "Blood Oxygen",
    icon: "air",
    accent: "#0ea5e9",
    accentLight: "#f0f9ff",
    unitVi: "%",
    unitEn: "%",
    sectionKey: "cardio",
    hero: true,
    range: [70, 100],
    primaryLabelVi: "Oxy trong máu",
    primaryLabelEn: "Blood Oxygen",
    alertType: "threshold",
  },
  {
    key: "WEIGHT",
    labelVi: "Cân nặng",
    labelEn: "Weight",
    icon: "fitness-center",
    accent: "#84cc16",
    accentLight: "#f7fee7",
    unitVi: "kg",
    unitEn: "kg",
    sectionKey: "body",
    hero: true,
    range: [30, 200],
    primaryLabelVi: "Cân nặng",
    primaryLabelEn: "Weight",
    alertType: "none",
  },
  {
    key: "HEIGHT",
    labelVi: "Chiều cao",
    labelEn: "Height",
    icon: "height",
    accent: "#22c55e",
    accentLight: "#f0fdf4",
    unitVi: "cm",
    unitEn: "cm",
    sectionKey: "body",
    primaryLabelVi: "Chiều cao",
    primaryLabelEn: "Height",
    alertType: "none",
  },
  {
    key: "BODY_MASS_INDEX",
    labelVi: "BMI",
    labelEn: "BMI",
    icon: "straighten",
    accent: "#64748b",
    accentLight: "#f8fafc",
    unitVi: "kg/m²",
    unitEn: "kg/m²",
    sectionKey: "body",
    range: [10, 60],
    primaryLabelVi: "BMI",
    primaryLabelEn: "BMI",
    alertType: "none",
  },
  {
    key: "LEAN_BODY_MASS",
    labelVi: "Khối lượng nạc",
    labelEn: "Lean Body Mass",
    icon: "accessibility-new",
    accent: "#16a34a",
    accentLight: "#f0fdf4",
    unitVi: "kg",
    unitEn: "kg",
    sectionKey: "body",
    range: [20, 120],
    primaryLabelVi: "Khối lượng nạc",
    primaryLabelEn: "Lean Body Mass",
    alertType: "none",
  },
  {
    key: "BODY_FAT_PERCENTAGE",
    labelVi: "Mỡ cơ thể",
    labelEn: "Body Fat",
    icon: "percent",
    accent: "#f59e0b",
    accentLight: "#fffbeb",
    unitVi: "%",
    unitEn: "%",
    sectionKey: "body",
    primaryLabelVi: "Mỡ cơ thể",
    primaryLabelEn: "Body Fat",
    alertType: "none",
  },
  {
    key: "STEP_COUNT",
    labelVi: "Số bước chân",
    labelEn: "Steps",
    icon: "directions-walk",
    accent: "#14b8a6",
    accentLight: "#f0fdfa",
    unitVi: "steps",
    unitEn: "steps",
    sectionKey: "activity",
    hero: true,
    primaryLabelVi: "Số bước chân",
    primaryLabelEn: "Steps",
    alertType: "goal",
  },
  {
    key: "DISTANCE_WALKING_RUNNING",
    labelVi: "Quãng đường đi/chạy",
    labelEn: "Walking/Running Distance",
    icon: "route",
    accent: "#0d9488",
    accentLight: "#f0fdfa",
    unitVi: "m",
    unitEn: "m",
    sectionKey: "activity",
    primaryLabelVi: "Quãng đường",
    primaryLabelEn: "Distance",
    alertType: "goal",
  },
  {
    key: "DISTANCE_CYCLING",
    labelVi: "Quãng đường đạp xe",
    labelEn: "Cycling Distance",
    icon: "directions-bike",
    accent: "#0284c7",
    accentLight: "#f0f9ff",
    unitVi: "m",
    unitEn: "m",
    sectionKey: "activity",
    primaryLabelVi: "Quãng đường đạp xe",
    primaryLabelEn: "Cycling Distance",
    alertType: "goal",
  },
  {
    key: "CYCLING_POWER",
    labelVi: "Công suất đạp xe",
    labelEn: "Cycling Power",
    icon: "speed",
    accent: "#2563eb",
    accentLight: "#eff6ff",
    unitVi: "W",
    unitEn: "W",
    sectionKey: "activity",
    range: [0, 1500],
    primaryLabelVi: "Công suất đạp xe",
    primaryLabelEn: "Cycling Power",
    alertType: "goal",
  },
  {
    key: "FLIGHTS_CLIMBED",
    labelVi: "Số tầng đã leo",
    labelEn: "Flights Climbed",
    icon: "stairs",
    accent: "#7c3aed",
    accentLight: "#f5f3ff",
    unitVi: "flights",
    unitEn: "flights",
    sectionKey: "activity",
    primaryLabelVi: "Số tầng đã leo",
    primaryLabelEn: "Flights Climbed",
    alertType: "goal",
  },
  {
    key: "TEMPERATURE",
    labelVi: "Nhiệt độ",
    labelEn: "Temperature",
    icon: "device-thermostat",
    accent: "#f59e0b",
    accentLight: "#fffbeb",
    unitVi: "°C",
    unitEn: "°C",
    sectionKey: "extra",
    range: [34, 42],
    primaryLabelVi: "Nhiệt độ",
    primaryLabelEn: "Temperature",
    alertType: "threshold",
  },
  {
    key: "RESPIRATION_RATE",
    labelVi: "Nhịp thở",
    labelEn: "Breathing Rate",
    icon: "waves",
    accent: "#06b6d4",
    accentLight: "#ecfeff",
    unitVi: "breaths/min",
    unitEn: "breaths/min",
    sectionKey: "extra",
    primaryLabelVi: "Nhịp thở",
    primaryLabelEn: "Breathing Rate",
    alertType: "threshold",
  },
  {
    key: "HEART_RATE_VARIABILITY_SDNN",
    labelVi: "Độ đều nhịp tim",
    labelEn: "Heart Rhythm",
    icon: "show-chart",
    accent: "#a855f7",
    accentLight: "#faf5ff",
    unitVi: "ms",
    unitEn: "ms",
    sectionKey: "extra",
    range: [10, 150],
    primaryLabelVi: "Độ đều nhịp tim",
    primaryLabelEn: "Heart Rhythm",
    alertType: "threshold",
  },
  {
    key: "ACTIVE_ENERGY_BURNED",
    labelVi: "Năng lượng đốt",
    labelEn: "Calories",
    icon: "local-fire-department",
    accent: "#ef4444",
    accentLight: "#fef2f2",
    unitVi: "kcal",
    unitEn: "kcal",
    sectionKey: "activity",
    primaryLabelVi: "Năng lượng đốt",
    primaryLabelEn: "Calories",
    alertType: "goal",
  },
  {
    key: "BASAL_ENERGY_BURNED",
    labelVi: "Năng lượng nền",
    labelEn: "Resting Calories",
    icon: "bedtime",
    accent: "#f97316",
    accentLight: "#fff7ed",
    unitVi: "kcal",
    unitEn: "kcal",
    sectionKey: "activity",
    primaryLabelVi: "Năng lượng nền",
    primaryLabelEn: "Resting Calories",
    alertType: "none",
  },
  {
    key: "EXERCISE_TIME",
    labelVi: "Thời gian vận động",
    labelEn: "Exercise Time",
    icon: "timer",
    accent: "#22c55e",
    accentLight: "#f0fdf4",
    unitVi: "min",
    unitEn: "min",
    sectionKey: "activity",
    primaryLabelVi: "Thời gian vận động",
    primaryLabelEn: "Exercise Time",
    alertType: "goal",
  },
  {
    key: "BLOOD_GLUCOSE",
    labelVi: "Đường huyết",
    labelEn: "Blood Sugar",
    icon: "bloodtype",
    accent: "#ec4899",
    accentLight: "#fdf2f8",
    unitVi: "mg/dL",
    unitEn: "mg/dL",
    sectionKey: "extra",
    primaryLabelVi: "Đường huyết",
    primaryLabelEn: "Blood Sugar",
    alertType: "threshold",
  },
];

const SECTIONS: {
  key: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  labelVi: string;
  labelEn: string;
}[] = [
  { key: "cardio", icon: "favorite", labelVi: "Tim mạch", labelEn: "Heart" },
  {
    key: "body",
    icon: "accessibility-new",
    labelVi: "Thể chất",
    labelEn: "Body",
  },
  {
    key: "activity",
    icon: "directions-run",
    labelVi: "Vận động",
    labelEn: "Activity",
  },
  { key: "extra", icon: "more-horiz", labelVi: "Khác", labelEn: "More" },
];

const RANGE_OPTIONS: MetricRange[] = ["1d", "1w", "1m", "1y"];
const RANGE_LABELS_VI: Record<MetricRange, string> = {
  "1d": "Hôm nay",
  "1w": "Tuần",
  "1m": "Tháng",
  "1y": "Năm",
};
const RANGE_LABELS_EN: Record<MetricRange, string> = {
  "1d": "Today",
  "1w": "Week",
  "1m": "Month",
  "1y": "Year",
};

// ─── Chart Type Helpers ───────────────────────────────────────────────────────

/** Blood pressure → DualRangeChart */
const BLOOD_PRESSURE_METRICS = new Set(["BLOOD_PRESSURE"] as const);

/** Body composition metrics — default to weekly range (no day-view) */
const BODY_METRICS = new Set([
  "WEIGHT",
  "HEIGHT",
  "BODY_MASS_INDEX",
  "LEAN_BODY_MASS",
  "BODY_FAT_PERCENTAGE",
] as const);

/** Returns true if metric should default to weekly view instead of daily */
function isBodyMetric(key: MetricKey): boolean {
  return (BODY_METRICS as ReadonlySet<string>).has(key);
}

/** Continuous vitals → HourlyRangeChart */
const VITAL_METRICS = new Set([
  "HEART_RATE",
  "RESTING_HEART_RATE",
  "WALKING_HEART_RATE_AVERAGE",
  "SPO2",
  "TEMPERATURE",
  "RESPIRATION_RATE",
  "HEART_RATE_VARIABILITY_SDNN",
  "BLOOD_GLUCOSE",
] as const);

/** Activity metrics → BarChart */
const ACTIVITY_METRICS = new Set([
  "STEP_COUNT",
  "ACTIVE_ENERGY_BURNED",
  "DISTANCE_WALKING_RUNNING",
  "DISTANCE_CYCLING",
  "FLIGHTS_CLIMBED",
  "EXERCISE_TIME",
  "BASAL_ENERGY_BURNED",
  "CYCLING_POWER",
] as const);

type ChartStyle = "bar" | "area" | "range" | "vital" | "vital-range";

/**
 * Determines which chart component to use:
 * - BLOOD_PRESSURE_* → DualRangeChart (range)
 * - BODY_* (weight, height, BMI) → AreaChart (area)
 * - VITAL_* (HR, SpO2, temp...) → HourlyRangeChart (vital-range)
 * - ACTIVITY_* (steps, calories...) → BarChart (bar)
 */
function chartStyleFor(key: MetricKey, range: MetricRange): ChartStyle {
  if ((BLOOD_PRESSURE_METRICS as ReadonlySet<string>).has(key)) return "range";
  if ((BODY_METRICS as ReadonlySet<string>).has(key)) return "area";
  if ((VITAL_METRICS as ReadonlySet<string>).has(key)) return "vital-range";
  return "bar";
}

/** Returns the range options available for a given metric. Body metrics hide Today. */
function rangeOptionsForMetric(key: MetricKey): MetricRange[] {
  const all: MetricRange[] = ["1d", "1w", "1m", "1y"];
  if ((BODY_METRICS as ReadonlySet<string>).has(key))
    return all.filter((r) => r !== "1d");
  if ((ACTIVITY_METRICS as ReadonlySet<string>).has(key))
    return all.filter((r) => r !== "1d");
  return all;
}

// ─── Safe Zone definitions (healthy ranges per metric) ───────────────────────

type SafeZone = { label: string; lo: number; hi: number; color: string };

const SAFE_ZONES: Partial<Record<MetricKey, SafeZone[]>> = {
  HEART_RATE: [
    { label: "Bình thường", lo: 60, hi: 100, color: "rgba(16,185,129,0.12)" },
    { label: "Cao", lo: 100, hi: 150, color: "rgba(251,191,36,0.10)" },
  ],
  RESTING_HEART_RATE: [
    { label: "Bình thường", lo: 40, hi: 80, color: "rgba(16,185,129,0.12)" },
  ],
  SPO2: [
    { label: "Bình thường", lo: 95, hi: 100, color: "rgba(16,185,129,0.12)" },
    { label: "Thấp", lo: 90, hi: 95, color: "rgba(251,191,36,0.10)" },
  ],
  TEMPERATURE: [
    {
      label: "Bình thường",
      lo: 36.1,
      hi: 37.2,
      color: "rgba(16,185,129,0.12)",
    },
    { label: "Sốt nhẹ", lo: 37.2, hi: 38.0, color: "rgba(251,191,36,0.10)" },
    { label: "Sốt cao", lo: 38.0, hi: 42, color: "rgba(239,68,68,0.10)" },
  ],
  RESPIRATION_RATE: [
    { label: "Bình thường", lo: 12, hi: 20, color: "rgba(16,185,129,0.12)" },
  ],
  BLOOD_GLUCOSE: [
    { label: "Bình thường", lo: 70, hi: 100, color: "rgba(16,185,129,0.12)" },
    { label: "Cao", lo: 100, hi: 126, color: "rgba(251,191,36,0.10)" },
  ],
  STEP_COUNT: [
    { label: "Mục tiêu", lo: 8000, hi: 12000, color: "rgba(16,185,129,0.12)" },
  ],
  BLOOD_PRESSURE: [
    { label: "Bình thường", lo: 90, hi: 120, color: "rgba(16,185,129,0.12)" },
    { label: "Cao", lo: 120, hi: 140, color: "rgba(251,191,36,0.10)" },
    { label: "Nguy hiểm", lo: 140, hi: 220, color: "rgba(239,68,68,0.10)" },
  ],
};

// ─── Goal Lines per metric ────────────────────────────────────────────────────

const GOAL_LINES: Partial<Record<MetricKey, number>> = {
  STEP_COUNT: 10000,
  ACTIVE_ENERGY_BURNED: 500,
  FLIGHTS_CLIMBED: 10,
  EXERCISE_TIME: 30,
  SPO2: 95,
};

// ─── Goal preset chips per metric (shown in GoalModal) ───────────────────────

const GOAL_PRESETS: Partial<Record<MetricKey, number[]>> = {
  STEP_COUNT:               [3000, 5000, 8000, 10000],
  DISTANCE_WALKING_RUNNING: [2000, 5000, 8000, 10000],
  DISTANCE_CYCLING:         [5000, 10000, 20000, 50000],
  FLIGHTS_CLIMBED:          [5, 10, 15, 20],
  ACTIVE_ENERGY_BURNED:     [200, 300, 500, 700],
  EXERCISE_TIME:            [15, 20, 30, 60],
};

// ─── Chart Component Data Adapters ────────────────────────────────────────────

/**
 * Convert ChartDataPoint[] to BarChartDataPoint[] for BarChart component
 */
function adaptToBarChartData(
  points: ChartDataPoint[],
  range: MetricRange,
): BarChartDataPoint[] {
  return points.map((pt, index) => {
    const isNull = pt.gap || pt.avg == null;
    return {
      hourSlot: index,
      value: isNull ? null : Math.round(pt.avg!),
      measurementCount: pt.count,
    };
  });
}

/**
 * Convert ChartDataPoint[] to AreaChartDataPoint[] for AreaChart component
 */
function adaptToAreaChartData(
  points: ChartDataPoint[],
  range: MetricRange,
): AreaChartDataPoint[] {
  return points.map((pt, index) => {
    const isNull = pt.gap || pt.avg == null;
    return {
      hourSlot: index,
      value: isNull ? null : pt.avg!,
      measurementCount: pt.count,
    };
  });
}

/**
 * Convert ChartDataPoint[] to HourlyRangeDataPoint[] for HourlyRangeChart component
 * For continuous metrics showing MIN/MAX range
 */
function adaptToHourlyRangeData(
  points: ChartDataPoint[],
  range: MetricRange,
  config: MetricConfig,
): HourlyRangeDataPoint[] {
  return points.map((pt, index) => {
    const isNull =
      pt.gap || (pt.avg == null && pt.min == null && pt.max == null);
    return {
      hourSlot: index,
      min: isNull ? null : (pt.min ?? pt.avg ?? 0),
      max: isNull ? null : (pt.max ?? pt.avg ?? 0),
      measurementCount: pt.count,
    };
  });
}

/**
 * Convert ChartDataPoint[] to DualRangeDataPoint[] for DualRangeChart component
 * For blood pressure metrics showing systolic/diastolic
 */
function adaptToDualRangeData(
  points: ChartDataPoint[],
  range: MetricRange,
  config: MetricConfig,
): DualRangeDataPoint[] {
  return points.map((pt, index) => {
    const isNull = pt.gap || pt.avg == null;
    // Use avg as both systolic and diastolic if no secondary data
    const systolic = pt.secondary_avg ?? pt.avg;
    const diastolic = pt.avg;
    return {
      hourSlot: index,
      systolicMin: isNull ? null : (pt.min ?? systolic ?? 0),
      systolicMax: isNull ? null : (pt.max ?? systolic ?? 0),
      diastolicMin: isNull ? null : (pt.min ?? diastolic ?? 0),
      diastolicMax: isNull ? null : (pt.max ?? diastolic ?? 0),
      measurementCount: pt.count,
    };
  });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function startForRange(range: MetricRange): number | undefined {
  const now = Date.now();
  const d = 86400000;
  switch (range) {
    case "1d":
      return now - d;
    case "1w":
      return now - 7 * d;
    case "1m":
      return now - 30 * d;
    case "1y":
      return now - 365 * d;
  }
}

function windowForRange(
  range: MetricRange,
  offset: number,
): { since: number; until: number } {
  const now = new Date();
  const d = 86400000;
  if (range === "1d") {
    const day = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + offset,
    );
    // until = cuối ngày (23:59:59.999)
    return { since: day.getTime(), until: day.getTime() + d - 1 };
  }
  if (range === "1w") {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const start = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate() - day.getDay() + offset * 7,
    );
    const end = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() + 7,
    );
    return { since: start.getTime(), until: end.getTime() - 1 };
  }
  if (range === "1m") {
    // offset=0 → previous month; offset=-1 → 2 months ago; offset=1 → current month
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
    return { since: start.getTime(), until: end.getTime() - 1 };
  }
  if (range === "1y") {
    const start = new Date(now.getFullYear() + offset, 0, 1);
    const end = new Date(now.getFullYear() + offset + 1, 0, 1);
    return { since: start.getTime(), until: end.getTime() - 1 };
  }
  const since = startForRange(range) ?? 0;
  return { since, until: Date.now() };
}

function getMetricValue(metric: MetricKey, payload: BoraclePayload) {
  const val = payload.payload?.value;
  if (metric === "BLOOD_PRESSURE") {
    const sec = payload.payload?.secondary_values as
      | Record<string, unknown>
      | undefined;
    const sys =
      typeof sec?.systolic_mmHg === "number" ? sec.systolic_mmHg : null;
    const dia =
      typeof sec?.diastolic_mmHg === "number" ? sec.diastolic_mmHg : null;
    return {
      value: typeof val === "number" ? val : null,
      secondary:
        sys != null && dia != null
          ? `${Math.round(sys)}/${Math.round(dia)}`
          : null,
    };
  }
  if (metric === "HEIGHT" && typeof val === "number") {
    return { value: val > 3 ? val : val * 100, secondary: null };
  }
  if (
    (metric === "DISTANCE_WALKING_RUNNING" || metric === "DISTANCE_CYCLING") &&
    typeof val === "number"
  ) {
    return {
      value: val >= 1000 ? val / 1000 : val,
      secondary: val >= 1000 ? "km" : null,
    };
  }
  return { value: typeof val === "number" ? val : null, secondary: null };
}

function formatValue(
  metric: MetricKey,
  value: number,
  secondary: string | null,
  config: MetricConfig,
  lang: "vi" | "en",
) {
  if (metric === "BLOOD_PRESSURE")
    return secondary ? `${secondary} mmHg` : `${value} mmHg`;
  const frac =
    [
      "TEMPERATURE",
      "WEIGHT",
      "BLOOD_GLUCOSE",
      "BODY_MASS_INDEX",
      "LEAN_BODY_MASS",
    ].includes(metric) || secondary === "km"
      ? 1
      : 0;
  const unit =
    secondary === "km" ? "km" : lang === "vi" ? config.unitVi : config.unitEn;
  return `${value.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", { minimumFractionDigits: frac, maximumFractionDigits: frac })}${unit ? ` ${unit}` : ""}`;
}

function formatDate(ts: number, lang: "vi" | "en") {
  return new Date(ts).toLocaleDateString(lang === "vi" ? "vi-VN" : "en-US", {
    day: "2-digit",
    month: "short",
    year: "2-digit",
  });
}

function formatAgo(ts: number | null, lang: "vi" | "en") {
  if (!ts) return "—";
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return lang === "vi" ? "vừa cập nhật" : "just now";
  if (s < 3600)
    return lang === "vi"
      ? `${Math.floor(s / 60)}p trước`
      : `${Math.floor(s / 60)}m ago`;
  if (s < 86400)
    return lang === "vi"
      ? `${Math.floor(s / 3600)}g trước`
      : `${Math.floor(s / 3600)}h ago`;
  return lang === "vi"
    ? `${Math.floor(s / 86400)}ngày trước`
    : `${Math.floor(s / 86400)}d ago`;
}

// ─── Notebook Metric Row ─────────────────────────────────────────────────────

function MetricNotebookRow({
  config,
  payload,
  lang,
  onPress,
}: {
  config: MetricConfig;
  payload: BoraclePayload | null;
  lang: "vi" | "en";
  onPress: () => void;
}) {
  const isDark = useColorScheme() === "dark";
  const extracted = payload ? getMetricValue(config.key, payload) : null;
  const hasData = extracted?.value != null;
  const srcInfo = payload
    ? getOrCreateSourceConfig(resolveSourceKey(payload))
    : null;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.metricRow,
        {
          backgroundColor: isDark ? "#111827" : "#ffffff",
          borderColor: isDark ? "#1f2937" : "#eef2f7",
        },
        pressed && { opacity: 0.88, transform: [{ scale: 0.99 }] },
      ]}
    >
      <View
        style={[styles.metricIcon, { backgroundColor: config.accentLight }]}
      >
        <MaterialIcons name={config.icon} size={22} color={config.accent} />
      </View>
      <View style={styles.metricMain}>
        <View style={styles.metricTopLine}>
          <Text
            style={[
              styles.metricLabel,
              { color: isDark ? "#f8fafc" : "#0f172a" },
            ]}
          >
            {lang === "vi" ? config.labelVi : config.labelEn}
          </Text>
          <Text
            style={[
              styles.metricValue,
              { color: hasData ? config.accent : "#94a3af" },
            ]}
          >
            {hasData
              ? formatValue(
                  config.key,
                  extracted!.value!,
                  extracted!.secondary,
                  config,
                  lang,
                )
              : lang === "vi"
                ? "Chưa có"
                : "No data"}
          </Text>
        </View>
        <View style={styles.metricNoteLine}>
          <Text style={styles.metricNote}>
            {payload
              ? `${lang === "vi" ? "Cập nhật" : "Updated"} ${formatAgo(payload.timestamp, lang)}`
              : lang === "vi"
                ? "Bấm vào để xem hoặc nhập số mới"
                : "Tap to view or add a number"}
          </Text>
          {srcInfo && (
            <View
              style={[
                styles.sourceTinyBadge,
                { backgroundColor: srcInfo.bgColor },
              ]}
            >
              <View
                style={[styles.srcDotSm, { backgroundColor: srcInfo.color }]}
              />
              <Text style={[styles.sourceTinyText, { color: srcInfo.color }]}>
                {lang === "vi" ? srcInfo.labelVi : srcInfo.labelEn}
              </Text>
            </View>
          )}
        </View>
      </View>
      <MaterialIcons
        name="chevron-right"
        size={20}
        color={isDark ? "#334155" : "#cbd5e1"}
      />
    </Pressable>
  );
}

// ─── Source Filter (Clickable) ─────────────────────────────────────────────────

function getLocalizedSourceName(
  deviceId: string,
  deviceType: string | null,
  fallback: string,
  lang: "vi" | "en"
): string {
  const id = deviceId.toUpperCase();
  const type = deviceType?.toUpperCase();
  if (id === "MANUAL_ENTRY" || id === "VIRTUAL_MANUAL" || type === "MANUAL") {
    return lang === "vi" ? "Nhập tay" : "Manual Entry";
  }
  if (id === "VIRTUAL_HEALTH_CONNECT" || type === "HEALTH_CONNECT") {
    return "Health Connect";
  }
  if (id === "VIRTUAL_HEALTH_KIT" || type === "HEALTH_KIT") {
    return "Apple Health";
  }
  return fallback || deviceId;
}

function SourceFilterChips({
  sourcesWithInfo,
  selectedFilter,
  onFilterChange,
  lang,
  includeAll = true,
}: {
  sourcesWithInfo: {
    deviceId: string;
    name: string;
    deviceType: string | null;
  }[];
  selectedFilter: string;
  onFilterChange: (filter: string) => void;
  lang: "vi" | "en";
  includeAll?: boolean;
}) {
  const isDark = useColorScheme() === "dark";
  if (sourcesWithInfo.length === 0) return null;

  // Build filter list: ALL + sources from database
  const filters = includeAll
    ? [
        {
          deviceId: "ALL",
          name: lang === "vi" ? "Tất cả" : "All",
          deviceType: null,
        },
        ...sourcesWithInfo,
      ]
    : sourcesWithInfo;

  return (
    <View style={styles.sourceFilterWrap}>
      <Text
        style={[
          styles.sourceFilterLabel,
          { color: isDark ? "#64748b" : "#64748b" },
        ]}
      >
        {lang === "vi" ? "Lọc theo thiết bị:" : "Filter by device:"}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.sourceFilterRow}
      >
        {filters.map((filter) => {
          const isSelected = filter.deviceId === selectedFilter;
          const src =
            filter.deviceId !== "ALL"
              ? getOrCreateSourceConfig(filter.deviceId)
              : null;
          const displayName =
            filter.deviceId === "ALL"
              ? lang === "vi"
                ? "Tất cả"
                : "All"
              : getLocalizedSourceName(filter.deviceId, filter.deviceType, filter.name, lang);
          return (
            <Pressable
              key={filter.deviceId}
              onPress={() => onFilterChange(filter.deviceId)}
              style={[
                styles.sourceFilterChip,
                {
                  backgroundColor: isSelected
                    ? (isDark ? "#3b82f6" : "#2563eb")
                    : isDark
                      ? "#1e293b"
                      : "#f1f5f9",
                  borderColor: isSelected
                    ? (isDark ? "#3b82f6" : "#2563eb")
                    : isDark
                      ? "#334155"
                      : "#e2e8f0",
                },
              ]}
            >
              {src && (
                <View
                  style={[
                    styles.srcDotSm,
                    { backgroundColor: src.color, marginRight: 6 },
                  ]}
                />
              )}
              <Text
                style={[
                  styles.sourceFilterText,
                  {
                    color: isSelected
                      ? "#ffffff"
                      : isDark
                        ? "#94a3b8"
                        : "#64748b",
                  },
                ]}
              >
                {displayName}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

// ─── Period Navigator ─────────────────────────────────────────────────────────

function PeriodNav({
  range,
  offset,
  lang,
  onPrev,
  onNext,
  accent,
}: {
  range: MetricRange;
  offset: number;
  lang: "vi" | "en";
  onPrev: () => void;
  onNext: () => void;
  accent: string;
}) {
  const isDark = useColorScheme() === "dark";
  const label = useMemo(() => {
    const now = new Date();
    if (range === "1d") {
      const d = new Date(now.getTime() + offset * 86400000);
      const today = new Date().toDateString() === d.toDateString();
      return today
        ? lang === "vi"
          ? "Hôm nay"
          : "Today"
        : formatDate(d.getTime(), lang);
    }
    if (range === "1w") {
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const start = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() - today.getDay() + offset * 7,
      );
      const endInclusive = new Date(
        start.getFullYear(),
        start.getMonth(),
        start.getDate() + 6,
      );
      return `${formatDate(start.getTime(), lang)} – ${formatDate(endInclusive.getTime(), lang)}`;
    }
    if (range === "1m") {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      return d.toLocaleDateString(lang === "vi" ? "vi-VN" : "en-US", {
        month: "long",
        year: "numeric",
      });
    }
    if (range === "1y") {
      const d = new Date(now.getFullYear() + offset, 0, 1);
      return d.toLocaleDateString(lang === "vi" ? "vi-VN" : "en-US", {
        year: "numeric",
      });
    }
    return "";
  }, [range, offset, lang]);

  return (
    <View
      style={[
        styles.periodNav,
        { borderBottomColor: isDark ? "#1e293b" : "#f1f5f9" },
      ]}
    >
      <Pressable
        style={[
          styles.periodBtn,
          { backgroundColor: isDark ? "#1e293b" : "#f1f5f9" },
        ]}
        onPress={onPrev}
      >
        <MaterialIcons
          name="chevron-left"
          size={20}
          color={isDark ? "#94a3b8" : "#475569"}
        />
      </Pressable>
      <View style={styles.periodLabel}>
        <Text
          style={[styles.periodText, { color: isDark ? "#e2e8f0" : "#1e293b" }]}
        >
          {label}
        </Text>
      </View>
      <Pressable
        style={[
          styles.periodBtn,
          { backgroundColor: offset === 0 ? "transparent" : `${accent}18` },
          offset === 0 && {
            borderWidth: 1,
            borderColor: isDark ? "#1e293b" : "#e2e8f0",
          },
        ]}
        onPress={onNext}
        disabled={offset === 0}
      >
        <MaterialIcons
          name="chevron-right"
          size={20}
          color={offset === 0 ? (isDark ? "#334155" : "#e2e8f0") : accent}
        />
      </Pressable>
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

const { width: SCREEN_W } = Dimensions.get("window");

export default function VitalsScreen() {
  const { language } = useAppPreferences();
  useAuth(); // Keep auth context alive
  const { networkStatus, forceSync } = useSyncHub();
  const params = useLocalSearchParams<{ metricKey?: string }>();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const lang: "vi" | "en" = language === "vi" ? "vi" : "en";
  const insets = useSafeAreaInsets();

  const engine = null;
  const routeMetricKey =
    typeof params.metricKey === "string" ? params.metricKey : "HEART_RATE";
  const selectedKey = METRICS.some((m) => m.key === routeMetricKey)
    ? (routeMetricKey as MetricKey)
    : "HEART_RATE";

  const [range, setRange] = useState<MetricRange>(
    (ACTIVITY_METRICS as ReadonlySet<string>).has(selectedKey) ? "1w" : "1d"
  );
  const [periodOffset, setPeriodOffset] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [showAlertConfig, setShowAlertConfig] = useState(false);
  const [editingPoint, setEditingPoint] = useState<SeriesPoint | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<SeriesPoint | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string>("ALL");
  const [showExportModal, setShowExportModal] = useState(false);
  // View mode: 'ALL' = combined view, 'BY_SOURCE' = per-source separate view
  const [viewMode, setViewMode] = useState<"ALL" | "BY_SOURCE">("ALL");

  // Reset range when switching to a different metric
  // Body metrics (weight, height...) should default to weekly view, not daily
  useEffect(() => {
    if (isBodyMetric(selectedKey)) {
      setRange("1w");
      setPeriodOffset(0);
    }
  }, [selectedKey]);

  // Fade animation for range/filter transitions
  const chartFadeAnim = useRef(new Animated.Value(1)).current;
  const prevChartDepsRef = useRef({ range, sourceFilter });
  useEffect(() => {
    const prev = prevChartDepsRef.current;
    if (prev.range !== range || prev.sourceFilter !== sourceFilter) {
      prevChartDepsRef.current = { range, sourceFilter };
      chartFadeAnim.setValue(0.3);
      Animated.timing(chartFadeAnim, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }).start();
    }
  }, [range, sourceFilter, chartFadeAnim]);

  // Convert MetricRange → ChartMode for native module
  const chartMode: ChartMode = (() => {
    if (range === "1d") return "DAY";
    if (range === "1w") return "WEEK";
    if (range === "1m") return "MONTH";
    if (range === "1y") return "YEAR";
    return "DAY";
  })();

  // Compute timestamp for native module (apply periodOffset)
  const windowTimestamp = useMemo(() => {
    const { since, until } = windowForRange(range, periodOffset);
    // For non-DAY modes, use the center of the window
    if (range === "1d") return since;
    return Math.floor((since + until) / 2);
  }, [range, periodOffset]);

  // Metric config — declared before useHealthData to avoid temporal dead zone
  const config = METRICS.find((m) => m.key === selectedKey) ?? METRICS[0];

  // Load native config (baseline, goal, chart domain) from Room DB
  const [nativeChartConfig, setNativeChartConfig] = useState<{
    baselineMin: number | null;
    baselineMax: number | null;
    goalValue: number | null;
    chartDomainYMin: number | null;
    chartDomainYMax: number | null;
    isAlertEnabled: boolean;
    alertMin: number | null;
    alertMax: number | null;
  } | null>(null);

  // Function to refresh config - exposed for callback from modals
  const refreshConfig = useCallback(async () => {
    try {
      const nativeConfig = await getMetricConfig(selectedKey);
      const init = getInitConfig(selectedKey);
      setNativeChartConfig({
        baselineMin: nativeConfig.baselineMin ?? null,
        baselineMax: nativeConfig.baselineMax ?? null,
        goalValue: nativeConfig.dailyGoal ?? null,
        chartDomainYMin:
          nativeConfig.chartDomainYMin ?? init?.chartDomainYMin ?? null,
        chartDomainYMax:
          nativeConfig.chartDomainYMax ?? init?.chartDomainYMax ?? null,
        isAlertEnabled: nativeConfig.isAlertEnabled,
        alertMin: nativeConfig.alertMin,
        alertMax: nativeConfig.alertMax,
      });
      console.log("[VitalsScreen] Config refreshed for", selectedKey);
    } catch (error) {
      console.error(
        "[VitalsScreen] Failed to refresh config for",
        selectedKey,
        error,
      );
    }
  }, [selectedKey]);

  useEffect(() => {
    let cancelled = false;

    // Reset ngay với init values để chart không vẽ lại với domain của metric cũ
    const init = getInitConfig(selectedKey);
    setNativeChartConfig({
      baselineMin: null,
      baselineMax: null,
      goalValue: null,
      chartDomainYMin: init?.chartDomainYMin ?? null,
      chartDomainYMax: init?.chartDomainYMax ?? null,
      isAlertEnabled: init?.isAlertEnabled ?? false,
      alertMin: init?.alertMin ?? null,
      alertMax: init?.alertMax ?? null,
    });

    const loadNativeConfig = async () => {
      try {
        const nativeConfig = await getMetricConfig(selectedKey);
        if (!cancelled) {
          setNativeChartConfig({
            baselineMin: nativeConfig.baselineMin ?? null,
            baselineMax: nativeConfig.baselineMax ?? null,
            goalValue: nativeConfig.dailyGoal ?? null,
            chartDomainYMin:
              nativeConfig.chartDomainYMin ?? init?.chartDomainYMin ?? null,
            chartDomainYMax:
              nativeConfig.chartDomainYMax ?? init?.chartDomainYMax ?? null,
            isAlertEnabled: nativeConfig.isAlertEnabled,
            alertMin: nativeConfig.alertMin,
            alertMax: nativeConfig.alertMax,
          });
        }
      } catch (error) {
        console.error(
          "[VitalsScreen] Failed to load native config for",
          selectedKey,
          error,
        );
      }
    };

    loadNativeConfig();

    return () => {
      cancelled = true;
    };
  }, [selectedKey]);

  // Native Module data loading - thay thế hoàn toàn loadLocalAggregatedChart + loadHistoryData
  const {
    isLoadingChart,
    chartData,
    activeSources,
    activeSourcesWithInfo,
    historySummary,
    refresh,
  } = useHealthData({
    // Map display key sang DB key
    metricKey:
      selectedKey === "BLOOD_PRESSURE"
        ? "BLOOD_PRESSURE_SYSTOLIC"
        : selectedKey,
    mode: chartMode,
    timestamp: windowTimestamp,
    deviceId: sourceFilter === "ALL" ? null : sourceFilter,
    // Secondary metric key cho blood pressure (diastolic)
    secondaryMetricKey:
      selectedKey === "BLOOD_PRESSURE" ? "BLOOD_PRESSURE_DIASTOLIC" : undefined,
  });

  const localAggForKey = useMemo(() => chartData, [chartData]);

  // History display data - derived from historySummary
  const historyData = useMemo((): SeriesPoint[] => {
    return historySummary.map((block) => ({
      ts: block.timestamp,
      value: block.avg,
      label: "",
      source: "",
      sourceKey: "",
      unit: lang === "vi" ? config.unitVi : config.unitEn,
      min: block.min,
      max: block.max,
      count: block.count,
    }));
  }, [historySummary, lang, config]);

  const chartW = Math.min(SCREEN_W - 64, 480);
  const chartH = 280;

  // Load chart + history data when screen focuses or deps change
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  // Manual save — handles both create and edit
  const handleSave = useCallback(
    async (
      value: number,
      secondary: number | null,
      timestamp: number,
      note: string,
    ) => {
      // If editing, delete old entry first via native module
      if (
        editingPoint?.sourceKey === "MANUAL_ENTRY" &&
        editingPoint.dbId != null
      ) {
        await deleteManualEntry(String(editingPoint.dbId));
        setEditingPoint(null);
      }

      // Insert manual entry via native module (Room DB directly)
      try {
        const unit = (lang === "vi" ? config.unitVi : config.unitEn) as string;

        // Blood pressure: insert 2 separate records
        if (selectedKey === "BLOOD_PRESSURE" && secondary != null) {
          // Insert systolic (tâm thu)
          await insertManualEntry(
            "BLOOD_PRESSURE_SYSTOLIC",
            String(value),
            unit,
            timestamp,
          );
          // Insert diastolic (tâm trương)
          await insertManualEntry(
            "BLOOD_PRESSURE_DIASTOLIC",
            String(secondary),
            unit,
            timestamp,
          );
        } else {
          // Other metrics: insert single record
          await insertManualEntry(selectedKey, String(value), unit, timestamp);
        }
      } catch (e) {
        console.warn("[handleSave] Failed to insert manual entry:", e);
      }

      void refresh();
    },
    [config, selectedKey, refresh, lang, editingPoint],
  );

  const deleteManualPoint = useCallback(
    async (point: SeriesPoint) => {
      if (point.sourceKey !== "MANUAL_ENTRY") return;
      if (point.dbId != null) {
        await deleteManualEntry(String(point.dbId));
      }
      void refresh();
    },
    [refresh],
  );

  // Delete — only for manual entries. Ask first, then delete both BE and local via idempotency key.
  const handleDelete = useCallback(
    (point: SeriesPoint) => {
      if (point.sourceKey !== "MANUAL_ENTRY") return;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      Alert.alert(
        lang === "vi" ? "Xóa bản ghi này?" : "Delete this entry?",
        lang === "vi"
          ? "Bản ghi nhập tay sẽ bị xóa khỏi máy và Boracle Platform nếu đã đồng bộ."
          : "This manual entry will be removed from this device and Boracle Platform if synced.",
        [
          {
            text: lang === "vi" ? "Hủy" : "Cancel",
            style: "cancel",
          },
          {
            text: lang === "vi" ? "Xóa" : "Delete",
            style: "destructive",
            onPress: () => {
              void deleteManualPoint(point);
            },
          },
        ],
      );
    },
    [deleteManualPoint, lang],
  );

  // Edit — pre-fill form with existing manual entry values
  const handleEdit = useCallback((point: SeriesPoint) => {
    if (point.sourceKey !== "MANUAL_ENTRY") return;
    setEditingPoint(point);
    setShowManual(true);
  }, []);

  // rawHistoryDisplayData - use historyData from native module (no per-source drill-down in native module yet)
  const rawHistoryDisplayData = historyData;

  const localHasRealData = useMemo(
    () => !!localAggForKey?.some((p) => !p.gap && p.avg != null),
    [localAggForKey],
  );

  // Chart display points - use native module data (per-source drill-down via deviceId filter)
  const chartDisplayPoints = useMemo((): ChartDataPoint[] | null => {
    if (!localAggForKey || localAggForKey.length === 0) {
      return null;
    }

    // useHealthData đã fill buckets đầy đủ (48 slots cho 1D)
    // Không cần gọi fillMissingBuckets nữa để tránh double-fill gây lỗi date mismatch
    return localAggForKey;
  }, [localAggForKey]);

  // chartLoading: only show loading if we have no data
  const chartLoading = isLoadingChart && !localHasRealData;

  // Reset source filter if selected source no longer has data
  useEffect(() => {
    if (
      sourceFilter !== "ALL" &&
      activeSources.length > 0 &&
      !activeSources.includes(sourceFilter)
    ) {
      setSourceFilter("ALL");
    }
  }, [activeSources, sourceFilter]);

  useEffect(() => {
    setSelectedPoint(null);
  }, [sourceFilter, selectedKey, range, periodOffset]);

  const bg = isDark ? "#101827" : "#ffffff";
  const cardBg = isDark ? "#101827" : "#ffffff";
  const textPrimary = isDark ? "#f1f5f9" : "#0f172a";
  const textSecondary = isDark ? "#64748b" : "#64748b";
  const borderColor = isDark ? "#27344a" : "#e2e8f0";
  const historyBg = isDark ? "#101827" : "#ffffff";
  const historyTextPrimary = isDark ? "#f8fafc" : "#0f172a";
  const historyTextSecondary = isDark ? "#a5b4c7" : "#64748b";
  const historyLine = isDark ? "#27344a" : "#e2e8f0";
  const historyEmptyIcon = isDark ? "#334155" : "#cbd5e1";

  // Chart data from local SQLite only

  return (
    <View style={{ flex: 1, backgroundColor: bg, paddingTop: insets.top }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View
          style={[styles.detailPageHeader, { backgroundColor: "transparent" }]}
        >
          <Pressable
            style={[
              styles.backButton,
              { backgroundColor: cardBg, borderColor },
            ]}
            onPress={() => router.back()}
          >
            <MaterialIcons
              name="arrow-back-ios-new"
              size={18}
              color={textPrimary}
            />
          </Pressable>
          <View style={{ flex: 1, alignItems: "center" }}>
            <Text
              style={[styles.pageTitle, { color: textPrimary, fontSize: 18 }]}
            >
              {lang === "vi"
                ? "Biểu đồ và nhật ký đo"
                : "Chart and history log"}
            </Text>
          </View>
          <Pressable
            onPress={() => setShowExportModal(true)}
            style={[
              styles.exportBtn,
              { backgroundColor: `${config.accent}20` },
            ]}
            hitSlop={8}
          >
            <MaterialIcons
              name="file-download"
              size={20}
              color={config.accent}
            />
          </Pressable>
        </View>

        <View>
          {/* Detail Card */}
          <View
            style={[
              styles.detailCard,
              {
                backgroundColor: cardBg,
                borderWidth: 1,
                borderColor: borderColor,
              },
            ]}
          >
            {/* Header with metric info */}
            <View
              style={[
                styles.detailHeader,
                {
                  backgroundColor: isDark ? "#111c2d" : "#ffffff",
                  borderBottomColor: borderColor,
                },
              ]}
            >
              <View
                style={[
                  styles.detailIconWrap,
                  { backgroundColor: config.accent },
                ]}
              >
                <MaterialIcons name={config.icon} size={20} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.detailName, { color: config.accent }]}>
                  {lang === "vi" ? config.labelVi : config.labelEn}
                </Text>
              </View>
              {config.alertType !== "none" && (
                <Pressable
                  style={[
                    styles.alertConfigBtn,
                    { backgroundColor: `${config.accent}20` },
                  ]}
                  onPress={() => setShowAlertConfig(true)}
                  hitSlop={8}
                >
                  <MaterialIcons
                    name={
                      config.alertType === "goal"
                        ? "flag"
                        : "notifications-active"
                    }
                    size={20}
                    color={config.accent}
                  />
                </Pressable>
              )}
            </View>

            {/* Alert/Goal Config Modal */}
            {config.alertType === "threshold" && (
              <AlertThresholdModal
                visible={showAlertConfig}
                onClose={() => setShowAlertConfig(false)}
                onSave={refreshConfig}
                metricKey={config.key}
                metricLabel={lang === "vi" ? config.labelVi : config.labelEn}
                accentColor={config.accent}
                unit={lang === "vi" ? config.unitVi : config.unitEn}
                currentAlertMin={nativeChartConfig?.alertMin ?? undefined}
                currentAlertMax={nativeChartConfig?.alertMax ?? undefined}
                isAlertEnabled={nativeChartConfig?.isAlertEnabled ?? false}
                lang={lang}
              />
            )}
            {config.alertType === "goal" && (
              <GoalModal
                visible={showAlertConfig}
                onClose={() => setShowAlertConfig(false)}
                onSave={refreshConfig}
                metricKey={config.key}
                metricLabel={lang === "vi" ? config.labelVi : config.labelEn}
                accentColor={config.accent}
                unit={lang === "vi" ? config.unitVi : config.unitEn}
                currentGoal={nativeChartConfig?.goalValue ?? undefined}
                presets={GOAL_PRESETS[config.key as MetricKey]}
                lang={lang}
              />
            )}

            {/* Range picker */}
            <RangePicker
              selected={range}
              onChange={(r) => {
                setRange(r);
                setPeriodOffset(0);
              }}
              options={rangeOptionsForMetric(selectedKey)}
              labelsVi={RANGE_LABELS_VI}
              labelsEn={RANGE_LABELS_EN}
              lang={lang}
              accentColor={config.accent}
              isDark={isDark}
            />

            {/* Period nav */}
            <PeriodNav
              range={range}
              offset={periodOffset}
              lang={lang}
              accent={config.accent}
              onPrev={() => setPeriodOffset((p) => p - 1)}
              onNext={() => setPeriodOffset((p) => Math.max(0, p + 1))}
            />

            {/* View mode tabs */}
            <View style={styles.viewModeTabs}>
              <Pressable
                onPress={() => {
                  setViewMode("ALL");
                  setSourceFilter("ALL");
                }}
                style={[
                  styles.viewModeTab,
                  viewMode === "ALL"
                    ? { backgroundColor: config.accent }
                    : { backgroundColor: isDark ? "#1e293b" : "#f1f5f9" },
                ]}
              >
                <Text
                  style={[
                    styles.viewModeTabText,
                    {
                      color:
                        viewMode === "ALL"
                          ? "#fff"
                          : isDark
                            ? "#94a3b8"
                            : "#64748b",
                    },
                  ]}
                >
                  {lang === "vi" ? "Tất cả" : "All"}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setViewMode("BY_SOURCE");
                  // Ở BY_SOURCE mode: hiển thị tất cả nguồn (sourceFilter='ALL' để chart vẽ per-source)
                  setSourceFilter("ALL");
                }}
                style={[
                  styles.viewModeTab,
                  viewMode === "BY_SOURCE"
                    ? { backgroundColor: config.accent }
                    : { backgroundColor: isDark ? "#1e293b" : "#f1f5f9" },
                ]}
              >
                <Text
                  style={[
                    styles.viewModeTabText,
                    {
                      color:
                        viewMode === "BY_SOURCE"
                          ? "#fff"
                          : isDark
                            ? "#94a3b8"
                            : "#64748b",
                    },
                  ]}
                >
                  {lang === "vi" ? "Theo nguồn" : "By source"}
                </Text>
              </Pressable>
            </View>

            {/* Chart */}
            <View
              style={[
                styles.chartWrap,
                { backgroundColor: isDark ? "#101827" : "#ffffff" },
              ]}
            >
              {chartLoading && !localHasRealData ? (
                <View style={styles.chartLoading}>
                  <ActivityIndicator
                    size="large"
                    color={isDark ? "#60a5fa" : "#2563eb"}
                  />
                  <Text
                    style={[styles.chartLoadingText, { color: textSecondary }]}
                  >
                    {lang === "vi" ? "Đang tải dữ liệu..." : "Loading data..."}
                  </Text>
                </View>
              ) : (
                <>
                  {chartDisplayPoints != null &&
                  chartDisplayPoints.length > 0 ? (
                    <>
                      {/* Chỉ hiển thị bộ lọc nguồn khi đang xem theo nguồn cụ thể */}
                      {(viewMode === "BY_SOURCE" || sourceFilter !== "ALL") && (
                        <SourceFilterChips
                          sourcesWithInfo={activeSourcesWithInfo}
                          selectedFilter={sourceFilter}
                          onFilterChange={setSourceFilter}
                          lang={lang}
                          includeAll={true}
                        />
                      )}

                      {/* Render chart based on metric type */}
                      {(() => {
                        const chartStyle = chartStyleFor(config.key, range);
                        const hardcodedChartConfig = CHART_CONFIGS[config.key];
                        const rangeConfig = hardcodedChartConfig?.ranges[range];

                        // Debug: log all slots
                        console.log(
                          "[chartDisplayPoints] total slots:",
                          chartDisplayPoints.length,
                        );
                        chartDisplayPoints.forEach((pt, i) => {
                          console.log(
                            `[slot ${i}]: bucket=${pt.bucket}, avg=${pt.avg}, min=${pt.min}, max=${pt.max}, count=${pt.count}, gap=${pt.gap}`,
                          );
                        });

                        // Format labels theo ngôn ngữ
                        const rawXAxis = rangeConfig?.xAxisLabels ?? [];

                        // Tooltip labels: ưu tiên dùng từ chartConfig, có i18n cho 1Y
                        let tooltipLabels: string[];
                        if (range === "1d") {
                          // 1D: Dùng tooltipLabels từ chartConfig (format: "00:00-00:30")
                          tooltipLabels =
                            rangeConfig?.tooltipLabels ?? rawXAxis;
                        } else if (range === "1y") {
                          // 1Y: Dùng từ chartConfig nhưng translate sang tiếng Việt
                          const rawMonths =
                            rangeConfig?.tooltipLabels ?? EN_MONTHS;
                          tooltipLabels =
                            lang === "vi"
                              ? rawMonths.map(
                                  (label) =>
                                    VI_MONTHS[EN_MONTHS.indexOf(label)] ??
                                    label,
                                )
                              : rawMonths;
                        } else if (range === "1m") {
                          // 1M: Dùng tooltipLabels từ chartConfig (format: "01/05", "02/05", ...)
                          tooltipLabels = rangeConfig?.tooltipLabels ?? [];
                        } else {
                          // 1W: Generate từ bucket data (format: DD/MM)
                          tooltipLabels = generate1WTooltipLabels(
                            chartDisplayPoints.map((pt) => pt.bucket),
                          );
                        }

                        const xAxisLabels = rawXAxis.map((label) => {
                          const enToVi: Record<string, string> = {
                            Sun: "CN",
                            Mon: "T2",
                            Tue: "T3",
                            Wed: "T4",
                            Thu: "T5",
                            Fri: "T6",
                            Sat: "T7",
                          };
                          if (lang === "vi" && enToVi[label])
                            return enToVi[label];
                          return label;
                        });

                        return (
                          <>
                            {chartStyle === "bar" &&
                              (() => {
                                const barData = chartDisplayPoints.map(
                                  (pt, index) => ({
                                    hourSlot: index,
                                    value: pt.sum, // Dùng sum thay vì avg cho activity metrics
                                    measurementCount: pt.count,
                                  }),
                                );
                                console.log("[BarChart] props:", {
                                  data: barData,
                                  accentColor: config.accent,
                                  unit: config.unitVi,
                                  metricName: config.labelVi,
                                  totalSlots:
                                    rangeConfig?.totalSlots ??
                                    chartDisplayPoints.length,
                                  chartHeight: rangeConfig?.chartHeight ?? 200,
                                  slotWidth: rangeConfig?.slotWidth,
                                  barWidth: rangeConfig?.barWidth,
                                  xTickCount: rangeConfig?.xTickCount,
                                  yTickCount: rangeConfig?.yTickCount,
                                  rangeType: range,
                                  goalValue: shouldShowGoalLine(
                                    selectedKey as MetricKey,
                                    range,
                                  )
                                    ? nativeChartConfig?.goalValue
                                    : undefined,
                                });
                                return (
                                  <BarChart
                                    data={barData}
                                    accentColor={config.accent}
                                    backgroundColor={bg}
                                    isDark={isDark}
                                    lang={lang}
                                    unit={
                                      lang === "vi"
                                        ? config.unitVi
                                        : config.unitEn
                                    }
                                    metricName={
                                      lang === "vi"
                                        ? config.labelVi
                                        : config.labelEn
                                    }
                                    totalSlots={
                                      rangeConfig?.totalSlots ??
                                      chartDisplayPoints.length
                                    }
                                    chartHeight={
                                      rangeConfig?.chartHeight ?? 200
                                    }
                                    slotWidth={rangeConfig?.slotWidth}
                                    barWidth={rangeConfig?.barWidth}
                                    xTickCount={rangeConfig?.xTickCount}
                                    yTickCount={rangeConfig?.yTickCount}
                                    xAxisLabels={xAxisLabels}
                                    tooltipLabels={tooltipLabels}
                                    yDomainMin={
                                      nativeChartConfig?.chartDomainYMin ?? 0
                                    }
                                    yDomainMax={
                                      nativeChartConfig?.chartDomainYMax ??
                                      10000
                                    }
                                    goalValue={
                                      shouldShowGoalLine(
                                        selectedKey as MetricKey,
                                        range,
                                      )
                                        ? (nativeChartConfig?.goalValue ??
                                          undefined)
                                        : undefined
                                    }
                                    rangeType={range}
                                  />
                                );
                              })()}

                            {chartStyle === "area" &&
                              (() => {
                                const areaData = chartDisplayPoints.map(
                                  (pt, index) => ({
                                    hourSlot: index,
                                    value: pt.avg,
                                    measurementCount: pt.count,
                                  }),
                                );
                                console.log("[AreaChart] props:", {
                                  data: areaData,
                                  accentColor: config.accent,
                                  unit: config.unitVi,
                                  metricName: config.labelVi,
                                  totalSlots:
                                    rangeConfig?.totalSlots ??
                                    chartDisplayPoints.length,
                                  chartHeight: rangeConfig?.chartHeight ?? 200,
                                  slotWidth: rangeConfig?.slotWidth,
                                  xTickCount: rangeConfig?.xTickCount,
                                  yTickCount: rangeConfig?.yTickCount,
                                  xAxisLabels,
                                  tooltipLabels,
                                  yDomainMin:
                                    nativeChartConfig?.chartDomainYMin ?? 0,
                                  yDomainMax:
                                    nativeChartConfig?.chartDomainYMax ?? 100,
                                });
                                return (
                                  <AreaChart
                                    data={areaData}
                                    accentColor={config.accent}
                                    backgroundColor={bg}
                                    isDark={isDark}
                                    lang={lang}
                                    unit={
                                      lang === "vi"
                                        ? config.unitVi
                                        : config.unitEn
                                    }
                                    metricName={
                                      lang === "vi"
                                        ? config.labelVi
                                        : config.labelEn
                                    }
                                    totalSlots={
                                      rangeConfig?.totalSlots ??
                                      chartDisplayPoints.length
                                    }
                                    chartHeight={
                                      rangeConfig?.chartHeight ?? 200
                                    }
                                    slotWidth={rangeConfig?.slotWidth}
                                    xTickCount={rangeConfig?.xTickCount}
                                    yTickCount={rangeConfig?.yTickCount}
                                    xAxisLabels={xAxisLabels}
                                    tooltipLabels={tooltipLabels}
                                    yDomainMin={
                                      nativeChartConfig?.chartDomainYMin ?? 0
                                    }
                                    yDomainMax={
                                      nativeChartConfig?.chartDomainYMax ?? 100
                                    }
                                  />
                                );
                              })()}

                            {chartStyle === "vital-range" && (
                              <HourlyRangeChart
                                data={chartDisplayPoints.map((pt, index) => ({
                                  hourSlot: index,
                                  // Dùng avg làm fallback khi min/max null (1 lần đo/slot)
                                  min: pt.gap ? null : (pt.min ?? pt.avg ?? null),
                                  max: pt.gap ? null : (pt.max ?? pt.avg ?? null),
                                  measurementCount: pt.count,
                                }))}
                                accentColor={config.accent}
                                backgroundColor={bg}
                                isDark={isDark}
                                unit={
                                  lang === "vi" ? config.unitVi : config.unitEn
                                }
                                metricName={
                                  lang === "vi"
                                    ? config.labelVi
                                    : config.labelEn
                                }
                                lang={lang}
                                totalSlots={
                                  rangeConfig?.totalSlots ??
                                  chartDisplayPoints.length
                                }
                                chartHeight={rangeConfig?.chartHeight ?? 200}
                                slotWidth={rangeConfig?.slotWidth}
                                dotSize={rangeConfig?.dotSize}
                                xTickCount={rangeConfig?.xTickCount}
                                xAxisLabels={xAxisLabels}
                                tooltipLabels={tooltipLabels}
                                yDomainMin={
                                  nativeChartConfig?.chartDomainYMin ?? 0
                                }
                                yDomainMax={
                                  nativeChartConfig?.chartDomainYMax ?? 100
                                }
                                baselineMin={
                                  nativeChartConfig?.baselineMin ?? null
                                }
                                baselineMax={
                                  nativeChartConfig?.baselineMax ?? null
                                }
                              />
                            )}

                            {chartStyle === "range" && (
                              <DualRangeChart
                                data={chartDisplayPoints.map((pt, index) => {
                                  const isGap = pt.gap || (pt.avg == null && pt.secondary_avg == null);
                                  return {
                                    hourSlot: index,
                                    // Systolic: primary metric (avg làm fallback khi 1 lần đo)
                                    systolicMin: isGap ? null : (pt.min ?? pt.avg ?? null),
                                    systolicMax: isGap ? null : (pt.max ?? pt.avg ?? null),
                                    // Diastolic: secondary metric (secondary_avg làm fallback)
                                    diastolicMin: isGap ? null : (pt.secondary_min ?? pt.secondary_avg ?? null),
                                    diastolicMax: isGap ? null : (pt.secondary_max ?? pt.secondary_avg ?? null),
                                    measurementCount: pt.count,
                                  };
                                })}
                                systolicColor={config.accent}
                                backgroundColor={bg}
                                isDark={isDark}
                                lang={lang}
                                unit={
                                  lang === "vi" ? config.unitVi : config.unitEn
                                }
                                metricName={
                                  lang === "vi"
                                    ? config.labelVi
                                    : config.labelEn
                                }
                                totalSlots={
                                  rangeConfig?.totalSlots ??
                                  chartDisplayPoints.length
                                }
                                chartHeight={rangeConfig?.chartHeight ?? 200}
                                slotWidth={rangeConfig?.slotWidth}
                                dotSize={rangeConfig?.dotSize}
                                xTickCount={rangeConfig?.xTickCount}
                                yTickCount={rangeConfig?.yTickCount}
                                xAxisLabels={xAxisLabels}
                                tooltipLabels={tooltipLabels}
                                yDomainMin={
                                  nativeChartConfig?.chartDomainYMin ?? 40
                                }
                                yDomainMax={
                                  nativeChartConfig?.chartDomainYMax ?? 200
                                }
                                systolicBaselineMin={
                                  nativeChartConfig?.baselineMin ?? null
                                }
                                systolicBaselineMax={
                                  nativeChartConfig?.baselineMax ?? null
                                }
                              />
                            )}
                          </>
                        );
                      })()}
                    </>
                  ) : (
                    <View style={styles.chartEmpty}>
                      <MaterialIcons
                        name="show-chart"
                        size={36}
                        color={isDark ? "#1e293b" : "#e2e8f0"}
                      />
                      <Text
                        style={[
                          styles.chartEmptyText,
                          { color: textSecondary },
                        ]}
                      >
                        {lang === "vi"
                          ? "Chưa có dữ liệu trong khoảng này"
                          : "No data available in this range"}
                      </Text>
                    </View>
                  )}
                </>
              )}
            </View>
          </View>

          {/* ── History Log ─────────────────────────────────────── */}
          <HistoryLogCard
            lang={lang}
            range={range}
            periodOffset={periodOffset}
            metricKey={selectedKey}
            rawHistoryDisplayData={rawHistoryDisplayData}
            chartDisplayPoints={chartDisplayPoints}
            historyData={historyData}
            unitVi={config.unitVi}
            historyBg={historyBg}
            historyLine={historyLine}
            historyTextPrimary={historyTextPrimary}
            historyTextSecondary={historyTextSecondary}
            historyEmptyIcon={historyEmptyIcon}
            onRecordDeleted={refresh}
          />
        </View>
      </ScrollView>

      {/* FAB — Add measurement */}
      <Pressable
        style={({ pressed }) => [
          styles.fab,
          { backgroundColor: config.accent, shadowColor: config.accent },
          pressed && styles.fabPressed,
        ]}
        onPress={() => setShowManual(true)}
      >
        <MaterialIcons name="add" size={26} color="#fff" />
      </Pressable>

      {/* Manual Entry Sheet */}
      <ManualEntrySheet
        visible={showManual}
        config={config}
        onClose={() => {
          setShowManual(false);
          setEditingPoint(null);
        }}
        onSave={handleSave}
        lang={lang}
        editPoint={editingPoint}
      />

      {/* Export Report Modal */}
      <ExportReportModal
        visible={showExportModal}
        onClose={() => setShowExportModal(false)}
        metricKey={selectedKey}
        metricLabel={lang === "vi" ? config.labelVi : config.labelEn}
        accentColor={config.accent}
      />
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const { width: SW } = Dimensions.get("window");

const styles = StyleSheet.create({
  // Page
  pageHeader: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 4 },
  detailPageHeader: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  detailPageSubtitle: { fontSize: 12, fontWeight: "700", marginTop: 2 },
  pageTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pageTitle: { fontSize: 28, fontWeight: "800", letterSpacing: 0 },
  syncBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  syncText: { fontSize: 10, fontWeight: "700" },
  exportBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  alertConfigBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  yAxisLabel: {
    fontSize: 9,
    fontWeight: "600",
    textAlign: "right",
    paddingRight: 4,
  },

  // Hero cards
  heroRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 16,
    gap: 10,
    marginTop: 8,
  },
  heroCard: {
    flex: 1,
    minWidth: (SW - 42) / 3,
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 12,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  heroIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  heroName: { fontSize: 10, fontWeight: "700", flex: 1 },
  heroValue: { fontSize: 18, fontWeight: "800", letterSpacing: 0 },
  heroBottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  heroTime: { fontSize: 9, color: "#94a3af", fontWeight: "500" },
  heroSrcBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  heroSrcText: { fontSize: 8, fontWeight: "800" },
  heroEmpty: { fontSize: 11, color: "#94a3af", marginTop: 4 },

  // Search
  searchWrap: { paddingHorizontal: 16, paddingVertical: 12 },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 15, fontWeight: "500" },

  // Chips
  chipsWrap: { paddingBottom: 4 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipLabel: { fontSize: 12, fontWeight: "600" },

  // Notebook groups
  notebookGroups: { paddingHorizontal: 16, gap: 12 },
  groupCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  groupHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  groupIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  groupTitle: { fontSize: 16, fontWeight: "800" },
  groupRows: { gap: 8 },
  metricRow: {
    minHeight: 68,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  metricIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  metricMain: { flex: 1, minWidth: 0 },
  metricTopLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  metricLabel: { flex: 1, fontSize: 15, fontWeight: "800" },
  metricValue: {
    maxWidth: "48%",
    fontSize: 15,
    fontWeight: "900",
    textAlign: "right",
  },
  metricNoteLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
  },
  metricNote: { flex: 1, fontSize: 11, fontWeight: "600", color: "#94a3af" },
  sourceTinyBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  sourceTinyText: { fontSize: 9, fontWeight: "900" },

  // Section card (search results)
  sectionCard: {
    marginHorizontal: 16,
    borderRadius: 16,
    padding: 16,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  sectionCardTitle: { fontSize: 14, fontWeight: "700", marginBottom: 12 },
  emptyCenter: { alignItems: "center", paddingVertical: 16, gap: 8 },
  emptyText: { fontSize: 13, fontWeight: "500" },
  searchResultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  searchResultLabel: { flex: 1, fontSize: 14, fontWeight: "600" },
  searchResultValue: { fontSize: 13, fontWeight: "700" },

  // Detail card
  detailCard: {
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 20,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.07,
    shadowRadius: 20,
    elevation: 3,
  },
  detailHeader: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    gap: 10,
    borderBottomWidth: 1,
  },
  detailIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  detailName: { fontSize: 17, fontWeight: "800" },
  detailValueWrap: { alignItems: "flex-end" },
  detailValue: { fontSize: 22, fontWeight: "800", letterSpacing: 0 },
  detailValueTime: { fontSize: 10, color: "#94a3af", marginTop: 2 },

  // Period Nav
  periodNav: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
    borderBottomWidth: 1,
  },
  periodBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  periodLabel: { flex: 1, alignItems: "center" },
  periodText: { fontSize: 13, fontWeight: "700" },

  // Chart (expanded to max)
  chartWrap: {
    margin: 0,
    padding: 0,
    minHeight: 220,
  },
  chartLoading: {
    height: 200,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  chartLoadingText: { fontSize: 14, fontWeight: "500" },
  chartShimmer: {
    height: 160,
    borderRadius: 12,
    marginHorizontal: 8,
    opacity: 0.5,
  },
  chartEmpty: {
    height: 200,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  chartEmptyText: { fontSize: 13, fontWeight: "600" },
  chartErrorText: {
    fontSize: 12,
    fontWeight: "500",
    textAlign: "center",
    paddingHorizontal: 16,
  },
  retryButton: {
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  retryButtonText: { fontSize: 13, fontWeight: "600" },
  chartModeRow: {
    paddingHorizontal: 14,
    paddingTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  chartModeBadge: {
    minHeight: 28,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  chartModeLabel: { fontSize: 11, fontWeight: "900" },
  chartModeHint: { fontSize: 11, fontWeight: "700" },

  // Legend
  legendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 4,
    paddingHorizontal: 4,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  legendText: { fontSize: 11, fontWeight: "600" },
  srcDotSm: { width: 7, height: 7, borderRadius: 3.5 },
  sourceLegendWrap: { paddingHorizontal: 14, paddingTop: 8 },

  // Tooltip
  tooltip: {
    position: "absolute",
    backgroundColor: "rgba(15,23,42,0.92)",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 130,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 5,
  },
  tooltipValue: { fontSize: 18, fontWeight: "800" },
  tooltipTime: { fontSize: 11, color: "rgba(255,255,255,0.55)", marginTop: 2 },
  tooltipSrc: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  tooltipSrcText: { fontSize: 10, fontWeight: "800" },
  tooltipNote: {
    marginTop: 5,
    color: "rgba(255,255,255,0.72)",
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 14,
  },
  tooltipRange: { fontSize: 12, fontWeight: "600", marginTop: 2 },
  tooltipCount: { fontSize: 10, fontWeight: "500", marginTop: 2 },

  // Source filter / insight
  sourceFilterWrap: { paddingHorizontal: 14, paddingTop: 10, gap: 7 },
  sourceFilterLabel: { fontSize: 11, fontWeight: "800" },
  sourceFilterRow: { gap: 8, paddingRight: 8 },
  sourceFilterChip: {
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  sourceFilterText: { fontSize: 12, fontWeight: "900" },
  viewModeTabs: {
    flexDirection: "row",
    marginHorizontal: 14,
    marginTop: 10,
    borderRadius: 10,
    padding: 3,
    gap: 3,
  },
  viewModeTab: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  viewModeTabText: {
    fontSize: 12,
    fontWeight: "700",
  },

  dateGroupHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
    marginBottom: 10,
  },
  dateGroupLine: { flex: 1, height: 1 },
  dateGroupLabel: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },

  logRow: { height: 72, marginBottom: 6 },
  logAction: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 90,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  logEditBtn: { left: 0 },
  logDeleteBtn: { right: 0 },
  logActionText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#fff",
    marginTop: 3,
  },
  logContent: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: 12,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  logInner: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  logLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  logSourceBar: { width: 3, height: 38, borderRadius: 2 },
  logValueRow: { flexDirection: "row", alignItems: "center" },
  logVal: { fontSize: 17, fontWeight: "800", letterSpacing: -0.3 },
  logMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 3,
  },
  logAgo: { fontSize: 11, fontWeight: "600" },
  srcBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  srcDot: { width: 5, height: 5, borderRadius: 3 },
  srcBadgeText: { fontSize: 9, fontWeight: "800" },
  logRight: { alignItems: "flex-end", marginLeft: 12 },
  logAbsoluteTime: { fontSize: 12, fontWeight: "700" },
  logDate: { fontSize: 10, fontWeight: "600", marginTop: 1 },

  // Error
  errorBox: {
    marginHorizontal: 16,
    marginBottom: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#fef2f2",
    borderRadius: 12,
    padding: 12,
  },
  errorText: { fontSize: 13, color: "#ef4444", fontWeight: "600" },

  // FAB
  fab: {
    position: "absolute",
    bottom: 28,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.4,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  fabPressed: { opacity: 0.85, transform: [{ scale: 0.95 }] },

  // ─── Manual Entry Sheet ────────────────────────────────────────────
  sheetWrap: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: "92%",
    paddingHorizontal: 20,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 24,
    elevation: 20,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#cbd5e1",
    alignSelf: "center",
    marginBottom: 12,
    marginTop: 4,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 16,
  },
  sheetHeaderText: { flex: 1 },
  sheetIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetTitle: { fontSize: 19, fontWeight: "800", letterSpacing: -0.3 },
  sheetSubtitle: { fontSize: 13, fontWeight: "500", marginTop: 2 },
  sheetClose: { padding: 4 },
  sheetScroll: { maxHeight: 500 },
  sheetScrollContent: { paddingBottom: 8 },
  sheetSourceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
  },
  sheetSourceText: { fontSize: 11, fontWeight: "600" },
  sheetActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 16,
    borderTopWidth: 1,
    paddingTop: 16,
    paddingHorizontal: 4,
  },
  btnCancel: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
  },
  btnCancelText: { fontSize: 15, fontWeight: "700" },
  btnSave: {
    flex: 2,
    flexDirection: "row",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  btnSaveText: { fontSize: 15, fontWeight: "800", color: "#fff" },

  // Sheet sections
  sectionBlock: { marginBottom: 20 },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 10,
  },

  // Value inputs
  valueInputsRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  valueInputWrap: { flex: 1 },
  inputSubLabel: {
    fontSize: 10,
    fontWeight: "600",
    marginBottom: 4,
    marginLeft: 2,
  },
  valueRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  valueInput: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 18,
    fontWeight: "700",
  },
  valueInputLarge: {
    fontSize: 28,
    fontWeight: "800",
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  slashSep: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  slashText: { fontSize: 16, fontWeight: "700" },
  unitBadge: {
    borderRadius: 10,
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    fontWeight: "700",
    color: "#64748b",
  },
  unitBadgeLarge: {
    fontSize: 15,
    fontWeight: "800",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },

  // Date / Time pickers
  dateTimeRow: { flexDirection: "row", gap: 10, marginBottom: 10 },
  pickerBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  pickerBtnTime: { flex: 0.7 },
  pickerBtnText: { flex: 1, fontSize: 15, fontWeight: "600" },
  quickTimeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  quickTimeBtn: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  quickTimeText: { fontSize: 11, fontWeight: "700" },

  // Note
  noteInput: {
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: "500",
    minHeight: 72,
  },

  // Warning
  warningBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 16,
  },
  warningText: { fontSize: 13, fontWeight: "600", flex: 1 },

  // Picker modal
  pickerModal: {
    borderRadius: 20,
    width: "88%",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 20,
  },
  pickerModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  pickerModalTitle: { fontSize: 16, fontWeight: "700" },

  // Confirm modal
  confirmModal: {
    borderRadius: 20,
    width: "85%",
    padding: 24,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 20,
    alignItems: "center",
  },
  confirmModalIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  confirmModalTitle: { fontSize: 18, fontWeight: "800", marginBottom: 8 },
  confirmModalBody: {
    fontSize: 14,
    fontWeight: "500",
    textAlign: "center",
    marginBottom: 20,
    lineHeight: 20,
  },
  confirmModalActions: { flexDirection: "row", gap: 10, width: "100%" },
  confirmBtnCancel: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: "center",
  },
  confirmBtnCancelText: { fontSize: 15, fontWeight: "700" },
  confirmBtnSave: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: "center",
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  confirmBtnSaveText: { fontSize: 15, fontWeight: "800", color: "#fff" },
});
