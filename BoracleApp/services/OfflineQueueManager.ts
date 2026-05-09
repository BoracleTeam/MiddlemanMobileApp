/**
 * OfflineQueueManager.ts
 *
 * Quản lý offline queue cho dữ liệu không thể đồng bộ ngay.
 * Xử lý các tình huống:
 * - Mất mạng khi đang sync
 * - Server không phản hồi
 * - WorkManager bị kill
 *
 * Kiến trúc:
 * 1. Queue dữ liệu cần sync
 * 2. Retry với Exponential Backoff
 * 3. Persistence vào SQLite ( survives app restart)
 *
 * Usage:
 * ```typescript
 * import { offlineQueueManager } from '@/services/OfflineQueueManager';
 *
 * // Thêm item vào queue
 * await offlineQueueManager.enqueue({
 *   type: 'ble_reading',
 *   data: { deviceId, heartRate, timestamp },
 * });
 *
 * // Lắng nghe trạng thái
 * offlineQueueManager.onStateChange((state) => {
 *   console.log('Queue size:', state.pendingCount);
 * });
 * ```
 */

import { Platform, AppState, AppStateStatus } from 'react-native';
import { bleRetryPolicy, RetryOptions } from './BleRetryPolicy';
import { systemServicesStore } from '@/shared/storage/SystemServicesStore';

// ─── Types ────────────────────────────────────────────────────────────────────

export type QueuedItemType = 'ble_reading' | 'healthconnect_record' | 'user_action';
export type QueuedItemStatus = 'pending' | 'in_progress' | 'failed' | 'completed';

export interface QueuedItem {
  id: string;
  type: QueuedItemType;
  data: any;
  timestamp: number;
  retryCount: number;
  maxRetries: number;
  status: QueuedItemStatus;
  lastError?: string;
  lastAttempt?: number;
  createdAt: string;
  /** Key for State Squashing - identifies duplicate items */
  uniqueKey?: string;
}

export interface QueueState {
  pendingCount: number;
  failedCount: number;
  totalProcessed: number;
  isOnline: boolean;
  lastSyncTime: number;
}

export interface EnqueueOptions {
  type: QueuedItemType;
  data: any;
  maxRetries?: number;
}

interface OfflineQueueManagerState {
  items: QueuedItem[];
  isOnline: boolean;
  isProcessing: boolean;
  lastSyncTime: number;
  totalProcessed: number;
}

interface OfflineQueueManagerActions {
  enqueue: (options: EnqueueOptions) => Promise<string>;
  /**
   * Thêm item vào queue với State Squashing.
   * Nếu đã có item cùng uniqueKey và type, chỉ giữ bản mới nhất.
   *
   * Ví dụ: User sửa nhịp tim 5 lần khi offline
   * → Chỉ giữ bản cuối cùng thay vì 5 bản
   */
  enqueueWithSquash: (options: EnqueueOptions, uniqueKey: string) => Promise<string>;
  processQueue: () => Promise<void>;
  retryFailed: () => Promise<void>;
  clearFailed: () => void;
  getState: () => QueueState;
  setOnline: (online: boolean) => void;
}

interface OfflineQueueManagerPrivate {
  _enqueueInternal: (options: EnqueueOptions, uniqueKey?: string) => Promise<string>;
  _processItem: (item: QueuedItem) => Promise<void>;
  _notifyStateChange: () => void;
}

type OfflineQueueManager = OfflineQueueManagerState & OfflineQueueManagerActions & OfflineQueueManagerPrivate;

// ─── Network Status (mock - cần tích hợp với @react-native-community/netinfo) ─

let isNetworkOnline = true;

export function setNetworkStatus(online: boolean) {
  isNetworkOnline = online;
  offlineQueueManager.setOnline(online);
}

// ─── Storage (using SystemServicesStore with SQLite) ──────────────────────────────

async function loadFromStorage(): Promise<QueuedItem[]> {
  try {
    const dbItems = await systemServicesStore.getPendingOfflineQueueItems(1000);
    return dbItems.map(item => ({
      id: item.id,
      type: item.type as QueuedItemType,
      data: JSON.parse(item.data),
      timestamp: item.timestamp,
      retryCount: item.retry_count,
      maxRetries: item.max_retries,
      status: item.status as QueuedItemStatus,
      lastError: item.last_error ?? undefined,
      createdAt: item.created_at,
    }));
  } catch (e) {
    console.warn('[OfflineQueue] loadFromStorage failed:', e);
    return [];
  }
}

async function saveToStorage(items: QueuedItem[]): Promise<void> {
  // Save each item individually to SQLite
  for (const item of items) {
    try {
      await systemServicesStore.saveOfflineQueueItem({
        id: item.id,
        type: item.type,
        data: item.data,
        timestamp: item.timestamp,
        maxRetries: item.maxRetries,
        status: item.status,
        lastError: item.lastError,
      });
    } catch (e) {
      console.warn('[OfflineQueue] saveToStorage item failed:', e);
    }
  }
}

