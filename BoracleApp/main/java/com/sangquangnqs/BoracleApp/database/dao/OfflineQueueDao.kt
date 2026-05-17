package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.*
import com.sangquangnqs.BoracleApp.database.entity.OfflineQueueEntity

/**
 * Data Access Object cho OfflineQueue operations
 */
@Dao
interface OfflineQueueDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(item: OfflineQueueEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(item: OfflineQueueEntity): Long

    @Update
    suspend fun update(item: OfflineQueueEntity)

    @Query("SELECT * FROM offline_queue WHERE status IN ('pending', 'failed') ORDER BY timestamp ASC LIMIT :limit")
    suspend fun getPending(limit: Int): List<OfflineQueueEntity>

    @Query("SELECT * FROM offline_queue WHERE id = :id")
    suspend fun getById(id: String): OfflineQueueEntity?

    @Query("UPDATE offline_queue SET status = :status, last_error = :lastError, retry_count = retry_count + 1 WHERE id = :id")
    suspend fun updateStatus(id: String, status: String, lastError: String?): Int

    @Query("DELETE FROM offline_queue WHERE id = :id")
    suspend fun delete(id: String): Int

    @Query("DELETE FROM offline_queue WHERE status = 'completed'")
    suspend fun clearCompleted(): Int

    @Query("SELECT status, COUNT(*) as cnt FROM offline_queue GROUP BY status")
    suspend fun getCountsByStatus(): List<CountResult>

    @Query("DELETE FROM offline_queue")
    suspend fun deleteAll()
}

data class CountResult(
    val status: String,
    val cnt: Int
)
