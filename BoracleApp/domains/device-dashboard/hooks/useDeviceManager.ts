/**
 * useDeviceManager.ts
 *
 * Simple hook wrapper around DeviceManagerProvider.
 * All BLE logic is handled by Native layer.
 *
 * Maintains backward compatibility with existing UI components.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { useDeviceManagerGlobal } from '../context/DeviceManagerProvider';
import { NativeBleService } from '@/domains/ble/core/NativeBleService';
import { devicePersistenceService } from '../services/DevicePersistenceService';
import { deviceStateService } from '../services/DeviceStateService';
import type { DeviceMetricKind } from '../models';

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

  // Load registered devices from SQLite on mount
  useEffect(() => {
    devicePersistenceService.getRegisteredDevices().then(devices => {
      setRegisteredDevices(devices.map(d => ({
        id: d.id,
        name: d.name,
        lastConnectedAt: d.lastConnectedAt,
        enabled: d.enabled,
      })));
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
  // Computed: managedDevices (với 3 trạng thái)
  // ─────────────────────────────────────────────────────────────────────────────

  const managedDevices = useMemo<ManagedDevice[]>(() => {
    const devices: ManagedDevice[] = [];
    const now = Date.now();
    const seenIds = new Set<string>();

    // Native is the source of truth - only show devices that exist in native
    // Use registeredDevices for metadata (name, battery, etc)

    // 1. Connected devices from native
    for (const deviceId of bleService.connectedDeviceIds) {
      if (seenIds.has(deviceId)) continue;
      seenIds.add(deviceId);

      const reg = registeredDevices.find(d => d.id === deviceId);
      // Get metadata from scan list if available
      const scannedDevice = bleService.scanList.find(d => d.id === deviceId);
      devices.push({
        id: deviceId,
        name: reg?.name || scannedDevice?.name || deviceId,
        connectionState: 'connected',
        enabled: reg?.enabled ?? true,
        lastSeenAt: now,
        isKnown: true,
        signalStrength: scannedDevice?.rssi ?? null,
        connectedAt: reg?.lastConnectedAt ?? now,
      });
    }

    // 2. Connecting devices from native (show as connecting)
    for (const deviceId of bleService.connectingDeviceIds) {
      if (seenIds.has(deviceId)) continue;
      seenIds.add(deviceId);

      const reg = registeredDevices.find(d => d.id === deviceId);
      const scannedDevice = bleService.scanList.find(d => d.id === deviceId);
      devices.push({
        id: deviceId,
        name: reg?.name || scannedDevice?.name || deviceId,
        connectionState: 'connecting' as const,
        enabled: reg?.enabled ?? true,
        lastSeenAt: now,
        isKnown: true,
        signalStrength: scannedDevice?.rssi ?? null,
        connectedAt: reg?.lastConnectedAt ?? now,
      });
    }

    // 3. Known devices that were connected but now disconnected (show as disconnected)
    // These are devices that were previously registered
    for (const reg of registeredDevices) {
      if (seenIds.has(reg.id)) continue;

      // Show as disconnected if it's a known device that existed in native before
      const wasInNative = bleService.connectedDeviceIds.includes(reg.id) ||
                          bleService.connectingDeviceIds.includes(reg.id);
      if (wasInNative || reg.lastConnectedAt) {
        // Phân biệt: enabled=true (ngoài tầm), enabled=false (user tự tắt)
        devices.push({
          id: reg.id,
          name: reg.name || reg.id,
          connectionState: reg.enabled ? 'disconnected' as const : 'off' as const,
          enabled: reg.enabled,
          lastSeenAt: reg.lastConnectedAt ?? now,
          isKnown: true,
          connectedAt: reg.lastConnectedAt ?? undefined,
        });
      }
    }

    return devices;
  }, [bleService.connectedDeviceIds, bleService.connectingDeviceIds, bleService.scanList, registeredDevices]);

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
          devicePersistenceService.registerDevice({
            id: deviceId,
            name: deviceName,
            sourceType: 'ble',
            enabled: true,
          }).then(() => {
            setRegisteredDevices(prev => {
              if (prev.some(d => d.id === deviceId)) return prev;
              return [...prev, { id: deviceId, name: deviceName, lastConnectedAt: Date.now(), enabled: true }];
            });
          }).catch(console.warn);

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
                devicePersistenceService.touchLastConnected(deviceId).catch(console.warn);
                connectionStabilityRef.current.delete(deviceId);
              }
            }, STABLE_CONNECTION_MS);
          }
        } else {
          // Update last connected for existing device
          devicePersistenceService.touchLastConnected(deviceId).catch(console.warn);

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
  // Computed: healthPlatforms
  // ─────────────────────────────────────────────────────────────────────────────

  const healthPlatforms = useMemo(() => {
    // Simplified - Health Connect integration is optional
    return [];
  }, []);

  // ─────────────────────────────────────────────────────────────────────────────
  // Actions
  // ─────────────────────────────────────────────────────────────────────────────

  const startDutyScan = useCallback(async () => {
    setIsDutyScanning(true);
    await bleService.startScan();
  }, [bleService]);

  const stopDutyScan = useCallback(async () => {
    setIsDutyScanning(false);
    await bleService.stopScan();
  }, [bleService]);

  const connectById = useCallback(async (deviceId: string) => {
    setBusyMap(prev => ({ ...prev, [deviceId]: true }));
    setPairingDeviceId(deviceId);
    try {
      const result = await bleService.connectById(deviceId);
      return result;
    } finally {
      setBusyMap(prev => ({ ...prev, [deviceId]: false }));
      setPairingDeviceId(null);
    }
  }, [bleService]);

  const disconnectDevice = useCallback(async (deviceId: string, paused?: boolean) => {
    setBusyMap(prev => ({ ...prev, [deviceId]: true }));
    try {
      await bleService.disconnect(deviceId, paused);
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

    // 1. Disconnect first
    try {
      await bleService.disconnect(deviceId);
    } catch (e) {
      console.warn('[useDeviceManager] disconnect failed:', e);
    }

    // 2. Remove from native layer
    try {
      await bleService.removeDevice(deviceId);
    } catch (e) {
      console.warn('[useDeviceManager] native remove failed:', e);
    }

    // 3. Remove from registered devices (SQLite) for cleanup
    setRegisteredDevices(prev => prev.filter(d => d.id !== deviceId));

    // 4. Refresh native state to update UI
    await bleService.refreshDevices();

    // 5. Refresh deviceStateService to sync knownDeviceIds (for BackgroundMonitor)
    await deviceStateService.initialize();
  }, [bleService]);

  const toggleDevice = useCallback(async (deviceId: string, enabled: boolean) => {
    setBusyMap(prev => ({ ...prev, [deviceId]: true }));
    try {
      const result = await bleService.enableDevice(deviceId, enabled);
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
  // Health Connect
  // ─────────────────────────────────────────────────────────────────────────────

  const connectHealthConnect = useCallback(async () => {
    setBusyMap(prev => ({ ...prev, healthconnect: true }));
    try {
      await healthConnect.requestSync();
    } finally {
      setBusyMap(prev => ({ ...prev, healthconnect: false }));
    }
  }, [healthConnect]);

  const connectHealthKit = useCallback(async () => {
    // iOS HealthKit not implemented
  }, []);

  const disconnectHealthConnect = useCallback(async () => {
    // Health Connect doesn't have a disconnect - just stop syncing
  }, []);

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

    // Health Connect helpers (stub for compatibility)
    canConnectHealthConnect: false,
    canConnectHealthKit: false,
    healthPlatformSync: () => {},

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
