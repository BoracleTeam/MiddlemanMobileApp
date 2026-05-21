package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Sync Envelope Entity - Nhật ký giao hàng (lưu trạng thái của mỗi lần gửi Batch)
 * Lưu lại ID của phiên gửi để quản lý Retry
 */
@Entity(
    tableName = "sync_envelopes",
    indices = [
        Index(value = ["idempotency_key"], unique = true),
        Index(value = ["status"]),
        Index(value = ["sent_at"])
    ]
)
data class SyncEnvelopeEntity(
    @PrimaryKey
    @ColumnInfo(name = "envelope_id")
    val envelopeId: String,  // UUID cho envelope

    @ColumnInfo(name = "idempotency_key")
    val idempotencyKey: String,  // Key để tránh gửi trùng

    @ColumnInfo(name = "status")
    val status: String,  // SENDING, SUCCESS, FAILED

    @ColumnInfo(name = "sent_at")
    val sentAt: Long? = null,  // Thời gian gửi thành công

    @ColumnInfo(name = "retry_count")
    val retryCount: Int = 0,

    @ColumnInfo(name = "last_error")
    val lastError: String? = null,

    @ColumnInfo(name = "observation_count")
    val observationCount: Int = 0,  // Số observations trong envelope này

    @ColumnInfo(name = "created_at")
    val createdAt: Long = System.currentTimeMillis()
)
