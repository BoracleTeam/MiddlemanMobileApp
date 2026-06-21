/**
 * useDeviceManager.ts
 *
 * Simple hook wrapper around DeviceManagerProvider.
 * All BLE logic is handled by Native layer.
 *
 * Maintains backward compatibility with existing UI components.
 * 
 * State Machine Mapping (Native -> UI):
 * - pending/stabilizing/reconnecting -> 'connecting'
 * - stable -> 'connected'
 * - disconnected -> 'disconnected' (enabled=true) or 'off' (enabled=false)
 * - error -> 'disconnected' (với retry indicator)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { useDeviceManagerGlobal } from '../context/DeviceManagerProvider';
import { NativeBleService, type BleDevice } from '@/domains/ble/core/NativeBleService';
import { devicePersistenceService } from '../services/DevicePersistenceService';
import { deviceStateService } from '../services/DeviceStateService';
import type { DeviceMetricKind } from '../models';

/**
 * Map BLE connection status from Native to UI connection state
 */
function mapNativeStatusToUIState(device: BleDevice): 'connected' | 'connecting' | 'disconnected' | 'off' {
  // isEnabled=false → user explicitly turned off, always 'off'
  if (!device.isEnabled) return 'off';

  if (device.isConnected || device.status === 'stable') return 'connected';

  switch (device.status) {
    case 'pending':
      return 'connecting';
    case 'reconnecting':
      return 'disconnected'; // ngoài tầm, đang tự reconnect
    case 'error':
      return 'disconnected'; // hết retry, không tự reconnect nữa — JS dùng retryCount để phân biệt
    case 'disconnecting':
    case 'disconnected':
    default:
      if (device.isConnecting) return 'connecting';
      return 'disconnected';
  }
}

export type { BleServiceState } from '../context/DeviceManagerProvider';

// DiscoveryDevice from models
export type { DiscoveryDevice as ModelDiscoveryDevice, DeviceMetricKind } from '../models';

export type DiscoveryDevice = {
  id: string;
  name: string;
  subtitle: string;
  rssi: number;
  metricKinds: DeviceMetricKind[];
};

// Legacy alias for compatibility
export type DiscoveredDevice = {
  id: string;
  name: string;
  localName?: string;
  rssi: number;
  serviceUUIDs?: string[];
  manufacturerData?: string[];
};

export type MyDeviceSource = {
  deviceId: string;
  deviceName: string;
  deviceType: 'ble' | 'healthconnect' | 'healthkit';
  connectionState: 'connected' | 'connecting' | 'disconnected';
  enabled: boolean;
  batteryPct?: number;
  lastSeenAt?: number;
};

// Extended device with connection history
export type ManagedDevice = {
  id: string;
  name: string;
  connectionState: 'connected' | 'connecting' | 'disconnected' | 'off';
  enabled: boolean; // true = ngoài tầm (auto-reconnect), false = user tắt (không auto-reconnect)
  batteryPct?: number;
  lastSeenAt?: number;
  isKnown: boolean; // đã từng kết nối thành công
  signalStrength?: number | null;
  lastSyncAt?: number | null;
  metricKinds?: string[];
  connectedAt?: number;
  retryCount?: number;  // > 0 means actively reconnecting; >= MAX_RETRY_ATTEMPTS means error state
};

export interface UseDeviceManagerOptions {
  language?: string;
}

