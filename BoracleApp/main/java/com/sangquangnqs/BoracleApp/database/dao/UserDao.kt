package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import com.sangquangnqs.BoracleApp.database.entity.UserEntity

/**
 * Data Access Object cho User operations
 * Bảng users - lưu trữ thông tin cá nhân, settings, preferences và subscription
 */
@Dao
interface UserDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(user: UserEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(user: UserEntity): Long

    @Update
    suspend fun update(user: UserEntity)

    @Query("SELECT * FROM users WHERE user_id = :userId")
    suspend fun getByUserId(userId: String): UserEntity?

    @Query("SELECT * FROM users WHERE user_id = :userId")
    fun getByUserIdSync(userId: String): UserEntity?

    @Query("SELECT * FROM users WHERE is_active = 1 LIMIT 1")
    suspend fun getActiveUser(): UserEntity?

    @Query("SELECT * FROM users WHERE is_active = 1 LIMIT 1")
    fun getActiveUserSync(): UserEntity?

    @Query("SELECT * FROM users LIMIT 1")
    suspend fun getFirstUser(): UserEntity?

    @Query("UPDATE users SET display_name = :displayName, updated_at = :updatedAt WHERE user_id = :userId")
    suspend fun updateDisplayName(userId: String, displayName: String, updatedAt: Long = System.currentTimeMillis())

    @Query("UPDATE users SET email = :email, updated_at = :updatedAt WHERE user_id = :userId")
    suspend fun updateEmail(userId: String, email: String, updatedAt: Long = System.currentTimeMillis())

    @Query("UPDATE users SET phone = :phone, updated_at = :updatedAt WHERE user_id = :userId")
    suspend fun updatePhone(userId: String, phone: String, updatedAt: Long = System.currentTimeMillis())

    @Query("UPDATE users SET avatar_url = :avatarUrl, updated_at = :updatedAt WHERE user_id = :userId")
    suspend fun updateAvatar(userId: String, avatarUrl: String, updatedAt: Long = System.currentTimeMillis())

    @Query("""
        UPDATE users SET
            height_cm = :heightCm,
            weight_kg = :weightKg,
            date_of_birth = :dateOfBirth,
            gender = :gender,
            updated_at = :updatedAt
        WHERE user_id = :userId
    """)
    suspend fun updateProfile(
        userId: String,
        heightCm: Double?,
        weightKg: Double?,
        dateOfBirth: String?,
        gender: String?,
        updatedAt: Long = System.currentTimeMillis()
    )

    @Query("""
        UPDATE users SET
            notifications_enabled = :enabled,
            dark_mode_enabled = :darkMode,
            auto_sync_enabled = :autoSync,
            sync_interval_minutes = :syncInterval,
            updated_at = :updatedAt
        WHERE user_id = :userId
    """)
    suspend fun updateAppSettings(
        userId: String,
        enabled: Boolean,
        darkMode: Boolean,
        autoSync: Boolean,
        syncInterval: Int,
        updatedAt: Long = System.currentTimeMillis()
    )

    @Query("""
        UPDATE users SET
            preferred_unit_system = :unitSystem,
            timezone = :timezone,
            language = :language,
            updated_at = :updatedAt
        WHERE user_id = :userId
    """)
    suspend fun updatePreferences(
        userId: String,
        unitSystem: String,
        timezone: String?,
        language: String,
        updatedAt: Long = System.currentTimeMillis()
    )

    @Query("""
        UPDATE users SET
            subscription_tier = :tier,
            subscription_expires_at = :expiresAt,
            updated_at = :updatedAt
        WHERE user_id = :userId
    """)
    suspend fun updateSubscription(
        userId: String,
        tier: String,
        expiresAt: Long?,
        updatedAt: Long = System.currentTimeMillis()
    )

    @Query("""
        UPDATE users SET
            preferred_devices = :deviceIds,
            default_chart_range = :chartRange,
            chart_granularity = :granularity,
            updated_at = :updatedAt
        WHERE user_id = :userId
    """)
    suspend fun updateChartPreferences(
        userId: String,
        deviceIds: String?,
        chartRange: String,
        granularity: String,
        updatedAt: Long = System.currentTimeMillis()
    )

    @Query("UPDATE users SET last_login = :timestamp WHERE user_id = :userId")
    suspend fun updateLastLogin(userId: String, timestamp: Long = System.currentTimeMillis())

    @Query("UPDATE users SET is_active = 0 WHERE user_id = :userId")
    suspend fun deactivate(userId: String)

    @Query("UPDATE users SET is_active = 1 WHERE user_id = :userId")
    suspend fun activate(userId: String)

    @Query("DELETE FROM users WHERE user_id = :userId")
    suspend fun delete(userId: String)

    @Query("DELETE FROM users")
    suspend fun deleteAll()

    @Query("SELECT COUNT(*) FROM users")
    suspend fun getCount(): Int

    @Query("SELECT COUNT(*) FROM users WHERE is_active = 1")
    suspend fun getActiveCount(): Int
}
