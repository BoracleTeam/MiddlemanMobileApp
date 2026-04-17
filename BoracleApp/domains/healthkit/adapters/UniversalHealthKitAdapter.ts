import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';

export type HKQuantityTypeIdentifier = string;

export const QUANTITY_TYPES: HKQuantityTypeIdentifier[] = [
  'HKQuantityTypeIdentifierHeartRate',
  'HKQuantityTypeIdentifierBloodPressureSystolic',
  'HKQuantityTypeIdentifierBloodPressureDiastolic',
  'HKQuantityTypeIdentifierOxygenSaturation',
  'HKQuantityTypeIdentifierBodyTemperature',
  'HKQuantityTypeIdentifierRespiratoryRate',
  'HKQuantityTypeIdentifierBodyMass',
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
  'HKQuantityTypeIdentifierDistanceCycling',
  'HKQuantityTypeIdentifierActiveEnergyBurned',
  'HKQuantityTypeIdentifierBasalEnergyBurned',
  'HKQuantityTypeIdentifierFlightsClimbed',
  'HKQuantityTypeIdentifierHeartRateVariabilitySDNN',
  'HKQuantityTypeIdentifierRestingHeartRate',
  'HKQuantityTypeIdentifierWalkingHeartRateAverage',
  'HKQuantityTypeIdentifierBloodGlucose',
  'HKQuantityTypeIdentifierHeight',
  'HKQuantityTypeIdentifierLeanBodyMass',
  'HKQuantityTypeIdentifierBodyFatPercentage',
  'HKQuantityTypeIdentifierBodyMassIndex',
  'HKQuantityTypeIdentifierAppleExerciseTime',
];

export type HealthKitQuantitySample = {
  id: string;
  quantityType: string;
  startDate: string;
  endDate: string;
  quantity: number;
  metadata?: Record<string, any>;
  device?: {
    name?: string;
    manufacturer?: string;
    model?: string;
    hardwareVersion?: string;
    softwareVersion?: string;
  };
};

export class UniversalHealthKitAdapter {
  static getAppleHealthUnitForType(typeId: HKQuantityTypeIdentifier): string | undefined {
    switch (typeId) {
      case 'HKQuantityTypeIdentifierHeartRate': return 'count/min';
      case 'HKQuantityTypeIdentifierRestingHeartRate': return 'count/min';
      case 'HKQuantityTypeIdentifierWalkingHeartRateAverage': return 'count/min';
      case 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN': return 'ms';
      case 'HKQuantityTypeIdentifierBloodPressureSystolic': return 'mmHg';
      case 'HKQuantityTypeIdentifierBloodPressureDiastolic': return 'mmHg';
      case 'HKQuantityTypeIdentifierBloodGlucose': return 'mg/dL';
      case 'HKQuantityTypeIdentifierOxygenSaturation': return '%';
      case 'HKQuantityTypeIdentifierBodyTemperature': return 'degC';
      case 'HKQuantityTypeIdentifierActiveEnergyBurned': return 'kcal';
      case 'HKQuantityTypeIdentifierBasalEnergyBurned': return 'kcal';
      case 'HKQuantityTypeIdentifierRespiratoryRate': return 'count/min';
      case 'HKQuantityTypeIdentifierBodyMass': return 'kg';
      case 'HKQuantityTypeIdentifierLeanBodyMass': return 'kg';
      case 'HKQuantityTypeIdentifierBodyFatPercentage': return '%';
      case 'HKQuantityTypeIdentifierBodyMassIndex': return undefined;
      case 'HKQuantityTypeIdentifierStepCount': return 'count';
      case 'HKQuantityTypeIdentifierDistanceWalkingRunning': return 'm';
      case 'HKQuantityTypeIdentifierDistanceCycling': return 'm';
      case 'HKQuantityTypeIdentifierFlightsClimbed': return 'count';
      case 'HKQuantityTypeIdentifierHeight': return 'm';
      case 'HKQuantityTypeIdentifierAppleExerciseTime': return 'min';
      default: return undefined;
    }
  }

  /**
   * Maps a direct HealthKit Quantity Sample object into the BoraclePayload V1 contract.
   */
  static mapQuantitySample(
    typeId: string,
    sample: HealthKitQuantitySample
  ): BoraclePayload {
    const timestampMs = new Date(sample.startDate).getTime();

    const deviceName = sample.device?.name
      ? `${sample.device.name} (${sample.device.model || 'Unknown'})`
      : 'Apple Health';

    // Unique synthetic device_id using the device name to differentiate where the data came from
    const deviceIdRaw = sample.device?.name ? sample.device.name.toLowerCase().replace(/[^a-z0-9]/g, '_') : 'ios';
    const device_id = `healthkit:${deviceIdRaw}`;

    const { metric_type, unit, value } = this.resolveMetricTypeAndUnit(
      typeId,
      sample.quantity
    );

    const payloadObj = {
      value,
      secondary_values: {
        vendor_metric_key: typeId,
        sensor_type: sample.device?.model || 'system_api',
        hk_end_date: sample.endDate,
        hk_was_user_entered: sample.metadata?.HKWasUserEntered === true,
        ...sample.metadata,
      },
      raw_bytes: '',
    };

    return {
      device_id,
      device_name: deviceName,
      metric_type: metric_type as any,
      payload: payloadObj,
      unit: unit as any,
      timestamp: Number.isNaN(timestampMs) ? Date.now() : timestampMs,
    };
  }

