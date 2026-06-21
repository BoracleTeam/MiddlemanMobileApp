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
        Index(value = ["metric_key", "captured_at", "is_canonical"]),
        // Server sync indices
        Index(value = ["server_sync_status"]),
        Index(value = ["server_idempotency_key"])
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
     * Source priority cho resolution (Step 2) — xem BrandTierConfig
     * 1 = Medical grade BLE   (Omron clinical, Contec...)
     * 2 = Specialized BLE     (Polar, Garmin...)
     * 3 = Generic/unknown BLE (direct, hãng không rõ)
     * 4 = Health Connect / HealthKit
     * 5 = Nhập tay (Manual)
     */
    @ColumnInfo(name = "source_priority")
    val sourcePriority: Int = 4, // Default: Health Connect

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
    val resolutionStatus: String = "pending", // pending, canonical, superseded, critical_kept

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

    /**
     * Nguồn gốc app ghi data vào Health Connect / HealthKit
     * VD: "com.samsung.android.shealth", "com.garmin.android.apps.connectmobile"
     * null với BLE và Manual (deviceId đã đủ identify)
     */
    @ColumnInfo(name = "source_package")
    val sourcePackage: String? = null,

    // ═══════════════════════════════════════════════════════════════════════════
    // SERVER SYNC METADATA — Thêm cho Reconcile Flow (app-sync-refactor.md §4.1)
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Trạng thái đồng bộ canonical với server.
     * - LOCAL_PENDING : App tự resolve offline, chưa được server confirm
     * - SERVER_CONFIRMED: Server đã confirm đây là canonical winner qua /canonical/sync
     *
     * Chỉ có ý nghĩa khi is_canonical = 1. Non-canonical records giữ LOCAL_PENDING.
     */
    @ColumnInfo(name = "server_sync_status")
    val serverSyncStatus: String = "LOCAL_PENDING",

    /**
     * idempotencyKey của canonical record trên server (từ response /canonical/sync).
     * Dùng để cross-check với user_deleted_keys — nếu user đã xóa key này,
     * record này không bao giờ được resurrect bởi server re-score.
     */
    @ColumnInfo(name = "server_idempotency_key")
    val serverIdempotencyKey: String? = null,

    /**
     * Version của policy/model server đã dùng để resolve record này.
     * VD: "rule-v1", "model-v2". Dùng để biết record đã được re-score chưa.
     */
    @ColumnInfo(name = "server_resolution_version")
    val serverResolutionVersion: String? = null,

    /**
     * Timestamp lần cuối server cập nhật record này (từ field updatedAt trong response).
     * Dùng trong reconcile: nếu server.updatedAt > local.serverUpdatedAt → override.
     */
    @ColumnInfo(name = "server_updated_at")
    val serverUpdatedAt: Long? = null
)
