package com.sangquangnqs.BoracleApp

import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.database.entity.DailySummaryEntity
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity
import kotlinx.coroutines.*
import java.text.SimpleDateFormat
import java.util.*

/**
 * HealthDBModule - Native Bridge cho Room Database Query
 *
 * Cung cấp:
 * - getTodaySummary(): Promise<JSON> - Lấy tóm tắt sức khỏe hôm nay từ Room DB
 * - getTodayObservations(): Promise<JSON> - Lấy tất cả observations hôm nay
 * - getMetricSummary(metricKey: String): Promise<JSON> - Lấy tóm tắt cho 1 metric cụ thể
 *
 * Event:
 * - DB_UPDATED: Được bắn khi có dữ liệu mới từ BLE Buffer Flush hoặc Health Connect sync
 */
class HealthDBModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "HealthDBModule"
        const val TAG = "HealthDBModule"
        const val EVENT_DB_UPDATED = "com.sangquangnqs.HealthDB.DB_UPDATED"

        // Metric key mapping (JS -> DB)
        val METRIC_KEYS = mapOf(
            "heartRate" to "HEART_RATE",
            "bloodPressure" to "BLOOD_PRESSURE",
            "bloodPressureSystolic" to "BLOOD_PRESSURE_SYSTOLIC",
            "bloodPressureDiastolic" to "BLOOD_PRESSURE_DIASTOLIC",
            "spo2" to "SPO2",
            "temperature" to "TEMPERATURE",
            "steps" to "STEP_COUNT",
            "calories" to "ACTIVE_ENERGY_BURNED",
            "hrv" to "HEART_RATE_VARIABILITY_SDNN",
            "respiratoryRate" to "RESPIRATION_RATE",
            "bmi" to "BODY_MASS_INDEX",
            "bodyFat" to "BODY_FAT_PERCENTAGE",
            "vo2Max" to "VO2_MAX"
        )

        // DB metric key -> display label
        val METRIC_LABELS = mapOf(
            "HEART_RATE" to "Heart Rate",
            "BLOOD_PRESSURE_SYSTOLIC" to "Blood Pressure (Systolic)",
            "BLOOD_PRESSURE_DIASTOLIC" to "Blood Pressure (Diastolic)",
            "SPO2" to "SpO2",
            "TEMPERATURE" to "Temperature",
            "STEP_COUNT" to "Steps",
            "ACTIVE_ENERGY_BURNED" to "Calories",
            "HEART_RATE_VARIABILITY_SDNN" to "HRV",
            "RESPIRATION_RATE" to "Respiratory Rate",
            "BODY_MASS_INDEX" to "BMI",
            "BODY_FAT_PERCENTAGE" to "Body Fat",
            "VO2_MAX" to "VO2 Max"
        )
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val dateFormat = SimpleDateFormat("yyyy-MM-dd", Locale.US)

    override fun getName(): String = NAME

    private fun sendEvent(eventName: String, params: WritableMap?) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    /**
     * Lấy timestamp đầu ngày hôm nay (00:00:00)
     */
    private fun getTodayStartMillis(): Long {
        val calendar = Calendar.getInstance()
        calendar.set(Calendar.HOUR_OF_DAY, 0)
        calendar.set(Calendar.MINUTE, 0)
        calendar.set(Calendar.SECOND, 0)
        calendar.set(Calendar.MILLISECOND, 0)
        return calendar.timeInMillis
    }

    /**
     * Lấy timestamp cuối ngày hôm nay (23:59:59.999)
     */
    private fun getTodayEndMillis(): Long {
        val calendar = Calendar.getInstance()
        calendar.set(Calendar.HOUR_OF_DAY, 23)
        calendar.set(Calendar.MINUTE, 59)
        calendar.set(Calendar.SECOND, 59)
        calendar.set(Calendar.MILLISECOND, 999)
        return calendar.timeInMillis
    }

    /**
     * getTodaySummary() - Main API cho HomeScreen
     *
     * Query Room DB, tính toán summary stats cho tất cả metrics trong ngày,
     * trả về JSON với format:
     * {
     *   date: "2026-05-17",
     *   metrics: {
     *     HEART_RATE: { latest: {...}, stats: {...} },
     *     SPO2: { latest: {...}, stats: {...} },
     *     ...
     *   },
     *   summary: {
     *     totalObservations: 1234,
     *     metricsAvailable: ["HEART_RATE", "SPO2", ...],
     *     lastUpdated: 1715904000000
     *   }
     * }
     */
    @ReactMethod
    fun getTodaySummary(promise: Promise) {
        scope.launch {
            try {
                val dao = BoracleDatabase.getHealthObservationDao(reactContext)
                val todayStart = getTodayStartMillis()
                val todayEnd = getTodayEndMillis()

                // Get all today's observations
                val observations = dao.getByTimeRange(todayStart, todayEnd)
                Log.d(TAG, "getTodaySummary: found ${observations.size} observations for today")

                if (observations.isEmpty()) {
                    val emptyResult = Arguments.createMap().apply {
                        putString("date", dateFormat.format(Date()))
                        putMap("metrics", Arguments.createMap())
                        putMap("summary", Arguments.createMap().apply {
                            putInt("totalObservations", 0)
                            putArray("metricsAvailable", Arguments.createArray())
                            putDouble("lastUpdated", System.currentTimeMillis().toDouble())
                        })
                    }
                    promise.resolve(emptyResult)
                    return@launch
                }

                // Group observations by metric_key
                val byMetric = observations.groupBy { it.metricKey }

                // Build metrics map
                val metricsMap = Arguments.createMap()
                val availableMetrics = Arguments.createArray()

                for ((metricKey, metricObs) in byMetric) {
                    availableMetrics.pushString(metricKey)

                    // Latest observation
                    val latest = metricObs.maxByOrNull { it.capturedAt }

                    // Stats calculation
                    val values = metricObs.mapNotNull {
                        try { it.value.toDoubleOrNull() } catch (e: Exception) { null }
                    }

                    val stats = Arguments.createMap().apply {
                        if (values.isNotEmpty()) {
                            putDouble("avg", values.average())
                            putDouble("min", values.minOrNull() ?: 0.0)
                            putDouble("max", values.maxOrNull() ?: 0.0)
                        } else {
                            putDouble("avg", 0.0)
                            putDouble("min", 0.0)
                            putDouble("max", 0.0)
                        }
                        putInt("count", metricObs.size)
                        putDouble("firstAt", (metricObs.minOfOrNull { it.capturedAt } ?: 0L).toDouble())
                        putDouble("lastAt", (metricObs.maxOfOrNull { it.capturedAt } ?: 0L).toDouble())
                    }

                    // Latest observation map
                    val latestMap = Arguments.createMap().apply {
                        putString("observationId", latest?.observationId)
                        putString("metricKey", metricKey)
                        putString("value", latest?.value)
                        putString("valueType", latest?.valueType)
                        putString("unit", latest?.unit)
                        putDouble("capturedAt", (latest?.capturedAt ?: 0L).toDouble())
                        putString("deviceId", latest?.deviceId)
                        putString("label", METRIC_LABELS[metricKey] ?: metricKey)
                    }

                    metricsMap.putMap(metricKey, Arguments.createMap().apply {
                        putMap("latest", latestMap)
                        putMap("stats", stats)
                    })
                }

                // Build result
                val result = Arguments.createMap().apply {
                    putString("date", dateFormat.format(Date()))
                    putMap("metrics", metricsMap)
                    putMap("summary", Arguments.createMap().apply {
                        putInt("totalObservations", observations.size)
                        putArray("metricsAvailable", availableMetrics)
                        putDouble("lastUpdated", System.currentTimeMillis().toDouble())
                        putInt("uniqueDevices", observations.map { it.deviceId }.distinct().size)
                    })
                }

                promise.resolve(result)
                Log.d(TAG, "getTodaySummary: resolved with ${byMetric.size} metrics")

            } catch (e: Exception) {
                Log.e(TAG, "getTodaySummary failed", e)
                promise.reject("SUMMARY_ERROR", e.message, e)
            }
        }
    }

    /**
     * getMetricSummary(metricKey: String) - Lấy summary cho 1 metric cụ thể
     */
    @ReactMethod
    fun getMetricSummary(metricKey: String, promise: Promise) {
        scope.launch {
            try {
                val dao = BoracleDatabase.getHealthObservationDao(reactContext)
                val todayStart = getTodayStartMillis()
                val todayEnd = getTodayEndMillis()

                val observations = dao.getByTimeRange(todayStart, todayEnd)
                    .filter { it.metricKey == metricKey }

                if (observations.isEmpty()) {
                    val emptyResult = Arguments.createMap().apply {
                        putString("metricKey", metricKey)
                        putMap("latest", Arguments.createMap())
                        putMap("stats", Arguments.createMap().apply {
                            putDouble("avg", 0.0)
                            putDouble("min", 0.0)
                            putDouble("max", 0.0)
                            putInt("count", 0)
                        })
                    }
                    promise.resolve(emptyResult)
                    return@launch
                }

                val latest = observations.maxByOrNull { it.capturedAt }
                val values = observations.mapNotNull {
                    try { it.value.toDoubleOrNull() } catch (e: Exception) { null }
                }

                val result = Arguments.createMap().apply {
                    putString("metricKey", metricKey)
                    putMap("latest", Arguments.createMap().apply {
                        putString("observationId", latest?.observationId)
                        putString("value", latest?.value)
                        putString("unit", latest?.unit)
                        putDouble("capturedAt", (latest?.capturedAt ?: 0L).toDouble())
                    })
                    putMap("stats", Arguments.createMap().apply {
                        if (values.isNotEmpty()) {
                            putDouble("avg", values.average())
                            putDouble("min", values.minOrNull() ?: 0.0)
                            putDouble("max", values.maxOrNull() ?: 0.0)
                        } else {
                            putDouble("avg", 0.0)
                            putDouble("min", 0.0)
                            putDouble("max", 0.0)
                        }
                        putInt("count", observations.size)
                    })
                }

                promise.resolve(result)

            } catch (e: Exception) {
                Log.e(TAG, "getMetricSummary failed", e)
                promise.reject("METRIC_ERROR", e.message, e)
            }
        }
    }

    /**
     * getRecentObservations(limit: Int) - Lấy N observations gần nhất (bất kể ngày)
     */
    @ReactMethod
    fun getRecentObservations(limit: Int, promise: Promise) {
        scope.launch {
            try {
                val dao = BoracleDatabase.getHealthObservationDao(reactContext)
                val todayStart = getTodayStartMillis()

                // Get all since today start, take last N
                val all = dao.getSince(todayStart)
                val recent = all.takeLast(limit)

                val result = Arguments.createArray()
                for (obs in recent) {
                    result.pushMap(Arguments.createMap().apply {
                        putString("observationId", obs.observationId)
                        putString("metricKey", obs.metricKey)
                        putString("value", obs.value)
                        putString("unit", obs.unit)
                        putDouble("capturedAt", obs.capturedAt.toDouble())
                        putString("deviceId", obs.deviceId)
                        putInt("syncStatus", obs.syncStatus)
                    })
                }

                promise.resolve(result)

            } catch (e: Exception) {
                Log.e(TAG, "getRecentObservations failed", e)
                promise.reject("RECENT_ERROR", e.message, e)
            }
        }
    }

    /**
     * getDatabaseStats() - Lấy thống kê database (tổng số bản ghi, etc)
     */
    @ReactMethod
    fun getDatabaseStats(promise: Promise) {
        scope.launch {
            try {
                val obsDao = BoracleDatabase.getHealthObservationDao(reactContext)
                val summaryDao = BoracleDatabase.getDailySummaryDao(reactContext)

                val totalObs = obsDao.getCount()
                val unsyncedCount = obsDao.getUnsyncedCount()
                val summaryCount = summaryDao.getCount()

                val result = Arguments.createMap().apply {
                    putInt("totalObservations", totalObs)
                    putInt("unsyncedCount", unsyncedCount)
                    putInt("dailySummaryCount", summaryCount)
                }

                promise.resolve(result)

            } catch (e: Exception) {
                Log.e(TAG, "getDatabaseStats failed", e)
                promise.reject("STATS_ERROR", e.message, e)
            }
        }
    }

    /**
     * emitDbUpdatedEvent() - Manual trigger để bắn DB_UPDATED event
     * (Dùng cho testing hoặc khi cần force refresh)
     */
    @ReactMethod
    fun emitDbUpdatedEvent() {
        val params = Arguments.createMap().apply {
            putDouble("timestamp", System.currentTimeMillis().toDouble())
            putString("source", "manual")
        }
        sendEvent(EVENT_DB_UPDATED, params)
        Log.d(TAG, "DB_UPDATED event emitted (manual)")
    }

    /**
     * Gọi từ BleModule sau khi Buffer Flush thành công
     * Kotlin internal use - không cần @ReactMethod
     */
    fun notifyDatabaseUpdated(rawCount: Int, obsCount: Int, source: String = "ble_buffer_flush") {
        val params = Arguments.createMap().apply {
            putDouble("timestamp", System.currentTimeMillis().toDouble())
            putString("source", source)
            putInt("rawPacketsInserted", rawCount)
            putInt("observationsInserted", obsCount)
        }
        sendEvent(EVENT_DB_UPDATED, params)
        Log.d(TAG, "DB_UPDATED event emitted (source=$source, obs=$obsCount)")
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for NativeEventEmitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for NativeEventEmitter
    }
}
