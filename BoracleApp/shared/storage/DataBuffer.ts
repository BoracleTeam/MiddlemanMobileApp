import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';

export class DataBuffer {
  private items: BoraclePayload[] = [];
  constructor(private readonly maxSize = 5000) {}
  push(item: BoraclePayload) {
    this.items.push(item);
    if (this.items.length > this.maxSize) {
      this.items.splice(0, this.items.length - this.maxSize);
    }
  }
  size() {
    return this.items.length;
  }
  drainBatch(batchSize: number) {
    if (batchSize <= 0) return [];
    return this.items.splice(0, batchSize);
  }
  prepend(items: BoraclePayload[]) {
    this.items = [...items, ...this.items].slice(0, this.maxSize);
  }
}
