import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Platform } from "react-native";

import { UUID, decodeUtf8 } from "@/domains/ble/adapters/gatt/shared";
import { GattDiscoveryServiceUUIDs } from "@/domains/ble/adapters/GattRegistry";
import { useBackgroundMonitor } from "@/domains/ble/core/BackgroundMonitor";
import {
  isBleForegroundServiceRunning,
  startBleForegroundService,
  stopBleForegroundService,
} from "@/domains/ble/core/BleServiceBridge";
import { useBleEdgeStream } from "@/domains/ble/hooks/useBleEdgeStream";
import { useNotifications } from "@/domains/notifications/hooks/useNotifications";
import { devicePersistenceService, type HealthPlatform, type RegisteredDevice } from "@/domains/device-dashboard/services/DevicePersistenceService";
import { deviceStateService } from "@/domains/device-dashboard/services/DeviceStateService";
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
  UnifiedDeviceSource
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
  ) => Promise<HealthKitQuantitySample | undefined>;
};

const healthKitManager = new HealthKitManagerService();
const DEVICE_DASHBOARD_ONBOARDED_KEY = "DEVICE_DASHBOARD_ONBOARDED_V1";

// Auto-reconnect timeout in ms (10 seconds)
const AUTO_RECONNECT_TIMEOUT = 10_000;

