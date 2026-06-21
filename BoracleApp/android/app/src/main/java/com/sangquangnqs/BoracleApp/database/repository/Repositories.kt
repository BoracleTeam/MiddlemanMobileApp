package com.sangquangnqs.BoracleApp.database.repository

import android.content.Context
import android.util.Log
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.database.dao.DailySummaryDao
import com.sangquangnqs.BoracleApp.database.dao.DeviceDao
import com.sangquangnqs.BoracleApp.database.dao.HealthObservationDao
import com.sangquangnqs.BoracleApp.database.dao.MetricConfigDao
import com.sangquangnqs.BoracleApp.database.dao.BaselineResult
import com.sangquangnqs.BoracleApp.database.dao.ChartDomainResult
import com.sangquangnqs.BoracleApp.database.dao.RawPacketDao
import com.sangquangnqs.BoracleApp.database.dao.SyncEnvelopeDao
import com.sangquangnqs.BoracleApp.database.dao.ConflictResolutionDao
import com.sangquangnqs.BoracleApp.database.dao.ConflictResolutionDao.ResolutionResult
import com.sangquangnqs.BoracleApp.database.entity.DailySummaryEntity
import com.sangquangnqs.BoracleApp.database.entity.DeviceEntity
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity
import com.sangquangnqs.BoracleApp.database.entity.MetricConfigEntity
import com.sangquangnqs.BoracleApp.database.entity.RawPacketEntity
import com.sangquangnqs.BoracleApp.database.entity.SyncEnvelopeEntity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.SortedSet
import java.util.TreeSet
import java.util.UUID

/**
 * Repository cho HealthObservation + RawPacket + SyncEnvelope operations
 * High-level API cho BLE data sync lên BE
 */
class HealthDataRepository private constructor(context: Context) {

    private val observationDao: HealthObservationDao = BoracleDatabase.getHealthObservationDao(context)
    private val rawPacketDao: RawPacketDao = BoracleDatabase.getRawPacketDao(context)
    private val syncEnvelopeDao: SyncEnvelopeDao = BoracleDatabase.getSyncEnvelopeDao(context)
    private val deviceDao: DeviceDao = BoracleDatabase.getDeviceDao(context)
    private val dailySummaryDao: DailySummaryDao = BoracleDatabase.getDailySummaryDao(context)
    private val conflictResolutionDao: ConflictResolutionDao = BoracleDatabase.getConflictResolutionDao(context)
    private val scope = CoroutineScope(Dispatchers.IO)

