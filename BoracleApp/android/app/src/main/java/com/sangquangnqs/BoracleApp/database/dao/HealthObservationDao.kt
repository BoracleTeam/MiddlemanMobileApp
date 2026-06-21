package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity

/**
 * POJO cho kết quả downsampling
 */
data class DownsampledPoint(
    val metricKey: String?,
    val timeBlock: String?,
    val minValue: Double?,
    val maxValue: Double?,
    val avgValue: Double?,
    val sumValue: Double?,
    val count: Int?,
    // Secondary values (dùng cho blood pressure diastolic)
    val secondaryMinValue: Double? = null,
    val secondaryMaxValue: Double? = null,
    val secondaryAvgValue: Double? = null,
    val secondarySumValue: Double? = null,
    val secondaryCount: Int? = null
)

/**
 * POJO cho thông tin nguồn (device) với name
 */
data class DeviceSourceInfo(
    val deviceId: String,
    val name: String?,
    val deviceType: String?
)

/**
 * POJO cho history detail record, bao gồm device name từ bảng devices
 */
data class HistoryDetailRecord(
    val observationId: String,
    val deviceId: String,
    val deviceName: String?,
    val deviceType: String?,
    val value: String,
    val unit: String?,
    val capturedAt: Long,
    val sourcePriority: Int,
    val resolutionStatus: String
)

/**
 * Data Access Object cho HealthObservation operations
 * Bảng dữ liệu sạch - Trái tim của App
 * Lưu trữ 30 ngày gần nhất
 */
@Dao
interface HealthObservationDao {

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    fun insertAllSync(observations: List<HealthObservationEntity>): List<Long>

    /**
     * Check if a record with same (metric_key, captured_at, device_id, value) already exists
     * Used for deduplication before insert
     */
    @Query("""
        SELECT EXISTS(
            SELECT 1 FROM health_observations
            WHERE metric_key = :metricKey
            AND captured_at = :capturedAt
            AND device_id = :deviceId
            AND value = :value
            LIMIT 1
        )
    """)
    suspend fun existsByUniqueKey(
        metricKey: String,
        capturedAt: Long,
        deviceId: String,
        value: String
    ): Boolean

    @Update
    suspend fun update(observation: HealthObservationEntity)

    @Query("SELECT * FROM health_observations WHERE observation_id = :observationId")
    suspend fun getById(observationId: String): HealthObservationEntity?

    @Query("SELECT * FROM health_observations WHERE device_id = :deviceId ORDER BY captured_at DESC")
    suspend fun getByDevice(deviceId: String): List<HealthObservationEntity>

    @Query("SELECT * FROM health_observations WHERE metric_key = :metricKey ORDER BY captured_at DESC")
    suspend fun getByMetricKey(metricKey: String): List<HealthObservationEntity>

    @Query("SELECT * FROM health_observations ORDER BY captured_at ASC")
    fun getAllObservationsSync(): List<HealthObservationEntity>

    @Query("""
        SELECT * FROM health_observations 
        WHERE captured_at BETWEEN :startTime AND :endTime 
        ORDER BY captured_at ASC
    """)
    suspend fun getByTimeRange(startTime: Long, endTime: Long): List<HealthObservationEntity>

    @Query("""
        SELECT * FROM health_observations 
        WHERE metric_key = :metricKey
        AND captured_at BETWEEN :startTime AND :endTime 
        ORDER BY captured_at ASC
    """)
    fun getObservationsInRange(metricKey: String, startTime: Long, endTime: Long): List<HealthObservationEntity>

    @Query("""
        SELECT * FROM health_observations
        WHERE device_id = :deviceId
        AND LOWER(metric_key) = LOWER(:metricKey)
        AND captured_at BETWEEN :startTime AND :endTime
        ORDER BY captured_at ASC
    """)
    suspend fun getForChart(
        deviceId: String,
        metricKey: String,
        startTime: Long,
        endTime: Long
    ): List<HealthObservationEntity>