// ─── Sync Processor ────────────────────────────────────────────────────────────

interface SyncProcessor {
  process: (item: QueuedItem) => Promise<boolean>;
}

let syncProcessor: SyncProcessor | null = null;

export function setSyncProcessor(processor: SyncProcessor) {
  syncProcessor = processor;
}

// ─── Event Listeners ─────────────────────────────────────────────────────────

type StateChangeCallback = (state: QueueState) => void;
const stateChangeListeners = new Set<StateChangeCallback>();

// ─── Queue Manager ─────────────────────────────────────────────────────────────

const offlineQueueManager: OfflineQueueManager = {
  items: [],
  isOnline: true,
  isProcessing: false,
  lastSyncTime: 0,
  totalProcessed: 0,

  /**
   * Thêm item vào queue (legacy method)
   */
  async enqueue(options: EnqueueOptions): Promise<string> {
    return this._enqueueInternal(options);
  },

  /**
   * Thêm item vào queue với State Squashing.
   *
   * State Squashing Logic:
   * - Nếu đã có item cùng uniqueKey và type trong queue:
   *   - Nếu item đó đã fail quá nhiều lần: tạo item mới
   *   - Ngược lại: cập nhật data, reset status thành 'pending' để retry
   * - Nếu chưa có: thêm item mới bình thường
   *
   * @param options - Item options (type, data, maxRetries)
   * @param uniqueKey - Key để identify duplicate items (e.g., 'HEART_RATE:1234567890')
   * @returns ID của item (có thể là item cũ đã được squash)
   */
  async enqueueWithSquash(options: EnqueueOptions, uniqueKey: string): Promise<string> {
    // Tìm existing item với cùng uniqueKey
    const existingIndex = this.items.findIndex(
      item => item.uniqueKey === uniqueKey && item.type === options.type
    );

    if (existingIndex >= 0) {
      const existing = this.items[existingIndex];

      // Nếu item đã fail quá nhiều lần: tạo item mới (tránh infinite retry)
      if (existing.retryCount >= existing.maxRetries) {
        console.log(`[OfflineQueue] Existing item ${existing.id} exceeded max retries, creating new item`);
        return this._enqueueInternal(options, uniqueKey);
      }

      // Squash: cập nhật data nhưng giữ lại retry count để tránh spam
      const now = Date.now();
      this.items[existingIndex] = {
        ...existing,
        data: options.data,
        timestamp: now,
        status: 'pending', // Reset để retry
        lastAttempt: undefined, // Clear last attempt
        lastError: undefined, // Clear last error
        // Giữ nguyên retryCount để tránh spam retry
      };

      await saveToStorage(this.items);
      this._notifyStateChange();

      console.log(`[OfflineQueue] Squashed ${options.type} item: ${existing.id} (key: ${uniqueKey})`);

      // Thử process ngay nếu online
      if (this.isOnline && !this.isProcessing) {
        this.processQueue();
      }

      return existing.id;
    }

    // Không có existing: thêm mới
    return this._enqueueInternal(options, uniqueKey);
  },

  /**
   * Internal helper để thêm item mới vào queue
   */
  async _enqueueInternal(options: EnqueueOptions, uniqueKey?: string): Promise<string> {
    const id = `q_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const item: QueuedItem = {
      id,
      type: options.type,
      data: options.data,
      timestamp: Date.now(),
      retryCount: 0,
      maxRetries: options.maxRetries ?? 5,
      status: 'pending',
      createdAt: new Date().toISOString(),
      uniqueKey, // Store uniqueKey for squash detection
    };

    this.items.push(item);
    await saveToStorage(this.items);
    this._notifyStateChange();

    console.log(`[OfflineQueue] Enqueued ${options.type} item: ${id}`);

    // Nếu đang online, thử process ngay
    if (this.isOnline && !this.isProcessing) {
      this.processQueue();
    }

    return id;
  },

  /**
   * Process toàn bộ queue
   */
  async processQueue(): Promise<void> {
    if (this.isProcessing || !this.isOnline) {
      console.log('[OfflineQueue] Skipping process: isProcessing=', this.isProcessing, 'isOnline=', this.isOnline);
      return;
    }

    this.isProcessing = true;
    console.log('[OfflineQueue] Starting queue processing...');

    const pendingItems = this.items.filter(item => item.status === 'pending' || item.status === 'failed');

    for (const item of pendingItems) {
      if (!this.isOnline) {
        console.log('[OfflineQueue] Went offline, stopping process');
        break;
      }

      await this._processItem(item);
    }

    this.isProcessing = false;
    this.lastSyncTime = Date.now();
    await saveToStorage(this.items);
    this._notifyStateChange();

    console.log('[OfflineQueue] Queue processing complete');
  },

  /**
   * Retry tất cả items đã fail
   */
  async retryFailed(): Promise<void> {
    const failedItems = this.items.filter(item => item.status === 'failed');
    console.log(`[OfflineQueue] Retrying ${failedItems.length} failed items`);

    for (const item of failedItems) {
      item.status = 'pending';
    }

    await this.processQueue();
  },

  /**
   * Xóa tất cả failed items
   */
  clearFailed(): void {
    const failedCount = this.items.filter(item => item.status === 'failed').length;
    this.items = this.items.filter(item => item.status !== 'failed');
    console.log(`[OfflineQueue] Cleared ${failedCount} failed items`);
    saveToStorage(this.items);
    this._notifyStateChange();
  },

  /**
   * Lấy trạng thái queue
   */
  getState(): QueueState {
    return {
      pendingCount: this.items.filter(i => i.status === 'pending' || i.status === 'in_progress').length,
      failedCount: this.items.filter(i => i.status === 'failed').length,
      totalProcessed: this.totalProcessed,
      isOnline: this.isOnline,
      lastSyncTime: this.lastSyncTime,
    };
  },

  /**
   * Cập nhật trạng thái online
   */
  setOnline(online: boolean): void {
    const wasOffline = !this.isOnline;
    this.isOnline = online;
    console.log(`[OfflineQueue] Network status: ${online ? 'ONLINE' : 'OFFLINE'}`);

    if (wasOffline && online) {
      // Vừa trở lại online → thử process queue
      console.log('[OfflineQueue] Back online, processing queue...');
      this.processQueue();
    }

    this._notifyStateChange();
  },

  // ─── Private Methods ────────────────────────────────────────────────────────

  async _processItem(item: QueuedItem): Promise<void> {
    if (!syncProcessor) {
      console.warn('[OfflineQueue] No sync processor configured');
      return;
    }

    item.status = 'in_progress';
    item.lastAttempt = Date.now();
    this._notifyStateChange();

    const retryOptions: RetryOptions = {
      maxRetries: item.maxRetries,
      initialDelayMs: 1000,
      maxDelayMs: 60000,
      strategy: 'exponential',
      shouldRetry: (error, attempt) => {
        item.retryCount = attempt;
        return attempt < item.maxRetries;
      },
      onRetry: (attempt, error, delayMs) => {
        console.log(`[OfflineQueue] Retrying ${item.id}, attempt ${attempt}, delay ${delayMs}ms:`, error.message);
        item.lastError = error.message;
        this._notifyStateChange();
      },
      onFailure: (error, attempts) => {
        console.error(`[OfflineQueue] Item ${item.id} failed after ${attempts} attempts:`, error.message);
        item.status = 'failed';
        item.lastError = error.message;
        this.totalProcessed++;
        this._notifyStateChange();
      },
      onSuccess: () => {
        console.log(`[OfflineQueue] Item ${item.id} synced successfully`);
        item.status = 'completed';
        this.totalProcessed++;
        this._notifyStateChange();
      },
    };

    try {
      const success = await bleRetryPolicy.executeWithRetry(
        () => syncProcessor!.process(item),
        retryOptions
      );

      if (success.success) {
        item.status = 'completed';
        this.totalProcessed++;
      } else {
        item.status = 'failed';
        item.lastError = success.error?.message;
      }
    } catch (error: any) {
      item.status = 'failed';
      item.lastError = error.message;
      console.error(`[OfflineQueue] Item ${item.id} error:`, error.message);
    }

    await saveToStorage(this.items);
  },

  _notifyStateChange(): void {
    const state = this.getState();
    stateChangeListeners.forEach(cb => cb(state));
  },
};

// ─── Event Subscriptions ───────────────────────────────────────────────────────

/**
 * Subscribe to queue state changes
 */
export function onQueueStateChanged(callback: StateChangeCallback): () => void {
  stateChangeListeners.add(callback);
  return () => stateChangeListeners.delete(callback);
}

// ─── AppState Listener ─────────────────────────────────────────────────────────

let appStateSubscription: ReturnType<typeof AppState.addEventListener> | null = null;

function setupAppStateListener() {
  if (appStateSubscription) return;

  appStateSubscription = AppState.addEventListener('change', async (state: AppStateStatus) => {
    if (state === 'active') {
      // App resumed → kiểm tra và process queue
      console.log('[OfflineQueue] App resumed');
      if (offlineQueueManager.isOnline) {
        offlineQueueManager.processQueue();
      }
    }
  });
}

setupAppStateListener();

// ─── Export Singleton ─────────────────────────────────────────────────────────

export const offlineQueue = offlineQueueManager;

export default offlineQueueManager;
