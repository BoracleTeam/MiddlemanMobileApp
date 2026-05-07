/**
 * useBleConnection.ts
 *
 * Custom hook cho BLE device connection management.
 * Tách biệt hoàn toàn logic xử lý và giao diện.
 *
 * Sử dụng:
 * ```typescript
 * function DeviceCard({ deviceId }: { deviceId: string }) {
 *   const { state, toggle, isLoading, error } = useBleConnection(deviceId);
 *
 *   return (
 *     <View>
 *       <Text>{state}</Text>
 *       <Button onPress={toggle} disabled={isLoading} />
 *       {error && <Text>{error}</Text>}
 *     </View>
 *   );
 * }
 * ```
 */

import { useCallback, useEffect, useState } from 'react';
import { useBleStore, selectDevice, ConnectionState } from '@/stores/bleStore';

interface UseBleConnectionResult {
  // Connection state
  state: ConnectionState;
  isConnected: boolean;
  isConnecting: boolean;
  isDisconnected: boolean;

  // Device info
  deviceId: string;
  deviceName: string;
  lastHeartRate: number;
  lastBattery: number;
  lastSpo2: number;
  lastSeen: number;

  // Actions
  toggle: () => Promise<void>;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;

  // Loading & Error
  isLoading: boolean;
  error: string | null;
}

export function useBleConnection(deviceId: string): UseBleConnectionResult {
  const device = useBleStore(selectDevice(deviceId));
  const enableDevice = useBleStore(state => state.enableDevice);
  const disableDevice = useBleStore(state => state.disableDevice);
  const addDevice = useBleStore(state => state.addDevice);
  const removeDevice = useBleStore(state => state.removeDevice);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset error on device change
  useEffect(() => {
    setError(device?.error ?? null);
  }, [device?.error]);

  // Connection state
  const state: ConnectionState = device?.connectionState ?? 'disconnected';
  const isConnected = state === 'connected';
  const isConnecting = state === 'connecting';
  const isDisconnected = state === 'disconnected';

  // Connect
  const connect = useCallback(async () => {
    console.log('[useBleConnection] Connecting:', deviceId);
    setIsLoading(true);
    setError(null);

    try {
      await enableDevice(deviceId);
    } catch (e: any) {
      console.error('[useBleConnection] Connect failed:', e);
      setError(e.message);
    } finally {
      setIsLoading(false);
    }
  }, [deviceId, enableDevice]);

  // Disconnect
  const disconnect = useCallback(async () => {
    console.log('[useBleConnection] Disconnecting:', deviceId);
    setIsLoading(true);
    setError(null);

    try {
      await disableDevice(deviceId);
    } catch (e: any) {
      console.error('[useBleConnection] Disconnect failed:', e);
      setError(e.message);
    } finally {
      setIsLoading(false);
    }
  }, [deviceId, disableDevice]);

  // Toggle
  const toggle = useCallback(async () => {
    if (isConnected || isConnecting) {
      await disconnect();
    } else {
      await connect();
    }
  }, [isConnected, isConnecting, connect, disconnect]);

  return {
    state,
    isConnected,
    isConnecting,
    isDisconnected,

    deviceId: device?.id ?? deviceId,
    deviceName: device?.name ?? '',
    lastHeartRate: device?.lastHeartRate ?? 0,
    lastBattery: device?.lastBattery ?? 0,
    lastSpo2: device?.lastSpo2 ?? 0,
    lastSeen: device?.lastSeen ?? 0,

    toggle,
    connect,
    disconnect,

    isLoading,
    error,
  };
}