    companion object {
        private const val TAG = "HealthDataRepository"

        private val dateFormat = SimpleDateFormat("yyyy-MM-dd", Locale.US)

        /**
         * Generate deterministic observation ID from components.
         * Same (metricKey, value, timestamp, deviceId) always produce same ID.
         */
        fun generateDeterministicId(metricKey: String, value: String, timestamp: Long, deviceId: String): String {
            val input = "$metricKey|$value|$timestamp|$deviceId"
            val md = java.security.MessageDigest.getInstance("SHA-256")
            val digest = md.digest(input.toByteArray())
            return digest.fold("") { str, it -> str + "%02x".format(it) }.take(32)
        }

        /**
         * Convert UTC epoch milliseconds to local epoch milliseconds.
         * Health Connect trả về UTC, nhưng DB lưu local time để query đơn giản hơn.
         */
        fun utcToLocal(utcMs: Long): Long {
            val utcCal = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply { timeInMillis = utcMs }
            val localCal = Calendar.getInstance().apply {
                set(Calendar.YEAR, utcCal.get(Calendar.YEAR))
                set(Calendar.MONTH, utcCal.get(Calendar.MONTH))
                set(Calendar.DAY_OF_MONTH, utcCal.get(Calendar.DAY_OF_MONTH))
                set(Calendar.HOUR_OF_DAY, utcCal.get(Calendar.HOUR_OF_DAY))
                set(Calendar.MINUTE, utcCal.get(Calendar.MINUTE))
                set(Calendar.SECOND, utcCal.get(Calendar.SECOND))
                set(Calendar.MILLISECOND, utcCal.get(Calendar.MILLISECOND))
            }
            return localCal.timeInMillis
        }

        @Volatile
        private var INSTANCE: HealthDataRepository? = null

        fun getInstance(context: Context): HealthDataRepository {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: HealthDataRepository(context.applicationContext).also { INSTANCE = it }
            }
        }
    }

    // ============== DEVICE OPERATIONS ==============

    suspend fun getOrCreateDevice(
        deviceId: String,
        deviceType: String,
        manufacturer: String?,
        name: String?,
        mode: String?
    ): DeviceEntity {
        val existing = deviceDao.getByDeviceIdSync(deviceId)
        if (existing != null) {
            return existing
        }

        val device = DeviceEntity(
            deviceId = deviceId,
            deviceType = deviceType,
            manufacturer = manufacturer,
            name = name,
            mode = mode,
            isEnabled = true,
            isDeleted = false,
            lastSeen = System.currentTimeMillis(),
            createdAt = System.currentTimeMillis()
        )
        deviceDao.insertSync(device)
        return device
    }

    suspend fun getEnabledDevices(): List<DeviceEntity> {
        return deviceDao.getAllEnabled()
    }

    suspend fun enableDevice(deviceId: String) {
        deviceDao.enable(deviceId)
    }

    suspend fun disableDevice(deviceId: String) {
        deviceDao.disable(deviceId)
    }

    // ============== RAW PACKET OPERATIONS ==============

    suspend fun insertRawPacket(payload: String, encoding: String = "base64"): String {
        val rawPacketId = UUID.randomUUID().toString()
        val rawPacket = RawPacketEntity(
            rawPacketId = rawPacketId,
            payload = payload,
            encoding = encoding,
            syncStatus = 0,
            createdAt = System.currentTimeMillis()
        )
        rawPacketDao.insertSync(rawPacket)
        return rawPacketId
    }

    suspend fun insertRawPacketsBatch(packets: List<Pair<String, String>>): List<String> {
        val ids = mutableListOf<String>()
        val now = System.currentTimeMillis()
        val entities = packets.map { (payload, encoding) ->
            val id = UUID.randomUUID().toString()
            ids.add(id)
            RawPacketEntity(
                rawPacketId = id,
                payload = payload,
                encoding = encoding,
                syncStatus = 0,
                createdAt = now
            )
        }
        rawPacketDao.insertAllSync(entities)
        return ids
    }

    suspend fun deleteRawPacket(rawPacketId: String) {
        rawPacketDao.delete(rawPacketId)
    }

    suspend fun deleteSyncedRawPackets(beforeTime: Long) {
        rawPacketDao.deleteSyncedBefore(beforeTime)
    }

    // ============== HEALTH OBSERVATION OPERATIONS ==============

    // ============== END OF HEALTH OBSERVATION METHODS ==============

    suspend fun getObservationById(observationId: String): HealthObservationEntity? {
        return observationDao.getById(observationId)
    }

    suspend fun getObservationsByDevice(deviceId: String): List<HealthObservationEntity> {
        return observationDao.getByDevice(deviceId)
    }

    suspend fun getObservationsForChart(
        deviceId: String,
        metricKey: String,
        startTime: Long,
        endTime: Long
    ): List<HealthObservationEntity> {
        return observationDao.getForChart(deviceId, metricKey, startTime, endTime)
    }

    suspend fun getObservationsForChartAllDevices(
        metricKey: String,
        startTime: Long,
        endTime: Long
    ): List<HealthObservationEntity> {
        return observationDao.getForChartAllDevices(metricKey, startTime, endTime)
    }

    suspend fun getObservationsInTimeRange(startTime: Long, endTime: Long): List<HealthObservationEntity> {
        return observationDao.getByTimeRange(startTime, endTime)
    }

    suspend fun getObservationsSince(sinceTime: Long): List<HealthObservationEntity> {
        return observationDao.getSince(sinceTime)
    }

    /**
     * Insert pre-built observation entities and run resolution pipeline.
     * Regenerates deterministic IDs to avoid duplicates from multiple sources.
     * This is the SINGLE ENTRY POINT for all observation inserts.
     */
    suspend fun insertObservations(
        entities: List<HealthObservationEntity>
    ): Int {
        if (entities.isEmpty()) return 0

        // Generate deterministic IDs
        val entitiesWithFixedIds = entities.map { entity ->
            val deterministicId = generateDeterministicId(
                entity.metricKey, entity.value, entity.capturedAt, entity.deviceId
            )
            entity.copy(observationId = deterministicId)
        }

        // Check for duplicates within this batch AND with existing DB records
        // Duplicates = same (metric_key, captured_at, device_id, value)
        val newEntities = entitiesWithFixedIds.filter { newEntity ->
            // Check if exists in DB
            val existsInDb = observationDao.existsByUniqueKey(
                newEntity.metricKey,
                newEntity.capturedAt,
                newEntity.deviceId,
                newEntity.value
            )
            !existsInDb
        }

        Log.d(TAG, ">>> [INSERT] Total incoming: ${entitiesWithFixedIds.size}, after dedup: ${newEntities.size}")

        if (newEntities.isEmpty()) {
            return 0
        }

        observationDao.insertAllSync(newEntities)

        // Tính chính xác các bucket bị ảnh hưởng, gom thành contiguous ranges.
        // Tránh reset toàn bộ khoảng min→max khi data thưa (Health Connect, manual entry).
        val timeBucket = ConflictResolutionDao.DEFAULT_TIME_BUCKET
        val bucketIds: SortedSet<Long> = newEntities
            .mapTo(TreeSet()) { it.capturedAt / timeBucket }
        val affectedRanges = bucketIds.toContiguousRanges()

        for ((bucketStart, bucketEnd) in affectedRanges) {
            runResolutionForWindow(bucketStart * timeBucket, (bucketEnd + 1) * timeBucket)
        }

        return newEntities.size
    }

    private suspend fun runResolutionForWindow(windowStart: Long, windowEnd: Long) {
        try {
            Log.d(TAG, ">>> [Repositories] Starting resolution pipeline")
            Log.d(TAG, ">>> Window: start=$windowStart, end=$windowEnd")

            val result = conflictResolutionDao.executeResolutionPipeline(windowStart, windowEnd)

            Log.d(TAG, ">>> [Repositories] Resolution completed")
            Log.d(TAG, ">>>   - Step1 critical+quality : ${result.criticalQuality}")
            Log.d(TAG, ">>>   - Step2 eliminated priority  : ${result.sourcePriority}")
            Log.d(TAG, ">>>   - Step3 eliminated confidence : ${result.bestQualityFallback}")
            Log.d(TAG, ">>>   - Step5 latest wins       : ${result.latestFallback}")
            Log.d(TAG, ">>>   - Superseded              : ${result.superseded}")
            Log.d(TAG, ">>>   - Total canonical         : ${result.totalCanonical}")

            logCanonicalRecords(windowStart, windowEnd)

        } catch (e: Exception) {
            Log.e(TAG, "Resolution failed", e)
        }
    }

    /**
     * Debug: Log all canonical records after resolution
     */
    private suspend fun logCanonicalRecords(windowStart: Long, windowEnd: Long) {
        try {
            val canonical = conflictResolutionDao.getCanonicalRecords(windowStart, windowEnd)
            Log.d(TAG, ">>> [DEBUG] Canonical records in window (${canonical.size} total):")
            canonical.take(25).forEach { obs ->
                Log.d(TAG, ">>>    canonical: id=${obs.observationId.take(8)}, metric=${obs.metricKey}, value=${obs.value}, captured=${obs.capturedAt}, isCanonical=${obs.isCanonical}")
            }
            if (canonical.size > 25) {
                Log.d(TAG, ">>>    ... and ${canonical.size - 25} more records")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error logging canonical records: ${e.message}")
        }
    }

    suspend fun deleteObservation(observationId: String) {
        observationDao.delete(observationId)
    }

    suspend fun deleteObservationsInRange(
        deviceId: String,
        metricKey: String,
        startTime: Long,
        endTime: Long
    ): Int {
        return observationDao.deleteInRange(deviceId, metricKey, startTime, endTime)
    }

    suspend fun updateObservationValue(observationId: String, newValue: String, newUnit: String?) {
        observationDao.updateValue(observationId, newValue, newUnit)
    }

    suspend fun getLatestCanonicalObservation(metricKey: String): HealthObservationEntity? {
        return observationDao.getLatestCanonicalAllMetrics()
            .find { it.metricKey == metricKey }
    }

    suspend fun getLatestCanonicalObservationsAllMetrics(): List<HealthObservationEntity> {
        return observationDao.getLatestCanonicalAllMetrics()
    }

    // ============== SYNC ENVELOPE OPERATIONS ==============

    suspend fun createEnvelope(observationCount: Int): String {
        val envelopeId = UUID.randomUUID().toString()
        val idempotencyKey = "${System.currentTimeMillis()}_${UUID.randomUUID()}"
        val envelope = SyncEnvelopeEntity(
            envelopeId = envelopeId,
            idempotencyKey = idempotencyKey,
            status = "SENDING",
            sentAt = null,
            retryCount = 0,
            lastError = null,
            observationCount = observationCount,
            createdAt = System.currentTimeMillis()
        )
        syncEnvelopeDao.insertSync(envelope)
        return envelopeId
    }

    suspend fun markEnvelopeSuccess(envelopeId: String) {
        syncEnvelopeDao.updateStatus(envelopeId, "SUCCESS", System.currentTimeMillis())
    }

    suspend fun markEnvelopeFailed(envelopeId: String, error: String?) {
        syncEnvelopeDao.markFailed(envelopeId, error)
    }

    suspend fun getEnvelope(envelopeId: String): SyncEnvelopeEntity? {
        return syncEnvelopeDao.getByIdSync(envelopeId)
    }

    suspend fun getFailedEnvelopes(limit: Int = 10): List<SyncEnvelopeEntity> {
        return syncEnvelopeDao.getFailedEnvelopes(limit)
    }

    // ============== SYNC OPERATIONS ==============

    suspend fun getUnsyncedObservations(limit: Int = 100): List<HealthObservationEntity> {
        return observationDao.getUnsynced(limit)
    }

    suspend fun getUnsyncedObservationsCount(): Int {
        return observationDao.getUnsyncedCount()
    }

    suspend fun markObservationsSynced(ids: List<String>) {
        observationDao.markSynced(ids)
    }

    suspend fun assignObservationsToEnvelope(ids: List<String>, envelopeId: String) {
        observationDao.assignToEnvelope(ids, envelopeId)
    }

    suspend fun deleteOldSyncedObservations(beforeTime: Long) {
        observationDao.deleteOldSynced(beforeTime)
    }

    // ============== DAILY SUMMARY OPERATIONS ==============

    suspend fun getDailySummariesForChart(
        deviceId: String,
        metricKey: String,
        startDate: String,
        endDate: String
    ): List<DailySummaryEntity> {
        return dailySummaryDao.getForChart(deviceId, metricKey, startDate, endDate)
    }

    suspend fun getDailySummariesForChartAllDevices(
        metricKey: String,
        startDate: String,
        endDate: String
    ): List<DailySummaryEntity> {
        return dailySummaryDao.getForChartAllDevices(metricKey, startDate, endDate)
    }

    suspend fun getDailySummariesByMetric(
        metricKey: String,
        startDate: String,
        endDate: String
    ): List<DailySummaryEntity> {
        return dailySummaryDao.getByMetricAndDateRange(metricKey, startDate, endDate)
    }

    // ============== STATS ==============

    suspend fun getObservationCount(): Int {
        return observationDao.getCount()
    }

    suspend fun getObservationCountByDevice(deviceId: String): Int {
        return observationDao.getCountByDevice(deviceId)
    }

    suspend fun getRawPacketCount(): Int {
        return rawPacketDao.getCount()
    }

    suspend fun getUnsyncedRawPacketCount(): Int {
        return rawPacketDao.getUnsyncedCount()
    }

    suspend fun getFailedEnvelopeCount(): Int {
        return syncEnvelopeDao.getFailedCount()
    }

    // ============== CLEANUP ==============

    suspend fun cleanupAll() {
        observationDao.deleteAll()
        rawPacketDao.deleteAll()
        syncEnvelopeDao.deleteAll()
        dailySummaryDao.deleteAll()
        deviceDao.deleteAll()
    }
}

