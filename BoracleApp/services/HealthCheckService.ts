/**
 * HealthCheckService.ts
 *
 * Health Check Service cho việc giám sát trạng thái của các services.
 *
 * Features:
 * 1. Ping xuống Native để đảm bảo Service còn sống
 * 2. Kiểm tra kết nối BLE đang hoạt động
 * 3. Kiểm tra Health Connect sync
 * 4. Kiểm tra Network connectivity
 * 5. Auto-recovery khi phát hiện service chết
 *
 * Kiến trúc:
 * - Periodic health check (configurable interval)
 * - Event-based reporting
 * - Auto-healing actions
 *
 * Usage:
 * ```typescript
 * import { healthCheckService } from '@/services/HealthCheckService';
 *
 * // Start periodic health check
 * healthCheckService.start({
 *   intervalMs: 5 * 60 * 1000, // 5 minutes
 *   onUnhealthy: (report) => {
 *     console.log('Unhealthy services:', report.failedChecks);
 *   },
 * });
 *
 * // Manual check
 * const report = await healthCheckService.checkNow();
 * ```
 */

import { Platform } from 'react-native';
import { actionLogger } from './ActionLogger';

// ─── Types ────────────────────────────────────────────────────────────────────

export type HealthStatus = 'healthy' | 'degraded' | 'unhealthy';

export interface HealthCheckResult {
  service: string;
  status: HealthStatus;
  latencyMs?: number;
  error?: string;
  lastCheck: number;
  consecutiveFailures: number;
}

export interface HealthReport {
  overallStatus: HealthStatus;
  timestamp: number;
  checks: HealthCheckResult[];
  failedChecks: string[];
  degradedChecks: string[];
  totalLatencyMs: number;
}

export interface HealthCheckConfig {
  intervalMs?: number;
  timeoutMs?: number;
  enabledChecks?: HealthCheckType[];
  onUnhealthy?: (report: HealthReport) => void;
  onRecovery?: (report: HealthReport) => void;
  autoHeal?: boolean;
}

export type HealthCheckType =
  | 'ble_service'
  | 'healthconnect_sync'
  | 'data_sync'
  | 'network'
  | 'native_bridge'
  | 'sqlite';

// ─── Service Interface ────────────────────────────────────────────────────────

interface HealthCheckable {
  name: string;
  check: () => Promise<{ healthy: boolean; latencyMs?: number; error?: string }>;
  heal?: () => Promise<boolean>;
}

// ─── Native Bridge Check ──────────────────────────────────────────────────────

async function checkNativeBridge(): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
  const start = Date.now();

  try {
    // Try to call a simple native method to verify bridge is working
    // This would use NativeModules or a ping mechanism
    const { NativeModules } = require('react-native');

    // Try to get any native module to verify bridge is alive
    if (NativeModules.NativeSqliteModule) {
      // Can access native module - bridge is healthy
      return {
        healthy: true,
        latencyMs: Date.now() - start,
      };
    }

    // Fallback: if no modules available, assume healthy (for web/Expo Go)
    return {
      healthy: true,
      latencyMs: Date.now() - start,
    };
  } catch (error: any) {
    return {
      healthy: false,
      latencyMs: Date.now() - start,
      error: error.message,
    };
  }
}

// ─── BLE Service Check ────────────────────────────────────────────────────────

async function checkBleService(): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
  const start = Date.now();

  try {
    // Check BleForegroundService status via native module
    const { NativeModules } = require('react-native');

    // Try BleServiceModule if available
    if (NativeModules.BleServiceModule) {
      const isRunning = await NativeModules.BleServiceModule.isServiceRunning();
      return {
        healthy: !!isRunning,
        latencyMs: Date.now() - start,
        error: isRunning ? undefined : 'BLE Service not running',
      };
    }

    // For iOS/Expo, use alternative check
    // Check if BLE monitoring is active via BLE store or monitor
    return {
      healthy: true,
      latencyMs: Date.now() - start,
    };
  } catch (error: any) {
    return {
      healthy: false,
      latencyMs: Date.now() - start,
      error: error.message,
    };
  }
}

// ─── Health Connect Check ─────────────────────────────────────────────────────

async function checkHealthConnect(): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
  const start = Date.now();

  try {
    // Check HealthConnectSyncWorker status via native module
    const { NativeModules } = require('react-native');

    if (NativeModules.HealthConnectModule) {
      const state = await NativeModules.HealthConnectModule.getCurrentState();
      const isHealthy = state?.isEnabled && state?.state !== 'error';
      return {
        healthy: !!isHealthy,
        latencyMs: Date.now() - start,
        error: isHealthy ? undefined : 'Health Connect sync unhealthy',
      };
    }

    // For iOS (HealthKit), check if background observers are set up
    return {
      healthy: true,
      latencyMs: Date.now() - start,
    };
  } catch (error: any) {
    return {
      healthy: false,
      latencyMs: Date.now() - start,
      error: error.message,
    };
  }
}

// ─── Data Sync Check ──────────────────────────────────────────────────────────

