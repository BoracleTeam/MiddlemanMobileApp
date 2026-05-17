package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.Query
import androidx.room.Update
import com.sangquangnqs.BoracleApp.database.entity.PayloadEntity

@Dao
interface PayloadDao {
    @Insert
    suspend fun insert(payload: PayloadEntity): Long

    @Insert
    suspend fun insertAll(payloads: List<PayloadEntity>): List<Long>

    @Update
    suspend fun update(payload: PayloadEntity)

    @Query("SELECT * FROM payloads WHERE is_synced = 0 ORDER BY timestamp ASC LIMIT :limit")
    suspend fun getUnsynced(limit: Int = 100): List<PayloadEntity>

    @Query("SELECT * FROM payloads WHERE device_id = :deviceId ORDER BY timestamp DESC LIMIT 1")
    suspend fun getLatestByDevice(deviceId: String): PayloadEntity?

    @Query("SELECT * FROM payloads WHERE device_id = :deviceId AND metric_type = :metricType ORDER BY timestamp DESC LIMIT 1")
    suspend fun getLatestByDeviceAndType(deviceId: String, metricType: String): PayloadEntity?

    @Query("UPDATE payloads SET is_synced = 1 WHERE id IN (:ids)")
    suspend fun markSynced(ids: List<Long>): Int

    @Query("DELETE FROM payloads WHERE is_synced = 1 AND created_at < :beforeTimestamp")
    suspend fun deleteSyncedOlderThan(beforeTimestamp: Long): Int

    @Query("DELETE FROM payloads WHERE device_id = :deviceId")
    suspend fun deleteByDeviceId(deviceId: String): Int

    @Query("SELECT COUNT(*) FROM payloads WHERE is_synced = 0")
    suspend fun getUnsyncedCount(): Int

    @Query("SELECT * FROM payloads WHERE timestamp >= :fromTimestamp AND timestamp < :toTimestamp ORDER BY timestamp ASC")
    suspend fun getByTimeRange(fromTimestamp: Long, toTimestamp: Long): List<PayloadEntity>
}
