/**
 * BleRetryPolicy.ts
 *
 * Retry policy cho BLE operations.
 * Xử lý các tình huống ngoại lệ:
 * - Connection failed → Retry hay notify user?
 * - Device out of range → Auto-reconnect hay manual?
 * - Network error → Exponential backoff
 *
 * Sử dụng:
 * ```typescript
 * import { bleRetryPolicy } from '@/services/BleRetryPolicy';
 *
 * const result = await bleRetryPolicy.executeWithRetry(
 *   () => connectToDevice(deviceId),
 *   {
 *     maxRetries: 3,
 *     onRetry: (attempt, error) => {
 *       console.log(`Retry ${attempt}: ${error.message}`);
 *     }
 *   }
 * );
 * ```
 */

export type RetryStrategy = 'immediate' | 'linear' | 'exponential' | 'fibonacci';

export interface RetryOptions {
  /** Max retry attempts (default: 3) */
  maxRetries?: number;
  /** Initial delay in ms (default: 1000) */
  initialDelayMs?: number;
  /** Max delay in ms (default: 30000) */
  maxDelayMs?: number;
  /** Retry strategy (default: exponential) */
  strategy?: RetryStrategy;
  /** Function to determine if should retry */
  shouldRetry?: (error: Error, attempt: number) => boolean;
  /** Callback on retry */
  onRetry?: (attempt: number, error: Error, nextDelayMs: number) => void;
  /** Callback on final failure */
  onFailure?: (error: Error, attempts: number) => void;
  /** Callback on success */
  onSuccess?: (result: any, attempts: number) => void;
}

export interface RetryResult {
  success: boolean;
  result?: any;
  error?: Error;
  attempts: number;
  totalTimeMs: number;
}

class BleRetryPolicy {
  /**
   * Execute function with retry policy.
   */
  async executeWithRetry<T>(
    fn: () => Promise<T>,
    options: RetryOptions = {}
  ): Promise<RetryResult> {
    const {
      maxRetries = 3,
      initialDelayMs = 1000,
      maxDelayMs = 30000,
      strategy = 'exponential',
      shouldRetry,
      onRetry,
      onFailure,
      onSuccess,
    } = options;

    const startTime = Date.now();
    let lastError: Error | undefined;

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      try {
        const result = await fn();
        const totalTimeMs = Date.now() - startTime;

        if (attempt > 1 && onSuccess) {
          onSuccess(result, attempt);
        }

        return {
          success: true,
          result,
          attempts: attempt,
          totalTimeMs,
        };
      } catch (error: any) {
        lastError = error;
        console.warn(`[BleRetryPolicy] Attempt ${attempt} failed:`, error.message);

        // Check if should retry
        const canRetry = attempt <= maxRetries;
        const shouldContinue = shouldRetry
          ? shouldRetry(lastError, attempt)
          : canRetry;

        if (!shouldContinue) {
          console.warn('[BleRetryPolicy] Not retrying:', error.message);
          break;
        }

        // Calculate delay
        const delayMs = this.calculateDelay(attempt, initialDelayMs, maxDelayMs, strategy);

        if (onRetry && canRetry) {
          onRetry(attempt, lastError, delayMs);
        }

        // Wait before retry
        if (canRetry) {
          await this.sleep(delayMs);
        }
      }
    }

    const totalTimeMs = Date.now() - startTime;

    if (onFailure) {
      onFailure(lastError!, maxRetries + 1);
    }

    return {
      success: false,
      error: lastError,
      attempts: maxRetries + 1,
      totalTimeMs,
    };
  }

  /**
   * Calculate delay based on strategy.
   */
  private calculateDelay(
    attempt: number,
    initialDelayMs: number,
    maxDelayMs: number,
    strategy: RetryStrategy
  ): number {
    let delay: number;

    switch (strategy) {
      case 'immediate':
        delay = 0;
        break;

      case 'linear':
        delay = initialDelayMs * attempt;
        break;

      case 'exponential':
        delay = initialDelayMs * Math.pow(2, attempt - 1);
        break;

      case 'fibonacci':
        delay = initialDelayMs * this.fibonacci(attempt);
        break;

      default:
        delay = initialDelayMs * Math.pow(2, attempt - 1);
    }

    return Math.min(delay, maxDelayMs);
  }

  /**
   * Calculate fibonacci number.
   */
  private fibonacci(n: number): number {
    if (n <= 1) return 1;
    let a = 1,
      b = 1;
    for (let i = 2; i < n; i++) {
      const temp = a + b;
      a = b;
      b = temp;
    }
    return b;
  }

  /**
   * Sleep for ms milliseconds.
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Get default retry options for BLE connection.
   */
  static getBleConnectionDefaults(): RetryOptions {
    return {
      maxRetries: 3,
      initialDelayMs: 2000,
      maxDelayMs: 30000,
      strategy: 'exponential',
      shouldRetry: (error, attempt) => {
        // Don't retry for permanent errors
        const permanentErrors = [
          'DEVICE_NOT_FOUND',
          'PERMISSION_DENIED',
          'BLUETOOTH_DISABLED',
          'DEVICE_OFF',
        ];
        return !permanentErrors.some(e =>
          error.message.toUpperCase().includes(e)
        );
      },
    };
  }

  /**
   * Get default retry options for sync operations.
   */
  static getSyncDefaults(): RetryOptions {
    return {
      maxRetries: 5,
      initialDelayMs: 1000,
      maxDelayMs: 60000,
      strategy: 'exponential',
      shouldRetry: (error, attempt) => {
        // Don't retry for permanent errors
        const permanentErrors = [
          'UNAUTHORIZED',
          'FORBIDDEN',
          'NOT_FOUND',
          'INVALID_TOKEN',
        ];
        return !permanentErrors.some(e =>
          error.message.toUpperCase().includes(e)
        );
      },
    };
  }
}

