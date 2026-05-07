/**
 * GlobalEventBus.ts
 *
 * Global Event Bus cho hệ thống thông báo và sự kiện toàn app.
 *
 * Scenarios:
 * - Pin thiết bị yếu (< 10%)
 * - Phát hiện nhịp tim bất thường (cảnh báo khẩn cấp)
 * - Sync hoàn tất
 * - Lỗi kết nối
 *
 * Kiến trúc:
 * 1. Event Bus để UI subscribe (dùng khi app đang mở)
 * 2. Local Notifications khi app background/closed
 *
 * Usage:
 * ```typescript
 * import { eventBus } from '@/services/GlobalEventBus';
 *
 * // Subscribe to events
 * eventBus.subscribe('device:low_battery', (data) => {
 *   showLowBatteryAlert(data.deviceId);
 * });
 *
 * // Emit events (từ Native hoặc JS)
 * eventBus.emit('device:low_battery', { deviceId: 'XX:XX', level: 5 });
 * ```
 */

import { Platform, AppState, AppStateStatus } from 'react-native';

// ─── Event Types ──────────────────────────────────────────────────────────────

export type EventCategory =
  | 'device'
  | 'health'
  | 'sync'
  | 'system'
  | 'alert';

export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface SystemEvent {
  id: string;
  category: EventCategory;
  type: string;
  data: any;
  timestamp: number;
  severity: AlertSeverity;
  source: 'native' | 'js';
}

export interface LowBatteryEvent extends SystemEvent {
  type: 'device:low_battery';
  data: {
    deviceId: string;
    deviceName: string;
    batteryLevel: number;
  };
}

export interface AbnormalHeartRateEvent extends SystemEvent {
  type: 'health:abnormal_heart_rate';
  data: {
    deviceId: string;
    heartRate: number;
    isHigh: boolean; // true = tachycardia, false = bradycardia
    threshold: number;
  };
}

export interface SyncCompleteEvent extends SystemEvent {
  type: 'sync:complete';
  data: {
    recordsSynced: number;
    lastSyncTime: number;
  };
}

export interface SyncFailedEvent extends SystemEvent {
  type: 'sync:failed';
  data: {
    error: string;
    retryable: boolean;
    retryCount: number;
  };
}

export interface ConnectionLostEvent extends SystemEvent {
  type: 'device:connection_lost';
  data: {
    deviceId: string;
    reason: string;
  };
}

// ─── Predefined Event Types ───────────────────────────────────────────────────

export const EVENT_TYPES = {
  // Device events
  LOW_BATTERY: 'device:low_battery',
  CONNECTION_LOST: 'device:connection_lost',
  CONNECTION_RESTORED: 'device:connection_restored',
  DEVICE_DISCOVERED: 'device:discovered',

  // Health events
  ABNORMAL_HEART_RATE: 'health:abnormal_heart_rate',
  ABNORMAL_SPO2: 'health:abnormal_spo2',
  HEALTH_WARNING: 'health:warning',

  // Sync events
  SYNC_STARTED: 'sync:started',
  SYNC_PROGRESS: 'sync:progress',
  SYNC_COMPLETE: 'sync:complete',
  SYNC_FAILED: 'sync:failed',

  // System events
  NETWORK_STATUS_CHANGED: 'system:network_changed',
  APP_STATE_CHANGED: 'system:app_state_changed',
  HEALTH_CHECK_RESULT: 'system:health_check_result',

  // Alert events
  CRITICAL_ALERT: 'alert:critical',
  EMERGENCY_DETECTED: 'alert:emergency',
} as const;

// ─── Event Listener ────────────────────────────────────────────────────────────

interface EventListener {
  id: string;
  eventType: string;
  callback: (event: SystemEvent) => void;
  category?: EventCategory;
}

// ─── Global Event Bus ──────────────────────────────────────────────────────────

class GlobalEventBus {
  private listeners: Map<string, EventListener[]> = new Map();
  private eventHistory: SystemEvent[] = [];
  private maxHistorySize: number = 100;
  private appState: AppStateStatus = 'active';

  constructor() {
    this._setupAppStateListener();
  }

  /**
   * Subscribe to an event type
   */
  subscribe(
    eventType: string,
    callback: (event: SystemEvent) => void,
    category?: EventCategory
  ): () => void {
    const id = `listener_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    const listener: EventListener = { id, eventType, callback, category };

    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, []);
    }
    this.listeners.get(eventType)!.push(listener);

    console.log(`[EventBus] Subscribed to: ${eventType} (${id})`);

    // Return unsubscribe function
    return () => {
      this.unsubscribe(id);
    };
  }

  /**
   * Subscribe to all events in a category
   */
  subscribeToCategory(
    category: EventCategory,
    callback: (event: SystemEvent) => void
  ): () => void {
    const id = `listener_cat_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    const listener: EventListener = { id, eventType: '*', callback, category };

    if (!this.listeners.has('*')) {
      this.listeners.set('*', []);
    }
    this.listeners.get('*')!.push(listener);

    console.log(`[EventBus] Subscribed to category: ${category}`);

    return () => {
      this.unsubscribe(id);
    };
  }

