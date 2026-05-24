/**
 * useMetricConfig - Custom hook để lấy cấu hình metric từ native database
 *
 * Sử dụng:
 * const config = useMetricConfig('HEART_RATE');
 *
 * Hook này tự động:
 * - Load config từ native database (MetricConfigService)
 * - Fallback sang hardcoded defaults nếu native chưa ready
 * - Re-render khi config thay đổi
 */

import { useCallback, useEffect, useState } from 'react';
import {
  getMetricConfig,
  getBaseline,
  getChartDomain,
  getDailyGoal,
  isAlertEnabled,
  getAlertThresholds,
  initializeMetricConfigs,
  isMetricConfigInitialized,
  type MetricConfig,
} from './MetricConfigService';
import { CHART_CONFIGS } from '../chartConfig';
import { METRIC_INIT_CONFIGS, getInitConfig } from './MetricInitConfig';
import type { MetricKey, MetricRange } from '../[metricKey]';

/**
 * Merged config từ native và init config
 */
export interface MergedMetricConfig {
  // Chart type
  chartType: 'bar' | 'area' | 'vital-range' | 'range';
  ranges: typeof CHART_CONFIGS[string]['ranges'];

  // Chart domain (Y axis)
  yDomainMin: number | null;
  yDomainMax: number | null;

  // Baseline (medical standard)
  baselineMin: number | null;
  baselineMax: number | null;

  // Daily goal
  goalValue: number | null;
  goalRanges: MetricRange[] | undefined;

  // Alert config
  isAlertEnabled: boolean;
  alertMin: number | null;
  alertMax: number | null;
}

let initializationStarted = false;

/**
 * Hook để lấy merged config cho một metric
 */