data class HealthObservationData(
    val deviceId: String,
    val metricKey: String,
    val value: String,
    val valueType: String,
    val unit: String?,
    val capturedAt: Long,
    val rawRef: String? = null
)

/**
 * Repository cho Device operations
 */
class DeviceRepository private constructor(context: Context) {

    private val deviceDao: DeviceDao = BoracleDatabase.getDeviceDao(context)
    private val scope = CoroutineScope(Dispatchers.IO)

    companion object {
        private const val TAG = "DeviceRepository"

        const val DEVICE_TYPE_BLE_UNKNOWN = "BLE_UNKNOWN"
        const val DEVICE_TYPE_BLE_HEART_RATE_MONITOR = "BLE_HEART_RATE_MONITOR"
        const val DEVICE_TYPE_BLE_BLOOD_PRESSURE = "BLE_BLOOD_PRESSURE"
        const val DEVICE_TYPE_BLE_WEIGHT_SCALE = "BLE_WEIGHT_SCALE"
        const val DEVICE_TYPE_HEALTH_CONNECT = "HEALTH_CONNECT"
        const val DEVICE_TYPE_HEALTH_KIT = "HEALTH_KIT"
        const val DEVICE_TYPE_MANUAL = "MANUAL"

        const val MODE_BLE = "BLE"
        const val MODE_HEALTH_CONNECT = "HEALTH_CONNECT"
        const val MODE_HEALTH_KIT = "HEALTH_KIT"
        const val MODE_MANUAL = "MANUAL"

        // Device IDs cho virtual devices
        const val VIRTUAL_DEVICE_HEALTH_CONNECT = "VIRTUAL_HEALTH_CONNECT"
        const val VIRTUAL_DEVICE_HEALTH_KIT = "VIRTUAL_HEALTH_KIT"
        const val VIRTUAL_DEVICE_MANUAL = "VIRTUAL_MANUAL"

        @Volatile
        private var INSTANCE: DeviceRepository? = null

        fun getInstance(context: Context): DeviceRepository {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: DeviceRepository(context.applicationContext).also { INSTANCE = it }
            }
        }
    }

    suspend fun getOrCreateDevice(
        deviceId: String,
        deviceType: String,
        manufacturer: String?,
        name: String?,
        mode: String?
    ): Long {
        val device = DeviceEntity(
            deviceId = deviceId,
            deviceType = deviceType,
            manufacturer = manufacturer,
            name = name,
            mode = mode,
            isEnabled = true,
            isDeleted = false,
            lastConnected = System.currentTimeMillis(),
            lastSeen = System.currentTimeMillis()
        )
        return deviceDao.insert(device)
    }

    suspend fun getDeviceById(deviceId: String): DeviceEntity? {
        return deviceDao.getByDeviceId(deviceId)
    }

    suspend fun getAllEnabled(): List<DeviceEntity> {
        return deviceDao.getAllEnabled()
    }

    suspend fun getAll(): List<DeviceEntity> {
        return deviceDao.getAll()
    }

    suspend fun getEnabledCount(): Int {
        return deviceDao.getEnabledCount()
    }

    suspend fun enable(deviceId: String) {
        deviceDao.enable(deviceId)
    }

    suspend fun disable(deviceId: String) {
        deviceDao.disable(deviceId)
    }

    suspend fun softDelete(deviceId: String) {
        deviceDao.softDelete(deviceId)
    }

    suspend fun updateLastSeen(deviceId: String) {
        deviceDao.updateLastSeen(deviceId)
    }

    fun updateLastSeenAsync(deviceId: String, onComplete: (() -> Unit)? = null) {
        scope.launch {
            deviceDao.updateLastSeen(deviceId)
            onComplete?.invoke()
        }
    }

    suspend fun incrementReadings(deviceId: String, count: Int = 1) {
        deviceDao.incrementReadings(deviceId, count)
    }

    fun incrementReadingsAsync(deviceId: String, count: Int = 1, onComplete: (() -> Unit)? = null) {
        scope.launch {
            deviceDao.incrementReadings(deviceId, count)
            onComplete?.invoke()
        }
    }

    suspend fun getByType(deviceType: String): DeviceEntity? {
        return deviceDao.getByType(deviceType)
    }

    suspend fun delete(deviceId: String) {
        deviceDao.delete(deviceId)
    }

    suspend fun deleteAll() {
        deviceDao.deleteAll()
    }
}

