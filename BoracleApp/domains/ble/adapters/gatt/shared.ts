import { Buffer } from 'buffer';
import { BORACLE_PAYLOAD_CONTRACTS, type BoraclePayloadValidationIssue } from '@/shared/contracts/BoraclePayloadContracts';

/**
 * Default polling interval in milliseconds for 'read' mode characteristics.
 * Used when pollingIntervalMs is not explicitly specified.
 */
const DEFAULT_POLLING_INTERVAL_MS = 5000;

// Bluetooth SIG 16-bit UUID -> full UUID.
const toFullUuid = (uuid16: string) =>
  uuid16.length === 4 ? `0000${uuid16}-0000-1000-8000-00805f9b34fb` : uuid16.toLowerCase();

/**
 * Bluetooth SIG UUID constants organized by service groups.
 * Each UUID is normalized to lowercase 128-bit format.
 */
export const UUID = {
  // Group 1: System, Security, and Device Management.
  DEVICE_INFORMATION: toFullUuid('180A'),
  BATTERY: toFullUuid('180F'),
  BOND_MANAGEMENT: toFullUuid('181E'),
  CENTRAL_ADDRESS_RESOLUTION: toFullUuid('1843'),

  // Group 2: Basic Vitals and Body Metrics.
  HEART_RATE: toFullUuid('180D'),
  HEALTH_THERMOMETER: toFullUuid('1809'),
  PULSE_OXIMETER: toFullUuid('1822'),
  RESPIRATION_RATE: toFullUuid('1827'),
  WEIGHT_SCALE: toFullUuid('181D'),
  BODY_COMPOSITION: toFullUuid('181B'),

  // Group 3: Clinical, Chronic Care, and Drug Delivery.
  BLOOD_PRESSURE: toFullUuid('1810'),
  BLOOD_GLUCOSE: toFullUuid('1808'),
  CONTINUOUS_GLUCOSE_MONITORING: toFullUuid('183A'),
  INSULIN_DELIVERY: toFullUuid('183B'),
  MEDICATION_DELIVERY: toFullUuid('183F'),

  // Group 4: Sports and Fitness Machines.
  RUNNING_SPEED_CADENCE: toFullUuid('1814'),
  CYCLING_SPEED_CADENCE: toFullUuid('1816'),
  CYCLING_POWER: toFullUuid('1818'),
  LOCATION_AND_NAVIGATION: toFullUuid('1819'),
  FITNESS_MACHINE: toFullUuid('1826'),
  INDOOR_CYCLING_SPEED_CADENCE: toFullUuid('1828'),

  // Group 5: Profiles and Alerts.
  USER_DATA: toFullUuid('181C'),
  ALERT_NOTIFICATION: toFullUuid('1811'),
  USER_DATA_ADVERTISING: toFullUuid('181F'),

  // Group 6: Logging, Telemedicine, and Long-Term Transfer.
  TEMPERATURE_LOGGER: toFullUuid('1823'),
  GENERIC_HEALTH_SENSOR: toFullUuid('1840'),
  HTTP_PROXY: toFullUuid('1824'),
  HTTP_PROXY_LEGACY: toFullUuid('1829'),

  // Characteristics - Device Info.
  MODEL_NUMBER: toFullUuid('2A24'),
  MANUFACTURER_NAME: toFullUuid('2A29'),
  FIRMWARE_REVISION: toFullUuid('2A26'),
  SERIAL_NUMBER: toFullUuid('2A25'),

  // Characteristics - Bond Management.
  BOND_MANAGEMENT_FEATURE: toFullUuid('2AA5'),

  // Characteristics - Heart Rate.
  HR_MEASUREMENT: toFullUuid('2A37'),
  HR_SENSOR_LOCATION: toFullUuid('2A38'),

  // Characteristics - Battery.
  BATTERY_LEVEL: toFullUuid('2A19'),

  // Characteristics - Blood Pressure.
  BLOOD_PRESSURE_MEASUREMENT: toFullUuid('2A35'),
  BLOOD_PRESSURE_FEATURE: toFullUuid('2A49'),

  // Characteristics - Health Thermometer.
  TEMPERATURE_MEASUREMENT: toFullUuid('2A1C'),
  TEMPERATURE_TYPE: toFullUuid('2A1D'),

  // Characteristics - Pulse Oximeter.
  PLX_SPOT_CHECK_MEASUREMENT: toFullUuid('2A5E'),
  PLX_CONTINUOUS_MEASUREMENT: toFullUuid('2A5F'),
  PLX_FEATURES: toFullUuid('2A60'),

  // Characteristics - Respiration Rate.
  RESPIRATION_RATE_MEASUREMENT: toFullUuid('FFF1'),

  // Characteristics - Weight Scale.
  WEIGHT_MEASUREMENT: toFullUuid('2A98'),

  // Characteristics - Body Composition.
  BODY_COMPOSITION_MEASUREMENT: toFullUuid('2A9C'),
  BODY_COMPOSITION_FEATURE: toFullUuid('2A9B'),

  // Characteristics - Blood Glucose.
  GLUCOSE_MEASUREMENT: toFullUuid('2A18'),
  GLUCOSE_MEASUREMENT_CONTEXT: toFullUuid('2A34'),
  GLUCOSE_FEATURE: toFullUuid('2A51'),

  // Characteristics - Continuous Glucose Monitoring.
  CGM_MEASUREMENT: toFullUuid('2AA7'),
  CGM_FEATURE: toFullUuid('2AA8'),
  CGM_STATUS: toFullUuid('2AA9'),
  CGM_SESSION_START_TIME: toFullUuid('2AAA'),
  CGM_SESSION_RUN_TIME: toFullUuid('2AAB'),
  CGM_CONTROL_POINT: toFullUuid('2AAC'),

  // Characteristics - Insulin Delivery.
  INSULIN_DELIVERY_COMMAND: toFullUuid('FFF2'),
  INSULIN_DELIVERY_STATUS: toFullUuid('FFF3'),

  // Characteristics - Medication Delivery.
  MEDICATION_DELIVERY_COMMAND: toFullUuid('FFF4'),
  MEDICATION_DELIVERY_STATUS: toFullUuid('FFF5'),

  // Characteristics - Cycling Power.
  CYCLING_POWER_MEASUREMENT: toFullUuid('2A63'),
  CYCLING_POWER_VECTOR: toFullUuid('2A64'),
  CYCLING_POWER_FEATURE: toFullUuid('2A65'),
  CYCLING_POWER_SENSOR_LOCATION: toFullUuid('2A5D'),
  CYCLING_POWER_CONTROL_POINT: toFullUuid('2A66'),

  // Characteristics - Running Speed and Cadence.
  RSC_MEASUREMENT: toFullUuid('2A53'),
  RSC_FEATURE: toFullUuid('2A54'),
  RSC_CONTROL_POINT: toFullUuid('2A55'),

  // Characteristics - Cycling Speed and Cadence.
  CSC_MEASUREMENT: toFullUuid('2A5B'),
  CSC_FEATURE: toFullUuid('2A5C'),
  CSC_CONTROL_POINT: toFullUuid('2A55'),

  // Characteristics - Location and Navigation.
  LOCATION_AND_SPEED: toFullUuid('2A67'),
  NAVIGATION: toFullUuid('2A68'),
  POSITION_QUALITY: toFullUuid('2A69'),
  LN_FEATURE: toFullUuid('2A6A'),
  LN_CONTROL_POINT: toFullUuid('2A6B'),

  // Characteristics - Fitness Machine.
  FTMS_FEATURE: toFullUuid('2ACC'),
  TREADMILL_DATA: toFullUuid('2ACD'),
  CROSS_TRAINER_DATA: toFullUuid('2ACE'),
  STEP_CLIMBER_DATA: toFullUuid('2ACF'),
  STAIR_CLIMBER_DATA: toFullUuid('2AD0'),
  ROWER_DATA: toFullUuid('2AD1'),
  INDOOR_BIKE_DATA: toFullUuid('2AD2'),
  TRAINING_STATUS: toFullUuid('2AD3'),
  SUPPORTED_SPEED_RANGE: toFullUuid('2AD4'),
  SUPPORTED_INCLINATION_RANGE: toFullUuid('2AD5'),
  SUPPORTED_RESISTANCE_LEVEL_RANGE: toFullUuid('2AD6'),
  SUPPORTED_HEART_RATE_RANGE: toFullUuid('2AD7'),
  SUPPORTED_POWER_RANGE: toFullUuid('2AD8'),
  FTMS_CONTROL_POINT: toFullUuid('2AD9'),
  FTMS_STATUS: toFullUuid('2ADA'),

  // Characteristics - User Data and Alerts.
  FIRST_NAME: toFullUuid('2A8A'),
  LAST_NAME: toFullUuid('2A8B'),
  GENDER: toFullUuid('2A8C'),
  AGE: toFullUuid('2A80'),
  DATE_OF_BIRTH: toFullUuid('2A85'),
  HEIGHT: toFullUuid('2A8E'),
  USER_CONTROL_POINT: toFullUuid('2A9F'),
  ALERT_CATEGORY: toFullUuid('2A47'),
  NEW_ALERT: toFullUuid('2A46'),
  UNREAD_ALERT_STATUS: toFullUuid('2A45'),
  ALERT_CONTROL_POINT: toFullUuid('2A44'),

  // Characteristics - User Data Advertising.
  USER_DATA_ADVERTISING_PROFILE: toFullUuid('FFF6'),

  // Characteristics - Temperature Logger.
  TEMPERATURE_LOG_RECORD: toFullUuid('FFF7'),
  TEMPERATURE_LOG_CONTROL_POINT: toFullUuid('FFF8'),

  // Characteristics - Generic Health Sensor.
  GENERIC_HEALTH_SENSOR_BUNDLE: toFullUuid('FFF9'),
  GENERIC_HEALTH_SENSOR_STATUS: toFullUuid('FFFA'),

  // Characteristics - HTTP Proxy.
  HTTP_PROXY_HEADERS: toFullUuid('FFFB'),
  HTTP_PROXY_BODY: toFullUuid('FFFC'),
  HTTP_PROXY_STATUS: toFullUuid('FFFD'),

  // Characteristics - HTTP Proxy (Legacy).
  HTTP_PROXY_LEGACY_DATA: toFullUuid('FFFE'),

  // Optional: Polar proprietary PMD service (ECG/ACC raw).
  POLAR_PMD_SERVICE: toFullUuid('fb005c80-02e7-f387-1cad-8acd2d8df0c8'),
  POLAR_PMD_CONTROL_POINT: toFullUuid('fb005c81-02e7-f387-1cad-8acd2d8df0c8'),
  POLAR_PMD_DATA: toFullUuid('fb005c82-02e7-f387-1cad-8acd2d8df0c8'),
} as const;

