import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { getAuthCredentials } from '@/services/tokenManager';

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
type JsonObject = { [key: string]: JsonValue };

export type BleSyncMode = 'BATCH' | 'REALTIME' | 'RETRY';

export type UnifiedIngestEnvelopeV1 = {
  schemaVersion: 1;
  envelopeId: string;
  idempotencyKey: string;
  source: 'BLE' | 'HEALTH_KIT' | 'HEALTH_CONNECT';
  sourceVersion: string;
  userId: string;
  device: {
    deviceId: string;
    deviceType: string;
    osName: 'ANDROID' | 'IOS' | 'WEB';
    deviceName?: string;
    manufacturer?: string;
    model?: string;
    osVersion?: string;
    hardwareVersion?: string;
    firmwareVersion?: string;
    appInstalledDeviceId?: string;
  };
  syncContext: {
    appVersion: string;
    platform: 'ANDROID' | 'IOS' | 'WEB';
    syncMode: BleSyncMode;
    timezone: string;
    locale: string;
    syncedAt: string;
    osVersion?: string;
    sessionId?: string;
    appBuildNumber?: string;
    networkType?: string;
    retryCount?: number;
    ingestionWindowStart?: string;
    ingestionWindowEnd?: string;
  };
  observations: Array<{
    observationId: string;
    metricKey: string;
    valueType: 'NUMBER' | 'STRING' | 'BOOLEAN';
    value: JsonValue;
    unit: 'BPM' | 'PERCENT' | 'MMHG' | 'KG' | 'LBS' | 'CELSIUS' | 'FAHRENHEIT' | 'BR_PER_MIN' | 'STEPS' | 'KCAL' | 'METER' | 'KM' | 'MS' | 'MG_DL' | 'MMOL_L' | 'WATT' | 'COUNT' | 'RAW' | 'STRING' | 'UNKNOWN';
    capturedAt: string;
    source: 'BLE' | 'HEALTH_KIT' | 'HEALTH_CONNECT';
    valueSource: 'device';
    measurementMethod: 'DEVICE_SYNC';
    dataQuality: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';
    confidenceScore?: number;
    secondaryValues?: JsonObject;
    /** Reference ID matching a rawPayload.packets[].rawRef entry */
    rawRef: string;
    notes?: string;
    flags?: JsonObject;
    derivedFrom?: string[];
    vendorMetricKey?: string;
    sensorType?: string;
    serviceUuid?: string;
    characteristicUuid?: string;
  }>;
  sentAt: string;
  capturedAt?: string;
  rawPayload?: {
    sourceRawType: string;
    sourceRawVersion?: string;
    payload: {
      packets: Array<{
        rawRef: string;
        encoding: 'base64';
        value: string;
      }>;
    };
    ingestWarnings?: string[];
  };
  tags?: Record<string, string>;
  trace?: JsonObject;
};

export type UnifiedIngestPayloadV1 = {
  envelope: UnifiedIngestEnvelopeV1;
  observationDbIdByObservationId: Record<string, number>;
};

type ObservationMapResult = {
  observation: UnifiedIngestEnvelopeV1['observations'][number];
  dbId?: number;
  /** Base64 encoded raw BLE data for rawPayload.packets[] */
  rawBase64?: string;
};

const MAX_OBSERVATIONS_PER_ENVELOPE = 500;
const MAX_ENVELOPE_BODY_CHARS = 1_000_000;

