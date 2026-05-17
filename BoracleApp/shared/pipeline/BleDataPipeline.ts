/**
 * BleDataPipeline.ts
 *
 * Buffer wrapper cho BLE data trong RAM.
 *
 * Lưu ý: Native (BleDatabaseHelper) đã ghi BLE vào SQLite rồi.
 * Class này chỉ dùng để buffer data trong RAM nếu cần display real-time
 * mà không cần ghi thêm vào SQLite.
 *
 * Nếu cần ghi thêm (manual input, etc.), dùng trực tiếp expoSqliteService.
 */

import type { BoraclePayload } from '@/domains/ble/adapters/gatt/shared';
import { RingBuffer, BackpressureRingBuffer } from '@/shared/buffer/RingBuffer';

export interface BleDataPipelineConfig {
  maxBufferSize: number;
  maxFlushIntervalMs: number;
  maxBufferCapacity: number;
  maxBatchBytes: number;
  backpressureHighWaterMark: number;
  backpressureLowWaterMark: number;
  userId?: string | null;
}

const DEFAULT_CONFIG: BleDataPipelineConfig = {
  maxBufferSize: 100,
  maxFlushIntervalMs: 500,
  maxBufferCapacity: 5000,
  maxBatchBytes: 500_000,
  backpressureHighWaterMark: 0.8,
  backpressureLowWaterMark: 0.5,
  userId: null,
};

export class BleDataPipeline {
  private readonly config: BleDataPipelineConfig;
  private buffer: BackpressureRingBuffer<BoraclePayload>;
  private pendingBuffer: BoraclePayload[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private isDestroyed = false;

  private metrics = {
    totalReceived: 0,
    totalEvicted: 0,
    backpressureEvents: 0,
  };

  private onBackpressureChange?: (isActive: boolean, ratio: number) => void;

  constructor(config: Partial<BleDataPipelineConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };

    this.buffer = new BackpressureRingBuffer<BoraclePayload>(
      this.config.maxBufferCapacity,
      {
        highWaterMark: this.config.backpressureHighWaterMark,
        lowWaterMark: this.config.backpressureLowWaterMark,
        onHighWater: () => this.handleBackpressureHigh(),
        onLowWater: () => this.handleBackpressureLow(),
        onOverflow: (item) => {
          this.metrics.totalEvicted++;
        },
      }
    );

    this.scheduleFlushTimer();
    console.info('[BleDataPipeline] Initialized (display-only mode - no SQLite writes)');
  }

  async push(payload: BoraclePayload): Promise<void> {
    if (this.isDestroyed) return;
    this.metrics.totalReceived++;
    this.buffer.push(payload);
  }

  async pushBatch(payloads: BoraclePayload[]): Promise<void> {
    if (this.isDestroyed || payloads.length === 0) return;
    this.metrics.totalReceived += payloads.length;
    for (const payload of payloads) {
      this.buffer.push(payload);
    }
  }

  async pushBatchOptimized(payloads: BoraclePayload[]): Promise<void> {
    if (this.isDestroyed || payloads.length === 0) return;
    this.metrics.totalReceived += payloads.length;
    const estimatedBytes = this.estimateBatchBytes(payloads);
    if (estimatedBytes > this.config.maxBatchBytes) {
      const chunkSize = Math.ceil(payloads.length / Math.ceil(estimatedBytes / this.config.maxBatchBytes));
      for (let i = 0; i < payloads.length; i += chunkSize) {
        const chunk = payloads.slice(i, i + chunkSize);
        for (const p of chunk) {
          this.buffer.push(p);
        }
      }
    } else {
      for (const p of payloads) {
        this.buffer.push(p);
      }
    }
  }

  /**
   * No-op: BLE data đã được Native ghi vào SQLite rồi.
   * Giữ method này để tương thích ngược nếu cần.
   */
  async flush(): Promise<number> {
    // No-op: Native đã ghi rồi
    return 0;
  }

  drainToPending(): number {
    const items = this.buffer.drain(this.config.maxBufferSize);
    this.pendingBuffer.push(...items);
    return items.length;
  }

  setUserId(userId: string | null): void {
    console.info('[BleDataPipeline] UserId set (display-only):', userId);
  }

  setCallbacks(callbacks: {
    onBackpressureChange?: (isActive: boolean, ratio: number) => void;
    onFlush?: (count: number, durationMs: number) => void;
    onOverflow?: (evicted: BoraclePayload) => void;
  }): void {
    this.onBackpressureChange = callbacks.onBackpressureChange;
  }

  getMetrics() {
    return {
      ...this.metrics,
      bufferLength: this.buffer.length,
      bufferCapacity: this.buffer.capacity,
      pendingLength: this.pendingBuffer.length,
      isBackpressureActive: this.buffer.isBackpressureActive(),
      backpressureRatio: this.buffer.getBackpressureRatio(),
    };
  }

  getPendingCount(): number {
    return this.pendingBuffer.length;
  }

  isActive(): boolean {
    return !this.isDestroyed;
  }

  async destroy(): Promise<void> {
    if (this.isDestroyed) return;
    console.info('[BleDataPipeline] Destroying...');
    this.isDestroyed = true;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    console.info('[BleDataPipeline] Destroyed');
  }

  private scheduleFlushTimer(): void {
    if (this.isDestroyed) return;
    this.flushTimer = setTimeout(async () => {
      await this.tick();
      this.scheduleFlushTimer();
    }, this.config.maxFlushIntervalMs);
  }

  private async tick(): Promise<void> {
    if (this.isDestroyed) return;
    this.drainToPending();
  }

  private handleBackpressureHigh(): void {
    this.metrics.backpressureEvents++;
    console.warn('[BleDataPipeline] Backpressure HIGH:', {
      ratio: this.buffer.getBackpressureRatio(),
      bufferLength: this.buffer.length,
    });
    this.onBackpressureChange?.(true, this.buffer.getBackpressureRatio());
  }

  private handleBackpressureLow(): void {
    console.info('[BleDataPipeline] Backpressure LOW');
    this.onBackpressureChange?.(false, this.buffer.getBackpressureRatio());
  }

  private estimateBatchBytes(payloads: BoraclePayload[]): number {
    let total = 0;
    for (const p of payloads) {
      total += JSON.stringify(p).length * 2;
    }
    return total;
  }
}

let pipelineInstance: BleDataPipeline | null = null;

export function getBleDataPipeline(): BleDataPipeline {
  if (!pipelineInstance) {
    pipelineInstance = new BleDataPipeline();
  }
  return pipelineInstance;
}

export function resetBleDataPipeline(config?: Partial<BleDataPipelineConfig>): void {
  if (pipelineInstance) {
    pipelineInstance.destroy().catch(console.error);
  }
  pipelineInstance = new BleDataPipeline(config);
}

export function useBleDataPipeline(): BleDataPipeline {
  return getBleDataPipeline();
}

/**
 * @deprecated BLE data được Native ghi vào SQLite rồi.
 * Không cần subscribe ở JS nữa trừ khi cần display real-time.
 * Nếu cần display real-time, dùng NativeBleService.onBleDataReceived().
 */
export function startBleDataPipelineSubscription(): () => void {
  console.warn('[BleDataPipeline] startBleDataPipelineSubscription is deprecated. BLE data is written by Native.');
  return () => {};
}

export default BleDataPipeline;
