package com.sangquangnqs.BoracleApp

import android.content.Context
import android.util.Log
import androidx.work.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import android.database.sqlite.SQLiteDatabase
import android.provider.Settings

/**
 * WorkManager Worker for Native Background Sync
 * 
 * This worker runs every 15 minutes (even when app is killed) and
 * performs sync DIRECTLY in Kotlin - NO React Native JS required!
 * 
 * Flow:
 * 1. WorkManager triggers this worker
 * 2. Worker reads unsynced data from SQLite directly
 * 3. Worker uploads to server
 * 4. Worker marks records as synced
 * 
 * This works even when app is killed because it doesn't depend on JS runtime.
 */
class BackgroundSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    companion object {
        const val TAG = "BgSyncWorker"
        const val WORK_NAME = "UnifiedBackgroundSync"
        
        // Server endpoint from .env
        private const val SERVER_URL = "http://10.229.24.73:8080/api/processing/ingest/v1"
        
        @Volatile
        private var isRunning = false
        
        // Database name from ExpoSqliteService
        private const val DB_NAME = "boracle.db"
    }

    override suspend fun doWork(): Result {
        if (isRunning) {
            Log.d(TAG, "Another sync is in progress, skipping")
            return Result.success()
        }

        val syncType = inputData.getString("syncType") ?: "periodic"
        val timestamp = inputData.getLong("timestamp", System.currentTimeMillis())
        Log.d(TAG, "Starting native sync work (type: $syncType, timestamp: $timestamp)")

        isRunning = true

        try {
            // Perform sync directly in Kotlin
            val success = performNativeSync()
            
            if (success) {
                Log.d(TAG, "Native sync completed successfully")
                return Result.success()
            } else {
                Log.w(TAG, "Native sync failed, will retry")
                return Result.retry()
            }
            
        } catch (e: Exception) {
            Log.e(TAG, "Sync failed: ${e.message}", e)
            isRunning = false
            
            return if (runAttemptCount < 3) {
                Log.d(TAG, "Retrying... attempt ${runAttemptCount + 1}")
                Result.retry()
            } else {
                Log.e(TAG, "Max retries reached, failing")
                Result.failure()
            }
        }
    }
    
    private suspend fun performNativeSync(): Boolean = withContext(Dispatchers.IO) {
        Log.d(TAG, "=== Starting Native Sync ===")
        
        try {
            // Step 1: Read unsynced data from SQLite
            val unsyncedData = readUnsyncedData()
            val recordCount = unsyncedData.length()
            Log.d(TAG, "Found $recordCount unsynced records")
            
            if (recordCount == 0) {
                Log.d(TAG, "No data to sync, skipping")
                return@withContext true
            }
            
            // Step 2: Upload to server directly (no encryption for local dev)
            val uploadSuccess = uploadToServer(unsyncedData)
            
            if (uploadSuccess) {
                // Step 3: Mark as synced
                markAsSynced()
                Log.d(TAG, "=== Sync Completed Successfully ===")
                true
            } else {
                Log.w(TAG, "Upload failed")
                false
            }
            
        } catch (e: Exception) {
            Log.e(TAG, "Native sync error: ${e.message}", e)
            false
        } finally {
            isRunning = false
        }
    }
    
    private fun readUnsyncedData(): org.json.JSONArray {
        val data = org.json.JSONArray()
        
        try {
            val db = openDatabase()
            
            // Debug: count all records
            val countCursor = db.rawQuery("SELECT COUNT(*) FROM payloads", null)
            countCursor.moveToFirst()
            val totalCount = countCursor.getInt(0)
            countCursor.close()
            Log.d(TAG, "Total records in payloads: $totalCount")
            
            // Count unsynced
            val unsyncedCursor = db.rawQuery("SELECT COUNT(*) FROM payloads WHERE synced_at IS NULL", null)
            unsyncedCursor.moveToFirst()
            val unsyncedCount = unsyncedCursor.getInt(0)
            unsyncedCursor.close()
            Log.d(TAG, "Unsynced records: $unsyncedCount")
            
            // Read from payloads table
            val cursor = db.rawQuery("""
                SELECT id, device_id, metric_type, payload_json, unit, timestamp, user_id
                FROM payloads
                WHERE synced_at IS NULL
                ORDER BY timestamp ASC
                LIMIT 100
            """, null)
            
            while (cursor.moveToNext()) {
                val record = org.json.JSONObject().apply {
                    put("id", cursor.getInt(0))
                    put("device_id", cursor.getString(1))
                    put("metric_type", cursor.getString(2))
                    put("payload_json", cursor.getString(3))
                    put("unit", cursor.getString(4) ?: "")
                    put("timestamp", cursor.getLong(5))
                    put("user_id", cursor.getString(6) ?: "")
                }
                data.put(record)
            }
            
            cursor.close()
            db.close()
            
            Log.d(TAG, "Read ${data.length()} unsynced records from payloads table")
            
        } catch (e: Exception) {
            Log.e(TAG, "Error reading data: ${e.message}")
        }
        
        return data
    }
    
    private fun openDatabase(): SQLiteDatabase {
        // Expo SQLite stores database in files/SQLite/ directory
        val dbDir = java.io.File(applicationContext.filesDir, "SQLite")
        if (!dbDir.exists()) {
            dbDir.mkdirs()
        }
        val dbFile = java.io.File(dbDir, DB_NAME)
        Log.d(TAG, "Opening database at: ${dbFile.absolutePath}")
        return SQLiteDatabase.openDatabase(dbFile.absolutePath, null, SQLiteDatabase.OPEN_READWRITE)
    }
    
    private fun markAsSynced() {
        try {
            val db = openDatabase()
            val syncTime = System.currentTimeMillis()
            
            db.execSQL("""
                UPDATE payloads
                SET synced_at = ?
                WHERE synced_at IS NULL
            """, arrayOf(syncTime))
            
            db.close()
            Log.d(TAG, "Marked records as synced in payloads table")
            
        } catch (e: Exception) {
            Log.e(TAG, "Error marking synced: ${e.message}")
        }
    }
    
    private fun uploadToServer(data: org.json.JSONArray): Boolean {
        var connection: HttpURLConnection? = null
        
        try {
            Log.d(TAG, "Uploading to server...")
            
            val url = URL(SERVER_URL)
            connection = url.openConnection() as HttpURLConnection
            
            connection.requestMethod = "POST"
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            connection.setRequestProperty("Accept", "application/json")
            connection.connectTimeout = 30000
            connection.readTimeout = 30000
            
            val deviceId = getDeviceId()
            
            val requestBody = org.json.JSONObject().apply {
                put("data", data)
                put("timestamp", System.currentTimeMillis())
                put("device_id", deviceId)
            }.toString()
            
            OutputStreamWriter(connection.outputStream, StandardCharsets.UTF_8).use { writer ->
                writer.write(requestBody)
                writer.flush()
            }
            
            val responseCode = connection.responseCode
            Log.d(TAG, "Server response code: $responseCode")
            
            if (responseCode in 200..299) {
                Log.d(TAG, "Upload successful!")
                return true
            } else {
                val errorStream = connection.errorStream?.bufferedReader()?.readText()
                Log.w(TAG, "Server error: $responseCode, body: $errorStream")
                return false
            }
            
        } catch (e: java.net.UnknownHostException) {
            Log.w(TAG, "Network error (no internet?): ${e.message}")
            return false
        } catch (e: Exception) {
            Log.e(TAG, "Upload error: ${e.message}")
            return false
        } finally {
            connection?.disconnect()
        }
    }
    
    private fun getDeviceId(): String {
        return android.provider.Settings.Secure.getString(
            applicationContext.contentResolver,
            android.provider.Settings.Secure.ANDROID_ID
        ) ?: "unknown"
    }
}
