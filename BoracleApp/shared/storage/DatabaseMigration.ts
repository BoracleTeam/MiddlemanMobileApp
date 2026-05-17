/**
 * DatabaseMigration.ts
 * Stub version - no native dependencies
 */

export class DatabaseMigration {
  static async migrate(): Promise<void> {}
  static async isInitialized(): Promise<boolean> { return true; }
  static async getVersion(): Promise<number> { return 1; }
}