/**
 * Supported metric types for Boracle health data payloads.
 * These map to specific GATT services and characteristic combinations.
 */
export type BoracleMetricType =
  | 'DEVICE_INFO'
  | 'BATTERY'
  | 'BOND_MANAGEMENT'
  | 'ADDRESS_RESOLUTION'
  | 'HEART_RATE'
  | 'BLOOD_PRESSURE'
  | 'TEMPERATURE'
  | 'SPO2'
  | 'RESPIRATION_RATE'
  | 'WEIGHT'
  | 'BODY_COMPOSITION'
  | 'BLOOD_GLUCOSE'
  | 'CONTINUOUS_GLUCOSE_MONITORING'
  | 'INSULIN_DELIVERY'
  | 'MEDICATION_DELIVERY'
  | 'RUNNING_SPEED_CADENCE'
  | 'CYCLING_SPEED_CADENCE'
  | 'CYCLING_POWER'
  | 'LOCATION_AND_NAVIGATION'
  | 'FITNESS_MACHINE'
  | 'INDOOR_CYCLING_SPEED_CADENCE'
  | 'USER_DATA'
  | 'ALERT_NOTIFICATION'
  | 'USER_DATA_ADVERTISING'
  | 'TEMPERATURE_LOGGER'
  | 'GENERIC_HEALTH_SENSOR'
  | 'HTTP_PROXY'
  | 'HTTP_PROXY_LEGACY'
  | 'POLAR_PMD_RAW';

