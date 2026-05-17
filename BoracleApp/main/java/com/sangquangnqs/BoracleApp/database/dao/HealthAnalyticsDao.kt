package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.*
import com.sangquangnqs.BoracleApp.database.entity.HealthAnalyticsEntity

/**
 * Data Access Object cho HealthAnalytics operations
 * Lưu trữ dữ liệu đã được downsample
 */
@Dao
interface HealthAnalyticsDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(row: HealthAnalyticsEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(row: HealthAnalyticsEntity): Long

    @Update
    suspend fun update(row: HealthAnalyticsEntity)

    @Query("""
        SELECT * FROM health_analytics
        WHERE metric_key = :metricKey
        AND period_type = :periodType
        AND period_start >= :sinceMs
        AND period_start < :untilMs
        ORDER BY period_start ASC
    """)
    suspend fun getForChart(metricKey: String, periodType: String, sinceMs: Long, untilMs: Long): List<HealthAnalyticsEntity>

    @Query("""
        SELECT * FROM health_analytics
        WHERE metric_key = :metricKey
        AND period_type = :periodType
        ORDER BY period_start DESC
        LIMIT 1
    """)
    suspend fun getLatest(metricKey: String, periodType: String): HealthAnalyticsEntity?

    @Query("DELETE FROM health_analytics WHERE period_type = 'HOUR' AND period_start < :cutoffTimestamp")
    suspend fun deleteOldHourly(cutoffTimestamp: Long): Int

    @Query("DELETE FROM health_analytics")
    suspend fun deleteAll()

    @Query("SELECT COUNT(*) FROM health_analytics WHERE period_type = :periodType")
    suspend fun getCountByPeriod(periodType: String): Int

    @Query("SELECT COUNT(*) FROM health_analytics")
    suspend fun getCount(): Int
}
