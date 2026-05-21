package com.sangquangnqs.BoracleApp.healthconnect

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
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
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity
import com.sangquangnqs.BoracleApp.database.repository.HealthDataRepository
import kotlinx.coroutines.Dispatchers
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
        // Use existing device ID from DB
        private const val VIRTUAL_DEVICE_ID = "healthconnect:android"

        // Source priority cho resolution (Step 2)
        // 1 = Medical Grade, 2 = BLE, 3 = Health Connect, 4 = Manual
        private const val SOURCE_PRIORITY = 3

        @Volatile
        private var INSTANCE: HCSyncService? = null

        fun getInstance(context: Context): HCSyncService {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: HCSyncService(context.applicationContext).also { INSTANCE = it }
            }
        }
    }

    private val prefs: SharedPreferences = context.getSharedPreferences("hc_sync_prefs", Context.MODE_PRIVATE)

    // Callback
    interface ReadCallback {
        fun onReadStart()
        fun onReadProgress(current: Int, total: Int)
        fun onReadComplete(count: Int)
        fun onReadError(error: String)
    }

    /**
     * Các permissions cần thiết - Health Connect
     */
    private val PERMISSIONS = setOf(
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
    )

    /**
     * Kiểm tra Health Connect SDK có available không
     */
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
            Log.d(TAG, ">>> [STEP 3.4] Normal mode - using lastReadTime: $lastReadTime")
            Instant.ofEpochMilli(lastReadTime)
        }

        val timeRangeFilter = TimeRangeFilter.after(startInstant)
        Log.d(TAG, ">>> [STEP 3.5] TimeRangeFilter created: from $startInstant")

        val allEntities = mutableListOf<HealthObservationEntity>()
        var totalRecords = 0

        try {
            // 1. Read Heart Rate
            Log.d(TAG, ">>> [STEP 3.6] Reading Heart Rate...")
            try {
                val request = ReadRecordsRequest(HeartRateRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val hrBlockCount = response.records.size
                var hrSampleCount = 0
                response.records.forEach { record ->
                    val samplesInBlock = record.samples.size
                    hrSampleCount += samplesInBlock
                    Log.d(TAG, ">>> [STEP 3.6] HR block: ${record.startTime} - ${record.endTime}, samples: $samplesInBlock")
                    record.samples.forEach { sample ->
                        allEntities.add(createEntity(
                            metricKey = "HEART_RATE",
                            value = sample.beatsPerMinute.toDouble(),
                            unit = "bpm",
                            capturedAt = sample.time.toEpochMilli()
                        ))
                    }
                }
                totalRecords += allEntities.size
                Log.d(TAG, ">>> [STEP 3.6] Heart Rate: $hrBlockCount blocks, $hrSampleCount samples -> ${allEntities.size} entities")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.6] Heart Rate FAILED: ${e.message}")
            }

            // 2. Read Steps
            Log.d(TAG, ">>> [STEP 3.7] Reading Steps...")
            try {
                val request = ReadRecordsRequest(StepsRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val stepsBlockCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.7] Steps: $stepsBlockCount blocks found")
                response.records.forEach { record ->
                    Log.d(TAG, ">>> [STEP 3.7] Step block: start=${record.startTime}, count=${record.count}")
                    allEntities.add(createEntity(
                        metricKey = "STEP_COUNT",
                        value = record.count.toDouble(),
                        unit = "steps",
                        capturedAt = record.startTime.toEpochMilli()
                    ))
                }
                totalRecords = allEntities.size
                Log.d(TAG, ">>> [STEP 3.7] Steps processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.7] Steps FAILED: ${e.message}")
            }

            // 3. Read Active Calories Burned
            Log.d(TAG, ">>> [STEP 3.8] Reading Active Calories...")
            try {
                val request = ReadRecordsRequest(ActiveCaloriesBurnedRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val calBlockCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.8] Active Calories: $calBlockCount blocks found")
                response.records.forEach { record ->
                    Log.d(TAG, ">>> [STEP 3.8] Cal block: start=${record.startTime}, kcal=${record.energy.inKilocalories}")
                    allEntities.add(createEntity(
                        metricKey = "ACTIVE_ENERGY_BURNED",
                        value = record.energy.inKilocalories,
                        unit = "kcal",
                        capturedAt = record.startTime.toEpochMilli()
                    ))
                }
                totalRecords = allEntities.size
                Log.d(TAG, ">>> [STEP 3.8] Active Calories processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.8] Active Calories FAILED: ${e.message}")
            }

            // 4. Read Basal Metabolic Rate (snapshot)
            Log.d(TAG, ">>> [STEP 3.9] Reading Basal Metabolic Rate...")
            try {
                val request = ReadRecordsRequest(BasalMetabolicRateRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val bmrCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.9] BMR: $bmrCount records found")
                response.records.forEach { record ->
                    Log.d(TAG, ">>> [STEP 3.9] BMR: time=${record.time}, kcal/day=${record.basalMetabolicRate.inKilocaloriesPerDay}")
                    allEntities.add(createEntity(
                        metricKey = "BASAL_METABOLIC_RATE",
                        value = record.basalMetabolicRate.inKilocaloriesPerDay,
                        unit = "kcal/day",
                        capturedAt = record.time.toEpochMilli()
                    ))
                }
                Log.d(TAG, ">>> [STEP 3.9] BMR processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.9] BMR FAILED: ${e.message}")
            }

            // 5. Read Distance
            Log.d(TAG, ">>> [STEP 3.10] Reading Distance...")
            try {
                val request = ReadRecordsRequest(DistanceRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val distCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.10] Distance: $distCount blocks found")
                response.records.forEach { record ->
                    Log.d(TAG, ">>> [STEP 3.10] Distance: start=${record.startTime}, km=${record.distance.inKilometers}")
                    allEntities.add(createEntity(
                        metricKey = "DISTANCE",
                        value = record.distance.inKilometers,
                        unit = "km",
                        capturedAt = record.startTime.toEpochMilli()
                    ))
                }
                Log.d(TAG, ">>> [STEP 3.10] Distance processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.10] Distance FAILED: ${e.message}")
            }

            // 6. Read Floors Climbed
            Log.d(TAG, ">>> [STEP 3.11] Reading Floors Climbed...")
            try {
                val request = ReadRecordsRequest(FloorsClimbedRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val floorCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.11] Floors: $floorCount blocks found")
                response.records.forEach { record ->
                    Log.d(TAG, ">>> [STEP 3.11] Floors: start=${record.startTime}, floors=${record.floors}")
                    allEntities.add(createEntity(
                        metricKey = "FLOORS_CLIMBED",
                        value = record.floors.toDouble(),
                        unit = "floors",
                        capturedAt = record.startTime.toEpochMilli()
                    ))
                }
                Log.d(TAG, ">>> [STEP 3.11] Floors processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.11] Floors FAILED: ${e.message}")
            }

            // 7. Read Blood Pressure (snapshot)
            Log.d(TAG, ">>> [STEP 3.12] Reading Blood Pressure...")
            try {
                val request = ReadRecordsRequest(BloodPressureRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val bpCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.12] Blood Pressure: $bpCount records found")
                response.records.forEach { record ->
                    Log.d(TAG, ">>> [STEP 3.12] BP: time=${record.time}, sys=${record.systolic.inMillimetersOfMercury}, dia=${record.diastolic.inMillimetersOfMercury}")
                    allEntities.add(createEntity(
                        metricKey = "BLOOD_PRESSURE_SYSTOLIC",
                        value = record.systolic.inMillimetersOfMercury,
                        unit = "mmHg",
                        capturedAt = record.time.toEpochMilli()
                    ))
                    allEntities.add(createEntity(
                        metricKey = "BLOOD_PRESSURE_DIASTOLIC",
                        value = record.diastolic.inMillimetersOfMercury,
                        unit = "mmHg",
                        capturedAt = record.time.toEpochMilli()
                    ))
                }
                Log.d(TAG, ">>> [STEP 3.12] Blood Pressure processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.12] Blood Pressure FAILED: ${e.message}")
            }

            // 8. Read Blood Glucose (snapshot - single point)
            Log.d(TAG, ">>> [STEP 3.13] Reading Blood Glucose...")
            try {
                val request = ReadRecordsRequest(BloodGlucoseRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val glucoseCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.13] Blood Glucose: $glucoseCount records found")
                response.records.forEach { record ->
                    Log.d(TAG, ">>> [STEP 3.13] Glucose: time=${record.time}, mg/dL=${record.level.inMilligramsPerDeciliter}")
                    allEntities.add(createEntity(
                        metricKey = "BLOOD_GLUCOSE",
                        value = record.level.inMilligramsPerDeciliter,
                        unit = "mg/dL",
                        capturedAt = record.time.toEpochMilli()
                    ))
                }
                Log.d(TAG, ">>> [STEP 3.13] Blood Glucose processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.13] Blood Glucose FAILED: ${e.message}")
            }

            // 9. Read Body Temperature (snapshot - single point)
            Log.d(TAG, ">>> [STEP 3.14] Reading Body Temperature...")
            try {
                val request = ReadRecordsRequest(BodyTemperatureRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val tempCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.14] Body Temperature: $tempCount records found")
                response.records.forEach { record ->
                    Log.d(TAG, ">>> [STEP 3.14] Temp: time=${record.time}, C=${record.temperature.inCelsius}")
                    allEntities.add(createEntity(
                        metricKey = "BODY_TEMPERATURE",
                        value = record.temperature.inCelsius,
                        unit = "C",
                        capturedAt = record.time.toEpochMilli()
                    ))
                }
                Log.d(TAG, ">>> [STEP 3.14] Body Temperature processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.14] Body Temperature FAILED: ${e.message}")
            }

            // 10. Read Oxygen Saturation (SpO2) - snapshot
            Log.d(TAG, ">>> [STEP 3.15] Reading Oxygen Saturation...")
            try {
                val request = ReadRecordsRequest(OxygenSaturationRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val spo2Count = response.records.size
                Log.d(TAG, ">>> [STEP 3.15] SpO2: $spo2Count records found")
                response.records.forEach { record ->
                    Log.d(TAG, ">>> [STEP 3.15] SpO2: time=${record.time}, %=${record.percentage.value}")
                    allEntities.add(createEntity(
                        metricKey = "OXYGEN_SATURATION",
                        value = record.percentage.value,
                        unit = "%",
                        capturedAt = record.time.toEpochMilli()
                    ))
                }
                Log.d(TAG, ">>> [STEP 3.15] SpO2 processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.15] SpO2 FAILED: ${e.message}")
            }

            // 11. Read Resting Heart Rate - SKIPPED (API check pending)
            Log.d(TAG, ">>> [STEP 3.11] Resting HR - SKIPPED")

            // 12. Read Height (snapshot - lấy record mới nhất)
            Log.d(TAG, ">>> [STEP 3.12] Reading Height...")
            try {
                val request = ReadRecordsRequest(HeightRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val heightCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.12] Height: $heightCount records found")
                if (response.records.isNotEmpty()) {
                    val latest = response.records.maxByOrNull { it.time.toEpochMilli() }
                    latest?.let { record ->
                        Log.d(TAG, ">>> [STEP 3.12] Height: cm=${record.height.inMeters * 100}")
                        allEntities.add(createEntity(
                            metricKey = "HEIGHT",
                            value = record.height.inMeters * 100,
                            unit = "cm",
                            capturedAt = record.time.toEpochMilli()
                        ))
                    }
                }
                Log.d(TAG, ">>> [STEP 3.12] Height processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.12] Height FAILED: ${e.message}")
            }

            // 13. Read Weight (snapshot - lấy record mới nhất)
            Log.d(TAG, ">>> [STEP 3.13] Reading Weight...")
            try {
                val request = ReadRecordsRequest(WeightRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val weightCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.13] Weight: $weightCount records found")
                if (response.records.isNotEmpty()) {
                    val latest = response.records.maxByOrNull { it.time.toEpochMilli() }
                    latest?.let { record ->
                        Log.d(TAG, ">>> [STEP 3.13] Weight: kg=${record.weight.inKilograms}")
                        allEntities.add(createEntity(
                            metricKey = "WEIGHT",
                            value = record.weight.inKilograms,
                            unit = "kg",
                            capturedAt = record.time.toEpochMilli()
                        ))
                    }
                }
                Log.d(TAG, ">>> [STEP 3.13] Weight processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.13] Weight FAILED: ${e.message}")
            }

            // 17. Read Total Calories Burned (bao gồm cả BMR)
            Log.d(TAG, ">>> [STEP 3.14] Reading Total Calories Burned...")
            try {
                val request = ReadRecordsRequest(TotalCaloriesBurnedRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val tCalCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.14] Total Calories: $tCalCount blocks found")
                response.records.forEach { record ->
                    Log.d(TAG, ">>> [STEP 3.14] Total Cal: start=${record.startTime}, kcal=${record.energy.inKilocalories}")
                    allEntities.add(createEntity(
                        metricKey = "TOTAL_CALORIES_BURNED",
                        value = record.energy.inKilocalories,
                        unit = "kcal",
                        capturedAt = record.startTime.toEpochMilli()
                    ))
                }
                Log.d(TAG, ">>> [STEP 3.14] Total Calories processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.14] Total Calories FAILED: ${e.message}")
            }

            // 15. Read Exercise Sessions
            Log.d(TAG, ">>> [STEP 3.15] Reading Exercise Sessions...")
            try {
                val request = ReadRecordsRequest(ExerciseSessionRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val exCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.15] Exercise: $exCount sessions found")
                response.records.forEach { record ->
                    val durationMs = record.endTime.toEpochMilli() - record.startTime.toEpochMilli()
                    val durationMin = durationMs / 60000.0
                    Log.d(TAG, ">>> [STEP 3.15] Exercise: type=${record.exerciseType}, duration=${durationMin}min")
                    allEntities.add(createEntity(
                        metricKey = "EXERCISE_DURATION",
                        value = durationMin,
                        unit = "min",
                        capturedAt = record.startTime.toEpochMilli()
                    ))
                }
                Log.d(TAG, ">>> [STEP 3.15] Exercise processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.15] Exercise FAILED: ${e.message}")
            }

            // 19. Read Sleep Sessions
            Log.d(TAG, ">>> [STEP 3.16] Reading Sleep Sessions...")
            try {
                val request = ReadRecordsRequest(SleepSessionRecord::class, timeRangeFilter)
                val response = client.readRecords(request)
                val sleepCount = response.records.size
                Log.d(TAG, ">>> [STEP 3.16] Sleep: $sleepCount sessions found")
                response.records.forEach { record ->
                    val durationMs = record.endTime.toEpochMilli() - record.startTime.toEpochMilli()
                    val durationHr = durationMs / 3600000.0
                    Log.d(TAG, ">>> [STEP 3.16] Sleep: start=${record.startTime}, duration=${durationHr}h")
                    allEntities.add(createEntity(
                        metricKey = "SLEEP_DURATION",
                        value = durationHr,
                        unit = "hr",
                        capturedAt = record.startTime.toEpochMilli()
                    ))
                }
                Log.d(TAG, ">>> [STEP 3.16] Sleep processed: ${allEntities.size} entities total")
            } catch (e: Exception) {
                Log.w(TAG, ">>> [STEP 3.16] Sleep FAILED: ${e.message}")
            }

            Log.d(TAG, ">>> [STEP 3.17] All metrics read. Total entities: ${allEntities.size}")

            // DEBUG: Log all entities before insert
            if (allEntities.isNotEmpty()) {
                val minTs = allEntities.minOf { it.capturedAt }
                val maxTs = allEntities.maxOf { it.capturedAt }
                val dateFormat = java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS")
                Log.d(TAG, ">>> [DEBUG BEFORE INSERT] ${allEntities.size} entities")
                Log.d(TAG, ">>> [DEBUG BEFORE INSERT] Time window: ${dateFormat.format(java.util.Date(minTs))} to ${dateFormat.format(java.util.Date(maxTs))}")
                Log.d(TAG, ">>> [DEBUG BEFORE INSERT] Timestamps: minTs=$minTs, maxTs=$maxTs")

                // Log each entity
                allEntities.forEachIndexed { index, entity ->
                    Log.d(TAG, ">>> [DEBUG ENTITY $index] id=${entity.observationId.take(8)}, metric=${entity.metricKey}, value=${entity.value}, captured=${entity.capturedAt}")
                }
            }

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
        capturedAt: Long
    ): HealthObservationEntity {
        return HealthObservationEntity(
            observationId = createDeterministicId(metricKey, value, capturedAt),
            deviceId = VIRTUAL_DEVICE_ID,
            rawRef = null,
            envelopeId = null,
            metricKey = metricKey,
            valueType = "numeric",
            value = value.toString(),
            unit = unit,
            capturedAt = capturedAt,
            syncStatus = 0,
            createdAt = System.currentTimeMillis(),
            sourcePriority = SOURCE_PRIORITY,
            confidenceScore = 0.7,
            isCanonical = null,
            resolutionStatus = "pending",
            resolutionReason = null,
            resolutionBatchId = null,
            spikeState = null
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
