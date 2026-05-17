/**
 * Health Connect Service for Android
 * Manages permissions, data fetching, and sync
 *
 * Integrated with react-native-health-connect SDK
 */

import { Linking, Platform } from "react-native";

import {
  SdkAvailabilityStatus,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  readRecords,
} from "react-native-health-connect";

import { getSharedPayloadStore } from "@/shared/storage/syncRuntime";
import { metricEventEmitter } from "@/shared/events/MetricEventEmitter";
import { UniversalHealthConnectAdapter } from "../adapters/UniversalHealthConnectAdapter";

// ─── Metric Type (UPPERCASE for internal use) ──────────────────────────────────

export type HealthConnectMetric =
  // Vitals
  | { type: "HEART_RATE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "RESTING_HEART_RATE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BLOOD_PRESSURE"; value: number; unit: string; timestamp: number; source?: string; systolicValue?: number; diastolicValue?: number }
  | { type: "OXYGEN_SATURATION"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BODY_TEMPERATURE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "RESPIRATORY_RATE"; value: number; unit: string; timestamp: number; source?: string }
  // Body Measurement
  | { type: "WEIGHT"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "HEIGHT"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BODY_FAT"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BASAL_METABOLIC_RATE"; value: number; unit: string; timestamp: number; source?: string }
  // Activity
  | { type: "STEPS"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "DISTANCE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "ACTIVE_CALORIES"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "FLOORS_CLIMBED"; value: number; unit: string; timestamp: number; source?: string }
  // Sleep
  | { type: "SLEEP"; value: number; unit: string; timestamp: number; source?: string; sleepStage?: string }
  // Nutrition
  | { type: "HYDRATION"; value: number; unit: string; timestamp: number; source?: string };

export type SyncStatus = "idle" | "syncing" | "success" | "error";

// ─── Mapping UPPERCASE → PascalCase (thư viện dùng PascalCase) ─────────────────

const HC_TYPE_TO_LIBRARY: Record<string, string> = {
  HEART_RATE: "HeartRate",
  RESTING_HEART_RATE: "RestingHeartRate",
  BLOOD_PRESSURE: "BloodPressure",
  OXYGEN_SATURATION: "OxygenSaturation",
  BODY_TEMPERATURE: "BodyTemperature",
  RESPIRATORY_RATE: "RespiratoryRate",
  WEIGHT: "Weight",
  HEIGHT: "Height",
  BODY_FAT: "BodyFat",
  BASAL_METABOLIC_RATE: "BasalMetabolicRate",
  STEPS: "Steps",
  DISTANCE: "Distance",
  ACTIVE_CALORIES: "ActiveCaloriesBurned",
  FLOORS_CLIMBED: "FloorsClimbed",
  SLEEP: "SleepSession",
  HYDRATION: "Hydration",
};

// ─── Health Connect Service ───────────────────────────────────────────────────

export class HealthConnectService {
  private static readonly HC_PROVIDER_PACKAGE = "com.google.android.apps.healthdata";
  private syncStatus: SyncStatus = "idle";
  private lastSyncTime: number | null = null;
  private metrics: HealthConnectMetric[] = [];
  private isInitialized = false;
  private initPromise: Promise<boolean> | null = null;
  private lastSdkStatus: number | null = null;

  private async openHealthConnectInstallOrUpdatePage(): Promise<void> {
    const marketUrl = `market://details?id=${HealthConnectService.HC_PROVIDER_PACKAGE}`;
    const webUrl = `https://play.google.com/store/apps/details?id=${HealthConnectService.HC_PROVIDER_PACKAGE}`;

    try {
      const canOpenMarket = await Linking.canOpenURL(marketUrl);
      if (canOpenMarket) {
        await Linking.openURL(marketUrl);
        return;
      }
      await Linking.openURL(webUrl);
    } catch (e) {
      console.warn("[HealthConnectService] Failed to open Play Store for Health Connect:", e);
    }
  }

  private async tryOpenSettingsFallback(reason: string): Promise<void> {
    if (Platform.OS !== "android") return;

    if (this.lastSdkStatus === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
      console.log(`[HealthConnectService] Provider update required, opening Play Store (${reason})`);
      await this.openHealthConnectInstallOrUpdatePage();
      return;
    }

    try {
      console.log(`[HealthConnectService] Opening Health Connect settings fallback (${reason})`);
      await openHealthConnectSettings();
    } catch (e) {
      console.warn("[HealthConnectService] Failed to open HC settings:", e);
      await this.openHealthConnectInstallOrUpdatePage();
    }
  }

  private async ensureInitialized(): Promise<boolean> {
    if (Platform.OS !== "android") return false;
    if (this.isInitialized) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const sdkStatus = await getSdkStatus();
        this.lastSdkStatus = sdkStatus;
        console.log("[HealthConnectService] SDK status:", sdkStatus, "(SDK_AVAILABLE=3)");

        if (sdkStatus !== SdkAvailabilityStatus.SDK_AVAILABLE) {
          console.warn("[HealthConnectService] SDK not available. Status:", sdkStatus);
          if (sdkStatus === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
            console.warn("[HealthConnectService] Health Connect app is missing or outdated.");
          }
          return false;
        }

        const initialized = await initialize();
        this.isInitialized = initialized;
        console.log("[HealthConnectService] initialize() result:", initialized);
        return initialized;
      } catch (error) {
        console.error("[HealthConnectService] Initialize failed:", error);
        return false;
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  async requestPermissions(): Promise<boolean> {
    try {
      const ready = await this.ensureInitialized();
      if (!ready) {
        await this.tryOpenSettingsFallback("sdk-not-ready");
        return false;
      }

      console.log("[HealthConnectService] Opening Health Connect settings for manual permission grant");
      await openHealthConnectSettings();

      await new Promise(resolve => setTimeout(resolve, 2000));

      let grantedPermissions = await getGrantedPermissions();
      const recordTypes = Object.values(HC_TYPE_TO_LIBRARY);
      let anyGranted = recordTypes.some((recordType) =>
        grantedPermissions.some(
          (p) => p.accessType === "read" && p.recordType === recordType,
        ),
      );

      for (let retry = 0; retry < 10 && !anyGranted; retry++) {
        console.log(`[HealthConnectService] Retry ${retry + 1}: waiting for permissions...`);
        await new Promise(resolve => setTimeout(resolve, 1000));
        grantedPermissions = await getGrantedPermissions();
        anyGranted = recordTypes.some((recordType) =>
          grantedPermissions.some(
            (p) => p.accessType === "read" && p.recordType === recordType,
          ),
        );
      }

      console.log("[HealthConnectService] After settings open - Granted:", JSON.stringify(grantedPermissions), "anyGranted:", anyGranted);
      return anyGranted;
    } catch (error) {
      console.error("[HealthConnectService] Permission request failed:", error);
      return false;
    }
  }

  async hasPermissions(): Promise<boolean> {
    try {
      const ready = await this.ensureInitialized();
      if (!ready) return false;

      const grantedPermissions = await getGrantedPermissions();
      console.log("[HealthConnectService] Granted permissions:", JSON.stringify(grantedPermissions));

      const recordTypes = Object.values(HC_TYPE_TO_LIBRARY);
      const anyGranted = recordTypes.some((recordType) =>
        grantedPermissions.some(
          (p) => p.accessType === "read" && p.recordType === recordType,
        ),
      );

      console.log("[HealthConnectService] hasPermissions:", anyGranted);
      return anyGranted;
    } catch (err) {
      console.error("[HealthConnectService] hasPermissions error:", err);
      return false;
    }
  }

  async getGrantedMetricTypes(): Promise<string[]> {
    try {
      const ready = await this.ensureInitialized();
      if (!ready) return [];

      const grantedPermissions = await getGrantedPermissions();
      const grantedReadTypes = grantedPermissions
        .filter((p) => p.accessType === "read")
        .map((p) => p.recordType);

      // Map library types back to UPPERCASE
      const libraryToHCType: Record<string, string> = {};
      for (const [hcType, libType] of Object.entries(HC_TYPE_TO_LIBRARY)) {
        libraryToHCType[libType] = hcType;
      }

      const kinds = grantedReadTypes
        .map((libType) => libraryToHCType[libType])
        .filter(Boolean);

      return kinds;
    } catch (err) {
      console.error("[HealthConnectService] getGrantedMetricTypes error:", err);
      return [];
    }
  }

  async fetchLatestMetrics(daysBack = 1): Promise<HealthConnectMetric[]> {
    try {
      const ready = await this.ensureInitialized();
      if (!ready) return [];

      const now = Date.now();
      const rangeStart = now - Math.max(1, daysBack) * 24 * 60 * 60 * 1000;

      const metrics: HealthConnectMetric[] = [];

      // ── Vitals ────────────────────────────────────────────────────────────────

      await this._fetchMetric(
        "HEART_RATE",
        (rec) => ({
          type: "HEART_RATE" as const,
          value: rec.samples?.[0]?.beatsPerMinute || 0,
          unit: "bpm",
          timestamp: new Date(rec.endTime ?? rec.startTime).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      await this._fetchMetric(
        "RESTING_HEART_RATE",
        (rec) => ({
          type: "RESTING_HEART_RATE" as const,
          value: rec.beatsPerMinute ?? 0,
          unit: "bpm",
          timestamp: new Date(rec.time).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      await this._fetchMetric(
        "BLOOD_PRESSURE",
        (rec) => ({
          type: "BLOOD_PRESSURE" as const,
          value: rec.systolic?.inMillimetersOfMercury || 0,
          unit: "mmHg",
          timestamp: new Date(rec.time).getTime(),
          source: "Health Connect",
          systolicValue: rec.systolic?.inMillimetersOfMercury || 0,
          diastolicValue: rec.diastolic?.inMillimetersOfMercury || 0,
        }),
        metrics,
        rangeStart,
        now,
      );

      await this._fetchMetric(
        "OXYGEN_SATURATION",
        (rec) => {
          const pct = rec.percentage ?? 0;
          return {
            type: "OXYGEN_SATURATION" as const,
            value: pct <= 1 ? pct * 100 : pct,
            unit: "%",
            timestamp: new Date(rec.time).getTime(),
            source: "Health Connect",
          };
        },
        metrics,
        rangeStart,
        now,
      );

      await this._fetchMetric(
        "BODY_TEMPERATURE",
        (rec) => ({
          type: "BODY_TEMPERATURE" as const,
          value: rec.temperature?.inCelsius ?? 0,
          unit: "Celsius",
          timestamp: new Date(rec.time).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      await this._fetchMetric(
        "RESPIRATORY_RATE",
        (rec) => ({
          type: "RESPIRATORY_RATE" as const,
          value: Math.round(rec.rate ?? 0),
          unit: "br/min",
          timestamp: new Date(rec.time).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      // ── Body Measurement ─────────────────────────────────────────────────────

      await this._fetchMetric(
        "WEIGHT",
        (rec) => ({
          type: "WEIGHT" as const,
          value: parseFloat((rec.weight?.inKilograms ?? 0).toFixed(2)),
          unit: "kg",
          timestamp: new Date(rec.time).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      await this._fetchMetric(
        "HEIGHT",
        (rec) => ({
          type: "HEIGHT" as const,
          value: parseFloat((rec.height?.inMeters ?? 0).toFixed(2)),
          unit: "m",
          timestamp: new Date(rec.time).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      await this._fetchMetric(
        "BODY_FAT",
        (rec) => {
          const pct = rec.percentage ?? 0;
          return {
            type: "BODY_FAT" as const,
            value: pct <= 1 ? pct * 100 : pct,
            unit: "%",
            timestamp: new Date(rec.time).getTime(),
            source: "Health Connect",
          };
        },
        metrics,
        rangeStart,
        now,
      );

      await this._fetchMetric(
        "BASAL_METABOLIC_RATE",
        (rec) => ({
          type: "BASAL_METABOLIC_RATE" as const,
          value: Math.round((rec.basalMetabolicRate?.inWatts ?? 0) * 0.0144),
          unit: "kcal/day",
          timestamp: new Date(rec.time).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      // ── Activity ─────────────────────────────────────────────────────────────

      await this._fetchMetric(
        "STEPS",
        (rec) => ({
          type: "STEPS" as const,
          value: Math.round(rec.count ?? 0),
          unit: "steps",
          timestamp: new Date(rec.endTime ?? rec.startTime).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      await this._fetchMetric(
        "DISTANCE",
        (rec) => ({
          type: "DISTANCE" as const,
          value: Math.round(rec.distance?.inMeters ?? 0),
          unit: "m",
          timestamp: new Date(rec.endTime ?? rec.startTime).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      await this._fetchMetric(
        "ACTIVE_CALORIES",
        (rec) => ({
          type: "ACTIVE_CALORIES" as const,
          value: Math.round(rec.energy?.inKilocalories ?? 0),
          unit: "kcal",
          timestamp: new Date(rec.endTime ?? rec.startTime).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      await this._fetchMetric(
        "FLOORS_CLIMBED",
        (rec) => ({
          type: "FLOORS_CLIMBED" as const,
          value: Math.round(rec.floors ?? 0),
          unit: "count",
          timestamp: new Date(rec.endTime ?? rec.startTime).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      // ── Sleep ────────────────────────────────────────────────────────────────

      await this._fetchSleepMetrics(metrics, rangeStart, now);

      // ── Nutrition ─────────────────────────────────────────────────────────────

      await this._fetchMetric(
        "HYDRATION",
        (rec) => ({
          type: "HYDRATION" as const,
          value: Math.round(rec.volume?.inMilliliters ?? 0),
          unit: "mL",
          timestamp: new Date(rec.endTime ?? rec.startTime).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      this.metrics = metrics;
      this.lastSyncTime = Date.now();
      return metrics;
    } catch (error) {
      console.error("[HealthConnectService] Fetch metrics failed:", error);
      return [];
    }
  }

  private async _fetchMetric<T extends HealthConnectMetric>(
    metricType: string,
    mapper: (rec: any) => T,
    results: HealthConnectMetric[],
    rangeStart: number,
    now: number,
  ): Promise<void> {
    const libraryType = HC_TYPE_TO_LIBRARY[metricType];
    if (!libraryType) {
      console.warn(`[HealthConnectService] Unknown metric type: ${metricType}`);
      return;
    }

    try {
      const data = await readRecords(libraryType as any, {
        timeRangeFilter: {
          operator: "between",
          startTime: new Date(rangeStart).toISOString(),
          endTime: new Date(now).toISOString(),
        },
      });

      if (data?.records?.length > 0) {
        const latest = data.records[data.records.length - 1];
        console.log(`[HealthConnectService] _fetchMetric ${metricType}: records=${data.records.length}, latest=`, JSON.stringify(latest));
        const mapped = mapper(latest);
        console.log(`[HealthConnectService] _fetchMetric ${metricType}: mapped.value=${mapped.value}`);
        if (mapped.value > 0) {
          results.push(mapped);
        }
      } else {
        console.log(`[HealthConnectService] _fetchMetric ${metricType}: no records (${data?.records?.length})`);
      }
    } catch (e) {
      console.warn(`[HealthConnectService] Failed to fetch ${metricType}:`, e);
    }
  }

  private async _fetchSleepMetrics(
    results: HealthConnectMetric[],
    rangeStart: number,
    now: number,
  ): Promise<void> {
    try {
      const data = await readRecords("SleepSession", {
        timeRangeFilter: {
          operator: "between",
          startTime: new Date(rangeStart).toISOString(),
          endTime: new Date(now).toISOString(),
        },
      });

      if (data?.records?.length > 0) {
        const latest = data.records[data.records.length - 1];
        const startMs = new Date(latest.startTime).getTime();
        const endMs = new Date(latest.endTime).getTime();
        const durationMinutes = Math.round((endMs - startMs) / 60000);

        let primaryStage = "asleepUnspecified";
        if (latest.stages?.length > 0) {
          primaryStage = latest.stages[latest.stages.length - 1].stage ?? "asleepUnspecified";
        }

        results.push({
          type: "SLEEP",
          value: durationMinutes,
          unit: "min",
          timestamp: endMs,
          source: "Health Connect",
          sleepStage: primaryStage,
        });
      }
    } catch (e) {
      console.warn("[HealthConnectService] Failed to fetch sleep:", e);
    }
  }

  async syncData(daysBack = 1): Promise<{
    success: boolean;
    count: number;
    error?: string;
  }> {
    try {
      this.syncStatus = "syncing";
      const metrics = await this.fetchLatestMetrics(daysBack);

      if (metrics.length === 0) {
        this.syncStatus = "success";
        return { success: true, count: 0 };
      }

      // Convert HealthConnect metrics to BoraclePayload and insert into SQLite
      // Note: Blood pressure returns 2 records (systolic + diastolic)
      console.log(`[HealthConnectService] syncData: metrics before filter=`, JSON.stringify(metrics));
      const payloadResults = metrics
        .filter(m => m.value > 0)
        .map(m => UniversalHealthConnectAdapter.mapMetric(m));

      // Flatten: BP returns array, others return single object
      const payloads = payloadResults.flat();

      console.log(`[HealthConnectService] syncData: payloads after filter=`, JSON.stringify(payloads));
      if (payloads.length > 0) {
        const store = getSharedPayloadStore();
        const insertedCount = await store.insertHealthObservations(payloads);
        console.log(`[HealthConnectService] Inserted ${insertedCount} records into health_observations`);
      }

      this.syncStatus = "success";
      this.lastSyncTime = Date.now();
      return { success: true, count: payloads.length };
    } catch (error) {
      this.syncStatus = "error";
      const message = error instanceof Error ? error.message : "Sync failed";
      console.error("[HealthConnectService] Sync failed:", error);
      return { success: false, count: 0, error: message };
    }
  }

  getLastSyncTime(): number | null {
    return this.lastSyncTime;
  }

  getSyncStatus(): SyncStatus {
    return this.syncStatus;
  }

  getMetrics(): HealthConnectMetric[] {
    return this.metrics;
  }

  openSettings(): void {
    if (Platform.OS !== "android") return;
    void this.tryOpenSettingsFallback("manual-open");
  }
}

export const healthConnectService = new HealthConnectService();
