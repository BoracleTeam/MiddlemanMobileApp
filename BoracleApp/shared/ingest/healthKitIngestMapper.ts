import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { getAuthCredentials } from '@/services/tokenManager';

import type {
  BleSyncMode,
  UnifiedIngestEnvelopeV1,
  UnifiedIngestPayloadV1,
} from './bleIngestMapper';

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | { [key: string]: JsonValue } | JsonValue[];
type JsonObject = { [key: string]: JsonValue };

type ObservationMapResult = {
  observation: UnifiedIngestEnvelopeV1['observations'][number];
  dbId?: number;
};

const MAX_OBSERVATIONS_PER_ENVELOPE = 500;
const MAX_ENVELOPE_BODY_CHARS = 1_000_000;

export async function mapHealthKitBatchToUnifiedIngestPayloadV1(
  batch: Array<BoraclePayload & { db_id?: number }>,
  options: { syncMode?: BleSyncMode; networkType?: string; retryCount?: number } = {}
): Promise<UnifiedIngestPayloadV1> {
  const credentials = await getAuthCredentials();
  const userId = credentials?.userId?.trim();
  if (!userId) {
    throw new Error('Missing signed-in user id for HealthKit ingest');
  }

  const nowIso = new Date().toISOString();
  const appVersion = Application.nativeApplicationVersion ?? '0.0.0';
  const appBuildNumber = Application.nativeBuildVersion ?? undefined;
  const platform = resolvePlatform();
  const deviceId = await resolveDeviceId();
  const deviceName =
    typeof Constants.deviceName === 'string' && Constants.deviceName.trim().length > 0
      ? Constants.deviceName.trim()
      : undefined;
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
  const idempotencyKey = `hk-${idempotencyDigest}`;
  const envelopeDigest = await sha256Hex(`${userId}:${batchSignature}`);
  const envelopeId = uuidFromHexHash(envelopeDigest);

  const osVersion = resolveOsVersion();

  const envelope: UnifiedIngestEnvelopeV1 = {
    schemaVersion: 1,
    envelopeId,
    idempotencyKey,
    source: 'HEALTH_KIT' as const,
    sourceVersion: `healthkit-adapter-${appVersion}`,
    userId,
    device: {
      deviceId,
      deviceType: resolveDeviceType(),
      osName: platform,
      deviceName,
      manufacturer: resolveManufacturer(),
      model: resolveModel(),
      osVersion,
      appInstalledDeviceId: deviceId,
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
    observations: observations as any,
    sentAt: nowIso,
    capturedAt,
    rawPayload: {
      sourceRawType: 'HEALTHKIT_SQLITE_BATCH',
      sourceRawVersion: '1',
      payload: {
        packets: batch.map((item, i) => ({
          rawRef: observations[i]?.rawRef ?? uuidFromHexHash(''),
          encoding: 'base64' as const,
          value: btoa(JSON.stringify(item)),
        })),
      },
      ingestWarnings: batch.length > 100 ? ['batch_aggregated_for_sync'] : [],
    },
    tags: {
      source: 'HEALTH_KIT',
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
    envelope: envelope as unknown as UnifiedIngestEnvelopeV1,
    observationDbIdByObservationId,
  };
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
      dbId: item.db_id ?? null,
    })
  );

  return {
    dbId: item.db_id,
    observation: {
      observationId: uuidFromHexHash(observationDigest),
      metricKey: mapMetricKey(item.metric_type),
      valueType,
      value: value as JsonValue,
      unit: mapUnit(item.unit),
      capturedAt,
      source: 'HEALTH_KIT' as const,
      valueSource: 'system_api',
      measurementMethod: 'SYSTEM_API',
      dataQuality: 'HIGH',
      secondaryValues,
      rawRef: uuidFromHexHash(rawRefDigest),
      vendorMetricKey: stringValue(secondaryValues.vendor_metric_key) ?? item.metric_type,
      sensorType: stringValue(secondaryValues.sensor_type) ?? item.metric_type,
      serviceUuid: stringValue(secondaryValues.service_uuid),
      characteristicUuid: stringValue(secondaryValues.characteristic_uuid),
    } as unknown as UnifiedIngestEnvelopeV1['observations'][number],
  };
}