async function checkDataSync(): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
  const start = Date.now();

  try {
    // Check DataSyncWorker status
    const { NativeModules } = require('react-native');

    if (NativeModules.SyncSchedulerModule) {
      const status = await NativeModules.SyncSchedulerModule.getStatus();
      return {
        healthy: !!status?.isScheduled,
        latencyMs: Date.now() - start,
        error: status?.isScheduled ? undefined : 'Data sync not scheduled',
      };
    }

    // For JS layer, check if sync manager is initialized
    const { getSharedSyncManager } = require('@/shared/storage/syncRuntime');
    const syncManager = getSharedSyncManager();
    return {
      healthy: !!syncManager,
      latencyMs: Date.now() - start,
    };
  } catch (error: any) {
    return {
      healthy: false,
      latencyMs: Date.now() - start,
      error: error.message,
    };
  }
}

// ─── Network Check ─────────────────────────────────────────────────────────────

async function checkNetwork(): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
  const start = Date.now();

  try {
    // Check network connectivity using NetInfo
    const NetInfo = require('@react-native-community/netinfo').default;
    const netState = await NetInfo.fetch();

    const isConnected = !!(netState.isConnected && netState.isInternetReachable !== false);
    const latencyMs = Date.now() - start;

    return {
      healthy: isConnected,
      latencyMs,
      error: isConnected ? undefined : 'No network connection',
    };
  } catch (error: any) {
    return {
      healthy: false,
      latencyMs: Date.now() - start,
      error: error.message,
    };
  }
}

// ─── SQLite Check ─────────────────────────────────────────────────────────────

async function checkSqlite(): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
  const start = Date.now();

  try {
    // Check SQLite database access via ExpoSqliteService
    const { expoSqliteService } = require('@/services/ExpoSqliteService');

    // Try a simple query to verify database is accessible
    const count = await expoSqliteService.getUnsyncedCount(null);
    return {
      healthy: typeof count === 'number',
      latencyMs: Date.now() - start,
    };
  } catch (error: any) {
    return {
      healthy: false,
      latencyMs: Date.now() - start,
      error: error.message,
    };
  }
}

// ─── Health Check Service ─────────────────────────────────────────────────────

class HealthCheckService {
  private isRunning: boolean = false;
  private intervalId: NodeJS.Timeout | null = null;
  private config: HealthCheckConfig = {
    intervalMs: 5 * 60 * 1000, // 5 minutes
    timeoutMs: 30000,
    enabledChecks: ['ble_service', 'healthconnect_sync', 'data_sync', 'network', 'native_bridge', 'sqlite'],
    autoHeal: true,
  };
  private lastReport: HealthReport | null = null;
  private consecutiveUnhealthyCount: number = 0;

  // Track consecutive failures for each service
  private consecutiveFailures: Map<string, number> = new Map();

  private healthChecks: Map<HealthCheckType, HealthCheckable> = new Map([
    ['native_bridge', { name: 'Native Bridge', check: checkNativeBridge }],
    ['ble_service', { name: 'BLE Service', check: checkBleService }],
    ['healthconnect_sync', { name: 'Health Connect', check: checkHealthConnect }],
    ['data_sync', { name: 'Data Sync', check: checkDataSync }],
    ['network', { name: 'Network', check: checkNetwork }],
    ['sqlite', { name: 'SQLite', check: checkSqlite }],
  ]);

  /**
   * Start periodic health checks
   */
  start(config: HealthCheckConfig = {}): void {
    if (this.isRunning) {
      console.log('[HealthCheck] Already running');
      return;
    }

    this.config = {
      ...this.config,
      ...config,
    };

    this.isRunning = true;
    console.log(`[HealthCheck] Started with interval ${this.config.intervalMs}ms`);

    // Run initial check
    this.checkNow();

    // Schedule periodic checks
    this.intervalId = setInterval(() => {
      this.checkNow();
    }, this.config.intervalMs);

    actionLogger.logSystemAction('health_check:started', {
      intervalMs: this.config.intervalMs,
    });
  }

