/**
 * Health Connect Service for Android
 * Manages permissions, data fetching, and sync
 *
 * Integrated with react-native-health-connect SDK
 *
 * Supported metrics (mirrors Apple HealthKit coverage):
 * - Vitals: HeartRate, RestingHeartRate, HeartRateVariability, BloodPressure,
 *            OxygenSaturation, BodyTemperature, RespiratoryRate
 * - Body: Weight, Height, BodyFatPercentage, BodyMassIndex, LeanBodyMass,
 *         BasalMetabolicRate
 * - Activity: Steps, Distance, ActiveCalories, BasalCalories, FloorsClimbed
 * - Sleep: SleepSession
 * - Nutrition: Hydration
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

// ─── Permission Record Types ───────────────────────────────────────────────────

/**
 * All Health Connect record types we request read permissions for.
 * This must match what's declared in the Android manifest.
 * Sync with UniversalHealthConnectAdapter.resolveMetricTypeAndUnit().
 */
const PERMISSION_RECORD_TYPES = [
  // Vitals
  "HeartRate",
  "RestingHeartRate",
  "HeartRateVariability",
  "BloodPressure",
  "OxygenSaturation",
  "BodyTemperature",
  "RespiratoryRate",
  // Body Measurement
  "Weight",
  "Height",
  "BodyFat",
  "BodyMassIndex",
  "LeanBodyMass",
  "BasalMetabolicRate",
  // Activity
  "Steps",
  "Distance",
  "ActiveCaloriesBurned",
  "BasalEnergyBurned",
  "FloorsClimbed",
  // Sleep
  "SleepSession",
  // Nutrition
  "Hydration",
] as const;

// ─── Metric Type ──────────────────────────────────────────────────────────────

/**
 * All Health Connect metric types supported by this app.
 * Matches the coverage provided by Apple HealthKit (iOS).
 */
