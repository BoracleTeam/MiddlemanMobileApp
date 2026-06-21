package com.sangquangnqs.BoracleApp

import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.sangquangnqs.BoracleApp.ble.BrandTierConfig
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity
import com.sangquangnqs.BoracleApp.database.entity.DeviceEntity
import kotlinx.coroutines.runBlocking

/**
 * DataModule - Native Bridge cho Database CRUD Operations
 *
 * Chịu trách nhiệm:
 * - Health Observations: insert, query, sync
 * - Devices: CRUD operations
 * - Users: profile management
 * - Daily Summaries: aggregation queries
 */
class DataModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "DataModule"
        const val TAG = "DataModule"
    }

    override fun getName(): String = NAME

    private fun sendEvent(eventName: String, params: WritableMap?) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // DAO Getters
    // ═════════════════════════════════════════════════════════════════════════════

    private fun getObservationDao() = BoracleDatabase.getHealthObservationDao(reactContext)
    private fun getDeviceDao() = BoracleDatabase.getDeviceDao(reactContext)
    private fun getDailySummaryDao() = BoracleDatabase.getDailySummaryDao(reactContext)
    private fun getUserProfileDao() = BoracleDatabase.getUserProfileDao(reactContext)

    // ═════════════════════════════════════════════════════════════════════════════
    // Health Observations Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getUnsyncedHealthObservations(limit: Int, promise: Promise) {
        runBlocking {
            try {
                val observations = getObservationDao().getUnsynced(limit)
                val result = Arguments.createArray()
                observations.forEach { obs ->
                    val map = Arguments.createMap().apply {
                        putString("observationId", obs.observationId)
                        putString("deviceId", obs.deviceId)
                        putString("metricKey", obs.metricKey)
                        putString("value", obs.value)
                        putString("unit", obs.unit ?: "")
                        putDouble("capturedAt", obs.capturedAt.toDouble())
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getUnsyncedHealthObservations failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun markHealthObservationsSynced(observationIdsJson: String, promise: Promise) {
        runBlocking {
            try {
                val idsArray = org.json.JSONArray(observationIdsJson)
                val ids = mutableListOf<String>()
                for (i in 0 until idsArray.length()) {
                    ids.add(idsArray.getString(i))
                }
                ids.forEach { obsId ->
                    val obs = getObservationDao().getById(obsId)
                    if (obs != null) {
                        getObservationDao().update(obs.copy(syncStatus = 1))
                    }
                }
                promise.resolve(ids.size.toDouble())
            } catch (e: Exception) {
                Log.e(TAG, "markHealthObservationsSynced failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getUnsyncedHealthObservationsCount(promise: Promise) {
        runBlocking {
            try {
                val count = getObservationDao().getUnsynced(1000).size
                promise.resolve(count.toDouble())
            } catch (e: Exception) {
                Log.e(TAG, "getUnsyncedHealthObservationsCount failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getLatestObservationForMetric(metricKey: String, sinceTime: Double, promise: Promise) {
        runBlocking {
            try {
                val observation = getObservationDao().getLatestForMetricSince(metricKey, sinceTime.toLong())
                if (observation != null) {
                    val map = Arguments.createMap().apply {
                        putString("observationId", observation.observationId)
                        putString("deviceId", observation.deviceId)
                        putString("metricKey", observation.metricKey)
                        putString("value", observation.value)
                        putString("unit", observation.unit ?: "")
                        putDouble("capturedAt", observation.capturedAt.toDouble())
                        putInt("syncStatus", observation.syncStatus)
                    }
                    promise.resolve(map)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getLatestObservationForMetric failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getObservationsForChart(deviceId: String, metricKey: String, startTime: Double, endTime: Double, promise: Promise) {
        Log.d(TAG, "getObservationsForChart: device=$deviceId, key=$metricKey, range=$startTime-$endTime")

        runBlocking {
            try {
                val observations = if (deviceId.isEmpty() || deviceId == "all") {
                    getObservationDao().getForChartAllDevices(metricKey, startTime.toLong(), endTime.toLong())
                } else {
                    getObservationDao().getForChart(deviceId, metricKey, startTime.toLong(), endTime.toLong())
                }

                Log.d(TAG, "getObservationsForChart: found ${observations.size} observations")

                val result = Arguments.createArray()
                observations.forEach { obs ->
                    val map = Arguments.createMap().apply {
                        putString("id", obs.observationId)
                        putString("deviceId", obs.deviceId)
                        putString("metricKey", obs.metricKey)
                        putDouble("value", obs.value.toDoubleOrNull() ?: 0.0)
                        putString("unit", obs.unit ?: "")
                        putDouble("timestamp", obs.capturedAt.toDouble())
                        putDouble("createdAt", obs.createdAt.toDouble())
                        putBoolean("synced", obs.syncStatus == 1)
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getObservationsForChart failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    /**
     * Get observations grouped by source (deviceId) for comparison mode
     * Returns all raw observations without is_canonical filter
     * Each bucket contains an array of sources with their avg/min/max values
     */
    @ReactMethod
    fun getObservationsBySourceForChart(metricKey: String, startTime: Double, endTime: Double, bucketMinutes: Int, promise: Promise) {
        Log.d(TAG, "getObservationsBySourceForChart: key=$metricKey, range=$startTime-$endTime, bucketMinutes=$bucketMinutes")

        runBlocking {
            try {
                // Get ALL observations (including non-canonical) for "Theo nguồn" tab
                val observations = getObservationDao().getAllForChartAllDevices(metricKey, startTime.toLong(), endTime.toLong())
                Log.d(TAG, "getObservationsBySourceForChart: found ${observations.size} raw observations")

                // Group observations by bucket (time window) and then by source (deviceId)
                val bucketMs = bucketMinutes * 60 * 1000L
                val bucketMap = mutableMapOf<Long, MutableMap<String, MutableList<HealthObservationEntity>>>()

                observations.forEach { obs ->
                    val bucketTs = (obs.capturedAt / bucketMs) * bucketMs
                    if (!bucketMap.containsKey(bucketTs)) {
                        bucketMap[bucketTs] = mutableMapOf()
                    }
                    val sourceMap = bucketMap[bucketTs]!!
                    if (!sourceMap.containsKey(obs.deviceId)) {
                        sourceMap[obs.deviceId] = mutableListOf()
                    }
                    sourceMap[obs.deviceId]!!.add(obs)
                }

                // Convert to result format
                val result = Arguments.createArray()
                val sortedBuckets = bucketMap.keys.sorted()

                for (bucketTs in sortedBuckets) {
                    val sourceMap = bucketMap[bucketTs]!!
                    val sourcesArray = Arguments.createArray()

                    var totalAvg = 0.0
                    var totalMin = Double.MAX_VALUE
                    var totalMax = Double.MIN_VALUE
                    var totalCount = 0

                    for ((deviceId, obsList) in sourceMap) {
                        val values = obsList.mapNotNull { it.value.toDoubleOrNull() }
                        if (values.isEmpty()) continue

                        val srcAvg = values.average()
                        val srcMin = values.minOrNull() ?: 0.0
                        val srcMax = values.maxOrNull() ?: 0.0
                        val srcCount = values.size

                        totalAvg += srcAvg * srcCount
                        totalMin = minOf(totalMin, srcMin)
                        totalMax = maxOf(totalMax, srcMax)
                        totalCount += srcCount

                        val srcMap = Arguments.createMap().apply {
                            putString("source", deviceId)
                            putDouble("avg", srcAvg)
                            putDouble("min", srcMin)
                            putDouble("max", srcMax)
                            putInt("count", srcCount)
                        }
                        sourcesArray.pushMap(srcMap)
                    }

                    if (sourcesArray.size() > 0) {
                        val bucketMapEntry = Arguments.createMap().apply {
                            putString("bucket", java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                                timeZone = java.util.TimeZone.getTimeZone("UTC")
                            }.format(java.util.Date(bucketTs)))
                            putDouble("avg", if (totalCount > 0) totalAvg / totalCount else 0.0)
                            putDouble("min", if (totalMin == Double.MAX_VALUE) 0.0 else totalMin)
                            putDouble("max", if (totalMax == Double.MIN_VALUE) 0.0 else totalMax)
                            putInt("count", totalCount)
                            putString("topSource", sourceMap.keys.first())
                            putArray("sources", sourcesArray)
                        }
                        result.pushMap(bucketMapEntry)
                    }
                }

                Log.d(TAG, "getObservationsBySourceForChart: returning ${result.size()} buckets")
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getObservationsBySourceForChart failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    /**
     * Get canonical observations only (is_canonical = 1) for "Tất cả" tab
     * Returns only the resolved/canonical records
     */
    @ReactMethod
    fun getCanonicalObservationsForChart(metricKey: String, startTime: Double, endTime: Double, bucketMinutes: Int, promise: Promise) {
        Log.d(TAG, "getCanonicalObservationsForChart: key=$metricKey, range=$startTime-$endTime, bucketMinutes=$bucketMinutes")

        runBlocking {
            try {
                val observations = getObservationDao().getCanonicalForChartAllDevices(metricKey, startTime.toLong(), endTime.toLong())
                Log.d(TAG, "getCanonicalObservationsForChart: found ${observations.size} canonical observations")

                // Group by bucket and aggregate
                val bucketMs = bucketMinutes * 60 * 1000L
                val bucketMap = mutableMapOf<Long, MutableList<HealthObservationEntity>>()

                observations.forEach { obs ->
                    val bucketTs = (obs.capturedAt / bucketMs) * bucketMs
                    if (!bucketMap.containsKey(bucketTs)) {
                        bucketMap[bucketTs] = mutableListOf()
                    }
                    bucketMap[bucketTs]!!.add(obs)
                }

                val result = Arguments.createArray()
                val sortedBuckets = bucketMap.keys.sorted()

                for (bucketTs in sortedBuckets) {
                    val obsList = bucketMap[bucketTs]!!
                    val values = obsList.mapNotNull { it.value.toDoubleOrNull() }

                    if (values.isNotEmpty()) {
                        val bucketEntry = Arguments.createMap().apply {
                            putString("bucket", java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                                timeZone = java.util.TimeZone.getTimeZone("UTC")
                            }.format(java.util.Date(bucketTs)))
                            putDouble("avg", values.average())
                            putDouble("min", values.minOrNull() ?: 0.0)
                            putDouble("max", values.maxOrNull() ?: 0.0)
                            putInt("count", values.size)
                            putString("topSource", obsList.first().deviceId)
                        }
                        result.pushMap(bucketEntry)
                    }
                }

                Log.d(TAG, "getCanonicalObservationsForChart: returning ${result.size()} buckets")
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getCanonicalObservationsForChart failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    /**
     * Get all observations (including non-canonical) for "Theo nguồn" tab
     * Used when user wants to see raw data per source without filtering by canonical
     */
    @ReactMethod
    fun getAllObservationsForChart(metricKey: String, startTime: Double, endTime: Double, bucketMinutes: Int, promise: Promise) {
        Log.d(TAG, "getAllObservationsForChart: key=$metricKey, range=$startTime-$endTime, bucketMinutes=$bucketMinutes")

        runBlocking {
            try {
                val observations = getObservationDao().getAllForChartAllDevices(metricKey, startTime.toLong(), endTime.toLong())
                Log.d(TAG, "getAllObservationsForChart: found ${observations.size} total observations")

                // Group by bucket and aggregate
                val bucketMs = bucketMinutes * 60 * 1000L
                val bucketMap = mutableMapOf<Long, MutableList<HealthObservationEntity>>()

                observations.forEach { obs ->
                    val bucketTs = (obs.capturedAt / bucketMs) * bucketMs
                    if (!bucketMap.containsKey(bucketTs)) {
                        bucketMap[bucketTs] = mutableListOf()
                    }
                    bucketMap[bucketTs]!!.add(obs)
                }

                val result = Arguments.createArray()
                val sortedBuckets = bucketMap.keys.sorted()

                for (bucketTs in sortedBuckets) {
                    val obsList = bucketMap[bucketTs]!!
                    val values = obsList.mapNotNull { it.value.toDoubleOrNull() }

                    if (values.isNotEmpty()) {
                        val bucketEntry = Arguments.createMap().apply {
                            putString("bucket", java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                                timeZone = java.util.TimeZone.getTimeZone("UTC")
                            }.format(java.util.Date(bucketTs)))
                            putDouble("avg", values.average())
                            putDouble("min", values.minOrNull() ?: 0.0)
                            putDouble("max", values.maxOrNull() ?: 0.0)
                            putInt("count", values.size)
                            putString("topSource", obsList.first().deviceId)
                        }
                        result.pushMap(bucketEntry)
                    }
                }

                Log.d(TAG, "getAllObservationsForChart: returning ${result.size()} buckets")
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getAllObservationsForChart failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getLatestObservation(deviceId: String, metricKey: String, promise: Promise) {
        Log.d(TAG, "getLatestObservation: device=$deviceId, key=$metricKey")

        runBlocking {
            try {
                val observation = getObservationDao().getLatest(deviceId, metricKey)

                if (observation != null) {
                    val result = Arguments.createMap().apply {
                        putString("id", observation.observationId)
                        putString("deviceId", observation.deviceId)
                        putString("metricType", observation.metricKey)
                        putDouble("value", observation.value.toDoubleOrNull() ?: 0.0)
                        putDouble("timestamp", observation.capturedAt.toDouble())
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getLatestObservation failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getLatestCanonicalObservation(metricKey: String, promise: Promise) {
        Log.d(TAG, "getLatestCanonicalObservation: key=$metricKey")

        runBlocking {
            try {
                val allCanonical = getObservationDao().getLatestCanonicalAllMetrics()
                val observation = allCanonical.find { it.metricKey == metricKey }

                if (observation != null) {
                    val result = Arguments.createMap().apply {
                        putString("id", observation.observationId)
                        putString("deviceId", observation.deviceId)
                        putString("metricKey", observation.metricKey)
                        putDouble("value", observation.value.toDoubleOrNull() ?: 0.0)
                        putString("unit", observation.unit ?: "")
                        putDouble("timestamp", observation.capturedAt.toDouble())
                        putBoolean("isCanonical", observation.isCanonical == 1)
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getLatestCanonicalObservation failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getLatestCanonicalObservations(promise: Promise) {
        Log.d(TAG, "getLatestCanonicalObservations: fetching all")

        runBlocking {
            try {
                val observations = getObservationDao().getLatestCanonicalAllMetrics()

                Log.d(TAG, "getLatestCanonicalObservations: found ${observations.size} observations")

                val result = Arguments.createArray()
                observations.forEach { obs ->
                    val map = Arguments.createMap().apply {
                        putString("id", obs.observationId)
                        putString("deviceId", obs.deviceId)
                        putString("metricKey", obs.metricKey)
                        putDouble("value", obs.value.toDoubleOrNull() ?: 0.0)
                        putString("unit", obs.unit ?: "")
                        putDouble("timestamp", obs.capturedAt.toDouble())
                        putBoolean("isCanonical", obs.isCanonical == 1)
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getLatestCanonicalObservations failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getObservationsInRange(startTime: Double, endTime: Double, promise: Promise) {
        Log.d(TAG, "getObservationsInRange: $startTime-$endTime")

        runBlocking {
            try {
                val observations = getObservationDao().getByTimeRange(startTime.toLong(), endTime.toLong())

                val result = Arguments.createArray()
                observations.forEach { obs ->
                    val map = Arguments.createMap().apply {
                        putString("id", obs.observationId)
                        putString("deviceId", obs.deviceId)
                        putString("metricKey", obs.metricKey)
                        putDouble("value", obs.value.toDoubleOrNull() ?: 0.0)
                        putDouble("timestamp", obs.capturedAt.toDouble())
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getObservationsInRange failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun debugResolutionStatus(windowStart: Double, windowEnd: Double, promise: Promise) {
        Log.d(TAG, "debugResolutionStatus: $windowStart - $windowEnd")

        runBlocking {
            try {
                val conflictDao = BoracleDatabase.getConflictResolutionDao(reactContext)
                val pendingCount = conflictDao.getPendingCount()
                val pendingInWindow = conflictDao.getPendingCountInWindow(windowStart.toLong(), windowEnd.toLong())
                val stats = conflictDao.getResolutionStats(windowStart.toLong(), windowEnd.toLong())
                val canonicalCount = getObservationDao().getByTimeRange(windowStart.toLong(), windowEnd.toLong())
                    .count { it.isCanonical == 1 }
                val totalCount = getObservationDao().getByTimeRange(windowStart.toLong(), windowEnd.toLong()).size

                val result = Arguments.createMap().apply {
                    putInt("pendingCount", pendingCount)
                    putInt("pendingInWindow", pendingInWindow)
                    putInt("canonicalCount", canonicalCount)
                    putInt("totalCount", totalCount)

                    val statsArray = Arguments.createArray()
                    stats.forEach { stat ->
                        val statMap = Arguments.createMap().apply {
                            putString("status", stat.resolution_status)
                            putInt("count", stat.count)
                        }
                        statsArray.pushMap(statMap)
                    }
                    putArray("stats", statsArray)
                }
                Log.d(TAG, "debugResolutionStatus: pending=$pendingCount, canonical=$canonicalCount/$totalCount")
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "debugResolutionStatus failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getUnsyncedCount(promise: Promise) {
        runBlocking {
            try {
                val count = getObservationDao().getUnsyncedCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getTotalObservationCount(promise: Promise) {
        runBlocking {
            try {
                val count = getObservationDao().getCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Device Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getDevice(deviceId: String, promise: Promise) {
        runBlocking {
            try {
                val dev = getDeviceDao().getByDeviceIdSync(deviceId)
                if (dev != null) {
                    val result = Arguments.createMap().apply {
                        putString("deviceId", dev.deviceId)
                        putString("deviceType", dev.deviceType)
                        putString("manufacturer", dev.manufacturer ?: "")
                        putString("name", dev.name ?: "")
                        putString("mode", dev.mode ?: "")
                        putBoolean("isEnabled", dev.isEnabled)
                        putBoolean("isDeleted", dev.isDeleted)
                        putDouble("lastConnected", dev.lastConnected?.toDouble() ?: 0.0)
                        putDouble("lastSeen", dev.lastSeen?.toDouble() ?: 0.0)
                        putInt("totalReadings", dev.totalReadings)
                        putDouble("createdAt", dev.createdAt.toDouble())
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun insertDevice(deviceId: String, deviceType: String, manufacturer: String?, name: String?, mode: String?, promise: Promise) {
        runBlocking {
            try {
                val entity = DeviceEntity(
                    deviceId = deviceId,
                    deviceType = deviceType,
                    manufacturer = manufacturer,
                    name = name,
                    mode = mode,
                    isEnabled = true,
                    isDeleted = false,
                    lastSeen = System.currentTimeMillis(),
                    dataPriority = BrandTierConfig.resolve(mode = mode, manufacturer = manufacturer ?: name)
                )
                val id = getDeviceDao().insertSync(entity)
                promise.resolve(id)
            } catch (e: Exception) {
                Log.e(TAG, "insertDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun updateDeviceLastSeen(deviceId: String, promise: Promise) {
        runBlocking {
            try {
                getDeviceDao().updateLastSeen(deviceId)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "updateDeviceLastSeen failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun enableDeviceInDb(deviceId: String, promise: Promise) {
        runBlocking {
            try {
                getDeviceDao().enable(deviceId)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "enableDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun disableDeviceInDb(deviceId: String, promise: Promise) {
        runBlocking {
            try {
                getDeviceDao().disable(deviceId)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "disableDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getEnabledDeviceCount(promise: Promise) {
        runBlocking {
            try {
                val count = getDeviceDao().getEnabledCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getAllDevices(promise: Promise) {
        runBlocking {
            try {
                val devices = getDeviceDao().getAll()
                val result = Arguments.createArray()
                devices.forEach { dev ->
                    val map = Arguments.createMap().apply {
                        putString("deviceId", dev.deviceId)
                        putString("deviceType", dev.deviceType)
                        putString("manufacturer", dev.manufacturer ?: "")
                        putString("name", dev.name ?: "")
                        putString("mode", dev.mode ?: "")
                        putBoolean("isEnabled", dev.isEnabled)
                        putBoolean("isDeleted", dev.isDeleted)
                        putDouble("lastConnected", dev.lastConnected?.toDouble() ?: 0.0)
                        putDouble("lastSeen", dev.lastSeen?.toDouble() ?: 0.0)
                        putInt("totalReadings", dev.totalReadings)
                        putDouble("createdAt", dev.createdAt.toDouble())
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getAllDevices failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getDevicesByMode(mode: String, promise: Promise) {
        runBlocking {
            try {
                val devices = getDeviceDao().getAllByMode(mode)
                val result = Arguments.createArray()
                devices.forEach { dev ->
                    val map = Arguments.createMap().apply {
                        putString("deviceId", dev.deviceId)
                        putString("deviceType", dev.deviceType)
                        putString("manufacturer", dev.manufacturer ?: "")
                        putString("name", dev.name ?: "")
                        putString("mode", dev.mode ?: "")
                        putBoolean("isEnabled", dev.isEnabled)
                        putDouble("lastConnected", dev.lastConnected?.toDouble() ?: 0.0)
                        putDouble("lastSeen", dev.lastSeen?.toDouble() ?: 0.0)
                        putInt("totalReadings", dev.totalReadings)
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getDevicesByMode failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getDeviceById(deviceId: String, promise: Promise) {
        runBlocking {
            try {
                val dev = getDeviceDao().getByDeviceId(deviceId)
                if (dev != null) {
                    val result = Arguments.createMap().apply {
                        putString("deviceId", dev.deviceId)
                        putString("deviceType", dev.deviceType)
                        putString("manufacturer", dev.manufacturer ?: "")
                        putString("name", dev.name ?: "")
                        putString("mode", dev.mode ?: "")
                        putBoolean("isEnabled", dev.isEnabled)
                        putDouble("lastConnected", dev.lastConnected?.toDouble() ?: 0.0)
                        putDouble("lastSeen", dev.lastSeen?.toDouble() ?: 0.0)
                        putInt("totalReadings", dev.totalReadings)
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getDeviceById failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun upsertDevice(
        deviceId: String?,
        deviceType: String?,
        manufacturer: String?,
        name: String?,
        mode: String?,
        isEnabled: Boolean,
        promise: Promise
    ) {
        runBlocking {
            try {
                val resolvedMode = mode ?: ""
                val resolvedManufacturer = manufacturer?.ifEmpty { null }
                val brandHint = resolvedManufacturer ?: name?.ifEmpty { null }
                val entity = DeviceEntity(
                    deviceId = deviceId ?: "",
                    deviceType = deviceType ?: "",
                    manufacturer = resolvedManufacturer,
                    name = name?.ifEmpty { null },
                    mode = resolvedMode,
                    isEnabled = isEnabled,
                    isDeleted = false,
                    lastConnected = System.currentTimeMillis(),
                    lastSeen = System.currentTimeMillis(),
                    totalReadings = 0,
                    createdAt = System.currentTimeMillis(),
                    dataPriority = BrandTierConfig.resolve(mode = resolvedMode, manufacturer = brandHint)
                )
                val rowId = getDeviceDao().insert(entity)
                promise.resolve(rowId > 0)
            } catch (e: Exception) {
                Log.e(TAG, "upsertDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun deleteDevice(deviceId: String, promise: Promise) {
        runBlocking {
            try {
                getDeviceDao().softDelete(deviceId)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "deleteDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun setDeviceEnabled(deviceId: String, enabled: Boolean, promise: Promise) {
        runBlocking {
            try {
                val count = getDeviceDao().setEnabled(deviceId, enabled)
                promise.resolve(count > 0)
            } catch (e: Exception) {
                Log.e(TAG, "setDeviceEnabled failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun updateDeviceLastConnected(deviceId: String?, timestamp: Double, promise: Promise) {
        runBlocking {
            try {
                Log.d(TAG, "updateDeviceLastConnected: deviceId=$deviceId, ts=$timestamp")
                deviceId?.let { getDeviceDao().updateLastConnected(it, timestamp.toLong()) }
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "updateDeviceLastConnected failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getEnabledDevices(promise: Promise) {
        runBlocking {
            try {
                val devices = getDeviceDao().getAllEnabled()
                val result = Arguments.createArray()
                devices.forEach { dev ->
                    val map = Arguments.createMap().apply {
                        putString("deviceId", dev.deviceId)
                        putString("deviceType", dev.deviceType)
                        putString("manufacturer", dev.manufacturer ?: "")
                        putString("name", dev.name ?: "")
                        putString("mode", dev.mode ?: "")
                        putBoolean("isEnabled", dev.isEnabled)
                        putDouble("lastSeen", dev.lastSeen?.toDouble() ?: 0.0)
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getEnabledDevices failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // DailySummary Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getDailySummaries(metricKey: String, startDate: String, endDate: String, promise: Promise) {
        runBlocking {
            try {
                val summaries = getDailySummaryDao().getForChartAllDevices(metricKey, startDate, endDate)
                val result = Arguments.createArray()
                summaries.forEach { sum ->
                    val map = Arguments.createMap().apply {
                        putString("date", sum.date)
                        putString("metricKey", sum.metricKey)
                        putString("deviceId", sum.deviceId)
                        putDouble("avgValue", sum.avgValue ?: 0.0)
                        putDouble("maxValue", sum.maxValue ?: 0.0)
                        putDouble("minValue", sum.minValue ?: 0.0)
                        putInt("recordCount", sum.recordCount)
                        putDouble("updatedAt", sum.updatedAt.toDouble())
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getDailySummaries failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun insertDailySummary(date: String, metricKey: String, deviceId: String, avgValue: Double, maxValue: Double, minValue: Double, recordCount: Int, promise: Promise) {
        runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.DailySummaryEntity(
                    date = date,
                    metricKey = metricKey,
                    deviceId = deviceId,
                    avgValue = if (avgValue != 0.0) avgValue else null,
                    maxValue = if (maxValue != 0.0) maxValue else null,
                    minValue = if (minValue != 0.0) minValue else null,
                    recordCount = recordCount
                )
                val id = getDailySummaryDao().insertSync(entity)
                promise.resolve(id)
            } catch (e: Exception) {
                Log.e(TAG, "insertDailySummary failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun recalculateDailySummary(date: String, metricKey: String, deviceId: String, promise: Promise) {
        runBlocking {
            try {
                val dateFormat = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
                val cal = java.util.Calendar.getInstance()
                cal.time = dateFormat.parse(date) ?: java.util.Date()
                cal.set(java.util.Calendar.HOUR_OF_DAY, 0)
                cal.set(java.util.Calendar.MINUTE, 0)
                cal.set(java.util.Calendar.SECOND, 0)
                cal.set(java.util.Calendar.MILLISECOND, 0)
                val startOfDay = cal.timeInMillis
                cal.add(java.util.Calendar.DAY_OF_MONTH, 1)
                val endOfDay = cal.timeInMillis

                val stats = getDailySummaryDao().calculateDailyStats(deviceId, metricKey, startOfDay, endOfDay)
                if (stats != null && stats.cnt > 0) {
                    getDailySummaryDao().recalculate(
                        date = date,
                        metricKey = metricKey,
                        deviceId = deviceId,
                        avgValue = stats.avgVal,
                        maxValue = stats.maxVal,
                        minValue = stats.minVal,
                        recordCount = stats.cnt
                    )
                }
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "recalculateDailySummary failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getDailySummaryCount(promise: Promise) {
        runBlocking {
            try {
                val count = getDailySummaryDao().getCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // UserProfile Methods (Extended Profile)
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getUserProfile(scope: String, promise: Promise) {
        runBlocking {
            try {
                val profile = getUserProfileDao().getByScope(scope)
                if (profile != null) {
                    val result = Arguments.createMap().apply {
                        putString("scope", profile.scope)
                        putString("fullName", profile.fullName)
                        putString("email", profile.email)
                        putString("phoneNumber", profile.phoneNumber ?: "")
                        putString("avatarUri", profile.avatarUri ?: "")
                        putString("gender", profile.gender ?: "")
                        putString("dateOfBirth", profile.dateOfBirth ?: "")
                        putDouble("height", profile.height ?: 0.0)
                        putDouble("weight", profile.weight ?: 0.0)
                        putString("goal", profile.goal ?: "")
                        putString("passwordHash", profile.passwordHash ?: "")
                        putString("role", profile.role)
                        putDouble("lastSignInAt", profile.lastSignInAt?.toDouble() ?: 0.0)
                        putDouble("updatedAt", profile.updatedAt.toDouble())
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getUserProfile failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun upsertUserProfile(
        scope: String,
        fullName: String,
        email: String,
        phoneNumber: String,
        avatarUri: String,
        gender: String,
        dateOfBirth: String,
        height: Double,
        weight: Double,
        goal: String,
        passwordHash: String,
        role: String,
        lastSignInAt: Double,
        updatedAt: Double,
        promise: Promise
    ) {
        runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.UserProfileEntity(
                    scope = scope,
                    fullName = fullName,
                    email = email,
                    phoneNumber = phoneNumber.ifEmpty { null },
                    avatarUri = avatarUri.ifEmpty { null },
                    gender = gender.ifEmpty { null },
                    dateOfBirth = dateOfBirth.ifEmpty { null },
                    height = if (height > 0) height else null,
                    weight = if (weight > 0) weight else null,
                    goal = goal.ifEmpty { null },
                    passwordHash = passwordHash.ifEmpty { null },
                    role = role,
                    lastSignInAt = if (lastSignInAt > 0) lastSignInAt.toLong() else null,
                    updatedAt = updatedAt.toLong()
                )
                val rowId = getUserProfileDao().insert(entity)
                promise.resolve(rowId > 0)
            } catch (e: Exception) {
                Log.e(TAG, "upsertUserProfile failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun deleteUserProfile(scope: String, promise: Promise) {
        runBlocking {
            try {
                val count = getUserProfileDao().delete(scope)
                promise.resolve(count > 0)
            } catch (e: Exception) {
                Log.e(TAG, "deleteUserProfile failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Reconcile Sync Methods (app-sync-refactor.md §4.1–4.3)
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * Get last canonical sync timestamp from SharedPreferences.
     * Null = never synced (use "1970-01-01T00:00:00" as since param).
     */
    @ReactMethod
    fun getLastCanonicalSyncAt(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences("boracle_sync_prefs", android.content.Context.MODE_PRIVATE)
            val value = prefs.getString("last_canonical_sync_at", null)
            promise.resolve(value)
        } catch (e: Exception) {
            Log.e(TAG, "getLastCanonicalSyncAt failed", e)
            promise.reject("PREFS_ERROR", e.message)
        }
    }

    /**
     * Persist the syncedAt timestamp returned by /canonical/sync.
     * Used as the `since` param on the next reconcile call.
     */
    @ReactMethod
    fun setLastCanonicalSyncAt(syncedAt: String, promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences("boracle_sync_prefs", android.content.Context.MODE_PRIVATE)
            prefs.edit().putString("last_canonical_sync_at", syncedAt).apply()
            Log.d(TAG, "setLastCanonicalSyncAt: $syncedAt")
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "setLastCanonicalSyncAt failed", e)
            promise.reject("PREFS_ERROR", e.message)
        }
    }

    /**
     * Upsert a canonical record received from GET /canonical/sync.
     *
     * Logic:
     *   1. Find existing local canonical for (metricKey, bucket60s of recordedAt)
     *   2. If local is null → insert new SERVER_CONFIRMED record
     *   3. If local is LOCAL_PENDING → override with server data
     *   4. If local is SERVER_CONFIRMED and serverUpdatedAt > local.serverUpdatedAt → override
     *
     * Params (all passed as a JSON string to avoid 10-arg RN bridge limit):
     *   metricKey, metricValue, winnerSource, serverIdempotencyKey,
     *   serverResolutionVersion, recordedAt (ms), serverUpdatedAt (ms)
     */
    @ReactMethod
    fun upsertServerCanonical(itemJson: String, promise: Promise) {
        runBlocking {
            try {
                val item = org.json.JSONObject(itemJson)
                val metricKey = item.getString("metricKey")
                val metricValue = item.getDouble("metricValue").toString()
                val winnerSource = item.optString("winnerSource", "UNKNOWN")
                val serverIdempotencyKey = item.getString("serverIdempotencyKey")
                val serverResolutionVersion = item.optString("serverResolutionVersion", null.toString())
                val recordedAt = item.getLong("recordedAt")
                val serverUpdatedAt = item.getLong("serverUpdatedAt")

                val timeBucket = 60_000L
                val bucketStart = (recordedAt / timeBucket) * timeBucket
                val bucketEnd = bucketStart + timeBucket

                val dao = getObservationDao()

                // Find existing canonical in this bucket
                val existing = dao.getByTimeRange(bucketStart, bucketEnd)
                    .filter { it.metricKey.equals(metricKey, ignoreCase = true) && it.isCanonical == 1 }
                    .maxByOrNull { it.capturedAt }

                val shouldOverride = existing == null ||
                    existing.serverSyncStatus == "LOCAL_PENDING" ||
                    (existing.serverUpdatedAt == null || existing.serverUpdatedAt < serverUpdatedAt)

                if (shouldOverride) {
                    if (existing != null) {
                        dao.update(
                            existing.copy(
                                value = metricValue,
                                deviceId = winnerSource,
                                serverIdempotencyKey = serverIdempotencyKey,
                                serverSyncStatus = "SERVER_CONFIRMED",
                                serverResolutionVersion = serverResolutionVersion.takeIf { it != "null" },
                                serverUpdatedAt = serverUpdatedAt
                            )
                        )
                        Log.d(TAG, "upsertServerCanonical: updated existing for $metricKey bucket=$bucketStart")
                    } else {
                        // No local canonical exists — insert synthetic record
                        val synthetic = com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity(
                            observationId = "server-$serverIdempotencyKey",
                            deviceId = winnerSource,
                            metricKey = metricKey,
                            valueType = "NUMERIC",
                            value = metricValue,
                            capturedAt = recordedAt,
                            isCanonical = 1,
                            resolutionStatus = "canonical",
                            resolutionReason = "SERVER_RECONCILE",
                            serverIdempotencyKey = serverIdempotencyKey,
                            serverSyncStatus = "SERVER_CONFIRMED",
                            serverResolutionVersion = serverResolutionVersion.takeIf { it != "null" },
                            serverUpdatedAt = serverUpdatedAt,
                            syncStatus = 1
                        )
                        dao.insertAllSync(listOf(synthetic))
                        Log.d(TAG, "upsertServerCanonical: inserted synthetic for $metricKey bucket=$bucketStart")
                    }
                    promise.resolve(true)
                } else {
                    Log.d(TAG, "upsertServerCanonical: skip $metricKey (local SERVER_CONFIRMED is newer)")
                    promise.resolve(false)
                }
            } catch (e: Exception) {
                Log.e(TAG, "upsertServerCanonical failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for RN event emitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for RN event emitter
    }
}
