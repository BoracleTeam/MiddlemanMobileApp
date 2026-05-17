/**
 * RingBuffer.ts
 *
 * Hàng đợi vòng (Circular Queue) với kích thước cố định.
 * Khi buffer đầy, item mới sẽ ghi đè item cũ nhất.
 *
 * Ưu điểm:
 * - Không bao giờ grow vượt maxSize → tránh memory leak
 * - O(1) cho cả push và getAll
 * - Không cấp phát bộ nhớ mới khi ghi đè
 *
 * Sử dụng:
 * ```typescript
 * const buffer = new RingBuffer<BoraclePayload>(1000);
 * buffer.push(payload);
 * const all = buffer.getAll();
 * const size = buffer.length;
 * const isFull = buffer.isFull();
 * ```
 */

export class RingBuffer<T> {
  private buffer: (T | undefined)[];
  private head = 0;      // Vị trí ghi tiếp theo
  private tail = 0;      // Vị trí đọc tiếp theo
  private _length = 0;
  private readonly maxSize: number;

  constructor(maxSize: number) {
    if (maxSize <= 0) {
      throw new Error('RingBuffer: maxSize must be positive');
    }
    this.maxSize = maxSize;
    this.buffer = new Array(maxSize);
  }

  /**
   * Thêm item vào buffer.
   * Nếu buffer đầy, item cũ nhất sẽ bị ghi đè.
   * @returns Item bị evicted, hoặc undefined nếu không có item nào bị ghi đè
   */
  push(item: T): T | undefined {
    const evicted = this.buffer[this.head];

    if (this._length === this.maxSize) {
      // Buffer đầy - ghi đè item cũ nhất (tail)
      this.buffer[this.head] = item;
      this.head = (this.head + 1) % this.maxSize;
      this.tail = (this.tail + 1) % this.maxSize;
      return evicted;
    } else {
      // Buffer chưa đầy
      this.buffer[this.head] = item;
      this.head = (this.head + 1) % this.maxSize;
      this._length++;
      return undefined;
    }
  }

  /**
   * Lấy tất cả items theo thứ tự (từ cũ đến mới)
   */
  getAll(): T[] {
    if (this._length === 0) return [];

    const result: T[] = [];
    let index = this.tail;
    for (let i = 0; i < this._length; i++) {
      const item = this.buffer[index];
      if (item !== undefined) {
        result.push(item);
      }
      index = (index + 1) % this.maxSize;
    }
    return result;
  }

  /**
   * Lấy N items mới nhất
   */
  getLatest(count: number): T[] {
    if (this._length === 0 || count <= 0) return [];

    const all = this.getAll();
    return all.slice(Math.max(0, all.length - count));
  }

  /**
   * Drain (lấy và xóa) N items đầu tiên
   * @returns Items được drain theo thứ tự cũ → mới
   */
  drain(count: number): T[] {
    if (this._length === 0 || count <= 0) return [];

    const result: T[] = [];
    const toDrain = Math.min(count, this._length);

    for (let i = 0; i < toDrain; i++) {
      const item = this.buffer[this.tail];
      if (item !== undefined) {
        result.push(item);
      }
      this.buffer[this.tail] = undefined;
      this.tail = (this.tail + 1) % this.maxSize;
      this._length--;
    }

    return result;
  }

  /**
   * Peek (đọc không xóa) item cũ nhất mà không xóa
   */
  peek(): T | undefined {
    if (this._length === 0) return undefined;
    return this.buffer[this.tail];
  }

  /**
   * Peek item mới nhất mà không xóa
   */
  peekLast(): T | undefined {
    if (this._length === 0) return undefined;
    const lastIndex = (this.head - 1 + this.maxSize) % this.maxSize;
    return this.buffer[lastIndex];
  }

  /**
   * Xóa toàn bộ buffer
   */
  clear(): void {
    this.buffer = new Array(this.maxSize);
    this.head = 0;
    this.tail = 0;
    this._length = 0;
  }

  /**
   * Số lượng items hiện tại
   */
  get length(): number {
    return this._length;
  }

  /**
   * Kích thước tối đa của buffer
   */
  get capacity(): number {
    return this.maxSize;
  }

  /**
   * Buffer có đầy không
   */
  isFull(): boolean {
    return this._length === this.maxSize;
  }

  /**
   * Buffer có rỗng không
   */
  isEmpty(): boolean {
    return this._length === 0;
  }

  /**
   * Tính toán kích thước ước tính theo bytes (cho memory monitoring)
   */
  estimateSizeBytes(estimator: (item: T) => number): number {
    let total = 0;
    let index = this.tail;
    for (let i = 0; i < this._length; i++) {
      const item = this.buffer[index];
      if (item !== undefined) {
        total += estimator(item);
      }
      index = (index + 1) % this.maxSize;
    }
    return total;
  }

  /**
   * Iterator để duyệt qua các items (từ cũ đến mới)
   */
  *[Symbol.iterator](): Iterator<T> {
    if (this._length === 0) return;
    let index = this.tail;
    for (let i = 0; i < this._length; i++) {
      const item = this.buffer[index];
      if (item !== undefined) {
        yield item;
      }
      index = (index + 1) % this.maxSize;
    }
  }
}

/**
 * Backpressure-aware RingBuffer với callback khi buffer gần đầy
 */
export interface BackpressureConfig<T> {
  highWaterMark: number;      // Ngưỡng cao (0-1): khi nào bắt đầu notify
  lowWaterMark: number;       // Ngưỡng thấp (0-1): khi nào resume
  onHighWater?: (buffer: RingBuffer<T>) => void;
  onLowWater?: (buffer: RingBuffer<T>) => void;
  onOverflow?: (evicted: T) => void;
}

export class BackpressureRingBuffer<T> extends RingBuffer<T> {
  private readonly config: Required<BackpressureConfig<T>>;
  private isHighWaterTriggered = false;

  constructor(maxSize: number, config: BackpressureConfig<T>) {
    super(maxSize);
    // Provide default no-op functions for optional callbacks
    this.config = {
      highWaterMark: config.highWaterMark ?? 0.8,
      lowWaterMark: config.lowWaterMark ?? 0.5,
      onHighWater: config.onHighWater ?? (() => {}),
      onLowWater: config.onLowWater ?? (() => {}),
      onOverflow: config.onOverflow ?? (() => {}),
    };
  }

  override push(item: T): T | undefined {
    const evicted = super.push(item);

    if (evicted !== undefined && this.config.onOverflow) {
      this.config.onOverflow(evicted);
    }

    this.checkBackpressure();
    return evicted;
  }

  private checkBackpressure(): void {
    const ratio = this.length / this.capacity;

    if (ratio >= this.config.highWaterMark && !this.isHighWaterTriggered) {
      this.isHighWaterTriggered = true;
      if (this.config.onHighWater) {
        this.config.onHighWater(this);
      }
    } else if (ratio <= this.config.lowWaterMark && this.isHighWaterTriggered) {
      this.isHighWaterTriggered = false;
      if (this.config.onLowWater) {
        this.config.onLowWater(this);
      }
    }
  }

  isBackpressureActive(): boolean {
    return this.isHighWaterTriggered;
  }

  getBackpressureRatio(): number {
    return this.length / this.capacity;
  }
}

export default RingBuffer;
