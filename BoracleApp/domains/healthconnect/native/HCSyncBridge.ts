/**
 * HCSyncBridge.ts
 * 
 * TypeScript wrapper cho HCSyncModule native
 * 
 * CHỈ đọc Health Connect và lưu vào Room SQLite.
 * Việc sync lên BE sẽ do BackgroundSyncWorker native làm định kỳ.
 * 
 * Usage:
 * import { HCSyncBridge } from '@/domains/healthconnect/native/HCSyncBridge';
 * 
 * // Check availability
 * const isAvailable = await HCSyncBridge.isAvailable();
 * 
 * // Request permissions
 * await HCSyncBridge.requestPermissions();
 * 
 * // Read HC → Room (không sync BE)
 * const result = await HCSyncBridge.readAndStore();
 */

import { NativeEventEmitter, Platform } from 'react-native';
import { getNativeModule } from '@/services/NativeModuleBridge';

const HCSyncModule = getNativeModule('HCSyncModule');

// Event emitter
let eventEmitter: NativeEventEmitter | null = null;

function getEventEmitter(): NativeEventEmitter | null {
  if (Platform.OS !== 'android' || !HCSyncModule) {
    return null;
  }

  if (!eventEmitter && (HCSyncModule as any).addListener) {
    eventEmitter = new NativeEventEmitter(HCSyncModule);
  }

  return eventEmitter;
}

// ─── Types ───────────────────────────────────────────────────────────────────

export type ReadResult = {
  recordCount: number;
  error?: string;
};

export type ReadProgressEvent = {
  stage: string; // 'reading' | 'storing'
  current?: number;
  total?: number;
};

export type ReadCompleteEvent = {
  recordCount: number;
  timestamp: number;
};

export type ReadErrorEvent = {
  error: string;
};

export type SyncInfo = {
  pendingCount: number;
  totalCount: number;
  lastReadTime: number;
  isAvailable: boolean;
  isInstalled: boolean;
};

// ─── HCSyncBridge ─────────────────────────────────────────────────────────────