export function useMetricConfig(metricKey: string): MergedMetricConfig {
  const [nativeConfig, setNativeConfig] = useState<MetricConfig | null>(null);
  const [isLoading, setIsLoading] = useState(!isMetricConfigInitialized());

  const hardcodedConfig = CHART_CONFIGS[metricKey as MetricKey];

  // Initialize on first use
  useEffect(() => {
    if (!initializationStarted) {
      initializationStarted = true;
      initializeMetricConfigs().catch(console.error);
    }
  }, []);

  // Load native config
  useEffect(() => {
    let cancelled = false;

    const loadConfig = async () => {
      try {
        const config = await getMetricConfig(metricKey);
        if (!cancelled) {
          setNativeConfig(config);
          setIsLoading(false);
        }
      } catch (error) {
        console.error('[useMetricConfig] Failed to load config for', metricKey, error);
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadConfig();

    return () => {
      cancelled = true;
    };
  }, [metricKey]);

  // Merge configs
  const initConfig = getInitConfig(metricKey as MetricKey);

  const mergedConfig: MergedMetricConfig = {
    chartType: hardcodedConfig?.chartType ?? 'bar',
    ranges: hardcodedConfig?.ranges ?? {
      '1d': {
        totalSlots: 48,
        slotWidth: 10,
        barWidth: 8,
        dotSize: 4,
        xTickCount: 8,
        yTickCount: 5,
        xAxisLabels: [],
        chartHeight: 200,
      },
      '1w': {
        totalSlots: 7,
        slotWidth: 15,
        barWidth: 12,
        dotSize: 6,
        xTickCount: 7,
        yTickCount: 5,
        xAxisLabels: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        chartHeight: 200,
      },
      '1m': {
        totalSlots: 31,
        slotWidth: 4,
        barWidth: 3,
        dotSize: 4,
        xTickCount: 7,
        yTickCount: 5,
        xAxisLabels: [],
        chartHeight: 180,
      },
      '1y': {
        totalSlots: 12,
        slotWidth: 8,
        barWidth: 6,
        dotSize: 6,
        xTickCount: 12,
        yTickCount: 5,
        xAxisLabels: [],
        chartHeight: 180,
      },
    },

    // Chart domain - prefer native, fallback to init config
    yDomainMin: nativeConfig?.chartDomainYMin ?? initConfig?.chartDomainYMin ?? null,
    yDomainMax: nativeConfig?.chartDomainYMax ?? initConfig?.chartDomainYMax ?? null,

    // Baseline - prefer native, fallback to init config
    baselineMin: nativeConfig?.baselineMin ?? null,
    baselineMax: nativeConfig?.baselineMax ?? null,

    // Goal - prefer native
    goalValue: nativeConfig?.dailyGoal ?? null,
    goalRanges: undefined,

    // Alert config from native
    isAlertEnabled: nativeConfig?.isAlertEnabled ?? initConfig?.isAlertEnabled ?? false,
    alertMin: nativeConfig?.alertMin ?? initConfig?.alertMin ?? null,
    alertMax: nativeConfig?.alertMax ?? initConfig?.alertMax ?? null,
  };

  return mergedConfig;
}

/**
 * Hook để lấy baseline values
 */
export function useMetricBaseline(metricKey: string): { min: number | null; max: number | null } {
  const initConfig = getInitConfig(metricKey as MetricKey);
  const [baseline, setBaseline] = useState<{ min: number | null; max: number | null }>({
    min: null,
    max: null,
  });

  useEffect(() => {
    let cancelled = false;

    const loadBaseline = async () => {
      try {
        const result = await getBaseline(metricKey);
        if (!cancelled) {
          setBaseline(result);
        }
      } catch (error) {
        console.error('[useMetricBaseline] Failed for', metricKey, error);
      }
    };

    loadBaseline();

    return () => {
      cancelled = true;
    };
  }, [metricKey]);

  return baseline;
}

/**
 * Hook để lấy chart domain
 */
export function useMetricChartDomain(metricKey: string): { yMin: number | null; yMax: number | null } {
  const initConfig = getInitConfig(metricKey as MetricKey);
  const [domain, setDomain] = useState<{ yMin: number | null; yMax: number | null }>({
    yMin: initConfig?.chartDomainYMin ?? null,
    yMax: initConfig?.chartDomainYMax ?? null,
  });

  useEffect(() => {
    let cancelled = false;

    const loadDomain = async () => {
      try {
        const result = await getChartDomain(metricKey);
        if (!cancelled) {
          setDomain(result);
        }
      } catch (error) {
        console.error('[useMetricChartDomain] Failed for', metricKey, error);
      }
    };

    loadDomain();

    return () => {
      cancelled = true;
    };
  }, [metricKey]);

  return domain;
}

/**
 * Hook để lấy daily goal
 */
export function useMetricGoal(metricKey: string): number | null {
  const [goal, setGoal] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadGoal = async () => {
      try {
        const result = await getDailyGoal(metricKey);
        if (!cancelled) {
          setGoal(result);
        }
      } catch (error) {
        console.error('[useMetricGoal] Failed for', metricKey, error);
      }
    };

    loadGoal();

    return () => {
      cancelled = true;
    };
  }, [metricKey]);

  return goal;
}

/**
 * Hook để lấy alert config
 */
export function useMetricAlert(metricKey: string): {
  isEnabled: boolean;
  alertMin: number | null;
  alertMax: number | null;
} {
  const [alert, setAlert] = useState<{
    isEnabled: boolean;
    alertMin: number | null;
    alertMax: number | null;
  }>({
    isEnabled: false,
    alertMin: null,
    alertMax: null,
  });

  useEffect(() => {
    let cancelled = false;

    const loadAlert = async () => {
      try {
        const enabled = await isAlertEnabled(metricKey);
        const thresholds = await getAlertThresholds(metricKey);
        if (!cancelled) {
          setAlert({
            isEnabled: enabled,
            alertMin: thresholds.min,
            alertMax: thresholds.max,
          });
        }
      } catch (error) {
        console.error('[useMetricAlert] Failed for', metricKey, error);
      }
    };

    loadAlert();

    return () => {
      cancelled = true;
    };
  }, [metricKey]);

  return alert;
}
