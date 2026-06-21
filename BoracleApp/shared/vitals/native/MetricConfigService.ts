/**
 * MetricConfigService - TypeScript wrapper cho MetricConfigModule native
 *
 * Cung cấp APIs để:
 * - Lấy cấu hình metric từ native database
 * - Fallback sang hardcoded defaults nếu native chưa ready
 * - Cache configs để tránh gọi native quá nhiều
 * - Tự động initialize configs khi cần
 */

import { NativeModules, Platform } from 'react-native';

const { MetricConfigModule } = NativeModules;

// Types matching Kotlin MetricConfigEntity
export interface MetricConfig {
  metricKey: string;
  isAlertEnabled: boolean;
  alertMin: number | null;
  alertMax: number | null;
  dailyGoal: number | null;
  baselineMin: number | null;
  baselineMax: number | null;
  chartDomainYMin: number | null;
  chartDomainYMax: number | null;
  updatedAt: number;
  isDirty: boolean;
}

// Fallback defaults (từ chartConfig.ts gốc)
const DEFAULT_CONFIGS: Record<string, MetricConfig> = {
  HEART_RATE: {
    metricKey: 'HEART_RATE',
    isAlertEnabled: true,
    alertMin: 50,
    alertMax: 120,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 40,
    chartDomainYMax: 180,
    updatedAt: 0,
    isDirty: false,
  },
  RESTING_HEART_RATE: {
    metricKey: 'RESTING_HEART_RATE',
    isAlertEnabled: true,
    alertMin: 40,
    alertMax: 100,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 35,
    chartDomainYMax: 140,
    updatedAt: 0,
    isDirty: false,
  },
  WALKING_HEART_RATE_AVERAGE: {
    metricKey: 'WALKING_HEART_RATE_AVERAGE',
    isAlertEnabled: true,
    alertMin: 60,
    alertMax: 150,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 50,
    chartDomainYMax: 190,
    updatedAt: 0,
    isDirty: false,
  },
  SPO2: {
    metricKey: 'SPO2',
    isAlertEnabled: true,
    alertMin: 90,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 85,
    chartDomainYMax: 100,
    updatedAt: 0,
    isDirty: false,
  },
  TEMPERATURE: {
    metricKey: 'TEMPERATURE',
    isAlertEnabled: true,
    alertMin: 35.5,
    alertMax: 38.5,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 35,
    chartDomainYMax: 42,
    updatedAt: 0,
    isDirty: false,
  },
  RESPIRATION_RATE: {
    metricKey: 'RESPIRATION_RATE',
    isAlertEnabled: true,
    alertMin: 10,
    alertMax: 25,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 8,
    chartDomainYMax: 40,
    updatedAt: 0,
    isDirty: false,
  },
  HEART_RATE_VARIABILITY_SDNN: {
    metricKey: 'HEART_RATE_VARIABILITY_SDNN',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 0,
    chartDomainYMax: 150,
    updatedAt: 0,
    isDirty: false,
  },
  BLOOD_GLUCOSE: {
    metricKey: 'BLOOD_GLUCOSE',
    isAlertEnabled: true,
    alertMin: 60,
    alertMax: 180,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 40,
    chartDomainYMax: 300,
    updatedAt: 0,
    isDirty: false,
  },
  BLOOD_PRESSURE: {
    metricKey: 'BLOOD_PRESSURE',
    isAlertEnabled: true,
    alertMin: 80,
    alertMax: 140,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 40,
    chartDomainYMax: 200,
    updatedAt: 0,
    isDirty: false,
  },
  WEIGHT: {
    metricKey: 'WEIGHT',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 40,
    chartDomainYMax: 120,
    updatedAt: 0,
    isDirty: false,
  },
  HEIGHT: {
    metricKey: 'HEIGHT',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 140,
    chartDomainYMax: 200,
    updatedAt: 0,
    isDirty: false,
  },
  BODY_MASS_INDEX: {
    metricKey: 'BODY_MASS_INDEX',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 15,
    chartDomainYMax: 40,
    updatedAt: 0,
    isDirty: false,
  },
  LEAN_BODY_MASS: {
    metricKey: 'LEAN_BODY_MASS',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 30,
    chartDomainYMax: 100,
    updatedAt: 0,
    isDirty: false,
  },
  BODY_FAT_PERCENTAGE: {
    metricKey: 'BODY_FAT_PERCENTAGE',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 5,
    chartDomainYMax: 50,
    updatedAt: 0,
    isDirty: false,
  },
  STEP_COUNT: {
    metricKey: 'STEP_COUNT',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 0,
    chartDomainYMax: 15000,
    updatedAt: 0,
    isDirty: false,
  },
  DISTANCE_WALKING_RUNNING: {
    metricKey: 'DISTANCE_WALKING_RUNNING',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 0,
    chartDomainYMax: 15000,
    updatedAt: 0,
    isDirty: false,
  },
  DISTANCE_CYCLING: {
    metricKey: 'DISTANCE_CYCLING',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 0,
    chartDomainYMax: 50000,
    updatedAt: 0,
    isDirty: false,
  },
  FLIGHTS_CLIMBED: {
    metricKey: 'FLIGHTS_CLIMBED',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 0,
    chartDomainYMax: 50,
    updatedAt: 0,
    isDirty: false,
  },
  EXERCISE_TIME: {
    metricKey: 'EXERCISE_TIME',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 0,
    chartDomainYMax: 120,
    updatedAt: 0,
    isDirty: false,
  },
  ACTIVE_ENERGY_BURNED: {
    metricKey: 'ACTIVE_ENERGY_BURNED',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 0,
    chartDomainYMax: 2000,
    updatedAt: 0,
    isDirty: false,
  },
  BASAL_ENERGY_BURNED: {
    metricKey: 'BASAL_ENERGY_BURNED',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 0,
    chartDomainYMax: 3000,
    updatedAt: 0,
    isDirty: false,
  },
  CYCLING_POWER: {
    metricKey: 'CYCLING_POWER',
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: 0,
    chartDomainYMax: 1500,
    updatedAt: 0,
    isDirty: false,
  },
};

