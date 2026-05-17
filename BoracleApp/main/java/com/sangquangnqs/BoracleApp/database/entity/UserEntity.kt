package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * User Entity - Lưu trữ thông tin người dùng
 * Bảng này lưu trữ thông tin cá nhân, settings, preferences và subscription
 */
@Entity(
    tableName = "users",
    indices = [
        Index(value = ["user_id"], unique = true),
        Index(value = ["email"])
    ]
)
data class UserEntity(
    @PrimaryKey
    @ColumnInfo(name = "user_id")
    val userId: String,

    // Basic Info
    @ColumnInfo(name = "display_name")
    val displayName: String? = null,

    @ColumnInfo(name = "email")
    val email: String? = null,

    @ColumnInfo(name = "phone")
    val phone: String? = null,

    @ColumnInfo(name = "avatar_url")
    val avatarUrl: String? = null,

    // Profile
    @ColumnInfo(name = "date_of_birth")
    val dateOfBirth: String? = null,

    @ColumnInfo(name = "gender")
    val gender: String? = null,

    @ColumnInfo(name = "height_cm")
    val heightCm: Double? = null,

    @ColumnInfo(name = "weight_kg")
    val weightKg: Double? = null,

    // Preferences
    @ColumnInfo(name = "preferred_unit_system")
    val preferredUnitSystem: String = "metric", // "metric" or "imperial"

    @ColumnInfo(name = "timezone")
    val timezone: String? = null,

    @ColumnInfo(name = "language")
    val language: String = "en",

    // App Settings
    @ColumnInfo(name = "notifications_enabled")
    val notificationsEnabled: Boolean = true,

    @ColumnInfo(name = "dark_mode_enabled")
    val darkModeEnabled: Boolean = false,

    @ColumnInfo(name = "auto_sync_enabled")
    val autoSyncEnabled: Boolean = true,

    @ColumnInfo(name = "sync_interval_minutes")
    val syncIntervalMinutes: Int = 30,

    // Subscription
    @ColumnInfo(name = "subscription_tier")
    val subscriptionTier: String = "free", // "free", "premium", "pro"

    @ColumnInfo(name = "subscription_expires_at")
    val subscriptionExpiresAt: Long? = null,

    // Device preferences
    @ColumnInfo(name = "preferred_devices")
    val preferredDevices: String? = null, // JSON array of device IDs

    @ColumnInfo(name = "default_chart_range")
    val defaultChartRange: String = "week", // "day", "week", "month", "year"

    @ColumnInfo(name = "chart_granularity")
    val chartGranularity: String = "hourly", // "minute", "hourly", "daily"

    // Meta
    @ColumnInfo(name = "is_active")
    val isActive: Boolean = true,

    @ColumnInfo(name = "last_login")
    val lastLogin: Long? = null,

    @ColumnInfo(name = "created_at")
    val createdAt: Long = System.currentTimeMillis(),

    @ColumnInfo(name = "updated_at")
    val updatedAt: Long = System.currentTimeMillis()
)
