/**
 * useBleDiscovery.ts
 * 
 * Standalone hook for BLE device discovery.
 * This hook encapsulates:
 * - Discovery modal visibility
 * - Scanned devices filtering
 * - Permission handling
 * - Start/stop scanning
 * 
 * This is separate from useDeviceManager to allow:
 * - Discovery screen to use this hook directly
 * - useDeviceManager to focus on device management
 * 
 * The hook uses BLE singleton from DeviceManagerProvider.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useDeviceManagerGlobal } from '../context/DeviceManagerProvider';
import type { DiscoveryDevice, DeviceMetricKind } from '../models';
import { UUID } from '@/domains/ble/adapters/gatt/shared';

// Health service UUIDs that we support (from Bluetooth SIG)
const HEALTH_SERVICE_UUIDS = [
  UUID.HEART_RATE,
  UUID.HEALTH_THERMOMETER,
  UUID.PULSE_OXIMETER,
  UUID.RESPIRATION_RATE,
  UUID.WEIGHT_SCALE,
  UUID.BODY_COMPOSITION,
  UUID.BLOOD_PRESSURE,
  UUID.BLOOD_GLUCOSE,
  UUID.CONTINUOUS_GLUCOSE_MONITORING,
  UUID.GENERIC_HEALTH_SENSOR,
].map(u => u.toLowerCase());

type BluetoothPromptReason = 'poweredOff' | 'unauthorized' | 'unknown';

interface BluetoothPrompt {
  visible: boolean;
  reason: BluetoothPromptReason;
}

export type UseBleDiscoveryReturn = {
  // State
  isVisible: boolean;
  isScanning: boolean;
  discoveredDevices: DiscoveryDevice[];
  permissionGuide: string | null;
  bluetoothPrompt: BluetoothPrompt;
  bleRadioState: string;
  
  // Actions
  open: () => void;
  close: () => void;
  startScan: () => void;
  stopScan: () => void;
  dismissPermissionGuide: () => void;
  dismissBluetoothPrompt: () => void;
};

const JUNK_NAMES = [
  'unknown', 'null', 'undefined', 'n/a', 'n/a.',
  'o.b.d.', 'obd', 'elm327', 'ble', 'bluetooth',
];

const isJunkName = (name: string | null | undefined): boolean => {
  if (!name) return true;
  const lower = name.toLowerCase().trim();
  return lower.length < 3 || JUNK_NAMES.includes(lower);
};

export function useBleDiscovery(): UseBleDiscoveryReturn {
  const { bleService } = useDeviceManagerGlobal();
  
  // UI state
  const [isVisible, setIsVisible] = useState(false);
  const [permissionGuide, setPermissionGuide] = useState<string | null>(null);
  const [bluetoothPrompt, setBluetoothPrompt] = useState<BluetoothPrompt>({
    visible: false,
    reason: 'unknown',
  });
  
  // Internal state
  const discoveredDevicesMap = useRef<Map<string, {
    id: string;
    name: string;
    localName?: string | null;
    rssi: number | null;
    serviceUUIDs: string[];
    lastSeenMs: number;
  }>>(new Map());
  
  // Ble radio state
  const bleRadioState = bleService.bleRadioState;
  
  // Derived state
  const isScanning = bleService.status === 'scanning';
  
  // Filter and format discovered devices
  const discoveredDevices: DiscoveryDevice[] = useMemo(() => {
    return bleService.scanList
      .filter(device => {
        const name = device.name || device.localName;

        // Filter by name (remove junk/irrelevant names)
        if (isJunkName(name)) return false;

        // Filter by RSSI (too weak = ignore)
        if (device.rssi !== null && device.rssi < -90) return false;

        // Filter by health service UUIDs - only show devices with health services
        if (device.serviceUUIDs && device.serviceUUIDs.length > 0) {
          const hasHealthService = device.serviceUUIDs.some(
            uuid => HEALTH_SERVICE_UUIDS.includes(uuid.toLowerCase())
          );
          if (!hasHealthService) return false;
        } else {
          // If no service UUIDs advertised, filter out non-health devices by name patterns
          // Allow known health device brands
          const knownHealthPatterns = [
            /heart/i, /hr/i, /pulse/i, /oximeter/i, /spo2/i,
            /blood pressure/i, /bp/i, /glucose/i, /weight/i, /scale/i,
            /thermometer/i, /temperature/i, /respiration/i, /breathe/i,
            /health/i, /medical/i, /fitness/i, /activity/i,
            /jabra/i, /polar/i, /withings/i, /omron/i, /garmin/i,
            /fitbit/i, /xiaomi/i, /huawei/i, /samsung/i, /apple watch/i,
            /band/i, /watch/i, /sense/i, /charge/i, /health mate/i,
            /elite/i, /active/i, /tempo/i, /beat/i, /rhythm/i,
            /eclipse/i, /apex/i, /ignite/i, /versa/i, /ionic/i,
            /vivosmart/i, /fenix/i, /forerunner/i, /edge/i, /venu/i,
            /mi band/i, /amazfit/i, /haylou/i, /honor/i,
            /baseus/i, /lenovo/i, /oppo/i, /vivo/i, /oneplus/i,
            /wh-1000xm/i, /wf-1000xm/i, /airpods/i, /galaxy buds/i,
            /freebuds/i, /soundcore/i, /powerbeats/i, /airpods/i,
            /echo/i, /speak/i, /buds/i, /ear/i,
          ];
          const lowerName = (name || '').toLowerCase();
          const matchesHealth = knownHealthPatterns.some(pattern => pattern.test(lowerName));
          if (!matchesHealth) return false;
        }

        return true;
      })
      .map(device => ({
        id: device.id,
        name: device.name || device.localName || 'Unknown',
        subtitle: device.name || device.localName || 'Unknown',
        rssi: device.rssi,
        metricKinds: [] as DeviceMetricKind[],
      }));
  }, [bleService.scanList]);
  
  // Handle Bluetooth state changes
  useEffect(() => {
    const state = bleService.bleRadioState;
    if (state === 'unauthorized') {
      setBluetoothPrompt({ visible: true, reason: 'unauthorized' });
    } else if (state === 'off') {
      setBluetoothPrompt({ visible: true, reason: 'poweredOff' });
    } else {
      setBluetoothPrompt({ visible: false, reason: 'unknown' });
    }
  }, [bleService.bleRadioState]);
  
  // Actions
  const open = useCallback(() => {
    setIsVisible(true);
    // Start scanning when modal opens
    bleService.startScan();
  }, [bleService]);
  
  const close = useCallback(() => {
    setIsVisible(false);
    // Stop scanning when modal closes
    bleService.stopScan();
  }, [bleService]);
  
  const startScan = useCallback(() => {
    bleService.startScan();
  }, [bleService]);
  
  const stopScan = useCallback(() => {
    bleService.stopScan();
  }, [bleService]);
  
  const dismissPermissionGuide = useCallback(() => {
    setPermissionGuide(null);
  }, []);
  
  const dismissBluetoothPrompt = useCallback(() => {
    setBluetoothPrompt({ visible: false, reason: 'unknown' });
  }, []);
  
  return {
    isVisible,
    isScanning,
    discoveredDevices,
    permissionGuide,
    bluetoothPrompt,
    bleRadioState: bleRadioState ?? 'unknown',
    open,
    close,
    startScan,
    stopScan,
    dismissPermissionGuide,
    dismissBluetoothPrompt,
  };
}