/**
 * Represents a validated health metric payload from a BLE device.
 * This is the canonical data structure used throughout the Boracle system.
 */
export type BoraclePayload = {
  device_id: string;
  device_name?: string | null;
  metric_type: BoracleMetricType;
  payload: { value: number | string; secondary_values: Record<string, unknown> };
  unit:
    | 'bpm'
    | '%'
    | 'Celsius'
    | 'Fahrenheit'
    | 'mmHg'
    | 'string'
    | 'raw'
    | 'kg'
    | 'lbs'
    | 'W'
    | 'br/min'
    | 'mg/dL'
    | 'mmol/L'
    | 'm/s'
    | 'rpm'
    | 'kcal';
  timestamp: number;
  serviceUuid?: string;
  characteristicUuid?: string;
  sensorType?: string;
  vendorMetricKey?: string;
  /** Raw base64 value from BLE characteristic - preserved exactly as received */
  raw_base64?: string;
};

/**
 * Context object passed to decoder functions containing device and GATT metadata.
 * Provides all necessary information for decoding raw BLE values into meaningful metrics.
 */
export type DecoderContext = {
  deviceId: string;
  deviceName: string | null;
  serviceUuid?: string;
  characteristicUuid?: string;
  sensorType?: string;
  vendorMetricKey?: string;
};

