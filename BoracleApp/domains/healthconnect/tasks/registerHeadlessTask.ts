/**
 * Headless Task Registration
 *
 * Registers the unified background sync task with AppRegistry.
 * This runs in an isolated JS context (no UI) when native WorkManager triggers it.
 *
 * Flow:
 * 1. Native WorkManager triggers every 15 min (even when app killed)
 * 2. Native starts HeadlessJsTaskService
 * 3. This handler runs → unifiedBackgroundSyncHandler
 */

import { Platform, AppRegistry } from 'react-native';

// Track registration
let registered = false;

/**
 * Unified sync handler for headless task
 * This is the actual work that runs when app is woken by WorkManager
 */
async function unifiedSyncHandler(taskData: any): Promise<void> {
  console.log('[HeadlessTask] ===== STARTING UNIFIED SYNC =====');
  console.log('[HeadlessTask] Task data received:', JSON.stringify(taskData));
  const startTime = Date.now();

  try {
    console.log('[HeadlessTask] Importing BackgroundTaskManager...');
    // Import unified sync logic
    const { unifiedBackgroundSyncHandler } = await import('@/shared/background/BackgroundTaskManager');

    console.log('[HeadlessTask] Calling unifiedBackgroundSyncHandler()...');
    const result = await unifiedBackgroundSyncHandler();
    console.log(`[HeadlessTask] Sync completed in ${Date.now() - startTime}ms:`, JSON.stringify(result));
    console.log('[HeadlessTask] ===== SYNC FINISHED =====');

    return;
  } catch (error) {
    console.error('[HeadlessTask] Sync failed with error:', error);
    console.error('[HeadlessTask] Error stack:', (error as Error)?.stack);
    throw error;
  }
}

/**
 * Register headless task with AppRegistry
 * Must be called before app fully initializes
 */
export function registerHeadlessTask(): void {
  if (Platform.OS === 'android' && !registered) {
    try {
      const TASK_NAME = 'UnifiedBackgroundSyncTask';

      // Check if already registered
      const registeredKeys = AppRegistry.getAppKeys();
      console.log('[HeadlessTask] Current registered keys:', JSON.stringify(registeredKeys));

      if (registeredKeys.includes(TASK_NAME)) {
        console.log(`[HeadlessTask] Task ${TASK_NAME} already registered`);
        registered = true;
        return;
      }

      console.log(`[HeadlessTask] Registering headless task: ${TASK_NAME}`);
      AppRegistry.registerHeadlessTask(TASK_NAME, () => unifiedSyncHandler);
      registered = true;
      console.log(`[HeadlessTask] Registered successfully: ${TASK_NAME}`);
    } catch (error) {
      console.error('[HeadlessTask] Registration failed:', error);
    }
  } else {
    console.log(`[HeadlessTask] Skipping registration: Platform=${Platform.OS}, alreadyRegistered=${registered}`);
  }
}

// Auto-register when imported
registerHeadlessTask();
