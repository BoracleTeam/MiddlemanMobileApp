/**
 * Health Connect → Boracle Unified Ingest V1 mapper.
 *
 * Mirrors bleIngestMapper.ts but source = 'HEALTH_CONNECT',
 * valueSource = 'system_api', measurementMethod = 'SYSTEM_API'.
 *
 * HC data volume is low (≤10 metric types per poll) so we POST directly —
 * no SQLite buffering needed like the high-throughput BLE path.
 */

import * as Application from "expo-application";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";

import type { BoraclePayload } from "@/domains/ble/adapters/GattRegistry";
import type { HealthConnectMetric } from "@/domains/healthconnect/services/HealthConnectService";
import { getAuthCredentials } from "@/services/tokenManager";

import type { BleSyncMode, UnifiedIngestPayloadV1 } from "./bleIngestMapper";

// ─── JSON helpers ────────────────────────────────────────────────────────────

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
type JsonObject = { [key: string]: JsonValue };

// ─── Types ───────────────────────────────────────────────────────────────────

type UnitValue =
  | "BPM"
  | "PERCENT"
  | "MMHG"
  | "KG"
  | "LBS"
  | "CELSIUS"
  | "FAHRENHEIT"
  | "BR_PER_MIN"
  | "STEPS"
  | "KCAL"
  | "KCAL_DAY"
  | "METER"
  | "KM"
  | "MS"
  | "MG_DL"
  | "MMOL_L"
  | "WATT"
  | "COUNT"
  | "RAW"
  | "STRING"
  | "ML"
  | "MIN"
  | "UNKNOWN";

export type HCIngestEnvelopeV1 = {
  schemaVersion: 1;
  envelopeId: string;
  idempotencyKey: string;
  source: "HEALTH_CONNECT";
  sourceVersion: string;
  userId: string;
  device: {
    deviceId: string;
    deviceType: string;
    osName: "ANDROID" | "IOS" | "WEB";
    deviceName?: string;
    manufacturer?: string;
    model?: string;
    osVersion?: string;
    appInstalledDeviceId?: string;
  };
  syncContext: {
    appVersion: string;
    platform: "ANDROID" | "IOS" | "WEB";
    syncMode: "BATCH" | "REALTIME" | "RETRY";
    timezone: string;
    locale: string;
    syncedAt: string;
    appBuildNumber?: string;
    networkType?: string;
    retryCount?: number;
    ingestionWindowStart?: string;
    ingestionWindowEnd?: string;
  };
  observations: Array<{
    observationId: string;
    metricKey: string;
    valueType: "NUMBER" | "STRING" | "BOOLEAN";
    value: number | string | boolean | null;
    unit: UnitValue;
    capturedAt: string;
    source: "HEALTH_CONNECT";
    valueSource: "system_api";
    measurementMethod: "SYSTEM_API";
    dataQuality: "HIGH" | "MEDIUM" | "LOW" | "UNKNOWN";
    confidenceScore?: number;
    secondaryValues?: JsonObject;
    rawRef?: string;
    flags?: JsonObject;
    derivedFrom?: string[];
    notes?: string;
  }>;
  sentAt: string;
  capturedAt?: string;
  rawPayload?: JsonObject;
  tags?: Record<string, string>;
  trace?: JsonObject;
};

export type HCIngestPayloadV1 = {
  envelope: HCIngestEnvelopeV1;
};

export type HCIngestResponse = {
  status: "ACCEPTED" | "PARTIAL" | "REJECTED";
  acceptedCount?: number;
  envelopeId?: string;
  errors?: Array<{ observationId?: string; message?: string }>;
};

// ─── Main mapper ─────────────────────────────────────────────────────────────