/**
 * BLE GATT characteristic operation modes.
 *
 * - 'notify': Server pushes data without acknowledgment. Used for high-frequency streams
 *   like continuous heart rate monitoring where occasional data loss is acceptable.
 *
 * - 'indicate': Server pushes data WITH acknowledgment (confirmation from client).
 *   Used for critical measurements requiring guaranteed delivery confirmation,
 *   such as spot-check vitals (blood pressure, weight, temperature, SpO2).
 *
 * - 'read': Client explicitly requests data on-demand. Used for stable values
 *   that don't change frequently (device info, battery level, feature discovery).
 */
export type CharacteristicMode = 'notify' | 'read' | 'indicate';

/**
 * Defines a single GATT characteristic with its UUID, operation mode, and decoder.
 * This is the fundamental building block of the Boracle GATT registry.
 */
export type CharacteristicRule = {
  /** The normalized UUID of the GATT characteristic */
  characteristicUUID: string;
  /** BLE operation mode: 'notify' (unconfirmed push), 'indicate' (confirmed push), or 'read' (on-demand) */
  mode: CharacteristicMode;
  /**
   * Decoder function to convert raw base64 BLE value to BoraclePayload.
   * Returns null if the value cannot be decoded.
   */
  decode: (base64Value: string, ctx: DecoderContext) => BoraclePayload | null;
  /**
   * Optional polling interval in milliseconds for 'read' mode characteristics.
   * Defines how often the client should poll for new values.
   * Defaults to 5000ms (5 seconds) if not specified.
   * Ignored for 'notify' and 'indicate' modes.
   */
  pollingIntervalMs?: number;
};

/**
 * Defines a GATT service containing one or more characteristics.
 * Services are the top-level organizational unit in the GATT hierarchy.
 */
export type ServiceRule = { serviceUUID: string; characteristics: CharacteristicRule[] };

/**
 * Normalizes a UUID string to lowercase format.
 * Handles both 16-bit (4 hex chars) and 128-bit UUIDs.
 */
export const normalizeUuid = (uuid: string) => uuid.toLowerCase();

/**
 * Checks if a CharacteristicRule uses 'indicate' mode.
 * Indicate mode requires the native layer to enable indications and handle confirmations.
 *
 * @param rule - The characteristic rule to check
 * @returns true if the rule uses indicate mode, false otherwise
 *
 * @example
 * ```typescript
 * const rule = { characteristicUUID: '...', mode: 'indicate', decode: fn };
 * if (isIndicateMode(rule)) {
 *   // Enable indications on native GATT characteristic
 * }
 * ```
 */
export function isIndicateMode(rule: CharacteristicRule): boolean {
  return rule.mode === 'indicate';
}

/**
 * Checks if a CharacteristicRule uses 'notify' mode.
 *
 * @param rule - The characteristic rule to check
 * @returns true if the rule uses notify mode, false otherwise
 */
export function isNotifyMode(rule: CharacteristicRule): boolean {
  return rule.mode === 'notify';
}

/**
 * Checks if a CharacteristicRule uses 'read' mode.
 *
 * @param rule - The characteristic rule to check
 * @returns true if the rule uses read mode, false otherwise
 */
export function isReadMode(rule: CharacteristicRule): boolean {
  return rule.mode === 'read';
}

/**
 * Gets the effective polling interval for a characteristic rule.
 * Returns the specified interval or the default value for read mode.
 *
 * @param rule - The characteristic rule
 * @returns The polling interval in milliseconds
 */
