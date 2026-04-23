import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Platform } from "react-native";

import { useBackgroundMonitor } from "@/domains/ble/core/BackgroundMonitor";
import {
  isBleForegroundServiceRunning,
  startBleForegroundService,
  stopBleForegroundService,
} from "@/domains/ble/core/BleServiceBridge";
import { useBleEdgeStream } from "@/domains/ble/hooks/useBleEdgeStream";
import { devicePersistenceService } from "@/domains/device-dashboard/services/DevicePersistenceService";
import { useHealthConnectStream } from "@/domains/healthconnect/hooks/useHealthConnectStream";
import { healthConnectService } from "@/domains/healthconnect/services/HealthConnectService";
import {
  QUANTITY_TYPES,
  UniversalHealthKitAdapter,
  type HKQuantityTypeIdentifier,
  type HealthKitQuantitySample,
} from "@/domains/healthkit/adapters/UniversalHealthKitAdapter";
import { HealthKitManagerService } from "@/domains/healthkit/core/HealthKitManagerService";

import type {
  DiscoveryDevice,
  PermissionGuide,
  UnifiedDeviceSection,
  UnifiedDeviceSource,
} from "../models";
import { createDeviceRepository } from "../repositories/DeviceRepository";
import {
  buildPermissionGuide,
  deriveBleMetricKinds,
  formatAgo,
  getBleSignalLabel,
  mapBleErrorMessage,
} from "../usecases/deviceManagerUseCases";

type UseDeviceManagerArgs = {
  language: string;
};

type HealthKitState = {
  isAuthorized: boolean;
  isSyncing: boolean;
  lastSyncAt: number | null;
  errorMessage: string | null;
  metricTypes: string[];
  sparkline: number[];
};

type HealthKitModule = {
  getMostRecentQuantitySample?: (
    typeId: HKQuantityTypeIdentifier,
    unit?: string,
  ) => Promise<HealthKitQuantitySample | null>;
};

const healthKitManager = new HealthKitManagerService();
const DEVICE_DASHBOARD_ONBOARDED_KEY = "DEVICE_DASHBOARD_ONBOARDED_V1";

