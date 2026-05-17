package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import com.sangquangnqs.BoracleApp.database.entity.SyncEnvelopeEntity

/**
 * Data Access Object cho SyncEnvelope operations
 * Lưu trạng thái của mỗi lần gửi Batch để quản lý Retry
 */
@Dao
interface SyncEnvelopeDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(envelope: SyncEnvelopeEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(envelope: SyncEnvelopeEntity): Long

    @Update
    suspend fun update(envelope: SyncEnvelopeEntity)

    @Query("SELECT * FROM sync_envelopes WHERE envelope_id = :envelopeId")
    suspend fun getById(envelopeId: String): SyncEnvelopeEntity?

    @Query("SELECT * FROM sync_envelopes WHERE envelope_id = :envelopeId")
    fun getByIdSync(envelopeId: String): SyncEnvelopeEntity?

    @Query("SELECT * FROM sync_envelopes WHERE idempotency_key = :key")
    suspend fun getByIdempotencyKey(key: String): SyncEnvelopeEntity?

    @Query("SELECT * FROM sync_envelopes WHERE status = :status ORDER BY created_at DESC")
    suspend fun getByStatus(status: String): List<SyncEnvelopeEntity>

    @Query("SELECT * FROM sync_envelopes WHERE status = 'FAILED' ORDER BY created_at DESC LIMIT :limit")
    suspend fun getFailedEnvelopes(limit: Int = 10): List<SyncEnvelopeEntity>

    @Query("SELECT * FROM sync_envelopes ORDER BY created_at DESC LIMIT :limit")
    suspend fun getRecent(limit: Int = 20): List<SyncEnvelopeEntity>

    @Query("UPDATE sync_envelopes SET status = :status, sent_at = :sentAt WHERE envelope_id = :envelopeId")
    suspend fun updateStatus(envelopeId: String, status: String, sentAt: Long? = null)

    @Query("UPDATE sync_envelopes SET status = 'FAILED', retry_count = retry_count + 1, last_error = :error WHERE envelope_id = :envelopeId")
    suspend fun markFailed(envelopeId: String, error: String?)

    @Query("DELETE FROM sync_envelopes WHERE envelope_id = :envelopeId")
    suspend fun delete(envelopeId: String)

    @Query("DELETE FROM sync_envelopes WHERE status = 'SUCCESS' AND sent_at < :beforeTime")
    suspend fun deleteOldSynced(beforeTime: Long)

    @Query("DELETE FROM sync_envelopes")
    suspend fun deleteAll()

    @Query("SELECT COUNT(*) FROM sync_envelopes WHERE status = 'FAILED'")
    suspend fun getFailedCount(): Int
}