export type HealthConnectMetric =
  // Vitals
  | { type: "HEART_RATE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "RESTING_HEART_RATE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "HEART_RATE_VARIABILITY"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BLOOD_PRESSURE"; value: number; unit: string; timestamp: number; source?: string; secondaryValue?: number }
  | { type: "SPO2"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BODY_TEMPERATURE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "RESPIRATORY_RATE"; value: number; unit: string; timestamp: number; source?: string }
  // Body Measurement
  | { type: "WEIGHT"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "HEIGHT"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BODY_FAT_PERCENTAGE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BODY_MASS_INDEX"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "LEAN_BODY_MASS"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BASAL_METABOLIC_RATE"; value: number; unit: string; timestamp: number; source?: string }
  // Activity
  | { type: "STEPS"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "DISTANCE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "ACTIVE_CALORIES"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BASAL_CALORIES"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "FLOORS_CLIMBED"; value: number; unit: string; timestamp: number; source?: string }
  // Sleep
  | { type: "SLEEP"; value: number; unit: string; timestamp: number; source?: string; sleepStage?: string }
  // Nutrition
  | { type: "HYDRATION"; value: number; unit: string; timestamp: number; source?: string };

export type SyncStatus = "idle" | "syncing" | "success" | "error";

// ─── Health Connect Service ───────────────────────────────────────────────────

export class HealthConnectService {
  private static readonly HC_PROVIDER_PACKAGE =
    "com.google.android.apps.healthdata";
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
      console.warn(
        "[HealthConnectService] Failed to open Play Store for Health Connect:",
        e,
      );
    }
  }

  private async tryOpenSettingsFallback(reason: string): Promise<void> {
    if (Platform.OS !== "android") return;

    if (
      this.lastSdkStatus ===
      SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED
    ) {
      console.log(
        `[HealthConnectService] Provider update required, opening Play Store (${reason})`,
      );
      await this.openHealthConnectInstallOrUpdatePage();
      return;
    }

    try {
      console.log(
        `[HealthConnectService] Opening Health Connect settings fallback (${reason})`,
      );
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
        console.log(
          "[HealthConnectService] SDK status:",
          sdkStatus,
          "(SDK_AVAILABLE=3)",
        );
        if (sdkStatus !== SdkAvailabilityStatus.SDK_AVAILABLE) {
          console.warn(
            "[HealthConnectService] SDK not available. Status:",
            sdkStatus,
          );
          if (
            sdkStatus ===
            SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED
          ) {
            console.warn(
              "[HealthConnectService] Health Connect app is missing or outdated.",
            );
          }
          return false;
        }

        const initialized = await initialize();
        this.isInitialized = initialized;
        console.log("[HealthConnectService] initialize() result:", initialized);

        if (!initialized) {
          console.warn("[HealthConnectService] SDK initialize returned false");
        }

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

  /**
   * Request permission to read health data.
   * Opens Health Connect settings so user can grant permissions manually.
   */
  async requestPermissions(): Promise<boolean> {
    try {
      const ready = await this.ensureInitialized();
      if (!ready) {
        await this.tryOpenSettingsFallback("sdk-not-ready");
        return false;
      }

      console.log(
        "[HealthConnectService] Opening Health Connect settings for manual permission grant",
      );
      await openHealthConnectSettings();

      // Wait for user to grant permissions in Health Connect app
      // Give user time to navigate and toggle permissions
      await new Promise(resolve => setTimeout(resolve, 2000));

      let grantedPermissions = await getGrantedPermissions();
      let anyGranted = PERMISSION_RECORD_TYPES.some((recordType) =>
        grantedPermissions.some(
          (p) => p.accessType === "read" && p.recordType === recordType,
        ),
      );

      // Keep retrying while user might still be in HC app
      for (let retry = 0; retry < 10 && !anyGranted; retry++) {
        console.log(`[HealthConnectService] Retry ${retry + 1}: waiting for permissions...`);
        await new Promise(resolve => setTimeout(resolve, 1000));
        grantedPermissions = await getGrantedPermissions();
        anyGranted = PERMISSION_RECORD_TYPES.some((recordType) =>
          grantedPermissions.some(
            (p) => p.accessType === "read" && p.recordType === recordType,
          ),
        );
      }

      console.log(
        "[HealthConnectService] After settings open - Granted:",
        JSON.stringify(grantedPermissions),
        "anyGranted:",
        anyGranted,
      );

      return anyGranted;
    } catch (error) {
      console.error("[HealthConnectService] Permission request failed:", error);
      return false;
    }
  }

  /**
   * Check if permissions are granted.
   */
  async hasPermissions(): Promise<boolean> {
    try {
      const ready = await this.ensureInitialized();
      if (!ready) return false;

      const grantedPermissions = await getGrantedPermissions();
      console.log(
        "[HealthConnectService] Granted permissions:",
        JSON.stringify(grantedPermissions),
      );

      const anyGranted = PERMISSION_RECORD_TYPES.some((recordType) =>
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

  /**
   * Get the list of metric kinds for which the user has granted read permissions.
   */
  async getGrantedMetricTypes(): Promise<string[]> {
    try {
      const ready = await this.ensureInitialized();
      if (!ready) return [];

      const grantedPermissions = await getGrantedPermissions();
      const grantedReadTypes = grantedPermissions
        .filter((p) => p.accessType === "read")
        .map((p) => p.recordType);

      const HC_TYPE_TO_KIND: Record<string, string> = {
        // Vitals
        HeartRate: "heart",
        RestingHeartRate: "resting_heart_rate",
        HeartRateVariability: "heart_rate_variability",
        BloodPressure: "blood_pressure",
        OxygenSaturation: "spo2",
        BodyTemperature: "body_temperature",
        RespiratoryRate: "respiratory_rate",
        // Body
        Weight: "weight",
        Height: "height",
        BodyFat: "body_fat_percentage",
        BodyMassIndex: "body_mass_index",
        LeanBodyMass: "lean_body_mass",
        BasalMetabolicRate: "basal_metabolic_rate",
        // Activity
        Steps: "steps",
        Distance: "distance",
        ActiveCaloriesBurned: "active_calories",
        BasalEnergyBurned: "basal_calories",
        FloorsClimbed: "floors_climbed",
        // Sleep
        SleepSession: "sleep",
        // Nutrition
        Hydration: "hydration",
      };

      const kinds = grantedReadTypes
        .map((type) => HC_TYPE_TO_KIND[type])
        .filter(Boolean);

      return kinds;
    } catch (err) {
      console.error("[HealthConnectService] getGrantedMetricTypes error:", err);
      return [];
    }
  }

  /**
   * Fetch latest metrics from Health Connect.
   * Fetches all supported metric types and returns the latest record for each.
   */
  async fetchLatestMetrics(daysBack = 1): Promise<HealthConnectMetric[]> {
    try {
      const ready = await this.ensureInitialized();
      if (!ready) return [];

      const now = Date.now();
      const rangeStart = now - Math.max(1, daysBack) * 24 * 60 * 60 * 1000;

      const metrics: HealthConnectMetric[] = [];

      // ── Vitals ────────────────────────────────────────────────────────────────

      // Heart Rate
      await this._fetchMetric(
        "HeartRate",
        "HEART_RATE",
        "bpm",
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

      // Resting Heart Rate
      await this._fetchMetric(
        "RestingHeartRate",
        "RESTING_HEART_RATE",
        "bpm",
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

      // Heart Rate Variability (RMSSD in milliseconds)
      await this._fetchMetric(
        "HeartRateVariability",
        "HEART_RATE_VARIABILITY",
        "ms",
        (rec) => ({
          type: "HEART_RATE_VARIABILITY" as const,
          value: rec.heartRateVariabilityMillis ?? 0,
          unit: "ms",
          timestamp: new Date(rec.time).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      // Blood Pressure (systolic + diastolic)
      await this._fetchMetric(
        "BloodPressure",
        "BLOOD_PRESSURE",
        "mmHg",
        (rec) => ({
          type: "BLOOD_PRESSURE" as const,
          value: rec.systolic?.inMillimetersOfMercury || 0,
          unit: "mmHg",
          timestamp: new Date(rec.time).getTime(),
          source: "Health Connect",
          secondaryValue: rec.diastolic?.inMillimetersOfMercury || 0,
        }),
        metrics,
        rangeStart,
        now,
      );

      // Oxygen Saturation (SpO2)
      await this._fetchMetric(
        "OxygenSaturation",
        "SPO2",
        "%",
        (rec) => {
          const pct = rec.percentage ?? 0;
          return {
            type: "SPO2" as const,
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

      // Body Temperature
      await this._fetchMetric(
        "BodyTemperature",
        "BODY_TEMPERATURE",
        "Celsius",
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

      // Respiratory Rate
      await this._fetchMetric(
        "RespiratoryRate",
        "RESPIRATORY_RATE",
        "br/min",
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

      // Weight
      await this._fetchMetric(
        "Weight",
        "WEIGHT",
        "kg",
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

      // Height
      await this._fetchMetric(
        "Height",
        "HEIGHT",
        "m",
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

      // Body Fat Percentage
      await this._fetchMetric(
        "BodyFat",
        "BODY_FAT_PERCENTAGE",
        "%",
        (rec) => {
          const pct = rec.percentage ?? 0;
          return {
            type: "BODY_FAT_PERCENTAGE" as const,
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

      // Body Mass Index
      await this._fetchMetric(
        "BodyMassIndex",
        "BODY_MASS_INDEX",
        "raw",
        (rec) => ({
          type: "BODY_MASS_INDEX" as const,
          value: parseFloat((rec.value ?? 0).toFixed(1)),
          unit: "raw",
          timestamp: new Date(rec.time).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      // Lean Body Mass
      await this._fetchMetric(
        "LeanBodyMass",
        "LEAN_BODY_MASS",
        "kg",
        (rec) => ({
          type: "LEAN_BODY_MASS" as const,
          value: parseFloat((rec.mass?.inKilograms ?? 0).toFixed(2)),
          unit: "kg",
          timestamp: new Date(rec.time).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      // Basal Metabolic Rate (in watts → convert to kcal/day: watts × 0.0144)
      await this._fetchMetric(
        "BasalMetabolicRate",
        "BASAL_METABOLIC_RATE",
        "kcal/day",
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

      // Steps (use last record's cumulative count)
      await this._fetchMetric(
        "Steps",
        "STEPS",
        "steps",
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

      // Distance
      await this._fetchMetric(
        "Distance",
        "DISTANCE",
        "m",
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

      // Active Calories Burned
      await this._fetchMetric(
        "ActiveCaloriesBurned",
        "ACTIVE_CALORIES",
        "kcal",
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

      // Basal Energy Burned
      await this._fetchMetric(
        "BasalEnergyBurned",
        "BASAL_CALORIES",
        "kcal",
        (rec) => ({
          type: "BASAL_CALORIES" as const,
          value: Math.round(rec.energy?.inKilocalories ?? 0),
          unit: "kcal",
          timestamp: new Date(rec.endTime ?? rec.startTime).getTime(),
          source: "Health Connect",
        }),
        metrics,
        rangeStart,
        now,
      );

      // Floors Climbed
      await this._fetchMetric(
        "FloorsClimbed",
        "FLOORS_CLIMBED",
        "count",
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

      // Sleep Session (total duration in minutes)
      await this._fetchSleepMetrics(metrics, rangeStart, now);

      // ── Nutrition ─────────────────────────────────────────────────────────────

      // Hydration (total volume in milliliters)
      await this._fetchMetric(
        "Hydration",
        "HYDRATION",
        "mL",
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

  /**
   * Generic metric fetcher — wraps readRecords with error handling per record type.
   */
  private async _fetchMetric<T extends HealthConnectMetric>(
    recordType: string,
    _metricType: string,
    _unit: string,
    mapper: (rec: any) => T,
    results: HealthConnectMetric[],
    rangeStart: number,
    now: number,
  ): Promise<void> {
    try {
      const data = await readRecords(recordType as any, {
        timeRangeFilter: {
          operator: "between",
          startTime: new Date(rangeStart).toISOString(),
          endTime: new Date(now).toISOString(),
        },
      });

      if (data?.records?.length > 0) {
        const latest = data.records[data.records.length - 1];
        const mapped = mapper(latest);
        if (mapped.value > 0 || mapped.type === "BODY_MASS_INDEX") {
          results.push(mapped);
        }
      }
    } catch (e) {
      console.warn(`[HealthConnectService] Failed to fetch ${recordType}:`, e);
    }
  }

  /**
   * Fetch sleep sessions — Health Connect returns sleep stages, we aggregate total sleep time.
   */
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
        // Calculate duration in minutes
        const startMs = new Date(latest.startTime).getTime();
        const endMs = new Date(latest.endTime).getTime();
        const durationMinutes = Math.round((endMs - startMs) / 60000);

        // Determine primary sleep stage from stages array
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

  /**
   * Sync all available health data.
   */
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

      this.syncStatus = "success";
      this.lastSyncTime = Date.now();
      return { success: true, count: metrics.length };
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