    @Query("""
        SELECT * FROM health_observations
        WHERE LOWER(metric_key) = LOWER(:metricKey)
        AND captured_at BETWEEN :startTime AND :endTime
        ORDER BY captured_at ASC
    """)
    suspend fun getForChartAllDevices(
        metricKey: String,
        startTime: Long,
        endTime: Long
    ): List<HealthObservationEntity>

    @Query("""
        SELECT * FROM health_observations 
        WHERE sync_status = 0 
        ORDER BY captured_at ASC 
        LIMIT :limit
    """)
    suspend fun getUnsynced(limit: Int = 100): List<HealthObservationEntity>

    @Query("SELECT COUNT(*) FROM health_observations WHERE sync_status = 0")
    suspend fun getUnsyncedCount(): Int

    @Query("UPDATE health_observations SET sync_status = 1 WHERE observation_id IN (:ids)")
    suspend fun markSynced(ids: List<String>)

    @Query("UPDATE health_observations SET sync_status = 1 WHERE observation_id = :id")
    suspend fun markSynced(id: String)

    @Query("""
        UPDATE health_observations 
        SET envelope_id = :envelopeId 
        WHERE observation_id IN (:ids)
    """)
    suspend fun assignToEnvelope(ids: List<String>, envelopeId: String)

    @Query("DELETE FROM health_observations WHERE observation_id = :observationId")
    suspend fun delete(observationId: String)

    @Query("DELETE FROM health_observations WHERE captured_at < :beforeTime AND sync_status = 1")
    suspend fun deleteOldSynced(beforeTime: Long)

    @Query("DELETE FROM health_observations")
    suspend fun deleteAll()

    @Query("SELECT COUNT(*) FROM health_observations")
    suspend fun getCount(): Int

    @Query("SELECT COUNT(*) FROM health_observations WHERE device_id = :deviceId")
    suspend fun getCountByDevice(deviceId: String): Int

    @Query("""
        SELECT * FROM health_observations 
        WHERE device_id = :deviceId 
        AND metric_key = :metricKey 
        ORDER BY captured_at DESC 
        LIMIT 1
    """)
    suspend fun getLatest(deviceId: String, metricKey: String): HealthObservationEntity?

    @Query("""
        SELECT * FROM health_observations
        WHERE LOWER(metric_key) = LOWER(:metricKey)
        AND captured_at >= :sinceTime
        ORDER BY captured_at DESC
        LIMIT 1
    """)
    suspend fun getLatestForMetricSince(metricKey: String, sinceTime: Long): HealthObservationEntity?

    @Query("""
        SELECT * FROM health_observations 
        WHERE device_id = :deviceId 
        AND metric_key = :metricKey 
        AND captured_at < :beforeTime 
        ORDER BY captured_at DESC 
        LIMIT 1
    """)
    suspend fun getLatestBefore(deviceId: String, metricKey: String, beforeTime: Long): HealthObservationEntity?

    @Query("""
        SELECT * FROM health_observations 
        WHERE captured_at >= :sinceTime 
        ORDER BY captured_at ASC
    """)
    suspend fun getSince(sinceTime: Long): List<HealthObservationEntity>

    @Query("""
        DELETE FROM health_observations 
        WHERE captured_at >= :startTime 
        AND captured_at <= :endTime 
        AND device_id = :deviceId 
        AND metric_key = :metricKey
    """)
    suspend fun deleteInRange(deviceId: String, metricKey: String, startTime: Long, endTime: Long): Int

    @Query("""
        UPDATE health_observations
        SET value = :newValue,
            unit = :newUnit
        WHERE observation_id = :observationId
    """)
    suspend fun updateValue(observationId: String, newValue: String, newUnit: String?)

    @Query("""
        SELECT * FROM health_observations ho1
        WHERE ho1.is_canonical = 1
        AND ho1.captured_at = (
            SELECT MAX(ho2.captured_at)
            FROM health_observations ho2
            WHERE ho2.metric_key = ho1.metric_key
            AND ho2.is_canonical = 1
        )
        ORDER BY ho1.metric_key ASC
    """)
    suspend fun getLatestCanonicalAllMetrics(): List<HealthObservationEntity>

