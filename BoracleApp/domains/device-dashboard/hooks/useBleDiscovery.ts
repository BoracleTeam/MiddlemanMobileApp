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
    // [TEMP DISABLED] All JS-side filters disabled for broader discovery
    // Previously filtered by: junk name, RSSI, health service UUID, name patterns
    return bleService.scanList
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
