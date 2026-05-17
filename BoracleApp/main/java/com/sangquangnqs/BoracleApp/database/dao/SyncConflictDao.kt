package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.*
import com.sangquangnqs.BoracleApp.database.entity.SyncConflictEntity

/**
 * Data Access Object cho SyncConflict operations
 */
@Dao
interface SyncConflictDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(conflict: SyncConflictEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(conflict: SyncConflictEntity): Long

    @Update
    suspend fun update(conflict: SyncConflictEntity)

    @Query("SELECT * FROM sync_conflicts WHERE status = 'conflict'")
    suspend fun getPending(): List<SyncConflictEntity>

    @Query("SELECT * FROM sync_conflicts WHERE id = :id")
    suspend fun getById(id: String): SyncConflictEntity?

    @Query("UPDATE sync_conflicts SET status = 'resolved', resolved_at = :resolvedAt, resolved_data = :resolvedData WHERE id = :id")
    suspend fun resolve(id: String, resolvedAt: Long, resolvedData: String): Int

    @Query("DELETE FROM sync_conflicts WHERE status = 'resolved' AND resolved_at < :cutoffTimestamp")
    suspend fun clearOldResolved(cutoffTimestamp: Long): Int

    @Query("DELETE FROM sync_conflicts")
    suspend fun deleteAll()
}
