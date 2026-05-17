package com.sangquangnqs.BoracleApp

import android.content.Context
import android.os.Build
import android.util.Log
import androidx.work.*
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.database.dao.HealthObservationDao
import com.sangquangnqs.BoracleApp.database.dao.SyncEnvelopeDao
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity
import com.sangquangnqs.BoracleApp.database.entity.SyncEnvelopeEntity
import com.sangquangnqs.BoracleApp.healthconnect.HCSyncNotificationHelper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

/**
 * BackgroundSyncWorker - Native Background Sync
 * 
 * Worker này chạy định kỳ mỗi 15 phút (kể cả khi app bị kill)
 * và sync dữ liệu từ Room SQLite lên server.
 * 
 * Flow:
 * 1. WorkManager triggers worker
 * 2. Đọc unsynced data từ Room (health_observations)
 * 3. Build payload theo payload.json format
 * 4. Upload lên server
 * 5. Mark records đã sync
 * 6. Show notification
 * 
 * KHÔNG đọc Health Connect - việc đó do HCSyncService làm trước đó.
 */
class BackgroundSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    companion object {
        private const val TAG = "BgSyncWorker"
        private const val WORK_NAME = "UnifiedBackgroundSync"
        
        // Server endpoint
        private const val SERVER_URL = "http://10.229.24.73:8080/api/processing/ingest/v1"
        
        // Batch size
        private const val MAX_RECORDS_PER_SYNC = 500
        
        // Data retention (30 days)
        private const val DATA_RETENTION_MS = 30L * 24 * 60 * 60 * 1000
        
        @Volatile
        private var isRunning = false
        
        // Virtual device ID for Health Connect
        private const val VIRTUAL_DEVICE_HC = "VIRTUAL_HEALTH_CONNECT"
        
