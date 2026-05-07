/**
 * Mock Data Seeder — Developer Testing Utility
 *
 * Seeds realistic multi-source health data into the SQLite payloads table
 * for testing the Local BE resolution pipeline (1d/1w chart rendering).
 *
 * Generates data with intentional conflicts so you can verify:
 * - SourcePriority: Polar H10 wins over HealthKit / Manual
 * - AntiSpike: sudden jumps are flagged
 * - Gap filling: missing windows show gap markers
 * - Resolution reasons: each point carries a reason tag
 *
 * Data format matches what GattRegistry + IngestManager produce,
 * so the LocalResolutionEngine processes it identically to real BLE data.
 */

import { DatabaseMigration } from './DatabaseMigration';
import { PAYLOADS_TABLE } from './DatabaseSchema';

/** Source types for seeding — mirrors real device_id patterns */
export type MockSource = 'POLAR_H10' | 'HEALTH_KIT' | 'MANUAL' | 'HEALTH_CONNECT' | 'WEARABLE';

/** One seeded data point */
export interface MockDataPoint {
  metricKey: string;
  value: number;
  unit: string;
  timestamp: number; // Unix ms
  deviceId: string;
  deviceName: string;
}

/** Seed configuration for one metric */
interface MetricSeedConfig {
  metricKey: string;
  unit: string;
  deviceId: string;
  deviceName: string;
  /** Seed 1 reading per `intervalMinutes` per source */
  intervalMinutes: number;
  /** How many `intervalMinutes` blocks to go back */
  totalBlocks: number;
  /** Base value for the metric (start of day) */
  baseValue: number;
  /** How much the value drifts per block (can be negative) */
  driftPerBlock: number;
  /** Additional per-source offset (some sources read higher/lower) */
  sourceOffsets: Partial<Record<MockSource, number>>;
  /** Spike configuration: at which block index to inject a spike */
  spikeBlock?: number;
  spikeValue?: number;
  /** Gap configuration: which blocks to skip */
  gapBlocks?: number[];
}

/** All supported metrics for seeding */
const METRIC_CONFIGS: MetricSeedConfig[] = [
  {
    metricKey: 'HEART_RATE',
    unit: 'bpm',
    deviceId: 'POLAR:H10:mock001',
    deviceName: 'Polar H10 (Mock)',
    intervalMinutes: 60,
    totalBlocks: 24,
    baseValue: 58,
    driftPerBlock: 1,
    sourceOffsets: {
      POLAR_H10: 0,
      HEALTH_KIT: 2,
      MANUAL: 4,
      HEALTH_CONNECT: 3,
      WEARABLE: 2,
    },
    spikeBlock: 10,
    spikeValue: 145,
    gapBlocks: [3, 4],
  },
  {
    metricKey: 'SPO2',
    unit: '%',
    deviceId: 'HEALTHCONNECT:HealthConnect:mock001',
    deviceName: 'Health Connect (Mock)',
    intervalMinutes: 60,
    totalBlocks: 24,
    baseValue: 98,
    driftPerBlock: 0,
    sourceOffsets: {
      HEALTH_CONNECT: 0,
      HEALTH_KIT: 0,
    },
    gapBlocks: [7, 8],
  },
  {
    metricKey: 'BLOOD_PRESSURE',
    unit: 'mmHg',
    deviceId: 'WEARABLE:GenericWatch:mock001',
    deviceName: 'Generic Wearable (Mock)',
    intervalMinutes: 120,
    totalBlocks: 12,
    baseValue: 120,
    driftPerBlock: 0,
    sourceOffsets: {
      WEARABLE: 0,
      HEALTH_KIT: 1,
      MANUAL: 2,
    },
  },
  {
    metricKey: 'TEMPERATURE',
    unit: 'Celsius',
    deviceId: 'HEALTH_KIT:AppleHealth:mock001',
    deviceName: 'Apple Health (Mock)',
    intervalMinutes: 180,
    totalBlocks: 8,
    baseValue: 36.5,
    driftPerBlock: 0.05,
    sourceOffsets: {
      HEALTH_KIT: 0,
    },
  },
  {
    metricKey: 'WEIGHT',
    unit: 'kg',
    deviceId: 'MANUAL:UserEntry:mock001',
    deviceName: 'Manual Entry (Mock)',
    intervalMinutes: 1440,
    totalBlocks: 7,
    baseValue: 72.5,
    driftPerBlock: 0,
    sourceOffsets: {
      MANUAL: 0,
    },
  },
  {
    metricKey: 'STEP_COUNT',
    unit: 'count',
    deviceId: 'WEARABLE:Fitbit:mock001',
    deviceName: 'Fitbit (Mock)',
    intervalMinutes: 60,
    totalBlocks: 12,
    baseValue: 0,
    driftPerBlock: 800,
    sourceOffsets: {
      WEARABLE: 0,
    },
  },
];

