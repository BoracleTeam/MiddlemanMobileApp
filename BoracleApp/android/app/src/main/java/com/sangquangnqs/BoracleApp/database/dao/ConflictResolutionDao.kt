package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.*
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity
import kotlinx.coroutines.flow.Flow

/**
 * ConflictResolutionDao — 4-step resolution pipeline
 *
 * Mỗi (metric_key, time_bucket) chỉ có đúng 1 canonical record.
 * Thứ tự ưu tiên:
 *   Step 1 — Critical + quality gate  : giá trị nguy hiểm có confidence >= 0.5 thắng
 *   Step 2 — Source priority gated    : source tốt nhất (số nhỏ hơn) có confidence >= 0.5 thắng
 *   Step 3 — Best quality fallback    : khi mọi record đều quality < 0.5, chọn confidence cao nhất
 *   Step 4 — Latest wins              : safety net cuối cùng nếu các bước trên không resolve
 *
 * Quality gate mặc định: 0.5
 * Time bucket mặc định : 60_000ms (60 giây)
 */
@Dao
interface ConflictResolutionDao {

    companion object {
        const val DEFAULT_TIME_BUCKET = 60_000L
    }

    // ═══════════════════════════════════════════════════════════════════════════════
    // RESET
    // ═══════════════════════════════════════════════════════════════════════════════

    @Query("""
        UPDATE health_observations
        SET is_canonical = NULL,
            resolution_status = 'pending',
            resolution_reason = NULL
    """)
    suspend fun resetToPendingAll(): Int

    /**
     * Reset chỉ các buckets bị ảnh hưởng bởi window mới insert.
     * (captured_at / timeBucket) xác định bucket — reset toàn bộ bucket chứa windowStart đến windowEnd.
     * Bỏ qua user_deleted.
     */
    @Query("""
        UPDATE health_observations
        SET is_canonical = NULL,
            resolution_status = 'pending',
            resolution_reason = NULL
        WHERE resolution_status NOT IN ('user_deleted')
          AND (captured_at / :timeBucket) >= (:windowStart / :timeBucket)
          AND (captured_at / :timeBucket) <= (:windowEnd / :timeBucket)
    """)
    suspend fun resetAffectedBucketsToPending(
        windowStart: Long,
        windowEnd: Long,
        timeBucket: Long
    ): Int

    /**
     * Reset chỉ records trong 1 time bucket cụ thể về pending.
     * Bỏ qua user_deleted — những records này không được promote.
     * Dùng sau khi user xóa 1 record để re-resolve bucket đó.
     */
    @Query("""
        UPDATE health_observations
        SET is_canonical = NULL,
            resolution_status = 'pending',
            resolution_reason = NULL
        WHERE metric_key = :metricKey
          AND captured_at >= :bucketStart
          AND captured_at < :bucketEnd
          AND resolution_status NOT IN ('user_deleted')
    """)
    suspend fun resetBucketToPending(
        metricKey: String,
        bucketStart: Long,
        bucketEnd: Long
    ): Int

    // ═══════════════════════════════════════════════════════════════════════════════
    // STEP 1 — Critical + quality gate
    //
    // Trong cùng 1 (metric_key, bucket):
    //   - Chỉ xét record có giá trị nguy hiểm (HR ngoài 40–140, SpO2 < 90)
    //   - Chỉ xét record có confidence_score >= qualityGate (0.5)
    //   - Record có confidence cao nhất thắng; tie-break: mới nhất
    //
    // Lý do cần quality gate ở bước critical:
    //   Thiết bị lạ sensor không tiếp xúc có thể báo HR=150 là artifact.
    //   confidence=0.3 → không qua gate → không canonical ở bước này.
    // ═══════════════════════════════════════════════════════════════════════════════

    @Query("""
        UPDATE health_observations
        SET is_canonical = 1,
            resolution_status = 'canonical',
            resolution_reason = 'STEP1_CRITICAL: critical value, best quality in bucket'
        WHERE is_canonical IS NULL
          AND resolution_status = 'pending'
          AND confidence_score >= :qualityGate
          AND (
              (UPPER(metric_key) = 'HEART_RATE'
                  AND (CAST(value AS REAL) < :hrLow OR CAST(value AS REAL) > :hrHigh))
              OR (UPPER(metric_key) IN ('SPO2', 'OXYGEN_SATURATION')
                  AND CAST(value AS REAL) < :spo2Low)
          )
          AND NOT EXISTS (
              SELECT 1 FROM health_observations h2
              WHERE UPPER(h2.metric_key) = UPPER(health_observations.metric_key)
                AND (h2.captured_at / :timeBucket) = (health_observations.captured_at / :timeBucket)
                AND h2.is_canonical IS NULL
                AND h2.resolution_status = 'pending'
                AND h2.confidence_score >= :qualityGate
                AND (
                    (UPPER(h2.metric_key) = 'HEART_RATE'
                        AND (CAST(h2.value AS REAL) < :hrLow OR CAST(h2.value AS REAL) > :hrHigh))
                    OR (UPPER(h2.metric_key) IN ('SPO2', 'OXYGEN_SATURATION')
                        AND CAST(h2.value AS REAL) < :spo2Low)
                )
                AND (
                    h2.confidence_score > health_observations.confidence_score
                    OR (h2.confidence_score = health_observations.confidence_score
                        AND h2.captured_at > health_observations.captured_at)
                )
          )
    """)
    suspend fun markCriticalWithQuality(
        timeBucket: Long = 60_000L,
        hrLow: Int = 40,
        hrHigh: Int = 140,
        spo2Low: Int = 90,
        qualityGate: Double = 0.5
    ): Int

