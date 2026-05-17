package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Daily Summary Entity - Tóm tắt theo ngày (Cực kỳ nhẹ - 1 năm chỉ có 365 dòng cho mỗi loại chỉ số)
 * Khi User xem biểu đồ "Tháng này" hoặc "Năm nay", React Native chỉ query thẳng vào bảng này
 */
@Entity(
    tableName = "daily_summaries",
    primaryKeys = ["date", "metric_key"],
    foreignKeys = [
        ForeignKey(
            entity = DeviceEntity::class,
            parentColumns = ["device_id"],
            childColumns = ["device_id"],
            onDelete = ForeignKey.CASCADE
        )
    ],
    indices = [
        Index(value = ["date"]),
        Index(value = ["metric_key"]),
        Index(value = ["device_id"]),
        Index(value = ["date", "metric_key"])
    ]
)
data class DailySummaryEntity(
    @ColumnInfo(name = "date")
    val date: String,  // Primary Key 1 - VD: "2026-05-15"

    @ColumnInfo(name = "metric_key")
    val metricKey: String,  // Primary Key 2 - VD: "heart_rate"

    @ColumnInfo(name = "device_id")
    val deviceId: String,  // Foreign Key -> Bảng devices

    @ColumnInfo(name = "avg_value")
    val avgValue: Double? = null,  // Trung bình ngày

    @ColumnInfo(name = "max_value")
    val maxValue: Double? = null,  // Cao nhất

    @ColumnInfo(name = "min_value")
    val minValue: Double? = null,  // Thấp nhất

    @ColumnInfo(name = "record_count")
    val recordCount: Int = 0,  // Tổng số bản ghi trong ngày đó

    @ColumnInfo(name = "updated_at")
    val updatedAt: Long = System.currentTimeMillis()
)
