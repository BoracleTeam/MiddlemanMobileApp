/**
 * Database migration and initialization logic.
 * Handles schema versioning, table creation, and index setup.
 */

import { openDatabaseSync } from 'expo-sqlite';
import { DATABASE_NAME, DATABASE_VERSION, CREATE_PAYLOADS_TABLE, CREATE_INDEXES } from './DatabaseSchema';

export class DatabaseMigration {
  private db: ReturnType<typeof openDatabaseSync>;
  private initialized = false;

  constructor() {
    this.db = openDatabaseSync(DATABASE_NAME);
  }

  /**
   * Initialize database with schema.
   * Safe to call multiple times (idempotent).
   */
  async init(): Promise<void> {
    if (this.initialized) return;

    try {
      // Create payloads table
      this.db.execSync(CREATE_PAYLOADS_TABLE);

      // Create indexes
      for (const indexQuery of CREATE_INDEXES) {
        this.db.execSync(indexQuery);
      }

      this.initialized = true;
      console.log('[DatabaseMigration] Schema initialized successfully');
    } catch (e) {
      console.error('[DatabaseMigration] Failed to initialize schema:', e);
      throw e;
    }
  }

  /**
   * Get database instance for raw operations.
   * Use sparingly - prefer using repository classes instead.
   */
  getDatabase() {
    return this.db;
  }

  /**
   * Check if database is initialized.
   */
  isInitialized(): boolean {
    return this.initialized;
  }
}
