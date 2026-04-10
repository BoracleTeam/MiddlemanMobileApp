import {
  createRawStubDecoder,
  decodeBodyCompositionMeasurement,
  decodeHeartRateMeasurement,
  decodeHeartRateSensorLocation,
  decodeRespirationRateMeasurement,
  decodeSpO2Measurement,
  decodeTemperatureMeasurement,
  decodeWeightMeasurement,
} from './decoders';
import { decodeUtf8, makePayload, normalizeUuid, type ServiceRule, UUID } from './shared';

/**
 * Group 02: Basic Vitals and Body Metrics.
 * Purpose: consumer-grade biometric streams used for trend dashboards and at-home measurements.
 */
export const BasicVitalsServices: ServiceRule[] = [
  // Heart Rate Service (0x180D): BPM and RR interval telemetry.
  {
    serviceUUID: normalizeUuid(UUID.HEART_RATE),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.HR_MEASUREMENT), mode: 'notify', decode: decodeHeartRateMeasurement },
      { characteristicUUID: normalizeUuid(UUID.HR_SENSOR_LOCATION), mode: 'read', decode: decodeHeartRateSensorLocation },
    ],
  },
  // Health Thermometer Service (0x1809): body temperature and measurement type.
  {
    serviceUUID: normalizeUuid(UUID.HEALTH_THERMOMETER),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.TEMPERATURE_MEASUREMENT), mode: 'notify', decode: decodeTemperatureMeasurement },
      {
        characteristicUUID: normalizeUuid(UUID.TEMPERATURE_TYPE),
        mode: 'read',
        decode: (value, ctx) => makePayload(ctx, 'TEMPERATURE', 'string', decodeUtf8(value) || 'unknown', { field: 'temperature_type' }),
      },
    ],
  },
  // Pulse Oximeter Service (0x1822): SpO2 and pulse-related payloads.
  {
    serviceUUID: normalizeUuid(UUID.PULSE_OXIMETER),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.PLX_SPOT_CHECK_MEASUREMENT), mode: 'notify', decode: decodeSpO2Measurement },
      { characteristicUUID: normalizeUuid(UUID.PLX_CONTINUOUS_MEASUREMENT), mode: 'notify', decode: decodeSpO2Measurement },
      { characteristicUUID: normalizeUuid(UUID.PLX_FEATURES), mode: 'read', decode: createRawStubDecoder('SPO2', 'Decode PLX feature flags in production.') },
    ],
  },
  // Respiration Rate Service (0x1827): breathing rate stream.
  {
    serviceUUID: normalizeUuid(UUID.RESPIRATION_RATE),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.RESPIRATION_RATE_MEASUREMENT), mode: 'notify', decode: decodeRespirationRateMeasurement },
    ],
  },
  // Weight Scale Service (0x181D): weight readings in metric/imperial units.
  {
    serviceUUID: normalizeUuid(UUID.WEIGHT_SCALE),
    characteristics: [{ characteristicUUID: normalizeUuid(UUID.WEIGHT_MEASUREMENT), mode: 'notify', decode: decodeWeightMeasurement }],
  },
  // Body Composition Service (0x181B): body fat/water/muscle composition channel.
  {
    serviceUUID: normalizeUuid(UUID.BODY_COMPOSITION),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.BODY_COMPOSITION_MEASUREMENT), mode: 'notify', decode: decodeBodyCompositionMeasurement },
      { characteristicUUID: normalizeUuid(UUID.BODY_COMPOSITION_FEATURE), mode: 'read', decode: createRawStubDecoder('BODY_COMPOSITION', 'Decode body composition feature bits in production.') },
    ],
  },
];