    // ═══════════════════════════════════════════════════════════════════════════
    // Canonical-aware queries for "Tất cả" (is_canonical = 1) vs "Theo nguồn" (all)
    // ═══════════════════════════════════════════════════════════════════════════

    @Query("""
        SELECT * FROM health_observations
        WHERE LOWER(metric_key) = LOWER(:metricKey)
        AND captured_at BETWEEN :startTime AND :endTime
        AND is_canonical = 1
        ORDER BY captured_at ASC
    """)
    suspend fun getCanonicalForChartAllDevices(
        metricKey: String,
        startTime: Long,
        endTime: Long
    ): List<HealthObservationEntity>

    @Query("""
        SELECT * FROM health_observations
        WHERE LOWER(metric_key) = LOWER(:metricKey)
        AND captured_at BETWEEN :startTime AND :endTime
        ORDER BY captured_at ASC
    """)
    suspend fun getAllForChartAllDevices(
        metricKey: String,
        startTime: Long,
        endTime: Long
    ): List<HealthObservationEntity>

    // ═════════════════════════════════════════════════════════════════════════════
    // FEATURE 1: DOWNSAMPLED CHART DATA
    // Gom mẫu theo time block (hour/day/month) trả về { min, max, avg, count }
    // Dùng strftime trực tiếp trong SQL để GROUP BY hoạt động đúng
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * Tab "Tất cả" (deviceId = null): CHỈ canonical records (is_canonical = 1)
     * Tab "Nguồn Cụ Thể" (deviceId != null): Lấy đúng device đó, bỏ qua canonical flag
     *
     * mode = "DAY":   48 buckets (theo 30 phút)
     * mode = "WEEK":  7 buckets (theo ngày)
     * mode = "MONTH": 28-31 buckets (theo ngày)
     * mode = "YEAR":  12 buckets (theo tháng)
     *
     * bloodPressureSecondaryKey: metric_key của secondary value (ví dụ: "BLOOD_PRESSURE_DIASTOLIC")
     * Khi được cung cấp, query sẽ LEFT JOIN để lấy cả secondary values trong cùng 1 bucket
     */

    // DAY mode: GROUP BY 30 phút local (Việt Nam)
    @Query("""
        SELECT
            :metricKey AS metricKey,
            strftime('%Y-%m-%d %H:', main.captured_at / 1000, 'unixepoch', 'localtime')
                || printf('%02d', (CAST(strftime('%M', main.captured_at / 1000, 'unixepoch', 'localtime') AS INTEGER) / 30) * 30)
                || ':00' AS timeBlock,
            MIN(CAST(main.value AS REAL)) AS minValue,
            MAX(CAST(main.value AS REAL)) AS maxValue,
            AVG(CAST(main.value AS REAL)) AS avgValue,
            SUM(CAST(main.value AS REAL)) AS sumValue,
            COUNT(*) AS count,
            -- Secondary (diastolic)
            MIN(CAST(sec.value AS REAL)) AS secondaryMinValue,
            MAX(CAST(sec.value AS REAL)) AS secondaryMaxValue,
            AVG(CAST(sec.value AS REAL)) AS secondaryAvgValue,
            SUM(CAST(sec.value AS REAL)) AS secondarySumValue,
            COUNT(sec.value) AS secondaryCount
        FROM health_observations main
        LEFT JOIN health_observations sec
            ON sec.metric_key = :secondaryMetricKey
            AND sec.captured_at >= :sinceTime
            AND sec.captured_at < :untilTime
            AND (:deviceId IS NULL AND sec.is_canonical = 1
                 OR :deviceId IS NOT NULL AND sec.device_id = :deviceId)
            AND strftime('%Y-%m-%d %H:', sec.captured_at / 1000, 'unixepoch', 'localtime')
                || printf('%02d', (CAST(strftime('%M', sec.captured_at / 1000, 'unixepoch', 'localtime') AS INTEGER) / 30) * 30)
                || ':00'
                = strftime('%Y-%m-%d %H:', main.captured_at / 1000, 'unixepoch', 'localtime')
                || printf('%02d', (CAST(strftime('%M', main.captured_at / 1000, 'unixepoch', 'localtime') AS INTEGER) / 30) * 30)
                || ':00'
        WHERE main.metric_key = :metricKey
          AND main.captured_at >= :sinceTime
          AND main.captured_at < :untilTime
          AND (:deviceId IS NULL AND main.is_canonical = 1
               OR :deviceId IS NOT NULL AND main.device_id = :deviceId)
        GROUP BY strftime('%Y-%m-%d %H:', main.captured_at / 1000, 'unixepoch', 'localtime')
                || printf('%02d', (CAST(strftime('%M', main.captured_at / 1000, 'unixepoch', 'localtime') AS INTEGER) / 30) * 30)
                || ':00'
        ORDER BY timeBlock ASC
    """)
    suspend fun getDownsampledChartDay(
        metricKey: String,
        sinceTime: Long,
        untilTime: Long,
        deviceId: String?,
        secondaryMetricKey: String?
    ): List<DownsampledPoint>