// In-memory cache
let cachedConfigs: Map<string, MetricConfig> = new Map();
let isInitialized = false;
let initPromise: Promise<void> | null = null;

/**
 * Initialize configs in native database
 * Should be called on app start
 */
export async function initializeMetricConfigs(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      if (Platform.OS === 'android' && MetricConfigModule) {
        const count = await MetricConfigModule.initializeConfigs();
        console.log('[MetricConfig] Initialized with', count, 'configs');
        isInitialized = true;

        // Load all configs into cache
        await refreshAllConfigs();
      } else {
        console.log('[MetricConfig] Running in fallback mode (no native module)');
        // Use default configs
        Object.values(DEFAULT_CONFIGS).forEach((config) => {
          cachedConfigs.set(config.metricKey, config);
        });
      }
    } catch (error) {
      console.error('[MetricConfig] Initialize failed:', error);
      // Fallback to hardcoded defaults
      Object.values(DEFAULT_CONFIGS).forEach((config) => {
        cachedConfigs.set(config.metricKey, config);
      });
    }
  })();

  return initPromise;
}

/**
 * Refresh all configs from native database
 */
export async function refreshAllConfigs(): Promise<void> {
  try {
    if (Platform.OS === 'android' && MetricConfigModule) {
      const configs = await MetricConfigModule.getAllConfigs();
      cachedConfigs.clear();
      if (Array.isArray(configs)) {
        configs.forEach((config: MetricConfig) => {
          cachedConfigs.set(config.metricKey, config);
        });
      }
      console.log('[MetricConfig] Refreshed', cachedConfigs.size, 'configs');
    }
  } catch (error) {
    console.error('[MetricConfig] Refresh failed:', error);
  }
}

/**
 * Get config for a specific metric
 * Returns from cache if available, falls back to defaults
 */
