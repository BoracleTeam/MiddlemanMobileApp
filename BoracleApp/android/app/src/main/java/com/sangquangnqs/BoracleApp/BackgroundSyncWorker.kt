package com.sangquangnqs.BoracleApp

import android.content.Context
import android.os.Build
import android.util.Log
import androidx.work.*
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.database.dao.DeviceDao
import com.sangquangnqs.BoracleApp.database.dao.HealthObservationDao
import com.sangquangnqs.BoracleApp.database.dao.RawPacketDao
import com.sangquangnqs.BoracleApp.database.dao.SyncEnvelopeDao
import com.sangquangnqs.BoracleApp.database.entity.DeviceEntity
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity
import com.sangquangnqs.BoracleApp.database.entity.RawPacketEntity
import com.sangquangnqs.BoracleApp.database.entity.SyncEnvelopeEntity
import com.sangquangnqs.BoracleApp.healthconnect.HCSyncNotificationHelper
import com.sangquangnqs.BoracleApp.healthconnect.HCSyncService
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

        // Fallback server endpoint (overridden by SharedPreferences at runtime)
        private const val DEFAULT_SERVER_URL = "http://192.168.1.175:8080/api/processing/ingest/v1"

        // Batch size
        private const val MAX_RECORDS_PER_SYNC = 500

        // Data retention (30 days)
        private const val DATA_RETENTION_MS = 30L * 24 * 60 * 60 * 1000

        @Volatile
        private var isRunning = false

        // Virtual device IDs
        private const val DEVICE_ID_HEALTH_CONNECT = "healthconnect:android"
        private const val DEVICE_ID_MANUAL_ENTRY = "MANUAL_ENTRY"
        private const val DEVICE_ID_HEALTH_KIT = "HEALTH_KIT"
        private const val DEVICE_ID_VIRTUAL_HC = "VIRTUAL_HEALTH_CONNECT"

        private val iso8601Format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
    }

    private val observationDao: HealthObservationDao by lazy {
        BoracleDatabase.getHealthObservationDao(applicationContext)
    }

    private val rawPacketDao: RawPacketDao by lazy {
        BoracleDatabase.getRawPacketDao(applicationContext)
    }

    private val deviceDao: DeviceDao by lazy {
        BoracleDatabase.getDeviceDao(applicationContext)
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
            // Android 14+: đọc HC trực tiếp từ background trước khi upload
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                readHealthConnectInBackground()
            }

            // Perform sync
            val result = performSync(userId)

            // Show completion notification
            if (result.syncedCount > 0 || result.failedCount > 0) {
                HCSyncNotificationHelper.showSyncCompleteNotification(
                    applicationContext,
                    result.syncedCount,
                    result.failedCount
                )
            }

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

    private suspend fun readHealthConnectInBackground() {
        try {
            val hcService = HCSyncService.getInstance(applicationContext)
            if (!hcService.isHealthConnectAvailable()) {
                Log.d(TAG, "Android 14+: HC not available, skipping background read")
                return
            }
            if (!hcService.hasBackgroundReadPermission()) {
                Log.d(TAG, "Android 14+: READ_HEALTH_DATA_IN_BACKGROUND not granted, skipping")
                return
            }
            Log.d(TAG, "Android 14+: Reading Health Connect in background")
            hcService.readFromHealthConnect(forceRefresh = false)
            Log.d(TAG, "Android 14+: Background HC read completed")
        } catch (e: Exception) {
            // Non-fatal: tiếp tục upload dữ liệu đã có trong SQLite
            Log.w(TAG, "Android 14+: Background HC read failed (non-fatal): ${e.message}")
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

            // Group observations by source type using detectSource
            val observationsBySource = observations.groupBy { detectSource(it.deviceId) }

            // Sync each source type
            val sourceOrder = listOf("HEALTH_CONNECT", "HEALTH_KIT", "BLE", "MANUAL", "UNKNOWN")
            for (source in sourceOrder) {
                val sourceObservations = observationsBySource[source] ?: continue
                if (sourceObservations.isEmpty()) continue

                Log.d(TAG, "Syncing $source: ${sourceObservations.size} records")
                val syncResult = syncBatch(sourceObservations, userId, source)
                result.syncedCount += syncResult.syncedCount
                result.failedCount += syncResult.failedCount
            }
            
        } catch (e: Exception) {
            result.error = e.message
            Log.e(TAG, "Sync error", e)
        } finally {
            isRunning = false
        }
        
        return@withContext result
    }

    /**
     * Detect source type từ deviceId
     */
    private fun detectSource(deviceId: String): String {
        return when (deviceId) {
            DEVICE_ID_HEALTH_CONNECT -> "HEALTH_CONNECT"
            DEVICE_ID_HEALTH_KIT -> "HEALTH_KIT"
            DEVICE_ID_MANUAL_ENTRY -> "MANUAL"
            DEVICE_ID_VIRTUAL_HC -> "HEALTH_CONNECT"
            else -> {
                // BLE devices có MAC address format (XX:XX:XX:XX:XX:XX)
                if (deviceId.contains(":") || deviceId.contains("-")) "BLE"
                // Legacy VIRTUAL_ prefix
                else if (deviceId.startsWith("VIRTUAL_")) "HEALTH_CONNECT"
                else "UNKNOWN"
            }
        }
    }

    private suspend fun syncBatch(
        observations: List<HealthObservationEntity>,
        userId: String,
        source: String
    ): SyncResult = withContext(Dispatchers.IO) {
        val result = SyncResult()
        
        if (observations.isEmpty()) return@withContext result
        
        try {
            // Fetch raw packets for BLE observations before building payload
            val rawRefs = observations.mapNotNull { it.rawRef }
            val rawPacketMap: Map<String, RawPacketEntity> = if (rawRefs.isNotEmpty()) {
                rawPacketDao.getByIds(rawRefs).associateBy { it.rawPacketId }
            } else emptyMap()

            // Fetch device info for accurate manufacturer/model in payload
            val deviceId = observations.firstOrNull()?.deviceId
            val deviceEntity: DeviceEntity? = if (deviceId != null) deviceDao.getByDeviceId(deviceId) else null

            // Build payload theo payload.json format
            val payload = buildPayload(observations, userId, source, rawPacketMap, deviceEntity)

            Log.d(TAG, "=== UPLOAD PAYLOAD ===")
            Log.d(TAG, "Source: $source, Records: ${observations.size}, RawPackets: ${rawPacketMap.size}")

            // Log payload (truncate if too long)
            val truncatedPayload = if (payload.length > 2000) {
                payload.take(2000) + "\n... [TRUNCATED, total ${payload.length} chars]"
            } else {
                payload
            }
            Log.d(TAG, "Payload:\n$truncatedPayload")
            Log.d(TAG, "=== END PAYLOAD ===")

            // Upload to server
            val success = uploadToServer(payload)

            if (success) {
                // Mark observations as synced
                observationDao.markSynced(observations.map { it.observationId })

                // Mark raw packets as synced so cleanup job can delete them
                if (rawRefs.isNotEmpty()) {
                    rawPacketDao.markSynced(rawRefs)
                }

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
        source: String,
        rawPacketMap: Map<String, RawPacketEntity> = emptyMap(),
        deviceEntity: DeviceEntity? = null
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
        val deviceId = observations.firstOrNull()?.deviceId ?: DEVICE_ID_HEALTH_CONNECT
        json.put("device", JSONObject().apply {
            put("deviceId", deviceId)
            put("deviceType", when (source) {
                "HEALTH_CONNECT" -> "HEALTH_CONNECT"
                "HEALTH_KIT" -> "HEALTH_KIT"
                "MANUAL" -> "MANUAL"
                "BLE" -> deviceEntity?.deviceType ?: "BLE_UNKNOWN"
                else -> "UNKNOWN"
            })
            put("manufacturer", when (source) {
                "HEALTH_CONNECT" -> "Google"
                "HEALTH_KIT" -> "Apple"
                "MANUAL" -> "Manual"
                "BLE" -> deviceEntity?.manufacturer ?: "Unknown"
                else -> "Unknown"
            })
            put("model", when (source) {
                "HEALTH_CONNECT" -> "Health Connect"
                "HEALTH_KIT" -> "Apple Health"
                "MANUAL" -> "Manual Entry"
                "BLE" -> deviceEntity?.name ?: "BLE Device"
                else -> "Unknown"
            })
        })

        // Observations
        val observationsArray = JSONArray()
        for (obs in observations) {
            val obsDeviceId = obs.deviceId
            val obsSource = detectSource(obsDeviceId)

            val obsJson = JSONObject().apply {
                put("observationId", obs.observationId)
                put("metricKey", obs.metricKey)
                put("valueType", obs.valueType)
                put("value", obs.value.toDoubleOrNull() ?: 0.0)
                put("unit", obs.unit ?: "UNKNOWN")
                put("capturedAt", iso8601Format.format(Date(obs.capturedAt)))
                obs.rawRef?.let { rawRef ->
                    val rawPacket = rawPacketMap[rawRef]
                    if (rawPacket != null) put("rawRef", "base64:${rawPacket.payload}")
                }
                put("source", obsSource)
                put("valueSource", when (obsSource) {
                    "HEALTH_CONNECT" -> "system_api"
                    "HEALTH_KIT" -> "system_api"
                    "MANUAL" -> "manual"
                    "BLE" -> "ble_gatt"
                    else -> "unknown"
                })
                put("measurementMethod", when (obsSource) {
                    "HEALTH_CONNECT" -> "SYSTEM_API"
                    "HEALTH_KIT" -> "SYSTEM_API"
                    "MANUAL" -> "MANUAL"
                    "BLE" -> "SENSOR"
                    else -> "UNKNOWN"
                })
                put("confidenceScore", obs.confidenceScore)
                obs.sourcePackage?.let { put("sourceApp", it) }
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

            val url = URL(getServerUrl())
            connection = url.openConnection() as HttpURLConnection

            connection.requestMethod = "POST"
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            connection.setRequestProperty("Accept", "application/json")

            // Add Authorization header if token is available
            val token = getStoredToken()
            if (token != null) {
                connection.setRequestProperty("Authorization", "Bearer $token")
                Log.d(TAG, "Using stored auth token")
            } else {
                Log.w(TAG, "No auth token available, proceeding without Authorization header")
            }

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

    private fun getStoredToken(): String? {
        return try {
            val prefs = applicationContext.getSharedPreferences("boracle_sync_prefs", Context.MODE_PRIVATE)
            prefs.getString("sync_token", null)
        } catch (e: Exception) {
            Log.e(TAG, "Error reading stored token", e)
            null
        }
    }

    /**
     * Đọc server URL từ SharedPreferences (được set bởi JS khi user thay đổi trong settings).
     * Fall back về DEFAULT_SERVER_URL nếu chưa được set.
     */
    private fun getServerUrl(): String {
        return try {
            val prefs = applicationContext.getSharedPreferences("boracle_sync_prefs", Context.MODE_PRIVATE)
            prefs.getString("server_url", null) ?: DEFAULT_SERVER_URL
        } catch (e: Exception) {
            Log.e(TAG, "Error reading server URL", e)
            DEFAULT_SERVER_URL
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