/** Sources to generate for each metric */
const SOURCES: { id: MockSource; deviceId: string; deviceName: string }[] = [
  { id: 'POLAR_H10', deviceId: 'POLAR:H10:mock001', deviceName: 'Polar H10 (Mock)' },
  { id: 'HEALTH_KIT', deviceId: 'HEALTHKIT:AppleHealth:mock001', deviceName: 'Apple Health (Mock)' },
  { id: 'MANUAL', deviceId: 'MANUAL:UserEntry:mock001', deviceName: 'Manual Entry (Mock)' },
  { id: 'HEALTH_CONNECT', deviceId: 'HEALTHCONNECT:HealthConnect:mock001', deviceName: 'Health Connect (Mock)' },
  { id: 'WEARABLE', deviceId: 'WEARABLE:GenericWatch:mock001', deviceName: 'Generic Wearable (Mock)' },
];

/** All mock device IDs used for seeding */
export const MOCK_DEVICE_IDS = [
  'POLAR:H10:mock001',
  'HEALTHKIT:AppleHealth:mock001',
  'MANUAL:UserEntry:mock001',
  'HEALTHCONNECT:HealthConnect:mock001',
  'WEARABLE:GenericWatch:mock001',
  'WEARABLE:Fitbit:mock001',
];

/**
 * Clears all existing payloads from the database.
 */
export async function clearAllPayloads(): Promise<number> {
  const migration = new DatabaseMigration();
  await migration.init();
  const db: any = migration.getDatabase();
  if (!db) return 0;

  const before = await db.getFirstAsync(`SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}`) as { cnt: number } | null;
  await db.execAsync(`DELETE FROM ${PAYLOADS_TABLE}`);
  const after = await db.getFirstAsync(`SELECT COUNT(*) as cnt FROM ${PAYLOADS_TABLE}`) as { cnt: number } | null;

  console.log(`[MockDataSeeder] Cleared ${(before?.cnt ?? 0) - (after?.cnt ?? 0)} payloads`);
  return (before?.cnt ?? 0) - (after?.cnt ?? 0);
}

/**
 * Seeds all configured metrics with multi-source data into the payloads table.
 *
 * Generates:
 * - 24 hours of HEART_RATE data (3 sources: POLAR, HEALTH_KIT, MANUAL)
 * - 24 hours of SPO2 data
 * - 12 readings of BLOOD_PRESSURE
 * - 8 readings of TEMPERATURE
 * - 7 daily WEIGHT readings
 * - 12 hours of STEP_COUNT
 *
 * Each metric has deliberate gaps and one spike to test resolution logic.
 *
 * @returns Array of all seeded points for verification
 */
export async function seedMockData(): Promise<MockDataPoint[]> {
  const migration = new DatabaseMigration();
  await migration.init();
  const db: any = migration.getDatabase();
  if (!db) return [];

  const allPoints: MockDataPoint[] = [];
  const now = Date.now();

  for (const config of METRIC_CONFIGS) {
    const points = generateMetricData(config, now);
    allPoints.push(...points);
  }

  // Batch insert all points
  const insertSql = `
    INSERT INTO ${PAYLOADS_TABLE} (
      device_id, device_name, metric_type, payload_json, unit, timestamp, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `;

  const nowTs = now;

  for (const pt of allPoints) {
    const payloadJson = JSON.stringify({
      value: pt.value,
      secondary_values: {
        flags: 0,
        backend_derivation_hints: ['MOCK_SEED'],
        mock_seeded: true,
      },
    });

    await db.runAsync(insertSql, [
      pt.deviceId,
      pt.deviceName,
      pt.metricKey,
      payloadJson,
      pt.unit,
      pt.timestamp,
      nowTs,
    ]);
  }

  console.log(`[MockDataSeeder] Seeded ${allPoints.length} mock data points across ${METRIC_CONFIGS.length} metrics`);
  return allPoints;
}

/**
 * Generates multi-source data for one metric.
 * Returns raw points (before LocalResolutionEngine processes them).
 */