export async function getMetricConfig(metricKey: string): Promise<MetricConfig> {
  // Check cache first
  if (cachedConfigs.has(metricKey)) {
    return cachedConfigs.get(metricKey)!;
  }

  // Try to get from native
  try {
    if (Platform.OS === 'android' && MetricConfigModule) {
      const config = await MetricConfigModule.getConfig(metricKey);
      if (config) {
        cachedConfigs.set(metricKey, config);
        return config;
      }
    }
  } catch (error) {
    console.error('[MetricConfig] getConfig failed for', metricKey, error);
  }

  // Fallback to default
  const defaultConfig = DEFAULT_CONFIGS[metricKey];
  if (defaultConfig) {
    cachedConfigs.set(metricKey, defaultConfig);
    return defaultConfig;
  }

  // Return minimal config if not found
  return {
    metricKey,
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: null,
    chartDomainYMax: null,
    updatedAt: 0,
    isDirty: false,
  };
}

/**
 * Get config synchronously (from cache or default, no native call)
 */
export function getMetricConfigSync(metricKey: string): MetricConfig {
  if (cachedConfigs.has(metricKey)) {
    return cachedConfigs.get(metricKey)!;
  }

  const defaultConfig = DEFAULT_CONFIGS[metricKey];
  if (defaultConfig) {
    return defaultConfig;
  }

  return {
    metricKey,
    isAlertEnabled: false,
    alertMin: null,
    alertMax: null,
    dailyGoal: null,
    baselineMin: null,
    baselineMax: null,
    chartDomainYMin: null,
    chartDomainYMax: null,
    updatedAt: 0,
    isDirty: false,
  };
}

/**
 * Update alert config for a metric
 */
export async function updateAlertConfig(
  metricKey: string,
  isEnabled: boolean,
  alertMin: number | null,
  alertMax: number | null
): Promise<boolean> {
  try {
    if (Platform.OS === 'android' && MetricConfigModule) {
      await MetricConfigModule.updateAlertConfig(metricKey, isEnabled, alertMin, alertMax);

      // Update cache
      const current = cachedConfigs.get(metricKey) || DEFAULT_CONFIGS[metricKey];
      cachedConfigs.set(metricKey, {
        ...current,
        metricKey,
        isAlertEnabled: isEnabled,
        alertMin,
        alertMax,
        updatedAt: Date.now(),
        isDirty: true,
      });

      return true;
    }
  } catch (error) {
    console.error('[MetricConfig] updateAlertConfig failed:', error);
  }
  return false;
}

/**
 * Update daily goal for a metric
 */
export async function updateDailyGoal(metricKey: string, dailyGoal: number | null): Promise<boolean> {
  try {
    if (Platform.OS === 'android' && MetricConfigModule) {
      await MetricConfigModule.updateDailyGoal(metricKey, dailyGoal);

      // Update cache
      const current = cachedConfigs.get(metricKey) || DEFAULT_CONFIGS[metricKey];
      cachedConfigs.set(metricKey, {
        ...current,
        metricKey,
        dailyGoal,
        updatedAt: Date.now(),
        isDirty: true,
      });

      return true;
    }
  } catch (error) {
    console.error('[MetricConfig] updateDailyGoal failed:', error);
  }
  return false;
}

/**
 * Update baseline for a metric
 */
export async function updateBaseline(
  metricKey: string,
  baselineMin: number | null,
  baselineMax: number | null
): Promise<boolean> {
  try {
    if (Platform.OS === 'android' && MetricConfigModule) {
      await MetricConfigModule.updateBaseline(metricKey, baselineMin, baselineMax);

      // Update cache
      const current = cachedConfigs.get(metricKey) || DEFAULT_CONFIGS[metricKey];
      cachedConfigs.set(metricKey, {
        ...current,
        metricKey,
        baselineMin,
        baselineMax,
        updatedAt: Date.now(),
        isDirty: true,
      });

      return true;
    }
  } catch (error) {
    console.error('[MetricConfig] updateBaseline failed:', error);
  }
  return false;
}

/**
 * Update chart domain for a metric
 */
