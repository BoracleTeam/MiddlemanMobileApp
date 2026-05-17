package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Raw Packet Entity - Lưu trữ raw payload Base64 (Xóa ngay khi nhận 202)
 * Vì BE đã lưu vào Raw DB trên server rồi, không cần giữ lại rawPayload nặng nề ở dưới điện thoại
 */
@Entity(
    tableName = "raw_packets",
    indices = [
        Index(value = ["sync_status"]),
        Index(value = ["created_at"])
    ]
)
data class RawPacketEntity(
    @PrimaryKey
    @ColumnInfo(name = "raw_packet_id")
    val rawPacketId: String,  // Chính là giá trị sẽ được gán vào rawRef của health_observations

    @ColumnInfo(name = "payload")
    val payload: String,  // Chuỗi Base64 (E1oABgCBAA==)

    @ColumnInfo(name = "encoding")
    val encoding: String = "base64",  // Mặc định là "base64"

    @ColumnInfo(name = "sync_status")
    val syncStatus: Int = 0,  // 0 = Chờ gửi, 1 = Đã gửi

    @ColumnInfo(name = "created_at")
    val createdAt: Long = System.currentTimeMillis(),

    @ColumnInfo(name = "synced_at")
    val syncedAt: Long? = null
)
