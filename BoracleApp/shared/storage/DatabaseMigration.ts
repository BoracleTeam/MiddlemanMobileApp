/**
 * Database migration and initialization logic using Expo SQLite.
 * Handles schema versioning, table creation, and index setup.
 */

import { expoSqliteService } from '@/services/ExpoSqliteService';
import {
  CREATE_OFFLINE_QUEUE_TABLE,
  CREATE_SYNC_CONFLICTS_TABLE,
  CREATE_ACTION_LOGS_TABLE,
  CREATE_HEALTH_ANALYTICS_TABLE,
  CREATE_ANALYTICS_DOWNSAMPLE_STATE_TABLE,
  HEALTH_ANALYTICS_TABLE,
  ANALYTICS_DOWNSAMPLE_STATE_TABLE,
} from './DatabaseSchema';

export class DatabaseMigration {
  private static sharedInitialized = false;
  private static sharedInitPromise: Promise<void> | null = null;

  /**
   * Initialize database with schema.
   * Safe to call multiple times (idempotent).
   */
  async init(): Promise<void> {
    if (DatabaseMigration.sharedInitialized) return;
    if (DatabaseMigration.sharedInitPromise) {
      await DatabaseMigration.sharedInitPromise;
      return;
    }

    DatabaseMigration.sharedInitPromise = this.initInternal();
    await DatabaseMigration.sharedInitPromise;
  }

  private async initInternal(): Promise<void> {
    try {
      // Initialize expo-sqlite (creates tables if not exist)
      await expoSqliteService.init();

      // Create additional system service tables
      await this.createSystemServiceTables();

      // Seed demo data if empty
      await this.seedDemoPayloadsIfEmpty();

      DatabaseMigration.sharedInitialized = true;
      console.log('[DatabaseMigration] Schema initialized successfully via Expo SQLite');
    } catch (e) {
      DatabaseMigration.sharedInitialized = false;
      console.error('[DatabaseMigration] Failed to initialize schema:', e);
      throw e;
    } finally {
      DatabaseMigration.sharedInitPromise = null;
    }
  }

  /**
   * Create system service tables (offline_queue, sync_conflicts, action_logs)
   */
  private async createSystemServiceTables(): Promise<void> {
    try {
      // Create offline_queue table
      await expoSqliteService.executeSql(CREATE_OFFLINE_QUEUE_TABLE);
      console.log('[DatabaseMigration] Created offline_queue table');

      // Create sync_conflicts table
      await expoSqliteService.executeSql(CREATE_SYNC_CONFLICTS_TABLE);
      console.log('[DatabaseMigration] Created sync_conflicts table');

      // Create action_logs table
      await expoSqliteService.executeSql(CREATE_ACTION_LOGS_TABLE);
      console.log('[DatabaseMigration] Created action_logs table');

      // Create health_analytics table
      await expoSqliteService.executeSql(CREATE_HEALTH_ANALYTICS_TABLE);
      console.log('[DatabaseMigration] Created health_analytics table');

      // Create analytics_downsample_state table
      await expoSqliteService.executeSql(CREATE_ANALYTICS_DOWNSAMPLE_STATE_TABLE);
      console.log('[DatabaseMigration] Created analytics_downsample_state table');

      // Create indexes
      const indexes = [
        'CREATE INDEX IF NOT EXISTS idx_queue_status ON offline_queue(status)',
        'CREATE INDEX IF NOT EXISTS idx_queue_timestamp ON offline_queue(timestamp)',
        'CREATE INDEX IF NOT EXISTS idx_conflicts_status ON sync_conflicts(status)',
        'CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON action_logs(timestamp)',
        'CREATE INDEX IF NOT EXISTS idx_logs_level ON action_logs(level)',
        'CREATE INDEX IF NOT EXISTS idx_logs_session ON action_logs(session_id)',
        // Health Analytics Indexes
        `CREATE INDEX IF NOT EXISTS idx_analytics_lookup ON ${HEALTH_ANALYTICS_TABLE}(metric_key, period_type, period_start)`,
        `CREATE INDEX IF NOT EXISTS idx_analytics_period ON ${HEALTH_ANALYTICS_TABLE}(period_type, period_start)`,
        `CREATE INDEX IF NOT EXISTS idx_analytics_metric_period ON ${HEALTH_ANALYTICS_TABLE}(metric_key, period_start)`,
        `CREATE INDEX IF NOT EXISTS idx_downsample_state ON ${ANALYTICS_DOWNSAMPLE_STATE_TABLE}(metric_key, period_type)`,
      ];

      for (const indexSql of indexes) {
        await expoSqliteService.executeSql(indexSql);
      }

      console.log('[DatabaseMigration] Created system service indexes');
    } catch (e) {
      console.error('[DatabaseMigration] Failed to create system service tables:', e);
      // Don't throw - tables might already exist
    }
  }

