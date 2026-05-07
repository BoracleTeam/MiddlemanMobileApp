/**
 * Downsampling Scheduler
 *
 * Runs the DownsamplingEngine periodically:
 * - After device sync completes
 * - Every 15 minutes while app is active
 * - On app startup
 *
 * This ensures the analytics table stays up-to-date for fast chart queries.
 */

import { getDownsamplingEngine, DownsamplingEngine } from './DownsamplingEngine';

// ─── Constants ─────────────────────────────────────────────────────────────────

const DOWNSAMPLING_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
const STARTUP_DELAY_MS = 5000; // 5 seconds after app starts
const MAX_CONSECUTIVE_FAILURES = 3;

// ─── Scheduler State ───────────────────────────────────────────────────────────

interface SchedulerState {
  isRunning: boolean;
  intervalId: NodeJS.Timeout | null;
  lastRunTs: number | null;
  lastResult: {
    success: boolean;
    rowsUpserted: number;
    durationMs: number;
  } | null;
  consecutiveFailures: number;
  isEnabled: boolean;
}

// ─── Downsampling Scheduler ─────────────────────────────────────────────────────

export class DownsamplingScheduler {
  private state: SchedulerState = {
    isRunning: false,
    intervalId: null,
    lastRunTs: null,
    lastResult: null,
    consecutiveFailures: 0,
    isEnabled: true, // Enabled - downsampling for fast chart queries
  };

  private engine: DownsamplingEngine | null = null;

  /**
   * Initialize the scheduler
   * Call this on app startup
   */
  async start(): Promise<void> {
    if (this.state.isRunning) {
      console.log('[DownsamplingScheduler] Already running');
      return;
    }

    console.log('[DownsamplingScheduler] Starting...');

    // Initialize engine
    this.engine = await getDownsamplingEngine();

    // Run initial downsampling after startup delay
    setTimeout(() => {
      void this.runDownsampling('startup');
    }, STARTUP_DELAY_MS);

    // Schedule periodic downsampling
    this.state.intervalId = setInterval(() => {
      void this.runDownsampling('interval');
    }, DOWNSAMPLING_INTERVAL_MS);

    this.state.isRunning = true;
    console.log(`[DownsamplingScheduler] Started with ${DOWNSAMPLING_INTERVAL_MS / 1000 / 60}min interval`);
  }

  /**
   * Stop the scheduler
   * Call this on app shutdown or when user logs out
   */
  stop(): void {
    if (this.state.intervalId) {
      clearInterval(this.state.intervalId);
      this.state.intervalId = null;
    }
    this.state.isRunning = false;
    console.log('[DownsamplingScheduler] Stopped');
  }

  /**
   * Trigger immediate downsampling run
   * Call this after sync completes or when new data arrives
   */
  async triggerNow(reason: string = 'manual'): Promise<void> {
    await this.runDownsampling(reason);
  }

  /**
   * Enable/disable the scheduler
   */
  setEnabled(enabled: boolean): void {
    this.state.isEnabled = enabled;
    console.log(`[DownsamplingScheduler] ${enabled ? 'Enabled' : 'Disabled'}`);

    if (!enabled && this.state.intervalId) {
      clearInterval(this.state.intervalId);
      this.state.intervalId = null;
    } else if (enabled && !this.state.intervalId && this.state.isRunning) {
      this.state.intervalId = setInterval(() => {
        void this.runDownsampling('interval');
      }, DOWNSAMPLING_INTERVAL_MS);
    }
  }

  /**
   * Get scheduler status
   */
  getStatus(): {
    isRunning: boolean;
    isEnabled: boolean;
    lastRunTs: number | null;
    lastResult: { success: boolean; rowsUpserted: number; durationMs: number } | null;
    consecutiveFailures: number;
    nextScheduledRun: number | null;
  } {
    return {
      isRunning: this.state.isRunning,
      isEnabled: this.state.isEnabled,
      lastRunTs: this.state.lastRunTs,
      lastResult: this.state.lastResult,
      consecutiveFailures: this.state.consecutiveFailures,
      nextScheduledRun: this.state.lastRunTs
        ? this.state.lastRunTs + DOWNSAMPLING_INTERVAL_MS
        : null,
    };
  }

  /**
   * Force a clean run (ignore state, process all data)
   */
  async forceRun(): Promise<void> {
    if (!this.engine) {
      this.engine = await getDownsamplingEngine();
    }
    const result = await this.engine.performDownsampling({ force: true });
    this.state.lastRunTs = Date.now();
    this.state.lastResult = {
      success: result.success,
      rowsUpserted: result.rowsUpserted,
      durationMs: result.durationMs,
    };
    console.log(`[DownsamplingScheduler] Force run completed: ${result.rowsUpserted} rows upserted`);
  }

  // ─── Private Methods ──────────────────────────────────────────────────────────

  private async runDownsampling(reason: string): Promise<void> {
    if (!this.state.isEnabled) {
      return;
    }

    const startTime = Date.now();
    console.log(`[DownsamplingScheduler] Running downsampling (reason: ${reason})...`);

    try {
      if (!this.engine) {
        this.engine = await getDownsamplingEngine();
      }

      const result = await this.engine.performDownsampling();

      this.state.lastRunTs = Date.now();
      this.state.lastResult = {
        success: result.success,
        rowsUpserted: result.rowsUpserted,
        durationMs: result.durationMs,
      };

      if (result.success) {
        this.state.consecutiveFailures = 0;
        console.log(
          `[DownsamplingScheduler] Completed in ${result.durationMs}ms: ` +
          `${result.rowsUpserted} rows upserted, ${result.metricsProcessed} metrics`
        );
      } else {
        this.state.consecutiveFailures++;
        console.warn(
          `[DownsamplingScheduler] Completed with errors: ${result.errors.join(', ')}`
        );
      }

      // Disable after too many consecutive failures
      if (this.state.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        console.error(
          `[DownsamplingScheduler] Too many failures (${this.state.consecutiveFailures}), disabling scheduler`
        );
        this.setEnabled(false);
      }
    } catch (e) {
      this.state.consecutiveFailures++;
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`[DownsamplingScheduler] Failed: ${msg}`);
    }
  }
}

// ─── Singleton Export ───────────────────────────────────────────────────────────

let _scheduler: DownsamplingScheduler | null = null;

export function getDownsamplingScheduler(): DownsamplingScheduler {
  if (!_scheduler) {
    _scheduler = new DownsamplingScheduler();
  }
  return _scheduler;
}

/**
 * Convenience function to trigger downsampling after sync
 */
export async function triggerDownsamplingAfterSync(): Promise<void> {
  const scheduler = getDownsamplingScheduler();
  await scheduler.triggerNow('post-sync');
}

/**
 * Hook for React components to access downsampling status
 */
export function useDownsamplingStatus() {
  const scheduler = getDownsamplingScheduler();
  return scheduler.getStatus();
}

export default DownsamplingScheduler;
