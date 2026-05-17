package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.*
import com.sangquangnqs.BoracleApp.database.entity.ActionLogEntity

/**
 * Data Access Object cho ActionLog operations
 */
@Dao
interface ActionLogDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(log: ActionLogEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(log: ActionLogEntity): Long

    @Query("SELECT * FROM action_logs ORDER BY timestamp DESC LIMIT :limit")
    suspend fun getRecent(limit: Int): List<ActionLogEntity>

    @Query("SELECT * FROM action_logs WHERE level IN ('error', 'critical') ORDER BY timestamp DESC LIMIT :limit")
    suspend fun getErrors(limit: Int): List<ActionLogEntity>

    @Query("DELETE FROM action_logs WHERE timestamp < :cutoffTimestamp")
    suspend fun deleteOlderThan(cutoffTimestamp: Long): Int

    @Query("SELECT level, COUNT(*) as cnt FROM action_logs GROUP BY level")
    suspend fun getCountsByLevel(): List<LevelCountResult>

    @Query("DELETE FROM action_logs")
    suspend fun deleteAll()
}

data class LevelCountResult(
    val level: String,
    val cnt: Int
)