export function useDeviceManager(options?: UseDeviceManagerOptions) {
  const { bleService, healthConnect, backgroundTaskStatus, triggerSync } = useDeviceManagerGlobal();

  // ─────────────────────────────────────────────────────────────────────────────
  // State
  // ─────────────────────────────────────────────────────────────────────────────

  const [isDutyScanning, setIsDutyScanning] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [reconnecting, setReconnecting] = useState<string | null>(null);
  const [discoveryVisible, setDiscoveryVisible] = useState(false);
  const [pairingDeviceId, setPairingDeviceId] = useState<string | null>(null);
  const [busyMap, setBusyMap] = useState<Record<string, boolean>>({});
  const [openDiscovery, setOpenDiscovery] = useState(false);

  // Display metadata (lastConnectedAt) — loaded once from SQLite, not used for membership logic
  const [deviceMetadata, setDeviceMetadata] = useState<Map<string, number>>(new Map());

  // Devices being removed — optimistic hide while async cleanup runs
  const [removingDeviceIds, setRemovingDeviceIds] = useState<Set<string>>(new Set());
  // Guard against duplicate removeDevice calls (swipe gesture can fire multiple times)
  const removingInFlightRef = useRef<Set<string>>(new Set());

  // Track previous connected devices for haptic feedback
  const prevConnectedRef = useRef<Set<string>>(new Set());

  // Load display metadata (lastConnectedAt) from SQLite once on mount
  useEffect(() => {
    devicePersistenceService.getRegisteredDevices().then(devices => {
      setDeviceMetadata(new Map(devices.map(d => [d.id, d.lastConnectedAt ?? 0])));
    }).catch(console.warn);
  }, []);

  // ─────────────────────────────────────────────────────────────────────────────
  // Computed: discoveredDevices
  // ─────────────────────────────────────────────────────────────────────────────

  const discoveredDevices = useMemo<DiscoveryDevice[]>(() => {
    return bleService.scanList.map(d => ({
      id: d.id,
      name: d.name ?? d.id,
      subtitle: d.name ?? d.id,
      rssi: d.rssi,
      metricKinds: [] as DeviceMetricKind[],
    }));
  }, [bleService.scanList]);

  // Raw scan list (for compatibility)
  const rawScanList: DiscoveredDevice[] = useMemo(() => {
    return bleService.scanList.map(d => ({
      id: d.id,
      name: d.name ?? d.id,
      localName: d.name,
      rssi: d.rssi,
      serviceUUIDs: d.serviceUUIDs,
      manufacturerData: d.manufacturerData,
    }));
  }, [bleService.scanList]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Computed: managedDevices
  // Source of truth: bleService.registeredDevices (SQLite) + bleService.nativeStateMap (live overlay)
  // ─────────────────────────────────────────────────────────────────────────────

  const managedDevices = useMemo<ManagedDevice[]>(() => {
    const now = Date.now();
    return bleService.registeredDevices
      .filter(d => !removingDeviceIds.has(d.id))
      .map(d => {
        const native = bleService.nativeStateMap[d.id];
        const liveDevice = bleService.liveDevices?.[d.id];
        const lastConnectedAt = deviceMetadata.get(d.id) ?? 0;

        let connectionState: ManagedDevice['connectionState'];
        if (native) {
          connectionState = mapNativeStatusToUIState({
            id: d.id,
            name: d.name,
            status: native.status as any,
            isEnabled: native.isEnabled,
            isRegistered: true,
            isConnected: native.isConnected,
            isConnecting: native.isConnecting,
            lastHeartRate: 0,
            lastBattery: native.battery,
            lastSpo2: 0,
            lastSeen: native.lastSeen,
            connectedAt: native.connectedAt,
            stabilizedAt: 0,
            retryCount: 0,
            lastErrorTime: 0,
            metrics: {},
          });
          if (connectionState === 'off' && native.isEnabled) {
            connectionState = 'connecting';
          }
        } else {
          connectionState = d.enabled ? 'disconnected' : 'off';
        }

        return {
          id: d.id,
          name: d.name,
          connectionState,
          enabled: native?.isEnabled ?? d.enabled,
          batteryPct: (native?.battery ?? 0) > 0 ? native!.battery : undefined,
          lastSeenAt: (native?.lastSeen ?? 0) > 0
            ? native!.lastSeen
            : (liveDevice?.lastSeenAt ?? lastConnectedAt ?? now),
          isKnown: true,
          signalStrength: null,
          connectedAt: (native?.connectedAt ?? 0) > 0
            ? native!.connectedAt
            : (lastConnectedAt || undefined),
          metricKinds: [],
          retryCount: native?.retryCount ?? 0,
        } as ManagedDevice;
      });
  }, [bleService.registeredDevices, bleService.nativeStateMap, bleService.liveDevices, deviceMetadata, removingDeviceIds]);

  // Track connection stability before registering to SQLite
  const connectionStabilityRef = useRef<Map<string, {
    connectedAt: number;
    stableCheckScheduled: boolean;
    firstDataReceived: boolean;
  }>>(new Map());

  // Track when a device connects successfully -> save to SQLite
  // Only register after stable connection (3 seconds + received data)
  useEffect(() => {
    const now = Date.now();
    const STABLE_CONNECTION_MS = 3000; // 3 seconds

    if (bleService.connectedDeviceIds.length > 0) {
      for (const deviceId of bleService.connectedDeviceIds) {
        // Skip devices currently being removed — native may still report them as connected
        // while the async disable→disconnect→remove sequence is in progress.
        if (removingInFlightRef.current.has(deviceId)) continue;

        const alreadyRegistered = bleService.registeredDevices.some(d => d.id === deviceId);
        const discovered = discoveredDevices.find(d => d.id === deviceId);
        const deviceName = discovered?.name || deviceId;

        // Get or create stability tracking
        let stability = connectionStabilityRef.current.get(deviceId);
        if (!stability) {
          stability = {
            connectedAt: now,
            stableCheckScheduled: false,
            firstDataReceived: false,
          };
          connectionStabilityRef.current.set(deviceId, stability);
        }

        if (!alreadyRegistered) {
          // New device — register in SQLite then tell native (triggers registeredDevices reload)
          console.log('[useDeviceManager] Registering new device:', deviceId, deviceName);
          devicePersistenceService.registerDevice({
            id: deviceId,
            name: deviceName,
            sourceType: 'ble',
            enabled: true,
          }).then(() => {
            console.log('[useDeviceManager] Device registered:', deviceId);
            return bleService.addDevice(deviceId, deviceName);
          }).then(() => {
            setDeviceMetadata(prev => {
              const next = new Map(prev);
              next.set(deviceId, Date.now());
              return next;
            });
          }).catch((err) => {
            console.warn('[useDeviceManager] registerDevice failed:', err);
          });

          if (!stability.stableCheckScheduled) {
            stability.stableCheckScheduled = true;
            setTimeout(() => {
              const stillConnected = bleService.connectedDeviceIds.includes(deviceId);
              if (!stillConnected) {
                devicePersistenceService.touchLastConnected(deviceId, deviceName).catch(console.warn);
                connectionStabilityRef.current.delete(deviceId);
              }
            }, STABLE_CONNECTION_MS);
          }
        } else {
          // Existing device — update lastConnectedAt metadata
          devicePersistenceService.touchLastConnected(deviceId, deviceName).catch(console.warn);
          setDeviceMetadata(prev => {
            const next = new Map(prev);
            next.set(deviceId, Date.now());
            return next;
          });
        }
      }
    }
  }, [bleService.connectedDeviceIds, discoveredDevices, bleService.registeredDevices]);

  // Track when BLE data is received - marks device as having stable data
  useEffect(() => {
    for (const log of bleService.payloadLog.slice(-10)) {
      const stability = connectionStabilityRef.current.get(log.deviceId);
      if (stability && !stability.firstDataReceived) {
        stability.firstDataReceived = true;
        console.log(`[useDeviceManager] First data received from ${log.deviceId}, marking as data-stable`);
      }
    }
  }, [bleService.payloadLog]);

  // Haptic feedback when device connects successfully
  useEffect(() => {
    const connectedNow = bleService.connectedDeviceIds;
    const prevConnected = prevConnectedRef.current;

    // Find newly connected devices
    for (const deviceId of connectedNow) {
      if (!prevConnected.has(deviceId)) {
        // New device connected - trigger haptic feedback
        console.log(`[useDeviceManager] Device connected: ${deviceId}, triggering haptic`);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        break; // Only trigger once per batch
      }
    }

    // Update prevConnected ref
    prevConnectedRef.current = new Set(connectedNow);
  }, [bleService.connectedDeviceIds]);

  // Update device names in SQLite when better names are discovered during scanning
  useEffect(() => {
    for (const discovered of discoveredDevices) {
      const regDevice = bleService.registeredDevices.find(d => d.id === discovered.id);
      if (!regDevice) continue;

      const hasBetterName = discovered.name &&
        discovered.name !== discovered.id &&
        !discovered.name.includes(':');
      const isNameStale = !regDevice.name ||
        regDevice.name === regDevice.id ||
        regDevice.name.includes(':');

      if (hasBetterName && isNameStale) {
        devicePersistenceService.registerDevice({
          id: discovered.id,
          name: discovered.name,
          sourceType: 'ble',
          enabled: true,
        }).then(() => {
          return bleService.addDevice(discovered.id, discovered.name);
        }).catch(console.warn);
      }
    }
  }, [discoveredDevices, bleService.registeredDevices]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Computed: myDevicesSources
  // ─────────────────────────────────────────────────────────────────────────────

  const myDevicesSources = useMemo<MyDeviceSource[]>(() => {
    const sources: MyDeviceSource[] = [];

    // Add BLE devices
    for (const deviceId of bleService.connectedDeviceIds) {
      sources.push({
        deviceId,
        deviceName: deviceId,
        deviceType: 'ble',
        connectionState: 'connected',
        enabled: true,
      });
    }

    return sources;
  }, [bleService.connectedDeviceIds]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Computed: healthPlatforms (from unified devices table)
  // ─────────────────────────────────────────────────────────────────────────────

  const [healthPlatforms, setHealthPlatforms] = useState<Array<{
    id: string;
    name: string;
    enabled: boolean;
    lastSyncAt: number | null;
    mode: 'HEALTH_CONNECT' | 'HEALTH_KIT' | 'MANUAL';
  }>>([]);

  const loadHealthPlatforms = useCallback(async () => {
    try {
      const allDevices = await devicePersistenceService.getAllDevices();
      const platforms = allDevices.filter(d =>
        d.mode === 'HEALTH_CONNECT' || d.mode === 'HEALTH_KIT' || d.mode === 'MANUAL'
      );
      setHealthPlatforms(platforms.map(p => ({
        id: p.id,
        name: p.name,
        enabled: p.enabled,
        lastSyncAt: p.lastConnectedAt,
        mode: p.mode as 'HEALTH_CONNECT' | 'HEALTH_KIT' | 'MANUAL',
      })));
    } catch (e) {
      console.warn('[useDeviceManager] Failed to load health platforms:', e);
    }
  }, []);

  useEffect(() => {
    void loadHealthPlatforms();
  }, [loadHealthPlatforms]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Actions
  // ─────────────────────────────────────────────────────────────────────────────

  const startDutyScan = useCallback(async () => {
    console.log('[useDeviceManager] startDutyScan called, isDutyScanning:', isDutyScanning);
    setIsDutyScanning(true);
    const result = await bleService.startScan();
    console.log('[useDeviceManager] startDutyScan result:', result);
  }, [bleService]);

  const stopDutyScan = useCallback(async () => {
    console.log('[useDeviceManager] stopDutyScan called');
    setIsDutyScanning(false);
    const result = await bleService.stopScan();
    console.log('[useDeviceManager] stopDutyScan result:', result);
  }, [bleService]);

  const connectById = useCallback(async (deviceId: string, deviceName?: string) => {
    setBusyMap(prev => ({ ...prev, [deviceId]: true }));
    setPairingDeviceId(deviceId);
    try {
      const result = await bleService.connectById(deviceId, deviceName);
      return result;
    } finally {
      setBusyMap(prev => ({ ...prev, [deviceId]: false }));
      setPairingDeviceId(null);
    }
  }, [bleService]);

  const disconnectDevice = useCallback(async (deviceId: string, _paused?: boolean) => {
    setBusyMap(prev => ({ ...prev, [deviceId]: true }));
    try {
      // bleService.disconnect disables the device via enableDevice(deviceId, false)
      // Native will broadcast updated isEnabled=false — no local state update needed
      await bleService.disconnect(deviceId, false);
    } finally {
      setBusyMap(prev => ({ ...prev, [deviceId]: false }));
    }
  }, [bleService]);

  const disconnectBle = useCallback(async (deviceId: string) => {
    await disconnectDevice(deviceId);
  }, [disconnectDevice]);

  const addDevice = useCallback(async (deviceId: string, deviceName: string) => {
    return await bleService.addDevice(deviceId, deviceName);
  }, [bleService]);

  const removeDevice = useCallback(async (deviceId: string) => {
    // Guard against duplicate calls (swipe gesture / rapid taps)
    if (removingInFlightRef.current.has(deviceId)) return;
    removingInFlightRef.current.add(deviceId);

    console.log('[useDeviceManager] removeDevice:', deviceId);

    // Optimistic hide — provider already removes device from registeredDevices
    setRemovingDeviceIds(prev => new Set([...prev, deviceId]));
    setDeviceMetadata(prev => { const next = new Map(prev); next.delete(deviceId); return next; });

    // 1. Native + optimistic registeredDevices update (handled inside bleService.removeDevice)
    try {
      await bleService.removeDevice(deviceId);
    } catch (e) {
      console.warn('[useDeviceManager] native removeDevice failed:', e);
    }

    // 2. SQLite: soft-delete
    try {
      await devicePersistenceService.deleteDevice(deviceId);
    } catch (e) {
      console.warn('[useDeviceManager] SQLite deleteDevice failed:', e);
    }

    // 3. Remove from optimistic set (native state is now authoritative)
    setRemovingDeviceIds(prev => { const next = new Set(prev); next.delete(deviceId); return next; });

    // 4. Sync deviceStateService (BackgroundMonitor knownDeviceIds)
    await deviceStateService.initialize();

    removingInFlightRef.current.delete(deviceId);
  }, [bleService]);

  const toggleDevice = useCallback(async (deviceId: string, enabled: boolean) => {
    setBusyMap(prev => ({ ...prev, [deviceId]: true }));
    try {
      // Native broadcasts updated isEnabled — no local state update needed
      return await bleService.enableDevice(deviceId, enabled);
    } finally {
      setBusyMap(prev => ({ ...prev, [deviceId]: false }));
    }
  }, [bleService]);

  const setDeviceEnabled = useCallback(async (deviceId: string, enabled: boolean) => {
    return await toggleDevice(deviceId, enabled);
  }, [toggleDevice]);

  const blockDevice = useCallback((deviceId: string) => {
    bleService.blockDevice(deviceId);
  }, [bleService]);

  const pauseDevice = useCallback(async (deviceId: string) => {
    await bleService.pauseDevice(deviceId);
  }, [bleService]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Health Connect / Health Platform Actions
  // ─────────────────────────────────────────────────────────────────────────────

  const connectHealthConnect = useCallback(async () => {
    setBusyMap(prev => ({ ...prev, healthconnect: true }));
    try {
      // Enable the virtual device in database
      await devicePersistenceService.setHealthPlatformEnabled('HEALTH_CONNECT', true);
      // Reload platforms
      await loadHealthPlatforms();
      // Request sync
      await healthConnect.requestSync();
    } finally {
      setBusyMap(prev => ({ ...prev, healthconnect: false }));
    }
  }, [healthConnect, loadHealthPlatforms]);

  const connectHealthKit = useCallback(async () => {
    // iOS HealthKit not implemented
  }, []);

  const disconnectHealthConnect = useCallback(async () => {
    // Disable the virtual device in database
    await devicePersistenceService.setHealthPlatformEnabled('HEALTH_CONNECT', false);
    await loadHealthPlatforms();
  }, [loadHealthPlatforms]);

  const toggleHealthPlatform = useCallback(async (platformId: string, enabled: boolean) => {
    setBusyMap(prev => ({ ...prev, [platformId]: true }));
    try {
      await devicePersistenceService.setHealthPlatformEnabled(platformId, enabled);
      await loadHealthPlatforms();
    } finally {
      setBusyMap(prev => ({ ...prev, [platformId]: false }));
    }
  }, [loadHealthPlatforms]);

  const setHealthPlatformEnabled = useCallback(async (platformId: string, enabled: boolean) => {
    await toggleHealthPlatform(platformId, enabled);
  }, [toggleHealthPlatform]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Sync
  // ─────────────────────────────────────────────────────────────────────────────

  const manualSync = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await triggerSync();
      await healthConnect.requestSync();
    } finally {
      setIsRefreshing(false);
    }
  }, [triggerSync, healthConnect]);

  const refreshAll = useCallback(async () => {
    await manualSync();
  }, [manualSync]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Discovery
  // ─────────────────────────────────────────────────────────────────────────────

  const openDiscoverySheet = useCallback(() => {
    setOpenDiscovery(true);
    setDiscoveryVisible(true);
    void bleService.startScan();
  }, [bleService]);

  const closeDiscovery = useCallback(() => {
    setDiscoveryVisible(false);
    setOpenDiscovery(false);
    void bleService.stopScan();
  }, [bleService]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Background
  // ─────────────────────────────────────────────────────────────────────────────

  const backgroundServiceRunning = backgroundTaskStatus.bleTaskRegistered;

  // ─────────────────────────────────────────────────────────────────────────────
  // Return
  // ─────────────────────────────────────────────────────────────────────────────

  return {
    // BLE State
    ble: bleService,
    bleService,

    // Health Connect
    healthConnect,
    healthConnectData: healthConnect,

    // Background Task
    backgroundTaskStatus,
    backgroundServiceRunning,
    triggerSync,

    // Computed state
    isDutyScanning,
    isScanning: bleService.status === 'scanning',
    connectedDevices: bleService.connectedDeviceIds,
    connectingDevices: bleService.connectingDeviceIds,
    discoveredDevices,
    rawScanList,
    errorMessage: bleService.errorMessage,
    payloadLog: bleService.payloadLog,
    reconnecting,
    isRefreshing,

    // Device sources
    myDevicesSources,
    healthPlatforms,

    // Managed devices with 3 states (connected/disconnected/off)
    managedDevices,

    // Health Connect helpers
    canConnectHealthConnect: healthPlatforms.some(p => p.id === 'HEALTH_CONNECT' && p.enabled),
    canConnectHealthKit: healthPlatforms.some(p => p.id === 'HEALTH_KIT' && p.enabled),
    healthPlatformSync: async () => {
      await triggerSync();
      await healthConnect.requestSync();
    },

    // Health platform toggle
    toggleHealthPlatform,
    setHealthPlatformEnabled,

    // BLE Radio
    bleRadioState: bleService.bleRadioState ?? 'unknown',

    // Discovery
    discoveryVisible,
    pairingDeviceId,
    openDiscovery: openDiscoverySheet,
    closeDiscovery,

    // Actions
    startDutyScan,
    stopDutyScan,
    connectById,
    disconnectDevice,
    disconnectBle,
    addDevice,
    removeDevice,
    toggleDevice,
    setDeviceEnabled,
    blockDevice,
    pauseDevice,

    // Health Connect actions
    connectHealthConnect,
    connectHealthKit,
    disconnectHealthConnect,

    // Sync
    manualSync,
    refreshAll,

    // Native methods
    addDeviceToNative: bleService.addDevice,
    removeDeviceFromNative: bleService.removeDevice,
    enableDeviceInNative: bleService.enableDevice,

    // Busy state
    busyMap,

    // Language
    language: options?.language ?? 'en',
  };
}
