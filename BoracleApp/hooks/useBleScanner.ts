/**
 * useBleScanner.ts
 *
 * Custom hook cho BLE discovery/scanning management.
 * Tự động dừng scan sau timeout để bảo vệ Pin.
 *
 * Sử dụng:
 * ```typescript
 * function ScanScreen() {
 *   const { isScanning, discoveredDevices, startScan, stopScan } = useBleScanner();
 *
 *   return (
 *     <View>
 *       <Button onPress={startScan} disabled={isScanning} />
 *       <Button onPress={stopScan} />
 *       {discoveredDevices.map(d => (
 *         <DeviceItem key={d.id} device={d} />
 *       ))}
 *     </View>
 *   );
 * }
 * ```
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { NativeModules, Platform } from 'react-native';

export interface DiscoveredDevice {
  id: string;
  name: string;
  rssi: number;
  lastSeen: number;
}

interface UseBleScannerOptions {
  /** Auto-stop timeout in ms (default: 30 seconds) */
  autoStopTimeoutMs?: number;
  /** Filter by RSSI (devices with lower RSSI will be ignored) */
  minRssi?: number;
  /** Maximum devices to discover */
  maxDevices?: number;
}

interface UseBleScannerResult {
  // State
  isScanning: boolean;
  discoveredDevices: DiscoveredDevice[];

  // Actions
  startScan: () => void;
  stopScan: () => void;
  clearDevices: () => void;

  // Manual discovery (using NativeBleService)
  startDiscovery: () => Promise<void>;
  stopDiscovery: () => Promise<void>;
}

const isAndroid = Platform.OS === 'android';

// Android-specific scanner
interface BleServiceModuleNative {
  startScan(): Promise<boolean>;
  stopScan(): Promise<boolean>;
  startDiscovery?(): Promise<boolean>;
  stopDiscovery?(): Promise<boolean>;
}

const BleServiceModule = NativeModules.BleServiceModule as BleServiceModuleNative | undefined;

export function useBleScanner(options: UseBleScannerOptions = {}): UseBleScannerResult {
  const {
    autoStopTimeoutMs = 30 * 1000, // 30 seconds
    minRssi = -100, // Default RSSI threshold
    maxDevices = 20,
  } = options;

  const [isScanning, setIsScanning] = useState(false);
  const [discoveredDevices, setDiscoveredDevices] = useState<DiscoveredDevice[]>([]);

  // Timeout ref
  const timeoutRef = useRef<number | null>(null);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  // Auto-stop scan after timeout
  const startScanTimeout = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    timeoutRef.current = setTimeout(() => {
      console.log('[useBleScanner] Auto-stopping scan due to timeout');
      stopScan();
    }, autoStopTimeoutMs) as unknown as number;
  }, [autoStopTimeoutMs]);

  // Start native scan
  const startScan = useCallback(() => {
    if (!isAndroid || !BleServiceModule) {
      console.warn('[useBleScanner] Scanner not available on this platform');
      return;
    }

    console.log('[useBleScanner] Starting scan...');
    setIsScanning(true);
    startScanTimeout();

    BleServiceModule.startScan()
      .then(() => {
        console.log('[useBleScanner] Scan started');
      })
      .catch((err) => {
        console.error('[useBleScanner] Start scan failed:', err);
        setIsScanning(false);
      });
  }, [startScanTimeout]);

  // Stop native scan
  const stopScan = useCallback(() => {
    if (!isAndroid || !BleServiceModule) return;

    console.log('[useBleScanner] Stopping scan...');

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    setIsScanning(false);

    BleServiceModule.stopScan()
      .then(() => {
        console.log('[useBleScanner] Scan stopped');
      })
      .catch((err) => {
        console.error('[useBleScanner] Stop scan failed:', err);
      });
  }, []);

  // Clear discovered devices
  const clearDevices = useCallback(() => {
    setDiscoveredDevices([]);
  }, []);

  // Start discovery (alias for compatibility)
  const startDiscovery = useCallback(async () => {
    if (!isAndroid || !BleServiceModule?.startDiscovery) {
      console.warn('[useBleScanner] Discovery not available');
      return;
    }

    console.log('[useBleScanner] Starting discovery...');
    setIsScanning(true);
    startScanTimeout();

    try {
      await BleServiceModule.startDiscovery!();
      console.log('[useBleScanner] Discovery started');
    } catch (err) {
      console.error('[useBleScanner] Start discovery failed:', err);
      setIsScanning(false);
    }
  }, [startScanTimeout]);

  // Stop discovery (alias for compatibility)
  const stopDiscovery = useCallback(async () => {
    if (!isAndroid || !BleServiceModule?.stopDiscovery) return;

    console.log('[useBleScanner] Stopping discovery...');

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    setIsScanning(false);

    try {
      await BleServiceModule.stopDiscovery!();
      console.log('[useBleScanner] Discovery stopped');
    } catch (err) {
      console.error('[useBleScanner] Stop discovery failed:', err);
    }
  }, []);

  return {
    isScanning,
    discoveredDevices,
    startScan,
    stopScan,
    clearDevices,
    startDiscovery,
    stopDiscovery,
  };
}