function mapMetricKey(metricType: string): string {
  const canonical: Record<string, string> = {
    HEART_RATE: 'heart_rate',
    RESTING_HEART_RATE: 'resting_heart_rate',
    WALKING_HEART_RATE_AVERAGE: 'walking_heart_rate_average',
    HEART_RATE_VARIABILITY_SDNN: 'heart_rate_variability_sdnn',
    BLOOD_PRESSURE: 'blood_pressure',
    BLOOD_PRESSURE_SYSTOLIC: 'blood_pressure_systolic',
    BLOOD_PRESSURE_DIASTOLIC: 'blood_pressure_diastolic',
    BLOOD_GLUCOSE: 'blood_glucose',
    SPO2: 'spo2',
    TEMPERATURE: 'body_temperature',
    WEIGHT: 'body_weight',
    HEIGHT: 'body_height',
    BODY_FAT_PERCENTAGE: 'body_fat_percentage',
    BODY_MASS_INDEX: 'body_mass_index',
    LEAN_BODY_MASS: 'lean_body_mass',
    RESPIRATION_RATE: 'respiratory_rate',
    STEP_COUNT: 'step_count',
    ACTIVE_ENERGY_BURNED: 'active_energy_burned',
    BASAL_ENERGY_BURNED: 'basal_energy_burned',
    DISTANCE_WALKING_RUNNING: 'distance_walking_running',
    DISTANCE_CYCLING: 'distance_cycling',
    FLIGHTS_CLIMBED: 'flights_climbed',
    EXERCISE_TIME: 'exercise_time',
    CYCLING_POWER: 'cycling_power',
    BATTERY: 'battery_level',
  };

  if (canonical[metricType]) return canonical[metricType];

  const fallback = metricType.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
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
    count: 'COUNT',
    m: 'METER',
    min: 'BR_PER_MIN',
  };

  if (!unit) return 'UNKNOWN';
  return canonical[unit] ?? 'UNKNOWN';
}

function normalizeObject(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: JsonObject = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const normalized = normalizeJsonValue(entry);
    if (normalized !== undefined) out[key] = normalized;
  }
  return out;
}

function normalizeJsonValue(value: unknown): JsonValue | undefined {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map((item) => normalizeJsonValue(item) ?? null) as any;
  if (value && typeof value === 'object') return normalizeObject(value);
  return undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function resolvePlatform(): 'ANDROID' | 'IOS' | 'WEB' {
  if (Platform.OS === 'ios') return 'IOS';
  if (Platform.OS === 'android') return 'ANDROID';
  return 'WEB';
}

function resolveDeviceType(): string {
  if (Platform.OS === 'ios') return 'IOS_PHONE';
  if (Platform.OS === 'android') return 'ANDROID_PHONE';
  return 'WEB_CLIENT';
}

function resolveManufacturer(): string | undefined {
  if (Platform.OS === 'ios') return 'Apple';
  if (Platform.OS === 'android') return 'Android';
  return undefined;
}

function resolveModel(): string | undefined {
  const appName = Application.applicationName;
  return typeof appName === 'string' && appName.trim().length > 0 ? appName.trim() : undefined;
}

function resolveOsVersion(): string | undefined {
  const version = Platform.Version;
  return version == null ? undefined : String(version);
}

async function resolveDeviceId(): Promise<string> {
  try {
    if (Platform.OS === 'android') return Application.getAndroidId() || 'android-device';
    if (Platform.OS === 'ios') return (await Application.getIosIdForVendorAsync()) || 'ios-device';
  } catch {}
  return Application.applicationId ?? 'web-device';
}

async function sha256Hex(value: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value);
}

function uuidFromHexHash(value: string): string {
  let normalized = value.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (normalized.length < 32) normalized = normalized.padEnd(32, '0');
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

function assertValidEnvelope(envelope: unknown): void {
  const e = envelope as Record<string, unknown>;
  if ((e as any).schemaVersion !== 1) throw new Error('Invalid ingest envelope: schemaVersion must be 1');
  if (!e.userId || typeof e.userId !== 'string' || (e.userId as string).trim().length === 0) {
    throw new Error('Invalid ingest envelope: missing userId');
  }
  const ik = e.idempotencyKey as string;
  if (!ik || ik.length < 16 || ik.length > 128) {
    throw new Error('Invalid ingest envelope: idempotencyKey must be 16-128 chars');
  }
  if (!Array.isArray(e.observations) || (e.observations as unknown[]).length === 0) {
    throw new Error('Invalid ingest envelope: observations cannot be empty');
  }
  if ((e.observations as unknown[]).length > MAX_OBSERVATIONS_PER_ENVELOPE) {
    throw new Error(`Invalid ingest envelope: observations exceed ${MAX_OBSERVATIONS_PER_ENVELOPE}`);
  }
  const approxBodyChars = JSON.stringify(envelope).length;
  if (approxBodyChars > MAX_ENVELOPE_BODY_CHARS) {
    throw new Error(`Invalid ingest envelope: body exceeds ${MAX_ENVELOPE_BODY_CHARS} chars`);
  }
}
