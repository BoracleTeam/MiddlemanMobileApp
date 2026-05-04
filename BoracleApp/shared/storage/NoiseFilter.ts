/**
 * Noise Filtering Utilities
 *
 * Replicates the physiological plausibility checks from BoraclePlatform's
 * PerSourceAggregationService.java.
 *
 * These filters are applied BEFORE the resolution policy.
 * Any value outside the acceptable range is considered physiologically implausible
 * and is dropped from the local resolution pipeline.
 *
 * Reference: BoraclePlatform/storage-service/.../PerSourceAggregationService.java
 *   isPhysiologicallyPlausible() method (lines 59-69)
 */

export type MetricKey = string;

export interface PlausibilityRule {
  min: number;
  max: number;
  label: string;
}

export const PHYSIOLOGICAL_RULES: Record<MetricKey, PlausibilityRule> = {
  // Heart rate metrics — BPM range
  HEART_RATE:                   { min: 25,    max: 250,   label: 'heart_rate' },
  RESTING_HEART_RATE:           { min: 25,    max: 250,   label: 'resting_heart_rate' },
  WALKING_HEART_RATE_AVERAGE:   { min: 40,    max: 250,   label: 'walking_heart_rate_average' },
  HEART_RATE_VARIABILITY_SDNN:  { min: 0,     max: 300,   label: 'heart_rate_variability_sdnn' },

  // Blood oxygen
  SPO2:                         { min: 70,    max: 100,   label: 'spo2' },

  // Blood pressure — mmHg
  BLOOD_PRESSURE:               { min: 50,    max: 250,   label: 'blood_pressure' },
  BLOOD_PRESSURE_SYSTOLIC:      { min: 50,    max: 250,   label: 'systolic_bp' },
  BLOOD_PRESSURE_DIASTOLIC:     { min: 30,    max: 150,   label: 'diastolic_bp' },

  // Temperature — Celsius
  TEMPERATURE:                  { min: 30.0,  max: 45.0,  label: 'temperature' },

  // Blood glucose — mg/dL
  BLOOD_GLUCOSE:                { min: 20,    max: 600,   label: 'blood_glucose' },

  // Body composition
  WEIGHT:                       { min: 20,    max: 300,   label: 'weight' },
  BODY_MASS_INDEX:              { min: 10,    max: 60,    label: 'bmi' },
  BODY_FAT_PERCENTAGE:          { min: 1,     max: 60,    label: 'body_fat_percentage' },
  LEAN_BODY_MASS:               { min: 20,    max: 200,   label: 'lean_body_mass' },
  HEIGHT:                       { min: 50,    max: 250,   label: 'height' },

  // Sleep
  SLEEP_HOURS:                  { min: 0,     max: 24,    label: 'sleep_hours' },
  SLEEP_DURATION:               { min: 0,     max: 24,    label: 'sleep_duration' },

  // Activity
  STEP_COUNT:                   { min: 0,     max: 100000, label: 'steps' },
  RESPIRATION_RATE:             { min: 5,     max: 60,    label: 'respiratory_rate' },
  ACTIVE_ENERGY_BURNED:         { min: 0,     max: 10000, label: 'active_energy_burned' },
  DISTANCE_WALKING_RUNNING:     { min: 0,     max: 100000, label: 'distance_walking_running' },
  DISTANCE_CYCLING:             { min: 0,     max: 500000, label: 'distance_cycling' },
  FLIGHTS_CLIMBED:              { min: 0,     max: 500,   label: 'flights_climbed' },
  BASAL_ENERGY_BURNED:         { min: 0,     max: 10000, label: 'basal_energy_burned' },
  EXERCISE_TIME:                { min: 0,     max: 1440,  label: 'exercise_time' },
  CYCLING_POWER:                { min: 0,     max: 2000,  label: 'cycling_power' },
};

/**
 * Checks if a value is physiologically plausible for the given metric.
 *
 * Returns:
 *  - { ok: true } if the value is within acceptable range
 *  - { ok: false, reason: string } if the value is outside range
 */
export function isPhysiologicallyPlausible(
  metricKey: MetricKey,
  value: number,
): { ok: true } | { ok: false; reason: string } {
  if (!Number.isFinite(value)) {
    return { ok: false, reason: 'VALUE_NOT_FINITE' };
  }

  // Normalize metric key to uppercase for lookup
  // Handles BE snake_case names as aliases for PascalCase keys
  const normalized = normalizeMetricKey(metricKey);
  const rule = PHYSIOLOGICAL_RULES[normalized];
  if (!rule) {
    // Unknown metric — accept all finite values (matches BE: "default -> true")
    return { ok: true };
  }

  if (value < rule.min || value > rule.max) {
    return {
      ok: false,
      reason: `OUTSIDE_RANGE_${rule.label}_${rule.min}_${rule.max}`,
    };
  }

  return { ok: true };
}

