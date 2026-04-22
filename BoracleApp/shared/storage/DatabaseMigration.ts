/**
 * Database migration and initialization logic.
 * Handles schema versioning, table creation, and index setup.
 */

import { openDatabaseAsync } from "expo-sqlite";
import {
  CREATE_INDEXES,
  CREATE_PAYLOADS_TABLE,
  CREATE_SYNC_RUNTIME_STATE_TABLE,
  CREATE_USER_PROFILES_TABLE,
  DATABASE_NAME,
} from "./DatabaseSchema";

export class DatabaseMigration {
  private static sharedDb: Awaited<
    ReturnType<typeof openDatabaseAsync>
  > | null = null;
  private static sharedInitPromise: Promise<void> | null = null;
  private static sharedInitialized = false;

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

    DatabaseMigration.sharedInitPromise = (async () => {
      try {
        if (!DatabaseMigration.sharedDb) {
          DatabaseMigration.sharedDb = await openDatabaseAsync(DATABASE_NAME);
        }

        const db = this.getDatabase();
        // Create payloads table
        await db.execAsync(CREATE_PAYLOADS_TABLE);
        // Create user profiles table
        await db.execAsync(CREATE_USER_PROFILES_TABLE);
        // Create sync runtime state table
        await db.execAsync(CREATE_SYNC_RUNTIME_STATE_TABLE);

        // Backfill new columns for existing installations.
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE user_profiles ADD COLUMN avatar_uri TEXT",
        );
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE user_profiles ADD COLUMN gender TEXT",
        );
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE user_profiles ADD COLUMN date_of_birth TEXT",
        );
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE user_profiles ADD COLUMN password_hash TEXT",
        );
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE user_profiles ADD COLUMN height REAL",
        );
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE user_profiles ADD COLUMN weight REAL",
        );
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE user_profiles ADD COLUMN goal TEXT",
        );
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE payloads ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0",
        );
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE payloads ADD COLUMN quarantined_at INTEGER",
        );
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE payloads ADD COLUMN quarantine_reason TEXT",
        );
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE payloads ADD COLUMN last_error_code TEXT",
        );
        await this.execIgnoreDuplicateColumn(
          "ALTER TABLE payloads ADD COLUMN last_error_message TEXT",
        );

        // Create indexes
        for (const indexQuery of CREATE_INDEXES) {
          await db.execAsync(indexQuery);
        }

        await this.seedDemoPayloadsIfEmpty();

        DatabaseMigration.sharedInitialized = true;
        console.log("[DatabaseMigration] Schema initialized successfully");
      } catch (e) {
        console.error("[DatabaseMigration] Failed to initialize schema:", e);
        throw e;
      } finally {
        DatabaseMigration.sharedInitPromise = null;
      }
    })();

    await DatabaseMigration.sharedInitPromise;
  }

  /**
   * Get database instance for raw operations.
   * Use sparingly - prefer using repository classes instead.
   */
  getDatabase() {
    if (!DatabaseMigration.sharedDb) {
      throw new Error(
        "[DatabaseMigration] Database has not been opened. Call init() first.",
      );
    }
    return DatabaseMigration.sharedDb;
  }

  /**
   * Check if database is initialized.
   */
  isInitialized(): boolean {
    return DatabaseMigration.sharedInitialized;
  }

  private async execIgnoreDuplicateColumn(sql: string): Promise<void> {
    try {
      const db = DatabaseMigration.sharedDb;
      if (!db) {
        throw new Error(
          "[DatabaseMigration] Database has not been opened. Call init() first.",
        );
      }
      await db.execAsync(sql);
    } catch (e) {
      const message = String(e);
      if (!message.includes("duplicate column name")) {
        throw e;
      }
    }
  }

  private async seedDemoPayloadsIfEmpty(): Promise<void> {
    const db = DatabaseMigration.sharedDb;
    if (!db) {
      throw new Error(
        "[DatabaseMigration] Database has not been opened. Call init() first.",
      );
    }

    const countRow = await db.getFirstAsync<{ cnt: number }>(`
      SELECT COUNT(*) as cnt
      FROM payloads
      WHERE deleted_at IS NULL
    `);
    const existingCount = countRow?.cnt ?? 0;

    if (existingCount > 0) return;

    const now = Date.now();
    const deviceId = "demo-health-device-001";
    const deviceName = "Boracle Demo Watch";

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

    const rowsToInsert: [
      string,
      string,
      string,
      string,
      string,
      number,
      number,
    ][] = [];

    heartRateSamples.forEach((value, index) => {
      rowsToInsert.push([
        deviceId,
        deviceName,
        "HEART_RATE",
        JSON.stringify({
          value,
          secondary_values: {
            flags: 0,
            backend_derivation_hints: ["DEMO_SEED"],
          },
        }),
        "bpm",
        now - index * 2 * 60 * 60 * 1000,
        now - index * 2 * 60 * 60 * 1000,
      ]);
    });

    bloodPressureSamples.forEach((sample, index) => {
      const ts = now - index * 24 * 60 * 60 * 1000;
      rowsToInsert.push([
        deviceId,
        deviceName,
        "BLOOD_PRESSURE",
        JSON.stringify({
          value: sample.sys,
          secondary_values: {
            flags: 0,
            systolic_mmHg: sample.sys,
            diastolic_mmHg: sample.dia,
            map_mmHg: sample.map,
            note: "DEMO_SEED",
          },
        }),
        "mmHg",
        ts,
        ts,
      ]);
    });

    spo2Samples.forEach((value, index) => {
      const ts = now - index * 12 * 60 * 60 * 1000;
      rowsToInsert.push([
        deviceId,
        deviceName,
        "SPO2",
        JSON.stringify({
          value,
          secondary_values: {
            flags: 0,
            pulse_rate_bpm: 64 + (index % 5),
            note: "DEMO_SEED",
          },
        }),
        "%",
        ts,
        ts,
      ]);
    });

    temperatureSamples.forEach((value, index) => {
      const ts = now - index * 12 * 60 * 60 * 1000;
      rowsToInsert.push([
        deviceId,
        deviceName,
        "TEMPERATURE",
        JSON.stringify({
          value,
          secondary_values: { flags: 0, note: "DEMO_SEED" },
        }),
        "Celsius",
        ts,
        ts,
      ]);
    });

    const insertSql = `
      INSERT INTO payloads (
        device_id,
        device_name,
        metric_type,
        payload_json,
        unit,
        timestamp,
        synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    await db.withTransactionAsync(async () => {
      for (const row of rowsToInsert) {
        await db.runAsync(
          insertSql,
          row[0],
          row[1],
          row[2],
          row[3],
          row[4],
          row[5],
          row[6],
        );
      }
    });

    console.log(
      `[DatabaseMigration] Seeded ${rowsToInsert.length} demo payloads`,
    );
  }
}