export const bleRetryPolicy = new BleRetryPolicy();

// ─── Error Classification ────────────────────────────────────────────────────

export type BleErrorCategory =
  | 'connection'
  | 'permission'
  | 'hardware'
  | 'network'
  | 'timeout'
  | 'unknown';

export interface BleErrorInfo {
  category: BleErrorCategory;
  code: string;
  message: string;
  shouldRetry: boolean;
  shouldNotifyUser: boolean;
  userMessage: string;
}

/**
 * Classify BLE errors and provide user-friendly messages.
 */
export function classifyBleError(error: Error | string): BleErrorInfo {
  const message = typeof error === 'string' ? error : error.message;
  const upperMessage = message.toUpperCase();

  // Permission errors
  if (
    upperMessage.includes('PERMISSION') ||
    upperMessage.includes('DENIED') ||
    upperMessage.includes('UNAUTHORIZED')
  ) {
    return {
      category: 'permission',
      code: 'E_PERMISSION_DENIED',
      message,
      shouldRetry: false,
      shouldNotifyUser: true,
      userMessage: 'Bluetooth permission is required. Please enable it in Settings.',
    };
  }

  // Bluetooth disabled
  if (
    upperMessage.includes('DISABLED') ||
    upperMessage.includes('TURNED OFF') ||
    upperMessage.includes('BLUETOOTH OFF')
  ) {
    return {
      category: 'hardware',
      code: 'E_BLUETOOTH_DISABLED',
      message,
      shouldRetry: false,
      shouldNotifyUser: true,
      userMessage: 'Please turn on Bluetooth to connect to your device.',
    };
  }

  // Device out of range
  if (
    upperMessage.includes('RANGE') ||
    upperMessage.includes('TOO FAR') ||
    upperMessage.includes('SIGNAL') ||
    upperMessage.includes('UNREACHABLE')
  ) {
    return {
      category: 'connection',
      code: 'E_DEVICE_OUT_OF_RANGE',
      message,
      shouldRetry: true,
      shouldNotifyUser: true,
      userMessage: 'Device is out of range. Please move closer.',
    };
  }

  // Connection timeout
  if (
    upperMessage.includes('TIMEOUT') ||
    upperMessage.includes('TIMED OUT')
  ) {
    return {
      category: 'timeout',
      code: 'E_CONNECTION_TIMEOUT',
      message,
      shouldRetry: true,
      shouldNotifyUser: true,
      userMessage: 'Connection timed out. Retrying...',
    };
  }

  // Network errors (for sync)
  if (
    upperMessage.includes('NETWORK') ||
    upperMessage.includes('INTERNET') ||
    upperMessage.includes('ECONNREFUSED') ||
    upperMessage.includes('ENOTFOUND')
  ) {
    return {
      category: 'network',
      code: 'E_NETWORK_ERROR',
      message,
      shouldRetry: true,
      shouldNotifyUser: false,
      userMessage: 'Network error. Will retry when connection is available.',
    };
  }

  // Device not found
  if (
    upperMessage.includes('NOT FOUND') ||
    upperMessage.includes('NOT_FOUND') ||
    upperMessage.includes('DEVICE OFF')
  ) {
    return {
      category: 'connection',
      code: 'E_DEVICE_NOT_FOUND',
      message,
      shouldRetry: false,
      shouldNotifyUser: true,
      userMessage: 'Device not found. Please check if the device is on.',
    };
  }

  // Unknown error
  return {
    category: 'unknown',
    code: 'E_UNKNOWN',
    message,
    shouldRetry: true,
    shouldNotifyUser: false,
    userMessage: 'An unexpected error occurred. Please try again.',
  };
}