export function useDeviceManager({ language }: UseDeviceManagerArgs) {
  const ble = useBleEdgeStream();

  // Track enabled state for health connect via ref (written by boot effect, read by useHealthConnectStream)
  const healthConnectEnabledRef = useRef(true);
  const healthConnect = useHealthConnectStream({
    enabled: healthConnectEnabledRef.current,
  });

  /**
   * Tracks whether the user has ever tapped the "Connect" button for Health Connect.
   * Once attempted (even if denied), the Connect card is hidden permanently for this session.
   * Resets to false when the user manually enables HC permission via system settings
   * (i.e. wasAuthorized=false → nowAuthorized=true), so the card reappears correctly.
   */
  const healthConnectAttemptedRef = useRef(false);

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
  // Registered BLE devices from local SQLite cache
  const [registeredDevices, setRegisteredDevices] = useState<RegisteredDevice[]>([]);
  // Health platforms state (separate from BLE devices)
  const [healthPlatforms, setHealthPlatforms] = useState<HealthPlatform[]>([]);
  // Track which registered devices are being auto-reconnected
  const [reconnectingDeviceIds, setReconnectingDeviceIds] = useState<Set<string>>(new Set());
  // Track devices not found during auto-reconnect scan
  const [notFoundDeviceIds, setNotFoundDeviceIds] = useState<Set<string>>(new Set());
  // Local state for pull-to-refresh - separate from auto-reconnect logic
  const [isRefreshing, setIsRefreshing] = useState(false);

  const pendingHealthKitPermissionRef = useRef(false);
  const inFlightKeysRef = useRef(new Set<string>());
  const [backgroundServiceRunning, setBackgroundServiceRunning] =
    useState(false);
  // Ref to track if auto-reconnect has been initiated
  const autoReconnectInitiatedRef = useRef(false);
  // Ref for reconnect timeout
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Track previous connected device IDs for notification
  const prevConnectedIdsRef = useRef<string[]>([]);

  // Notifications hook for device connection events
  const { addNotification } = useNotifications();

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

  // Track device connection/disconnection and create notifications
  useEffect(() => {
    const currentIds = new Set(ble.connectedDeviceIds);
    const prevIds = new Set(prevConnectedIdsRef.current);

    // Check for newly connected devices
    for (const id of currentIds) {
      if (!prevIds.has(id)) {
        const device = registeredDevices.find(d => d.id === id || d.lastKnownBleId === id);
        const deviceName = device?.name || (language === 'vi' ? 'Thiết bị đeo tay' : 'Wearable device');
        addNotification({
          type: 'Device',
          title: language === 'vi' ? 'Thiết bị BLE đã kết nối' : 'BLE Device Connected',
          description: language === 'vi'
            ? `Kết nối thành công với ${deviceName}.`
            : `Successfully connected to ${deviceName}.`,
          deviceId: id,
        });
      }
    }

    // Check for disconnected devices (only for known registered devices, not manual disconnect)
    for (const id of prevIds) {
      if (!currentIds.has(id) && !pairingDeviceId) {
        // Skip if this device was being paired (handled elsewhere)
        const device = registeredDevices.find(d => d.id === id || d.lastKnownBleId === id);
        if (device) {
          const deviceName = device.name || (language === 'vi' ? 'Thiết bị đeo tay' : 'Wearable device');
          addNotification({
            type: 'Device',
            title: language === 'vi' ? 'Thiết bị BLE mất kết nối' : 'BLE Device Disconnected',
            description: language === 'vi'
              ? `Đã mất kết nối với ${deviceName}. Vui lòng kiểm tra pin và khoảng cách.`
              : `Lost connection with ${deviceName}. Please check battery and distance.`,
            deviceId: id,
          });
        }
      }
    }

    // Update previous connected IDs ref
    prevConnectedIdsRef.current = [...ble.connectedDeviceIds];
  }, [ble.connectedDeviceIds, registeredDevices, pairingDeviceId, addNotification, language]);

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
            (await import("@kingstinct/react-native-healthkit")) as unknown as HealthKitModule;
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
    void (async () => {
      // Initialize DeviceStateService FIRST so BackgroundMonitor has latest state
      await deviceStateService.initialize();
      // Then sync from backend (this may update SQLite with new device info)
      await devicePersistenceService.syncFromBackend();
      // CRITICAL: After syncFromBackend, update DeviceStateService with latest states
      // so BackgroundMonitor has accurate enabled/disabled info
      const devices = await devicePersistenceService.getRegisteredDevices();
      const bleDevices = devices.filter(d => d.sourceType === 'ble');
      const states = new Map<string, boolean>();
      for (const device of bleDevices) {
        states.set(device.id, device.enabled);
      }
      deviceStateService.setStates(states);
      // Sync the healthConnectEnabledRef from the health platform table (NOT BLE table)
      console.log('[useDeviceManager] boot: loading healthPlatforms from DB...');
      const healthPlatforms = await devicePersistenceService.getHealthPlatforms();
      console.log('[useDeviceManager] boot: loaded healthPlatforms=', JSON.stringify(healthPlatforms));
      const hcDevice = healthPlatforms.find(d => d.id === 'healthconnect:android');
      if (hcDevice) {
        healthConnectEnabledRef.current = hcDevice.enabled;
        console.log('[useDeviceManager] boot: set healthConnectEnabledRef=', hcDevice.enabled);
      }
    })();
  }, []);

  // Track Health Connect permission changes and sync to BE
  const prevHealthConnectAuthorizedRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (Platform.OS !== "android") return;

    const wasAuthorized = prevHealthConnectAuthorizedRef.current;
    const nowAuthorized = healthConnect.isAuthorized;

    console.log(`[useDeviceManager] effect trigger: was=${wasAuthorized}, now=${nowAuthorized}`);

    // First mount: sync initial state to BE if authorized.
    // Note: we intentionally do NOT call setHealthPlatforms here with a hardcoded enabled=true.
    // loadInitialData (boot effect) will load the correct enabled value from SQLite.
    if (wasAuthorized === null) {
      prevHealthConnectAuthorizedRef.current = nowAuthorized;
      if (nowAuthorized) {
        console.log('[useDeviceManager] Initial: Health Connect authorized, registering + syncing...');
        void devicePersistenceService.registerHealthPlatform({
          id: 'healthconnect:android',
          name: 'Health Connect (Android)',
          sourceType: 'healthconnect',
        });
      }
      return;
    }

    // Permission changed: true → false (user revoked permission)
    if (wasAuthorized && !nowAuthorized) {
      console.log('[useDeviceManager] Health Connect permission revoked, syncing disabled to BE...');
      devicePersistenceService.setHealthPlatformEnabled('healthconnect:android', false);
    }

    // Permission changed: false → true (user granted permission)
    if (!wasAuthorized && nowAuthorized) {
      console.log('[useDeviceManager] Health Connect permission granted, registering + syncing...');
      healthConnectAttemptedRef.current = false;
      // await the registration so SQLite is updated before we read grantedKinds
      void (async () => {
        await devicePersistenceService.registerHealthPlatform({
          id: 'healthconnect:android',
          name: 'Health Connect (Android)',
          sourceType: 'healthconnect',
        });

        const grantedKinds = await healthConnectService.getGrantedMetricTypes();
        // Reload from DB so we get the real enabled value (preserve user's toggle setting)
        const updatedPlatforms = await devicePersistenceService.getHealthPlatforms();
        const updated = updatedPlatforms.find(p => p.id === 'healthconnect:android');
        if (updated) {
          setHealthPlatforms(prev => {
            const idx = prev.findIndex(d => d.id === 'healthconnect:android');
            // If platform already exists in state, preserve the existing enabled value
            // Only update grantedMetricKinds. If not exists, use DB values.
            if (idx !== -1) {
              return prev.map(d => d.id === 'healthconnect:android'
                  ? { ...d, grantedMetricKinds: grantedKinds }
                  : d);
            }
            // New platform: use DB values
            return [...prev, { ...updated, grantedMetricKinds: grantedKinds }];
          });
        }
      })();
    }
  }, [healthConnect.isAuthorized]);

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
    // Always show the modal first
    setDiscoveryVisible(true);
    // If scan is already running, don't call startScan again (runExclusive handles this)
    await runExclusive("ble-scan", async () => {
      // Check if ble.startScan is already running by looking at ble.status
      if (ble.status !== "scanning") {
        ble.startScan();
      }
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
        const connected = await ble.connectById(deviceId);
        if (!connected) {
          // Connection failed — abort registration
          return;
        }
        // Read Serial Number characteristic (0x2A25) for stable hardware identity
        // At this point deviceId is the connected BLE address
        let serialNumber: string | null = null;
        try {
          const base64Value = await ble.readCharacteristic(
            deviceId,
            UUID.DEVICE_INFORMATION,
            UUID.SERIAL_NUMBER
          );
          if (base64Value) {
            serialNumber = decodeUtf8(base64Value);
          }
        } catch {
          // Serial Number read is best-effort — device may not support it
        }
        // Use Serial Number as stable id; MAC (deviceId) as lastKnownBleId
        const stableId = serialNumber ?? deviceId;
        // Check if this device already exists in our registry (same Serial Number)
        const existingDevice = registeredDevices.find(d => d.id === stableId);
        if (existingDevice) {
          // Device already registered — update MAC if it changed
          if (existingDevice.lastKnownBleId !== deviceId) {
            console.log(`[useDeviceManager] MAC changed for "${stableId}": ${existingDevice.lastKnownBleId} → ${deviceId}`);
            await devicePersistenceService.updateLastKnownBleId(stableId, deviceId);
            setRegisteredDevices(prev =>
              prev.map(d => d.id === stableId ? { ...d, lastKnownBleId: deviceId, lastConnectedAt: Date.now() } : d)
            );
          } else {
            // Same MAC, just refresh lastConnectedAt
            await devicePersistenceService.touchLastConnected(stableId);
          }
        } else {
          // New device — persist to local cache and backend
          await devicePersistenceService.registerDevice({
            id: stableId,
            lastKnownBleId: deviceId,
            serialNumber,
            name: deviceName,
            sourceType: "ble",
          });
          setRegisteredDevices(prev => [...prev, {
            id: stableId,
            lastKnownBleId: deviceId,
            serialNumber,
            name: deviceName,
            sourceType: 'ble' as const,
            registeredAt: Date.now(),
            lastConnectedAt: Date.now(),
            serverId: null,
            syncedAt: null,
            enabled: true,
          }]);
        }
        // Refresh BackgroundMonitor's known device list so it watches the new device
        await backgroundMonitor.refreshKnownDevices();
        // Start Android Foreground Service to keep BLE alive in background
        await startBleForegroundService(deviceName);
      });
    },
    [ble, backgroundMonitor, runExclusive, registeredDevices, devicePersistenceService],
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
        return;
      }
      // Register HealthKit as a health platform (separate from BLE devices)
      await devicePersistenceService.registerHealthPlatform({
        id: 'healthkit:ios',
        name: 'Apple Health',
        sourceType: 'healthkit',
      });

      // Fetch granted metric kinds
      const grantedKinds = await healthKitManager.getGrantedMetricTypes();

      setHealthPlatforms(prev => {
        const idx = prev.findIndex(d => d.id === 'healthkit:ios');
        if (idx === -1) {
          return [...prev, {
            id: 'healthkit:ios',
            name: 'Apple Health',
            sourceType: 'healthkit',
            enabled: true,
            lastSyncAt: null,
            registeredAt: Date.now(),
            grantedMetricKinds: grantedKinds,
          }];
        }
        const updated = [...prev];
        updated[idx] = { ...updated[idx], grantedMetricKinds: grantedKinds, enabled: true };
        return updated;
      });
    });
  }, [runExclusive]);

  const connectHealthConnect = useCallback(async () => {
    // Mark that the user has attempted to connect — hide the Connect card from now on
    healthConnectAttemptedRef.current = true;
    await runExclusive("healthconnect-connect", async () => {
      await healthConnect.requestSync({ daysBack: 7 });
      // Register Health Connect as a health platform (separate from BLE devices)
      if (healthConnect.isAuthorized) {
        await devicePersistenceService.registerHealthPlatform({
          id: 'healthconnect:android',
          name: 'Health Connect (Android)',
          sourceType: 'healthconnect',
        });

        // Fetch granted metric kinds and update local state
        const grantedKinds = await healthConnectService.getGrantedMetricTypes();

        // Get the current enabled value from DB (preserve user's toggle setting)
        const platformsFromDb = await devicePersistenceService.getHealthPlatforms();
        const hcFromDb = platformsFromDb.find(p => p.id === 'healthconnect:android');
        const currentEnabled = hcFromDb?.enabled ?? true;

        setHealthPlatforms(prev => {
          const idx = prev.findIndex(d => d.id === 'healthconnect:android');
          if (idx === -1) {
            return [...prev, {
              id: 'healthconnect:android',
              name: 'Health Connect (Android)',
              sourceType: 'healthconnect' as const,
              enabled: currentEnabled,
              lastSyncAt: null,
              registeredAt: Date.now(),
              grantedMetricKinds: grantedKinds,
            }];
          }
          const updated = [...prev];
          updated[idx] = { ...updated[idx], grantedMetricKinds: grantedKinds };
          return updated;
        });
      }
    });
  }, [healthConnect, runExclusive]);

  // Sync for health platforms (separate from BLE)
  const handleHealthPlatformSync = useCallback(
    async (platformId: string) => {
      if (platformId === 'healthkit:ios') {
        await triggerHealthKitSync(7);
        await devicePersistenceService.updateHealthPlatformSync(platformId);
        setHealthPlatforms(prev =>
          prev.map(p => p.id === platformId ? { ...p, lastSyncAt: Date.now() } : p)
        );
        return;
      }
      if (platformId === 'healthconnect:android') {
        await connectHealthConnect();
      }
    },
    [connectHealthConnect, triggerHealthKitSync],
  );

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

        const bleId = source.bleId;
        if (!bleId) {
          // No BLE address known — open Discovery to let user find the device
          await handleOpenDiscovery();
          return;
        }

        if (ble.connectedDeviceIds.includes(bleId)) {
          await runExclusive("ble-disconnect", async () => {
            await ble.disconnect(bleId, true); // paused=true to prevent auto-reconnect
          });
          return;
        }

        // Step 1: Try connecting with lastKnownBleId
        const success = await ble.connectById(bleId);
        if (success) return; // Great, done

        // Step 2: Failed — open Discovery Sheet; if user picks the same device
        // and it reconnects, handlePairDevice will update lastKnownBleId via Serial Number match.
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
    setIsRefreshing(true);
    console.log('[useDeviceManager] handleRefreshAll START');
    try {
      // Smart refresh: keep existing connections, only find what's missing

      // 1. Start BLE scan to find new devices AND re-discover out-of-range devices
      ble.clearPayloadLog();
      ble.clearSyncLog();
      ble.startScan();

      // 2. Reconnect to registered BLE devices that are currently disconnected
      const disconnectedDevices = registeredDevices.filter(d => {
        if (d.sourceType !== 'ble') return false;
        if (d.enabled === false) return false; // Skip disabled devices
        const bleId = d.lastKnownBleId ?? d.id;
        return !ble.connectedDeviceIds.includes(bleId);
      });

      // Connection Storm Protection: limit concurrent connections
      const MAX_CONCURRENT_RECONNECTS = 2;
      const RECONNECT_TIMEOUT_MS = 8000; // 8 seconds timeout per device

      // Helper: connect with timeout
      const connectWithTimeout = (bleId: string): Promise<boolean> => {
        return new Promise((resolve) => {
          const timeout = setTimeout(() => {
            console.log(`[BLE] Reconnect timeout: ${bleId}`);
            resolve(false);
          }, RECONNECT_TIMEOUT_MS);

          ble.connectById(bleId)
            .then((success) => {
              clearTimeout(timeout);
              resolve(success);
            })
            .catch((err) => {
              clearTimeout(timeout);
              console.log(`[BLE] Reconnect failed: ${bleId}`, err);
              resolve(false);
            });
        });
      };

      // Process devices in batches to avoid connection storm
      for (let i = 0; i < disconnectedDevices.length; i += MAX_CONCURRENT_RECONNECTS) {
        const batch = disconnectedDevices.slice(i, i + MAX_CONCURRENT_RECONNECTS);
        const promises = batch.map(device => {
          const bleId = device.lastKnownBleId ?? device.id;
          return connectWithTimeout(bleId);
        });
        // Wait for batch to complete before starting next batch
        await Promise.all(promises);
      }

      if (Platform.OS === "ios" && healthKit.isAuthorized) {
        await triggerHealthKitSync(7);
      }
      if (Platform.OS === "android") {
        await connectHealthConnect();
      }
    } finally {
      console.log('[useDeviceManager] handleRefreshAll END');
      setIsRefreshing(false);
    }
  }, [
    ble,
    connectHealthConnect,
    healthKit.isAuthorized,
    registeredDevices,
    triggerHealthKitSync,
  ]);

  const disconnectBle = useCallback(
    async (deviceId?: string) => {
      // deviceId is the Serial Number (stable id), need to look up BLE address
      const serialId = deviceId ?? ble.connectedDeviceIds[0];
      if (!serialId) return;

      const device = registeredDevices.find(d => d.id === serialId);
      // Use BLE address for disconnect, fall back to serialId if not found
      const bleId = device?.lastKnownBleId ?? serialId;

      console.log('[useDeviceManager] disconnectBle START', { serialId, bleId });
      await runExclusive("ble-disconnect", async () => {
        // Update DeviceStateService FIRST - this is the source of truth for BackgroundMonitor
        await deviceStateService.setEnabled(bleId, false);

        // Also persist to SQLite (redundant but safe)
        await devicePersistenceService.setDeviceEnabled(serialId, false);

        // Update local UI state
        setRegisteredDevices(prev =>
          prev.map(d => d.id === serialId ? { ...d, enabled: false } : d)
        );

        await ble.disconnect(bleId, true); // paused=true to prevent auto-reconnect

        // Stop Foreground Service when no devices remain connected
        const remaining = ble.connectedDeviceIds.filter(
          (id) => id !== bleId,
        );
        if (remaining.length === 0) {
          await stopBleForegroundService();
        }
        // BackgroundMonitor will be notified via DeviceStateService.onStateChanged
      });
      console.log('[useDeviceManager] disconnectBle END', { serialId, bleId });
    },
    [ble, runExclusive, registeredDevices],
  );

  const setDeviceEnabled = useCallback(
    async (deviceId: string, enabled: boolean) => {
      // Check if this is a Health platform
      const targetHealthPlatform = healthPlatforms.find(d => d.id === deviceId);
      const isHealthPlatform = !!targetHealthPlatform;

      if (isHealthPlatform) {
        // Health platforms: only toggle sync on/off (no disconnect/reconnect)
        await devicePersistenceService.setHealthPlatformEnabled(deviceId, enabled);
        setHealthPlatforms(prev =>
          prev.map(d => d.id === deviceId ? { ...d, enabled } : d)
        );

        // Update Health Connect polling ref
        if (deviceId === 'healthconnect:android') {
          healthConnectEnabledRef.current = enabled;
        }
        console.log('[useDeviceManager] setDeviceEnabled END (Health)', { deviceId, enabled });
        return;
      }

      // BLE devices: look up BLE address
      const device = registeredDevices.find(d => d.id === deviceId);
      const bleId = device?.lastKnownBleId ?? deviceId;

      // Update DeviceStateService FIRST - this is the source of truth for BackgroundMonitor
      // (keyed by Serial for stability)
      await deviceStateService.setEnabled(deviceId, enabled);

      // Also persist to SQLite (redundant but safe)
      await devicePersistenceService.setDeviceEnabled(deviceId, enabled);
      setRegisteredDevices(prev =>
        prev.map(d => d.id === deviceId ? { ...d, enabled } : d)
      );

      if (enabled) {
        ble.unpauseDevice(bleId);
        setNotFoundDeviceIds(prev => {
          const next = new Set(prev);
          next.delete(deviceId);
          return next;
        });
        void ble.connectById(bleId);
      } else {
        ble.pauseDevice(bleId);
        if (ble.connectedDeviceIds.includes(bleId)) {
          await ble.disconnect(bleId, true);
        }
        await stopBleForegroundService();
        // BackgroundMonitor will be notified via DeviceStateService.onStateChanged
      }
    },
    [ble, registeredDevices, setNotFoundDeviceIds, deviceStateService, devicePersistenceService],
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
            id: "healthconnect:android",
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

  // List of names that indicate junk/noise BLE devices
  const JUNK_BLE_NAMES = [
    'unknown', 'unknown device', 'unnamed', 'ble sensor',
    'ble_device', 'ble-device', 'bluetooth', 'bt', 'hc',
    'ibeacon', 'eddystone', 'altbeacon', 'sensor', 'beacon',
    'nordic', 'ti', 'cc2540', 'cc2541', 'nrf5', 'nrf52',
    'auto', 'automated', 'system', 'core', 'default',
  ];

  const isJunkDevice = (name: string | null | undefined): boolean => {
    if (!name) return true;
    const lowerName = name.toLowerCase().trim();
    if (lowerName.length < 3) return true;
    if (JUNK_BLE_NAMES.some(junk => lowerName.includes(junk) && lowerName.length < 15)) return true;
    // Filter out devices with only numbers or very short random strings
    if (/^[\d\-_a-f]{8,}$/i.test(lowerName)) return true;
    return false;
  };

  const discoveredDevices: DiscoveryDevice[] = useMemo(
    () =>
      ble.scanList
        .filter(device => {
          const name = device.name || device.localName;
          // Filter by name (remove junk/irrelevant names)
          if (isJunkDevice(name)) return false;
          // Filter by GATT service UUIDs - only show devices with health-related services
          const hasHealthService = device.serviceUUIDs.some(svc =>
            GattDiscoveryServiceUUIDs.includes(svc)
          );
          if (!hasHealthService) return false;
          return true;
        })
        .map((device) => ({
          id: device.id,
          name: device.name || device.localName || "Unknown",
          subtitle: `${device.id.slice(-8)} · RSSI ${device.rssi ?? "—"} dBm`,
          metricKinds: deriveBleMetricKinds(device.serviceUUIDs, []),
          signalStrength: device.rssi,
        })),
    [ble.scanList],
  );

  // Build My Devices sources from registered devices.
  // NOTE: ble.payloadLog is intentionally OMITTED from deps to prevent a full card
  // re-render on every 500ms BLE sample update — that caused visible UI jumpiness.
  // The ble.payloadLog prop reference is stable (the prop itself doesn't change;
  // only the data it points to changes). We rely on ble.connectedDeviceIds changes
  // to drive re-renders only on connect/disconnect events, not on every sample.
  const myDevicesSources: UnifiedDeviceSource[] = useMemo(() => {
    const sources = repository.buildMyDevicesSources(
      registeredDevices,
      ble.connectedDeviceIds,
      ble.connectingDeviceIds,
      ble.scanList,
      ble.payloadLog,
      language,
      healthConnect.isAuthorized,
      healthKit.isAuthorized,
    );
    return sources;
  }, [registeredDevices, ble.connectedDeviceIds, ble.connectingDeviceIds, ble.scanList, language, repository, healthConnect.isAuthorized, healthKit.isAuthorized, healthPlatforms]);

  // Auto-reconnect effect: Load registered devices and initiate reconnection on mount
  // Only runs once when the component mounts to avoid re-running on every ble state change
  useEffect(() => {
    if (autoReconnectInitiatedRef.current) return;
    autoReconnectInitiatedRef.current = true;

    let cancelled = false;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;

    const initAutoReconnect = async () => {
      // Load registered BLE devices from SQLite
      const devices = await devicePersistenceService.getRegisteredDevices();
      if (cancelled) return;
      setRegisteredDevices(devices);

      // Load health platforms separately
      const platforms = await devicePersistenceService.getHealthPlatforms();
      if (cancelled) return;
      setHealthPlatforms(platforms);

      // Get BLE device IDs for auto-reconnect
      const bleDevices = devices.filter(d => d.sourceType === 'ble');
      if (bleDevices.length === 0) return;

      // Start scanning for auto-reconnect
      ble.startScan();

      // Wait a short time for scan to start and populate scanList
      await new Promise(resolve => setTimeout(resolve, 500));

      // Set up reconnecting devices
      const bleDeviceIds = bleDevices.map(d => d.id);
      setReconnectingDeviceIds(new Set(bleDeviceIds));

      // Set timeout for not found devices (10 seconds)
      reconnectTimeout = setTimeout(() => {
        if (cancelled) return;
        // Check which devices were not found (check by BLE address)
        setNotFoundDeviceIds(prev => {
          const notFound = new Set<string>();
          for (const device of bleDevices) {
            const bleId = device.lastKnownBleId ?? device.id;
            if (!ble.connectedDeviceIds.includes(bleId)) {
              notFound.add(device.id);
            }
          }
          return notFound;
        });
        setReconnectingDeviceIds(new Set());
      }, AUTO_RECONNECT_TIMEOUT);

      // Attempt to connect to known BLE devices (only enabled ones)
      for (const device of bleDevices) {
        if (cancelled) break;
        // Skip disabled devices
        if (device.enabled === false) continue;
        // Prefer lastKnownBleId (MAC), fall back to id (Serial)
        const bleId = device.lastKnownBleId ?? device.id;
        // Check if device is already in scan list by BLE address
        const found = ble.scanList.find(d => d.id === bleId);
        if (found) {
          try {
            await ble.connectById(bleId);
          } catch {
            // Connection attempt failed, will be retried by background monitor
          }
        }
      }
    };

    void initAutoReconnect();

    return () => {
      cancelled = true;
      if (reconnectTimeout) {
        clearTimeout(reconnectTimeout);
      }
    };
  }, []); // Empty deps - only run once on mount

  // Update not found devices when scan list changes during auto-reconnect
  // Only runs when a device connects - avoids triggering on every scanList update
  useEffect(() => {
    if (reconnectingDeviceIds.size === 0) return;

    // Check if any reconnecting device is now connected
    let allFound = true;
    for (const deviceId of reconnectingDeviceIds) {
      if (!ble.connectedDeviceIds.includes(deviceId)) {
        allFound = false;
        break;
      }
    }

    // If all devices found, clear reconnecting state
    if (allFound) {
      setReconnectingDeviceIds(new Set());
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
    }
  }, [ble.connectedDeviceIds]);

  // Auto-timeout for pull-to-refresh: reset isRefreshing after 5 seconds max
  useEffect(() => {
    if (!isRefreshing) return;
    const timeout = setTimeout(() => {
      setIsRefreshing(false);
    }, 5000);
    return () => clearTimeout(timeout);
  }, [isRefreshing]);

  // Handle removing a registered device (revoke access)
  const handleRemoveDevice = useCallback(async (deviceId: string) => {
    const targetHealthPlatform = healthPlatforms.find(d => d.id === deviceId);

    if (targetHealthPlatform) {
      // Health platforms: open system settings for user to revoke permission
      console.log('[useDeviceManager] handleRemoveDevice: Health platform — opening settings', { deviceId });
      if (targetHealthPlatform.sourceType === 'healthconnect') {
        healthConnectService.openSettings();
      } else {
        // HealthKit: open Apple Health app settings
        try {
          await Linking.openURL('x-apple-health://');
        } catch {
          await Linking.openSettings();
        }
      }
      return;
    }

    // BLE devices: unregister and disconnect
    const device = registeredDevices.find(d => d.id === deviceId);
    const bleId = device?.lastKnownBleId ?? deviceId;
    console.log('[useDeviceManager] handleRemoveDevice: BLE device', { deviceId, bleId });

    // Update DeviceStateService FIRST
    deviceStateService.removeDevice(deviceId);

    // Unregister from persistence
    await devicePersistenceService.unregisterDevice(deviceId);
    setRegisteredDevices(prev => prev.filter(d => d.id !== deviceId));
    ble.blockDevice(bleId);
    if (ble.connectedDeviceIds.includes(bleId)) {
      await ble.disconnect(bleId, true);
    }
    // BackgroundMonitor will be notified via DeviceStateService.onStateChanged
  }, [ble, healthPlatforms, registeredDevices]);

  return {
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
    connectingBleDeviceIds: ble.connectingDeviceIds,
    backgroundMonitor,
    openDiscovery: handleOpenDiscovery,
    closeDiscovery: handleCloseDiscovery,
    startScan: ble.startScan,
    connectHealthKit,
    connectHealthConnect,
    disconnectBle,
    canConnectHealthKit: Platform.OS === "ios" && !healthKit.isAuthorized,
    canConnectHealthConnect:
      Platform.OS === "android" &&
      !healthConnect.isAuthorized &&
      !healthConnectAttemptedRef.current,
    platform: Platform.OS,
    primaryAction: handlePrimaryAction,
    manualSync: handleManualSync,
    healthPlatformSync: handleHealthPlatformSync,
    pairDevice: handlePairDevice,
    dismissPermissionGuide: () => setPermissionGuide(null),
    openSystemSettings,
    openSourceSettings,
    refreshAll: handleRefreshAll,
    // Health platform state access for UI
    healthConnect,
    healthKit,
    // My Devices related
    myDevicesSources,    // BLE devices only
    registeredDevices,   // BLE devices only
    healthPlatforms,      // Health platforms (separate)
    reconnectingDeviceIds: Array.from(reconnectingDeviceIds),
    notFoundDeviceIds: Array.from(notFoundDeviceIds),
    removeDevice: handleRemoveDevice,
    reconnecting: reconnectingDeviceIds.size > 0,
    isRefreshing,
    setDeviceEnabled,
  };
}

function pairFailureMessage(
  rawError: string | null | undefined,
  language: string,
): string | null {
  return mapBleErrorMessage(rawError, language);
}
