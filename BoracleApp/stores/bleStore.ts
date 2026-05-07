/**
 * bleStore.ts
 *
 * Zustand store cho BLE state management.
 * Kiến trúc: "Native nắm quyền, JS chỉ hiển thị"
 *
 * Store này làm "tram trung chuyển dữ liệu" giữa:
 * - Native BLE Service (Foreground Service - giữ kết nối)
 * - JS UI Components (chỉ hiển thị)
 *
 * Luồng dữ liệu:
 * 1. App resume → syncWithNative() → lấy state từ Native
 * 2. Native broadcast event → onBleStateChanged → update store
 * 3. UI đọc state từ store (không cần listener trực tiếp)
 */

import { create } from 'zustand';
import { AppState, AppStateStatus } from 'react-native';
import { NativeBleService, BleDevice, onBleStateChanged } from '@/domains/ble/core/NativeBleService';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface BleDeviceState extends BleDevice {
  connectionState: ConnectionState;
  error?: string;
  retryCount: number;
}

interface BleStoreState {
  // Devices
  devices: Map<string, BleDeviceState>;

  // Service state
  isServiceRunning: boolean;
  isScanning: boolean;

  // Bluetooth hardware state
  bluetoothState: 'unavailable' | 'disabled' | 'enabled';
  hasPermissions: boolean;

  // Last sync
  lastSyncTimestamp: number;

  // Loading states
  isInitializing: boolean;
  isSyncing: boolean;

  // Error
  error: string | null;
}

interface BleStoreActions {
  // Sync với Native
  syncWithNative: () => Promise<void>;
  initialize: () => Promise<void>;
  cleanup: () => void;

  // Device management
  addDevice: (id: string, name: string) => Promise<void>;
  removeDevice: (id: string) => Promise<void>;
  enableDevice: (id: string) => Promise<void>;
  disableDevice: (id: string) => Promise<void>;

  // Service control
  startService: () => Promise<void>;
  stopService: () => Promise<void>;

  // Internal
  _updateDevice: (device: BleDevice) => void;
  _updateDevices: (devices: BleDevice[]) => void;
  _setBluetoothState: (state: 'unavailable' | 'disabled' | 'enabled') => void;
  _setPermissions: (has: boolean) => void;
  _setError: (error: string | null) => void;
  _setSyncing: (syncing: boolean) => void;
}

type BleStore = BleStoreState & BleStoreActions;

