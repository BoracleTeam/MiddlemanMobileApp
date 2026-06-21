package com.sangquangnqs.BoracleApp.healthconnect

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.Build
import android.util.Log
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BasalMetabolicRateRecord
import androidx.health.connect.client.records.BloodGlucoseRecord
import androidx.health.connect.client.records.BloodPressureRecord
import androidx.health.connect.client.records.BodyTemperatureRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.FloorsClimbedRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeightRecord
import androidx.health.connect.client.records.HydrationRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.sangquangnqs.BoracleApp.ble.BrandTierConfig
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity
import com.sangquangnqs.BoracleApp.database.repository.HealthDataRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import java.time.Instant
import java.util.UUID
import java.security.MessageDigest

/**
 * HCSyncService - Native Health Connect Reader
 * 
 * Đọc dữ liệu từ Health Connect SDK và lưu vào Room DB qua HealthDataRepository.
 * Resolution pipeline được trigger tự động khi insert.
 */
class HCSyncService(private val context: Context) {

    companion object {
        private const val TAG = "HCSyncService"
        const val VIRTUAL_DEVICE_ID = "healthconnect:android"
        // SOURCE_PRIORITY replaced by BrandTierConfig.resolveFromHCSource()

        val PERMISSIONS: Set<String> = buildSet {
            addAll(listOf(
                // Activity
                HealthPermission.getReadPermission(StepsRecord::class),
                HealthPermission.getReadPermission(DistanceRecord::class),
                HealthPermission.getReadPermission(FloorsClimbedRecord::class),
                HealthPermission.getReadPermission(ExerciseSessionRecord::class),
                // Body
                HealthPermission.getReadPermission(HeightRecord::class),
                HealthPermission.getReadPermission(WeightRecord::class),
                HealthPermission.getReadPermission(BodyTemperatureRecord::class),
                // Circulation
                HealthPermission.getReadPermission(HeartRateRecord::class),
                HealthPermission.getReadPermission(RestingHeartRateRecord::class),
                HealthPermission.getReadPermission(BloodPressureRecord::class),
                // Nutrition
                HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
                HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
                HealthPermission.getReadPermission(BasalMetabolicRateRecord::class),
                HealthPermission.getReadPermission(HydrationRecord::class),
                // Sleep
                HealthPermission.getReadPermission(SleepSessionRecord::class),
                // Blood
                HealthPermission.getReadPermission(BloodGlucoseRecord::class),
                HealthPermission.getReadPermission(OxygenSaturationRecord::class)
            ))
            // Android 14+: cho phép đọc HC từ background
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                add("android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND")
            }
        }

        @Volatile
        private var INSTANCE: HCSyncService? = null

