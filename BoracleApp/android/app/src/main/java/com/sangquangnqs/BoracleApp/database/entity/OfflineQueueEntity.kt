package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Entity cho offline_queue table
 * Lưu trữ các operations cần sync khi online
 */
@Entity(tableName = "offline_queue")
data class OfflineQueueEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String, // UUID

    @ColumnInfo(name = "type")
    val type: String, // Action type

    @ColumnInfo(name = "data")
    val data: String, // JSON payload

    @ColumnInfo(name = "timestamp")
    val timestamp: Long,

    @ColumnInfo(name = "retry_count")
    val retryCount: Int = 0,

    @ColumnInfo(name = "max_retries")
    val maxRetries: Int = 3,

    @ColumnInfo(name = "status")
    val status: String = "pending", // 'pending', 'in_progress', 'completed', 'failed'

    @ColumnInfo(name = "last_error")
    val lastError: String? = null,

    @ColumnInfo(name = "created_at")
    val createdAt: String // ISO timestamp
)