export async function updateChartDomain(
  metricKey: string,
  yMin: number | null,
  yMax: number | null
): Promise<boolean> {
  try {
    if (Platform.OS === 'android' && MetricConfigModule) {
      await MetricConfigModule.updateChartDomain(metricKey, yMin, yMax);

      // Update cache
      const current = cachedConfigs.get(metricKey) || DEFAULT_CONFIGS[metricKey];
      cachedConfigs.set(metricKey, {
        ...current,
        metricKey,
        chartDomainYMin: yMin,
        chartDomainYMax: yMax,
        updatedAt: Date.now(),
        isDirty: true,
      });

      return true;
    }
  } catch (error) {
    console.error('[MetricConfig] updateChartDomain failed:', error);
  }
  return false;
}

/**
 * Get baseline for a metric (convenience method)
 */
export async function getBaseline(metricKey: string): Promise<{ min: number | null; max: number | null }> {
  const config = await getMetricConfig(metricKey);
  return {
    min: config.baselineMin,
    max: config.baselineMax,
  };
}

/**
 * Get chart domain for a metric (convenience method)
 */
export async function getChartDomain(metricKey: string): Promise<{ yMin: number | null; yMax: number | null }> {
  const config = await getMetricConfig(metricKey);
  return {
    yMin: config.chartDomainYMin,
    yMax: config.chartDomainYMax,
  };
}

/**
 * Get daily goal for a metric (convenience method)
 */
export async function getDailyGoal(metricKey: string): Promise<number | null> {
  const config = await getMetricConfig(metricKey);
  return config.dailyGoal;
}

/**
 * Check if metric has alert enabled
 */
export async function isAlertEnabled(metricKey: string): Promise<boolean> {
  const config = await getMetricConfig(metricKey);
  return config.isAlertEnabled;
}

/**
 * Get alert thresholds for a metric
 */
export async function getAlertThresholds(metricKey: string): Promise<{ min: number | null; max: number | null }> {
  const config = await getMetricConfig(metricKey);
  return {
    min: config.alertMin,
    max: config.alertMax,
  };
}

/**
 * Check if a value triggers an alert
 */
export async function checkAlert(metricKey: string, value: number): Promise<{
  isTriggered: boolean;
  isBelowMin: boolean;
  isAboveMax: boolean;
}> {
  try {
    if (Platform.OS === 'android' && MetricConfigModule) {
      return await MetricConfigModule.checkAlert(metricKey, value);
    }
  } catch (error) {
    console.error('[MetricConfig] checkAlert failed:', error);
  }

  // Fallback: simple check
  const config = await getMetricConfig(metricKey);
  if (!config.isAlertEnabled) {
    return { isTriggered: false, isBelowMin: false, isAboveMax: false };
  }

  const isBelowMin = config.alertMin != null && value < config.alertMin;
  const isAboveMax = config.alertMax != null && value > config.alertMax;

  return {
    isTriggered: isBelowMin || isAboveMax,
    isBelowMin,
    isAboveMax,
  };
}

/**
 * Reset all configs to defaults
 */
export async function resetToDefaults(): Promise<boolean> {
  try {
    if (Platform.OS === 'android' && MetricConfigModule) {
      await MetricConfigModule.resetToDefaults();
    }

    // Reset cache to defaults
    cachedConfigs.clear();
    Object.values(DEFAULT_CONFIGS).forEach((config) => {
      cachedConfigs.set(config.metricKey, { ...config, updatedAt: Date.now() });
    });

    return true;
  } catch (error) {
    console.error('[MetricConfig] resetToDefaults failed:', error);
    return false;
  }
}

/**
 * Get all cached configs
 */
export function getAllCachedConfigs(): Map<string, MetricConfig> {
  return new Map(cachedConfigs);
}

/**
 * Check if configs are initialized
 */
export function isMetricConfigInitialized(): boolean {
  return isInitialized || cachedConfigs.size > 0;
}

/**
 * Check if goal line should be displayed for a range
 * - SpO2 and STEP_COUNT: show on all ranges
 * - Others: only on 1w and 1m
 */
export function shouldShowGoalLine(metricKey: string, range: string): boolean {
  const config = getMetricConfigSync(metricKey);
  if (!config || config.dailyGoal == null) {
    return false;
  }

  if (metricKey === 'SPO2' || metricKey === 'STEP_COUNT') {
    return true;
  }

  return range === '1w' || range === '1m';
}
