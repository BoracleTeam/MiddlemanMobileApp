/**
 * Android Native Module: SyncSchedulerModule & SyncWorker
 * 
 * Place these files in:
 *   android/app/src/main/java/com/boracle/app/
 * 
 * This module schedules periodic background sync using WorkManager.
 * The sync worker reads pending data from SQLite and uploads to the backend.
 */

// ══════════════════════════════════════════════════════════════════════════════
// SyncSchedulerModule.kt
// ══════════════════════════════════════════════════════════════════════════════

package com.boracle.app

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.work.*
import com.facebook.react.bridge.*
import java.util.concurrent.TimeUnit

class SyncSchedulerModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    
    companion object {
        const val TAG = "SyncSchedulerModule"
        const val MODULE_NAME = "SyncSchedulerModule"
        
        const val PREFS_NAME = "sync_prefs"
        const val KEY_API_URL = "api_url"
        const val KEY_AUTH_TOKEN = "auth_token"
        const val KEY_USER_ID = "user_id"
        
        const val WORK_NAME = "boracle_sync_work"
        const val SYNC_INTERVAL_MINUTES = 15L
    }
    
    override fun getName(): String = MODULE_NAME
    
    private val prefs: SharedPreferences by lazy {
        reactApplicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    }
    
    @ReactMethod
    fun saveSyncConfig(apiBaseUrl: String, authToken: String, userId: String, promise: Promise) {
        Log.d(TAG, "Saving sync config for user: $userId")
        
        try {
            prefs.edit()
                .putString(KEY_API_URL, apiBaseUrl)
                .putString(KEY_AUTH_TOKEN, authToken)
                .putString(KEY_USER_ID, userId)
                .apply()
            
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to save sync config", e)
            promise.reject("SAVE_FAILED", e.message)
        }
    }
    
    @ReactMethod
    fun schedulePeriodicSync(apiBaseUrl: String, authToken: String, userId: String, promise: Promise) {
        Log.d(TAG, "Scheduling periodic sync")
        
        try {
            // Save config first
            prefs.edit()
                .putString(KEY_API_URL, apiBaseUrl)
                .putString(KEY_AUTH_TOKEN, authToken)
                .putString(KEY_USER_ID, userId)
                .apply()
            
            // Create work request
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            
            val workRequest = PeriodicWorkRequestBuilder<SyncWorker>(
                SYNC_INTERVAL_MINUTES, TimeUnit.MINUTES
            )
                .setConstraints(constraints)
                .setBackoffCriteria(
                    BackoffPolicy.EXPONENTIAL,
                    WorkRequest.MIN_BACKOFF_MILLIS,
                    TimeUnit.MILLISECONDS
                )
                .build()
            
            // Enqueue unique work
            WorkManager.getInstance(reactApplicationContext)
                .enqueueUniquePeriodicWork(
                    WORK_NAME,
                    ExistingPeriodicWorkPolicy.UPDATE,
                    workRequest
                )
            
            Log.d(TAG, "Periodic sync scheduled (every $SYNC_INTERVAL_MINUTES min)")
            promise.resolve(true)
            
        } catch (e: Exception) {
            Log.e(TAG, "Failed to schedule periodic sync", e)
            promise.reject("SCHEDULE_FAILED", e.message)
        }
    }
    
    @ReactMethod
    fun cancelPeriodicSync(promise: Promise) {
        Log.d(TAG, "Canceling periodic sync")
        
        try {
            WorkManager.getInstance(reactApplicationContext)
                .cancelUniqueWork(WORK_NAME)
            
            // Clear stored credentials
            prefs.edit().clear().apply()
            
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to cancel periodic sync", e)
            promise.reject("CANCEL_FAILED", e.message)
        }
    }
    
    @ReactMethod
    fun getWorkManagerStatus(promise: Promise) {
        try {
            val workInfoLiveData = WorkManager.getInstance(reactApplicationContext)
                .getWorkInfosForUniqueWorkLiveData(WORK_NAME)
            
            // Get work info synchronously (simplified)
            val workManager = WorkManager.getInstance(reactApplicationContext)
            val workInfos = workManager.getWorkInfosForUniqueWork(WORK_NAME).get()
            
            val hasCredentials = prefs.getString(KEY_USER_ID, null) != null
            
            if (workInfos.isEmpty()) {
                val result = Arguments.createMap().apply {
                    putBoolean("scheduled", false)
                    putString("state", "NONE")
                    putDouble("nextRunMs", 0.0)
                    putBoolean("hasCredentials", hasCredentials)
                    putBoolean("bleServiceRunning", false)
                }
                promise.resolve(result)
            } else {
                val workInfo = workInfos[0]
                val result = Arguments.createMap().apply {
                    putBoolean("scheduled", workInfo.state == WorkInfo.State.ENQUEUED || 
                                         workInfo.state == WorkInfo.State.RUNNING)
                    putString("state", workInfo.state.name)
                    putDouble("nextRunMs", workInfo.nextWorkTime.toDouble())
                    putBoolean("hasCredentials", hasCredentials)
                    putBoolean("bleServiceRunning", false) // Check BleServiceModule.isRunning
                }
                promise.resolve(result)
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to get work manager status", e)
            promise.reject("STATUS_FAILED", e.message)
        }
    }
}