  private static resolveMetricTypeAndUnit(typeId: string, rawValue: number): { metric_type: string; unit: BoraclePayload['unit']; value: number } {
    switch (typeId) {
      case 'HKQuantityTypeIdentifierHeartRate':
        return { metric_type: 'HEART_RATE', unit: 'bpm', value: Math.round(rawValue) };
      case 'HKQuantityTypeIdentifierRestingHeartRate':
        return { metric_type: 'RESTING_HEART_RATE', unit: 'bpm', value: Math.round(rawValue) };
      case 'HKQuantityTypeIdentifierWalkingHeartRateAverage':
        return { metric_type: 'WALKING_HEART_RATE_AVERAGE', unit: 'bpm', value: Math.round(rawValue) };
      case 'HKQuantityTypeIdentifierBloodPressureSystolic':
        return { metric_type: 'BLOOD_PRESSURE_SYSTOLIC', unit: 'mmHg', value: rawValue };
      case 'HKQuantityTypeIdentifierBloodPressureDiastolic':
        return { metric_type: 'BLOOD_PRESSURE_DIASTOLIC', unit: 'mmHg', value: rawValue };
      case 'HKQuantityTypeIdentifierOxygenSaturation':
        return { metric_type: 'SPO2', unit: '%', value: Number((rawValue * 100).toFixed(1)) };
      case 'HKQuantityTypeIdentifierBodyTemperature':
        return { metric_type: 'TEMPERATURE', unit: 'Celsius', value: Number(rawValue.toFixed(2)) };
      case 'HKQuantityTypeIdentifierRespiratoryRate':
        return { metric_type: 'RESPIRATION_RATE', unit: 'br/min', value: Math.round(rawValue) };
      case 'HKQuantityTypeIdentifierBodyMass':
        return { metric_type: 'WEIGHT', unit: 'kg', value: Number(rawValue.toFixed(2)) };
      case 'HKQuantityTypeIdentifierLeanBodyMass':
        return { metric_type: 'LEAN_BODY_MASS', unit: 'kg', value: Number(rawValue.toFixed(2)) };
      case 'HKQuantityTypeIdentifierBodyFatPercentage':
        return { metric_type: 'BODY_FAT_PERCENTAGE', unit: '%', value: Number((rawValue * 100).toFixed(1)) };
      case 'HKQuantityTypeIdentifierBodyMassIndex':
        return { metric_type: 'BODY_MASS_INDEX', unit: 'raw', value: Number(rawValue.toFixed(1)) };
      case 'HKQuantityTypeIdentifierHeight':
        return { metric_type: 'HEIGHT', unit: 'raw', value: Number(rawValue.toFixed(2)) }; // usually comes usually in meters from healthkit JS
      case 'HKQuantityTypeIdentifierStepCount':
        return { metric_type: 'STEP_COUNT', unit: 'count' as any, value: Math.round(rawValue) };
      case 'HKQuantityTypeIdentifierDistanceWalkingRunning':
      case 'HKQuantityTypeIdentifierDistanceCycling':
        return { metric_type: typeId === 'HKQuantityTypeIdentifierDistanceCycling' ? 'DISTANCE_CYCLING' : 'DISTANCE_WALKING_RUNNING', unit: 'm' as any, value: Math.round(rawValue) };
      case 'HKQuantityTypeIdentifierFlightsClimbed':
        return { metric_type: 'FLIGHTS_CLIMBED', unit: 'count' as any, value: Math.round(rawValue) };
      case 'HKQuantityTypeIdentifierActiveEnergyBurned':
      case 'HKQuantityTypeIdentifierBasalEnergyBurned':
        return { metric_type: typeId.includes('Active') ? 'ACTIVE_ENERGY_BURNED' : 'BASAL_ENERGY_BURNED', unit: 'kcal', value: Math.round(rawValue) };
      case 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN':
        return { metric_type: 'HEART_RATE_VARIABILITY_SDNN', unit: 'ms' as any, value: Number(rawValue.toFixed(2)) };
      case 'HKQuantityTypeIdentifierBloodGlucose':
        // HK sometimes returns in mg/dL or mmol/L depending on preferences. Let's assume mg/dL or let mapper normalize. 
        // We'll leave it as raw and assign value.
        return { metric_type: 'BLOOD_GLUCOSE', unit: 'mg/dL', value: Number(rawValue.toFixed(1)) };
      case 'HKQuantityTypeIdentifierAppleExerciseTime':
        return { metric_type: 'EXERCISE_TIME', unit: 'raw', value: Math.round(rawValue) };
      default:
        return { metric_type: typeId, unit: 'raw', value: rawValue };
    }
  }
}
