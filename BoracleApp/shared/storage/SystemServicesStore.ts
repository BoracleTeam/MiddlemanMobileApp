/**
 * SystemServicesStore.ts
 * Stub version - no native dependencies
 */

export const systemServicesStore = {
  init: async () => {},
  isInitialized: () => true,
  saveOfflineQueueItem: async () => false,
  getPendingOfflineQueueItems: async () => [],
  updateOfflineQueueItemStatus: async () => false,
  deleteOfflineQueueItem: async () => false,
  clearCompletedOfflineQueueItems: async () => 0,
  getOfflineQueueCounts: async () => ({ pending: 0, failed: 0, completed: 0 }),
  saveSyncConflict: async () => false,
  getPendingSyncConflicts: async () => [],
  resolveSyncConflict: async () => false,
  clearOldSyncConflicts: async () => 0,
  saveActionLog: async () => false,
  getRecentActionLogs: async () => [],
  getErrorLogs: async () => [],
  clearOldActionLogs: async () => 0,
  getActionLogCountsByLevel: async () => ({}),
  getTableStats: async () => [],
};
