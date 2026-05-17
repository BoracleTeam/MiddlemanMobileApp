package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Entity cho health_analytics table
 * Lưu trữ dữ liệu đã được downsample (hourly/daily aggregates)
 */
@Entity(tableName = "health_analytics")
data class HealthAnalyticsEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Long = 0,

    @ColumnInfo(name = "metric_key")
    val metricKey: String,

    @ColumnInfo(name = "period_type")
    val periodType: String, // 'HOUR' or 'DAY'

    @ColumnInfo(name = "period_start")
    val periodStart: Long, // Start timestamp of the period

    @ColumnInfo(name = "avg_value")
    val avgValue: Double? = null,

    @ColumnInfo(name = "min_value")
    val minValue: Double? = null,

    @ColumnInfo(name = "max_value")
    val maxValue: Double? = null,

    @ColumnInfo(name = "count")
    val count: Int = 0,

    @ColumnInfo(name = "top_source")
    val topSource: String? = null,

    @ColumnInfo(name = "confidence_score")
    val confidenceScore: Double? = null,

    @ColumnInfo(name = "quality")
    val quality: String? = null,

    @ColumnInfo(name = "source_breakdown")
    val sourceBreakdown: String? = null, // JSON object with per-source stats

    @ColumnInfo(name = "updated_at")
    val updatedAt: Long = System.currentTimeMillis()
)
