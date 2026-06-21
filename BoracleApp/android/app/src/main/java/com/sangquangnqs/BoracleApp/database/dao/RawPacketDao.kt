package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.sangquangnqs.BoracleApp.database.entity.RawPacketEntity

/**
 * Data Access Object cho RawPacket operations
 * Xóa ngay khi nhận 202 từ server
 */
@Dao
interface RawPacketDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(rawPacket: RawPacketEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(rawPacket: RawPacketEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(rawPackets: List<RawPacketEntity>): List<Long>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertAllSync(rawPackets: List<RawPacketEntity>): List<Long>

    @Query("SELECT * FROM raw_packets WHERE raw_packet_id = :rawPacketId")
    suspend fun getById(rawPacketId: String): RawPacketEntity?

    @Query("SELECT * FROM raw_packets WHERE raw_packet_id IN (:ids)")
    suspend fun getByIds(ids: List<String>): List<RawPacketEntity>

    @Query("SELECT * FROM raw_packets WHERE raw_packet_id = :rawPacketId")
    fun getByIdSync(rawPacketId: String): RawPacketEntity?

    @Query("SELECT * FROM raw_packets WHERE sync_status = 0 ORDER BY created_at ASC LIMIT :limit")
    suspend fun getUnsynced(limit: Int = 100): List<RawPacketEntity>

    @Query("SELECT COUNT(*) FROM raw_packets WHERE sync_status = 0")
    suspend fun getUnsyncedCount(): Int

    @Query("UPDATE raw_packets SET sync_status = 1, synced_at = :syncedAt WHERE raw_packet_id IN (:ids)")
    suspend fun markSynced(ids: List<String>, syncedAt: Long = System.currentTimeMillis())

    @Query("UPDATE raw_packets SET sync_status = 1, synced_at = :syncedAt WHERE raw_packet_id = :id")
    suspend fun markSynced(id: String, syncedAt: Long = System.currentTimeMillis())

    @Query("DELETE FROM raw_packets WHERE raw_packet_id = :rawPacketId")
    suspend fun delete(rawPacketId: String)

    @Query("DELETE FROM raw_packets WHERE sync_status = 1 AND synced_at < :beforeTime")
    suspend fun deleteSyncedBefore(beforeTime: Long)

    @Query("DELETE FROM raw_packets")
    suspend fun deleteAll()

    @Query("SELECT COUNT(*) FROM raw_packets")
    suspend fun getCount(): Int
}
