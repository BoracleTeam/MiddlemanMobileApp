package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import com.sangquangnqs.BoracleApp.database.entity.DeviceEntity

/**
 * Data Access Object cho Device operations
 * DeviceId là Primary Key - VD: MAC address hoặc device ảo như "HEALTH_CONNECT"
 */
@Dao
interface DeviceDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(device: DeviceEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(device: DeviceEntity): Long

    @Update
    suspend fun update(device: DeviceEntity)

    @Query("SELECT * FROM devices WHERE device_id = :deviceId")
    suspend fun getByDeviceId(deviceId: String): DeviceEntity?

    @Query("SELECT * FROM devices WHERE device_id = :deviceId")
    fun getByDeviceIdSync(deviceId: String): DeviceEntity?

    @Query("SELECT * FROM devices WHERE is_enabled = 1 AND is_deleted = 0 ORDER BY last_seen DESC")
    suspend fun getAllEnabled(): List<DeviceEntity>

    @Query("SELECT * FROM devices WHERE is_deleted = 0 ORDER BY last_seen DESC")
    suspend fun getAll(): List<DeviceEntity>

    @Query("SELECT COUNT(*) FROM devices WHERE is_enabled = 1 AND is_deleted = 0")
    suspend fun getEnabledCount(): Int

    @Query("UPDATE devices SET is_enabled = 1, last_connected = :timestamp WHERE device_id = :deviceId")
    suspend fun enable(deviceId: String, timestamp: Long = System.currentTimeMillis())

    @Query("UPDATE devices SET is_enabled = 0 WHERE device_id = :deviceId")
    suspend fun disable(deviceId: String)

    @Query("UPDATE devices SET last_seen = :timestamp WHERE device_id = :deviceId")
    suspend fun updateLastSeen(deviceId: String, timestamp: Long = System.currentTimeMillis())

    @Query("UPDATE devices SET total_readings = total_readings + :count, last_seen = :timestamp WHERE device_id = :deviceId")
    suspend fun incrementReadings(deviceId: String, count: Int = 1, timestamp: Long = System.currentTimeMillis())

    @Query("UPDATE devices SET is_deleted = 1 WHERE device_id = :deviceId")
    suspend fun softDelete(deviceId: String)

    @Query("DELETE FROM devices WHERE device_id = :deviceId")
    suspend fun delete(deviceId: String)

    @Query("DELETE FROM devices")
    suspend fun deleteAll()

    @Query("""
        SELECT * FROM devices 
        WHERE device_type = :deviceType 
        AND is_deleted = 0 
        LIMIT 1
    """)
    suspend fun getByType(deviceType: String): DeviceEntity?

    @Query("""
        SELECT * FROM devices 
        WHERE device_type = :deviceType 
        AND is_deleted = 0 
        LIMIT 1
    """)
    fun getByTypeSync(deviceType: String): DeviceEntity?

    @Query("""
        SELECT * FROM devices 
        WHERE manufacturer = :manufacturer 
        AND is_deleted = 0 
        ORDER BY last_seen DESC
    """)
    suspend fun getByManufacturer(manufacturer: String): List<DeviceEntity>

    @Query("""
        SELECT * FROM devices
        WHERE mode = :mode
        AND is_deleted = 0
        AND is_enabled = 1
        ORDER BY last_seen DESC
        LIMIT 1
    """)
    fun getByModeSync(mode: String): DeviceEntity?

    @Query("SELECT * FROM devices WHERE mode = :mode AND is_deleted = 0 ORDER BY last_seen DESC")
    suspend fun getAllByMode(mode: String): List<DeviceEntity>

    @Query("SELECT * FROM devices WHERE mode = :mode AND is_deleted = 0 ORDER BY last_seen DESC")
    fun getAllByModeSync(mode: String): List<DeviceEntity>

    @Query("SELECT * FROM devices WHERE is_deleted = 0 ORDER BY last_seen DESC LIMIT :limit")
    suspend fun getRecent(limit: Int): List<DeviceEntity>

    @Query("SELECT * FROM devices WHERE device_id LIKE :prefix || '%' AND is_deleted = 0")
    suspend fun getByIdPrefix(prefix: String): List<DeviceEntity>

    @Query("SELECT * FROM devices WHERE is_deleted = 0 AND is_enabled = 1 AND mode IN (:modes) ORDER BY last_seen DESC")
    suspend fun getByModes(modes: List<String>): List<DeviceEntity>

    @Query("UPDATE devices SET last_connected = :timestamp, last_seen = :timestamp WHERE device_id = :deviceId")
    suspend fun updateLastConnected(deviceId: String, timestamp: Long)

    @Query("UPDATE devices SET is_enabled = :enabled WHERE device_id = :deviceId")
    suspend fun setEnabled(deviceId: String, enabled: Boolean): Int
}