// ══════════════════════════════════════════════════════════════════════════════
// SyncWorker.kt
// ══════════════════════════════════════════════════════════════════════════════

package com.boracle.app

import android.content.Context
import android.util.Log
import androidx.work.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

class SyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {
    
    companion object {
        const val TAG = "SyncWorker"
        
        const val PREFS_NAME = "sync_prefs"
        const val KEY_API_URL = "api_url"
        const val KEY_AUTH_TOKEN = "auth_token"
        const val KEY_USER_ID = "user_id"
    }
    
    override suspend fun doWork(): Result {
        Log.d(TAG, "SyncWorker: Starting background sync")
        
        return withContext(Dispatchers.IO) {
            try {
                // Read config
                val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val apiUrl = prefs.getString(KEY_API_URL, null)
                val authToken = prefs.getString(KEY_AUTH_TOKEN, null)
                val userId = prefs.getString(KEY_USER_ID, null)
                
                if (apiUrl == null || authToken == null || userId == null) {
                    Log.w(TAG, "SyncWorker: No credentials, skipping")
                    return@withContext Result.success()
                }
                
                // TODO: Read pending payloads from SQLite
                // This requires native SQLite access or JSI
                // For now, we'll sync via HTTP endpoint
                
                // Example: Call sync endpoint
                val success = syncPendingData(apiUrl, authToken, userId)
                
                if (success) {
                    Log.d(TAG, "SyncWorker: Sync completed successfully")
                    Result.success()
                } else {
                    Log.w(TAG, "SyncWorker: Sync failed, will retry")
                    Result.retry()
                }
                
            } catch (e: Exception) {
                Log.e(TAG, "SyncWorker: Error during sync", e)
                Result.retry()
            }
        }
    }
    
    private fun syncPendingData(apiUrl: String, authToken: String, userId: String): Boolean {
        // TODO: Implement actual sync logic
        // - Read pending payloads from SQLite
        // - Batch upload to backend
        // - Mark as synced on success
        
        return try {
            val url = URL("$apiUrl/api/sync")
            val connection = url.openConnection() as HttpURLConnection
            connection.requestMethod = "POST"
            connection.setRequestProperty("Authorization", "Bearer $authToken")
            connection.setRequestProperty("Content-Type", "application/json")
            connection.doOutput = true
            
            // TODO: Include pending payloads in request body
            val body = """{"userId": "$userId"}"""
            
            OutputStream.write(body.toByteArray()).let { }
            
            val responseCode = connection.responseCode
            connection.disconnect()
            
            responseCode in 200..299
        } catch (e: Exception) {
            Log.e(TAG, "Sync failed", e)
            false
        }
    }
}