    // ═══════════════════════════════════════════════════════════════════════════════
    // STEP 2 — Loại kẻ thua theo source priority (funnel, không chọn winner)
    //
    // Mark SUPERSEDED bất kỳ record nào bị đánh bại bởi record khác có:
    //   - source_priority tốt hơn (số nhỏ hơn)
    //   - confidence_score >= qualityGate (để tránh thiết bị kém chất lượng loại thiết bị tốt)
    //
    // Sau bước này: chỉ còn các record ở mức source_priority tốt nhất (hoặc
    // những record mà tất cả đối thủ priority tốt hơn đều dưới qualityGate).
    // ═══════════════════════════════════════════════════════════════════════════════

    @Query("""
        UPDATE health_observations
        SET is_canonical = 0,
            resolution_status = 'superseded',
            resolution_reason = 'STEP2_PRIORITY: beaten by better source priority'
        WHERE is_canonical IS NULL
          AND resolution_status = 'pending'
          AND NOT EXISTS (
              SELECT 1 FROM health_observations canon
              WHERE UPPER(canon.metric_key) = UPPER(health_observations.metric_key)
                AND (canon.captured_at / :timeBucket) = (health_observations.captured_at / :timeBucket)
                AND canon.is_canonical = 1
          )
          AND EXISTS (
              SELECT 1 FROM health_observations h2
              WHERE UPPER(h2.metric_key) = UPPER(health_observations.metric_key)
                AND (h2.captured_at / :timeBucket) = (health_observations.captured_at / :timeBucket)
                AND h2.is_canonical IS NULL
                AND h2.resolution_status = 'pending'
                AND h2.confidence_score >= :qualityGate
                AND h2.source_priority < health_observations.source_priority
          )
    """)
    suspend fun eliminateBySourcePriority(
        timeBucket: Long = 60_000L,
        qualityGate: Double = 0.5
    ): Int

    // ═══════════════════════════════════════════════════════════════════════════════
    // STEP 3 — Loại kẻ thua theo confidence (funnel, không chọn winner)
    //
    // Trong số record còn pending sau Step 2, mark SUPERSEDED bất kỳ record nào
    // có confidence thấp hơn record khác trong cùng bucket.
    //
    // Sau bước này: chỉ còn các record có confidence cao nhất trong bucket.
    // Nếu tất cả cùng confidence → không ai bị loại → tiếp tục sang Step 4.
    // ═══════════════════════════════════════════════════════════════════════════════

    @Query("""
        UPDATE health_observations
        SET is_canonical = 0,
            resolution_status = 'superseded',
            resolution_reason = 'STEP3_QUALITY: beaten by higher confidence'
        WHERE is_canonical IS NULL
          AND resolution_status = 'pending'
          AND NOT EXISTS (
              SELECT 1 FROM health_observations canon
              WHERE UPPER(canon.metric_key) = UPPER(health_observations.metric_key)
                AND (canon.captured_at / :timeBucket) = (health_observations.captured_at / :timeBucket)
                AND canon.is_canonical = 1
          )
          AND EXISTS (
              SELECT 1 FROM health_observations h2
              WHERE UPPER(h2.metric_key) = UPPER(health_observations.metric_key)
                AND (h2.captured_at / :timeBucket) = (health_observations.captured_at / :timeBucket)
                AND h2.is_canonical IS NULL
                AND h2.resolution_status = 'pending'
                AND h2.confidence_score > health_observations.confidence_score
          )
    """)
    suspend fun eliminateByConfidence(timeBucket: Long = 60_000L): Int

    // ═══════════════════════════════════════════════════════════════════════════════
    // STEP 4 — Latest wins
    //
    // Chọn canonical cho các bucket vẫn còn nhiều record pending sau Steps 1-3.
    // Record mới nhất (captured_at lớn nhất) thắng.
    // Tie-break bằng observation_id (lexicographic) để tránh dual-canonical
    // khi 2 record có cùng timestamp chính xác đến millisecond.
    // ═══════════════════════════════════════════════════════════════════════════════