    // WEEK mode: GROUP BY theo ngày local
    @Query("""
        SELECT
            :metricKey AS metricKey,
            strftime('%Y-%m-%d', main.captured_at / 1000, 'unixepoch', 'localtime') AS timeBlock,
            MIN(CAST(main.value AS REAL)) AS minValue,
            MAX(CAST(main.value AS REAL)) AS maxValue,
            AVG(CAST(main.value AS REAL)) AS avgValue,
            SUM(CAST(main.value AS REAL)) AS sumValue,
            COUNT(*) AS count,
            -- Secondary (diastolic)
            MIN(CAST(sec.value AS REAL)) AS secondaryMinValue,
            MAX(CAST(sec.value AS REAL)) AS secondaryMaxValue,
            AVG(CAST(sec.value AS REAL)) AS secondaryAvgValue,
            SUM(CAST(sec.value AS REAL)) AS secondarySumValue,
            COUNT(sec.value) AS secondaryCount
        FROM health_observations main
        LEFT JOIN health_observations sec
            ON sec.metric_key = :secondaryMetricKey
            AND sec.captured_at >= :sinceTime
            AND sec.captured_at < :untilTime
            AND (:deviceId IS NULL AND sec.is_canonical = 1
                 OR :deviceId IS NOT NULL AND sec.device_id = :deviceId)
            AND strftime('%Y-%m-%d', sec.captured_at / 1000, 'unixepoch', 'localtime')
                = strftime('%Y-%m-%d', main.captured_at / 1000, 'unixepoch', 'localtime')
        WHERE main.metric_key = :metricKey
          AND main.captured_at >= :sinceTime
          AND main.captured_at < :untilTime
          AND (:deviceId IS NULL AND main.is_canonical = 1
               OR :deviceId IS NOT NULL AND main.device_id = :deviceId)
        GROUP BY strftime('%Y-%m-%d', main.captured_at / 1000, 'unixepoch', 'localtime')
        ORDER BY timeBlock ASC
    """)
    suspend fun getDownsampledChartWeek(
        metricKey: String,
        sinceTime: Long,
        untilTime: Long,
        deviceId: String?,
        secondaryMetricKey: String?
    ): List<DownsampledPoint>