export function useDeviceManager({ language }: UseDeviceManagerArgs) {
  const ble = useBleEdgeStream();
  const healthConnect = useHealthConnectStream();

  const [healthKit, setHealthKit] = useState<HealthKitState>({
    isAuthorized: false,
    isSyncing: false,
    lastSyncAt: null,
    errorMessage: null,
    metricTypes: [],
    sparkline: [],
  });
  const [discoveryVisible, setDiscoveryVisible] = useState(false);
  const [permissionGuide, setPermissionGuide] =
    useState<PermissionGuide | null>(null);
  const [pairingDeviceId, setPairingDeviceId] = useState<string | null>(null);
  const [pairingDeviceName, setPairingDeviceName] = useState<string | null>(
    null,
  );
  const [bootSkeletonVisible, setBootSkeletonVisible] = useState(true);
  const [busyMap, setBusyMap] = useState<Record<string, boolean>>({});
  const [hasSeenFirstConnectionCta, setHasSeenFirstConnectionCta] =
    useState(false);
  const [onboardingReady, setOnboardingReady] = useState(false);

  const pendingHealthKitPermissionRef = useRef(false);
  const inFlightKeysRef = useRef(new Set<string>());
  const [backgroundServiceRunning, setBackgroundServiceRunning] =
    useState(false);

  const isScanning = ble.status === "scanning";
  const isBleConnected = ble.connectedDeviceIds.length > 0;
  const pairingError = pairFailureMessage(ble.errorMessage, language);

  // Auto-reconnect monitor: watches known devices and reconnects when signal found
  const backgroundMonitor = useBackgroundMonitor({
    connectedDeviceIds: ble.connectedDeviceIds,
    scanList: ble.scanList,
    isScanning,
    connectById: ble.connectById,
    startScan: ble.startScan,
    enabled: true,
  });

  useEffect(() => {
    const timer = setTimeout(() => setBootSkeletonVisible(false), 900);
    return () => clearTimeout(timer);
  }, []);

  // Poll Android Foreground Service status every 5s when BLE devices are connected.
  // This tells the UI whether BLE is truly running in the background via the native service.
  useEffect(() => {
    if (Platform.OS !== "android") return;
    let cancelled = false;
    const check = async () => {
      const running = await isBleForegroundServiceRunning();
      if (!cancelled) setBackgroundServiceRunning(running);
    };
    void check();
    const interval = setInterval(() => {
      void check();
    }, 5_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [ble.connectedDeviceIds.length]);

  useEffect(() => {
    let cancelled = false;
    const loadOnboardingFlag = async () => {
      try {
        const value = await AsyncStorage.getItem(
          DEVICE_DASHBOARD_ONBOARDED_KEY,
        );
        if (!cancelled) {
          setHasSeenFirstConnectionCta(value === "1");
          setOnboardingReady(true);
        }
      } catch {
        if (!cancelled) {
          setOnboardingReady(true);
        }
      }
    };

    void loadOnboardingFlag();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== "ios") return;

    let cancelled = false;
    const loadAuthorization = async () => {
      const isAuthorized = await healthKitManager.getAuthorizationStatus();
      if (!cancelled) {
        setHealthKit((prev) => ({ ...prev, isAuthorized }));
      }
    };

    void loadAuthorization();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!pairingDeviceId) return;
    if (ble.connectedDeviceIds.includes(pairingDeviceId)) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setPairingDeviceId(null);
      setPairingDeviceName(null);
    }
    if (ble.status === "error") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setPairingDeviceId(null);
    }
  }, [ble.connectedDeviceIds, ble.status, pairingDeviceId]);

  useEffect(() => {
    if (
      !healthConnect.error ||
      healthConnect.syncStatus === "syncing" ||
      healthConnect.isAuthorized
    ) {
      return;
    }
    if (
      healthConnect.error.toLowerCase().includes("permission") ||
      healthConnect.error.toLowerCase().includes("settings")
    ) {
      setPermissionGuide(buildPermissionGuide("healthconnect", language));
    }
  }, [
    healthConnect.error,
    healthConnect.isAuthorized,
    healthConnect.syncStatus,
    language,
  ]);

  const runExclusive = useCallback(
    async (key: string, task: () => Promise<void>) => {
      if (inFlightKeysRef.current.has(key)) return;
      inFlightKeysRef.current.add(key);
      setBusyMap((prev) => ({ ...prev, [key]: true }));
      try {
        await task();
      } finally {
        inFlightKeysRef.current.delete(key);
        setBusyMap((prev) => ({ ...prev, [key]: false }));
      }
    },
    [],
  );

  const triggerHealthKitSync = useCallback(
    async (daysBack: number, fromPermissionGrant = false) => {
      if (Platform.OS !== "ios") return;
      await runExclusive("healthkit-sync", async () => {
        setHealthKit((prev) => ({
          ...prev,
          isSyncing: true,
          errorMessage: null,
        }));
        try {
          const healthKitModule =
            (await import("@kingstinct/react-native-healthkit")) as HealthKitModule;
          if (
            typeof healthKitModule.getMostRecentQuantitySample !== "function"
          ) {
            throw new Error(
              "HealthKit bridge does not expose sample queries in this build.",
            );
          }

          const metricTypes = new Set<string>();
          const sparkline: number[] = [];
          for (const typeId of QUANTITY_TYPES.slice(0, 10)) {
            const unit =
              UniversalHealthKitAdapter.getAppleHealthUnitForType(typeId);
            const sample = await healthKitModule.getMostRecentQuantitySample(
              typeId,
              unit || undefined,
            );
            if (!sample) continue;

            const payload = UniversalHealthKitAdapter.mapQuantitySample(
              typeId,
              sample,
            );
            metricTypes.add(String(payload.metric_type));
            if (typeof payload.payload?.value === "number") {
              sparkline.push(payload.payload.value);
            }
          }

          setHealthKit({
            isAuthorized: true,
            isSyncing: false,
            lastSyncAt: Date.now(),
            errorMessage:
              fromPermissionGrant && daysBack >= 7
                ? language === "vi"
                  ? "First Sync da duoc kick-off voi cua so 7 ngay gan nhat trong muc native adapter hien co."
                  : "First sync started with a 7-day catch-up window within the current native adapter limits."
                : null,
            metricTypes: Array.from(metricTypes),
            sparkline: sparkline.slice(-18),
          });

          await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "HealthKit sync failed";
          setHealthKit((prev) => ({
            ...prev,
            isSyncing: false,
            errorMessage: message,
          }));
          await Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Error,
          );
        }
      });
    },
    [language, runExclusive],
  );

  useEffect(() => {
    if (!pendingHealthKitPermissionRef.current) return;

    if (healthKit.isAuthorized) {
      pendingHealthKitPermissionRef.current = false;
      void triggerHealthKitSync(7, true);
      return;
    }

    if (!healthKit.isSyncing) {
      pendingHealthKitPermissionRef.current = false;
      setPermissionGuide(buildPermissionGuide("healthkit", language));
    }
  }, [
    healthKit.isAuthorized,
    healthKit.isSyncing,
    language,
    triggerHealthKitSync,
  ]);

  useEffect(() => {
    const shouldMarkOnboarded =
      isBleConnected || healthKit.isAuthorized || healthConnect.isAuthorized;
    if (!shouldMarkOnboarded || hasSeenFirstConnectionCta) return;

    setHasSeenFirstConnectionCta(true);
    void AsyncStorage.setItem(DEVICE_DASHBOARD_ONBOARDED_KEY, "1");
  }, [
    hasSeenFirstConnectionCta,
    healthConnect.isAuthorized,
    healthKit.isAuthorized,
    isBleConnected,
  ]);

  // Sync backend device registry on app start
  useEffect(() => {
    void devicePersistenceService.syncFromBackend();
  }, []);

  const openSystemSettings = useCallback(async () => {
    try {
      await Linking.openSettings();
    } catch {
      // ignore
    }
  }, []);

  const openSourceSettings = useCallback(
    async (sourceKind?: "healthkit" | "healthconnect") => {
      if (Platform.OS === "android" && sourceKind === "healthconnect") {
        try {
          healthConnectService.openSettings();
          return;
        } catch {
          // fall back to app settings
        }
      }

      await openSystemSettings();
    },
    [openSystemSettings],
  );

  const handleOpenDiscovery = useCallback(async () => {
    setDiscoveryVisible(true);
    await runExclusive("ble-scan", async () => {
      ble.startScan();
    });
  }, [ble, runExclusive]);

  const handleCloseDiscovery = useCallback(() => {
    setDiscoveryVisible(false);
  }, []);

  const handlePairDevice = useCallback(
    async (deviceId: string) => {
      const candidate = ble.scanList.find((device) => device.id === deviceId);
      const deviceName = candidate?.name || candidate?.localName || deviceId;
      setPairingDeviceId(deviceId);
      setPairingDeviceName(deviceName);
      await runExclusive("ble-pair", async () => {
        await ble.connectById(deviceId);
        // Persist device info to local cache and backend after successful connection
        await devicePersistenceService.registerDevice({
          id: deviceId,
          name: deviceName,
          sourceType: "ble",
        });
        // Refresh BackgroundMonitor's known device list so it watches the new device
        await backgroundMonitor.refreshKnownDevices();
        // Start Android Foreground Service to keep BLE alive in background
        await startBleForegroundService(deviceName);
      });
    },
    [ble, backgroundMonitor, runExclusive],
  );

  const connectHealthKit = useCallback(async () => {
    if (Platform.OS !== "ios") return;
    await runExclusive("healthkit-connect", async () => {
      pendingHealthKitPermissionRef.current = true;
      setHealthKit((prev) => ({
        ...prev,
        isSyncing: true,
        errorMessage: null,
      }));
      const granted = await healthKitManager.requestPermissions();
      const isAuthorized =
        granted && (await healthKitManager.getAuthorizationStatus());
      setHealthKit((prev) => ({ ...prev, isAuthorized, isSyncing: false }));
      if (!isAuthorized) {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
    });
  }, [runExclusive]);

  const connectHealthConnect = useCallback(async () => {
    await runExclusive("healthconnect-connect", async () => {
      await healthConnect.requestSync({ daysBack: 7, forceUploadAll: true });
    });
  }, [healthConnect, runExclusive]);

  const handleManualSync = useCallback(
    async (source: UnifiedDeviceSource) => {
      if (source.kind === "healthkit") {
        await triggerHealthKitSync(7);
        return;
      }
      if (source.kind === "healthconnect") {
        await connectHealthConnect();
      }
    },
    [connectHealthConnect, triggerHealthKitSync],
  );

  const handlePrimaryAction = useCallback(
    async (source: UnifiedDeviceSource) => {
      if (source.disabled) return;

      if (source.kind === "ble") {
        if (source.id === "ble-scan") {
          await handleOpenDiscovery();
          return;
        }

        if (ble.connectedDeviceIds.includes(source.id)) {
          await runExclusive("ble-disconnect", async () => {
            await ble.disconnect(source.id);
          });
          return;
        }

        await handleOpenDiscovery();
        return;
      }

      if (source.kind === "healthkit") {
        if (healthKit.isAuthorized) {
          await triggerHealthKitSync(7);
          return;
        }
        await connectHealthKit();
        return;
      }

      if (source.kind === "healthconnect") {
        await connectHealthConnect();
      }
    },
    [
      ble,
      connectHealthConnect,
      connectHealthKit,
      handleOpenDiscovery,
      healthKit.isAuthorized,
      runExclusive,
      triggerHealthKitSync,
    ],
  );

  const handleRefreshAll = useCallback(async () => {
    if (isBleConnected) {
      await ble.disconnect();
    }
    ble.clearPayloadLog();
    ble.clearSyncLog();
    ble.startScan();

    if (Platform.OS === "ios" && healthKit.isAuthorized) {
      await triggerHealthKitSync(7);
    }
    if (Platform.OS === "android") {
      await connectHealthConnect();
    }
  }, [
    ble,
    connectHealthConnect,
    healthKit.isAuthorized,
    isBleConnected,
    triggerHealthKitSync,
  ]);

  const disconnectBle = useCallback(
    async (deviceId?: string) => {
      const targetDeviceId = deviceId ?? ble.connectedDeviceIds[0];
      if (!targetDeviceId) return;

      await runExclusive("ble-disconnect", async () => {
        await ble.disconnect(targetDeviceId);
        // Stop Foreground Service when no devices remain connected
        const remaining = ble.connectedDeviceIds.filter(
          (id) => id !== targetDeviceId,
        );
        if (remaining.length === 0) {
          await stopBleForegroundService();
        }
      });
    },
    [ble, runExclusive],
  );

  const repository = useMemo(
    () =>
      createDeviceRepository({
        connectedDeviceIds: ble.connectedDeviceIds,
        scanList: ble.scanList,
        payloadLog: ble.payloadLog,
      }),
    [ble.connectedDeviceIds, ble.payloadLog, ble.scanList],
  );

  const activeSources = useMemo(() => {
    const sources: UnifiedDeviceSource[] = [];
    const bleSources = repository.getBleActiveSources();
    for (const bleSource of bleSources) {
      sources.push({
        ...bleSource,
        description:
          pairingDeviceId === bleSource.id
            ? language === "vi"
              ? `Dang bat tay voi ${pairingDeviceName ?? "thiet bi"}...`
              : `Handshaking with ${pairingDeviceName ?? "device"}...`
            : language === "vi"
              ? `Song ${getBleSignalLabel(bleSource.signalStrength, language)}. Preview song du lieu dang stream theo thoi gian thuc.`
              : `Signal ${getBleSignalLabel(bleSource.signalStrength, language)}. Live preview reflects current telemetry.`,
        actionLabel: language === "vi" ? "Ngat ket noi" : "Disconnect",
        status: pairingDeviceId === bleSource.id ? "connecting" : "active",
        supportNote:
          pairingError && pairingDeviceId === bleSource.id
            ? pairingError
            : language === "vi"
              ? "Nhan giu de refresh stream neu can."
              : "Long press to refresh the live stream if needed.",
        longPressHint:
          language === "vi"
            ? "Nhan giu de re-sync preview"
            : "Long press to re-sync preview",
      });
    }

    if (Platform.OS === "ios" && healthKit.isAuthorized) {
      sources.push(
        ...repository.getPlatformSources([
          {
            id: "healthkit",
            kind: "healthkit",
            title: "Apple Health",
            subtitle:
              language === "vi"
                ? "iOS HealthKit da bat"
                : "iOS HealthKit enabled",
            description:
              language === "vi"
                ? `Dong bo gan nhat ${formatAgo(healthKit.lastSyncAt, language)}. Nhan giu de force refresh 7 ngay.`
                : `Last synced ${formatAgo(healthKit.lastSyncAt, language)}. Long press to force a 7-day refresh.`,
            status: healthKit.isSyncing
              ? "syncing"
              : healthKit.errorMessage
                ? "error"
                : "active",
            actionLabel: healthKit.isSyncing
              ? language === "vi"
                ? "Dang dong bo..."
                : "Syncing..."
              : language === "vi"
                ? "Dong bo ngay"
                : "Sync now",
            lastSyncAt: healthKit.lastSyncAt,
            errorMessage: healthKit.errorMessage,
            metricTypes: healthKit.metricTypes,
            sparkline: healthKit.sparkline,
            longPressHint:
              language === "vi"
                ? "Nhan giu de force refresh"
                : "Long press to force refresh",
          },
        ]),
      );
    }

    if (Platform.OS === "android" && healthConnect.isAuthorized) {
      sources.push(
        ...repository.getPlatformSources([
          {
            id: "healthconnect",
            kind: "healthconnect",
            title: "Health Connect",
            subtitle:
              language === "vi"
                ? "Android Health Connect da bat"
                : "Android Health Connect enabled",
            description:
              language === "vi"
                ? `Dong bo gan nhat ${formatAgo(healthConnect.lastSyncTime, language)}. Nhan giu de force refresh 7 ngay.`
                : `Last synced ${formatAgo(healthConnect.lastSyncTime, language)}. Long press to force a 7-day refresh.`,
            status:
              healthConnect.syncStatus === "syncing"
                ? "syncing"
                : healthConnect.error
                  ? "error"
                  : "active",
            actionLabel:
              healthConnect.syncStatus === "syncing"
                ? language === "vi"
                  ? "Dang dong bo..."
                  : "Syncing..."
                : language === "vi"
                  ? "Dong bo ngay"
                  : "Sync now",
            lastSyncAt: healthConnect.lastSyncTime,
            errorMessage: healthConnect.error,
            metricTypes: healthConnect.metrics.map((metric) => metric.type),
            sparkline: healthConnect.metrics
              .map((metric) => metric.value)
              .slice(-18),
            longPressHint:
              language === "vi"
                ? "Nhan giu de force refresh"
                : "Long press to force refresh",
          },
        ]),
      );
    }

    return sources;
  }, [
    healthConnect.error,
    healthConnect.isAuthorized,
    healthConnect.lastSyncTime,
    healthConnect.metrics,
    healthConnect.syncStatus,
    healthKit.errorMessage,
    healthKit.isAuthorized,
    healthKit.isSyncing,
    healthKit.lastSyncAt,
    healthKit.metricTypes,
    healthKit.sparkline,
    language,
    pairingDeviceId,
    pairingDeviceName,
    pairingError,
    repository,
  ]);

  const availableSources = useMemo(() => {
    const sources: UnifiedDeviceSource[] = [
      {
        id: "ble-scan",
        kind: "ble",
        title: language === "vi" ? "Quet thiet bi BLE" : "Scan BLE devices",
        subtitle:
          language === "vi"
            ? "Bottom Sheet se hien cac thiet bi tim thay"
            : "Discovered devices will appear in a bottom sheet",
        description: isScanning
          ? language === "vi"
            ? "Dang quet voi hieu ung pulse va bo loc service UUID de giam thiet bi rac."
            : "Scanning with a pulsing indicator and service UUID filters to reduce noisy devices."
          : language === "vi"
            ? "Mo discovery sheet de xem RSSI, metric chips va pair ngay."
            : "Open the discovery sheet to inspect RSSI, metric chips, and pair in place.",
        status: isScanning ? "syncing" : pairingError ? "error" : "available",
        actionLabel: isScanning
          ? language === "vi"
            ? "Dang quet..."
            : "Scanning..."
          : language === "vi"
            ? "Quet ngay"
            : "Start scan",
        metricKinds: [],
        disabled: busyMap["ble-pair"],
        errorMessage: pairingError,
        supportNote:
          pairingDeviceId && !isBleConnected
            ? language === "vi"
              ? "Dang bat tay voi thiet bi..."
              : "Handshaking with the device..."
            : null,
      },
    ];

    if (Platform.OS === "ios" && !healthKit.isAuthorized) {
      sources.push({
        id: "healthkit",
        kind: "healthkit",
        title: "Apple Health",
        subtitle:
          language === "vi"
            ? "Bat quyen va sync 7 ngay dau tien"
            : "Enable access and start the first 7-day sync",
        description:
          language === "vi"
            ? "Kiem tra permission truoc. Neu da deny, se mo modal huong dan vao Settings > Privacy."
            : "Checks permission first. If denied, a modal will guide the user to Settings > Privacy.",
        status: healthKit.isSyncing
          ? "syncing"
          : healthKit.errorMessage
            ? "error"
            : "available",
        actionLabel: healthKit.isSyncing
          ? language === "vi"
            ? "Dang bat..."
            : "Enabling..."
          : language === "vi"
            ? "Bat Apple Health"
            : "Enable Apple Health",
        metricKinds: ["heart", "steps", "sleep"],
        errorMessage: healthKit.errorMessage,
      });
    }

    if (Platform.OS === "android" && !healthConnect.isAuthorized) {
      sources.push({
        id: "healthconnect",
        kind: "healthconnect",
        title: "Health Connect",
        subtitle:
          language === "vi"
            ? "Bat quyen va sync 7 ngay dau tien"
            : "Enable access and start the first 7-day sync",
        description:
          language === "vi"
            ? "Neu quyen dang bi deny, modal se huong dan mo Settings > Privacy > Health Connect."
            : "If permission is denied, the app will guide the user to Settings > Privacy > Health Connect.",
        status:
          healthConnect.syncStatus === "syncing"
            ? "syncing"
            : healthConnect.error
              ? "error"
              : "available",
        actionLabel:
          healthConnect.syncStatus === "syncing"
            ? language === "vi"
              ? "Dang bat..."
              : "Enabling..."
            : language === "vi"
              ? "Bat Health Connect"
              : "Enable Health Connect",
        metricKinds: ["heart", "steps", "spo2"],
        errorMessage: healthConnect.error,
      });
    }

    return sources;
  }, [
    busyMap,
    healthConnect.error,
    healthConnect.isAuthorized,
    healthConnect.syncStatus,
    healthKit.errorMessage,
    healthKit.isAuthorized,
    healthKit.isSyncing,
    isBleConnected,
    isScanning,
    language,
    pairingDeviceId,
    pairingError,
  ]);

  const sections: UnifiedDeviceSection[] = useMemo(
    () => repository.buildSections(activeSources, availableSources, language),
    [activeSources, availableSources, language, repository],
  );

  const discoveredDevices: DiscoveryDevice[] = useMemo(
    () =>
      ble.scanList.map((device) => ({
        id: device.id,
        name: device.name || device.localName || "BLE Sensor",
        subtitle: `${device.id} · RSSI ${device.rssi ?? "—"} dBm`,
        metricKinds: deriveBleMetricKinds(device.serviceUUIDs, []),
        signalStrength: device.rssi,
      })),
    [ble.scanList],
  );

  return {
    sections,
    discoveryVisible,
    discoveredDevices,
    permissionGuide,
    backgroundServiceRunning,
    isInitialLoading: bootSkeletonVisible || healthConnect.isLoading,
    emptyStateVisible:
      onboardingReady &&
      !hasSeenFirstConnectionCta &&
      activeSources.length === 0,
    showFirstConnectionHero: onboardingReady && !hasSeenFirstConnectionCta,
    isScanning,
    pairingDeviceId,
    busyMap,
    connectedBleDeviceIds: ble.connectedDeviceIds,
    backgroundMonitor,
    openDiscovery: handleOpenDiscovery,
    closeDiscovery: handleCloseDiscovery,
    connectHealthKit,
    connectHealthConnect,
    disconnectBle,
    canConnectHealthKit: Platform.OS === "ios" && !healthKit.isAuthorized,
    canConnectHealthConnect:
      Platform.OS === "android" && !healthConnect.isAuthorized,
    platform: Platform.OS,
    primaryAction: handlePrimaryAction,
    manualSync: handleManualSync,
    pairDevice: handlePairDevice,
    dismissPermissionGuide: () => setPermissionGuide(null),
    openSystemSettings,
    openSourceSettings,
    refreshAll: handleRefreshAll,
  };
}

function pairFailureMessage(
  rawError: string | null | undefined,
  language: string,
): string | null {
  return mapBleErrorMessage(rawError, language);
}