// ─── Hook for device pairing/adding ───────────────────────────────────────────

interface UseBlePairingOptions {
  /** Timeout for connection attempt in ms */
  connectionTimeoutMs?: number;
  /** Auto-retry on failure */
  autoRetry?: boolean;
  /** Max retry attempts */
  maxRetries?: number;
}

interface UseBlePairingResult {
  // State
  isPairing: boolean;
  pairingState: 'idle' | 'scanning' | 'connecting' | 'connected' | 'failed';
  error: string | null;

  // Actions
  pairWithDevice: (deviceId: string, deviceName: string) => Promise<boolean>;
  cancelPairing: () => void;
}

// Mock pairing flow (actual implementation depends on your Native module)
export function useBlePairing(options: UseBlePairingOptions = {}): UseBlePairingResult {
  const {
    connectionTimeoutMs = 10 * 1000, // 10 seconds
    autoRetry = false,
    maxRetries = 3,
  } = options;

  const [isPairing, setIsPairing] = useState(false);
  const [pairingState, setPairingState] = useState<
    'idle' | 'scanning' | 'connecting' | 'connected' | 'failed'
  >('idle');
  const [error, setError] = useState<string | null>(null);

  const retryCountRef = useRef(0);
  const timeoutRef = useRef<number | null>(null);

  // Cleanup
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  // Pair with device
  const pairWithDevice = useCallback(
    async (deviceId: string, deviceName: string): Promise<boolean> => {
      console.log('[useBlePairing] Pairing with:', deviceId);
      setIsPairing(true);
      setPairingState('connecting');
      setError(null);

      try {
        // This would call into the store or native module
        const { useBleStore } = await import('@/stores/bleStore');

        await useBleStore.getState().addDevice(deviceId, deviceName);
        await useBleStore.getState().enableDevice(deviceId);

        setPairingState('connected');
        setIsPairing(false);
        retryCountRef.current = 0;

        return true;
      } catch (err: any) {
        console.error('[useBlePairing] Pairing failed:', err);
        setError(err.message);
        setPairingState('failed');
        setIsPairing(false);

        // Auto-retry if enabled
        if (autoRetry && retryCountRef.current < maxRetries) {
          retryCountRef.current++;
          console.log('[useBlePairing] Retrying...', retryCountRef.current, '/', maxRetries);

          timeoutRef.current = setTimeout(() => {
            pairWithDevice(deviceId, deviceName);
          }, 5000) as unknown as number;
        }

        return false;
      }
    },
    [autoRetry, maxRetries]
  );

  // Cancel pairing
  const cancelPairing = useCallback(() => {
    console.log('[useBlePairing] Cancelling pairing...');

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    setIsPairing(false);
    setPairingState('idle');
    setError(null);
  }, []);

  return {
    isPairing,
    pairingState,
    error,
    pairWithDevice,
    cancelPairing,
  };
}
