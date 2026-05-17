package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Entity cho analytics_downsample_state table
 * Theo dõi trạng thái downsampling để xử lý incremental
 */
@Entity(
    tableName = "analytics_downsample_state",
    primaryKeys = ["metric_key", "period_type"]
)
data class AnalyticsDownsampleStateEntity(
    @ColumnInfo(name = "metric_key")
    val metricKey: String,

    @ColumnInfo(name = "period_type")
    val periodType: String, // 'HOUR' or 'DAY'

    @ColumnInfo(name = "last_processed_ts")
    val lastProcessedTs: Long = 0,

    @ColumnInfo(name = "processed_count")
    val processedCount: Int = 0,

    @ColumnInfo(name = "status")
    val status: String = "idle", // 'idle', 'running', 'error'

    @ColumnInfo(name = "updated_at")
    val updatedAt: Long = System.currentTimeMillis()
)
