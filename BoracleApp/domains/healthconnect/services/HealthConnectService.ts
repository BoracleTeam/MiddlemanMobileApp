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

const PERMISSION_RECORD_TYPES = [
  "HeartRate",
  "BloodPressure",
  "OxygenSaturation",
  "Steps",
  "ActiveCaloriesBurned",
  "Distance",
] as const;

export type HealthConnectMetric = {
  type:
    | "HEART_RATE"
    | "BLOOD_PRESSURE"
    | "SPO2"
    | "STEPS"
    | "CALORIES"
    | "DISTANCE";
  value: number;
  unit: string;
  timestamp: number;
  source?: string;
};

export type SyncStatus = "idle" | "syncing" | "success" | "error";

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

    // Status=2 means provider update/install is required.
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
              "[HealthConnectService] Health Connect app is missing or outdated. Update/install is required.",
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
   * This avoids calling the native requestPermission() which crashes on some devices
   * due to HealthConnectPermissionDelegate not being initialized.
   */
  async requestPermissions(): Promise<boolean> {
    try {
      const ready = await this.ensureInitialized();
      if (!ready) {
        await this.tryOpenSettingsFallback("sdk-not-ready");
        return false;
      }

      // Open Health Connect settings for user to grant permissions manually.
      // This avoids the native requestPermission() call which crashes on some devices.
      console.log(
        "[HealthConnectService] Opening Health Connect settings for manual permission grant",
      );
      await openHealthConnectSettings();

      // Check permissions again after user returns from settings
      // Retry a few times because the system needs time to propagate permissions
      let grantedPermissions = await getGrantedPermissions();
      let anyGranted = PERMISSION_RECORD_TYPES.some((recordType) =>
        grantedPermissions.some(
          (p) => p.accessType === "read" && p.recordType === recordType,
        ),
      );

      // Retry up to 3 times with 500ms delay if permissions not yet propagated
      for (let retry = 0; retry < 3 && !anyGranted; retry++) {
        console.log(`[HealthConnectService] Retry ${retry + 1}: permissions not yet propagated, waiting...`);
        await new Promise(resolve => setTimeout(resolve, 500));
        grantedPermissions = await getGrantedPermissions();
        anyGranted = PERMISSION_RECORD_TYPES.some((recordType) =>
          grantedPermissions.some(
            (p) => p.accessType === "read" && p.recordType === recordType,
          ),
        );
      }

      console.log(
        "[HealthConnectService] After settings open - Granted permissions:",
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
   * Returns true if at least one health read permission is granted.
   * Note: For permission-granted scenarios, use requestPermissions() which has retry logic.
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
   * Returns an array like ['heart', 'steps', 'spo2'].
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
        HeartRate: "heart",
        Steps: "steps",
        OxygenSaturation: "spo2",
        BloodPressure: "pressure",
        ActiveCaloriesBurned: "calories",
        Distance: "distance",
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
   * Fetch latest metrics from Health Connect
   */
  async fetchLatestMetrics(daysBack = 1): Promise<HealthConnectMetric[]> {
    try {
      const ready = await this.ensureInitialized();
      if (!ready) return [];

      const now = Date.now();
      const rangeStart = now - Math.max(1, daysBack) * 24 * 60 * 60 * 1000;

      const metrics: HealthConnectMetric[] = [];

      // Fetch Heart Rate
      try {
        const heartRateData = await readRecords("HeartRate", {
          timeRangeFilter: {
            operator: "between",
            startTime: new Date(rangeStart).toISOString(),
            endTime: new Date(now).toISOString(),
          },
        });
        if (
          heartRateData &&
          heartRateData.records &&
          heartRateData.records.length > 0
        ) {
          const latestHR =
            heartRateData.records[heartRateData.records.length - 1];
          metrics.push({
            type: "HEART_RATE",
            value: latestHR.samples?.[0]?.beatsPerMinute || 0,
            unit: "bpm",
            timestamp: new Date(
              latestHR.endTime ?? latestHR.startTime,
            ).getTime(),
            source: "Health Connect",
          });
        }
      } catch (e) {
        console.warn("[HealthConnectService] Failed to fetch heart rate:", e);
      }

      // Fetch Steps
      try {
        const stepsData = await readRecords("Steps", {
          timeRangeFilter: {
            operator: "between",
            startTime: new Date(rangeStart).toISOString(),
            endTime: new Date(now).toISOString(),
          },
        });
        if (stepsData && stepsData.records && stepsData.records.length > 0) {
          const latestSteps = stepsData.records[stepsData.records.length - 1];
          metrics.push({
            type: "STEPS",
            value: latestSteps.count || 0,
            unit: "steps",
            timestamp: new Date(
              latestSteps.endTime ?? latestSteps.startTime,
            ).getTime(),
            source: "Health Connect",
          });
        }
      } catch (e) {
        console.warn("[HealthConnectService] Failed to fetch steps:", e);
      }

      // Fetch Blood Pressure (if available)
      try {
        const bpData = await readRecords("BloodPressure", {
          timeRangeFilter: {
            operator: "between",
            startTime: new Date(rangeStart).toISOString(),
            endTime: new Date(now).toISOString(),
          },
        });
        if (bpData && bpData.records && bpData.records.length > 0) {
          const latestBP = bpData.records[bpData.records.length - 1];
          metrics.push({
            type: "BLOOD_PRESSURE",
            value: latestBP.systolic?.inMillimetersOfMercury || 0,
            unit: "mmHg",
            timestamp: new Date(latestBP.time).getTime(),
            source: "Health Connect",
          });
        }
      } catch (e) {
        console.warn(
          "[HealthConnectService] Failed to fetch blood pressure:",
          e,
        );
      }

      // Fetch SpO2
      try {
        const spo2Data = await readRecords("OxygenSaturation", {
          timeRangeFilter: {
            operator: "between",
            startTime: new Date(rangeStart).toISOString(),
            endTime: new Date(now).toISOString(),
          },
        });
        if (spo2Data && spo2Data.records && spo2Data.records.length > 0) {
          const latestSpo2 = spo2Data.records[spo2Data.records.length - 1];
          const spo2Value =
            latestSpo2.percentage <= 1
              ? latestSpo2.percentage * 100
              : latestSpo2.percentage;
          metrics.push({
            type: "SPO2",
            value: spo2Value || 0,
            unit: "%",
            timestamp: new Date(latestSpo2.time).getTime(),
            source: "Health Connect",
          });
        }
      } catch (e) {
        console.warn(
          "[HealthConnectService] Failed to fetch oxygen saturation:",
          e,
        );
      }

      // Fetch Distance
      try {
        const distanceData = await readRecords("Distance", {
          timeRangeFilter: {
            operator: "between",
            startTime: new Date(rangeStart).toISOString(),
            endTime: new Date(now).toISOString(),
          },
        });
        if (
          distanceData &&
          distanceData.records &&
          distanceData.records.length > 0
        ) {
          const latestDistance =
            distanceData.records[distanceData.records.length - 1];
          metrics.push({
            type: "DISTANCE",
            value: latestDistance.distance?.inMeters || 0,
            unit: "meters",
            timestamp: new Date(
              latestDistance.endTime ?? latestDistance.startTime,
            ).getTime(),
            source: "Health Connect",
          });
        }
      } catch (e) {
        console.warn("[HealthConnectService] Failed to fetch distance:", e);
      }

      this.metrics = metrics;
      this.lastSyncTime = Date.now();
      return metrics;
    } catch (error) {
      console.error("[HealthConnectService] Fetch metrics failed:", error);
      return [];
    }
  }

  /**
   * Sync all available health data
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

      // TODO: Send to backend when ready
      // try {
      //   const response = await fetch(
      //     `${process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:3000'}/api/health/metrics`,
      //     {
      //       method: 'POST',
      //       headers: { 'Content-Type': 'application/json' },
      //       body: JSON.stringify({ metrics }),
      //     }
      //   );
      //   if (!response.ok) throw new Error(`Backend sync failed: ${response.status}`);
      // } catch (err) {
      //   console.warn('[HealthConnectService] Backend sync warning:', err);
      // }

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

  /**
   * Get last sync time
   */
  getLastSyncTime(): number | null {
    return this.lastSyncTime;
  }

  /**
   * Get current sync status
   */
  getSyncStatus(): SyncStatus {
    return this.syncStatus;
  }

  /**
   * Get cached metrics
   */
  getMetrics(): HealthConnectMetric[] {
    return this.metrics;
  }

  /**
   * Open Android Health Connect settings screen.
   */
  openSettings(): void {
    if (Platform.OS !== "android") return;
    void this.tryOpenSettingsFallback("manual-open");
  }
}

export const healthConnectService = new HealthConnectService();
