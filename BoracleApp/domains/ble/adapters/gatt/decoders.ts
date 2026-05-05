import { Buffer } from 'buffer';
import {
  decodeRawHex,
  decodeUint8,
  decodeUtf8,
  makePayload,
  makeRawStubPayload,
  type BoraclePayload,
  type CharacteristicRule,
  type DecoderContext,
  type BoracleMetricType,
} from './shared';

export const createRawStubDecoder =
  (metricType: BoracleMetricType, note: string): CharacteristicRule['decode'] =>
  (base64Value, ctx) =>
    makeRawStubPayload(ctx, metricType, note, base64Value);

export const createStringStubDecoder =
  (metricType: BoracleMetricType, field: string, note: string): CharacteristicRule['decode'] =>
  (base64Value, ctx) => {
    const value = decodeUtf8(base64Value);
    if (!value) return null;
    return makePayload(ctx, metricType, 'string', value, { field, note, raw_hex: decodeRawHex(base64Value) }, base64Value);
  };

export function decodeDeviceModel(base64Value: string, ctx: DecoderContext): BoraclePayload {
  return makePayload(ctx, 'DEVICE_INFO', 'string', decodeUtf8(base64Value), { field: 'model' }, base64Value);
}

export function decodeDeviceManufacturer(base64Value: string, ctx: DecoderContext): BoraclePayload {
  return makePayload(ctx, 'DEVICE_INFO', 'string', decodeUtf8(base64Value), { field: 'manufacturer' }, base64Value);
}

export function decodeDeviceFirmwareRevision(base64Value: string, ctx: DecoderContext): BoraclePayload {
  return makePayload(ctx, 'DEVICE_INFO', 'string', decodeUtf8(base64Value), { field: 'firmware_revision' }, base64Value);
}

export function decodeDeviceSerialNumber(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const value = decodeUtf8(base64Value);
  if (!value) return null;
  return makePayload(ctx, 'DEVICE_INFO', 'string', value, { field: 'serial_number' }, base64Value);
}

export function decodeBondManagementFeature(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const bytes = Buffer.from(base64Value, 'base64');
  if (bytes.length === 0) return null;

  const featureMask = bytes.readUInt8(0);
  return makePayload(ctx, 'BOND_MANAGEMENT', 'raw', featureMask, {
    feature_mask: featureMask,
    raw_hex: bytes.toString('hex'),
    note: 'Bonding control point is write-only; feature bits are exposed here for capability discovery.',
  }, base64Value);
}

export function decodeHeartRateMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const bytes = Buffer.from(base64Value, 'base64');
  if (bytes.length < 2) return null;

  const flags = bytes[0];
  const isUInt16 = (flags & 0x01) === 0x01;
  const sensorContactSupported = (flags & 0x04) === 0x04 || (flags & 0x02) === 0x02;
  const sensorContactDetected = (flags & 0x06) === 0x06;
  const energyPresent = (flags & 0x08) === 0x08;
  const rrPresent = (flags & 0x10) === 0x10;

  let offset = 1;
  let bpm = 0;
  if (isUInt16) {
    bpm = bytes[offset] | (bytes[offset + 1] << 8);
    offset += 2;
  } else {
    bpm = bytes[offset];
    offset += 1;
  }

  let energyExpendedKcal: number | null = null;
  if (energyPresent && offset + 1 < bytes.length) {
    energyExpendedKcal = bytes[offset] | (bytes[offset + 1] << 8);
    offset += 2;
  }

  const rrIntervalsMs: number[] = [];
  if (rrPresent) {
    while (offset + 1 < bytes.length) {
      const rr = bytes[offset] | (bytes[offset + 1] << 8);
      rrIntervalsMs.push((rr * 1000) / 1024);
      offset += 2;
    }
  }

  return makePayload(ctx, 'HEART_RATE', 'bpm', bpm, {
    flags,
    flags_bits: {
      heart_rate_uint16: isUInt16,
      sensor_contact_supported: sensorContactSupported,
      sensor_contact_detected: sensorContactDetected,
      energy_expended_present: energyPresent,
      rr_interval_present: rrPresent,
    },
    hr_format: isUInt16 ? 'uint16' : 'uint8',
    energy_expended_kcal: energyExpendedKcal,
    rr_intervals_ms: rrIntervalsMs,
    rr_sample_count: rrIntervalsMs.length,
    raw_hex: bytes.toString('hex'),
    backend_derivation_hints: ['HRV_FROM_RR', 'HEART_RATE_ZONE', 'VO2MAX_ESTIMATION'],
  }, base64Value);
}

