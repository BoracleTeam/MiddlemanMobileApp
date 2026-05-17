package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity

/**
 * Data Access Object cho HealthObservation operations
 * Bảng dữ liệu sạch - Trái tim của App
 * Lưu trữ 30 ngày gần nhất
 */
@Dao
interface HealthObservationDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(observation: HealthObservationEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(observation: HealthObservationEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(observations: List<HealthObservationEntity>): List<Long>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertAllSync(observations: List<HealthObservationEntity>): List<Long>

    @Update
    suspend fun update(observation: HealthObservationEntity)

    @Query("SELECT * FROM health_observations WHERE observation_id = :observationId")
    suspend fun getById(observationId: String): HealthObservationEntity?

    @Query("SELECT * FROM health_observations WHERE device_id = :deviceId ORDER BY captured_at DESC")
    suspend fun getByDevice(deviceId: String): List<HealthObservationEntity>

    @Query("SELECT * FROM health_observations WHERE metric_key = :metricKey ORDER BY captured_at DESC")
    suspend fun getByMetricKey(metricKey: String): List<HealthObservationEntity>

    @Query("""
        SELECT * FROM health_observations 
        WHERE captured_at BETWEEN :startTime AND :endTime 
        ORDER BY captured_at ASC
    """)
    suspend fun getByTimeRange(startTime: Long, endTime: Long): List<HealthObservationEntity>

    @Query("""
        SELECT * FROM health_observations 
        WHERE device_id = :deviceId 
        AND metric_key = :metricKey 
        AND captured_at BETWEEN :startTime AND :endTime 
        ORDER BY captured_at ASC
    """)
    suspend fun getForChart(
        deviceId: String,
        metricKey: String,
        startTime: Long,
        endTime: Long
    ): List<HealthObservationEntity>

    @Query("""
        SELECT * FROM health_observations 
        WHERE metric_key = :metricKey 
        AND captured_at BETWEEN :startTime AND :endTime 
        ORDER BY captured_at ASC
    """)
    suspend fun getForChartAllDevices(
        metricKey: String,
        startTime: Long,
        endTime: Long
    ): List<HealthObservationEntity>

    @Query("""
        SELECT * FROM health_observations 
        WHERE sync_status = 0 
        ORDER BY captured_at ASC 
        LIMIT :limit
    """)
    suspend fun getUnsynced(limit: Int = 100): List<HealthObservationEntity>

    @Query("SELECT COUNT(*) FROM health_observations WHERE sync_status = 0")
    suspend fun getUnsyncedCount(): Int

    @Query("UPDATE health_observations SET sync_status = 1 WHERE observation_id IN (:ids)")
    suspend fun markSynced(ids: List<String>)

    @Query("UPDATE health_observations SET sync_status = 1 WHERE observation_id = :id")
    suspend fun markSynced(id: String)

    @Query("""
        UPDATE health_observations 
        SET envelope_id = :envelopeId 
        WHERE observation_id IN (:ids)
    """)
    suspend fun assignToEnvelope(ids: List<String>, envelopeId: String)

    @Query("DELETE FROM health_observations WHERE observation_id = :observationId")
    suspend fun delete(observationId: String)

    @Query("DELETE FROM health_observations WHERE captured_at < :beforeTime AND sync_status = 1")
    suspend fun deleteOldSynced(beforeTime: Long)

    @Query("DELETE FROM health_observations")
    suspend fun deleteAll()

    @Query("SELECT COUNT(*) FROM health_observations")
    suspend fun getCount(): Int

    @Query("SELECT COUNT(*) FROM health_observations WHERE device_id = :deviceId")
    suspend fun getCountByDevice(deviceId: String): Int

    @Query("""
        SELECT * FROM health_observations 
        WHERE device_id = :deviceId 
        AND metric_key = :metricKey 
        ORDER BY captured_at DESC 
        LIMIT 1
    """)
    suspend fun getLatest(deviceId: String, metricKey: String): HealthObservationEntity?

    @Query("""
        SELECT * FROM health_observations 
        WHERE metric_key = :metricKey 
        AND captured_at >= :sinceTime
        ORDER BY captured_at DESC 
        LIMIT 1
    """)
    suspend fun getLatestForMetricSince(metricKey: String, sinceTime: Long): HealthObservationEntity?

    @Query("""
        SELECT * FROM health_observations 
        WHERE device_id = :deviceId 
        AND metric_key = :metricKey 
        AND captured_at < :beforeTime 
        ORDER BY captured_at DESC 
        LIMIT 1
    """)
    suspend fun getLatestBefore(deviceId: String, metricKey: String, beforeTime: Long): HealthObservationEntity?

    @Query("""
        SELECT * FROM health_observations 
        WHERE captured_at >= :sinceTime 
        ORDER BY captured_at ASC
    """)
    suspend fun getSince(sinceTime: Long): List<HealthObservationEntity>

    @Query("""
        DELETE FROM health_observations 
        WHERE captured_at >= :startTime 
        AND captured_at <= :endTime 
        AND device_id = :deviceId 
        AND metric_key = :metricKey
    """)
    suspend fun deleteInRange(deviceId: String, metricKey: String, startTime: Long, endTime: Long): Int

    @Query("""
        UPDATE health_observations 
        SET value = :newValue, 
            unit = :newUnit 
        WHERE observation_id = :observationId
    """)
    suspend fun updateValue(observationId: String, newValue: String, newUnit: String?)
}
