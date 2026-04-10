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
 */
export const ClinicalAndDeliveryServices: ServiceRule[] = [
  // Blood Pressure Service (0x1810): cuff or monitor blood pressure measurements.
  {
    serviceUUID: normalizeUuid(UUID.BLOOD_PRESSURE),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.BLOOD_PRESSURE_MEASUREMENT), mode: 'notify', decode: decodeBloodPressureMeasurement },
      { characteristicUUID: normalizeUuid(UUID.BLOOD_PRESSURE_FEATURE), mode: 'read', decode: createRawStubDecoder('BLOOD_PRESSURE', 'Decode blood pressure feature bits in production.') },
    ],
  },
  // Blood Glucose Service (0x1808): finger-stick glucose values and context.
  {
    serviceUUID: normalizeUuid(UUID.BLOOD_GLUCOSE),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.GLUCOSE_MEASUREMENT), mode: 'notify', decode: decodeBloodGlucoseMeasurement },
      { characteristicUUID: normalizeUuid(UUID.GLUCOSE_MEASUREMENT_CONTEXT), mode: 'notify', decode: decodeBloodGlucoseMeasurement },
      { characteristicUUID: normalizeUuid(UUID.GLUCOSE_FEATURE), mode: 'read', decode: createRawStubDecoder('BLOOD_GLUCOSE', 'Decode glucose feature bits in production.') },
    ],
  },
  // Continuous Glucose Monitoring Service (0x183A): real-time glucose trends.
  {
    serviceUUID: normalizeUuid(UUID.CONTINUOUS_GLUCOSE_MONITORING),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.CGM_MEASUREMENT), mode: 'notify', decode: decodeContinuousGlucoseMonitoringMeasurement },
      { characteristicUUID: normalizeUuid(UUID.CGM_FEATURE), mode: 'read', decode: createRawStubDecoder('CONTINUOUS_GLUCOSE_MONITORING', 'Decode CGM feature bits in production.') },
      { characteristicUUID: normalizeUuid(UUID.CGM_STATUS), mode: 'read', decode: createRawStubDecoder('CONTINUOUS_GLUCOSE_MONITORING', 'Decode CGM status in production.') },
      { characteristicUUID: normalizeUuid(UUID.CGM_SESSION_START_TIME), mode: 'read', decode: createRawStubDecoder('CONTINUOUS_GLUCOSE_MONITORING', 'Decode CGM session start time in production.') },
      { characteristicUUID: normalizeUuid(UUID.CGM_SESSION_RUN_TIME), mode: 'read', decode: createRawStubDecoder('CONTINUOUS_GLUCOSE_MONITORING', 'Decode CGM session runtime in production.') },
      { characteristicUUID: normalizeUuid(UUID.CGM_CONTROL_POINT), mode: 'read', decode: createRawStubDecoder('CONTINUOUS_GLUCOSE_MONITORING', 'CGM control point is write-oriented; keep this stub for discovery only.') },
    ],
  },
  // Insulin Delivery Service (0x183B): pump command and status telemetry.
  {
    serviceUUID: normalizeUuid(UUID.INSULIN_DELIVERY),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.INSULIN_DELIVERY_COMMAND), mode: 'read', decode: decodeInsulinDeliveryTelemetry },
      { characteristicUUID: normalizeUuid(UUID.INSULIN_DELIVERY_STATUS), mode: 'read', decode: decodeInsulinDeliveryTelemetry },
    ],
  },
  // Medication Delivery Service (0x183F): infusion/medication command and status telemetry.
  {
    serviceUUID: normalizeUuid(UUID.MEDICATION_DELIVERY),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.MEDICATION_DELIVERY_COMMAND), mode: 'read', decode: decodeMedicationDeliveryTelemetry },
      { characteristicUUID: normalizeUuid(UUID.MEDICATION_DELIVERY_STATUS), mode: 'read', decode: decodeMedicationDeliveryTelemetry },
    ],
  },
];