export async function mapBleBatchToUnifiedIngestPayloadV1(
  batch: Array<BoraclePayload & { db_id?: number }>,
  options: { syncMode?: BleSyncMode; networkType?: string; retryCount?: number } = {}
): Promise<UnifiedIngestPayloadV1> {
  const credentials = await getAuthCredentials();
  const userId = credentials?.userId?.trim();
  if (!userId) {
    throw new Error('Missing signed-in user id for BLE ingest');
  }

  const nowIso = new Date().toISOString();
  const appVersion = Application.nativeApplicationVersion ?? '0.0.0';
  const appBuildNumber = Application.nativeBuildVersion ?? undefined;
  const platform = resolvePlatform();
  const phoneDeviceId = await resolveDeviceId();
  const bleDevice = resolveBleDeviceInfo(batch);
  const deviceName = typeof Constants.deviceName === 'string' && Constants.deviceName.trim().length > 0 ? Constants.deviceName.trim() : undefined;
  const locale = Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const observationResults = await Promise.all(batch.map((item) => mapObservation(item)));
  const observations = observationResults.map((entry) => entry.observation);
  const observationDbIdByObservationId = observationResults.reduce<Record<string, number>>((acc, entry) => {
    if (typeof entry.dbId === 'number') {
      acc[entry.observation.observationId] = entry.dbId;
    }
    return acc;
  }, {});

  const capturedAt = observations
    .map((observation) => observation.capturedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);

  const batchSignature = JSON.stringify(
    batch.map((item) => ({
      device_id: item.device_id,
      metric_type: item.metric_type,
      unit: item.unit,
      timestamp: item.timestamp,
      value: item.payload?.value,
      secondary_values: item.payload?.secondary_values ?? {},
    }))
  );

  const idempotencyDigest = await sha256Hex(batchSignature);
  const idempotencyKey = `ble-${idempotencyDigest}`;
  const envelopeDigest = await sha256Hex(`${userId}:${batchSignature}`);
  const envelopeId = uuidFromHexHash(envelopeDigest);

  const osVersion = resolveOsVersion();

  const envelope: UnifiedIngestEnvelopeV1 = {
    schemaVersion: 1,
    envelopeId,
    idempotencyKey,
    source: 'BLE',
    sourceVersion: `ble-adapter-${appVersion}`,
    userId,
    device: {
      deviceId: bleDevice.deviceId ?? phoneDeviceId,
      deviceType: bleDevice.deviceType,
      osName: platform,
      deviceName: bleDevice.deviceName ?? deviceName,
      manufacturer: resolveManufacturer(),
      model: bleDevice.model ?? undefined,
      osVersion,
      appInstalledDeviceId: phoneDeviceId,
    },
    syncContext: {
      appVersion,
      platform,
      syncMode: options.syncMode ?? 'BATCH',
      timezone,
      locale,
      syncedAt: nowIso,
      osVersion,
      appBuildNumber,
      networkType: normalizeNetworkType(options.networkType),
      retryCount: Math.max(0, options.retryCount ?? 0),
    },
    observations,
    sentAt: nowIso,
    capturedAt,
    rawPayload: buildRawPayload(observations, observationResults),
    tags: {
      source: 'BLE',
    },
    trace: {
      platform,
      syncMode: options.syncMode ?? 'BATCH',
      networkType: normalizeNetworkType(options.networkType),
      retryCount: Math.max(0, options.retryCount ?? 0),
    },
  };

  assertValidEnvelope(envelope);

  return {
    envelope,
    observationDbIdByObservationId,
  };
}

export async function mapBleBatchToUnifiedIngestEnvelopeV1(
  batch: Array<BoraclePayload & { db_id?: number }>,
  options: { syncMode?: BleSyncMode; networkType?: string; retryCount?: number } = {}
): Promise<UnifiedIngestEnvelopeV1> {
  const mapped = await mapBleBatchToUnifiedIngestPayloadV1(batch, options);
  return mapped.envelope;
}

async function mapObservation(item: BoraclePayload & { db_id?: number }): Promise<ObservationMapResult> {
  const secondaryValues = normalizeObject(item.payload?.secondary_values ?? {});
  const capturedAt = new Date(item.timestamp).toISOString();
  const value = item.payload?.value;
  const valueType: UnifiedIngestEnvelopeV1['observations'][number]['valueType'] =
    typeof value === 'number' ? 'NUMBER' : typeof value === 'boolean' ? 'BOOLEAN' : 'STRING';

  const observationDigest = await sha256Hex(
    JSON.stringify({
      deviceId: item.device_id,
      metricType: item.metric_type,
      unit: item.unit,
      timestamp: item.timestamp,
      value,
      dbId: item.db_id ?? null,
    })
  );

  const rawRefDigest = await sha256Hex(
    JSON.stringify({
      deviceId: item.device_id,
      metricType: item.metric_type,
      timestamp: item.timestamp,
      rawBase64: item.raw_base64 ?? item.payload?.secondary_values?.raw_base64 ?? '',
      dbId: item.db_id ?? null,
    })
  );
  const rawRef = uuidFromHexHash(rawRefDigest);

  return {
    dbId: item.db_id,
    observation: {
      observationId: uuidFromHexHash(observationDigest),
      metricKey: mapMetricKey(item.metric_type),
      valueType,
      value: value as JsonValue,
      unit: mapUnit(item.unit),
      capturedAt,
      source: 'BLE' as const,
      valueSource: 'device' as const,
      measurementMethod: 'DEVICE_SYNC' as const,
      dataQuality: 'MEDIUM' as const,
      secondaryValues,
      rawRef,
      vendorMetricKey: stringValue(secondaryValues.vendor_metric_key) ?? item.metric_type,
      sensorType: stringValue(secondaryValues.sensor_type) ?? stringValue(secondaryValues.characteristic_uuid) ?? item.metric_type,
      serviceUuid: stringValue(secondaryValues.service_uuid),
      characteristicUuid: stringValue(secondaryValues.characteristic_uuid),
    },
    rawBase64: (item.payload?.secondary_values?.raw_base64 as string | undefined) ?? item.raw_base64,
  };
}