/**
 * Repository cho MetricConfig operations
 * High-level API cho việc quản lý cấu hình chỉ số sức khỏe (alerts, goals, baseline, chart domain)
 */
class MetricConfigRepository private constructor(context: Context) {

    private val metricConfigDao: MetricConfigDao = BoracleDatabase.getMetricConfigDao(context)
    private val scope = CoroutineScope(Dispatchers.IO)

    companion object {
        private const val TAG = "MetricConfigRepository"

        @Volatile
        private var INSTANCE: MetricConfigRepository? = null

        fun getInstance(context: Context): MetricConfigRepository {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: MetricConfigRepository(context.applicationContext).also { INSTANCE = it }
            }
        }

        /**
         * Default configurations for all metrics
         * These will be used to seed the database on first run
         */
        fun getDefaultConfigs(): List<MetricConfigEntity> {
            val now = System.currentTimeMillis()
            return listOf(
                // === VITALS — alerts ON by default (WHO/AHA/ADA standards) ===
                MetricConfigEntity(
                    metricKey = "HEART_RATE",
                    isAlertEnabled = true,
                    alertMin = 50.0,
                    alertMax = 120.0,
                    baselineMin = null,
                    baselineMax = null,
                    chartDomainYMin = 40.0,
                    chartDomainYMax = 180.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "RESTING_HEART_RATE",
                    isAlertEnabled = true,
                    alertMin = 40.0,
                    alertMax = 100.0,
                    baselineMin = null,
                    baselineMax = null,
                    chartDomainYMin = 35.0,
                    chartDomainYMax = 140.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "WALKING_HEART_RATE_AVERAGE",
                    isAlertEnabled = true,
                    alertMin = 60.0,
                    alertMax = 150.0,
                    baselineMin = null,
                    baselineMax = null,
                    chartDomainYMin = 50.0,
                    chartDomainYMax = 190.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "SPO2",
                    isAlertEnabled = true,
                    alertMin = 90.0,
                    alertMax = null,
                    baselineMin = null,
                    baselineMax = null,
                    chartDomainYMin = 85.0,
                    chartDomainYMax = 100.0,
                    dailyGoal = null,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "TEMPERATURE",
                    isAlertEnabled = true,
                    alertMin = 35.5,
                    alertMax = 38.5,
                    baselineMin = null,
                    baselineMax = null,
                    chartDomainYMin = 35.0,
                    chartDomainYMax = 42.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "RESPIRATION_RATE",
                    isAlertEnabled = true,
                    alertMin = 10.0,
                    alertMax = 25.0,
                    baselineMin = null,
                    baselineMax = null,
                    chartDomainYMin = 8.0,
                    chartDomainYMax = 40.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "HEART_RATE_VARIABILITY_SDNN",
                    isAlertEnabled = false,
                    baselineMin = null,
                    baselineMax = null,
                    chartDomainYMin = 0.0,
                    chartDomainYMax = 150.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "BLOOD_GLUCOSE",
                    isAlertEnabled = true,
                    alertMin = 60.0,
                    alertMax = 180.0,
                    baselineMin = null,
                    baselineMax = null,
                    chartDomainYMin = 40.0,
                    chartDomainYMax = 300.0,
                    updatedAt = now
                ),

                // === BLOOD PRESSURE ===
                MetricConfigEntity(
                    metricKey = "BLOOD_PRESSURE",
                    isAlertEnabled = true,
                    alertMin = 80.0,
                    alertMax = 140.0,
                    baselineMin = null,
                    baselineMax = null,
                    chartDomainYMin = 40.0,
                    chartDomainYMax = 200.0,
                    updatedAt = now
                ),

                // === BODY METRICS ===
                MetricConfigEntity(
                    metricKey = "WEIGHT",
                    chartDomainYMin = 40.0,
                    chartDomainYMax = 120.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "HEIGHT",
                    chartDomainYMin = 140.0,
                    chartDomainYMax = 200.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "BODY_MASS_INDEX",
                    chartDomainYMin = 15.0,
                    chartDomainYMax = 40.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "LEAN_BODY_MASS",
                    chartDomainYMin = 30.0,
                    chartDomainYMax = 100.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "BODY_FAT_PERCENTAGE",
                    chartDomainYMin = 5.0,
                    chartDomainYMax = 50.0,
                    updatedAt = now
                ),

                // === ACTIVITY — dailyGoal null, user tự set ===
                MetricConfigEntity(
                    metricKey = "STEP_COUNT",
                    dailyGoal = null,
                    chartDomainYMin = 0.0,
                    chartDomainYMax = 15000.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "DISTANCE_WALKING_RUNNING",
                    dailyGoal = null,
                    chartDomainYMin = 0.0,
                    chartDomainYMax = 15000.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "DISTANCE_CYCLING",
                    dailyGoal = null,
                    chartDomainYMin = 0.0,
                    chartDomainYMax = 50000.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "FLIGHTS_CLIMBED",
                    dailyGoal = null,
                    chartDomainYMin = 0.0,
                    chartDomainYMax = 50.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "EXERCISE_TIME",
                    dailyGoal = null,
                    chartDomainYMin = 0.0,
                    chartDomainYMax = 120.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "ACTIVE_ENERGY_BURNED",
                    dailyGoal = null,
                    chartDomainYMin = 0.0,
                    chartDomainYMax = 2000.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "BASAL_ENERGY_BURNED",
                    chartDomainYMin = 0.0,
                    chartDomainYMax = 3000.0,
                    updatedAt = now
                ),
                MetricConfigEntity(
                    metricKey = "CYCLING_POWER",
                    chartDomainYMin = 0.0,
                    chartDomainYMax = 1500.0,
                    updatedAt = now
                )
            )
        }
    }

    // ============== CRUD OPERATIONS ==============

    /**
     * Get config cho một metric
     */
    suspend fun getConfig(metricKey: String): MetricConfigEntity? {
        return metricConfigDao.getByMetricKey(metricKey)
    }

    /**
     * Get config cho một metric (sync version)
     */
    fun getConfigSync(metricKey: String): MetricConfigEntity? {
        return metricConfigDao.getByMetricKeySync(metricKey)
    }

    /**
     * Get tất cả configs
     */
    suspend fun getAllConfigs(): List<MetricConfigEntity> {
        return metricConfigDao.getAll()
    }

    /**
     * Get tất cả configs (sync version)
     */
    fun getAllConfigsSync(): List<MetricConfigEntity> {
        return metricConfigDao.getAllSync()
    }

    /**
     * Insert hoặc update một config
     */
    suspend fun saveConfig(config: MetricConfigEntity) {
        metricConfigDao.insert(config.copy(updatedAt = System.currentTimeMillis(), isDirty = true))
    }

    /**
     * Insert hoặc update nhiều configs
     */
    suspend fun saveAllConfigs(configs: List<MetricConfigEntity>) {
        val now = System.currentTimeMillis()
        metricConfigDao.insertAll(configs.map { it.copy(updatedAt = now, isDirty = true) })
    }

    // ============== ALERT OPERATIONS ==============

    /**
     * Cập nhật cấu hình cảnh báo cho một metric.
     * Tự động bật alert khi có ngưỡng được cấu hình.
     * Upsert: tạo row mới nếu metricKey chưa tồn tại.
     */
    suspend fun updateAlertConfig(metricKey: String, isEnabled: Boolean, alertMin: Double?, alertMax: Double?) {
        val rowExists = metricConfigDao.exists(metricKey)
        Log.d(TAG, "updateAlertConfig: key=$metricKey | isEnabled=$isEnabled | exists=$rowExists | min=$alertMin | max=$alertMax")
        if (!rowExists) {
            metricConfigDao.insert(
                MetricConfigEntity(
                    metricKey = metricKey,
                    isAlertEnabled = isEnabled,
                    alertMin = alertMin,
                    alertMax = alertMax,
                    isDirty = true
                )
            )
        } else {
            metricConfigDao.updateAlertConfig(metricKey, isEnabled, alertMin, alertMax)
            val verify = metricConfigDao.getByMetricKey(metricKey)
            Log.d(TAG, "updateAlertConfig: updated $metricKey → DB: isAlertEnabled=${verify?.isAlertEnabled} min=${verify?.alertMin} max=${verify?.alertMax}")
        }
    }

    /**
     * Lấy tất cả configs có alert enabled
     */
    suspend fun getAlertEnabledConfigs(): List<MetricConfigEntity> {
        return metricConfigDao.getAlertEnabledConfigs()
    }

    /**
     * Kiểm tra xem giá trị có vượt ngưỡng cảnh báo không
     */
    suspend fun checkAlert(metricKey: String, value: Double): AlertResult {
        val config = metricConfigDao.getByMetricKey(metricKey) ?: return AlertResult(isTriggered = false)

        if (!config.isAlertEnabled) return AlertResult(isTriggered = false)

        val isBelowMin = config.alertMin != null && value < config.alertMin
        val isAboveMax = config.alertMax != null && value > config.alertMax

        if (!isBelowMin && !isAboveMax) return AlertResult(isTriggered = false)

        return AlertResult(
            isTriggered = true,
            isBelowMin = isBelowMin,
            isAboveMax = isAboveMax,
            thresholdMin = config.alertMin,
            thresholdMax = config.alertMax,
            currentValue = value
        )
    }

    // ============== GOAL OPERATIONS ==============

    /**
     * Cập nhật mục tiêu hàng ngày cho một metric
     */
    suspend fun updateDailyGoal(metricKey: String, dailyGoal: Double?) {
        metricConfigDao.updateDailyGoal(metricKey, dailyGoal)
    }

    /**
     * Lấy tất cả configs có daily goal
     */
    suspend fun getConfigsWithGoal(): List<MetricConfigEntity> {
        return metricConfigDao.getConfigsWithGoal()
    }

    /**
     * Kiểm tra xem đã đạt mục tiêu chưa
     */
    suspend fun checkGoal(metricKey: String, currentValue: Double): GoalResult {
        val config = metricConfigDao.getByMetricKey(metricKey) ?: return GoalResult(hasGoal = false)

        val goal = config.dailyGoal ?: return GoalResult(hasGoal = false)

        return GoalResult(
            hasGoal = true,
            goal = goal,
            currentValue = currentValue,
            progress = if (goal > 0) (currentValue / goal * 100).coerceIn(0.0, 100.0) else 0.0,
            isAchieved = currentValue >= goal
        )
    }

    // ============== BASELINE OPERATIONS ==============

    /**
     * Cập nhật baseline cho một metric
     */
    suspend fun updateBaseline(metricKey: String, baselineMin: Double?, baselineMax: Double?) {
        metricConfigDao.updateBaseline(metricKey, baselineMin, baselineMax)
    }

    /**
     * Lấy baseline của một metric
     */
    suspend fun getBaseline(metricKey: String): BaselineResult? {
        return metricConfigDao.getBaselineForMetric(metricKey)
    }

    /**
     * Lấy tất cả configs có baseline
     */
    suspend fun getConfigsWithBaseline(): List<MetricConfigEntity> {
        return metricConfigDao.getConfigsWithBaseline()
    }

    // ============== CHART DOMAIN OPERATIONS ==============

    /**
     * Cập nhật chart domain cho một metric
     */
    suspend fun updateChartDomain(metricKey: String, yMin: Double?, yMax: Double?) {
        metricConfigDao.updateChartDomain(metricKey, yMin, yMax)
    }

    /**
     * Lấy chart domain của một metric
     */
    suspend fun getChartDomain(metricKey: String): ChartDomainResult? {
        return metricConfigDao.getChartDomainForMetric(metricKey)
    }

    // ============== SYNC OPERATIONS ==============

    /**
     * Lấy tất cả configs cần sync (isDirty = true)
     */
    suspend fun getDirtyConfigs(): List<MetricConfigEntity> {
        return metricConfigDao.getDirtyConfigs()
    }

    /**
     * Đánh dấu config là đã sync
     */
    suspend fun markAsSynced(metricKey: String) {
        metricConfigDao.markAsSynced(metricKey)
    }

    /**
     * Đánh dấu tất cả configs là đã sync
     */
    suspend fun markAllAsSynced() {
        metricConfigDao.markAllAsSynced()
    }

    // ============== UTILITY ==============

    /**
     * Initialize database với default configs nếu chưa có
     */
    suspend fun initializeIfNeeded() {
        val count = metricConfigDao.getCount()
        if (count == 0) {
            Log.d(TAG, "Initializing metric configs with defaults (${getDefaultConfigs().size} metrics)")
            metricConfigDao.insertAll(getDefaultConfigs())
            Log.d(TAG, "Metric configs initialized")
        }
    }

    /**
     * Reset về default configs
     */
    suspend fun resetToDefaults() {
        metricConfigDao.deleteAll()
        metricConfigDao.insertAll(getDefaultConfigs())
        Log.d(TAG, "Metric configs reset to defaults")
    }

    /**
     * Xóa một config
     */
    suspend fun deleteConfig(metricKey: String) {
        metricConfigDao.delete(metricKey)
    }

    /**
     * Xóa tất cả configs
     */
    suspend fun deleteAll() {
        metricConfigDao.deleteAll()
    }

    /**
     * Đếm số lượng configs
     */
    suspend fun getCount(): Int {
        return metricConfigDao.getCount()
    }

    /**
     * Kiểm tra metric có tồn tại không
     */
    suspend fun exists(metricKey: String): Boolean {
        return metricConfigDao.exists(metricKey)
    }
}

