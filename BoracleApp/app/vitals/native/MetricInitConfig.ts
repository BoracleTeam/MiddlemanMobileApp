/**
 * MetricInitConfig - Initial configuration cho chart domain và alert thresholds
 *
 * File này chỉ chứa các giá trị khởi tạo cho:
 * - chartDomainYMin, chartDomainYMax: Giới hạn trục Y của chart
 * - alertMin, alertMax, isAlertEnabled: Ngưỡng cảnh báo
 *
 * NOTE: dailyGoal, baselineMin, baselineMax sẽ set là null vì chưa cần thiết lập
 */

import type { MetricKey } from '../[metricKey]';

export interface InitChartConfig {
  chartDomainYMin: number;
  chartDomainYMax: number;
  alertMin: number | null;
  alertMax: number | null;
  isAlertEnabled: boolean;
}

export const METRIC_INIT_CONFIGS: Partial<Record<MetricKey, InitChartConfig>> = {
  // ── Vitals ────────────────────────────────────────────────────────────────
  HEART_RATE: {
    chartDomainYMin: 40,
    chartDomainYMax: 180,
    alertMin: 50,
    alertMax: 120,
    isAlertEnabled: false,
  },
  RESTING_HEART_RATE: {
    chartDomainYMin: 35,
    chartDomainYMax: 140,
    alertMin: 40,
    alertMax: 100,
    isAlertEnabled: false,
  },
  WALKING_HEART_RATE_AVERAGE: {
    chartDomainYMin: 50,
    chartDomainYMax: 190,
    alertMin: 60,
    alertMax: 150,
    isAlertEnabled: false,
  },
  SPO2: {
    chartDomainYMin: 85,
    chartDomainYMax: 100,
    alertMin: 90,
    alertMax: null,
    isAlertEnabled: false,
  },
  TEMPERATURE: {
    chartDomainYMin: 35,
    chartDomainYMax: 42,
    alertMin: 35.5,
    alertMax: 38.5,
    isAlertEnabled: false,
  },
  RESPIRATION_RATE: {
    chartDomainYMin: 8,
    chartDomainYMax: 40,
    alertMin: 10,
    alertMax: 25,
    isAlertEnabled: false,
  },
  HEART_RATE_VARIABILITY_SDNN: {
    chartDomainYMin: 0,
    chartDomainYMax: 150,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  BLOOD_GLUCOSE: {
    chartDomainYMin: 40,
    chartDomainYMax: 300,
    alertMin: 60,
    alertMax: 180,
    isAlertEnabled: false,
  },

  // ── Blood Pressure ────────────────────────────────────────────────────────
  BLOOD_PRESSURE: {
    chartDomainYMin: 40,
    chartDomainYMax: 200,
    alertMin: 80,
    alertMax: 140,
    isAlertEnabled: false,
  },

  // ── Body Metrics ──────────────────────────────────────────────────────────
  WEIGHT: {
    chartDomainYMin: 40,
    chartDomainYMax: 120,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  HEIGHT: {
    chartDomainYMin: 140,
    chartDomainYMax: 200,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  BODY_MASS_INDEX: {
    chartDomainYMin: 15,
    chartDomainYMax: 40,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  LEAN_BODY_MASS: {
    chartDomainYMin: 30,
    chartDomainYMax: 100,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  BODY_FAT_PERCENTAGE: {
    chartDomainYMin: 5,
    chartDomainYMax: 50,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },

  // ── Activity ─────────────────────────────────────────────────────────────
  STEP_COUNT: {
    chartDomainYMin: 0,
    chartDomainYMax: 15000,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  DISTANCE_WALKING_RUNNING: {
    chartDomainYMin: 0,
    chartDomainYMax: 15000,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  DISTANCE_CYCLING: {
    chartDomainYMin: 0,
    chartDomainYMax: 50000,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  FLIGHTS_CLIMBED: {
    chartDomainYMin: 0,
    chartDomainYMax: 50,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  EXERCISE_TIME: {
    chartDomainYMin: 0,
    chartDomainYMax: 120,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  ACTIVE_ENERGY_BURNED: {
    chartDomainYMin: 0,
    chartDomainYMax: 2000,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  BASAL_ENERGY_BURNED: {
    chartDomainYMin: 0,
    chartDomainYMax: 3000,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
  CYCLING_POWER: {
    chartDomainYMin: 0,
    chartDomainYMax: 1500,
    alertMin: null,
    alertMax: null,
    isAlertEnabled: false,
  },
};

/**
 * Get init config cho một metric
 */
export function getInitConfig(metricKey: MetricKey): InitChartConfig | undefined {
  return METRIC_INIT_CONFIGS[metricKey];
}

/**
 * Convert InitChartConfig sang MetricConfig format (cho native database)
 */
export function toMetricConfig(metricKey: MetricKey): {
  metricKey: string;
  chartDomainYMin: number | null;
  chartDomainYMax: number | null;
  alertMin: number | null;
  alertMax: number | null;
  isAlertEnabled: boolean;
  dailyGoal: number | null;
  baselineMin: number | null;
  baselineMax: number | null;
} {
  const init = getInitConfig(metricKey);
  return {
    metricKey,
    chartDomainYMin: init?.chartDomainYMin ?? null,
    chartDomainYMax: init?.chartDomainYMax ?? null,
    alertMin: init?.alertMin ?? null,
    alertMax: init?.alertMax ?? null,
    isAlertEnabled: init?.isAlertEnabled ?? false,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
  };
}
