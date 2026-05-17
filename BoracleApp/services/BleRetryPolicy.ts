/**
 * BleRetryPolicy.ts
 * Stub version
 */

export type RetryStrategy = 'immediate' | 'linear' | 'exponential' | 'fibonacci';
export type BleErrorCategory = 'CONNECTION' | 'DISCOVERY' | 'READ' | 'WRITE' | 'NOTIFICATION' | 'PERMISSION' | 'UNKNOWN';

export interface RetryOptions {
  strategy?: RetryStrategy;
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export interface RetryResult {
  success: boolean;
  attemptCount: number;
  totalTimeMs: number;
  error?: Error;
}

export interface BleErrorInfo {
  category: BleErrorCategory;
  isRetryable: boolean;
  userMessage: string;
}

export const bleRetryPolicy = {
  async execute<T>(
    fn: () => Promise<T>,
    options: RetryOptions = {}
  ): Promise<RetryResult> {
    try {
      const result = await fn();
      return { success: true, attemptCount: 1, totalTimeMs: 0, result } as any;
    } catch (error) {
      return { success: false, attemptCount: 1, totalTimeMs: 0, error: error as Error };
    }
  },
};

export function classifyBleError(error: any): BleErrorInfo {
  return {
    category: 'UNKNOWN',
    isRetryable: false,
    userMessage: 'An error occurred',
  };
}