export function getPollingInterval(rule: CharacteristicRule): number {
  if (rule.mode === 'read') {
    return rule.pollingIntervalMs ?? DEFAULT_POLLING_INTERVAL_MS;
  }
  return 0; // Notify/Indicate modes don't use polling intervals
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const prunePayloadValue = (value: unknown): unknown => {
  if (value == null) return undefined;

  if (typeof value === 'number') {
    return Number.isNaN(value) ? undefined : value;
  }

  if (Array.isArray(value)) {
    const prunedArray = value
      .map((item) => prunePayloadValue(item))
      .filter((item): item is Exclude<typeof item, undefined> => item !== undefined);
    return prunedArray.length > 0 ? prunedArray : undefined;
  }

  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const pruned = prunePayloadValue(v);
      if (pruned !== undefined) out[k] = pruned;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }

  return value;
};

const sanitizeSecondaryValues = (secondaryValues: Record<string, unknown>) => {
  const pruned = prunePayloadValue(secondaryValues);
  return isPlainObject(pruned) ? pruned : {};
};

/**
 * Creates a BoraclePayload from decoded metric data.
 * Automatically enriches the payload with GATT metadata and raw base64 value.
 *
 * @param ctx - Decoder context containing device and characteristic information
 * @param metricType - The type of health metric
 * @param unit - The unit of measurement
 * @param value - The decoded numeric or string value
 * @param secondaryValues - Additional metric-specific metadata
 * @param rawBase64 - The original base64-encoded BLE value
 * @returns A complete BoraclePayload ready for storage and transmission
 */
export function makePayload(
  ctx: DecoderContext,
  metricType: BoracleMetricType,
  unit: BoraclePayload['unit'],
  value: number | string,
  secondaryValues: Record<string, unknown> = {},
  rawBase64?: string
): BoraclePayload {
  const metadataSecondaryValues = {
    ...secondaryValues,
    ...(ctx.serviceUuid ? { service_uuid: ctx.serviceUuid } : {}),
    ...(ctx.characteristicUuid ? { characteristic_uuid: ctx.characteristicUuid } : {}),
    ...(ctx.sensorType ? { sensor_type: ctx.sensorType } : {}),
    ...(ctx.vendorMetricKey ? { vendor_metric_key: ctx.vendorMetricKey } : {}),
    // Store raw_base64 in secondary_values so it persists through SQLite serialization
    ...(rawBase64 ? { raw_base64: rawBase64 } : {}),
  };

  return {
    device_id: ctx.deviceId,
    device_name: ctx.deviceName ?? 'Unknown',
    metric_type: metricType,
    payload: { value, secondary_values: sanitizeSecondaryValues(metadataSecondaryValues) },
    unit,
    timestamp: Date.now(),
    serviceUuid: ctx.serviceUuid,
    characteristicUuid: ctx.characteristicUuid,
    sensorType: ctx.sensorType,
    vendorMetricKey: ctx.vendorMetricKey ?? metricType,
    // Keep top-level raw_base64 for backward compatibility
    ...(rawBase64 ? { raw_base64: rawBase64 } : {}),
  };
}

/**
 * Decodes a single unsigned 8-bit integer from base64-encoded BLE value.
 *
 * @param base64Value - The base64-encoded BLE characteristic value
 * @returns The decoded uint8 value, or null if the value is empty
 */
export const decodeUint8 = (base64Value: string) => {
  const bytes = Buffer.from(base64Value, 'base64');
  return bytes.length > 0 ? bytes[0] : null;
};

/**
 * Decodes a UTF-8 string from base64-encoded BLE value.
 * Removes null terminators and trims whitespace.
 *
 * @param base64Value - The base64-encoded BLE characteristic value
 * @returns The decoded UTF-8 string
 */
export const decodeUtf8 = (base64Value: string) =>
  Buffer.from(base64Value, 'base64').toString('utf8').replace(/\0/g, '').trim();

/**
 * Decodes a base64 value to hexadecimal string representation.
 * Useful for logging and debugging raw BLE data.
 *
 * @param base64Value - The base64-encoded BLE characteristic value
 * @returns The hexadecimal string representation
 */
export const decodeRawHex = (base64Value: string) => Buffer.from(base64Value, 'base64').toString('hex');

/**
 * Creates a stub payload for characteristics that haven't been fully implemented.
 * Stores the raw hex value along with a descriptive note for later processing.
 *
 * @param ctx - Decoder context
 * @param metricType - The metric type
 * @param note - Description of what needs to be implemented
 * @param base64Value - The raw base64 value
 * @param extra - Additional metadata to include
 * @returns A BoraclePayload with raw data, or null if value is empty
 */