export const HCSyncBridge = {
  /**
   * Kiểm tra Health Connect SDK có available không
   */
  async isAvailable(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await HCSyncModule.isAvailable();
    } catch {
      return false;
    }
  },

  /**
   * Kiểm tra Health Connect app đã installed chưa
   */
  async isInstalled(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await HCSyncModule.isInstalled();
    } catch {
      return false;
    }
  },

  /**
   * Kiểm tra đã grant permissions chưa
   */
  async hasPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await HCSyncModule.hasPermissions();
    } catch {
      return false;
    }
  },

  /**
   * Request permissions - mở Health Connect app để user grant
   */
  async requestPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await HCSyncModule.requestPermissions();
    } catch (e) {
      console.error('[HCSyncBridge] Request permissions failed', e);
      return false;
    }
  },

  /**
   * Read & Store: Đọc HC → Room → Notification
   * @param forceRefresh If true, ignores lastReadTime and fetches all data from 7 days ago
   */
  async readAndStore(forceRefresh: boolean = false): Promise<ReadResult> {
    if (Platform.OS !== 'android') {
      return { recordCount: 0, error: 'NOT_ANDROID' };
    }

    try {
      console.log(`[HCSyncBridge] readAndStore called, forceRefresh=${forceRefresh}`);

      // Always use readAndStoreWithForce if available (our new method)
      if (typeof (HCSyncModule as any).readAndStoreWithForce === 'function') {
        console.log('[HCSyncBridge] Using readAndStoreWithForce');
        const result = await (HCSyncModule as any).readAndStoreWithForce(forceRefresh);
        console.log('[HCSyncBridge] Result:', result);
        return {
          recordCount: result.recordCount ?? 0,
          error: result.error,
        };
      }

      // Fallback: use readAndStore with boolean parameter
      if (typeof (HCSyncModule as any).readAndStore === 'function') {
        console.log('[HCSyncBridge] Using readAndStore with boolean');
        const result = await (HCSyncModule as any).readAndStore(forceRefresh);
        console.log('[HCSyncBridge] Result:', result);
        return {
          recordCount: result.recordCount ?? 0,
          error: result.error,
        };
      }

      // Fallback: use the no-args version
      console.log('[HCSyncBridge] Using readAndStoreNoArgs (fallback)');
      const result = await HCSyncModule.readAndStoreNoArgs();
      console.log('[HCSyncBridge] Result:', result);
      return {
        recordCount: result.recordCount ?? 0,
        error: result.error,
      };
    } catch (e) {
      console.error('[HCSyncBridge] Read failed', e);
      return {
        recordCount: 0,
        error: String(e),
      };
    }
  },

  /**
   * Lấy số records chờ sync
   */
  async getPendingCount(): Promise<number> {
    if (Platform.OS !== 'android') return 0;
    try {
      return await HCSyncModule.getPendingCount();
    } catch {
      return 0;
    }
  },

  /**
   * Lấy tổng số records đã đọc
   */
  async getTotalCount(): Promise<number> {
    if (Platform.OS !== 'android') return 0;
    try {
      return await HCSyncModule.getTotalCount();
    } catch {
      return 0;
    }
  },

  /**
   * Lấy last read time
   */
  async getLastReadTime(): Promise<number> {
    if (Platform.OS !== 'android') return 0;
    try {
      return await HCSyncModule.getLastReadTime();
    } catch {
      return 0;
    }
  },

  /**
   * Reset last read time (để đọc lại từ đầu)
   */
  async resetLastReadTime(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await HCSyncModule.resetLastReadTime();
    } catch {
      return false;
    }
  },

  /**
   * Dọn dẹp old synced data
   */
  async cleanupOldData(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await HCSyncModule.cleanupOldData();
    } catch {
      return false;
    }
  },

  /**
   * Xóa tất cả notifications
   */
  async cancelAllNotifications(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await HCSyncModule.cancelAllNotifications();
    } catch {
      return false;
    }
  },

  /**
   * Test notification
   */
  async testNotification(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await HCSyncModule.testNotification();
    } catch {
      return false;
    }
  },

  /**
   * Schedule reminder notifications
   */
  async scheduleReminder(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await HCSyncModule.scheduleReminder();
    } catch {
      return false;
    }
  },

  /**
   * Cancel reminder notifications
   */
  async cancelReminder(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await HCSyncModule.cancelReminder();
    } catch {
      return false;
    }
  },

  /**
   * Test reminder notification
   */
  async testReminderNotification(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await HCSyncModule.testReminderNotification();
    } catch {
      return false;
    }
  },

  /**
   * Lấy thông tin sync status
   */
  async getSyncInfo(): Promise<SyncInfo> {
    if (Platform.OS !== 'android') {
      return {
        pendingCount: 0,
        totalCount: 0,
        lastReadTime: 0,
        isAvailable: false,
        isInstalled: false,
      };
    }

    try {
      const info = await HCSyncModule.getSyncInfo();
      return {
        pendingCount: info.pendingCount ?? 0,
        totalCount: info.totalCount ?? 0,
        lastReadTime: info.lastReadTime ?? 0,
        isAvailable: info.isAvailable ?? false,
        isInstalled: info.isInstalled ?? false,
      };
    } catch {
      return {
        pendingCount: 0,
        totalCount: 0,
        lastReadTime: 0,
        isAvailable: false,
        isInstalled: false,
      };
    }
  },

  // ─── Event Listeners ───────────────────────────────────────────────────────

  /**
   * Add listener cho read events
   */
  addReadListener(
    event: 'onReadStarted' | 'onReadProgress' | 'onReadComplete' | 'onReadError',
    callback: (data: any) => void
  ): () => void {
    const emitter = getEventEmitter();
    if (!emitter) {
      return () => {};
    }

    const subscription = emitter.addListener(event, callback);
    return () => {
      subscription.remove();
    };
  },

  /**
   * Shorthand: listen to read complete
   */
  onReadComplete(callback: (data: ReadCompleteEvent) => void): () => void {
    return this.addReadListener('onReadComplete', callback);
  },

  /**
   * Shorthand: listen to read progress
   */
  onReadProgress(callback: (data: ReadProgressEvent) => void): () => void {
    return this.addReadListener('onReadProgress', callback);
  },

  /**
   * Shorthand: listen to read error
   */
  onReadError(callback: (data: ReadErrorEvent) => void): () => void {
    return this.addReadListener('onReadError', callback);
  },
};

// ─── Aliases for compatibility ────────────────────────────────────────────────

export const scheduleHCSync = HCSyncBridge.readAndStore;
export const triggerHCImmediateSync = HCSyncBridge.readAndStore;
export const getHCSyncStatus = HCSyncBridge.getSyncInfo;
