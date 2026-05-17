package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Entity cho local_resolved_points table
 * Lưu trữ dữ liệu đã được resolve cục bộ từ raw payloads
 * (Replicates what Spring Boot backend produces in health_metric_points)
 */
@Entity(tableName = "local_resolved_points")
data class LocalResolvedPointEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Long = 0,

    @ColumnInfo(name = "metric_key")
    val metricKey: String,

    @ColumnInfo(name = "value")
    val value: Double,

    @ColumnInfo(name = "source")
    val source: String,

    @ColumnInfo(name = "note")
    val note: String? = null,

    @ColumnInfo(name = "confidence_score")
    val confidenceScore: Double = 0.0,

    @ColumnInfo(name = "quality")
    val quality: String? = null,

    @ColumnInfo(name = "resolution_reason")
    val resolutionReason: String? = null,

    @ColumnInfo(name = "timestamp")
    val timestamp: Long,

    @ColumnInfo(name = "bucket")
    val bucket: Long,

    @ColumnInfo(name = "resolution_rank")
    val resolutionRank: Int = 1, // 1=Local, 2=Server, 3=Manual

    @ColumnInfo(name = "source_ids")
    val sourceIds: String = "[]", // JSON array of raw point IDs

    @ColumnInfo(name = "updated_at")
    val updatedAt: Long = System.currentTimeMillis(),

    @ColumnInfo(name = "created_at")
    val createdAt: Long = System.currentTimeMillis()
)