    // MONTH mode: GROUP BY theo ngày local
    @Query("""
        SELECT
            :metricKey AS metricKey,
            strftime('%Y-%m-%d', main.captured_at / 1000, 'unixepoch', 'localtime') AS timeBlock,
            MIN(CAST(main.value AS REAL)) AS minValue,
            MAX(CAST(main.value AS REAL)) AS maxValue,
            AVG(CAST(main.value AS REAL)) AS avgValue,
            SUM(CAST(main.value AS REAL)) AS sumValue,
            COUNT(*) AS count,
            -- Secondary (diastolic)
            MIN(CAST(sec.value AS REAL)) AS secondaryMinValue,
            MAX(CAST(sec.value AS REAL)) AS secondaryMaxValue,
            AVG(CAST(sec.value AS REAL)) AS secondaryAvgValue,
            SUM(CAST(sec.value AS REAL)) AS secondarySumValue,
            COUNT(sec.value) AS secondaryCount
        FROM health_observations main
        LEFT JOIN health_observations sec
            ON sec.metric_key = :secondaryMetricKey
            AND sec.captured_at >= :sinceTime
            AND sec.captured_at < :untilTime
            AND (:deviceId IS NULL AND sec.is_canonical = 1
                 OR :deviceId IS NOT NULL AND sec.device_id = :deviceId)
            AND strftime('%Y-%m-%d', sec.captured_at / 1000, 'unixepoch', 'localtime')
                = strftime('%Y-%m-%d', main.captured_at / 1000, 'unixepoch', 'localtime')
        WHERE main.metric_key = :metricKey
          AND main.captured_at >= :sinceTime
          AND main.captured_at < :untilTime
          AND (:deviceId IS NULL AND main.is_canonical = 1
               OR :deviceId IS NOT NULL AND main.device_id = :deviceId)
        GROUP BY strftime('%Y-%m-%d', main.captured_at / 1000, 'unixepoch', 'localtime')
        ORDER BY timeBlock ASC
    """)
    suspend fun getDownsampledChartMonth(
        metricKey: String,
        sinceTime: Long,
        untilTime: Long,
        deviceId: String?,
        secondaryMetricKey: String?
    ): List<DownsampledPoint>

    // YEAR mode: GROUP BY theo tháng local
    @Query("""
        SELECT
            :metricKey AS metricKey,
            strftime('%Y-%m', main.captured_at / 1000, 'unixepoch', 'localtime') AS timeBlock,
            MIN(CAST(main.value AS REAL)) AS minValue,
            MAX(CAST(main.value AS REAL)) AS maxValue,
            AVG(CAST(main.value AS REAL)) AS avgValue,
            SUM(CAST(main.value AS REAL)) AS sumValue,
            COUNT(*) AS count,
            -- Secondary (diastolic)
            MIN(CAST(sec.value AS REAL)) AS secondaryMinValue,
            MAX(CAST(sec.value AS REAL)) AS secondaryMaxValue,
            AVG(CAST(sec.value AS REAL)) AS secondaryAvgValue,
            SUM(CAST(sec.value AS REAL)) AS secondarySumValue,
            COUNT(sec.value) AS secondaryCount
        FROM health_observations main
        LEFT JOIN health_observations sec
            ON sec.metric_key = :secondaryMetricKey
            AND sec.captured_at >= :sinceTime
            AND sec.captured_at < :untilTime
            AND (:deviceId IS NULL AND sec.is_canonical = 1
                 OR :deviceId IS NOT NULL AND sec.device_id = :deviceId)
            AND strftime('%Y-%m', sec.captured_at / 1000, 'unixepoch', 'localtime')
                = strftime('%Y-%m', main.captured_at / 1000, 'unixepoch', 'localtime')
        WHERE main.metric_key = :metricKey
          AND main.captured_at >= :sinceTime
          AND main.captured_at < :untilTime
          AND (:deviceId IS NULL AND main.is_canonical = 1
               OR :deviceId IS NOT NULL AND main.device_id = :deviceId)
        GROUP BY strftime('%Y-%m', main.captured_at / 1000, 'unixepoch', 'localtime')
        ORDER BY timeBlock ASC
    """)
    suspend fun getDownsampledChartYear(
        metricKey: String,
        sinceTime: Long,
        untilTime: Long,
        deviceId: String?,
        secondaryMetricKey: String?
    ): List<DownsampledPoint>

    // ═════════════════════════════════════════════════════════════════════════════
    // FEATURE 2: DYNAMIC SOURCE LIST
    // SELECT DISTINCT device_id trong khoảng thời gian -> update filter
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * Trả về danh sách thiết bị CÓ DỮ LIỆU trong khoảng thời gian.
     * Luôn CHỈ canonical records để tránh duplicates trong filter.
     */
    @Query("""
        SELECT DISTINCT device_id
        FROM health_observations
        WHERE metric_key = :metricKey
          AND captured_at >= :sinceTime
          AND captured_at < :untilTime
          AND is_canonical = 1
        ORDER BY device_id ASC
    """)
    suspend fun getActiveSources(
        metricKey: String,
        sinceTime: Long,
        untilTime: Long
    ): List<String>