export async function mapHCMetricsToIngestPayloadV1(
  metrics: HealthConnectMetric[],
  options: { retryCount?: number; networkType?: string } = {},
): Promise<HCIngestPayloadV1> {
  if (metrics.length === 0) {
    throw new Error(
      "[hcIngestMapper] Cannot build envelope: metrics array is empty",
    );
  }

  const credentials = await getAuthCredentials();
  const userId = credentials?.userId?.trim();
  if (!userId) {
    throw new Error("[hcIngestMapper] Missing signed-in user id for HC ingest");
  }

  const nowIso = new Date().toISOString();
  const appVersion = Application.nativeApplicationVersion ?? "0.0.0";
  const appBuildNumber = Application.nativeBuildVersion ?? undefined;
  const platform = resolvePlatform();
  const deviceId = await resolveDeviceId();
  const deviceName =
    typeof Constants.deviceName === "string" &&
    Constants.deviceName.trim().length > 0
      ? Constants.deviceName.trim()
      : undefined;
  const locale = Intl.DateTimeFormat().resolvedOptions().locale || "en-US";
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  // Build observations
  const observations = await Promise.all(
    metrics.map(async (m) => {
      const capturedAt = new Date(m.timestamp).toISOString();
      const digest = await sha256Hex(
        JSON.stringify({
          type: m.type,
          value: m.value,
          timestamp: m.timestamp,
          userId,
        }),
      );
      const valueType: 'NUMBER' | 'STRING' | 'BOOLEAN' =
        typeof m.value === 'number' ? 'NUMBER' : typeof m.value === 'boolean' ? 'BOOLEAN' : 'STRING';
      return {
        observationId: uuidFromHexHash(digest),
        metricKey: mapHCMetricKey(m.type),
        valueType,
        value: m.value,
        unit: mapHCUnit(m.unit),
        capturedAt,
        source: "HEALTH_CONNECT" as const,
        valueSource: "system_api" as const,
        measurementMethod: "SYSTEM_API" as const,
        dataQuality: "HIGH" as const,
        notes: m.source ? `source:${m.source}` : undefined,
      };
    }),
  );

  // Idempotency key based on batch signature (type + value + timestamp)
  const batchSig = JSON.stringify(
    metrics.map((m) => ({
      type: m.type,
      value: m.value,
      timestamp: m.timestamp,
    })),
  );
  const idempotencyDigest = await sha256Hex(batchSig);
  const idempotencyKey = `hc-${idempotencyDigest}`;

  const envelopeDigest = await sha256Hex(`${userId}:${batchSig}`);
  const envelopeId = uuidFromHexHash(envelopeDigest);

  // Window: oldest → newest captured timestamp
  const timestamps = metrics.map((m) => m.timestamp).filter((t) => t > 0);
  const ingestionWindowStart =
    timestamps.length > 0
      ? new Date(Math.min(...timestamps)).toISOString()
      : undefined;
  const ingestionWindowEnd =
    timestamps.length > 0
      ? new Date(Math.max(...timestamps)).toISOString()
      : undefined;

  // Clamp capturedAt so it never exceeds sentAt (nowIso).
  // Health Connect records can carry future-dated timestamps when the device
  // clock was previously skewed; the BE rejects payloads where capturedAt > sentAt.
  const capturedAt =
    ingestionWindowEnd && ingestionWindowEnd > nowIso
      ? nowIso
      : ingestionWindowEnd;

  const envelope: HCIngestEnvelopeV1 = {
    schemaVersion: 1,
    envelopeId,
    idempotencyKey,
    source: "HEALTH_CONNECT",
    sourceVersion: `hc-adapter-${appVersion}`,
    userId,
    device: {
      deviceId,
      deviceType: resolveDeviceType(),
      osName: platform,
      deviceName,
      manufacturer: resolveManufacturer(),
      model: resolveModel(),
      osVersion: resolveOsVersion(),
      appInstalledDeviceId: deviceId,
    },
    syncContext: {
      appVersion,
      platform,
      syncMode:
        options.retryCount && options.retryCount > 0 ? "RETRY" : "BATCH",
      timezone,
      locale,
      syncedAt: nowIso,
      appBuildNumber,
      networkType: options.networkType ?? "unknown",
      retryCount: Math.max(0, options.retryCount ?? 0),
      ingestionWindowStart,
      ingestionWindowEnd,
    },
    observations,
    sentAt: nowIso,
    capturedAt,
    tags: { source: "HEALTH_CONNECT" },
    trace: { batchSize: metrics.length },
  };

  // Validate
  assertValidHCEnvelope(envelope);

  return { envelope };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function mapHCMetricKey(type: HealthConnectMetric["type"]): string {
  const map: Record<HealthConnectMetric["type"], string> = {
    // Vitals
    HEART_RATE: "heart_rate",
    RESTING_HEART_RATE: "resting_heart_rate",
    HEART_RATE_VARIABILITY: "heart_rate_variability",
    BLOOD_PRESSURE: "blood_pressure",
    SPO2: "spo2",
    BODY_TEMPERATURE: "body_temperature",
    RESPIRATORY_RATE: "respiratory_rate",
    // Body Measurement
    WEIGHT: "weight",
    HEIGHT: "height",
    BODY_FAT_PERCENTAGE: "body_fat_percentage",
    BODY_MASS_INDEX: "body_mass_index",
    LEAN_BODY_MASS: "lean_body_mass",
    BASAL_METABOLIC_RATE: "basal_metabolic_rate",
    // Activity
    STEPS: "steps",
    DISTANCE: "distance",
    ACTIVE_CALORIES: "active_calories",
    BASAL_CALORIES: "basal_calories",
    FLOORS_CLIMBED: "floors_climbed",
    // Sleep
    SLEEP: "sleep_duration",
    // Nutrition
    HYDRATION: "hydration",
  };
  return map[type] ?? type.toLowerCase().replace(/[^a-z0-9]+/g, "_");
}

function mapHCUnit(unit: string): UnitValue {
  const map: Record<string, UnitValue> = {
    bpm: "BPM",
    "%": "PERCENT",
    mmHg: "MMHG",
    mmhg: "MMHG",
    steps: "STEPS",
    kcal: "KCAL",
    calories: "KCAL",
    "kcal/day": "KCAL_DAY",
    meters: "METER",
    meter: "METER",
    m: "METER",
    km: "KM",
    kg: "KG",
    mg: "MG_DL",
    mmol: "MMOL_L",
    Celsius: "CELSIUS",
    Fahrenheit: "FAHRENHEIT",
    "br/min": "BR_PER_MIN",
    W: "WATT",
    raw: "RAW",
    string: "STRING",
    "mg/dL": "MG_DL",
    "mmol/L": "MMOL_L",
    "m/s": "MS",
    mL: "ML",
    ml: "ML",
    min: "MIN",
    minutes: "MIN",
  };
  if (!unit) return "UNKNOWN";
  return map[unit.toLowerCase()] ?? map[unit] ?? "UNKNOWN";
}

function assertValidHCEnvelope(envelope: HCIngestEnvelopeV1): void {
  if (!envelope.userId?.trim()) {
    throw new Error("[hcIngestMapper] Invalid envelope: missing userId");
  }
  if (
    !envelope.idempotencyKey ||
    envelope.idempotencyKey.length < 16 ||
    envelope.idempotencyKey.length > 128
  ) {
    throw new Error(
      "[hcIngestMapper] Invalid envelope: idempotencyKey must be 16-128 chars",
    );
  }
  if (
    !Array.isArray(envelope.observations) ||
    envelope.observations.length === 0
  ) {
    throw new Error(
      "[hcIngestMapper] Invalid envelope: observations cannot be empty",
    );
  }
}

function resolvePlatform(): "ANDROID" | "IOS" | "WEB" {
  if (Platform.OS === "ios") return "IOS";
  if (Platform.OS === "android") return "ANDROID";
  return "WEB";
}

function resolveDeviceType(): string {
  if (Platform.OS === 'ios') return 'IOS_PHONE';
  if (Platform.OS === 'android') return 'ANDROID_PHONE';
  return 'WEB_CLIENT';
}

function resolveManufacturer(): string | undefined {
  if (Platform.OS === "ios") return "Apple";
  if (Platform.OS === "android") return "Android";
  return undefined;
}

function resolveModel(): string | undefined {
  const appName = Application.applicationName;
  return typeof appName === "string" && appName.trim().length > 0
    ? appName.trim()
    : undefined;
}

function resolveOsVersion(): string | undefined {
  return Platform.Version == null ? undefined : String(Platform.Version);
}

async function resolveDeviceId(): Promise<string> {
  try {
    if (Platform.OS === "android") {
      return Application.getAndroidId() || "android-device";
    }
    if (Platform.OS === "ios") {
      return (await Application.getIosIdForVendorAsync()) || "ios-device";
    }
  } catch {
    // fall through
  }
  return Application.applicationId ?? "web-device";
}

async function sha256Hex(value: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value);
}