/**
 * Result class cho alert check
 */
data class AlertResult(
    val isTriggered: Boolean,
    val isBelowMin: Boolean = false,
    val isAboveMax: Boolean = false,
    val thresholdMin: Double? = null,
    val thresholdMax: Double? = null,
    val currentValue: Double = 0.0
)

/**
 * Gom danh sách bucket IDs (Long) thành các contiguous ranges [first, last].
 * Ví dụ: [100, 101, 102, 200, 350, 351] → [(100,102), (200,200), (350,351)]
 */
private fun SortedSet<Long>.toContiguousRanges(): List<Pair<Long, Long>> {
    if (isEmpty()) return emptyList()
    val ranges = mutableListOf<Pair<Long, Long>>()
    val iter: Iterator<Long> = iterator()
    var rangeStart: Long = iter.next()
    var prev: Long = rangeStart
    while (iter.hasNext()) {
        val bucket: Long = iter.next()
        if (bucket > prev + 1L) {
            ranges.add(Pair(rangeStart, prev))
            rangeStart = bucket
        }
        prev = bucket
    }
    ranges.add(Pair(rangeStart, prev))
    return ranges
}

/**
 * Result class cho goal check
 */
data class GoalResult(
    val hasGoal: Boolean,
    val goal: Double = 0.0,
    val currentValue: Double = 0.0,
    val progress: Double = 0.0,
    val isAchieved: Boolean = false
)