    /**
     * Trả về danh sách thiết bị với thông tin name từ bảng devices.
     * Join với devices để lấy tên hiển thị.
     * NOTE: Alias các cột snake_case thành camelCase để match với DeviceSourceInfo properties
     */
    @Query("""
        SELECT d.device_id AS deviceId, d.name, d.device_type AS deviceType
        FROM health_observations o
        INNER JOIN devices d ON o.device_id = d.device_id
        WHERE o.metric_key = :metricKey
          AND o.captured_at >= :sinceTime
          AND o.captured_at < :untilTime
          AND o.is_canonical = 1
          AND d.is_deleted = 0
        GROUP BY d.device_id
        ORDER BY d.name ASC
    """)
    suspend fun getActiveSourcesWithInfo(
        metricKey: String,
        sinceTime: Long,
        untilTime: Long
    ): List<DeviceSourceInfo>

    // ═════════════════════════════════════════════════════════════════════════════
    // FEATURE 3: SEMANTIC HISTORY LIST
    // Tách biệt hoàn toàn với Chart. CHỈ canonical = 1
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * Cấp độ 1: Summary List
     *
     * DAY mode:   Trả về từng GIỜ trong ngày
     * WEEK mode:  Trả về từng NGÀY trong tuần
     * MONTH mode: Trả về từng NGÀY trong tháng
     * YEAR mode:  Trả về từng THÁNG trong năm
     *
     * Kết quả: timeBlock, min, max, avg, count
     */

    // DAY: GROUP BY 30 phút local
    @Query("""
        SELECT
            :metricKey AS metricKey,
            strftime('%Y-%m-%d %H:', captured_at / 1000, 'unixepoch', 'localtime')
                || printf('%02d', (CAST(strftime('%M', captured_at / 1000, 'unixepoch', 'localtime') AS INTEGER) / 30) * 30)
                || ':00' AS timeBlock,
            MIN(CAST(value AS REAL)) AS minValue,
            MAX(CAST(value AS REAL)) AS maxValue,
            AVG(CAST(value AS REAL)) AS avgValue,
            COUNT(*) AS count
        FROM health_observations
        WHERE metric_key = :metricKey
          AND captured_at >= :sinceTime
          AND captured_at < :untilTime
          AND is_canonical = 1
        GROUP BY strftime('%Y-%m-%d %H:', captured_at / 1000, 'unixepoch', 'localtime')
                || printf('%02d', (CAST(strftime('%M', captured_at / 1000, 'unixepoch', 'localtime') AS INTEGER) / 30) * 30)
                || ':00'
        ORDER BY timeBlock ASC
    """)
    suspend fun getHistorySummaryDay(
        metricKey: String,
        sinceTime: Long,
        untilTime: Long
    ): List<DownsampledPoint>

    // WEEK: GROUP BY ngày local
    @Query("""
        SELECT
            :metricKey AS metricKey,
            strftime('%Y-%m-%d', captured_at / 1000, 'unixepoch', 'localtime') AS timeBlock,
            MIN(CAST(value AS REAL)) AS minValue,
            MAX(CAST(value AS REAL)) AS maxValue,
            AVG(CAST(value AS REAL)) AS avgValue,
            COUNT(*) AS count
        FROM health_observations
        WHERE metric_key = :metricKey
          AND captured_at >= :sinceTime
          AND captured_at < :untilTime
          AND is_canonical = 1
        GROUP BY strftime('%Y-%m-%d', captured_at / 1000, 'unixepoch', 'localtime')
        ORDER BY timeBlock ASC
    """)
    suspend fun getHistorySummaryWeek(
        metricKey: String,
        sinceTime: Long,
        untilTime: Long
    ): List<DownsampledPoint>

