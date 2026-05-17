/**
 * DownsamplingScheduler.ts
 * Stub version - no native dependencies
 */

export interface DownsamplingSchedulerInterface {
  start(): Promise<void>;
  scheduleDownsampling(): Promise<void>;
  cancelAll(): Promise<void>;
  isRunning(): boolean;
}

export async function getDownsamplingScheduler(): Promise<DownsamplingSchedulerInterface> {
  return {
    async start() {
      // Stub: nothing to start in non-native implementation
      console.log('[DownsamplingScheduler] start called (stub - no-op)');
    },
    async scheduleDownsampling() {
      // Stub: no-op
    },
    async cancelAll() {
      // Stub: no-op
    },
    isRunning() {
      return false;
    },
  };
}
