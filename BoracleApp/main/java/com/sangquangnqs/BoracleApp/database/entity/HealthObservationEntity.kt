package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Health Observation Entity - Dữ liệu sạch (Trái tim của App)
 * Bảng này liên kết với devices, raw_packets, sync_envelopes
 * Lưu trữ 30 ngày gần nhất, dữ liệu cũ được query từ server
 */
@Entity(
    tableName = "health_observations",
    foreignKeys = [
        ForeignKey(
            entity = DeviceEntity::class,
            parentColumns = ["device_id"],
            childColumns = ["device_id"],
            onDelete = ForeignKey.CASCADE
        ),
        ForeignKey(
            entity = RawPacketEntity::class,
            parentColumns = ["raw_packet_id"],
            childColumns = ["raw_ref"],
            onDelete = ForeignKey.SET_NULL
        ),
        ForeignKey(
            entity = SyncEnvelopeEntity::class,
            parentColumns = ["envelope_id"],
            childColumns = ["envelope_id"],
            onDelete = ForeignKey.SET_NULL
        )
    ],
    indices = [
        Index(value = ["device_id"]),
        Index(value = ["envelope_id"]),
        Index(value = ["raw_ref"]),
        Index(value = ["sync_status"]),
        Index(value = ["captured_at"]),
        Index(value = ["metric_key"]),
        Index(value = ["captured_at", "metric_key"]),
        Index(value = ["device_id", "metric_key", "captured_at"])
    ]
)
data class HealthObservationEntity(
    @PrimaryKey
    @ColumnInfo(name = "observation_id")
    val observationId: String,  // UUID cho observation

    @ColumnInfo(name = "device_id")
    val deviceId: String,  // Foreign Key -> Bảng devices

    @ColumnInfo(name = "raw_ref")
    val rawRef: String? = null,  // Foreign Key -> Bảng raw_packets (nullable vì device ảo không có raw)

    @ColumnInfo(name = "envelope_id")
    val envelopeId: String? = null,  // Foreign Key -> Bảng sync_envelopes (nullable vì chưa gửi)

    @ColumnInfo(name = "metric_key")
    val metricKey: String,  // VD: "heart_rate", "blood_pressure_systolic"

    @ColumnInfo(name = "value_type")
    val valueType: String,  // VD: "Double", "Integer", "String", "Object"

    @ColumnInfo(name = "value")
    val value: String,  // Giá trị dạng String để lưu generic

    @ColumnInfo(name = "unit")
    val unit: String? = null,  // VD: "bpm", "mmHg", "kg"

    @ColumnInfo(name = "captured_at")
    val capturedAt: Long,  // Thời gian capture (milliseconds)

    @ColumnInfo(name = "sync_status")
    val syncStatus: Int = 0,  // 0 = Chờ gửi, 1 = Đã gửi

    @ColumnInfo(name = "created_at")
    val createdAt: Long = System.currentTimeMillis()
)