    // MONTH: GROUP BY ngày local
    @Query("""
        SELECT
            :metricKey AS metricKey,
            strftime('%Y-%m-%d', captured_at / 1000, 'unixepoch', 'localtime') AS timeBlock,
            MIN(CAST(value AS REAL)) AS minValue,
            MAX(CAST(value AS REAL)) AS maxValue,
            AVG(CAST(value AS REAL)) AS avgValue,
            COUNT(*) AS count
        FROM health_observations
        WHERE metric_key = :metricKey
          AND captured_at >= :sinceTime
          AND captured_at < :untilTime
          AND is_canonical = 1
        GROUP BY strftime('%Y-%m-%d', captured_at / 1000, 'unixepoch', 'localtime')
        ORDER BY timeBlock ASC
    """)
    suspend fun getHistorySummaryMonth(
        metricKey: String,
        sinceTime: Long,
        untilTime: Long
    ): List<DownsampledPoint>

    // YEAR: GROUP BY tháng local
    @Query("""
        SELECT
            :metricKey AS metricKey,
            strftime('%Y-%m', captured_at / 1000, 'unixepoch', 'localtime') AS timeBlock,
            MIN(CAST(value AS REAL)) AS minValue,
            MAX(CAST(value AS REAL)) AS maxValue,
            AVG(CAST(value AS REAL)) AS avgValue,
            COUNT(*) AS count
        FROM health_observations
        WHERE metric_key = :metricKey
          AND captured_at >= :sinceTime
          AND captured_at < :untilTime
          AND is_canonical = 1
        GROUP BY strftime('%Y-%m', captured_at / 1000, 'unixepoch', 'localtime')
        ORDER BY timeBlock ASC
    """)
    suspend fun getHistorySummaryYear(
        metricKey: String,
        sinceTime: Long,
        untilTime: Long
    ): List<DownsampledPoint>

    /**
     * Cấp độ 2: Drill-down Detail
     * Lấy RAW RECORDS trong 1 block cụ thể.
     * Ví dụ: bấm vào "Giờ 10:00" -> lấy tất cả records trong khoảng 10:00 - 11:00
     */
    @Query("""
        SELECT
            o.observation_id AS observationId,
            o.device_id AS deviceId,
            d.name AS deviceName,
            d.device_type AS deviceType,
            o.value,
            o.unit,
            o.captured_at AS capturedAt,
            o.source_priority AS sourcePriority,
            o.resolution_status AS resolutionStatus
        FROM health_observations o
        LEFT JOIN devices d ON o.device_id = d.device_id AND d.is_deleted = 0
        WHERE o.metric_key = :metricKey
          AND o.captured_at >= :blockStartTime
          AND o.captured_at < :blockEndTime
          AND o.is_canonical = 1
        ORDER BY o.captured_at ASC
    """)
    suspend fun getHistoryDetail(
        metricKey: String,
        blockStartTime: Long,
        blockEndTime: Long
    ): List<HistoryDetailRecord>

    // ═════════════════════════════════════════════════════════════════════════════
    // FEATURE 3b: MANUAL ENTRY CRUD
    // Update/Edit manual entries trong Room DB
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * Kiểm tra xem bản ghi có phải manual entry không
     */
    @Query("""
        SELECT observation_id FROM health_observations
        WHERE observation_id = :observationId
          AND device_id = 'MANUAL_ENTRY'
    """)
    suspend fun isManualEntry(observationId: String): String?

    /**
     * Update giá trị manual entry
     */
    @Query("""
        UPDATE health_observations
        SET value = :newValue,
            unit = :newUnit,
            captured_at = :newTimestamp,
            sync_status = 0
        WHERE observation_id = :observationId
          AND device_id = 'MANUAL_ENTRY'
    """)
    suspend fun updateManualEntry(
        observationId: String,
        newValue: String,
        newUnit: String?,
        newTimestamp: Long
    ): Int

    /**
     * Soft-delete manual entry (đánh dấu superseded thay vì xóa)
     */
    @Query("""
        UPDATE health_observations
        SET resolution_status = 'superseded',
            resolution_reason = 'manual_deleted',
            sync_status = 0
        WHERE observation_id = :observationId
          AND device_id = 'MANUAL_ENTRY'
    """)
    suspend fun softDeleteManualEntry(observationId: String): Int

}