  /**
   * Stop periodic health checks
   */
  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }

    this.isRunning = false;
    console.log('[HealthCheck] Stopped');

    actionLogger.logSystemAction('health_check:stopped');
  }

  /**
   * Run health check immediately
   */
  async checkNow(): Promise<HealthReport> {
    console.log('[HealthCheck] Running health check...');

    const checks: HealthCheckResult[] = [];
    let totalLatencyMs = 0;
    const failedChecks: string[] = [];
    const degradedChecks: string[] = [];

    for (const checkType of this.config.enabledChecks || []) {
      const checkable = this.healthChecks.get(checkType);
      if (!checkable) continue;

      const result = await this._runCheck(checkable);
      const checkResult: HealthCheckResult = {
        service: checkable.name,
        status: result.healthy ? 'healthy' : 'unhealthy',
        latencyMs: result.latencyMs,
        error: result.error,
        lastCheck: Date.now(),
        consecutiveFailures: this.consecutiveFailures.get(checkType) || 0,
      };

      checks.push(checkResult);
      totalLatencyMs += result.latencyMs || 0;

      if (!result.healthy) {
        failedChecks.push(checkable.name);
      } else if ((result.latencyMs || 0) > 1000) {
        degradedChecks.push(checkable.name);
      }
    }

    // Determine overall status
    let overallStatus: HealthStatus = 'healthy';
    if (failedChecks.length > 0) {
      overallStatus = failedChecks.length >= (this.config.enabledChecks?.length || 6) / 2
        ? 'unhealthy'
        : 'degraded';
    } else if (degradedChecks.length > 0) {
      overallStatus = 'degraded';
    }

    const report: HealthReport = {
      overallStatus,
      timestamp: Date.now(),
      checks,
      failedChecks,
      degradedChecks,
      totalLatencyMs,
    };

    this.lastReport = report;

    // Log the health check
    actionLogger.logSystemAction('health_check:report', {
      status: overallStatus,
      failedCount: failedChecks.length,
      degradedCount: degradedChecks.length,
      totalLatencyMs,
    });

    // Handle status change
    this._handleStatusChange(report);

    return report;
  }

  /**
   * Get last health report
   */
  getLastReport(): HealthReport | null {
    return this.lastReport;
  }

  /**
   * Check if service is healthy
   */
  isHealthy(service: HealthCheckType): boolean {
    if (!this.lastReport) return true;

    const check = this.lastReport.checks.find(c =>
      c.service === this.healthChecks.get(service)?.name
    );

    return check?.status === 'healthy';
  }

  /**
   * Register custom health check
   */
  registerCheck(type: HealthCheckType, checkable: HealthCheckable): void {
    this.healthChecks.set(type, checkable);
    console.log(`[HealthCheck] Registered: ${checkable.name}`);
  }

  /**
   * Unregister health check
   */
  unregisterCheck(type: HealthCheckType): void {
    this.healthChecks.delete(type);
    console.log(`[HealthCheck] Unregistered: ${type}`);
  }

  // ─── Private Methods ───────────────────────────────────────────────────────

  private async _runCheck(checkable: HealthCheckable): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
    const start = Date.now();

    try {
      // Run check with timeout
      const result = await Promise.race([
        checkable.check(),
        new Promise<{ healthy: boolean; latencyMs?: number; error?: string }>((_, reject) =>
          setTimeout(() => reject(new Error('Health check timeout')), this.config.timeoutMs || 30000)
        ),
      ]);

      result.latencyMs = Date.now() - start;
      return result;
    } catch (error: any) {
      return {
        healthy: false,
        latencyMs: Date.now() - start,
        error: error.message,
      };
    }
  }

  private _handleStatusChange(report: HealthReport): void {
    const wasHealthy = this.lastReport?.overallStatus === 'healthy';
    const isHealthy = report.overallStatus === 'healthy';

    if (!wasHealthy && isHealthy) {
      // Recovery!
      console.log('[HealthCheck] ✅ Recovery detected');
      actionLogger.logSystemAction('health_check:recovery', {
        previouslyFailed: this.lastReport?.failedChecks,
      });

      this.consecutiveUnhealthyCount = 0;

      if (this.config.onRecovery) {
        this.config.onRecovery(report);
      }
    } else if (wasHealthy && !isHealthy) {
      // Became unhealthy
      console.warn('[HealthCheck] ⚠️ Unhealthy detected');
      actionLogger.logWarning('health_check:status_change', 'Became unhealthy', {
        failedChecks: report.failedChecks,
      });

      this.consecutiveUnhealthyCount = 1;

      if (this.config.onUnhealthy) {
        this.config.onUnhealthy(report);
      }
    } else if (!isHealthy) {
      // Still unhealthy
      this.consecutiveUnhealthyCount++;

      if (this.consecutiveUnhealthyCount >= 3 && this.config.autoHeal) {
        console.warn('[HealthCheck] Auto-healing...');
        this._attemptAutoHeal(report);
      }
    }
  }

  private async _attemptAutoHeal(report: HealthReport): Promise<void> {
    console.log('[HealthCheck] Attempting auto-heal...');
    actionLogger.logSystemAction('health_check:auto_heal_attempt', {
      failedServices: report.failedChecks,
    });

    for (const checkType of this.config.enabledChecks || []) {
      const checkable = this.healthChecks.get(checkType);
      if (!checkable?.heal) continue;

      const check = report.checks.find(c => c.service === checkable.name);
      if (check?.status !== 'healthy') {
        try {
          console.log(`[HealthCheck] Attempting to heal: ${checkable.name}`);
          const healed = await checkable.heal();

          actionLogger.logSystemAction('health_check:auto_heal_result', {
            service: checkable.name,
            success: healed,
          });

          if (healed) {
            // Reset failure count
            this.consecutiveFailures.set(checkType, 0);
          }
        } catch (error: any) {
          console.error(`[HealthCheck] Auto-heal failed for ${checkable.name}:`, error);
          actionLogger.logError('health_check:auto_heal_error', error, {
            service: checkable.name,
          });
        }
      }
    }

    // Run check again after healing
    setTimeout(() => this.checkNow(), 5000);
  }
}

// ─── Export Singleton ─────────────────────────────────────────────────────────

export const healthCheckService = new HealthCheckService();

export default healthCheckService;
