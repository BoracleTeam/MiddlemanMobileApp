/**
 * OfflineQueueManager.ts
 * Stub version - no network sync
 */

export type QueuedItemType = 'ble_reading' | 'health_connect' | 'manual_entry';
export type QueuedItemStatus = 'pending' | 'syncing' | 'failed' | 'completed';
export type EnqueueOptions = { priority?: number };

export interface QueuedItem {
  id: string;
  type: QueuedItemType;
  data: any;
  timestamp: number;
  status: QueuedItemStatus;
  retryCount: number;
  maxRetries: number;
  lastError: string | null;
}

export interface QueueState {
  pending: number;
  syncing: number;
  failed: number;
  completed: number;
}

class OfflineQueueManager {
  private items: QueuedItem[] = [];

  async enqueue(type: QueuedItemType, data: any, options?: EnqueueOptions): Promise<string> {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.items.push({
      id,
      type,
      data,
      timestamp: Date.now(),
      status: 'pending',
      retryCount: 0,
      maxRetries: 3,
      lastError: null,
    });
    return id;
  }

  async getPending(): Promise<QueuedItem[]> {
    return this.items.filter(i => i.status === 'pending');
  }

  async getState(): Promise<QueueState> {
    return {
      pending: this.items.filter(i => i.status === 'pending').length,
      syncing: this.items.filter(i => i.status === 'syncing').length,
      failed: this.items.filter(i => i.status === 'failed').length,
      completed: this.items.filter(i => i.status === 'completed').length,
    };
  }

  async markCompleted(_id: string): Promise<void> {
    const item = this.items.find(i => i.id === _id);
    if (item) item.status = 'completed';
  }

  async markFailed(_id: string, error?: string): Promise<void> {
    const item = this.items.find(i => i.id === _id);
    if (item) {
      item.status = 'failed';
      item.lastError = error || null;
    }
  }

  async retryItem(_id: string): Promise<void> {
    const item = this.items.find(i => i.id === _id);
    if (item) {
      item.status = 'pending';
      item.retryCount++;
    }
  }

  async clearCompleted(): Promise<number> {
    const before = this.items.length;
    this.items = this.items.filter(i => i.status !== 'completed');
    return before - this.items.length;
  }

  async getCounts(): Promise<{ pending: number; failed: number }> {
    return {
      pending: this.items.filter(i => i.status === 'pending').length,
      failed: this.items.filter(i => i.status === 'failed').length,
    };
  }
}

export const offlineQueueManager = new OfflineQueueManager();
export const offlineQueue = offlineQueueManager;

export function setNetworkStatus(_isOnline: boolean): void {}
export function setSyncProcessor(_processor: any): void {}
export function onQueueStateChanged(_callback: (state: QueueState) => void): () => void {
  return () => {};
}
