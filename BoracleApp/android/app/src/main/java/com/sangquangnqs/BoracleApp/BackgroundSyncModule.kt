package com.sangquangnqs.BoracleApp

import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.lifecycle.Observer
import androidx.work.*
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.concurrent.TimeUnit

/**
 * Native WorkManager Module for Unified Background Sync
 *
 * Features:
 * - Schedules reliable periodic background work (15 min intervals)
 * - Works even when app is killed by OS
 * - Triggers unified sync in JS layer via Headless JS Task
 *
 * This module exposes WorkManager scheduling to JS.
 * The actual sync logic (HC + HK + BLE → SQLite → Server) runs in JS.
 */
class BackgroundSyncModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "BackgroundSyncModule"
        const val TAG = "BgSyncModule"
        const val WORK_NAME = "UnifiedBackgroundSync"
    }

    override fun getName(): String = NAME

/**
 * Schedule periodic background sync using WorkManager
 * 
 * Dev mode: uses shorter interval from JS config (via arguments)
 * Prod mode: uses 15 minutes interval
 */
@ReactMethod
fun scheduleBackgroundSync(minIntervalMinutes: Double, flexIntervalMinutes: Double, promise: Promise) {
    try {
        // WorkManager minimum interval is 15 minutes on Android
        // For testing < 15 min, allow shorter intervals (dev only)
        val intervalMinutes = if (minIntervalMinutes > 0) minIntervalMinutes else 15.0
        val flexMinutes = if (flexIntervalMinutes > 0) flexIntervalMinutes else 5.0

        Log.d(TAG, "Scheduling background sync with WorkManager: interval=${intervalMinutes}min, flex=${flexMinutes}min")

        val context = reactApplicationContext

        // Đọc userId từ SharedPreferences (đã được lưu bởi JS khi login)
        val prefs = context.getSharedPreferences("boracle_sync_prefs", Context.MODE_PRIVATE)
        val userId = prefs.getString("sync_user_id", "anonymous") ?: "anonymous"

        val inputData = workDataOf(
            "syncType" to "periodic",
            "userId" to userId
        )

        // Relaxed constraints for background sync - no battery, network, or IDLE requirements
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.NOT_REQUIRED)
            .setRequiresBatteryNotLow(false)
            .setRequiresDeviceIdle(false)  // Allow running even when device is not idle
            .build()

        val periodicWork = PeriodicWorkRequestBuilder<BackgroundSyncWorker>(
            intervalMinutes.toLong(), TimeUnit.MINUTES,
            flexMinutes.toLong(), TimeUnit.MINUTES
        )
                .setInputData(inputData)
                .setConstraints(constraints)
                .addTag(WORK_NAME)
                .build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                periodicWork
            )

            Log.d(TAG, "Background sync scheduled successfully for user: $userId")
            promise.resolve(true)

        } catch (e: Exception) {
            Log.e(TAG, "Failed to schedule background sync", e)
            promise.reject("SCHEDULE_ERROR", "Failed to schedule: ${e.message}", e)
        }
    }

    /**
     * Cancel all scheduled background sync
     */
    @ReactMethod
    fun cancelBackgroundSync(promise: Promise) {
        try {
            Log.d(TAG, "Cancelling background sync")
            WorkManager.getInstance(reactApplicationContext)
                .cancelUniqueWork(WORK_NAME)
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to cancel background sync", e)
            promise.reject("CANCEL_ERROR", "Failed to cancel: ${e.message}", e)
        }
    }

    /**
     * Trigger immediate one-time sync (for testing)
     */
    @ReactMethod
    fun triggerImmediateSyncWork(promise: Promise) {
        try {
            Log.d(TAG, "Triggering immediate one-time sync work")

            // Đọc userId từ SharedPreferences
            val prefs = reactApplicationContext.getSharedPreferences("boracle_sync_prefs", Context.MODE_PRIVATE)
            val userId = prefs.getString("sync_user_id", "anonymous") ?: "anonymous"

            val inputData = workDataOf(
                "syncType" to "immediate_test",
                "userId" to userId
            )

            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.NOT_REQUIRED)
                .setRequiresBatteryNotLow(false)
                .build()

            val oneTimeWork = OneTimeWorkRequestBuilder<BackgroundSyncWorker>()
                .setInputData(inputData)
                .setConstraints(constraints)
                .build()

            WorkManager.getInstance(reactApplicationContext)
                .enqueue(oneTimeWork)

            Log.d(TAG, "Immediate sync work enqueued for user: $userId")
            promise.resolve(true)

        } catch (e: Exception) {
            Log.e(TAG, "Failed to trigger immediate sync work", e)
            promise.reject("TRIGGER_ERROR", "Failed to trigger: ${e.message}", e)
        }
    }

    /**
     * Trigger immediate sync (one-time)
     */
    @ReactMethod
    fun triggerImmediateSync(promise: Promise) {
        try {
            Log.d(TAG, "Triggering immediate sync")

            val params = Arguments.createMap().apply {
                putDouble("timestamp", System.currentTimeMillis().toDouble())
                putString("syncType", "immediate")
            }
            sendEvent("onBackgroundSyncTriggered", params)

            promise.resolve(true)

        } catch (e: Exception) {
            Log.e(TAG, "Failed to trigger immediate sync", e)
            promise.reject("TRIGGER_ERROR", "Failed to trigger: ${e.message}", e)
        }
    }

    /**
     * Get current sync status
     */
    @ReactMethod
    fun getSyncStatus(promise: Promise) {
        try {
            val workManager = WorkManager.getInstance(reactApplicationContext)
            val liveData = workManager.getWorkInfosForUniqueWorkLiveData(WORK_NAME)

            val result = Arguments.createMap()
            val handler = Handler(Looper.getMainLooper())

            // Observe on main thread to avoid IllegalStateException
            val observer = object : Observer<List<WorkInfo>> {
                override fun onChanged(workInfoList: List<WorkInfo>) {
                    try {
                        if (workInfoList.isNotEmpty()) {
                            val workInfo = workInfoList[0]
                            result.putString("state", workInfo.state.name)
                            result.putBoolean("scheduled",
                                workInfo.state == WorkInfo.State.ENQUEUED ||
                                workInfo.state == WorkInfo.State.RUNNING)
                            result.putInt("runAttemptCount", workInfo.runAttemptCount)
                        } else {
                            result.putString("state", "NOT_SCHEDULED")
                            result.putBoolean("scheduled", false)
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, "Error in observer", e)
                        result.putString("state", "NOT_SCHEDULED")
                        result.putBoolean("scheduled", false)
                    }

                    liveData.removeObserver(this)
                    promise.resolve(result)
                }
            }

            handler.post {
                liveData.observeForever(observer)
            }

        } catch (e: Exception) {
            Log.e(TAG, "Failed to get sync status", e)
            val result = Arguments.createMap()
            result.putString("state", "NOT_SCHEDULED")
            result.putBoolean("scheduled", false)
            promise.resolve(result)
        }
    }

    /**
     * Send event to JS layer
     */
    private fun sendEvent(eventName: String, params: WritableMap?) {
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for RN event emitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for RN event emitter
    }

    /**
     * Lưu credentials vào SharedPreferences để WorkManager đọc được khi app bị kill
     */
    @ReactMethod
    fun setSyncCredentials(userId: String, token: String, promise: Promise) {
        try {
            val prefs = reactApplicationContext.getSharedPreferences("boracle_sync_prefs", Context.MODE_PRIVATE)
            prefs.edit()
                .putString("sync_user_id", userId)
                .putString("sync_token", token)
                .apply()
            Log.d(TAG, "Saved sync credentials for user: $userId")
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to save sync credentials", e)
            promise.reject("CREDENTIALS_ERROR", e.message, e)
        }
    }

    /**
     * Lưu server URL vào SharedPreferences để BackgroundSyncWorker đọc được khi app bị kill.
     * Được gọi từ JS mỗi khi user thay đổi server URL trong settings.
     */
    @ReactMethod
    fun setSyncServerUrl(url: String, promise: Promise) {
        try {
            val prefs = reactApplicationContext.getSharedPreferences("boracle_sync_prefs", Context.MODE_PRIVATE)
            prefs.edit().putString("server_url", url).apply()
            Log.d(TAG, "Saved sync server URL: $url")
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to save sync server URL", e)
            promise.reject("SERVER_URL_ERROR", e.message, e)
        }
    }
}
