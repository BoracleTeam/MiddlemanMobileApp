package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.*
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity
import kotlinx.coroutines.flow.Flow

/**
 * ConflictResolutionDao - Simple Resolution Logic
 *
 * Rule: Mỗi metric trong mỗi bucket, chỉ giữ 1 bản ghi mới nhất → canonical
 *       Các bản ghi khác → superseded
 */
@Dao
interface ConflictResolutionDao {

    // ═══════════════════════════════════════════════════════════════════════════════
    // RESET TO PENDING
    // ═══════════════════════════════════════════════════════════════════════════════

    /**
     * Reset ALL records về pending
     * KHÔNG dùng window - đảm bảo tất cả records được reset cùng nhau
     */
    @Query("""
        UPDATE health_observations
        SET is_canonical = NULL,
            resolution_status = 'pending',
            resolution_reason = NULL
    """)
    suspend fun resetToPendingAll(): Int

    // ═══════════════════════════════════════════════════════════════════════════════
    // CRITICAL OVERRIDE - Luôn giữ các giá trị nguy hiểm
    // ═══════════════════════════════════════════════════════════════════════════════

    @Query("""
        UPDATE health_observations
        SET is_canonical = 1,
            resolution_status = 'canonical',
            resolution_reason = 'CRITICAL: HR=' || value || ' is critical'
        WHERE metric_key = 'heart_rate'
        AND CAST(value AS REAL) < :hrCriticalLow
        AND is_canonical IS NULL
    """)
    suspend fun markCriticalLowHR(hrCriticalLow: Int = 40): Int

    @Query("""
        UPDATE health_observations
        SET is_canonical = 1,
            resolution_status = 'canonical',
            resolution_reason = 'CRITICAL: HR=' || value || ' is critical'
        WHERE metric_key = 'heart_rate'
        AND CAST(value AS REAL) > :hrCriticalHigh
        AND is_canonical IS NULL
    """)
    suspend fun markCriticalHighHR(hrCriticalHigh: Int = 140): Int

    @Query("""
        UPDATE health_observations
        SET is_canonical = 1,
            resolution_status = 'canonical',
            resolution_reason = 'CRITICAL: SpO2=' || value || ' is critical'
        WHERE metric_key IN ('spo2', 'oxygen_saturation')
        AND CAST(value AS REAL) < :spo2Critical
        AND is_canonical IS NULL
    """)
    suspend fun markCriticalSpO2(spo2Critical: Int = 90): Int

    // ═══════════════════════════════════════════════════════════════════════════════
    // RESOLUTION: Mỗi metric/bucket, chỉ giữ bản ghi MỚI NHẤT
    // ═══════════════════════════════════════════════════════════════════════════════

    /**
     * Simple rule: Mỗi (metric_key, bucket) chỉ 1 record mới nhất → canonical
     * Dùng NOT EXISTS để tìm record mới nhất trong mỗi bucket
     * KHÔNG dùng window - so sánh trực tiếp tất cả records trong cùng bucket
     */
    @Query("""
        UPDATE health_observations
        SET is_canonical = 1,
            resolution_status = 'canonical',
            resolution_reason = 'LATEST_IN_BUCKET: Newest per metric per bucket'
        WHERE is_canonical IS NULL
        AND resolution_status = 'pending'
        AND NOT EXISTS (
            SELECT 1 FROM health_observations h2
            WHERE h2.metric_key = health_observations.metric_key
            AND h2.is_canonical IS NULL
            AND h2.resolution_status = 'pending'
            AND (h2.captured_at / :timeBucket) = (health_observations.captured_at / :timeBucket)
            AND h2.captured_at > health_observations.captured_at
        )
    """)
    suspend fun resolveToLatest(timeBucket: Long = 60_000): Int

    // ═══════════════════════════════════════════════════════════════════════════════
    // MARK SUPERSEDED
    // ═══════════════════════════════════════════════════════════════════════════════

    /**
     * Mark all remaining non-canonical records as superseded
     * KHÔNG dùng window - tất cả records còn lại đều superseded
     */
    @Query("""
        UPDATE health_observations
        SET is_canonical = 0,
            resolution_status = 'superseded',
            resolution_reason = 'SUPERSEDED: Older than latest in bucket'
        WHERE is_canonical IS NULL
        AND resolution_status = 'pending'
    """)
    suspend fun markSuperseded(): Int

    // ═══════════════════════════════════════════════════════════════════════════════
    // FULL PIPELINE
    // ═══════════════════════════════════════════════════════════════════════════════

