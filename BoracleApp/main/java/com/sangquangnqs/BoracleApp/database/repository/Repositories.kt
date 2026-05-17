package com.sangquangnqs.BoracleApp.database.repository

import android.content.Context
import android.util.Log
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.database.dao.DailySummaryDao
import com.sangquangnqs.BoracleApp.database.dao.DeviceDao
import com.sangquangnqs.BoracleApp.database.dao.HealthObservationDao
import com.sangquangnqs.BoracleApp.database.dao.RawPacketDao
import com.sangquangnqs.BoracleApp.database.dao.SyncEnvelopeDao
import com.sangquangnqs.BoracleApp.database.entity.DailySummaryEntity
import com.sangquangnqs.BoracleApp.database.entity.DeviceEntity
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity
import com.sangquangnqs.BoracleApp.database.entity.RawPacketEntity
import com.sangquangnqs.BoracleApp.database.entity.SyncEnvelopeEntity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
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
    private val scope = CoroutineScope(Dispatchers.IO)

    companion object {
        private const val TAG = "HealthDataRepository"

        private val dateFormat = SimpleDateFormat("yyyy-MM-dd", Locale.US)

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

    suspend fun insertObservation(
        deviceId: String,
        metricKey: String,
        value: String,
        valueType: String,
        unit: String?,
        capturedAt: Long,
        rawRef: String? = null
    ): String {
        val observationId = UUID.randomUUID().toString()
        val observation = HealthObservationEntity(
            observationId = observationId,
            deviceId = deviceId,
            rawRef = rawRef,
            envelopeId = null,
            metricKey = metricKey,
            valueType = valueType,
            value = value,
            unit = unit,
            capturedAt = capturedAt,
            syncStatus = 0,
            createdAt = System.currentTimeMillis()
        )
        observationDao.insertSync(observation)
        return observationId
    }

    suspend fun insertObservationsBatch(
        observations: List<HealthObservationData>
    ): Int {
        val now = System.currentTimeMillis()
        val entities = observations.map { obs ->
            HealthObservationEntity(
                observationId = UUID.randomUUID().toString(),
                deviceId = obs.deviceId,
                rawRef = obs.rawRef,
                envelopeId = null,
                metricKey = obs.metricKey,
                valueType = obs.valueType,
                value = obs.value,
                unit = obs.unit,
                capturedAt = obs.capturedAt,
                syncStatus = 0,
                createdAt = now
            )
        }
        observationDao.insertAllSync(entities)
        return entities.size
    }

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
