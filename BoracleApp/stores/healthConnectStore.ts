/**
 * healthConnectStore.ts
 *
 * Zustand store cho Health Connect state management.
 * Kiến trúc: "Native nắm quyền, JS chỉ hiển thị"
 *
 * Store này làm "trạm trung chuyển dữ liệu" giữa:
 * - Native HealthConnectSyncWorker (WorkManager - sync định kỳ)
 * - JS UI Components (chỉ hiển thị)
 *
 * Luồng dữ liệu:
 * 1. App resume → syncWithNative() → lấy state từ Native
 * 2. Native broadcast event → onHealthConnectStateChanged → update store
 * 3. UI đọc state từ store (không cần listener trực tiếp)
 */

import { create } from 'zustand';
import { AppState, AppStateStatus, Platform } from 'react-native';
import {
  getHealthConnectState,
  getHealthConnectSetupStatus,
  onHealthConnectStateChanged,
  HealthConnectState,
} from '@/domains/healthconnect/core/HealthConnectBridge';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'permission_required';

export interface HealthConnectStoreState {
  // Availability
  isAvailable: boolean;
  hasPermissions: boolean;
  isInstalled: boolean;
  needsUpdate: boolean;

  // Sync state
  isEnabled: boolean;
  syncStatus: SyncStatus;
  lastSyncTime: number;
  recordsToday: number;

  // Loading states
  isInitializing: boolean;
  isSyncing: boolean;

  // Error
  error: string | null;
}

interface HealthConnectStoreActions {
  // Sync với Native
  syncWithNative: () => Promise<void>;
  initialize: () => Promise<void>;
  cleanup: () => void;

  // Sync control
  startSync: () => Promise<void>;
  stopSync: () => Promise<void>;
  triggerImmediateSync: () => Promise<void>;

  // Internal
  _updateState: (state: Partial<HealthConnectStoreState>) => void;
  _setError: (error: string | null) => void;
}

type HealthConnectStore = HealthConnectStoreState & HealthConnectStoreActions;

const MIN_FOREGROUND_READ_INTERVAL_MS = 30 * 60 * 1000; // 30 phút

