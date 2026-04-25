/**
 * backgroundSyncTask.ts
 *
 * iOS background fetch task that uploads pending SQLite payloads to the backend
 * when iOS wakes the app in the background (typically every 15–30 min, OS decides).
 *
 * Requires:
 *   npm install expo-background-fetch expo-task-manager
 *   Rebuild: npx expo run:ios
 *
 * The task is registered at module level so it's available before the React root
 * mounts — required by expo-task-manager.
 *
 * iOS will only reliably invoke this if:
 *   1. The app has been foregrounded at least once after install
 *   2. The user has not force-killed the app from the app switcher
 *   3. iOS decides the app is a "good background citizen" (it runs quickly)
 */

import * as BackgroundFetch from "expo-background-fetch";
import * as TaskManager from "expo-task-manager";

import { getSharedSyncManagerAsync } from "@/shared/storage/syncRuntime";

export const BACKGROUND_SYNC_TASK = "boracle-background-sync";

// Define the task at module-load time (before any component mounts).
// This is a requirement of expo-task-manager.
TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
  try {
    const syncManager = await getSharedSyncManagerAsync();
    const ok = await syncManager.flushOnce({ ignoreBackoff: true });
    return ok
      ? BackgroundFetch.BackgroundFetchResult.NewData
      : BackgroundFetch.BackgroundFetchResult.NoData;
  } catch (e) {
    console.warn("[backgroundSyncTask] flush failed:", e);
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
});

/**
 * Register the iOS background fetch task.
 * Safe to call multiple times — expo-background-fetch ignores duplicate registrations.
 * Call from the root layout (_layout.tsx) inside a useEffect on iOS only.
 */
export async function registerBackgroundSyncTask(): Promise<void> {
  try {
    const status = await BackgroundFetch.getStatusAsync();
    if (
      status === BackgroundFetch.BackgroundFetchStatus.Restricted ||
      status === BackgroundFetch.BackgroundFetchStatus.Denied
    ) {
      // User has disabled background refresh in iOS Settings — nothing we can do.
      return;
    }

    await BackgroundFetch.registerTaskAsync(BACKGROUND_SYNC_TASK, {
      minimumInterval: 15 * 60, // 15 minutes (iOS enforces its own minimum, usually ~15–30 min)
      stopOnTerminate: false, // Continue even if the user force-kills the app (iOS 13+)
      startOnBoot: false, // Not applicable for iOS; iOS uses BGAppRefreshTask internally
    });
  } catch (e) {
    // Non-fatal: task might already be registered, or BackgroundFetch is unavailable
    console.warn("[backgroundSyncTask] registerTaskAsync failed:", e);
  }
}

/**
 * Unregister the iOS background fetch task on logout.
 */
export async function unregisterBackgroundSyncTask(): Promise<void> {
  try {
    const registered =
      await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
    if (registered) {
      await BackgroundFetch.unregisterTaskAsync(BACKGROUND_SYNC_TASK);
    }
  } catch (e) {
    console.warn("[backgroundSyncTask] unregisterTaskAsync failed:", e);
  }
}