        fun getInstance(context: Context): HCSyncService {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: HCSyncService(context.applicationContext).also { INSTANCE = it }
            }
        }
    }

    private val prefs: SharedPreferences = context.getSharedPreferences("hc_sync_prefs", Context.MODE_PRIVATE)

    interface ReadCallback {
        fun onReadStart()
        fun onReadProgress(current: Int, total: Int)
        fun onReadComplete(count: Int)
        fun onReadError(error: String)
    }

    fun isHealthConnectAvailable(): Boolean {
        return try {
            HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE
        } catch (e: Exception) {
            Log.e(TAG, "Error checking HC availability", e)
            false
        }
    }

    /**
     * Kiểm tra Health Connect app có installed không
     */
    fun isHealthConnectInstalled(): Boolean {
        return try {
            val HC_PACKAGE = "com.google.android.apps.healthdata"
            context.packageManager.getPackageInfo(HC_PACKAGE, 0)
            true
        } catch (e: Exception) {
            false
        }
    }

    /**
     * Kiểm tra đã grant permissions chưa - kiểm tra full hoặc partial
     */
    suspend fun hasPermissions(): Boolean = withContext(Dispatchers.Main) {
        try {
            val client = HealthConnectClient.getOrCreate(context)
            val granted = client.permissionController.getGrantedPermissions()
            // Kiểm tra có ít nhất 1 permission được grant
            granted.isNotEmpty()
        } catch (e: Exception) {
            Log.e(TAG, "Error checking permissions", e)
            false
        }
    }

    /**
     * Kiểm tra đã grant READ_HEALTH_DATA_IN_BACKGROUND chưa (Android 14+ only)
     */
    suspend fun hasBackgroundReadPermission(): Boolean = withContext(Dispatchers.Main) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return@withContext false
        try {
            val client = HealthConnectClient.getOrCreate(context)
            val granted = client.permissionController.getGrantedPermissions()
            "android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND" in granted
        } catch (e: Exception) {
            Log.e(TAG, "Error checking background read permission", e)
            false
        }
    }

    /**
     * Lấy danh sách permissions đã được grant
     */
    suspend fun getGrantedPermissions(): Set<String> = withContext(Dispatchers.Main) {
        try {
            val client = HealthConnectClient.getOrCreate(context)
            client.permissionController.getGrantedPermissions()
        } catch (e: Exception) {
            Log.e(TAG, "Error getting granted permissions", e)
            emptySet()
        }
    }

    /**
     * Yêu cầu quyền Health Connect
     */
    suspend fun requestPermissions(): Boolean = withContext(Dispatchers.Main) {
        try {
            val intent = Intent().apply {
                action = HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS
            }
            context.startActivity(intent)
            true
        } catch (e: Exception) {
            Log.e(TAG, "Error requesting permissions", e)
            false
        }
    }

    /**
     * Mở Health Connect settings
     */
    fun openSettings() {
        try {
            val intent = Intent().apply {
                action = HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS
            }
            context.startActivity(intent)
        } catch (e: Exception) {
            Log.e(TAG, "Error opening settings", e)
        }
    }

    /**
     * Sync dữ liệu từ Health Connect
     * @param forceRefresh If true, ignores lastReadTime and fetches all data from 7 days ago
     */
    suspend fun sync(callback: ReadCallback?, forceRefresh: Boolean = false) {
        Log.d(TAG, ">>> [STEP 1] sync() ENTRY - forceRefresh=$forceRefresh")
        callback?.onReadStart()
        Log.d(TAG, ">>> [STEP 2] onReadStart() callback fired")
        try {
            Log.d(TAG, ">>> [STEP 3] Calling readFromHealthConnect($forceRefresh)...")
            val count = readFromHealthConnect(forceRefresh)
            Log.d(TAG, ">>> [STEP 6] readFromHealthConnect returned: count=$count")
            Log.d(TAG, ">>> [STEP 7] Calling onReadComplete($count) callback...")
            callback?.onReadComplete(count)
            Log.d(TAG, ">>> [STEP 8] onReadComplete() done")
        } catch (e: Exception) {
            Log.e(TAG, ">>> [ERROR] Sync failed with exception", e)
            callback?.onReadError(e.message ?: "Unknown error")
        }
    }

    /**
     * Sync with explicit forceRefresh parameter
     */
    suspend fun syncWithForce(callback: ReadCallback?, forceRefresh: Boolean): Unit {
        Log.d(TAG, ">>> [STEP 1] syncWithForce() ENTRY - forceRefresh=$forceRefresh")
        callback?.onReadStart()
        Log.d(TAG, ">>> [STEP 2] onReadStart() callback fired")
        try {
            Log.d(TAG, ">>> [STEP 3] Calling readFromHealthConnect($forceRefresh)...")
            val count = readFromHealthConnect(forceRefresh)
            Log.d(TAG, ">>> [STEP 6] readFromHealthConnect returned: count=$count")
            Log.d(TAG, ">>> [STEP 7] Calling onReadComplete($count) callback...")
            callback?.onReadComplete(count)
            Log.d(TAG, ">>> [STEP 8] onReadComplete() done")
        } catch (e: Exception) {
            Log.e(TAG, ">>> [ERROR] Sync failed with exception", e)
            callback?.onReadError(e.message ?: "Unknown error")
        }
    }

    /**
     * Đọc dữ liệu từ Health Connect và lưu vào DB.
     * Sử dụng HealthDataRepository.insertObservationEntitiesSync() để đảm bảo
     * resolution pipeline được chạy tự động.
     * @param forceRefresh If true, ignores lastReadTime and fetches all data from 7 days ago
     */
    suspend fun readFromHealthConnect(forceRefresh: Boolean = false): Int = withContext(Dispatchers.IO) {
        Log.d(TAG, ">>> [STEP 3.1] readFromHealthConnect() ENTRY")

        // Check SDK availability
        Log.d(TAG, ">>> [STEP 3.2] Checking SDK status...")
        val sdkStatus = HealthConnectClient.getSdkStatus(context)
        Log.d(TAG, ">>> [STEP 3.2] HC SDK Status: $sdkStatus (SDK_AVAILABLE=3)")
        if (sdkStatus != HealthConnectClient.SDK_AVAILABLE) {
            Log.w(TAG, ">>> [STEP 3.2] FAIL: SDK not available (status=$sdkStatus)")
            Log.w(TAG, "SDK_UNAVAILABLE=1, SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED=2, SDK_AVAILABLE=3")
            return@withContext 0
        }
        Log.d(TAG, ">>> [STEP 3.2] SDK check PASSED")

        Log.d(TAG, ">>> [STEP 3.3] Getting HealthConnectClient...")
        val client = try {
            HealthConnectClient.getOrCreate(context)
        } catch (e: Exception) {
            Log.e(TAG, ">>> [STEP 3.3] FAIL: Failed to get HealthConnectClient", e)
            return@withContext 0
        }
        Log.d(TAG, ">>> [STEP 3.3] HealthConnectClient created successfully")

        // Get last read time to only fetch new data
        val lastReadTime = prefs.getLong("last_read_time", 0L)
        Log.d(TAG, ">>> [STEP 3.4] lastReadTime from prefs: $lastReadTime")

        val startInstant = if (forceRefresh || lastReadTime <= 0) {
            val sevenDaysAgo = System.currentTimeMillis() - (7L * 24 * 60 * 60 * 1000)
            Log.d(TAG, ">>> [STEP 3.4] ForceRefresh OR first sync - using 7 days ago: $sevenDaysAgo")
            Instant.ofEpochMilli(sevenDaysAgo)
        } else {
            // Always read from start of today at minimum, to catch third-party apps
            // (Garmin, Samsung Health, Fitbit) that retroactively sync historical timestamps
            val todayStartMillis = java.util.Calendar.getInstance().apply {
                set(java.util.Calendar.HOUR_OF_DAY, 0)
                set(java.util.Calendar.MINUTE, 0)
                set(java.util.Calendar.SECOND, 0)
                set(java.util.Calendar.MILLISECOND, 0)
            }.timeInMillis
            val effectiveStart = minOf(lastReadTime, todayStartMillis)
            Log.d(TAG, ">>> [STEP 3.4] Normal mode - lastReadTime: $lastReadTime, todayStart: $todayStartMillis, effectiveStart: $effectiveStart")
            Instant.ofEpochMilli(effectiveStart)
        }

        val timeRangeFilter = TimeRangeFilter.after(startInstant)
        Log.d(TAG, ">>> [STEP 3.5] TimeRangeFilter created: from $startInstant")

        try {
            // Read all metric types in parallel — previously sequential (15 calls × ~300ms = ~4-5s)
            Log.d(TAG, ">>> [STEP 3.6] Reading all HC metrics in parallel...")
            val allEntities = coroutineScope {
                listOf(
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(HeartRateRecord::class, timeRangeFilter))
                            response.records.flatMap { record ->
                                record.samples.map { sample ->
                                    createEntity("HEART_RATE", sample.beatsPerMinute.toDouble(), "bpm", sample.time.toEpochMilli(), record.metadata.dataOrigin.packageName)
                                }
                            }.also { Log.d(TAG, ">>> HR: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> HR FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(StepsRecord::class, timeRangeFilter))
                            response.records.map { record ->
                                createEntity("STEP_COUNT", record.count.toDouble(), "steps", record.startTime.toEpochMilli(), record.metadata.dataOrigin.packageName)
                            }.also { Log.d(TAG, ">>> Steps: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> Steps FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(ActiveCaloriesBurnedRecord::class, timeRangeFilter))
                            response.records.map { record ->
                                createEntity("ACTIVE_ENERGY_BURNED", record.energy.inKilocalories, "kcal", record.startTime.toEpochMilli(), record.metadata.dataOrigin.packageName)
                            }.also { Log.d(TAG, ">>> ActiveCal: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> ActiveCal FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(TotalCaloriesBurnedRecord::class, timeRangeFilter))
                            response.records.map { record ->
                                createEntity("TOTAL_CALORIES_BURNED", record.energy.inKilocalories, "kcal", record.startTime.toEpochMilli(), record.metadata.dataOrigin.packageName)
                            }.also { Log.d(TAG, ">>> TotalCal: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> TotalCal FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(DistanceRecord::class, timeRangeFilter))
                            response.records.map { record ->
                                createEntity("DISTANCE_WALKING_RUNNING", record.distance.inKilometers, "km", record.startTime.toEpochMilli(), record.metadata.dataOrigin.packageName)
                            }.also { Log.d(TAG, ">>> Distance: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> Distance FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(FloorsClimbedRecord::class, timeRangeFilter))
                            response.records.map { record ->
                                createEntity("FLIGHTS_CLIMBED", record.floors.toDouble(), "floors", record.startTime.toEpochMilli(), record.metadata.dataOrigin.packageName)
                            }.also { Log.d(TAG, ">>> Floors: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> Floors FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(BloodPressureRecord::class, timeRangeFilter))
                            response.records.flatMap { record ->
                                listOf(
                                    createEntity("BLOOD_PRESSURE_SYSTOLIC", record.systolic.inMillimetersOfMercury, "mmHg", record.time.toEpochMilli(), record.metadata.dataOrigin.packageName),
                                    createEntity("BLOOD_PRESSURE_DIASTOLIC", record.diastolic.inMillimetersOfMercury, "mmHg", record.time.toEpochMilli(), record.metadata.dataOrigin.packageName)
                                )
                            }.also { Log.d(TAG, ">>> BP: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> BP FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(BloodGlucoseRecord::class, timeRangeFilter))
                            response.records.map { record ->
                                createEntity("BLOOD_GLUCOSE", record.level.inMilligramsPerDeciliter, "mg/dL", record.time.toEpochMilli(), record.metadata.dataOrigin.packageName)
                            }.also { Log.d(TAG, ">>> Glucose: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> Glucose FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(BodyTemperatureRecord::class, timeRangeFilter))
                            response.records.map { record ->
                                createEntity("TEMPERATURE", record.temperature.inCelsius, "C", record.time.toEpochMilli(), record.metadata.dataOrigin.packageName)
                            }.also { Log.d(TAG, ">>> Temp: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> Temp FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(OxygenSaturationRecord::class, timeRangeFilter))
                            response.records.map { record ->
                                createEntity("SPO2", record.percentage.value, "%", record.time.toEpochMilli(), record.metadata.dataOrigin.packageName)
                            }.also { Log.d(TAG, ">>> SpO2: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> SpO2 FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(BasalMetabolicRateRecord::class, timeRangeFilter))
                            response.records.map { record ->
                                createEntity("BASAL_ENERGY_BURNED", record.basalMetabolicRate.inKilocaloriesPerDay, "kcal/day", record.time.toEpochMilli(), record.metadata.dataOrigin.packageName)
                            }.also { Log.d(TAG, ">>> BMR: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> BMR FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(HeightRecord::class, timeRangeFilter))
                            val latest = response.records.maxByOrNull { it.time.toEpochMilli() }
                            listOfNotNull(latest?.let { createEntity("HEIGHT", it.height.inMeters * 100, "cm", it.time.toEpochMilli(), it.metadata.dataOrigin.packageName) })
                                .also { Log.d(TAG, ">>> Height: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> Height FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(WeightRecord::class, timeRangeFilter))
                            val latest = response.records.maxByOrNull { it.time.toEpochMilli() }
                            listOfNotNull(latest?.let { createEntity("WEIGHT", it.weight.inKilograms, "kg", it.time.toEpochMilli(), it.metadata.dataOrigin.packageName) })
                                .also { Log.d(TAG, ">>> Weight: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> Weight FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(ExerciseSessionRecord::class, timeRangeFilter))
                            response.records.map { record ->
                                val durationMin = (record.endTime.toEpochMilli() - record.startTime.toEpochMilli()) / 60000.0
                                createEntity("EXERCISE_TIME", durationMin, "min", record.startTime.toEpochMilli(), record.metadata.dataOrigin.packageName)
                            }.also { Log.d(TAG, ">>> Exercise: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> Exercise FAILED: ${e.message}"); emptyList() }
                    },
                    async {
                        try {
                            val response = client.readRecords(ReadRecordsRequest(SleepSessionRecord::class, timeRangeFilter))
                            response.records.map { record ->
                                val durationHr = (record.endTime.toEpochMilli() - record.startTime.toEpochMilli()) / 3600000.0
                                createEntity("SLEEP_DURATION", durationHr, "hr", record.startTime.toEpochMilli(), record.metadata.dataOrigin.packageName)
                            }.also { Log.d(TAG, ">>> Sleep: ${it.size} entities") }
                        } catch (e: Exception) { Log.w(TAG, ">>> Sleep FAILED: ${e.message}"); emptyList() }
                    }
                ).awaitAll().flatten()
            }
            Log.d(TAG, ">>> [STEP 3.17] All metrics read in parallel. Total entities: ${allEntities.size}")

            // Insert via Repository - resolution pipeline tự chạy
            if (allEntities.isNotEmpty()) {
                Log.d(TAG, ">>> [STEP 3.18] Inserting ${allEntities.size} entities to DB...")
                val repo = HealthDataRepository.getInstance(context)
                val inserted = repo.insertObservations(allEntities)
                Log.d(TAG, ">>> [STEP 3.18] Inserted $inserted records via Repository")

                // Update last read time
                prefs.edit().putLong("last_read_time", System.currentTimeMillis()).apply()
                Log.d(TAG, ">>> [STEP 3.18] last_read_time updated")
            } else {
                Log.d(TAG, ">>> [STEP 3.17] No entities to insert (allEntities is empty)")
            }

            Log.d(TAG, ">>> [STEP 3.19] Returning count: ${allEntities.size}")
            return@withContext allEntities.size

        } catch (e: Exception) {
            Log.e(TAG, ">>> [STEP 3.X] ERROR reading from Health Connect", e)
            return@withContext 0
        }
    }

    /**
     * Tạo deterministic ID dựa trên nội dung record để tránh trùng lặp
     */
    private fun createDeterministicId(metricKey: String, value: Double, capturedAt: Long): String {
        val input = "$metricKey|$value|$capturedAt|$VIRTUAL_DEVICE_ID"
        val md = MessageDigest.getInstance("SHA-256")
        val digest = md.digest(input.toByteArray())
        return digest.fold("") { str, it -> str + "%02x".format(it) }.take(32)
    }

    private fun createEntity(
        metricKey: String,
        value: Double,
        unit: String,
        capturedAt: Long,
        sourcePackage: String? = null
    ): HealthObservationEntity {
        val priority = BrandTierConfig.resolveFromHCSource(sourcePackage)
        Log.d(TAG, "createEntity: metric=$metricKey pkg=$sourcePackage priority=$priority value=$value $unit")
        return HealthObservationEntity(
            observationId = createDeterministicId(metricKey, value, capturedAt),
            deviceId = VIRTUAL_DEVICE_ID,
            rawRef = null,
            envelopeId = null,
            metricKey = metricKey,
            valueType = "NUMBER",
            value = value.toString(),
            unit = unit,
            capturedAt = capturedAt,
            syncStatus = 0,
            createdAt = System.currentTimeMillis(),
            sourcePriority = priority,
            confidenceScore = when (priority) { 1 -> 0.85; 2 -> 0.80; else -> 0.65 },
            isCanonical = null,
            resolutionStatus = "pending",
            resolutionReason = null,
            resolutionBatchId = null,
            sourcePackage = sourcePackage
        )
    }

    /**
     * Lấy số records chờ sync (sync_status = 0)
     */
    suspend fun getPendingCount(): Int = withContext(Dispatchers.IO) {
        try {
            val dao = BoracleDatabase.getHealthObservationDao(context)
            dao.getUnsyncedCount()
        } catch (e: Exception) {
            Log.e(TAG, "Error getting pending count", e)
            0
        }
    }

    /**
     * Dọn dữ liệu cũ (retention policy)
     */
    suspend fun cleanupOldData() = withContext(Dispatchers.IO) {
        val cutoffTime = System.currentTimeMillis() - (30L * 24 * 60 * 60 * 1000)
        Log.d(TAG, "Cleanup cutoff: ${cutoffTime}")
    }
}