export function decodeHeartRateSensorLocation(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const v = decodeUint8(base64Value);
  if (v == null) return null;
  const map: Record<number, string> = {
    0: 'other',
    1: 'chest',
    2: 'wrist',
    3: 'finger',
    4: 'hand',
    5: 'ear_lobe',
    6: 'foot',
  };
  return makePayload(ctx, 'DEVICE_INFO', 'string', map[v] ?? `unknown_${v}`, { code: v }, base64Value);
}

export function decodeBatteryLevel(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const v = decodeUint8(base64Value);
  if (v == null) return null;
  return makePayload(ctx, 'BATTERY', '%', v, {}, base64Value);
}

export function decodeBloodPressureMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const bytes = Buffer.from(base64Value, 'base64');
  if (bytes.length < 2) return null;

  const flags = bytes[0];
  const systolic = bytes.length >= 3 ? Math.round(bytes.readUInt16LE(1) / 10) : null;
  const diastolic = bytes.length >= 5 ? Math.round(bytes.readUInt16LE(3) / 10) : null;
  const map = bytes.length >= 7 ? Math.round(bytes.readUInt16LE(5) / 10) : null;

  return makePayload(ctx, 'BLOOD_PRESSURE', 'mmHg', systolic ?? 0, {
    flags,
    systolic_mmHg: systolic,
    diastolic_mmHg: diastolic,
    map_mmHg: map,
    note: 'Decode IEEE 11073 sfloat/measurement status in production.',
    byte_length: bytes.length,
    raw_hex: bytes.toString('hex'),
  }, base64Value);
}

export function decodeTemperatureMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const bytes = Buffer.from(base64Value, 'base64');
  if (bytes.length < 5) return null;

  const flags = bytes[0];
  const unit: 'Celsius' | 'Fahrenheit' = (flags & 0x01) === 0x01 ? 'Fahrenheit' : 'Celsius';
  const temperature = Math.round(bytes.readFloatLE(1) * 10) / 10;

  return makePayload(ctx, 'TEMPERATURE', unit, temperature, {
    flags,
    note: 'Decode IEEE 754 float exactly as sent by the device in production.',
    byte_length: bytes.length,
    raw_hex: bytes.toString('hex'),
  }, base64Value);
}

export function decodeSpO2Measurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const bytes = Buffer.from(base64Value, 'base64');
  if (bytes.length < 2) return null;

  const flags = bytes[0];
  const spo2 = bytes.length >= 3 ? Math.round(bytes.readUInt16LE(1) / 10) : null;
  const pulseRate = bytes.length >= 5 ? Math.round(bytes.readUInt16LE(3) / 10) : null;

  return makePayload(ctx, 'SPO2', '%', spo2 ?? 0, {
    flags,
    pulse_rate_bpm: pulseRate,
    note: 'Decode IEEE 11073 sfloat for SpO2 in production.',
    byte_length: bytes.length,
    raw_hex: bytes.toString('hex'),
  }, base64Value);
}

export function decodeRespirationRateMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const rate = decodeUint8(base64Value);
  if (rate == null) return null;

  return makePayload(ctx, 'RESPIRATION_RATE', 'br/min', rate, {
    note: 'Use the vendor-specific frame format if the device does not expose a simple respiration sample.',
    raw_hex: decodeRawHex(base64Value),
  }, base64Value);
}

export function decodeWeightMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const bytes = Buffer.from(base64Value, 'base64');
  if (bytes.length < 3) return null;

  const flags = bytes[0];
  const isImperial = (flags & 0x01) === 0x01;
  const weightRaw = bytes.readUInt16LE(1) / 100;
  const unit = isImperial ? 'lbs' : 'kg';

  return makePayload(ctx, 'WEIGHT', unit, Math.round(weightRaw * 10) / 10, {
    flags,
    note: 'Decode the full IEEE 11073 weight frame, including height and BMI, in production.',
    byte_length: bytes.length,
    raw_hex: bytes.toString('hex'),
  }, base64Value);
}

