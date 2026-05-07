/**
 * Debug Tools cho System Services
 *
 * Cung cấp các tools để debug trong development mode.
 * Truy cập qua: window.debugServices
 *
 * Usage:
 * ```javascript
 * // Trong console của dev tools
 * debugServices.checkHealth()
 * debugServices.getQueueState()
 * debugServices.getRecentLogs(20)
 * debugServices.getErrors()
 * debugServices.retryQueue()
 * debugServices.emitEvent('device:low_battery', { deviceId: 'XX:XX', deviceName: 'Test', batteryLevel: 5 })
 * ```
 */

import {
  eventBus,
  offlineQueue,
  conflictResolver,
  actionLogger,
  healthCheckService,
  notificationEngine,
} from '@/services';

interface DebugServices {
  // Services
  eventBus: typeof eventBus;
  offlineQueue: typeof offlineQueue;
  conflictResolver: typeof conflictResolver;
  actionLogger: typeof actionLogger;
  healthCheckService: typeof healthCheckService;
  notificationEngine: typeof notificationEngine;

  // Commands
  checkHealth: () => Promise<any>;
  getQueueState: () => any;
  getRecentLogs: (count?: number) => any[];
  getErrors: () => any[];
  getConflicts: () => any[];
  retryQueue: () => Promise<void>;
  clearFailedQueue: () => void;
  exportLogs: () => string;
  emitEvent: (eventType: string, data?: any) => void;
  getEventHistory: (limit?: number) => any[];

  // Stats
  stats: () => {
    queue: any;
    conflicts: any;
    logs: any;
    health: any;
  };
}

const debugServices = {
  // Expose services
  eventBus,
  offlineQueue,
  conflictResolver,
  actionLogger,
  healthCheckService,
  notificationEngine,

  // Commands
  async checkHealth() {
    const report = await healthCheckService.checkNow();
    console.table(report.checks);
    console.log('Overall status:', report.overallStatus);
    return report;
  },

  getQueueState() {
    const state = offlineQueue.getState();
    console.log('Queue State:', state);
    return state;
  },

  getRecentLogs(count = 50) {
    const logs = actionLogger.getRecentLogs(count);
    console.log(`Recent ${logs.length} logs:`);
    logs.forEach(log => {
      const time = new Date(log.timestamp).toLocaleTimeString();
      console.log(`[${time}] [${log.level.toUpperCase()}] ${log.action}`, log.data || '');
    });
    return logs;
  },

  getErrors() {
    const errors = actionLogger.getErrorLogs(20);
    console.log(`Recent ${errors.length} errors:`);
    errors.forEach(err => {
      const time = new Date(err.timestamp).toLocaleTimeString();
      console.log(`[${time}] ${err.action}:`, err.error);
    });
    return errors;
  },

  getConflicts() {
    const conflicts = conflictResolver.getPendingConflicts();
    console.log(`Pending conflicts: ${conflicts.length}`);
    conflicts.forEach(c => {
      console.log(`- ${c.id}: local v${c.localVersion.version} vs server v${c.serverVersion?.version}`);
    });
    return conflicts;
  },

  async retryQueue() {
    console.log('Retrying failed queue items...');
    await offlineQueue.retryFailed();
    console.log('Done!');
  },

  clearFailedQueue() {
    console.log('Clearing failed queue items...');
    offlineQueue.clearFailed();
    console.log('Done!');
  },

  exportLogs() {
    const logs = actionLogger.exportLogs({ level: 'error' });
    console.log('Exported logs:', logs);
    return logs;
  },

  emitEvent(eventType: string, data = {}) {
    console.log(`Emitting event: ${eventType}`, data);
    eventBus.emit(eventType, data, 'info', 'debug');
  },

  getEventHistory(limit = 50) {
    const history = eventBus.getHistory(limit);
    console.log(`Event history (${history.length} events):`);
    history.forEach(evt => {
      const time = new Date(evt.timestamp).toLocaleTimeString();
      console.log(`[${time}] [${evt.severity}] ${evt.type}`);
    });
    return history;
  },

  stats() {
    return {
      queue: offlineQueue.getState(),
      conflicts: conflictResolver.getStats(),
      logs: actionLogger.getStats(),
      health: healthCheckService.getLastReport(),
    };
  },
};

// Register globally in dev mode
if (__DEV__) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (global as any).debugServices = debugServices;
  console.log('[Debug] Services available at window.debugServices');
  console.log('[Debug] Try: debugServices.checkHealth()');
}

export default debugServices;