  /**
   * Unsubscribe by listener ID
   */
  unsubscribe(listenerId: string): void {
    for (const [eventType, listeners] of this.listeners) {
      const index = listeners.findIndex(l => l.id === listenerId);
      if (index !== -1) {
        listeners.splice(index, 1);
        console.log(`[EventBus] Unsubscribed: ${listenerId}`);
        return;
      }
    }
  }

  /**
   * Emit an event
   */
  emit(eventType: string, data: any, severity: AlertSeverity = 'info', source: 'native' | 'js' = 'js'): void {
    const event: SystemEvent = {
      id: `evt_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      category: this._getCategoryFromType(eventType),
      type: eventType,
      data,
      timestamp: Date.now(),
      severity,
      source,
    };

    // Add to history
    this._addToHistory(event);

    // Log critical events
    if (severity === 'critical') {
      console.error(`[EventBus] CRITICAL EVENT: ${eventType}`, data);
    }

    // Notify specific listeners
    const typeListeners = this.listeners.get(eventType) || [];
    typeListeners.forEach(listener => listener.callback(event));

    // Notify wildcard listeners in the same category
    const wildcardListeners = this.listeners.get('*') || [];
    wildcardListeners
      .filter(l => l.category === event.category)
      .forEach(listener => listener.callback(event));
  }

  /**
   * Emit a low battery event
   */
  emitLowBattery(deviceId: string, deviceName: string, batteryLevel: number): void {
    this.emit(EVENT_TYPES.LOW_BATTERY, {
      deviceId,
      deviceName,
      batteryLevel,
    }, batteryLevel <= 5 ? 'critical' : 'warning');
  }

  /**
   * Emit an abnormal heart rate event
   */
  emitAbnormalHeartRate(
    deviceId: string,
    heartRate: number,
    isHigh: boolean,
    threshold: number
  ): void {
    this.emit(EVENT_TYPES.ABNORMAL_HEART_RATE, {
      deviceId,
      heartRate,
      isHigh,
      threshold,
    }, 'critical');
  }

  /**
   * Emit a connection lost event
   */
  emitConnectionLost(deviceId: string, reason: string): void {
    this.emit(EVENT_TYPES.CONNECTION_LOST, {
      deviceId,
      reason,
    }, 'warning');
  }

  /**
   * Emit a sync complete event
   */
  emitSyncComplete(recordsSynced: number): void {
    this.emit(EVENT_TYPES.SYNC_COMPLETE, {
      recordsSynced,
      lastSyncTime: Date.now(),
    }, 'info');
  }

  /**
   * Emit a sync failed event
   */
  emitSyncFailed(error: string, retryable: boolean, retryCount: number = 0): void {
    this.emit(EVENT_TYPES.SYNC_FAILED, {
      error,
      retryable,
      retryCount,
    }, retryable ? 'warning' : 'critical');
  }

  /**
   * Get event history
   */
  getHistory(limit: number = 50): SystemEvent[] {
    return this.eventHistory.slice(-limit);
  }

  /**
   * Get recent events by type
   */
  getRecentByType(eventType: string, limit: number = 10): SystemEvent[] {
    return this.eventHistory
      .filter(e => e.type === eventType)
      .slice(-limit);
  }

  /**
   * Get recent events by category
   */
  getRecentByCategory(category: EventCategory, limit: number = 10): SystemEvent[] {
    return this.eventHistory
      .filter(e => e.category === category)
      .slice(-limit);
  }

  /**
   * Get critical events
   */
  getCriticalEvents(limit: number = 20): SystemEvent[] {
    return this.eventHistory
      .filter(e => e.severity === 'critical')
      .slice(-limit);
  }

  /**
   * Clear event history
   */
  clearHistory(): void {
    this.eventHistory = [];
    console.log('[EventBus] History cleared');
  }

  /**
   * Get listener count
   */
  getListenerCount(): number {
    let count = 0;
    this.listeners.forEach(listeners => count += listeners.length);
    return count;
  }

  // ─── Private Methods ────────────────────────────────────────────────────────

  private _getCategoryFromType(eventType: string): EventCategory {
    if (eventType.startsWith('device:')) return 'device';
    if (eventType.startsWith('health:')) return 'health';
    if (eventType.startsWith('sync:')) return 'sync';
    if (eventType.startsWith('alert:')) return 'alert';
    return 'system';
  }

  private _addToHistory(event: SystemEvent): void {
    this.eventHistory.push(event);

    // Trim history if needed
    if (this.eventHistory.length > this.maxHistorySize) {
      this.eventHistory = this.eventHistory.slice(-this.maxHistorySize);
    }
  }

  private _setupAppStateListener(): void {
    AppState.addEventListener('change', (state: AppStateStatus) => {
      this.appState = state;
      this.emit(EVENT_TYPES.APP_STATE_CHANGED, {
        previousState: this.appState,
        currentState: state,
      }, 'info', 'js');
    });
  }
}

// ─── Export Singleton ─────────────────────────────────────────────────────────

export const eventBus = new GlobalEventBus();

export default eventBus;
