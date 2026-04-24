/**
 * UniversalHealthConnectAdapter — maps HealthConnectMetric → BoraclePayload.
 * Mirrors UniversalHealthKitAdapter but for the Android Health Connect platform.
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

    return {
      device_id: HC_DEVICE_ID,
      device_name: HC_DEVICE_NAME,
      metric_type: metric_type as any,
      payload: {
        value,
        secondary_values: {
          source: metric.source ?? 'Health Connect',
          original_type: metric.type,
        },
      },
      unit: unit as any,
      timestamp: metric.timestamp,
    };
  }

  private static resolveMetricTypeAndUnit(
    metric: HealthConnectMetric
  ): { metric_type: string; unit: string; value: number } {
    switch (metric.type) {
      case 'HEART_RATE':
        return { metric_type: 'HEART_RATE', unit: 'bpm', value: Math.round(metric.value) };
      case 'BLOOD_PRESSURE':
        return { metric_type: 'BLOOD_PRESSURE_SYSTOLIC', unit: 'mmHg', value: metric.value };
      case 'SPO2':
        return { metric_type: 'SPO2', unit: '%', value: metric.value };
      case 'STEPS':
        return { metric_type: 'STEP_COUNT', unit: 'count', value: Math.round(metric.value) };
      case 'CALORIES':
        return { metric_type: 'ACTIVE_ENERGY_BURNED', unit: 'kcal', value: Math.round(metric.value) };
      case 'DISTANCE':
        return { metric_type: 'DISTANCE_WALKING_RUNNING', unit: 'm', value: Math.round(metric.value) };
      default:
        return { metric_type: metric.type, unit: metric.unit, value: metric.value };
    }
  }
}