/** Normalizes BE snake_case metric names to PascalCase keys for PHYSIOLOGICAL_RULES lookup. */
function normalizeMetricKey(key: string): MetricKey {
  const lower = (key ?? '').toUpperCase().trim();
  const aliasMap: Record<string, MetricKey> = {
    // Blood oxygen
    'SPO2':                         'SPO2',
    'OXYGEN_SATURATION':            'SPO2',
    // Heart rate
    'HEART_RATE':                   'HEART_RATE',
    'RESTING_HEART_RATE':            'RESTING_HEART_RATE',
    'WALKING_HEART_RATE_AVERAGE':    'WALKING_HEART_RATE_AVERAGE',
    'HEART_RATE_VARIABILITY_SDNN':  'HEART_RATE_VARIABILITY_SDNN',
    'HRV_RMSSD':                    'HEART_RATE_VARIABILITY_SDNN',
    'HRV_SDNN':                     'HEART_RATE_VARIABILITY_SDNN',
    // Blood pressure
    'BLOOD_PRESSURE':               'BLOOD_PRESSURE',
    'BLOOD_PRESSURE_SYSTOLIC':      'BLOOD_PRESSURE_SYSTOLIC',
    'SYSTOLIC_BP':                  'BLOOD_PRESSURE_SYSTOLIC',
    'SYSTOLIC':                     'BLOOD_PRESSURE_SYSTOLIC',
    'BLOOD_PRESSURE_DIASTOLIC':     'BLOOD_PRESSURE_DIASTOLIC',
    'DIASTOLIC_BP':                 'BLOOD_PRESSURE_DIASTOLIC',
    'DIASTOLIC':                    'BLOOD_PRESSURE_DIASTOLIC',
    // Temperature
    'TEMPERATURE':                  'TEMPERATURE',
    'BODY_TEMPERATURE':             'TEMPERATURE',
    'SKIN_TEMPERATURE':             'TEMPERATURE',
    // Sleep
    'SLEEP_HOURS':                  'SLEEP_HOURS',
    'SLEEP_DURATION':               'SLEEP_DURATION',
    // Activity
    'STEP_COUNT':                   'STEP_COUNT',
    'STEPS':                        'STEP_COUNT',
    'ACTIVE_ENERGY_BURNED':         'ACTIVE_ENERGY_BURNED',
    'EXERCISE_ENERGY':              'ACTIVE_ENERGY_BURNED',
    'RESPIRATION_RATE':             'RESPIRATION_RATE',
    'BREATHING_RATE':               'RESPIRATION_RATE',
    // Distance
    'DISTANCE_WALKING_RUNNING':     'DISTANCE_WALKING_RUNNING',
    'DISTANCE_CYCLING':             'DISTANCE_CYCLING',
  };
  return aliasMap[lower] ?? (lower as MetricKey);
}

/**
 * Estimates a confidence score (0.0–1.0) for a raw payload based on
 * the source device type.
 *
 * Mirrors the BE confidence scoring logic from TransformationService,
 * but simplified for mobile context where we don't have full sensor metadata.
 *
 * Source priority (lower = more trusted):
 *  MEDICAL_DEVICE       → 1.0  (e.g. ECG, medical-grade pulse oximeter)
 *  CERTIFIED_WEARABLE   → 0.9  (e.g. Apple Watch, Samsung Galaxy Watch)
 *  BLE_DIRECT           → 0.8  (direct BLE connection, e.g. Polar H10)
 *  HEALTH_KIT           → 0.7  (Apple HealthKit aggregation)
 *  HEALTH_CONNECT       → 0.65 (Google Health Connect)
 *  MANUAL               → 0.5  (user-entered values)
 *  UNKNOWN              → 0.4
 */
export function estimateConfidenceScore(deviceId: string): number {
  if (!deviceId) return 0.4;

  const id = deviceId.toUpperCase();

  // BLE direct devices (Polar H10, etc.) — typically health-grade sensors
  if (id.startsWith('BLE:') || id.startsWith('POLAR:') || id.startsWith('Wahoo:')) {
    return 0.85;
  }

  // Apple HealthKit
  if (id.startsWith('HEALTHKIT:')) {
    return 0.7;
  }

  // Google Health Connect
  if (id.startsWith('HEALTHCONNECT:')) {
    return 0.65;
  }

  // Known wearable brands
  const wearablePatterns = [
    'APPLE WATCH', 'GALAXY WATCH', 'FITBIT', 'GARMIN', 'WHOOP',
    'SAMSUNG HEALTH', 'WEAR OS', 'WEAROS', 'MI BAND', 'HUAWEI HEALTH',
  ];
  if (wearablePatterns.some((p) => id.includes(p))) {
    return 0.85;
  }

  // Manual entry patterns
  if (id.includes('MANUAL') || id.includes('USER_ENTERED')) {
    return 0.5;
  }

  return 0.6;
}

/**
 * Parses the device_id to extract a normalized source label.
 * Mirrors BE's normalizeSource() in StorageService.java.
 */
export function normalizeSource(deviceId: string): string {
  if (!deviceId) return 'UNKNOWN';

  const id = deviceId.toUpperCase().trim();

  if (id.startsWith('HEALTHKIT:')) return 'HEALTH_KIT';
  if (id.startsWith('HEALTHCONNECT:')) return 'HEALTH_CONNECT';
  if (id.startsWith('BLE:')) return 'BLE';
  if (id.startsWith('POLAR:')) return 'POLAR';
  if (id.startsWith('WAHOO:')) return 'WAHOO';
  if (id.includes('MANUAL') || id.includes('USER_ENTERED')) return 'MANUAL';

  // Check device name for known brands
  return 'WEARABLE';
}