  /**
   * Get database instance - returns expo-sqlite service
   */
  getDatabase() {
    return expoSqliteService;
  }

  /**
   * Check if database is initialized.
   */
  isInitialized(): boolean {
    return DatabaseMigration.sharedInitialized || expoSqliteService.isReady();
  }

  private async seedDemoPayloadsIfEmpty(): Promise<void> {
    try {
      // Check if we have data
      const count = await expoSqliteService.getUnsyncedCount(undefined);
      if (count > 0) {
        console.log('[DatabaseMigration] Database already has data, skipping seed');
        return;
      }

      const now = Date.now();
      const deviceId = 'demo-health-device-001';
      const deviceName = 'Boracle Demo Watch';

      const heartRateSamples = [
        68, 70, 72, 74, 71, 76, 79, 81, 78, 75, 73, 69, 67, 72, 77, 80, 84, 82,
        79, 76, 74, 71, 69, 73, 78, 81, 85, 83, 80, 77, 75, 72,
      ];
      const bloodPressureSamples = [
        { sys: 118, dia: 76, map: 90 },
        { sys: 120, dia: 78, map: 92 },
        { sys: 121, dia: 79, map: 93 },
        { sys: 119, dia: 77, map: 91 },
        { sys: 123, dia: 80, map: 94 },
        { sys: 125, dia: 81, map: 96 },
        { sys: 124, dia: 80, map: 95 },
        { sys: 122, dia: 79, map: 94 },
        { sys: 120, dia: 77, map: 92 },
        { sys: 118, dia: 76, map: 90 },
        { sys: 117, dia: 75, map: 89 },
        { sys: 119, dia: 76, map: 91 },
        { sys: 121, dia: 78, map: 93 },
        { sys: 123, dia: 79, map: 94 },
        { sys: 124, dia: 81, map: 96 },
        { sys: 122, dia: 79, map: 93 },
      ];
      const spo2Samples = [
        98, 99, 98, 97, 98, 99, 99, 98, 97, 98, 99, 98, 99, 97, 98, 99, 98, 97,
        98, 99,
      ];
      const temperatureSamples = [
        36.5, 36.6, 36.7, 36.8, 36.7, 36.6, 36.5, 36.4, 36.5, 36.6, 36.7, 36.8,
        36.7, 36.6, 36.5, 36.4, 36.5, 36.6,
      ];

      const payloads: any[] = [];

      heartRateSamples.forEach((value, index) => {
        payloads.push({
          device_id: deviceId,
          device_name: deviceName,
          metric_type: 'HEART_RATE',
          payload: {
            value,
            secondary_values: {
              flags: 0,
              backend_derivation_hints: ['DEMO_SEED'],
            },
          },
          unit: 'bpm',
          timestamp: now - index * 2 * 60 * 60 * 1000,
        });
      });

      bloodPressureSamples.forEach((sample, index) => {
        const ts = now - index * 24 * 60 * 60 * 1000;
        payloads.push({
          device_id: deviceId,
          device_name: deviceName,
          metric_type: 'BLOOD_PRESSURE',
          payload: {
            value: sample.sys,
            secondary_values: {
              flags: 0,
              systolic_mmHg: sample.sys,
              diastolic_mmHg: sample.dia,
              map_mmHg: sample.map,
              note: 'DEMO_SEED',
            },
          },
          unit: 'mmHg',
          timestamp: ts,
        });
      });

      spo2Samples.forEach((value, index) => {
        const ts = now - index * 12 * 60 * 60 * 1000;
        payloads.push({
          device_id: deviceId,
          device_name: deviceName,
          metric_type: 'SPO2',
          payload: {
            value,
            secondary_values: {
              flags: 0,
              pulse_rate_bpm: 64 + (index % 5),
              note: 'DEMO_SEED',
            },
          },
          unit: '%',
          timestamp: ts,
        });
      });

      temperatureSamples.forEach((value, index) => {
        const ts = now - index * 12 * 60 * 60 * 1000;
        payloads.push({
          device_id: deviceId,
          device_name: deviceName,
          metric_type: 'TEMPERATURE',
          payload: {
            value,
            secondary_values: { flags: 0, note: 'DEMO_SEED' },
          },
          unit: 'Celsius',
          timestamp: ts,
        });
      });

      // Batch insert via expo-sqlite
      await expoSqliteService.batchInsert(payloads, '');

      console.log(`[DatabaseMigration] Seeded ${payloads.length} demo payloads`);
    } catch (e) {
      console.error('[DatabaseMigration] Seed demo payloads failed:', e);
    }
  }
}
