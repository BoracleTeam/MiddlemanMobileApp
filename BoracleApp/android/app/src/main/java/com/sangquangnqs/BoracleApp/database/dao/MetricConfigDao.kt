package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import com.sangquangnqs.BoracleApp.database.entity.MetricConfigEntity

/**
 * Data Access Object cho MetricConfig operations
 *
 * Cung cấp các methods để:
 * - CRUD operations cho từng metric config
 * - Batch operations để khởi tạo/đồng bộ nhiều configs
 * - Query để lấy configs cần sync (isDirty = true)
 * - Query để lấy tất cả hoặc filter theo điều kiện
 */
@Dao
interface MetricConfigDao {

    // ================================================================
    // INSERT / UPSERT OPERATIONS
    // ================================================================

    /**
     * Insert hoặc replace một MetricConfig
     * Nếu metricKey đã tồn tại, sẽ replace toàn bộ record
     */
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(config: MetricConfigEntity)

    /**
     * Insert hoặc replace nhiều MetricConfig cùng lúc
     * Dùng cho việc khởi tạo ban đầu hoặc đồng bộ từ server
     */
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(configs: List<MetricConfigEntity>)

    // ================================================================
    // UPDATE OPERATIONS
    // ================================================================

    /**
     * Update một MetricConfig
     */
    @Update
    suspend fun update(config: MetricConfigEntity)

    /**
     * Cập nhật ngưỡng cảnh báo cho một metric
     */
    @Query("""
        UPDATE metric_configs
        SET is_alert_enabled = :isEnabled,
            alert_min = :alertMin,
            alert_max = :alertMax,
            updated_at = :updatedAt,
            is_dirty = 1
        WHERE metric_key = :metricKey
    """)
    suspend fun updateAlertConfig(
        metricKey: String,
        isEnabled: Boolean,
        alertMin: Double?,
        alertMax: Double?,
        updatedAt: Long = System.currentTimeMillis()
    )

    /**
     * Cập nhật mục tiêu hàng ngày cho một metric
     */
    @Query("""
        UPDATE metric_configs
        SET daily_goal = :dailyGoal,
            updated_at = :updatedAt,
            is_dirty = 1
        WHERE metric_key = :metricKey
    """)
    suspend fun updateDailyGoal(
        metricKey: String,
        dailyGoal: Double?,
        updatedAt: Long = System.currentTimeMillis()
    )

    /**
     * Cập nhật baseline cho một metric
     */
    @Query("""
        UPDATE metric_configs
        SET baseline_min = :baselineMin,
            baseline_max = :baselineMax,
            updated_at = :updatedAt,
            is_dirty = 1
        WHERE metric_key = :metricKey
    """)
    suspend fun updateBaseline(
        metricKey: String,
        baselineMin: Double?,
        baselineMax: Double?,
        updatedAt: Long = System.currentTimeMillis()
    )

    /**
     * Cập nhật chart domain cho một metric
     */
    @Query("""
        UPDATE metric_configs
        SET chart_domain_y_min = :yMin,
            chart_domain_y_max = :yMax,
            updated_at = :updatedAt,
            is_dirty = 1
        WHERE metric_key = :metricKey
    """)
    suspend fun updateChartDomain(
        metricKey: String,
        yMin: Double?,
        yMax: Double?,
        updatedAt: Long = System.currentTimeMillis()
    )

    /**
     * Đánh dấu config là đã sync (isDirty = false)
     */
    @Query("""
        UPDATE metric_configs
        SET is_dirty = 0,
            updated_at = :updatedAt
        WHERE metric_key = :metricKey
    """)
    suspend fun markAsSynced(metricKey: String, updatedAt: Long = System.currentTimeMillis())

    /**
     * Đánh dấu tất cả configs là đã sync
     */
    @Query("UPDATE metric_configs SET is_dirty = 0")
    suspend fun markAllAsSynced()

    // ================================================================
    // QUERY OPERATIONS
    // ================================================================

    /**
     * Lấy config của một metric theo metricKey
     */
    @Query("SELECT * FROM metric_configs WHERE metric_key = :metricKey")
    suspend fun getByMetricKey(metricKey: String): MetricConfigEntity?

