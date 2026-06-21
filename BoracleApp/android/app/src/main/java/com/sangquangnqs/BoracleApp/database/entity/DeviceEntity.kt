package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Device Entity - Lưu trữ thông tin cố định của thiết bị BLE
 * Sử dụng cho: Polar, Apple Watch, Omron, Health Connect, Health Kit, Manual...
 * Nếu là Health Connect/Health Kit/Manual -> tạo device ảo với deviceId cố định
 */
@Entity(tableName = "devices")
data class DeviceEntity(
    @PrimaryKey
    @ColumnInfo(name = "device_id")
    val deviceId: String,  // VD: MAC address "24:AC:AC:05:2A:C2" hoặc "HEALTH_CONNECT" cho device ảo

    @ColumnInfo(name = "device_type")
    val deviceType: String,  // VD: BLE_UNKNOWN, BLE_HEART_RATE_MONITOR, HEALTH_CONNECT, HEALTH_KIT, MANUAL

    @ColumnInfo(name = "manufacturer")
    val manufacturer: String? = null,  // VD: "Polar", "Apple", "Omron"

    @ColumnInfo(name = "name")
    val name: String? = null,  // Tên hiển thị

    @ColumnInfo(name = "mode")
    val mode: String? = null,  // VD: "BLE", "HEALTH_CONNECT", "HEALTH_KIT", "MANUAL"

    @ColumnInfo(name = "is_enabled")
    val isEnabled: Boolean = true,  // Bật/tắt trong UI

    @ColumnInfo(name = "is_deleted")
    val isDeleted: Boolean = false,  // Soft delete

    @ColumnInfo(name = "last_connected")
    val lastConnected: Long? = null,

    @ColumnInfo(name = "last_seen")
    val lastSeen: Long? = null,

    @ColumnInfo(name = "total_readings")
    val totalReadings: Int = 0,

    @ColumnInfo(name = "created_at")
    val createdAt: Long = System.currentTimeMillis(),

    /**
     * Data priority cho conflict resolution — xem BrandTierConfig.
     * 0 = auto-detect từ BrandTierConfig (chưa set)
     * 1 = Medical grade BLE   (Omron clinical, Contec...)
     * 2 = Specialized BLE     (Polar, Garmin, Wahoo...)
     * 3 = Generic/unknown BLE (direct, hãng không rõ)
     * 4 = Health Connect / HealthKit
     * 5 = Manual entry
     */
    @ColumnInfo(name = "data_priority")
    val dataPriority: Int = 0
)