export const makeRawStubPayload = (
  ctx: DecoderContext,
  metricType: BoracleMetricType,
  note: string,
  base64Value: string,
  extra: Record<string, unknown> = {}
) => {
  const bytes = Buffer.from(base64Value, 'base64');
  if (bytes.length === 0) return null;

  return makePayload(ctx, metricType, 'raw', decodeRawHex(base64Value), {
    note,
    byte_length: bytes.length,
    raw_hex: bytes.toString('hex'),
    ...extra,
  }, base64Value);
};

const sanitizeSecondaryValuesForMetric = (
  metricType: BoracleMetricType,
  secondaryValues: Record<string, unknown>
): { secondaryValues: Record<string, unknown>; droppedKeys: string[] } => {
  const contract = BORACLE_PAYLOAD_CONTRACTS[metricType];
  const allowedKeys = new Set(contract.allowedSecondaryKeys);
  const sanitized: Record<string, unknown> = {};
  const droppedKeys: string[] = [];

  for (const [key, value] of Object.entries(secondaryValues ?? {})) {
    if (!allowedKeys.has(key)) {
      droppedKeys.push(key);
      continue;
    }

    const pruned = prunePayloadValue(value);
    if (pruned !== undefined) sanitized[key] = pruned;
  }

  return { secondaryValues: sanitized, droppedKeys };
};

/**
 * Validates and normalizes a BoraclePayload according to the contract rules.
 * Ensures the payload has all required fields and valid data types.
 *
 * @param payload - The payload to validate
 * @returns Validation result with normalized payload and any issues found
 */
export function validateAndNormalizeBoraclePayload(payload: BoraclePayload): {
  ok: boolean;
  normalizedPayload: BoraclePayload | null;
  issues: BoraclePayloadValidationIssue[];
} {
  const issues: BoraclePayloadValidationIssue[] = [];

  if (!payload || typeof payload !== 'object') {
    return {
      ok: false,
      normalizedPayload: null,
      issues: [{ level: 'error', field: 'metric_type', message: 'Payload is not an object.' }],
    };
  }

  const contract = BORACLE_PAYLOAD_CONTRACTS[payload.metric_type];
  if (!contract) {
    return {
      ok: false,
      normalizedPayload: null,
      issues: [{ level: 'error', field: 'metric_type', message: `Unsupported metric_type: ${String(payload.metric_type)}` }],
    };
  }

  const normalizedDeviceId = typeof payload.device_id === 'string' ? payload.device_id.trim() : '';
  if (!normalizedDeviceId) {
    issues.push({ level: 'error', field: 'device_id', message: 'device_id is required.' });
  }

  const normalizedDeviceName = typeof payload.device_name === 'string' && payload.device_name.trim().length > 0
    ? payload.device_name.trim()
    : 'Unknown';

  if (!Number.isFinite(payload.timestamp)) {
    issues.push({ level: 'error', field: 'timestamp', message: 'timestamp must be a finite number.' });
  }

  if (!contract.allowedUnits.includes(payload.unit)) {
    issues.push({ level: 'error', field: 'unit', message: `Invalid unit '${String(payload.unit)}' for metric_type '${payload.metric_type}'.` });
  }

  if (contract.valueType === 'number' && typeof payload.payload?.value !== 'number') {
    issues.push({ level: 'error', field: 'payload.value', message: `Expected numeric payload.value for metric_type '${payload.metric_type}'.` });
  }

  if (contract.valueType === 'string' && typeof payload.payload?.value !== 'string') {
    issues.push({ level: 'error', field: 'payload.value', message: `Expected string payload.value for metric_type '${payload.metric_type}'.` });
  }

  const { secondaryValues, droppedKeys } = sanitizeSecondaryValuesForMetric(
    payload.metric_type,
    payload.payload?.secondary_values ?? {}
  );

  if (droppedKeys.length > 0) {
    issues.push({
      level: 'warning',
      field: 'payload.secondary_values',
      message: `Dropped unsupported secondary keys for ${payload.metric_type}: ${droppedKeys.join(', ')}`,
    });
  }

  if (issues.some((issue) => issue.level === 'error')) {
    return {
      ok: false,
      normalizedPayload: null,
      issues,
    };
  }

  return {
    ok: true,
    normalizedPayload: {
      ...payload,
      device_id: normalizedDeviceId,
      device_name: normalizedDeviceName,
      timestamp: Number(payload.timestamp),
      payload: {
        value: payload.payload.value,
        secondary_values: secondaryValues,
      },
    },
    issues,
  };
}