    @Transaction
    suspend fun executeResolutionPipeline(windowStart: Long, windowEnd: Long): ResolutionResult {
        android.util.Log.d("ResolutionPipeline", ">>> [RESOLUTION] Window: $windowStart - $windowEnd")

        // Reset ALL records - không dùng window
        val resetCount = resetToPendingAll()
        android.util.Log.d("ResolutionPipeline", ">>> [0] Reset: $resetCount records (ALL)")

        // Critical
        val criticalHR_Low = markCriticalLowHR()
        val criticalHR_High = markCriticalHighHR()
        val criticalSpO2 = markCriticalSpO2()
        android.util.Log.d("ResolutionPipeline", ">>> [1] Critical: HR_low=$criticalHR_Low, HR_high=$criticalHR_High, SpO2=$criticalSpO2")

        // Latest per metric/bucket - KHÔNG dùng window, so sánh trực tiếp tất cả records
        val canonical = resolveToLatest()
        android.util.Log.d("ResolutionPipeline", ">>> [2] Canonical (latest): $canonical")

        // Mark others as superseded - KHÔNG dùng window, tất cả còn lại đều superseded
        val superseded = markSuperseded()
        android.util.Log.d("ResolutionPipeline", ">>> [3] Superseded: $superseded")

        val totalCanonical = criticalHR_Low + criticalHR_High + criticalSpO2 + canonical

        android.util.Log.d("ResolutionPipeline", ">>> [DONE] Total canonical: $totalCanonical, superseded: $superseded")

        return ResolutionResult(
            windowStart = windowStart,
            windowEnd = windowEnd,
            criticalHR = criticalHR_Low + criticalHR_High,
            criticalSpO2 = criticalSpO2,
            canonical = canonical,
            superseded = superseded,
            totalCanonical = totalCanonical
        )
    }

    data class ResolutionResult(
        val windowStart: Long,
        val windowEnd: Long,
        val criticalHR: Int,
        val criticalSpO2: Int,
        val canonical: Int,
        val superseded: Int,
        val totalCanonical: Int
    )

    // ═══════════════════════════════════════════════════════════════════════════════
    // READ OPERATIONS
    // ═══════════════════════════════════════════════════════════════════════════════

    @Query("""
        SELECT * FROM health_observations
        WHERE is_canonical = 1
        AND captured_at >= :sinceMs
        AND captured_at < :untilMs
        ORDER BY captured_at ASC
    """)
    suspend fun getCanonicalRecords(sinceMs: Long, untilMs: Long): List<HealthObservationEntity>

    @Query("""
        SELECT * FROM health_observations
        WHERE is_canonical = 1
        AND metric_key = :metricKey
        AND captured_at >= :sinceMs
        AND captured_at < :untilMs
        ORDER BY captured_at ASC
    """)
    suspend fun getCanonicalRecordsByMetric(
        metricKey: String,
        sinceMs: Long,
        untilMs: Long
    ): List<HealthObservationEntity>

    @Query("""
        SELECT ho.* FROM health_observations ho
        INNER JOIN (
            SELECT metric_key, MAX(captured_at) as max_captured
            FROM health_observations
            WHERE is_canonical = 1
            GROUP BY metric_key
        ) latest ON ho.metric_key = latest.metric_key
        AND ho.captured_at = latest.max_captured
        WHERE ho.is_canonical = 1
    """)
    suspend fun getLatestCanonicalByMetric(): List<HealthObservationEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(observations: List<HealthObservationEntity>): List<Long>

    @Query("""
        UPDATE health_observations
        SET is_canonical = 0,
            resolution_status = 'spike_rejected',
            spike_state = :spikeState,
            resolution_reason = :reason
        WHERE observation_id IN (:observationIds)
    """)
    suspend fun markSpikeRejected(
        observationIds: List<String>,
        spikeState: String,
        reason: String
    ): Int

    // ═══════════════════════════════════════════════════════════════════════════════
    // DEBUG / STATS METHODS
    // ═══════════════════════════════════════════════════════════════════════════════

    @Query("SELECT COUNT(*) FROM health_observations WHERE resolution_status = 'pending'")
    suspend fun getPendingCount(): Int

    @Query("SELECT COUNT(*) FROM health_observations WHERE resolution_status = 'pending' AND captured_at >= :windowStart AND captured_at < :windowEnd")
    suspend fun getPendingCountInWindow(windowStart: Long, windowEnd: Long): Int

    data class ResolutionStat(
        val resolution_status: String,
        val count: Int
    )

    @Query("SELECT resolution_status, COUNT(*) as count FROM health_observations WHERE captured_at >= :windowStart AND captured_at < :windowEnd GROUP BY resolution_status")
    suspend fun getResolutionStats(windowStart: Long, windowEnd: Long): List<ResolutionStat>
}