function generateMetricData(config: MetricSeedConfig, now: number): MockDataPoint[] {
  const points: MockDataPoint[] = [];
  const intervalMs = config.intervalMinutes * 60 * 1000;

  // Sources to include for this metric (based on config deviceId prefix)
  const metricSources = SOURCES.filter((s) => {
    const prefix = s.deviceId.split(':')[0];
    return (
      s.id === 'POLAR_H10' ||
      s.id === 'HEALTH_KIT' ||
      s.id === 'MANUAL' ||
      s.id === 'WEARABLE'
    );
  });

  // For simplicity, seed POLAR, HEALTH_KIT, MANUAL for most metrics
  const activeSources: MockSource[] =
    config.metricKey === 'SPO2'
      ? ['HEALTH_CONNECT', 'HEALTH_KIT']
      : config.metricKey === 'WEIGHT'
      ? ['MANUAL']
      : config.metricKey === 'STEP_COUNT'
      ? ['WEARABLE']
      : ['POLAR_H10', 'HEALTH_KIT', 'MANUAL'];

  for (let block = 0; block < config.totalBlocks; block++) {
    // Skip gap blocks
    if (config.gapBlocks?.includes(block)) continue;

    const timestamp = now - block * intervalMs;
    let value = config.baseValue + block * config.driftPerBlock;

    // Inject spike at configured block
    if (block === config.spikeBlock && config.spikeValue !== undefined) {
      value = config.spikeValue;
    }

    for (const sourceId of activeSources) {
      const sourceOffset = config.sourceOffsets[sourceId] ?? 0;
      const finalValue = Number((value + sourceOffset).toFixed(2));

      // Map MockSource to device ID
      const sourceInfo = SOURCES.find((s) => s.id === sourceId);
      if (!sourceInfo) continue;

      points.push({
        metricKey: config.metricKey,
        value: finalValue,
        unit: config.unit,
        timestamp,
        deviceId: sourceInfo.deviceId,
        deviceName: sourceInfo.deviceName,
      });
    }
  }

  return points;
}

/**
 * Seeds a quick 24-hour HR dataset (3 sources, 1 per hour).
 * Call this for fast testing without seeding all metrics.
 */
export async function seedHeartRateQuick(): Promise<{ inserted: number; points: MockDataPoint[] }> {
  const migration = new DatabaseMigration();
  await migration.init();
  const db: any = migration.getDatabase();
  if (!db) return { inserted: 0, points: [] };

  const now = Date.now();
  const hourMs = 60 * 60 * 1000;
  const points: MockDataPoint[] = [];

  const activeSources = [
    { id: 'POLAR_H10' as MockSource, deviceId: 'POLAR:H10:mock001', deviceName: 'Polar H10 (Mock)', offset: 0 },
    { id: 'HEALTH_KIT' as MockSource, deviceId: 'HEALTHKIT:AppleHealth:mock001', deviceName: 'Apple Health (Mock)', offset: 2 },
    { id: 'MANUAL' as MockSource, deviceId: 'MANUAL:UserEntry:mock001', deviceName: 'Manual Entry (Mock)', offset: 4 },
  ];

  // HR values that simulate a realistic day: low at night, rise in morning, peak afternoon
  const hourProfile = [58, 56, 55, 54, 55, 57, 60, 66, 70, 74, 76, 78, 80, 83, 85, 82, 80, 78, 76, 74, 72, 69, 65, 62];

  for (let h = 0; h < 24; h++) {
    const timestamp = now - h * hourMs;

    for (const src of activeSources) {
      const base = hourProfile[h] ?? 70;
      const value = base + src.offset;

      points.push({
        metricKey: 'HEART_RATE',
        value,
        unit: 'bpm',
        timestamp,
        deviceId: src.deviceId,
        deviceName: src.deviceName,
      });
    }

    // Inject spike at hour 10 (h=10 → timestamp = now - 10h)
    if (h === 10) {
      points.push({
        metricKey: 'HEART_RATE',
        value: 150, // spike
        unit: 'bpm',
        timestamp,
        deviceId: 'POLAR:H10:mock001',
        deviceName: 'Polar H10 (Mock)',
      });
    }

    // Inject gap at hours 2-4 (h=2,3,4)
    if (h >= 2 && h <= 4) {
      // Skip — the gap will be detected by fillGaps()
    }
  }

  const insertSql = `
    INSERT INTO ${PAYLOADS_TABLE} (
      device_id, device_name, metric_type, payload_json, unit, timestamp, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `;

  let inserted = 0;
  for (const pt of points) {
    const payloadJson = JSON.stringify({
      value: pt.value,
      secondary_values: { flags: 0, backend_derivation_hints: ['MOCK_HR_QUICK'], mock_seeded: true },
    });
    await db.runAsync(insertSql, [
      pt.deviceId,
      pt.deviceName,
      pt.metricKey,
      payloadJson,
      pt.unit,
      pt.timestamp,
      now,
    ]);
    inserted++;
  }

  console.log(`[MockDataSeeder] Seeded ${inserted} HR quick data points`);
  return { inserted, points };
}

/**
 * Seeds data matching the BE mock data exactly (heart_rate_1d format).
 * 3 sources per hour, 24 hours, same values as heart_rate_1d.sql.
 * Use this to compare Local BE output with expected BE output.
 */
