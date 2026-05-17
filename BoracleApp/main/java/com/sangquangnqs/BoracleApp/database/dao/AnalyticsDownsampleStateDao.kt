package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.*
import com.sangquangnqs.BoracleApp.database.entity.AnalyticsDownsampleStateEntity

/**
 * Data Access Object cho AnalyticsDownsampleState operations
 * Theo dõi trạng thái downsampling
 */
@Dao
interface AnalyticsDownsampleStateDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(state: AnalyticsDownsampleStateEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(state: AnalyticsDownsampleStateEntity): Long

    @Query("""
        SELECT * FROM analytics_downsample_state
        WHERE metric_key = :metricKey
        AND period_type = :periodType
    """)
    suspend fun getState(metricKey: String, periodType: String): AnalyticsDownsampleStateEntity?

    @Query("SELECT * FROM analytics_downsample_state")
    suspend fun getAll(): List<AnalyticsDownsampleStateEntity>

    @Query("DELETE FROM analytics_downsample_state")
    suspend fun deleteAll()
}
