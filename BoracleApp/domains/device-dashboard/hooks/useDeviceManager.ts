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
import { AppState } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useDeviceManagerGlobal } from '../context/DeviceManagerProvider';
import { NativeBleService, type BleDevice, type BleConnectionStatus } from '@/domains/ble/core/NativeBleService';
import { devicePersistenceService } from '../services/DevicePersistenceService';
import { deviceStateService } from '../services/DeviceStateService';
import type { DeviceMetricKind } from '../models';

/**
 * Map BLE connection status from Native to UI connection state
 */
function mapNativeStatusToUIState(device: BleDevice): 'connected' | 'connecting' | 'disconnected' | 'off' {
  // Map Native states to UI states
  // Priority: use isConnected flag first for immediate feedback
  if (device.isConnected) {
    return 'connected';
  }

  switch (device.status) {
    case 'stable':
      return 'connected';
    case 'pending':
    case 'stabilizing':
      // Device is connecting/discovering services
      return 'connecting';
    case 'reconnecting':
    case 'disconnecting':
      // Device is out of range / trying to reconnect
      // Show "ngoài tầm" instead of "đang kết nối"
      return device.isEnabled ? 'disconnected' : 'off';
    case 'disconnected':
      return device.isEnabled ? 'disconnected' : 'off';
    case 'error':
      // Error devices show as disconnected (out of range)
      return device.isEnabled ? 'disconnected' : 'off';
    default:
      if (device.isConnecting) return 'connecting';
      return device.isEnabled ? 'disconnected' : 'off';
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

  // Registered devices from SQLite
  const [registeredDevices, setRegisteredDevices] = useState<{
    id: string;
    name: string;
    lastConnectedAt: number | null;
    enabled: boolean;
  }[]>([]);

  // Track previous connected devices for haptic feedback
  const prevConnectedRef = useRef<Set<string>>(new Set());

  // Load registered devices from SQLite on mount and when app resumes
  const loadRegisteredDevices = useCallback(async () => {
    try {
      const devices = await devicePersistenceService.getRegisteredDevices();
      console.log('[useDeviceManager] loadRegisteredDevices - loaded devices:', devices);
      setRegisteredDevices(devices.map(d => ({
        id: d.id,
        name: d.name,
        lastConnectedAt: d.lastConnectedAt,
        enabled: d.enabled,
      })));
    } catch (e) {
      console.warn('[useDeviceManager] Failed to load registered devices:', e);
    }
  }, []);

  useEffect(() => {
    void loadRegisteredDevices();
  }, [loadRegisteredDevices]);

  // Reload registered devices when app resumes (in case device was deleted on another session)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (nextState) => {
      if (nextState === 'active') {
        console.log('[useDeviceManager] App resumed - reloading registered devices from SQLite');
        void loadRegisteredDevices();
      }
    });
    return () => subscription.remove();
  }, [loadRegisteredDevices]);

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
  // Computed: managedDevices (với 3 trạng thái + state machine)
  // ─────────────────────────────────────────────────────────────────────────────

  // Native devices from BleService (with full state machine info)
  const nativeDevices = useMemo<BleDevice[]>(() => {
    return bleService.scanList.map(d => ({
      id: d.id,
      name: d.name || d.id,
      status: (d.status || (d.isConnected ? 'stable' : d.isConnecting ? 'pending' : 'disconnected')) as any,
      isEnabled: d.isEnabled ?? true,
      isConnected: d.isConnected ?? false,
      isConnecting: d.isConnecting ?? false,
      lastHeartRate: d.lastHeartRate ?? 0,
      lastBattery: d.lastBattery ?? 0,
      lastSpo2: d.lastSpo2 ?? 0,
      lastSeen: d.lastSeen ?? 0,
      connectedAt: d.connectedAt ?? 0,
      stabilizedAt: d.stabilizedAt ?? 0,
      retryCount: (d as any).retryCount ?? 0,
      lastErrorTime: (d as any).lastErrorTime ?? 0,
    }));
  }, [bleService.scanList]);

  const managedDevices = useMemo<ManagedDevice[]>(() => {
    const devices: ManagedDevice[] = [];
    const now = Date.now();
    const seenIds = new Set<string>();

    // 1. Only show devices that are in registeredDevices (already paired/connected before)
    // Skip any device that's only in scanList but not registered
    for (const reg of registeredDevices) {
      seenIds.add(reg.id);

      // Find matching native device
      const nativeDevice = nativeDevices.find(d => d.id === reg.id);

      // Determine UI state based on native status if available
      let uiState: ManagedDevice['connectionState'];
      if (nativeDevice) {
        uiState = mapNativeStatusToUIState(nativeDevice);
      } else if (reg.enabled) {
        // Not in native list but registered and enabled -> out of range
        uiState = 'disconnected';
      } else {
        // Not in native list and disabled -> paused
        uiState = 'off';
      }

      devices.push({
        id: reg.id,
        name: nativeDevice?.name || reg.name || reg.id,
        connectionState: uiState,
        enabled: nativeDevice?.isEnabled ?? reg.enabled,
        batteryPct: nativeDevice && nativeDevice.lastBattery > 0 ? nativeDevice.lastBattery : undefined,
        lastSeenAt: nativeDevice && nativeDevice.lastSeen > 0 ? nativeDevice.lastSeen : (reg.lastConnectedAt ?? now),
        isKnown: true,
        signalStrength: null,
        connectedAt: nativeDevice && nativeDevice.connectedAt > 0 ? nativeDevice.connectedAt : (reg.lastConnectedAt ?? undefined),
        metricKinds: [],
      });
    }

    return devices;
  }, [nativeDevices, registeredDevices]);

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
        const existing = registeredDevices.find(d => d.id === deviceId);
        const discovered = discoveredDevices.find(d => d.id === deviceId);
        const deviceName = discovered?.name || existing?.name || deviceId;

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

        if (!existing) {
          // Add to registered devices immediately on connect (not after stability check)
          // This ensures device shows as "disconnected" if user disconnects before stability check
          console.log('[useDeviceManager] Registering new device:', deviceId, deviceName);
          devicePersistenceService.registerDevice({
            id: deviceId,
            name: deviceName,
            sourceType: 'ble',
            enabled: true,
          }).then(() => {
            console.log('[useDeviceManager] Device registered successfully:', deviceId);
            setRegisteredDevices(prev => {
              if (prev.some(d => d.id === deviceId)) return prev;
              return [...prev, { id: deviceId, name: deviceName, lastConnectedAt: Date.now(), enabled: true }];
            });
          }).catch((err) => {
            console.warn('[useDeviceManager] registerDevice failed:', err);
          });

          // Schedule stability check for additional validation (but device is already registered)
          if (!stability.stableCheckScheduled) {
            stability.stableCheckScheduled = true;
            console.log(`[useDeviceManager] Scheduling stability check for ${deviceId} in ${STABLE_CONNECTION_MS}ms`);

            setTimeout(() => {
              // Re-check if device is still connected after stability period
              const stillConnected = bleService.connectedDeviceIds.includes(deviceId);
              const isStable = stillConnected && stability!.firstDataReceived;

              console.log(`[useDeviceManager] Stability check for ${deviceId}: connected=${stillConnected}, hasData=${stability!.firstDataReceived}, stable=${isStable}`);

              if (!isStable && !stillConnected) {
                // Disconnected during stability check - update lastConnectedAt to mark it as disconnected
                devicePersistenceService.touchLastConnected(deviceId, deviceName).catch(console.warn);
                connectionStabilityRef.current.delete(deviceId);
              }
            }, STABLE_CONNECTION_MS);
          }
        } else {
          // Update last connected for existing device
          devicePersistenceService.touchLastConnected(deviceId, deviceName).catch(console.warn);

          // Update name if we now know the real name (not MAC/Unknown)
          const currentName = existing.name;
          const isNameStale = currentName === deviceId || currentName.includes(':');
          const hasBetterName = deviceName !== deviceId && !deviceName.includes(':');

          if (isNameStale && hasBetterName) {
            devicePersistenceService.registerDevice({
              id: deviceId,
              name: deviceName,
              sourceType: 'ble',
              enabled: true,
            }).then(() => {
              setRegisteredDevices(prev =>
                prev.map(d => d.id === deviceId ? { ...d, name: deviceName } : d)
              );
            }).catch(console.warn);
          }
        }
      }
    }
  }, [bleService.connectedDeviceIds, discoveredDevices, registeredDevices]);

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
      const existing = registeredDevices.find(d => d.id === discovered.id);
      if (existing) {
        const hasBetterName = discovered.name &&
          discovered.name !== discovered.id &&
          !discovered.name.includes(':');
        const isNameStale = existing.name === existing.id || existing.name.includes(':');

        if (hasBetterName && isNameStale) {
          devicePersistenceService.registerDevice({
            id: discovered.id,
            name: discovered.name,
            sourceType: 'ble',
            enabled: true,
          }).then(() => {
            setRegisteredDevices(prev =>
              prev.map(d => d.id === discovered.id ? { ...d, name: discovered.name } : d)
            );
          }).catch(console.warn);
        }
      }
    }
  }, [discoveredDevices, registeredDevices]);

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
      // bleService.disconnect always disables the device via enableDevice(deviceId, false)
      await bleService.disconnect(deviceId, false);
      // Update registeredDevices immediately - bleService.disconnect disables device
      setRegisteredDevices(prev =>
        prev.map(d => d.id === deviceId ? { ...d, enabled: false } : d)
      );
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
    console.log('[useDeviceManager] removeDevice:', deviceId);

    // 1. Disable device first (stops auto-reconnect in native layer)
    try {
      await bleService.enableDevice(deviceId, false);
    } catch (e) {
      console.warn('[useDeviceManager] enableDevice(false) failed:', e);
    }

    // 2. Disconnect if connected
    try {
      await bleService.disconnect(deviceId);
    } catch (e) {
      console.warn('[useDeviceManager] disconnect failed:', e);
    }

    // 3. Remove from SQLite persistence (deleteDevice)
    try {
      await devicePersistenceService.deleteDevice(deviceId);
    } catch (e) {
      console.warn('[useDeviceManager] SQLite deleteDevice failed:', e);
    }

    // 4. Remove from registered devices state (for UI)
    setRegisteredDevices(prev => prev.filter(d => d.id !== deviceId));

    // 5. Refresh native state to update UI
    await bleService.refreshDevices();

    // 6. Refresh deviceStateService to sync knownDeviceIds (for BackgroundMonitor)
    await deviceStateService.initialize();
  }, [bleService]);

  const toggleDevice = useCallback(async (deviceId: string, enabled: boolean) => {
    setBusyMap(prev => ({ ...prev, [deviceId]: true }));
    try {
      const result = await bleService.enableDevice(deviceId, enabled);
      // Update registeredDevices state immediately for correct UI display
      setRegisteredDevices(prev =>
        prev.map(d => d.id === deviceId ? { ...d, enabled } : d)
      );
      return result;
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

    // Registered devices from SQLite
    registeredDevices,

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
