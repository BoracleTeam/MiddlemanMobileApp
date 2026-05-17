package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Entity cho action_logs table
 * Lưu trữ nhật ký actions để debug
 */
@Entity(tableName = "action_logs")
data class ActionLogEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String, // UUID

    @ColumnInfo(name = "timestamp")
    val timestamp: Long,

    @ColumnInfo(name = "level")
    val level: String, // 'debug', 'info', 'warn', 'error', 'critical'

    @ColumnInfo(name = "category")
    val category: String, // Category name

    @ColumnInfo(name = "action")
    val action: String, // Action name

    @ColumnInfo(name = "data")
    val data: String? = null, // JSON additional data

    @ColumnInfo(name = "duration_ms")
    val durationMs: Int? = null,

    @ColumnInfo(name = "error_message")
    val errorMessage: String? = null,

    @ColumnInfo(name = "session_id")
    val sessionId: String? = null
)