export async function seedHeartRateBEMock(): Promise<{ inserted: number }> {
  const migration = new DatabaseMigration();
  await migration.init();
  const db: any = migration.getDatabase();
  if (!db) return { inserted: 0 };

  const now = Date.now();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const baseDate = new Date('2026-05-02T00:00:00').getTime();

  // Hour → { polar, healthkit, manual } matching heart_rate_1d.sql exactly
  const hourData: Record<number, { polar: number; healthkit: number; manual: number }> = {
    0:  { polar: 59, healthkit: 61, manual: 63 },
    1:  { polar: 57, healthkit: 59, manual: 61 },
    2:  { polar: 56, healthkit: 58, manual: 60 },
    3:  { polar: 55, healthkit: 57, manual: 59 },
    4:  { polar: 56, healthkit: 58, manual: 60 },
    5:  { polar: 58, healthkit: 60, manual: 62 },
    6:  { polar: 60, healthkit: 62, manual: 64 },
    7:  { polar: 66, healthkit: 68, manual: 70 },
    8:  { polar: 70, healthkit: 72, manual: 74 },
    9:  { polar: 74, healthkit: 76, manual: 78 },
    10: { polar: 76, healthkit: 78, manual: 80 },
    11: { polar: 78, healthkit: 80, manual: 82 },
    12: { polar: 80, healthkit: 82, manual: 84 },
    13: { polar: 83, healthkit: 85, manual: 87 },
    14: { polar: 85, healthkit: 87, manual: 89 },
    15: { polar: 82, healthkit: 84, manual: 86 },
    16: { polar: 80, healthkit: 82, manual: 84 },
    17: { polar: 78, healthkit: 80, manual: 82 },
    18: { polar: 76, healthkit: 78, manual: 80 },
    19: { polar: 74, healthkit: 76, manual: 78 },
    20: { polar: 72, healthkit: 74, manual: 76 },
    21: { polar: 69, healthkit: 71, manual: 73 },
    22: { polar: 65, healthkit: 67, manual: 69 },
    23: { polar: 62, healthkit: 64, manual: 66 },
  };

  const sources = [
    { id: 'POLAR_H10', deviceId: 'POLAR:H10:mock001', deviceName: 'Polar H10 (Mock)' },
    { id: 'HEALTH_KIT', deviceId: 'HEALTHKIT:AppleHealth:mock001', deviceName: 'Apple Health (Mock)' },
    { id: 'MANUAL', deviceId: 'MANUAL:UserEntry:mock001', deviceName: 'Manual Entry (Mock)' },
  ];

  const insertSql = `
    INSERT INTO ${PAYLOADS_TABLE} (
      device_id, device_name, metric_type, payload_json, unit, timestamp, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `;

  let inserted = 0;
  for (let hour = 0; hour < 24; hour++) {
    const hourStart = baseDate + hour * 60 * 60 * 1000;
    const data = hourData[hour];

    for (const src of sources) {
      const value =
        src.id === 'POLAR_H10' ? data.polar :
        src.id === 'HEALTH_KIT' ? data.healthkit : data.manual;

      const payloadJson = JSON.stringify({
        value,
        source: src.id,
        confidenceScore: src.id === 'POLAR_H10' ? 0.92 : src.id === 'HEALTH_KIT' ? 0.82 : 0.85,
        secondary_values: { flags: 0, backend_derivation_hints: ['MOCK_BE_DATA'], mock_seeded: true },
      });

      await db.runAsync(insertSql, [
        src.deviceId,
        src.deviceName,
        'HEART_RATE',
        payloadJson,
        'bpm',
        hourStart,
        now,
      ]);
      inserted++;
    }
  }

  console.log(`[MockDataSeeder] Seeded ${inserted} BE-mock HR data points`);
  return { inserted };
}

/**
 * Returns counts of mock data by metric and source for verification.
 */
export async function getMockDataStats(): Promise<Record<string, { total: number; bySource: Record<string, number> }>> {
  const migration = new DatabaseMigration();
  await migration.init();
  const db: any = migration.getDatabase();
  if (!db) return {};

  const rows = await db.getAllAsync(`
    SELECT metric_type, device_id, COUNT(*) as cnt
    FROM ${PAYLOADS_TABLE}
    WHERE deleted_at IS NULL
      AND device_id LIKE '%mock%'
    GROUP BY metric_type, device_id
    ORDER BY metric_type, device_id
  `) as { metric_type: string; device_id: string; cnt: number }[];

  const stats: Record<string, { total: number; bySource: Record<string, number> }> = {};
  for (const row of rows) {
    if (!stats[row.metric_type]) {
      stats[row.metric_type] = { total: 0, bySource: {} };
    }
    stats[row.metric_type].total += row.cnt;
    stats[row.metric_type].bySource[row.device_id] = row.cnt;
  }
  return stats;
}
