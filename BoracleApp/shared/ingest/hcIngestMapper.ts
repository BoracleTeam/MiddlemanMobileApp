/**
 * Health Connect → Boracle Unified Ingest V1 mapper.
 *
 * Mirrors bleIngestMapper.ts but source = 'HEALTH_CONNECT',
 * valueSource = 'health_connect_sdk', measurementMethod = 'PASSIVE_COLLECTION'.
 *
 * HC data volume is low (≤10 metric types per poll) so we POST directly —
 * no SQLite buffering needed like the high-throughput BLE path.
 */

import * as Application from "expo-application";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";

import type { HealthConnectMetric } from "@/domains/healthconnect/services/HealthConnectService";
import { getAuthCredentials } from "@/services/tokenManager";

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
  | "METER"
  | "KM"
  | "MS"
  | "MG_DL"
  | "MMOL_L"
  | "WATT"
  | "COUNT"
  | "RAW"
  | "STRING"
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
    valueSource: "health_connect_sdk";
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
      return {
        observationId: uuidFromHexHash(digest),
        metricKey: mapHCMetricKey(m.type),
        valueType: "NUMBER" as const,
        value: m.value,
        unit: mapHCUnit(m.unit),
        capturedAt,
        source: "HEALTH_CONNECT" as const,
        valueSource: "health_connect_sdk" as const,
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
    HEART_RATE: "heart_rate",
    BLOOD_PRESSURE: "blood_pressure",
    SPO2: "spo2",
    STEPS: "steps",
    CALORIES: "active_calories",
    DISTANCE: "distance",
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
    meters: "METER",
    meter: "METER",
    m: "METER",
    km: "KM",
    kg: "KG",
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

function resolveDeviceType(): "APPLE_HEALTH" | "HEALTH_CONNECT" | "WEB_CLIENT" {
  if (Platform.OS === "ios") return "APPLE_HEALTH";
  if (Platform.OS === "android") return "HEALTH_CONNECT";
  return "WEB_CLIENT";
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