export function decodeBodyCompositionMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const bytes = Buffer.from(base64Value, 'base64');
  if (bytes.length < 2) return null;

  return makeRawStubPayload(ctx, 'BODY_COMPOSITION', 'Decode the full body composition frame in production.', base64Value, {
    body_fat_percent_hint: bytes.length >= 3 ? bytes[1] : null,
    body_water_percent_hint: bytes.length >= 4 ? bytes[2] : null,
    muscle_mass_hint: bytes.length >= 6 ? bytes.readUInt16LE(3) / 100 : null,
  });
}

export function decodeBloodGlucoseMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'BLOOD_GLUCOSE', 'Decode the full glucose frame, including context and units, in production.', base64Value);
}

export function decodeContinuousGlucoseMonitoringMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'CONTINUOUS_GLUCOSE_MONITORING', 'Decode CGM trend, rate-of-change, and session metadata in production.', base64Value);
}

export function decodeInsulinDeliveryTelemetry(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'INSULIN_DELIVERY', 'Decode pump bolus and basal telemetry in production.', base64Value);
}

export function decodeMedicationDeliveryTelemetry(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'MEDICATION_DELIVERY', 'Decode infusion telemetry and medication schedule in production.', base64Value);
}

export function decodeRunningSpeedCadenceMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'RUNNING_SPEED_CADENCE', 'Decode running speed, step cadence, stride length, and running power in production.', base64Value);
}

export function decodeCyclingSpeedCadenceMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'CYCLING_SPEED_CADENCE', 'Decode wheel and crank revolution counters in production.', base64Value);
}

export function decodeLocationAndNavigationMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'LOCATION_AND_NAVIGATION', 'Decode latitude, longitude, altitude, and route state in production.', base64Value);
}

export function decodeFitnessMachineTelemetry(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'FITNESS_MACHINE', 'Decode speed, incline, calories, resistance, and machine state in production.', base64Value);
}

export function decodeUserDataAdvertising(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'USER_DATA_ADVERTISING', 'Decode broadcast user profile metadata in production.', base64Value);
}

export function decodeAlertNotification(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'ALERT_NOTIFICATION', 'Decode alert category, severity, and notification text in production.', base64Value);
}

export function decodeTemperatureLoggerRecord(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'TEMPERATURE_LOGGER', 'Decode archived temperature samples and timestamps in production.', base64Value);
}

export function decodeGenericHealthSensorBundle(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'GENERIC_HEALTH_SENSOR', 'Decode aggregated sensor bundles in production.', base64Value);
}

export function decodeHttpProxyTransfer(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'HTTP_PROXY', 'Decode HTTP headers, payload chunks, and transfer metadata in production.', base64Value);
}

export function decodeHttpProxyLegacyTransfer(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  return makeRawStubPayload(ctx, 'HTTP_PROXY_LEGACY', 'Decode legacy HTTP proxy frames in production.', base64Value);
}

export function decodeCyclingPowerMeasurement(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const bytes = Buffer.from(base64Value, 'base64');
  if (bytes.length < 4) return null;

  const powerRaw = bytes.readUInt16LE(2);

  return makePayload(ctx, 'CYCLING_POWER', 'W', powerRaw, {
    note: 'Decode flags, cadence, and pedal balance in production.',
    byte_length: bytes.length,
    raw_hex: bytes.toString('hex'),
  }, base64Value);
}

export function decodePolarPmdRaw(base64Value: string, ctx: DecoderContext): BoraclePayload | null {
  const bytes = Buffer.from(base64Value, 'base64');
  if (bytes.length === 0) return null;
  const frameType = bytes[0];
  return makePayload(ctx, 'POLAR_PMD_RAW', 'raw', base64Value, {
    frame_type: frameType,
    byte_length: bytes.length,
    raw_hex: bytes.toString('hex'),
    note: 'Decode ECG/ACC in backend or dedicated Polar parser',
  });
}
