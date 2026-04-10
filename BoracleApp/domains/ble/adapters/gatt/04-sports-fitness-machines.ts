import {
  createRawStubDecoder,
  decodeCyclingPowerMeasurement,
  decodeCyclingSpeedCadenceMeasurement,
  decodeFitnessMachineTelemetry,
  decodeLocationAndNavigationMeasurement,
  decodeRunningSpeedCadenceMeasurement,
} from './decoders';
import { normalizeUuid, type ServiceRule, UUID } from './shared';

/**
 * Group 04: Sports and Fitness Machines.
 * Purpose: performance telemetry from running, cycling, location, and gym machine ecosystems.
 */
export const SportsAndFitnessServices: ServiceRule[] = [
  // Running Speed and Cadence Service (0x1814): running dynamics and cadence.
  {
    serviceUUID: normalizeUuid(UUID.RUNNING_SPEED_CADENCE),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.RSC_MEASUREMENT), mode: 'notify', decode: decodeRunningSpeedCadenceMeasurement },
      { characteristicUUID: normalizeUuid(UUID.RSC_FEATURE), mode: 'read', decode: createRawStubDecoder('RUNNING_SPEED_CADENCE', 'Decode running feature flags and supported metrics in production.') },
      { characteristicUUID: normalizeUuid(UUID.RSC_CONTROL_POINT), mode: 'read', decode: createRawStubDecoder('RUNNING_SPEED_CADENCE', 'Decode running control point commands in production.') },
    ],
  },
  // Cycling Speed and Cadence Service (0x1816): outdoor cycling cadence stream.
  {
    serviceUUID: normalizeUuid(UUID.CYCLING_SPEED_CADENCE),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.CSC_MEASUREMENT), mode: 'notify', decode: decodeCyclingSpeedCadenceMeasurement },
      { characteristicUUID: normalizeUuid(UUID.CSC_FEATURE), mode: 'read', decode: createRawStubDecoder('CYCLING_SPEED_CADENCE', 'Decode cycling cadence feature bits in production.') },
      { characteristicUUID: normalizeUuid(UUID.CSC_CONTROL_POINT), mode: 'read', decode: createRawStubDecoder('CYCLING_SPEED_CADENCE', 'Decode cycling cadence control commands in production.') },
    ],
  },
  // Cycling Power Service (0x1818): power, vector, and control channels.
  {
    serviceUUID: normalizeUuid(UUID.CYCLING_POWER),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.CYCLING_POWER_MEASUREMENT), mode: 'notify', decode: decodeCyclingPowerMeasurement },
      { characteristicUUID: normalizeUuid(UUID.CYCLING_POWER_VECTOR), mode: 'notify', decode: createRawStubDecoder('CYCLING_POWER', 'Decode power vector and crank balance in production.') },
      { characteristicUUID: normalizeUuid(UUID.CYCLING_POWER_FEATURE), mode: 'read', decode: createRawStubDecoder('CYCLING_POWER', 'Decode cycling power feature flags in production.') },
      { characteristicUUID: normalizeUuid(UUID.CYCLING_POWER_SENSOR_LOCATION), mode: 'read', decode: createRawStubDecoder('CYCLING_POWER', 'Decode cycling power sensor location in production.') },
      { characteristicUUID: normalizeUuid(UUID.CYCLING_POWER_CONTROL_POINT), mode: 'read', decode: createRawStubDecoder('CYCLING_POWER', 'Decode cycling power control point commands in production.') },
    ],
  },
  // Location and Navigation Service (0x1819): position and route telemetry.
  {
    serviceUUID: normalizeUuid(UUID.LOCATION_AND_NAVIGATION),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.LOCATION_AND_SPEED), mode: 'notify', decode: decodeLocationAndNavigationMeasurement },
      { characteristicUUID: normalizeUuid(UUID.NAVIGATION), mode: 'notify', decode: decodeLocationAndNavigationMeasurement },
      { characteristicUUID: normalizeUuid(UUID.POSITION_QUALITY), mode: 'read', decode: createRawStubDecoder('LOCATION_AND_NAVIGATION', 'Decode position quality and satellite context in production.') },
      { characteristicUUID: normalizeUuid(UUID.LN_FEATURE), mode: 'read', decode: createRawStubDecoder('LOCATION_AND_NAVIGATION', 'Decode location and navigation feature flags in production.') },
      { characteristicUUID: normalizeUuid(UUID.LN_CONTROL_POINT), mode: 'read', decode: createRawStubDecoder('LOCATION_AND_NAVIGATION', 'Decode location and navigation control commands in production.') },
    ],
  },
  // Fitness Machine Service (0x1826): treadmill, bike, rower, and trainer telemetry.
  {
    serviceUUID: normalizeUuid(UUID.FITNESS_MACHINE),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.FTMS_FEATURE), mode: 'read', decode: createRawStubDecoder('FITNESS_MACHINE', 'Decode supported machine capabilities in production.') },
      { characteristicUUID: normalizeUuid(UUID.TREADMILL_DATA), mode: 'notify', decode: decodeFitnessMachineTelemetry },
      { characteristicUUID: normalizeUuid(UUID.CROSS_TRAINER_DATA), mode: 'notify', decode: decodeFitnessMachineTelemetry },
      { characteristicUUID: normalizeUuid(UUID.STEP_CLIMBER_DATA), mode: 'notify', decode: decodeFitnessMachineTelemetry },
      { characteristicUUID: normalizeUuid(UUID.STAIR_CLIMBER_DATA), mode: 'notify', decode: decodeFitnessMachineTelemetry },
      { characteristicUUID: normalizeUuid(UUID.ROWER_DATA), mode: 'notify', decode: decodeFitnessMachineTelemetry },
      { characteristicUUID: normalizeUuid(UUID.INDOOR_BIKE_DATA), mode: 'notify', decode: decodeFitnessMachineTelemetry },
      { characteristicUUID: normalizeUuid(UUID.TRAINING_STATUS), mode: 'notify', decode: createRawStubDecoder('FITNESS_MACHINE', 'Decode workout state and training status in production.') },
      { characteristicUUID: normalizeUuid(UUID.SUPPORTED_SPEED_RANGE), mode: 'read', decode: createRawStubDecoder('FITNESS_MACHINE', 'Decode supported speed range in production.') },
      { characteristicUUID: normalizeUuid(UUID.SUPPORTED_INCLINATION_RANGE), mode: 'read', decode: createRawStubDecoder('FITNESS_MACHINE', 'Decode supported incline range in production.') },
      { characteristicUUID: normalizeUuid(UUID.SUPPORTED_RESISTANCE_LEVEL_RANGE), mode: 'read', decode: createRawStubDecoder('FITNESS_MACHINE', 'Decode supported resistance range in production.') },
      { characteristicUUID: normalizeUuid(UUID.SUPPORTED_HEART_RATE_RANGE), mode: 'read', decode: createRawStubDecoder('FITNESS_MACHINE', 'Decode supported heart-rate range in production.') },
      { characteristicUUID: normalizeUuid(UUID.SUPPORTED_POWER_RANGE), mode: 'read', decode: createRawStubDecoder('FITNESS_MACHINE', 'Decode supported power range in production.') },
      { characteristicUUID: normalizeUuid(UUID.FTMS_CONTROL_POINT), mode: 'read', decode: createRawStubDecoder('FITNESS_MACHINE', 'Decode fitness machine control commands in production.') },
      { characteristicUUID: normalizeUuid(UUID.FTMS_STATUS), mode: 'notify', decode: createRawStubDecoder('FITNESS_MACHINE', 'Decode fitness machine status updates in production.') },
    ],
  },
  // Indoor Cycling Speed and Cadence Service (0x1828): indoor bike cadence metrics.
  {
    serviceUUID: normalizeUuid(UUID.INDOOR_CYCLING_SPEED_CADENCE),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.CSC_MEASUREMENT), mode: 'notify', decode: decodeCyclingSpeedCadenceMeasurement },
      { characteristicUUID: normalizeUuid(UUID.CSC_FEATURE), mode: 'read', decode: createRawStubDecoder('INDOOR_CYCLING_SPEED_CADENCE', 'Decode indoor cycling cadence support in production.') },
    ],
  },
];