export const useHealthConnectStore = create<HealthConnectStore>((set, get) => {
  let appStateSubscription: ReturnType<typeof AppState.addEventListener> | null = null;
  let nativeUnsubscribe: (() => void) | null = null;
  let lastForegroundRead = 0;

  return {
    // Initial state
    isAvailable: false,
    hasPermissions: false,
    isInstalled: false,
    needsUpdate: false,
    isEnabled: false,
    syncStatus: 'idle',
    lastSyncTime: 0,
    recordsToday: 0,
    isInitializing: false,
    isSyncing: false,
    error: null,

    // ─── Initialize ─────────────────────────────────────────────────────────────
    async initialize() {
      console.log('[HealthConnectStore] Initializing...');
      set({ isInitializing: true, error: null });

      try {
        // Check availability
        const status = await getHealthConnectSetupStatus();

        set({
          isAvailable: status.available,
          hasPermissions: status.hasPermissions,
          isInstalled: status.available,
          needsUpdate: !status.available,
          isEnabled: status.isEnabled,
          syncStatus: status.state as SyncStatus,
          lastSyncTime: status.lastSyncTime,
        });

        if (!status.available) {
          set({ isInitializing: false });
          return;
        }

        // Sync state from Native
        await get().syncWithNative();

        // Subscribe to native events
        nativeUnsubscribe = onHealthConnectStateChanged((state) => {
          console.log('[HealthConnectStore] Native event received:', state);
          get()._updateState({
            isEnabled: state.isEnabled,
            syncStatus: state.state as SyncStatus,
            lastSyncTime: state.lastSyncTime,
            recordsToday: state.recordsToday,
          });
        });

        // Subscribe to app state changes (sync on resume)
        appStateSubscription = AppState.addEventListener('change', (state: AppStateStatus) => {
          if (state === 'active') {
            console.log('[HealthConnectStore] App resumed, syncing with native...');
            get().syncWithNative();

            // Đọc dữ liệu mới từ HC mỗi khi app vào foreground (tối đa 1 lần/30 phút)
            const now = Date.now();
            const { hasPermissions, isAvailable } = get();
            if (
              Platform.OS === 'android' &&
              isAvailable &&
              hasPermissions &&
              now - lastForegroundRead > MIN_FOREGROUND_READ_INTERVAL_MS
            ) {
              lastForegroundRead = now;
              import('@/domains/healthconnect/native/HCSyncBridge').then(({ HCSyncBridge }) => {
                HCSyncBridge.readAndStore(false).catch((e: Error) =>
                  console.warn('[HealthConnectStore] Foreground HC read failed:', e)
                );
              });
            }
          }
        });

        set({ isInitializing: false });
        console.log('[HealthConnectStore] Initialized successfully');
      } catch (error: any) {
        console.error('[HealthConnectStore] Initialize failed:', error);
        set({ error: error.message, isInitializing: false });
      }
    },

    cleanup() {
      console.log('[HealthConnectStore] Cleaning up...');

      if (nativeUnsubscribe) {
        nativeUnsubscribe();
        nativeUnsubscribe = null;
      }

      if (appStateSubscription) {
        appStateSubscription.remove();
        appStateSubscription = null;
      }
    },

    // ─── Sync với Native ───────────────────────────────────────────────────────
    async syncWithNative() {
      const state = get();
      if (state.isSyncing) return;

      set({ isSyncing: true, error: null });

      try {
        // Get current state from Native
        const hcState = await getHealthConnectState();

        if (hcState) {
          console.log('[HealthConnectStore] Synced state from Native:', hcState);
          set({
            isEnabled: hcState.isEnabled,
            syncStatus: hcState.state as SyncStatus,
            lastSyncTime: hcState.lastSyncTime,
            recordsToday: hcState.recordsToday,
            isSyncing: false,
          });
        } else {
          set({ isSyncing: false });
        }
      } catch (error: any) {
        console.error('[HealthConnectStore] Sync failed:', error);
        set({ error: error.message, isSyncing: false });
      }
    },

    // ─── Sync Control ───────────────────────────────────────────────────────────
    async startSync() {
      console.log('[HealthConnectStore] Starting sync...');

      if (!get().hasPermissions) {
        set({ error: 'Permissions not granted' });
        return;
      }

      try {
        const {
          startHealthConnectSync,
        } = await import('@/domains/healthconnect/core/HealthConnectBridge');

        await startHealthConnectSync();
        set({ isEnabled: true, syncStatus: 'idle' });
        await get().syncWithNative();
      } catch (error: any) {
        console.error('[HealthConnectStore] Start sync failed:', error);
        set({ error: error.message });
      }
    },

    async stopSync() {
      console.log('[HealthConnectStore] Stopping sync...');
      try {
        const {
          stopHealthConnectSync,
        } = await import('@/domains/healthconnect/core/HealthConnectBridge');

        await stopHealthConnectSync();
        set({ isEnabled: false, syncStatus: 'idle' });
      } catch (error: any) {
        console.error('[HealthConnectStore] Stop sync failed:', error);
        set({ error: error.message });
      }
    },

    async triggerImmediateSync() {
      console.log('[HealthConnectStore] Triggering immediate sync...');
      try {
        const {
          triggerImmediateSync,
        } = await import('@/domains/healthconnect/core/HealthConnectBridge');

        set({ syncStatus: 'syncing' });
        await triggerImmediateSync();
      } catch (error: any) {
        console.error('[HealthConnectStore] Trigger sync failed:', error);
        set({ error: error.message, syncStatus: 'error' });
      }
    },

    // ─── Internal Actions ───────────────────────────────────────────────────────
    _updateState(partial: Partial<HealthConnectStoreState>) {
      set(partial);
    },

    _setError(error: string | null) {
      set({ error });
    },
  };
});

// ─── Selectors ────────────────────────────────────────────────────────────────

export const selectIsAvailable = (state: HealthConnectStore) => state.isAvailable;
export const selectHasPermissions = (state: HealthConnectStore) => state.hasPermissions;
export const selectIsEnabled = (state: HealthConnectStore) => state.isEnabled;
export const selectSyncStatus = (state: HealthConnectStore) => state.syncStatus;
export const selectLastSyncTime = (state: HealthConnectStore) => state.lastSyncTime;
export const selectRecordsToday = (state: HealthConnectStore) => state.recordsToday;
export const selectIsInitializing = (state: HealthConnectStore) => state.isInitializing;
export const selectIsSyncing = (state: HealthConnectStore) => state.isSyncing;
export const selectError = (state: HealthConnectStore) => state.error;
export const selectNeedsUpdate = (state: HealthConnectStore) => state.needsUpdate;

// Computed selectors
export const selectCanStartSync = (state: HealthConnectStore) =>
  state.isAvailable && state.hasPermissions && !state.isEnabled;
export const selectSyncStatusText = (state: HealthConnectStore) => {
  switch (state.syncStatus) {
    case 'idle':
      return 'Ready';
    case 'syncing':
      return 'Syncing...';
    case 'synced':
      return 'Synced';
    case 'error':
      return 'Error';
    case 'permission_required':
      return 'Permission Required';
    default:
      return 'Unknown';
  }
};