function mapMetricKey(metricType: string): string {
  const canonical: Record<string, string> = {
    HEART_RATE: 'heart_rate',
    BLOOD_PRESSURE: 'blood_pressure',
    TEMPERATURE: 'temperature',
    SPO2: 'spo2',
    RESPIRATION_RATE: 'respiratory_rate',
    WEIGHT: 'weight',
    BLOOD_GLUCOSE: 'blood_glucose',
    CYCLING_POWER: 'cycling_power',
    BATTERY: 'battery_level',
  };

  if (canonical[metricType]) {
    return canonical[metricType];
  }

  const fallback = metricType
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  return fallback.length > 0 ? fallback : 'unknown_metric';
}

function mapUnit(unit: BoraclePayload['unit'] | null | undefined): UnifiedIngestEnvelopeV1['observations'][number]['unit'] {
  const canonical: Record<string, UnifiedIngestEnvelopeV1['observations'][number]['unit']> = {
    bpm: 'BPM',
    '%': 'PERCENT',
    mmHg: 'MMHG',
    kg: 'KG',
    lbs: 'LBS',
    Celsius: 'CELSIUS',
    Fahrenheit: 'FAHRENHEIT',
    'br/min': 'BR_PER_MIN',
    W: 'WATT',
    raw: 'RAW',
    string: 'STRING',
    'mg/dL': 'MG_DL',
    'mmol/L': 'MMOL_L',
    'm/s': 'MS',
    rpm: 'COUNT',
    kcal: 'KCAL',
  };

  if (!unit) return 'UNKNOWN';
  return canonical[unit] ?? 'UNKNOWN';
}

function normalizeObject(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const out: JsonObject = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const normalized = normalizeJsonValue(entry);
    if (normalized !== undefined) {
      out[key] = normalized;
    }
  }

  return out;
}

function normalizeJsonValue(value: unknown): JsonValue | undefined {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.map((item) => normalizeJsonValue(item) ?? null);
  }
  if (value && typeof value === 'object') {
    return normalizeObject(value);
  }
  return undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function hexToBase64(hex: string): string {
  // Remove any whitespace
  const cleanHex = hex.replace(/\s/g, '');
  // Convert hex pairs to bytes, then to base64
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < cleanHex.length; i += 2) {
    bytes[i / 2] = parseInt(cleanHex.substr(i, 2), 16);
  }
  // Convert bytes to base64
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function resolvePlatform(): 'ANDROID' | 'IOS' | 'WEB' {
  if (Platform.OS === 'ios') return 'IOS';
  if (Platform.OS === 'android') return 'ANDROID';
  return 'WEB';
}

