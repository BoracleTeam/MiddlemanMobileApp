package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.*
import com.sangquangnqs.BoracleApp.database.entity.LocalResolvedPointEntity

/**
 * Data Access Object cho LocalResolvedPoint operations
 * Lưu trữ dữ liệu đã được resolve cục bộ
 */
@Dao
interface LocalResolvedPointDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(point: LocalResolvedPointEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(point: LocalResolvedPointEntity): Long

    @Update
    suspend fun update(point: LocalResolvedPointEntity)

    @Query("SELECT * FROM local_resolved_points WHERE metric_key = :metricKey ORDER BY timestamp DESC LIMIT 1")
    suspend fun getLatest(metricKey: String): LocalResolvedPointEntity?

    @Query("SELECT MAX(timestamp) FROM local_resolved_points WHERE metric_key = :metricKey")
    suspend fun getLastTimestamp(metricKey: String): Long?

    @Query("""
        SELECT * FROM local_resolved_points
        WHERE metric_key = :metricKey
        AND timestamp >= :sinceMs
        AND timestamp < :untilMs
        ORDER BY timestamp ASC
    """)
    suspend fun getForChart(metricKey: String, sinceMs: Long, untilMs: Long): List<LocalResolvedPointEntity>

    @Query("""
        SELECT * FROM local_resolved_points
        WHERE metric_key = :metricKey
        AND timestamp < :sinceMs
        ORDER BY timestamp DESC
        LIMIT 1
    """)
    suspend fun getPrevious(metricKey: String, sinceMs: Long): LocalResolvedPointEntity?

    @Query("DELETE FROM local_resolved_points WHERE timestamp < :cutoffTimestamp")
    suspend fun deleteOlderThan(cutoffTimestamp: Long): Int

    @Query("DELETE FROM local_resolved_points")
    suspend fun deleteAll()

    @Query("SELECT COUNT(*) FROM local_resolved_points")
    suspend fun getCount(): Int

    @Query("SELECT COUNT(*) FROM local_resolved_points WHERE metric_key = :metricKey")
    suspend fun getCountByMetric(metricKey: String): Int
}