    /**
     * Lấy config của một metric (sync version - không suspend)
     */
    @Query("SELECT * FROM metric_configs WHERE metric_key = :metricKey")
    fun getByMetricKeySync(metricKey: String): MetricConfigEntity?

    /**
     * Lấy tất cả các metric configs
     */
    @Query("SELECT * FROM metric_configs ORDER BY metric_key ASC")
    suspend fun getAll(): List<MetricConfigEntity>

    /**
     * Lấy tất cả các metric configs (sync version)
     */
    @Query("SELECT * FROM metric_configs ORDER BY metric_key ASC")
    fun getAllSync(): List<MetricConfigEntity>

    /**
     * Lấy tất cả các configs cần sync (isDirty = true)
     */
    @Query("SELECT * FROM metric_configs WHERE is_dirty = 1")
    suspend fun getDirtyConfigs(): List<MetricConfigEntity>

    /**
     * Lấy configs có baseline (dùng cho chart)
     */
    @Query("SELECT * FROM metric_configs WHERE baseline_min IS NOT NULL OR baseline_max IS NOT NULL")
    suspend fun getConfigsWithBaseline(): List<MetricConfigEntity>

    /**
     * Lấy configs có alert enabled
     */
    @Query("SELECT * FROM metric_configs WHERE is_alert_enabled = 1")
    suspend fun getAlertEnabledConfigs(): List<MetricConfigEntity>

    /**
     * Lấy configs có daily goal
     */
    @Query("SELECT * FROM metric_configs WHERE daily_goal IS NOT NULL")
    suspend fun getConfigsWithGoal(): List<MetricConfigEntity>

    /**
     * Lấy baseline của một metric (chỉ baselineMin và baselineMax)
     */
    @Query("SELECT baseline_min, baseline_max FROM metric_configs WHERE metric_key = :metricKey")
    suspend fun getBaselineForMetric(metricKey: String): BaselineResult?

    /**
     * Lấy chart domain của một metric
     */
    @Query("SELECT chart_domain_y_min, chart_domain_y_max FROM metric_configs WHERE metric_key = :metricKey")
    suspend fun getChartDomainForMetric(metricKey: String): ChartDomainResult?

    // ================================================================
    // DELETE OPERATIONS
    // ================================================================

    /**
     * Xóa một metric config
     */
    @Query("DELETE FROM metric_configs WHERE metric_key = :metricKey")
    suspend fun delete(metricKey: String)

    /**
     * Xóa tất cả metric configs
     */
    @Query("DELETE FROM metric_configs")
    suspend fun deleteAll()

    /**
     * Xóa các configs cũ hơn thời gian specified
     */
    @Query("DELETE FROM metric_configs WHERE updated_at < :beforeTimestamp AND is_dirty = 0")
    suspend fun deleteOlderThan(beforeTimestamp: Long)

    // ================================================================
    // UTILITY / COUNT
    // ================================================================

    /**
     * Đếm tổng số metric configs
     */
    @Query("SELECT COUNT(*) FROM metric_configs")
    suspend fun getCount(): Int

    /**
     * Kiểm tra xem metric có tồn tại không
     */
    @Query("SELECT EXISTS(SELECT 1 FROM metric_configs WHERE metric_key = :metricKey)")
    suspend fun exists(metricKey: String): Boolean

    /**
     * Kiểm tra xem metric có tồn tại không (sync)
     */
    @Query("SELECT EXISTS(SELECT 1 FROM metric_configs WHERE metric_key = :metricKey)")
    fun existsSync(metricKey: String): Boolean
}

/**
 * Result class cho baseline query
 */
data class BaselineResult(
    @androidx.room.ColumnInfo(name = "baseline_min")
    val baselineMin: Double?,
    @androidx.room.ColumnInfo(name = "baseline_max")
    val baselineMax: Double?
)

/**
 * Result class cho chart domain query
 */
data class ChartDomainResult(
    @androidx.room.ColumnInfo(name = "chart_domain_y_min")
    val chartDomainYMin: Double?,
    @androidx.room.ColumnInfo(name = "chart_domain_y_max")
    val chartDomainYMax: Double?
)