        private val iso8601Format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
    }

    private val observationDao: HealthObservationDao by lazy {
        BoracleDatabase.getHealthObservationDao(applicationContext)
    }
    
    private val envelopeDao: SyncEnvelopeDao by lazy {
        BoracleDatabase.getSyncEnvelopeDao(applicationContext)
    }

    override suspend fun doWork(): Result {
        if (isRunning) {
            Log.d(TAG, "Another sync is in progress, skipping")
            return Result.success()
        }

        val syncType = inputData.getString("syncType") ?: "periodic"
        val userId = inputData.getString("userId") ?: "anonymous"
        Log.d(TAG, "Starting background sync work (type: $syncType, userId: $userId)")

        isRunning = true

        try {
            // Show progress notification
            HCSyncNotificationHelper.showSyncProgressNotification(applicationContext, 0)
            
            // Perform sync
            val result = performSync(userId)
            
            // NOTE: Không show notification ở đây
            // Notification HC sẽ do HCSyncService handle khi user mở app
            Log.d(TAG, "Background sync completed: ${result.syncedCount} synced, ${result.failedCount} failed")
            return Result.success()

        } catch (e: Exception) {
            Log.e(TAG, "Sync failed: ${e.message}", e)
            isRunning = false
            HCSyncNotificationHelper.showSyncErrorNotification(applicationContext, e.message ?: "Unknown error")

            return if (runAttemptCount < 3) {
                Log.d(TAG, "Retrying... attempt ${runAttemptCount + 1}")
                Result.retry()
            } else {
                Log.e(TAG, "Max retries reached, failing")
                Result.failure()
            }
        }
    }

    private suspend fun performSync(userId: String): SyncResult = withContext(Dispatchers.IO) {
        val result = SyncResult()
        
        try {
            // Get unsynced observations
            val observations = observationDao.getUnsynced(MAX_RECORDS_PER_SYNC)
            
            if (observations.isEmpty()) {
                Log.d(TAG, "No unsynced records to upload")
                return@withContext result
            }
            
            Log.d(TAG, "Found ${observations.size} unsynced records")
            
            // Group by deviceId (BLE devices have MAC-like IDs, HC uses VIRTUAL_* prefix)
            val hcObservations = observations.filter {
                it.deviceId.startsWith("VIRTUAL_") || it.deviceId == "VIRTUAL_HEALTH_CONNECT"
            }
            val bleObservations = observations.filter {
                !it.deviceId.startsWith("VIRTUAL_") && it.deviceId != "VIRTUAL_HEALTH_CONNECT"
            }
            
            // Sync Health Connect data
            if (hcObservations.isNotEmpty()) {
                val hcResult = syncBatch(hcObservations, userId, "HEALTH_CONNECT")
                result.syncedCount += hcResult.syncedCount
                result.failedCount += hcResult.failedCount
            }
            
            // Sync BLE data
            if (bleObservations.isNotEmpty()) {
                val bleResult = syncBatch(bleObservations, userId, "BLE")
                result.syncedCount += bleResult.syncedCount
                result.failedCount += bleResult.failedCount
            }
            
        } catch (e: Exception) {
            result.error = e.message
            Log.e(TAG, "Sync error", e)
        } finally {
            isRunning = false
        }
        
        return@withContext result
    }

    private suspend fun syncBatch(
        observations: List<HealthObservationEntity>,
        userId: String,
        source: String
    ): SyncResult = withContext(Dispatchers.IO) {
        val result = SyncResult()
        
        if (observations.isEmpty()) return@withContext result
        
        try {
            // Build payload theo payload.json format
            val payload = buildPayload(observations, userId, source)
            
            Log.d(TAG, "Built payload for $source: ${observations.size} observations")
            
            // Upload to server
            val success = uploadToServer(payload)
            
            if (success) {
                // Mark as synced
                observationDao.markSynced(observations.map { it.observationId })
                
                // Save envelope
                saveEnvelope(observations, userId)
                
                result.syncedCount = observations.size
                Log.d(TAG, "Synced ${observations.size} $source records")
            } else {
                result.failedCount = observations.size
                Log.w(TAG, "Failed to sync ${observations.size} $source records")
            }
            
        } catch (e: Exception) {
            result.error = e.message
            result.failedCount = observations.size
            Log.e(TAG, "Error syncing batch", e)
        }
        
        return@withContext result
    }

    private fun buildPayload(
        observations: List<HealthObservationEntity>,
        userId: String,
        source: String
    ): String {
        val envelopeId = UUID.randomUUID().toString()
        val now = System.currentTimeMillis()
        val sentAt = iso8601Format.format(Date(now))
        
        // Generate idempotency key
        val idempotencyKey = generateIdempotencyKey(observations, now, source)
        
        val json = JSONObject()
        
        // Root fields (payload.json format)
        json.put("schemaVersion", 1)
        json.put("envelopeId", envelopeId)
        json.put("idempotencyKey", idempotencyKey)
        json.put("userId", userId)
        json.put("source", source)
        json.put("sourceVersion", "${source.lowercase()}-adapter-1.0.0")
        json.put("sentAt", sentAt)
        
        // Trace
        json.put("trace", JSONObject().apply {
            put("platform", "ANDROID")
            put("syncMode", "BATCH")
            put("networkType", "cellular")
            put("retryCount", 0)
        })
        
        // SyncContext
        json.put("syncContext", JSONObject().apply {
            put("appVersion", getAppVersion())
            put("platform", "ANDROID")
            put("osVersion", Build.VERSION.SDK_INT)
            put("syncMode", "BATCH")
            put("timezone", TimeZone.getDefault().id)
        })
        
        // Device
        val deviceId = observations.firstOrNull()?.deviceId ?: VIRTUAL_DEVICE_HC
        json.put("device", JSONObject().apply {
            put("deviceId", deviceId)
            put("deviceType", when (source) {
                "HEALTH_CONNECT" -> "HEALTH_CONNECT"
                "BLE" -> "BLE_HEART_RATE_MONITOR"
                else -> "UNKNOWN"
            })
            put("manufacturer", when (source) {
                "HEALTH_CONNECT" -> "Google"
                "BLE" -> "Unknown"
                else -> "Unknown"
            })
            put("model", when (source) {
                "HEALTH_CONNECT" -> "Health Connect"
                "BLE" -> "BLE Device"
                else -> "Unknown"
            })
        })
        
        // Observations
        val observationsArray = JSONArray()
        for (obs in observations) {
            val obsJson = JSONObject().apply {
                put("observationId", obs.observationId)
                put("metricKey", obs.metricKey)
                put("valueType", obs.valueType)
                put("value", obs.value.toDoubleOrNull() ?: 0.0)
                put("unit", obs.unit ?: "UNKNOWN")
                put("capturedAt", iso8601Format.format(Date(obs.capturedAt)))
                obs.rawRef?.let { put("rawRef", it) }
                put("source", if (obs.deviceId.startsWith("VIRTUAL_")) "HEALTH_CONNECT" else "BLE")
                put("valueSource", if (obs.deviceId.startsWith("VIRTUAL_")) "system_api" else "ble_gatt")
                put("measurementMethod", if (obs.deviceId.startsWith("VIRTUAL_")) "SYSTEM_API" else "SENSOR")
                put("dataQuality", "HIGH")
            }
            observationsArray.put(obsJson)
        }
        json.put("observations", observationsArray)
        
        return json.toString()
    }

    private suspend fun saveEnvelope(observations: List<HealthObservationEntity>, userId: String) {
        if (observations.isEmpty()) return
        
        val envelope = SyncEnvelopeEntity(
            envelopeId = observations.firstOrNull()?.envelopeId ?: UUID.randomUUID().toString(),
            idempotencyKey = generateIdempotencyKey(observations, System.currentTimeMillis(), "SYNC"),
            status = "SUCCESS",
            sentAt = System.currentTimeMillis(),
            retryCount = 0,
            lastError = null,
            observationCount = observations.size,
            createdAt = System.currentTimeMillis()
        )
        envelopeDao.insertSync(envelope)
    }

    private fun generateIdempotencyKey(observations: List<HealthObservationEntity>, timestamp: Long, source: String): String {
        val input = "$source-${observations.size}-$timestamp"
        val digest = MessageDigest.getInstance("SHA-256")
        val hash = digest.digest(input.toByteArray()).joinToString("") { "%02x".format(it) }
        return "$source-$hash"
    }

    private fun uploadToServer(payload: String): Boolean {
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
            connection.readTimeout = 60000
            
            OutputStreamWriter(connection.outputStream, StandardCharsets.UTF_8).use { writer ->
                writer.write(payload)
                writer.flush()
            }
            
            val responseCode = connection.responseCode
            Log.d(TAG, "Server response: $responseCode")
            
            return responseCode in 200..299
            
        } catch (e: Exception) {
            Log.e(TAG, "Upload error: ${e.message}")
            return false
        } finally {
            connection?.disconnect()
        }
    }

    private suspend fun cleanupOldData() = withContext(Dispatchers.IO) {
        try {
            val cutoffTime = System.currentTimeMillis() - DATA_RETENTION_MS
            observationDao.deleteOldSynced(cutoffTime)
            Log.d(TAG, "Cleaned up old synced data (before ${Date(cutoffTime)})")
        } catch (e: Exception) {
            Log.e(TAG, "Error cleaning up old data", e)
        }
    }

    private fun getAppVersion(): String {
        return try {
            applicationContext.packageManager.getPackageInfo(applicationContext.packageName, 0).versionName ?: "1.0.0"
        } catch (e: Exception) {
            "1.0.0"
        }
    }

    data class SyncResult(
        var syncedCount: Int = 0,
        var failedCount: Int = 0,
        var error: String? = null
    )
}
