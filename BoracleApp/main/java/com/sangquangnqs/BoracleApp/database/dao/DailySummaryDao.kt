package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import com.sangquangnqs.BoracleApp.database.entity.DailySummaryEntity

/**
 * Data Access Object cho DailySummary operations
 * Bảng cực kỳ nhẹ - 1 năm chỉ có 365 dòng cho mỗi loại chỉ số
 * Tự động cập nhật khi có INSERT/UPDATE/DELETE ở bảng health_observations
 */
@Dao
interface DailySummaryDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(summary: DailySummaryEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(summary: DailySummaryEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(summaries: List<DailySummaryEntity>): List<Long>

    @Update
    suspend fun update(summary: DailySummaryEntity)

    @Query("SELECT * FROM daily_summaries WHERE date = :date AND metric_key = :metricKey AND device_id = :deviceId")
    suspend fun get(date: String, metricKey: String, deviceId: String): DailySummaryEntity?

    @Query("SELECT * FROM daily_summaries WHERE date = :date AND metric_key = :metricKey")
    suspend fun getByDateAndMetric(date: String, metricKey: String): List<DailySummaryEntity>

    @Query("SELECT * FROM daily_summaries WHERE date = :date")
    suspend fun getByDate(date: String): List<DailySummaryEntity>

    @Query("SELECT * FROM daily_summaries WHERE metric_key = :metricKey AND date BETWEEN :startDate AND :endDate ORDER BY date ASC")
    suspend fun getByMetricAndDateRange(
        metricKey: String,
        startDate: String,
        endDate: String
    ): List<DailySummaryEntity>

    @Query("""
        SELECT * FROM daily_summaries 
        WHERE device_id = :deviceId 
        AND metric_key = :metricKey 
        AND date BETWEEN :startDate AND :endDate 
        ORDER BY date ASC
    """)
    suspend fun getForChart(
        deviceId: String,
        metricKey: String,
        startDate: String,
        endDate: String
    ): List<DailySummaryEntity>

    @Query("""
        SELECT * FROM daily_summaries 
        WHERE metric_key = :metricKey 
        AND date BETWEEN :startDate AND :endDate 
        ORDER BY date ASC
    """)
    suspend fun getForChartAllDevices(
        metricKey: String,
        startDate: String,
        endDate: String
    ): List<DailySummaryEntity>

    @Query("SELECT * FROM daily_summaries WHERE device_id = :deviceId ORDER BY date DESC")
    suspend fun getByDevice(deviceId: String): List<DailySummaryEntity>

    @Query("DELETE FROM daily_summaries WHERE date = :date AND metric_key = :metricKey AND device_id = :deviceId")
    suspend fun delete(date: String, metricKey: String, deviceId: String)

    @Query("DELETE FROM daily_summaries WHERE date < :beforeDate")
    suspend fun deleteOlderThan(beforeDate: String)

    @Query("DELETE FROM daily_summaries")
    suspend fun deleteAll()

    @Query("SELECT COUNT(*) FROM daily_summaries")
    suspend fun getCount(): Int

    @Query("""
        UPDATE daily_summaries 
        SET avg_value = :avgValue,
            max_value = :maxValue,
            min_value = :minValue,
            record_count = :recordCount,
            updated_at = :updatedAt
        WHERE date = :date AND metric_key = :metricKey AND device_id = :deviceId
    """)
    suspend fun recalculate(
        date: String,
        metricKey: String,
        deviceId: String,
        avgValue: Double?,
        maxValue: Double?,
        minValue: Double?,
        recordCount: Int,
        updatedAt: Long = System.currentTimeMillis()
    )

    @Query("""
        SELECT AVG(value) as avgVal, MAX(value) as maxVal, MIN(value) as minVal, COUNT(*) as cnt
        FROM health_observations
        WHERE device_id = :deviceId 
        AND metric_key = :metricKey 
        AND captured_at >= :startOfDay 
        AND captured_at < :endOfDay
    """)
    suspend fun calculateDailyStats(
        deviceId: String,
        metricKey: String,
        startOfDay: Long,
        endOfDay: Long
    ): DailyStatsResult?
}

data class DailyStatsResult(
    val avgVal: Double?,
    val maxVal: Double?,
    val minVal: Double?,
    val cnt: Int
)