function resolveBleDeviceInfo(batch: { device_id: string; device_name: string }[]): {
  deviceId: string | null;
  deviceType: string;
  deviceName: string | null;
  model: string | null;
} {
  const idCounts = new Map<string, number>();
  for (const item of batch) {
    if (item.device_id) idCounts.set(item.device_id, (idCounts.get(item.device_id) ?? 0) + 1);
  }
  const primaryId = [...idCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const primaryItem = batch.find((item) => item.device_id === primaryId);
  const rawName = primaryItem?.device_name ?? '';
  const cleanName = rawName.trim() || null;

  if (!cleanName) {
    return { deviceId: null, deviceType: 'BLE_UNKNOWN', deviceName: null, model: null };
  }

  // Derive a canonical deviceType from the BLE device_id prefix pattern.
  // BLE device_ids come from the adapter (e.g. "pol_xx:yy:zz:12:34:56" or "unknown").
  const deviceId = primaryId ?? cleanName;
  const idLower = deviceId.toLowerCase();

  let deviceType: string;
  if (idLower.startsWith('pol_')) {
    deviceType = 'BLE_POLAR_H10';
  } else if (idLower.startsWith('who_') || idLower.includes('heart')) {
    deviceType = 'BLE_HEART_RATE_MONITOR';
  } else if (idLower.includes('scale') || idLower.includes('weight')) {
    deviceType = 'BLE_BODY_SCALE';
  } else if (idLower.includes('oximeter') || idLower.includes('spo2')) {
    deviceType = 'BLE_OXIMETER';
  } else if (idLower.includes('bp_') || idLower.includes('bloodpressure')) {
    deviceType = 'BLE_BLOOD_PRESSURE_MONITOR';
  } else if (idLower.startsWith('ble_')) {
    deviceType = 'BLE_GENERIC';
  } else {
    deviceType = 'BLE_UNKNOWN';
  }

  return {
    deviceId,
    deviceType,
    deviceName: cleanName,
    model: cleanName,
  };
}

function resolveManufacturer(): string | undefined {
  if (Platform.OS === 'ios') return 'Apple';
  if (Platform.OS === 'android') return 'Android';
  return undefined;
}

function resolveOsVersion(): string | undefined {
  const version = Platform.Version;
  return version == null ? undefined : String(version);
}

async function resolveDeviceId(): Promise<string> {
  try {
    if (Platform.OS === 'android') {
      return Application.getAndroidId() || 'android-device';
    }

    if (Platform.OS === 'ios') {
      return (await Application.getIosIdForVendorAsync()) || 'ios-device';
    }
  } catch {
    // fall through to generic fallback
  }

  return Application.applicationId ?? 'web-device';
}

async function sha256Hex(value: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value);
}

function uuidFromHexHash(value: string): string {
  let normalized = value.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (normalized.length < 32) {
    normalized = normalized.padEnd(32, '0');
  }

  const hex = normalized.slice(0, 32).split('');
  hex[12] = '4';
  const variantNibble = Number.parseInt(hex[16], 16);
  hex[16] = ((variantNibble & 0x3) | 0x8).toString(16);

  return [hex.slice(0, 8).join(''), hex.slice(8, 12).join(''), hex.slice(12, 16).join(''), hex.slice(16, 20).join(''), hex.slice(20, 32).join('')].join('-');
}

function normalizeNetworkType(value: string | undefined): string {
  if (!value) return 'unknown';
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 ? normalized : 'unknown';
}

function buildRawPayload(
  observations: UnifiedIngestEnvelopeV1['observations'],
  results: ObservationMapResult[]
): UnifiedIngestEnvelopeV1['rawPayload'] {
  const packets: Array<{ rawRef: string; encoding: 'base64'; value: string }> = [];

  for (let i = 0; i < observations.length; i++) {
    const observation = observations[i];
    const rawBase64 = results[i]?.rawBase64;
    if (rawBase64) {
      packets.push({
        rawRef: observation.rawRef,
        encoding: 'base64',
        value: rawBase64,
      });
    }
  }

  if (packets.length === 0) return undefined;

  return {
    sourceRawType: 'BLE_GATT_PACKET',
    sourceRawVersion: '1',
    payload: { packets },
  };
}

function assertValidEnvelope(envelope: UnifiedIngestEnvelopeV1): void {
  if (envelope.schemaVersion !== 1) {
    throw new Error('Invalid ingest envelope: schemaVersion must be 1');
  }

  if (!envelope.userId || envelope.userId.trim().length === 0) {
    throw new Error('Invalid ingest envelope: missing userId');
  }

  if (!envelope.idempotencyKey || envelope.idempotencyKey.length < 16 || envelope.idempotencyKey.length > 128) {
    throw new Error('Invalid ingest envelope: idempotencyKey must be 16-128 chars');
  }

  if (!Array.isArray(envelope.observations) || envelope.observations.length === 0) {
    throw new Error('Invalid ingest envelope: observations cannot be empty');
  }

  if (envelope.observations.length > MAX_OBSERVATIONS_PER_ENVELOPE) {
    throw new Error(`Invalid ingest envelope: observations exceed ${MAX_OBSERVATIONS_PER_ENVELOPE}`);
  }

  const approxBodyChars = JSON.stringify(envelope).length;
  if (approxBodyChars > MAX_ENVELOPE_BODY_CHARS) {
    throw new Error(`Invalid ingest envelope: body exceeds ${MAX_ENVELOPE_BODY_CHARS} chars`);
  }
}
