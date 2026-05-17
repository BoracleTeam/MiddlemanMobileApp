/**
 * GlobalEventBus.ts
 * Stub version
 */

export type EventCategory = 'device' | 'sync' | 'alert' | 'system';
export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface SystemEvent {
  type: string;
  payload?: any;
  timestamp: number;
}

export interface LowBatteryEvent extends SystemEvent {
  type: 'LOW_BATTERY';
  payload: { deviceId: string; batteryLevel: number };
}

export interface AbnormalHeartRateEvent extends SystemEvent {
  type: 'ABNORMAL_HEART_RATE';
  payload: { deviceId: string; value: number; threshold: number };
}

export interface SyncCompleteEvent extends SystemEvent {
  type: 'SYNC_COMPLETE';
  payload: { recordsSynced: number; durationMs: number };
}

export interface SyncFailedEvent extends SystemEvent {
  type: 'SYNC_FAILED';
  payload: { error: string; recordsFailed: number };
}

export interface ConnectionLostEvent extends SystemEvent {
  type: 'CONNECTION_LOST';
  payload: { deviceId: string };
}

type EventHandler = (event: SystemEvent) => void;

class EventBus {
  private handlers: Map<string, Set<EventHandler>> = new Map();

  on(eventType: string, handler: EventHandler): () => void {
    if (!this.handlers.has(eventType)) {
      this.handlers.set(eventType, new Set());
    }
    this.handlers.get(eventType)!.add(handler);
    return () => this.handlers.get(eventType)?.delete(handler);
  }

  emit(event: SystemEvent): void {
    const handlers = this.handlers.get(event.type);
    if (handlers) {
      handlers.forEach(h => {
        try { h(event); } catch {}
      });
    }
  }

  off(eventType: string, handler: EventHandler): void {
    this.handlers.get(eventType)?.delete(handler);
  }
}

export const eventBus = new EventBus();

export const EVENT_TYPES = {
  LOW_BATTERY: 'LOW_BATTERY',
  ABNORMAL_HEART_RATE: 'ABNORMAL_HEART_RATE',
  SYNC_COMPLETE: 'SYNC_COMPLETE',
  SYNC_FAILED: 'SYNC_FAILED',
  CONNECTION_LOST: 'CONNECTION_LOST',
  DEVICE_CONNECTED: 'DEVICE_CONNECTED',
  DEVICE_DISCONNECTED: 'DEVICE_DISCONNECTED',
  PAYLOAD_RECEIVED: 'PAYLOAD_RECEIVED',
} as const;
