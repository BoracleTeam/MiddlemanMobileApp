/**
 * UniversalHealthConnectAdapter — maps HealthConnectMetric → BoraclePayload.
 * Mirrors UniversalHealthKitAdapter for the Android Health Connect platform.
 *
 * Supported metrics (UPPERCASE format):
 * - Vitals: HEART_RATE, RESTING_HEART_RATE, BLOOD_PRESSURE, OXYGEN_SATURATION,
 *           BODY_TEMPERATURE, RESPIRATORY_RATE
 * - Body: WEIGHT, HEIGHT, BODY_FAT, BASAL_METABOLIC_RATE
 * - Activity: STEPS, DISTANCE, ACTIVE_CALORIES, FLOORS_CLIMBED
 * - Sleep: SLEEP
 * - Nutrition: HYDRATION
 */

import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import type { HealthConnectMetric } from '../types/HealthConnectTypes';

const HC_DEVICE_ID = 'healthconnect:android';
const HC_DEVICE_NAME = 'Health Connect (Android)';

export class UniversalHealthConnectAdapter {
  /**
   * Maps a HealthConnectMetric into the BoraclePayload V1 contract.
   * Blood pressure returns 2 records (systolic + diastolic) for proper matching.
   */
  static mapMetric(metric: HealthConnectMetric): BoraclePayload | BoraclePayload[] {
    // Blood pressure: return 2 separate records (systolic + diastolic)
    // so they can be matched by timestamp + deviceId later
    if (metric.type === 'BLOOD_PRESSURE') {
      const timestamp = metric.timestamp;
      return [
        {
          device_id: HC_DEVICE_ID,
          device_name: HC_DEVICE_NAME,
          metric_type: 'BLOOD_PRESSURE_SYSTOLIC' as any,
          payload: { value: metric.value, secondary_values: { source: metric.source ?? 'Health Connect', original_type: metric.type } },
          unit: 'mmHg',
          timestamp,
        },
        {
          device_id: HC_DEVICE_ID,
          device_name: HC_DEVICE_NAME,
          metric_type: 'BLOOD_PRESSURE_DIASTOLIC' as any,
          payload: {
            value: 'diastolicValue' in metric ? (metric as any).diastolicValue : metric.value,
            secondary_values: { source: metric.source ?? 'Health Connect', original_type: metric.type }
          },
          unit: 'mmHg',
          timestamp,
        },
      ];
    }

    // Normal single-record metrics
    const { metric_type, unit, value } = this.resolveMetricTypeAndUnit(metric);
    return {
      device_id: HC_DEVICE_ID,
      device_name: HC_DEVICE_NAME,
      metric_type: metric_type as any,
      payload: { value, secondary_values: { source: metric.source ?? 'Health Connect', original_type: metric.type } },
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
    // Blood pressure is handled above (returns array)
    if (type === 'OXYGEN_SATURATION') {
      return { metric_type: 'SPO2', unit: '%', value: metric.value };
    }
    if (type === 'BODY_TEMPERATURE') {
      return { metric_type: 'TEMPERATURE', unit: 'Celsius', value: metric.value };
    }
    if (type === 'RESPIRATORY_RATE') {
      return { metric_type: 'RESPIRATION_RATE', unit: 'br/min', value: Math.round(metric.value) };
    }

    // Body Measurement
    if (type === 'WEIGHT') {
      return { metric_type: 'WEIGHT', unit: 'kg', value: metric.value };
    }
    if (type === 'HEIGHT') {
      return { metric_type: 'HEIGHT', unit: 'm', value: metric.value };
    }
    if (type === 'BODY_FAT') {
      return { metric_type: 'BODY_FAT_PERCENTAGE', unit: '%', value: metric.value };
    }
    if (type === 'BASAL_METABOLIC_RATE') {
      return { metric_type: 'BASAL_ENERGY_BURNED', unit: 'kcal/day', value: Math.round(metric.value) };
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
    if (type === 'FLOORS_CLIMBED') {
      return { metric_type: 'FLIGHTS_CLIMBED', unit: 'count', value: Math.round(metric.value) };
    }

    // Sleep
    if (type === 'SLEEP') {
      return { metric_type: 'SLEEP_DURATION', unit: 'min', value: Math.round(metric.value) };
    }

    // Nutrition
    if (type === 'HYDRATION') {
      return { metric_type: 'HYDRATION', unit: 'mL', value: Math.round(metric.value) };
    }

    // Fallback: pass through as-is
    return { metric_type: type, unit: (metric as any).unit, value: (metric as any).value };
  }
}
