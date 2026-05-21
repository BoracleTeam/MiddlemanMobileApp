package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Extended Health Observation Entity với Resolution Metadata
 *
 * Trạng thái is_canonical:
 * - NULL: Chưa được resolve (pending)
 * - 0: Lost resolution (thua trong cuộc chiến)
 * - 1: Won resolution (bản ghi chiến thắng - canonical)
 *
 * Trạng thái resolution_status:
 * - 'pending': Chờ resolve trong batch tiếp theo
 * - 'canonical': Đã được chọn làm đại diện
 * - 'superseded': Thua cuộc, đã bị thay thế
 * - 'spike_rejected': Bị loại bởi spike filter
 * - 'critical_kept': Giữ lại vì giá trị nguy hiểm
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
        Index(value = ["device_id", "metric_key", "captured_at"]),
        // Resolution-related indices
        Index(value = ["is_canonical"]),
        Index(value = ["resolution_status"]),
        Index(value = ["captured_at", "is_canonical"]),
        Index(value = ["metric_key", "captured_at", "is_canonical"])
    ]
)
data class HealthObservationEntity(
    @PrimaryKey
    @ColumnInfo(name = "observation_id")
    val observationId: String,

    @ColumnInfo(name = "device_id")
    val deviceId: String,

    @ColumnInfo(name = "raw_ref")
    val rawRef: String? = null,

    @ColumnInfo(name = "envelope_id")
    val envelopeId: String? = null,

    @ColumnInfo(name = "metric_key")
    val metricKey: String,

    @ColumnInfo(name = "value_type")
    val valueType: String,

    @ColumnInfo(name = "value")
    val value: String,

    @ColumnInfo(name = "unit")
    val unit: String? = null,

    @ColumnInfo(name = "captured_at")
    val capturedAt: Long,

    @ColumnInfo(name = "sync_status")
    val syncStatus: Int = 0,

    @ColumnInfo(name = "created_at")
    val createdAt: Long = System.currentTimeMillis(),

    // ═══════════════════════════════════════════════════════════════════════════
    // RESOLUTION METADATA - Thêm mới cho Local Resolution Engine
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Source priority cho resolution (Step 2)
     * 1 = Thiết bị y tế (Medical Grade)
     * 2 = BLE chuyên dụng (Polar, Garmin, etc.)
     * 3 = Health Connect / HealthKit
     * 4 = Nhập tay (Manual)
     */
    @ColumnInfo(name = "source_priority")
    val sourcePriority: Int = 3, // Default: Health Connect

    /**
     * Confidence score từ 0.0 - 1.0 (Step 3)
     * Tính dựa trên:
     * - Device quality (source_priority)
     * - Signal quality (RSSI cho BLE)
     * - Data consistency
     */
    @ColumnInfo(name = "confidence_score")
    val confidenceScore: Double = 0.5,

    /**
     * Is this the canonical (winning) record for this time point?
     * NULL = pending, 0 = lost, 1 = won
     */
    @ColumnInfo(name = "is_canonical")
    val isCanonical: Int? = null,

    /**
     * Resolution status
     */
    @ColumnInfo(name = "resolution_status")
    val resolutionStatus: String = "pending", // pending, canonical, superseded, spike_rejected, critical_kept

    /**
     * Resolution reason - ghi lại lý do resolution
     */
    @ColumnInfo(name = "resolution_reason")
    val resolutionReason: String? = null,

    /**
     * Batch window ID - để group các records trong cùng 1 cửa sổ resolution
     */
    @ColumnInfo(name = "resolution_batch_id")
    val resolutionBatchId: String? = null,

    /**
     * Spike state - trạng thái spike filter
     */
    @ColumnInfo(name = "spike_state")
    val spikeState: String? = null // null, 'baseline', 'spike', 'confirmed'
)
