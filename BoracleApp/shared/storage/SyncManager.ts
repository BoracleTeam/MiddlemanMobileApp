/**
 * SyncManager.ts
 * Stub version - no native dependencies
 */

export class SyncManager {
  constructor(_options?: any) {}
  async start() { console.log('[SyncManager] Stub - start'); }
  async stop() { console.log('[SyncManager] Stub - stop'); }
  async flushOnce(_options?: any) { return false; }
  async getStatus() { return { isRunning: false, pendingCount: 0 }; }
}