    @Query("""
        UPDATE health_observations
        SET is_canonical = 1,
            resolution_status = 'canonical',
            resolution_reason = 'STEP4_LATEST: newest in bucket'
        WHERE is_canonical IS NULL
          AND resolution_status = 'pending'
          AND NOT EXISTS (
              SELECT 1 FROM health_observations h2
              WHERE UPPER(h2.metric_key) = UPPER(health_observations.metric_key)
                AND (h2.captured_at / :timeBucket) = (health_observations.captured_at / :timeBucket)
                AND h2.is_canonical IS NULL
                AND h2.resolution_status = 'pending'
                AND (
                    h2.captured_at > health_observations.captured_at
                    OR (h2.captured_at = health_observations.captured_at
                        AND h2.observation_id > health_observations.observation_id)
                )
          )
    """)
    suspend fun resolveToLatest(timeBucket: Long = 60_000L): Int

    // ═══════════════════════════════════════════════════════════════════════════════
    // CLEANUP
    // ═══════════════════════════════════════════════════════════════════════════════

    @Query("""
        UPDATE health_observations
        SET is_canonical = 0,
            resolution_status = 'superseded',
            resolution_reason = 'SUPERSEDED: lost in resolution pipeline'
        WHERE is_canonical IS NULL
          AND resolution_status = 'pending'
    """)
    suspend fun markSuperseded(): Int

    // ═══════════════════════════════════════════════════════════════════════════════
    // FULL PIPELINE
    // ═══════════════════════════════════════════════════════════════════════════════

    @Transaction
    suspend fun executeResolutionPipeline(
        windowStart: Long,
        windowEnd: Long,
        timeBucket: Long = 60_000L,
        qualityGate: Double = 0.5,
        hrLow: Int = 40,
        hrHigh: Int = 140,
        spo2Low: Int = 90
    ): ResolutionResult {
        android.util.Log.d("ResolutionPipeline", ">>> START window=$windowStart-$windowEnd bucket=${timeBucket}ms qualityGate=$qualityGate")

        val reset = resetAffectedBucketsToPending(windowStart, windowEnd, timeBucket)
        android.util.Log.d("ResolutionPipeline", ">>> [0] Reset affected buckets: $reset records")

        // Step 1: critical value + quality gate → mark canonical immediately
        val step1 = markCriticalWithQuality(timeBucket, hrLow, hrHigh, spo2Low, qualityGate)
        android.util.Log.d("ResolutionPipeline", ">>> [1] Critical+quality canonical: $step1")

        // Step 2: eliminate losers by source priority (funnel — does NOT pick winner)
        val step2 = eliminateBySourcePriority(timeBucket, qualityGate)
        android.util.Log.d("ResolutionPipeline", ">>> [2] Eliminated by source priority: $step2")

        // Step 3: eliminate losers by confidence among survivors (funnel — does NOT pick winner)
        val step3 = eliminateByConfidence(timeBucket)
        android.util.Log.d("ResolutionPipeline", ">>> [3] Eliminated by confidence: $step3")

        // Step 4: pick newest pending per bucket as canonical
        val step4 = resolveToLatest(timeBucket)
        android.util.Log.d("ResolutionPipeline", ">>> [4] Latest wins canonical: $step4")

        val superseded = markSuperseded()
        android.util.Log.d("ResolutionPipeline", ">>> [DONE] superseded=$superseded total_canonical=${step1+step4}")

        return ResolutionResult(
            windowStart = windowStart,
            windowEnd = windowEnd,
            criticalQuality = step1,
            sourcePriority = step2,
            bestQualityFallback = step3,
            latestFallback = step4,
            superseded = superseded,
            totalCanonical = step1 + step4
        )
    }

    data class ResolutionResult(
        val windowStart: Long,
        val windowEnd: Long,
        val criticalQuality: Int,
        val sourcePriority: Int,
        val bestQualityFallback: Int,
        val latestFallback: Int,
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

    // ═══════════════════════════════════════════════════════════════════════════════
    // DEBUG / STATS
    // ═══════════════════════════════════════════════════════════════════════════════

    @Query("SELECT COUNT(*) FROM health_observations WHERE resolution_status = 'pending'")
    suspend fun getPendingCount(): Int

    @Query("SELECT COUNT(*) FROM health_observations WHERE resolution_status = 'pending' AND captured_at >= :windowStart AND captured_at < :windowEnd")
    suspend fun getPendingCountInWindow(windowStart: Long, windowEnd: Long): Int

    data class ResolutionStat(val resolution_status: String, val count: Int)

    @Query("""
        SELECT resolution_status, COUNT(*) as count
        FROM health_observations
        WHERE captured_at >= :windowStart AND captured_at < :windowEnd
        GROUP BY resolution_status
    """)
    suspend fun getResolutionStats(windowStart: Long, windowEnd: Long): List<ResolutionStat>
}
