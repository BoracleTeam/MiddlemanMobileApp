import {
  createRawStubDecoder,
  decodeBloodGlucoseMeasurement,
  decodeBloodPressureMeasurement,
  decodeContinuousGlucoseMonitoringMeasurement,
  decodeInsulinDeliveryTelemetry,
  decodeMedicationDeliveryTelemetry,
} from './decoders';
import { normalizeUuid, type ServiceRule, UUID } from './shared';

/**
 * Group 03: Clinical, Chronic Care, and Drug Delivery.
 * Purpose: medical-grade telemetry and therapeutic delivery channels for chronic care workflows.
 *
 * BLE Mode Selection Rationale:
 * - Clinical measurements (blood pressure, glucose) use indicate/notify based on
 *   the Bluetooth SIG specification and clinical requirements.
 * - Drug delivery characteristics are typically read-based for on-demand status queries.
 */
export const ClinicalAndDeliveryServices: ServiceRule[] = [
  // Blood Pressure Service (0x1810): cuff or monitor blood pressure measurements.
  // MODE: indicate (changed from notify)
  // Spot-check measurement. Blood pressure readings are critical clinical data points
  // requiring guaranteed delivery confirmation. Each reading represents a discrete
  // medical event used for hypertension diagnosis and monitoring. The indicate mode
  // ensures the GATT server receives acknowledgment before considering the measurement delivered.
  {
    serviceUUID: normalizeUuid(UUID.BLOOD_PRESSURE),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.BLOOD_PRESSURE_MEASUREMENT),
        mode: 'indicate',
        decode: decodeBloodPressureMeasurement
      },
      {
        characteristicUUID: normalizeUuid(UUID.BLOOD_PRESSURE_FEATURE),
        mode: 'read',
        decode: createRawStubDecoder('BLOOD_PRESSURE', 'Decode blood pressure feature bits in production.')
      },
    ],
  },

  // Blood Glucose Service (0x1808): finger-stick glucose values and context.
  // MODE: notify - Glucose measurements are notified when available on the device.
  // Note: Some devices use indicate; this should be configured at the device adapter level
  // based on the specific hardware's GATT properties.
  {
    serviceUUID: normalizeUuid(UUID.BLOOD_GLUCOSE),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.GLUCOSE_MEASUREMENT),
        mode: 'notify',
        decode: decodeBloodGlucoseMeasurement
      },
      {
        characteristicUUID: normalizeUuid(UUID.GLUCOSE_MEASUREMENT_CONTEXT),
        mode: 'notify',
        decode: decodeBloodGlucoseMeasurement
      },
      {
        characteristicUUID: normalizeUuid(UUID.GLUCOSE_FEATURE),
        mode: 'read',
        decode: createRawStubDecoder('BLOOD_GLUCOSE', 'Decode glucose feature bits in production.')
      },
    ],
  },

  // Continuous Glucose Monitoring Service (0x183A): real-time glucose trends.
  // MODE: notify - Continuous glucose monitoring streams data at regular intervals.
  // This is a continuous data stream, not a spot-check, so notify mode is appropriate.
  {
    serviceUUID: normalizeUuid(UUID.CONTINUOUS_GLUCOSE_MONITORING),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.CGM_MEASUREMENT),
        mode: 'notify',
        decode: decodeContinuousGlucoseMonitoringMeasurement
      },
      {
        characteristicUUID: normalizeUuid(UUID.CGM_FEATURE),
        mode: 'read',
        decode: createRawStubDecoder('CONTINUOUS_GLUCOSE_MONITORING', 'Decode CGM feature bits in production.')
      },
      {
        characteristicUUID: normalizeUuid(UUID.CGM_STATUS),
        mode: 'read',
        decode: createRawStubDecoder('CONTINUOUS_GLUCOSE_MONITORING', 'Decode CGM status in production.')
      },
      {
        characteristicUUID: normalizeUuid(UUID.CGM_SESSION_START_TIME),
        mode: 'read',
        decode: createRawStubDecoder('CONTINUOUS_GLUCOSE_MONITORING', 'Decode CGM session start time in production.')
      },
      {
        characteristicUUID: normalizeUuid(UUID.CGM_SESSION_RUN_TIME),
        mode: 'read',
        decode: createRawStubDecoder('CONTINUOUS_GLUCOSE_MONITORING', 'Decode CGM session runtime in production.')
      },
      {
        characteristicUUID: normalizeUuid(UUID.CGM_CONTROL_POINT),
        mode: 'read',
        decode: createRawStubDecoder('CONTINUOUS_GLUCOSE_MONITORING', 'CGM control point is write-oriented; keep this stub for discovery only.')
      },
    ],
  },

  // Insulin Delivery Service (0x183B): pump command and status telemetry.
  // MODE: read - On-demand status queries for pump telemetry.
  // Insulin pumps typically expose status on-demand rather than continuously streaming.
  {
    serviceUUID: normalizeUuid(UUID.INSULIN_DELIVERY),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.INSULIN_DELIVERY_COMMAND),
        mode: 'read',
        decode: decodeInsulinDeliveryTelemetry
      },
      {
        characteristicUUID: normalizeUuid(UUID.INSULIN_DELIVERY_STATUS),
        mode: 'read',
        decode: decodeInsulinDeliveryTelemetry
      },
    ],
  },

  // Medication Delivery Service (0x183F): infusion/medication command and status telemetry.
  // MODE: read - On-demand status queries for infusion telemetry.
  {
    serviceUUID: normalizeUuid(UUID.MEDICATION_DELIVERY),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.MEDICATION_DELIVERY_COMMAND),
        mode: 'read',
        decode: decodeMedicationDeliveryTelemetry
      },
      {
        characteristicUUID: normalizeUuid(UUID.MEDICATION_DELIVERY_STATUS),
        mode: 'read',
        decode: decodeMedicationDeliveryTelemetry
      },
    ],
  },
];