export const useBleStore = create<BleStore>((set, get) => {
  let appStateSubscription: ReturnType<typeof AppState.addEventListener> | null = null;
  let nativeUnsubscribe: (() => void) | null = null;

  return {
    // Initial state
    devices: new Map(),
    isServiceRunning: false,
    isScanning: false,
    bluetoothState: 'unavailable',
    hasPermissions: false,
    lastSyncTimestamp: 0,
    isInitializing: false,
    isSyncing: false,
    error: null,

    // ─── Initialize ─────────────────────────────────────────────────────────────
    async initialize() {
      console.log('[BleStore] Initializing...');
      set({ isInitializing: true, error: null });

      try {
        // Check permissions
        const perms = await NativeBleService.checkPermissions();
        get()._setPermissions(perms.hasPermissions);
        get()._setBluetoothState(perms.bluetoothEnabled ? 'enabled' : 'disabled');

        if (!perms.hasPermissions) {
          set({ isInitializing: false });
          return;
        }

        // Sync state from Native
        await get().syncWithNative();

        // Check service running
        const running = await NativeBleService.isServiceRunning();
        set({ isServiceRunning: running });

        // Subscribe to native events
        nativeUnsubscribe = onBleStateChanged((devices) => {
          console.log('[BleStore] Native event received:', devices.length, 'devices');
          get()._updateDevices(devices);
        });

        // Subscribe to app state changes (sync on resume)
        appStateSubscription = AppState.addEventListener('change', (state: AppStateStatus) => {
          if (state === 'active') {
            console.log('[BleStore] App resumed, syncing with native...');
            get().syncWithNative();
          }
        });

        set({ isInitializing: false });
        console.log('[BleStore] Initialized successfully');
      } catch (error: any) {
        console.error('[BleStore] Initialize failed:', error);
        set({ error: error.message, isInitializing: false });
      }
    },

    cleanup() {
      console.log('[BleStore] Cleaning up...');

      if (nativeUnsubscribe) {
        nativeUnsubscribe();
        nativeUnsubscribe = null;
      }

      if (appStateSubscription) {
        appStateSubscription.remove();
        appStateSubscription = null;
      }

      set({
        devices: new Map(),
        isServiceRunning: false,
        isScanning: false,
        lastSyncTimestamp: 0,
      });
    },

    // ─── Sync với Native ───────────────────────────────────────────────────────
    async syncWithNative() {
      const state = get();
      if (state.isSyncing) return;

      set({ isSyncing: true, error: null });

      try {
        // Get current state from Native
        const devices = await NativeBleService.getCurrentState();
        console.log('[BleStore] Synced', devices.length, 'devices from Native');

        // Update store
        const deviceMap = new Map<string, BleDeviceState>();
        devices.forEach(device => {
          const existing = state.devices.get(device.id);
          deviceMap.set(device.id, {
            ...device,
            connectionState: device.isConnecting
              ? 'connecting'
              : device.isConnected
                ? 'connected'
                : 'disconnected',
            error: existing?.error,
            retryCount: existing?.retryCount ?? 0,
          });
        });

        set({
          devices: deviceMap,
          lastSyncTimestamp: Date.now(),
          isSyncing: false,
        });
      } catch (error: any) {
        console.error('[BleStore] Sync failed:', error);
        set({ error: error.message, isSyncing: false });
      }
    },

    // ─── Device Management ─────────────────────────────────────────────────────
    async addDevice(id: string, name: string) {
      console.log('[BleStore] Adding device:', id);
      try {
        await NativeBleService.addDevice(id, name);
        // State will be updated via native event
      } catch (error: any) {
        console.error('[BleStore] Add device failed:', error);
        set({ error: error.message });
      }
    },

    async removeDevice(id: string) {
      console.log('[BleStore] Removing device:', id);
      try {
        await NativeBleService.removeDevice(id);
        // Remove from local state
        set(state => {
          const devices = new Map(state.devices);
          devices.delete(id);
          return { devices };
        });
      } catch (error: any) {
        console.error('[BleStore] Remove device failed:', error);
        set({ error: error.message });
      }
    },

    async enableDevice(id: string) {
      console.log('[BleStore] Enabling device:', id);
      try {
        await NativeBleService.enableDevice(id);
      } catch (error: any) {
        console.error('[BleStore] Enable device failed:', error);
        set({ error: error.message });
      }
    },

    async disableDevice(id: string) {
      console.log('[BleStore] Disabling device:', id);
      try {
        await NativeBleService.disableDevice(id);
      } catch (error: any) {
        console.error('[BleStore] Disable device failed:', error);
        set({ error: error.message });
      }
    },

    // ─── Service Control ───────────────────────────────────────────────────────
    async startService() {
      console.log('[BleStore] Starting service...');
      try {
        await NativeBleService.startService();
        set({ isServiceRunning: true });
        await get().syncWithNative();
      } catch (error: any) {
        console.error('[BleStore] Start service failed:', error);
        set({ error: error.message });
      }
    },

    async stopService() {
      console.log('[BleStore] Stopping service...');
      try {
        await NativeBleService.stopService();
        set({ isServiceRunning: false });
      } catch (error: any) {
        console.error('[BleStore] Stop service failed:', error);
        set({ error: error.message });
      }
    },

    // ─── Internal Actions ───────────────────────────────────────────────────────
    _updateDevice(device: BleDevice) {
      set(state => {
        const devices = new Map(state.devices);
        const existing = devices.get(device.id);
        devices.set(device.id, {
          ...device,
          connectionState: device.isConnecting
            ? 'connecting'
            : device.isConnected
              ? 'connected'
              : 'disconnected',
          error: existing?.error,
          retryCount: existing?.retryCount ?? 0,
        });
        return { devices };
      });
    },

    _updateDevices(devices: BleDevice[]) {
      set(state => {
        const deviceMap = new Map<string, BleDeviceState>();
        devices.forEach(device => {
          const existing = state.devices.get(device.id);
          deviceMap.set(device.id, {
            ...device,
            connectionState: device.isConnecting
              ? 'connecting'
              : device.isConnected
                ? 'connected'
                : 'disconnected',
            error: existing?.error,
            retryCount: existing?.retryCount ?? 0,
          });
        });
        return { devices: deviceMap, lastSyncTimestamp: Date.now() };
      });
    },

    _setBluetoothState(state: 'unavailable' | 'disabled' | 'enabled') {
      set({ bluetoothState: state });
    },

    _setPermissions(has: boolean) {
      set({ hasPermissions: has });
    },

    _setError(error: string | null) {
      set({ error });
    },

    _setSyncing(syncing: boolean) {
      set({ isSyncing: syncing });
    },
  };
});

// ─── Selectors ────────────────────────────────────────────────────────────────

export const selectDevices = (state: BleStore) => Array.from(state.devices.values());
export const selectDevice = (id: string) => (state: BleStore) => state.devices.get(id);
export const selectConnectedDevices = (state: BleStore) =>
  Array.from(state.devices.values()).filter(d => d.connectionState === 'connected');
export const selectIsAnyConnected = (state: BleStore) =>
  Array.from(state.devices.values()).some(d => d.connectionState === 'connected');
export const selectIsServiceRunning = (state: BleStore) => state.isServiceRunning;
export const selectBluetoothState = (state: BleStore) => state.bluetoothState;
export const selectHasPermissions = (state: BleStore) => state.hasPermissions;
export const selectLastSyncTimestamp = (state: BleStore) => state.lastSyncTimestamp;
export const selectIsInitializing = (state: BleStore) => state.isInitializing;
export const selectError = (state: BleStore) => state.error;