function uuidFromHexHash(value: string): string {
  let normalized = value.toLowerCase().replace(/[^a-f0-9]/g, "");
  if (normalized.length < 32) {
    normalized = normalized.padEnd(32, "0");
  }
  const hex = normalized.slice(0, 32).split("");
  hex[12] = "4";
  const variantNibble = Number.parseInt(hex[16], 16);
  hex[16] = ((variantNibble & 0x3) | 0x8).toString(16);
  return [
    hex.slice(0, 8).join(""),
    hex.slice(8, 12).join(""),
    hex.slice(12, 16).join(""),
    hex.slice(16, 20).join(""),
    hex.slice(20, 32).join(""),
  ].join("-");
}

// ─── SQLite batch mapper (for SyncManager) ─────────────────────────────────────

/**
 * Maps a batch of BoraclePayload (written by useHealthConnectStream via
 * UniversalHealthConnectAdapter) into the UnifiedIngestPayloadV1 format
 * that SyncManager uses for all three sources (BLE, HealthKit, HealthConnect).
 */

// Maximum age for Health Connect data (24 hours) - backend rejects data too old
const MAX_HC_DATA_AGE_MS = 24 * 60 * 60 * 1000;

export async function mapHCBatchToUnifiedIngestPayloadV1(
  batch: Array<BoraclePayload & { db_id?: number }>,
  options: { syncMode?: BleSyncMode; networkType?: string; retryCount?: number } = {}
): Promise<UnifiedIngestPayloadV1> {
  const credentials = await getAuthCredentials();
  const userId = credentials?.userId?.trim();
  if (!userId) {
    throw new Error('Missing signed-in user id for HealthConnect ingest');
  }

  const nowMs = Date.now();
  const cutoffMs = nowMs - MAX_HC_DATA_AGE_MS;

  // Filter out data older than MAX_HC_DATA_AGE_MS to avoid backend rejection
  const validBatch = batch.filter((item) => item.timestamp >= cutoffMs);

  if (validBatch.length === 0) {
    // Return empty envelope for old data (will be marked as synced)
    throw new Error('All HC data is too old to sync (older than 24h)');
  }

  if (validBatch.length < batch.length) {
    console.info(`[hcIngestMapper] Filtered ${batch.length - validBatch.length} old HC records, keeping ${validBatch.length}`);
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

  const observationResults = await Promise.all(validBatch.map((item) => mapObservationFromPayload(item, nowIso)));
  const observations = observationResults.map((entry) => entry.observation);
  const observationDbIdByObservationId = observationResults.reduce<Record<string, number>>((acc, entry) => {
    if (typeof entry.dbId === 'number') {
      acc[entry.observation.observationId] = entry.dbId;
    }
    return acc;
  }, {});

  // Filter out observations with null values - backend requires @NotNull value
  const validObservations = observationResults
    .filter((entry) => entry.observation.value != null)
    .map((entry) => entry.observation);

  if (validObservations.length === 0) {
    throw new Error('All HC observations have null values - nothing to sync');
  }

  if (validObservations.length < observationResults.length) {
    console.warn(`[hcIngestMapper] Filtered ${observationResults.length - validObservations.length} observations with null values`);
  }

  const capturedAt = validObservations
    .map((o) => o.capturedAt)
    .filter(Boolean)
    .sort()
    .at(-1);

  // Clamp envelope-level capturedAt so it never exceeds sentAt (nowIso).
  // Health Connect records can carry skewed timestamps; the BE rejects payloads
  // where capturedAt > sentAt. We use the latest observation timestamp as the
  // envelope-level capturedAt for consistency.
  const envelopeCapturedAt =
    capturedAt && capturedAt > nowIso ? nowIso : capturedAt;

  const batchSignature = JSON.stringify(
    validBatch.map((item) => ({
      device_id: item.device_id,
      metric_type: item.metric_type,
      unit: item.unit,
      timestamp: item.timestamp,
      value: item.payload?.value,
      secondary_values: item.payload?.secondary_values ?? {},
    }))
  );

  const idempotencyDigest = await sha256Hex(batchSignature);
  const idempotencyKey = `hc-${idempotencyDigest}`;
  const envelopeDigest = await sha256Hex(`${userId}:${batchSignature}`);
  const envelopeId = uuidFromHexHash(envelopeDigest);

  const envelope = {
    schemaVersion: 1,
    envelopeId,
    idempotencyKey,
    source: 'HEALTH_CONNECT' as const,
    sourceVersion: `healthconnect-adapter-${appVersion}`,
    userId,
    device: {
      deviceId,
      deviceType: resolveDeviceType(),
      osName: platform,
      deviceName,
      manufacturer: resolveManufacturer(),
      model: resolveModel(),
      osVersion: resolveOsVersion(),
      appInstalledDeviceId: deviceId,
    },
    syncContext: {
      appVersion,
      platform,
      syncMode: options.syncMode ?? 'BATCH',
      timezone,
      locale,
      syncedAt: nowIso,
      appBuildNumber,
      networkType: normalizeNetworkType(options.networkType),
      retryCount: Math.max(0, options.retryCount ?? 0),
    },
    observations: validObservations as any,
    sentAt: nowIso,
    capturedAt: envelopeCapturedAt,
    rawPayload: {
      sourceRawType: 'HEALTHCONNECT_SQLITE_BATCH',
      sourceRawVersion: '1',
      payload: {
        batchSize: validObservations.length,
        originalBatchSize: batch.length,
        filteredCount: observationResults.length - validObservations.length,
        dbIds: validBatch.map((item) => item.db_id).filter((v): v is number => typeof v === 'number'),
      },
      ingestWarnings: validObservations.length > 100 ? ['batch_aggregated_for_sync'] : [],
    },
    tags: { source: 'HEALTH_CONNECT' },
    trace: {
      platform,
      syncMode: options.syncMode ?? 'BATCH',
      networkType: normalizeNetworkType(options.networkType),
      retryCount: Math.max(0, options.retryCount ?? 0),
    },
  } as any;

  assertValidEnvelope(envelope);

  return {
    envelope: envelope as UnifiedIngestPayloadV1['envelope'],
    observationDbIdByObservationId,
  };
}

async function mapObservationFromPayload(item: BoraclePayload & { db_id?: number }, nowIso: string) {
  const secondaryValues = normalizeObject(item.payload?.secondary_values ?? {});
  let capturedAt = new Date(item.timestamp).toISOString();
  if (capturedAt > nowIso) {
    capturedAt = nowIso;
  }
  
  // Extract value from various possible keys (Health Connect writes different keys)
  let value: number | string | boolean = item.payload?.value;
  if (value == null) {
    // Try alternative keys that HealthConnectService uses
    const payload = item.payload as Record<string, unknown>;
    value = (payload?.count ?? payload?.percentage ?? payload?.systolic ?? value) as number | string | boolean;
  }
  
  // Handle blood pressure - extract systolic as primary value, diastolic as secondary
  const metricType = String(item.metric_type);
  if (metricType === 'BLOOD_PRESSURE' || metricType === 'BLOOD_PRESSURE_SYSTOLIC') {
    // Diastolic is stored in secondary_values by UniversalHealthConnectAdapter
    if (secondaryValues.diastolic == null) {
      const payload = item.payload as Record<string, unknown>;
      secondaryValues.diastolic = (payload.diastolic ?? null) as JsonValue;
    }
  }
  
  const valueType: 'NUMBER' | 'STRING' | 'BOOLEAN' =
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

  return {
    dbId: item.db_id,
    observation: {
      observationId: uuidFromHexHash(observationDigest),
      metricKey: mapHCMetricKeyFromPayload(item.metric_type),
      valueType,
      value: value as any,
      unit: mapUnitFromPayload(item.unit),
      capturedAt,
      source: 'HEALTH_CONNECT' as const,
      valueSource: 'system_api' as const,
      measurementMethod: 'SYSTEM_API' as const,
      dataQuality: 'HIGH' as const,
      secondaryValues,
      rawRef: typeof item.db_id === 'number' ? `raw-${item.db_id}` : undefined,
      vendorMetricKey: stringValue(secondaryValues.vendor_metric_key) ?? item.metric_type,
      sensorType: stringValue(secondaryValues.sensor_type) ?? item.metric_type,
    },
  };
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function mapHCMetricKeyFromPayload(metricType: string): string {
  const canonical: Record<string, string> = {
    // Vitals
    HEART_RATE: 'heart_rate',
    RESTING_HEART_RATE: 'resting_heart_rate',
    HEART_RATE_VARIABILITY: 'heart_rate_variability',
    BLOOD_PRESSURE_SYSTOLIC: 'blood_pressure',
    SPO2: 'spo2',
    BODY_TEMPERATURE: 'body_temperature',
    RESPIRATORY_RATE: 'respiratory_rate',
    // Body
    WEIGHT: 'weight',
    HEIGHT: 'height',
    BODY_FAT_PERCENTAGE: 'body_fat_percentage',
    BODY_MASS_INDEX: 'body_mass_index',
    LEAN_BODY_MASS: 'lean_body_mass',
    BASAL_METABOLIC_RATE: 'basal_metabolic_rate',
    // Activity
    STEP_COUNT: 'steps',
    ACTIVE_ENERGY_BURNED: 'active_calories',
    BASAL_ENERGY_BURNED: 'basal_calories',
    DISTANCE_WALKING_RUNNING: 'distance',
    FLOORS_CLIMBED: 'floors_climbed',
    // Sleep
    SLEEP_DURATION: 'sleep_duration',
    // Nutrition
    HYDRATION: 'hydration',
  };
  if (canonical[metricType]) return canonical[metricType];
  return metricType.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'unknown_metric';
}

function mapUnitFromPayload(unit: string | null | undefined): string {
  const canonical: Record<string, string> = {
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
    kcal: 'KCAL',
    'kcal/day': 'KCAL_DAY',
    count: 'COUNT',
    m: 'METER',
    km: 'KM',
    steps: 'STEPS',
    calories: 'KCAL',
    meters: 'METER',
    meter: 'METER',
    mL: 'ML',
    ml: 'ML',
    min: 'MIN',
    minutes: 'MIN',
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
}
