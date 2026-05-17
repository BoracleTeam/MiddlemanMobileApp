/**
 * HealthCheckService.ts
 * Stub version
 */

export type HealthStatus = 'healthy' | 'degraded' | 'unhealthy';
export type HealthCheckType = 'ble' | 'sqlite' | 'network' | 'backend';
export type HealthCheckable = { name: string; check: () => Promise<HealthCheckResult> };

export interface HealthCheckResult {
  status: HealthStatus;
  latencyMs?: number;
  error?: string;
  details?: Record<string, any>;
}

export interface HealthReport {
  overall: HealthStatus;
  timestamp: number;
  checks: Record<HealthCheckType, HealthCheckResult>;
}

export interface HealthCheckConfig {
  intervalMs: number;
  timeoutMs: number;
  enabled: boolean;
}

class HealthCheckServiceStub {
  private checks: Map<HealthCheckType, () => Promise<HealthCheckResult>> = new Map();

  async initialize(): Promise<void> {
    console.log('[HealthCheckService] Stub init');
  }

  async runCheck(type: HealthCheckType): Promise<HealthCheckResult> {
    return { status: 'healthy', latencyMs: 0 };
  }

  async runAll(): Promise<HealthReport> {
    return {
      overall: 'healthy',
      timestamp: Date.now(),
      checks: {
        ble: { status: 'healthy' },
        sqlite: { status: 'healthy' },
        network: { status: 'healthy' },
        backend: { status: 'healthy' },
      },
    };
  }

  onReport(callback: (report: HealthReport) => void): () => void {
    return () => {};
  }
}

export const healthCheckService = new HealthCheckServiceStub();
