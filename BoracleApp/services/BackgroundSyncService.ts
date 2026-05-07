/**
 * BackgroundSyncService.ts
 *
 * Service to trigger WorkManager-based background sync for data upload.
 * Uses SyncSchedulerModule (DataSyncWorker) for uploading SQLite data to server.
 *
 * Kiến trúc: "Native nắm quyền, JS chỉ hiển thị"
 *
 * DataSyncWorker sẽ:
 * 1. Đọc unsynced records từ SQLite
 * 2. Build JSON payload
 * 3. Upload lên /processing/ingest/v1
 * 4. Mark records as synced
 *
 * Usage:
 * ```typescript
 * import { backgroundSyncService } from '@/services/BackgroundSyncService';
 *
 * // Trigger immediate sync
 * await backgroundSyncService.triggerSync();
 *
 * // Get sync status
 * const status = await backgroundSyncService.getStatus();
 *
 * // Schedule periodic sync
 * await backgroundSyncService.scheduleSync(apiUrl, token, userId);
 * ```
 */

import { NativeModules, Platform, AppState, NativeEventEmitter } from 'react-native';

export type SyncServiceStatus = {
  isScheduled: boolean;
  state: string;
  hasCredentials: boolean;
};

export type SyncState = 'idle' | 'syncing' | 'synced' | 'error';

export interface SyncStateEvent {
  isScheduled: boolean;
  state: SyncState;
  lastSyncTime: number;
  recordsSynced: number;
}

// Native Module Interface
interface SyncSchedulerModuleNative {
  schedulePeriodicSync(apiBaseUrl: string, authToken: string, userId: string): Promise<boolean>;
  cancelPeriodicSync(): Promise<boolean>;
  triggerImmediateSync(apiBaseUrl: string, authToken: string, userId: string): Promise<boolean>;
  getStatus(): Promise<{ isScheduled: boolean; state: string }>;
}

const SyncSchedulerModuleNative = NativeModules.SyncSchedulerModule as SyncSchedulerModuleNative | undefined;
const isAndroid = Platform.OS === 'android';

// Event emitter
let eventEmitter: NativeEventEmitter | null = null;
const stateChangeListeners = new Set<(event: SyncStateEvent) => void>();

function getEventEmitter(): NativeEventEmitter | null {
  if (isAndroid && SyncSchedulerModuleNative) {
    if (!eventEmitter) {
      eventEmitter = new NativeEventEmitter(SyncSchedulerModuleNative as any);
    }
    return eventEmitter;
  }
  return null;
}

// Setup listener
function setupEventListener() {
  const emitter = getEventEmitter();
  if (emitter) {
    emitter.addListener('onSyncStateChanged', (event: any) => {
      const stateEvent: SyncStateEvent = {
        isScheduled: event.isScheduled ?? false,
        state: event.state ?? 'idle',
        lastSyncTime: event.lastSyncTime ?? 0,
        recordsSynced: event.recordsSynced ?? 0,
      };
      stateChangeListeners.forEach(cb => cb(stateEvent));
    });
  }
}

setupEventListener();

class BackgroundSyncService {
  private apiBaseUrl: string = '';
  private authToken: string = '';
  private userId: string = '';

  /**
   * Configure sync with API credentials.
   * Call this after user login.
   */
  configure(apiBaseUrl: string, authToken: string, userId: string): void {
    this.apiBaseUrl = apiBaseUrl;
    this.authToken = authToken;
    this.userId = userId;
  }

  /**
   * Schedule periodic sync via WorkManager.
   * Sync sẽ chạy mỗi 15 phút.
   */
  async scheduleSync(): Promise<boolean> {
    if (!isAndroid || !SyncSchedulerModuleNative) {
      console.warn('[BackgroundSyncService] scheduleSync: not available');
      return false;
    }

    if (!this.apiBaseUrl || !this.authToken || !this.userId) {
      console.warn('[BackgroundSyncService] scheduleSync: credentials not configured');
      return false;
    }

    try {
      const result = await SyncSchedulerModuleNative.schedulePeriodicSync(
        this.apiBaseUrl,
        this.authToken,
        this.userId
      );
      console.log('[BackgroundSyncService] Sync scheduled:', result);
      return result;
    } catch (error) {
      console.error('[BackgroundSyncService] scheduleSync failed:', error);
      return false;
    }
  }

  /**
   * Cancel periodic sync.
   * Call on logout.
   */
  async cancelSync(): Promise<boolean> {
    if (!isAndroid || !SyncSchedulerModuleNative) return false;

    try {
      return await SyncSchedulerModuleNative.cancelPeriodicSync();
    } catch (error) {
      console.error('[BackgroundSyncService] cancelSync failed:', error);
      return false;
    }
  }

  /**
   * Trigger immediate sync (one-time).
   */
  async triggerSync(): Promise<boolean> {
    if (!isAndroid || !SyncSchedulerModuleNative) return false;

    if (!this.apiBaseUrl || !this.authToken || !this.userId) {
      console.warn('[BackgroundSyncService] triggerSync: credentials not configured');
      return false;
    }

    try {
      const result = await SyncSchedulerModuleNative.triggerImmediateSync(
        this.apiBaseUrl,
        this.authToken,
        this.userId
      );
      console.log('[BackgroundSyncService] Immediate sync triggered:', result);
      return result;
    } catch (error) {
      console.error('[BackgroundSyncService] triggerSync failed:', error);
      return false;
    }
  }

  /**
   * Get current sync status from WorkManager.
   */
  async getStatus(): Promise<SyncServiceStatus | null> {
    if (!isAndroid || !SyncSchedulerModuleNative) return null;

    try {
      const result = await SyncSchedulerModuleNative.getStatus();
      return {
        isScheduled: result.isScheduled ?? false,
        state: result.state ?? 'idle',
        hasCredentials: !!(this.apiBaseUrl && this.authToken && this.userId),
      };
    } catch (error) {
      console.error('[BackgroundSyncService] getStatus failed:', error);
      return null;
    }
  }
}

export const backgroundSyncService = new BackgroundSyncService();

// ─── Event Subscriptions ──────────────────────────────────────────────────────

/**
 * Subscribe to sync state changes.
 * Native broadcast khi sync xong hoặc có lỗi.
 */
export function onSyncStateChanged(
  callback: (event: SyncStateEvent) => void
): () => void {
  stateChangeListeners.add(callback);

  return () => {
    stateChangeListeners.delete(callback);
  };
}

/**
 * Hook: Auto-sync state when app resumes.
 */
export function useSyncState(
  onStateChange: (event: SyncStateEvent) => void
): () => void {
  const unsubscribe = onSyncStateChanged(onStateChange);

  const subscription = AppState.addEventListener('change', async (state) => {
    if (state === 'active') {
      const status = await backgroundSyncService.getStatus();
      if (status) {
        onStateChange({
          isScheduled: status.isScheduled,
          state: status.state as SyncState,
          lastSyncTime: Date.now(),
          recordsSynced: 0,
        });
      }
    }
  });

  return () => {
    unsubscribe();
    subscription.remove();
  };
}
