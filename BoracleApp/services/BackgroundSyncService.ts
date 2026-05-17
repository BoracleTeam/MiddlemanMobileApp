/**
 * BackgroundSyncService.ts
 * Stub version - no background sync
 */

import { useEffect, useState } from 'react';

export type SyncServiceStatus = 'idle' | 'syncing' | 'error' | 'disabled';
export type SyncState = {
  isRunning: boolean;
  status: SyncServiceStatus;
  pendingCount: number;
  lastSyncAt: number | null;
  error: string | null;
};

export interface SyncStateEvent {
  type: string;
  state: SyncState;
}

class BackgroundSyncServiceStub {
  async start(): Promise<void> {
    console.log('[BackgroundSyncService] Stub start');
  }

  async stop(): Promise<void> {
    console.log('[BackgroundSyncService] Stub stop');
  }

  async flushOnce(): Promise<boolean> {
    return false;
  }

  async getStatus(): Promise<SyncState> {
    return { isRunning: false, status: 'disabled', pendingCount: 0, lastSyncAt: null, error: null };
  }
}

export const backgroundSyncService = new BackgroundSyncServiceStub();

type SyncStateCallback = (state: SyncState) => void;
const listeners: SyncStateCallback[] = [];

export function onSyncStateChanged(callback: SyncStateCallback): () => void {
  listeners.push(callback);
  return () => {
    const idx = listeners.indexOf(callback);
    if (idx !== -1) listeners.splice(idx, 1);
  };
}

export function useSyncState(): SyncState {
  const [state, setState] = useState<SyncState>({
    isRunning: false,
    status: 'disabled',
    pendingCount: 0,
    lastSyncAt: null,
    error: null,
  });

  useEffect(() => {
    return onSyncStateChanged(setState);
  }, []);

  return state;
}
