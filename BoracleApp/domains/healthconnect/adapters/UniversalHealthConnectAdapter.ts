/**
 * UniversalHealthConnectAdapter — maps HealthConnectMetric → BoraclePayload.
 * Mirrors UniversalHealthKitAdapter for the Android Health Connect platform.
 *
 * Supported metrics:
 * - Vitals: HEART_RATE, RESTING_HEART_RATE, HEART_RATE_VARIABILITY, BLOOD_PRESSURE,
 *           SPO2, BODY_TEMPERATURE, RESPIRATORY_RATE
 * - Body: WEIGHT, HEIGHT, BODY_FAT_PERCENTAGE, BODY_MASS_INDEX, LEAN_BODY_MASS,
 *         BASAL_METABOLIC_RATE
 * - Activity: STEPS, DISTANCE, ACTIVE_CALORIES, BASAL_CALORIES, FLOORS_CLIMBED
 * - Sleep: SLEEP
 * - Nutrition: HYDRATION
 */

import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';

import type { HealthConnectMetric } from '../services/HealthConnectService';

const HC_DEVICE_ID = 'healthconnect:android';
const HC_DEVICE_NAME = 'Health Connect (Android)';

export class UniversalHealthConnectAdapter {
  /**
   * Maps a HealthConnectMetric into the BoraclePayload V1 contract.
   */
  static mapMetric(metric: HealthConnectMetric): BoraclePayload {
    const { metric_type, unit, value } = this.resolveMetricTypeAndUnit(metric);
    const secondaryValues: Record<string, unknown> = {
      source: metric.source ?? 'Health Connect',
      original_type: metric.type,
    };

    // Blood pressure: store diastolic as secondary value
    if (metric.type === 'BLOOD_PRESSURE' && 'secondaryValue' in metric && metric.secondaryValue != null) {
      secondaryValues.diastolic = metric.secondaryValue;
    }

    // Sleep: store sleep stage as secondary value
    if (metric.type === 'SLEEP' && 'sleepStage' in metric && metric.sleepStage) {
      secondaryValues.sleep_stage = metric.sleepStage;
    }

    return {
      device_id: HC_DEVICE_ID,
      device_name: HC_DEVICE_NAME,
      metric_type: metric_type as any,
      payload: {
        value,
        secondary_values: secondaryValues,
      },
      unit: unit as any,
      timestamp: metric.timestamp,
    };
  }

  private static resolveMetricTypeAndUnit(
    metric: HealthConnectMetric
  ): { metric_type: string; unit: string; value: number } {
    const type = metric.type;

    // Vitals
    if (type === 'HEART_RATE') {
      return { metric_type: 'HEART_RATE', unit: 'bpm', value: Math.round(metric.value) };
    }
    if (type === 'RESTING_HEART_RATE') {
      return { metric_type: 'RESTING_HEART_RATE', unit: 'bpm', value: Math.round(metric.value) };
    }
    if (type === 'HEART_RATE_VARIABILITY') {
      return { metric_type: 'HEART_RATE_VARIABILITY', unit: 'ms', value: metric.value };
    }
    if (type === 'BLOOD_PRESSURE') {
      return { metric_type: 'BLOOD_PRESSURE_SYSTOLIC', unit: 'mmHg', value: metric.value };
    }
    if (type === 'SPO2') {
      return { metric_type: 'SPO2', unit: '%', value: metric.value };
    }
    if (type === 'BODY_TEMPERATURE') {
      return { metric_type: 'BODY_TEMPERATURE', unit: 'Celsius', value: metric.value };
    }
    if (type === 'RESPIRATORY_RATE') {
      return { metric_type: 'RESPIRATORY_RATE', unit: 'br/min', value: Math.round(metric.value) };
    }

    // Body Measurement
    if (type === 'WEIGHT') {
      return { metric_type: 'WEIGHT', unit: 'kg', value: metric.value };
    }
    if (type === 'HEIGHT') {
      return { metric_type: 'HEIGHT', unit: 'm', value: metric.value };
    }
    if (type === 'BODY_FAT_PERCENTAGE') {
      return { metric_type: 'BODY_FAT_PERCENTAGE', unit: '%', value: metric.value };
    }
    if (type === 'BODY_MASS_INDEX') {
      return { metric_type: 'BODY_MASS_INDEX', unit: 'raw', value: metric.value };
    }
    if (type === 'LEAN_BODY_MASS') {
      return { metric_type: 'LEAN_BODY_MASS', unit: 'kg', value: metric.value };
    }
    if (type === 'BASAL_METABOLIC_RATE') {
      return { metric_type: 'BASAL_METABOLIC_RATE', unit: 'kcal/day', value: Math.round(metric.value) };
    }

    // Activity
    if (type === 'STEPS') {
      return { metric_type: 'STEP_COUNT', unit: 'count', value: Math.round(metric.value) };
    }
    if (type === 'DISTANCE') {
      return { metric_type: 'DISTANCE_WALKING_RUNNING', unit: 'm', value: Math.round(metric.value) };
    }
    if (type === 'ACTIVE_CALORIES') {
      return { metric_type: 'ACTIVE_ENERGY_BURNED', unit: 'kcal', value: Math.round(metric.value) };
    }
    if (type === 'BASAL_CALORIES') {
      return { metric_type: 'BASAL_ENERGY_BURNED', unit: 'kcal', value: Math.round(metric.value) };
    }
    if (type === 'FLOORS_CLIMBED') {
      return { metric_type: 'FLOORS_CLIMBED', unit: 'count', value: Math.round(metric.value) };
    }

    // Sleep
    if (type === 'SLEEP') {
      return { metric_type: 'SLEEP_DURATION', unit: 'min', value: Math.round(metric.value) };
    }

    // Nutrition
    if (type === 'HYDRATION') {
      return { metric_type: 'HYDRATION', unit: 'mL', value: Math.round(metric.value) };
    }

    // Fallback
    return { metric_type: type, unit: (metric as any).unit, value: (metric as any).value };
  }
}
