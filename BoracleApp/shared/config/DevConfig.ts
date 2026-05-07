/**
 * DevConfig.ts
 *
 * Centralized configuration for development mode.
 * When EXPO_PUBLIC_IS_DEV=true, all sync intervals are reduced to 30 seconds
 * for easier testing without waiting 5-15 minutes.
 */

const IS_DEV = process.env.EXPO_PUBLIC_IS_DEV === 'true';

/**
 * Development mode flag.
 * Use this to enable dev-only features and faster sync intervals.
 */
export const isDevMode = IS_DEV;

/**
 * Health Connect poll interval when in dev mode.
 * Default (prod): 5 minutes (5 * 60 * 1000 ms)
 * Dev mode: 30 seconds (30 * 1000 ms)
 */
export const DEV_HC_POLL_MS = IS_DEV ? 30 * 1000 : 5 * 60 * 1000;

/**
 * Minimum gap between foreground refetches (dev mode).
 * Default (prod): 1 minute (60 * 1000 ms)
 * Dev mode: 30 seconds (30 * 1000 ms)
 */
export const DEV_MIN_FOREGROUND_REFETCH_MS = IS_DEV ? 30 * 1000 : 60 * 1000;

/**
 * Background sync interval when in dev mode.
 * Used by BOTH:
 * - Expo Background Fetch (JS layer)
 * - Native WorkManager via BackgroundSyncModule (Android)
 *
 * Default (prod): 15 minutes (15 * 60 * 1000 ms)
 * Dev mode: 30 seconds (30 * 1000 ms)
 */
export const DEV_BACKGROUND_SYNC_INTERVAL_MS = IS_DEV ? 30 * 1000 : 15 * 60 * 1000;

/**
 * SQLite to server sync interval when in dev mode.
 * Default (prod): 60 seconds (60 * 1000 ms)
 * Dev mode: 30 seconds (30 * 1000 ms)
 */
export const DEV_SYNC_MANAGER_INTERVAL_MS = IS_DEV ? 30 * 1000 : 60 * 1000;

/**
 * Native WorkManager interval in minutes.
 * Dev mode: 0.5 minutes (30 seconds)
 * Prod mode: 15 minutes
 */
export const NATIVE_WORK_MANAGER_INTERVAL_MIN = IS_DEV ? 0.5 : 15;

/**
 * Log dev mode status on app start.
 */
if (IS_DEV) {
  console.info('🔧 DEV MODE ENABLED - All sync intervals reduced to 30 seconds');
  console.info('   HC_POLL_MS:', DEV_HC_POLL_MS, 'ms');
  console.info('   BACKGROUND_SYNC:', DEV_BACKGROUND_SYNC_INTERVAL_MS, 'ms');
  console.info('   SYNC_MANAGER:', DEV_SYNC_MANAGER_INTERVAL_MS, 'ms');
  console.info('   NATIVE_WORK_MANAGER:', NATIVE_WORK_MANAGER_INTERVAL_MIN, 'min');
}
