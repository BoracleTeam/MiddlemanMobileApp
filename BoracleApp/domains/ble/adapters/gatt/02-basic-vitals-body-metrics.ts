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
import { normalizeUuid, type ServiceRule, UUID } from './shared';

/**
 * Group 02: Basic Vitals and Body Metrics.
 * Purpose: consumer-grade biometric streams used for trend dashboards and at-home measurements.
 *
 * BLE Mode Selection Rationale:
 * - 'notify': Unconfirmed push notifications. Ideal for high-frequency continuous monitoring
 *   where occasional data loss is acceptable (e.g., real-time heart rate during workout).
 *   The stack doesn't wait for acknowledgment, enabling higher throughput.
 *
 * - 'indicate': Confirmed push notifications. REQUIRED for spot-check measurements where:
 *   1. Data integrity is critical (medical-grade readings)
 *   2. Each measurement represents a discrete clinical event (not a stream)
 *   3. Guaranteed delivery is mandated by the BLE spec for these characteristics
 *   4. Lower frequency means confirmation overhead is negligible
 *
 * Spot-Check (indicate) vs Continuous (notify) distinction:
 * - Spot-check: Single measurement per user action (weight scale, BP cuff, thermometer)
 * - Continuous: Ongoing stream while device is active (heart rate during exercise)
 */
export const BasicVitalsServices: ServiceRule[] = [
  // Heart Rate Service (0x180D): BPM and RR interval telemetry.
  // MODE: notify - Continuous heart rate stream during exercise; high frequency,
  // data loss is acceptable; waiting for confirmation would reduce responsiveness.
  {
    serviceUUID: normalizeUuid(UUID.HEART_RATE),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.HR_MEASUREMENT),
        mode: 'notify',
        decode: decodeHeartRateMeasurement
      },
      {
        characteristicUUID: normalizeUuid(UUID.HR_SENSOR_LOCATION),
        mode: 'read',
        decode: decodeHeartRateSensorLocation
      },
    ],
  },

  // Health Thermometer Service (0x1809): body temperature measurement.
  // MODE: indicate (changed from notify)
  // Spot-check measurement. Each reading is a discrete clinical event requiring
  // guaranteed delivery confirmation. Temperature readings are infrequent and
  // any data loss could result in missing fever detection.
  {
    serviceUUID: normalizeUuid(UUID.HEALTH_THERMOMETER),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.TEMPERATURE_MEASUREMENT),
        mode: 'indicate',
        decode: decodeTemperatureMeasurement
      },
      {
        characteristicUUID: normalizeUuid(UUID.TEMPERATURE_TYPE),
        mode: 'read',
        decode: (value, ctx) => {
          const { decodeUtf8, makePayload } = require('./shared');
          return makePayload(ctx, 'TEMPERATURE', 'string', decodeUtf8(value) || 'unknown', { field: 'temperature_type' });
        },
      },
    ],
  },

  // Pulse Oximeter Service (0x1822): SpO2 and pulse-related payloads.
  // MODE: indicate (spot-check) / notify (continuous) based on characteristic type
  //
  // PLX_SPOT_CHECK_MEASUREMENT (0x2A5E): Single reading on user demand.
  // Each SpO2 spot-check represents a discrete clinical snapshot.
  // Indicate mode ensures delivery confirmation for medical-grade accuracy.
  //
  // PLX_CONTINUOUS_MEASUREMENT (0x2A5F): Ongoing oxygen saturation monitoring.
  // Used during sleep studies or respiratory therapy; continuous stream.
  // Notify mode enables higher throughput for real-time monitoring.
  {
    serviceUUID: normalizeUuid(UUID.PULSE_OXIMETER),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.PLX_SPOT_CHECK_MEASUREMENT),
        mode: 'indicate',
        decode: decodeSpO2Measurement
      },
      {
        characteristicUUID: normalizeUuid(UUID.PLX_CONTINUOUS_MEASUREMENT),
        mode: 'notify',
        decode: decodeSpO2Measurement
      },
      {
        characteristicUUID: normalizeUuid(UUID.PLX_FEATURES),
        mode: 'read',
        decode: createRawStubDecoder('SPO2', 'Decode PLX feature flags in production.')
      },
    ],
  },

  // Respiration Rate Service (0x1827): breathing rate stream.
  // MODE: notify - Continuous respiratory monitoring during sleep or general monitoring.
  // Breathing rate changes gradually; notify is sufficient for trend analysis.
  {
    serviceUUID: normalizeUuid(UUID.RESPIRATION_RATE),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.RESPIRATION_RATE_MEASUREMENT),
        mode: 'notify',
        decode: decodeRespirationRateMeasurement
      },
    ],
  },

  // Weight Scale Service (0x181D): weight readings in metric/imperial units.
  // MODE: indicate (changed from notify)
  // Spot-check measurement. Each weight reading is a discrete clinical event
  // requiring guaranteed delivery confirmation. Weight measurements are infrequent
  // (typically daily or less) and are critical for monitoring conditions like
  // heart failure, kidney disease, or weight management programs.
  {
    serviceUUID: normalizeUuid(UUID.WEIGHT_SCALE),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.WEIGHT_MEASUREMENT),
        mode: 'indicate',
        decode: decodeWeightMeasurement
      },
    ],
  },

  // Body Composition Service (0x181B): body fat/water/muscle composition channel.
  // MODE: notify (measurement) / read (feature discovery)
  // Note: Body composition measurements are typically spot-check events,
  // but the Bluetooth SIG spec defines this as notify. We follow the spec
  // and can add indicate support at the device-specific adapter level if needed.
  {
    serviceUUID: normalizeUuid(UUID.BODY_COMPOSITION),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.BODY_COMPOSITION_MEASUREMENT),
        mode: 'notify',
        decode: decodeBodyCompositionMeasurement
      },
      {
        characteristicUUID: normalizeUuid(UUID.BODY_COMPOSITION_FEATURE),
        mode: 'read',
        decode: createRawStubDecoder('BODY_COMPOSITION', 'Decode body composition feature bits in production.')
      },
    ],
  },
];
