package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Entity cho sync_conflicts table
 * Lưu trữ các conflict cần resolve
 */
@Entity(tableName = "sync_conflicts")
data class SyncConflictEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String, // Conflict UUID

    @ColumnInfo(name = "local_data")
    val localData: String? = null,

    @ColumnInfo(name = "local_timestamp")
    val localTimestamp: Long? = null,

    @ColumnInfo(name = "local_version")
    val localVersion: Int? = null,

    @ColumnInfo(name = "server_data")
    val serverData: String? = null,

    @ColumnInfo(name = "server_timestamp")
    val serverTimestamp: Long? = null,

    @ColumnInfo(name = "server_version")
    val serverVersion: Int? = null,

    @ColumnInfo(name = "status")
    val status: String = "conflict", // 'conflict', 'resolved'

    @ColumnInfo(name = "policy")
    val policy: String? = null, // Resolution policy

    @ColumnInfo(name = "resolved_at")
    val resolvedAt: Long? = null,

    @ColumnInfo(name = "resolved_data")
    val resolvedData: String? = null
)
