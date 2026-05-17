package com.sangquangnqs.BoracleApp.database

import android.content.Context
import android.util.Log
import androidx.room.RoomDatabase
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Callback để tự động cập nhật daily_summaries khi có thay đổi trong health_observations
 * "Mỗi khi có ai đó INSERT, UPDATE, hoặc DELETE ở bảng gốc,
 *  mày tự động tính lại trung bình cộng của ngày đó và update sang bảng summary cho tao"
 *
 * Cũng tự động insert vào local_resolved_points khi có observation mới.
 */
class DailySummaryCallback(
    private val context: Context
) : RoomDatabase.Callback() {

    private val dateFormat = SimpleDateFormat("yyyy-MM-dd", Locale.US)

    override fun onCreate(db: SupportSQLiteDatabase) {
        super.onCreate(db)
        Log.d(TAG, "DailySummaryCallback.onCreate - Creating triggers")
        createTriggers(db)
    }

    override fun onOpen(db: SupportSQLiteDatabase) {
        super.onOpen(db)
        Log.d(TAG, "DailySummaryCallback.onOpen")
        verifyTriggers(db)
    }

    private fun verifyTriggers(db: SupportSQLiteDatabase) {
        try {
            val cursor = db.query("""
                SELECT name FROM sqlite_master
                WHERE type = 'trigger'
                AND name LIKE '%daily_summary%'
                OR name LIKE '%resolved_point%'
            """)
            val count = cursor.count
            cursor.close()
            Log.d(TAG, "Found $count triggers")
        } catch (e: Exception) {
            Log.e(TAG, "Error verifying triggers", e)
        }
    }

    private fun createTriggers(db: SupportSQLiteDatabase) {
        try {
            // Drop existing triggers first
            db.execSQL("DROP TRIGGER IF EXISTS update_daily_summary_on_insert")
            db.execSQL("DROP TRIGGER IF EXISTS recalc_daily_summary_on_update")
            db.execSQL("DROP TRIGGER IF EXISTS recalc_daily_summary_on_delete")
            db.execSQL("DROP TRIGGER IF EXISTS insert_resolved_point_on_observation")

            // ═══════════════════════════════════════════════════════════════════════════
            // Trigger INSERT - cập nhật summary khi insert observation mới
            // ═══════════════════════════════════════════════════════════════════════════
            db.execSQL("""
                CREATE TRIGGER IF NOT EXISTS update_daily_summary_on_insert
                AFTER INSERT ON health_observations
                BEGIN
                    -- Insert or replace summary với calculation đầy đủ
                    INSERT OR REPLACE INTO daily_summaries (
                        date, metric_key, device_id, avg_value, max_value, min_value,
                        record_count, updated_at
                    )
                    SELECT
                        date(:new_captured_at / 1000, 'unixepoch', 'localtime'),
                        :new_metric_key,
                        :new_device_id,
                        (SELECT AVG(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :new_device_id
                         AND metric_key = :new_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') =
                             date(:new_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT MAX(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :new_device_id
                         AND metric_key = :new_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') =
                             date(:new_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT MIN(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :new_device_id
                         AND metric_key = :new_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') =
                             date(:new_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT COUNT(*) FROM health_observations
                         WHERE device_id = :new_device_id
                         AND metric_key = :new_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') =
                             date(:new_captured_at / 1000, 'unixepoch', 'localtime')),
                        :new_created_at;
                END;
            """)
            Log.d(TAG, "Created trigger: update_daily_summary_on_insert")

            // ═══════════════════════════════════════════════════════════════════════════
            // Trigger UPDATE - recalculate khi observation được update
            // ═══════════════════════════════════════════════════════════════════════════
            db.execSQL("""
                CREATE TRIGGER IF NOT EXISTS recalc_daily_summary_on_update
                AFTER UPDATE ON health_observations
                BEGIN
                    -- Recalculate summary cho ngày mới
                    INSERT OR REPLACE INTO daily_summaries (
                        date, metric_key, device_id, avg_value, max_value, min_value,
                        record_count, updated_at
                    )
                    SELECT
                        date(:new_captured_at / 1000, 'unixepoch', 'localtime'),
                        :new_metric_key,
                        :new_device_id,
                        (SELECT AVG(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :new_device_id
                         AND metric_key = :new_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:new_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT MAX(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :new_device_id
                         AND metric_key = :new_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:new_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT MIN(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :new_device_id
                         AND metric_key = :new_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:new_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT COUNT(*) FROM health_observations
                         WHERE device_id = :new_device_id
                         AND metric_key = :new_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:new_captured_at / 1000, 'unixepoch', 'localtime')),
                        :new_created_at
                    WHERE EXISTS (
                        SELECT 1 FROM health_observations
                        WHERE device_id = :new_device_id
                        AND metric_key = :new_metric_key
                        AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:new_captured_at / 1000, 'unixepoch', 'localtime')
                    );

                    -- Recalculate summary cho ngày cũ nếu timestamp thay đổi
                    INSERT OR REPLACE INTO daily_summaries (
                        date, metric_key, device_id, avg_value, max_value, min_value,
                        record_count, updated_at
                    )
                    SELECT
                        date(:old_captured_at / 1000, 'unixepoch', 'localtime'),
                        :old_metric_key,
                        :old_device_id,
                        (SELECT AVG(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :old_device_id
                         AND metric_key = :old_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:old_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT MAX(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :old_device_id
                         AND metric_key = :old_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:old_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT MIN(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :old_device_id
                         AND metric_key = :old_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:old_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT COUNT(*) FROM health_observations
                         WHERE device_id = :old_device_id
                         AND metric_key = :old_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:old_captured_at / 1000, 'unixepoch', 'localtime')),
                        :old_created_at
                    WHERE :old_captured_at != :new_captured_at
                    AND EXISTS (
                        SELECT 1 FROM health_observations
                        WHERE device_id = :old_device_id
                        AND metric_key = :old_metric_key
                        AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:old_captured_at / 1000, 'unixepoch', 'localtime')
                    );
                END;
            """)
            Log.d(TAG, "Created trigger: recalc_daily_summary_on_update")

            // ═══════════════════════════════════════════════════════════════════════════
            // Trigger DELETE - recalculate khi observation bị xóa
            // ═══════════════════════════════════════════════════════════════════════════
            db.execSQL("""
                CREATE TRIGGER IF NOT EXISTS recalc_daily_summary_on_delete
                AFTER DELETE ON health_observations
                BEGIN
                    -- Recalculate hoặc xóa summary
                    INSERT OR REPLACE INTO daily_summaries (
                        date, metric_key, device_id, avg_value, max_value, min_value,
                        record_count, updated_at
                    )
                    SELECT
                        date(:old_captured_at / 1000, 'unixepoch', 'localtime'),
                        :old_metric_key,
                        :old_device_id,
                        (SELECT AVG(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :old_device_id
                         AND metric_key = :old_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:old_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT MAX(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :old_device_id
                         AND metric_key = :old_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:old_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT MIN(CAST(value AS REAL)) FROM health_observations
                         WHERE device_id = :old_device_id
                         AND metric_key = :old_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:old_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT COUNT(*) FROM health_observations
                         WHERE device_id = :old_device_id
                         AND metric_key = :old_metric_key
                         AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:old_captured_at / 1000, 'unixepoch', 'localtime')),
                        (SELECT strftime('%s', 'now') * 1000)
                    WHERE EXISTS (
                        SELECT 1 FROM health_observations
                        WHERE device_id = :old_device_id
                        AND metric_key = :old_metric_key
                        AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:old_captured_at / 1000, 'unixepoch', 'localtime')
                    );

                    -- Xóa summary nếu không còn observations
                    DELETE FROM daily_summaries
                    WHERE date = date(:old_captured_at / 1000, 'unixepoch', 'localtime')
                    AND metric_key = :old_metric_key
                    AND device_id = :old_device_id
                    AND NOT EXISTS (
                        SELECT 1 FROM health_observations
                        WHERE device_id = :old_device_id
                        AND metric_key = :old_metric_key
                        AND date(captured_at / 1000, 'unixepoch', 'localtime') = date(:old_captured_at / 1000, 'unixepoch', 'localtime')
                    );
                END;
            """)
            Log.d(TAG, "Created trigger: recalc_daily_summary_on_delete")

            // ═══════════════════════════════════════════════════════════════════════════
            // Trigger: Auto-insert into local_resolved_points khi có observation mới
            // Bucket = 30s windows, source = device_id
            // ═══════════════════════════════════════════════════════════════════════════
            db.execSQL("""
                CREATE TRIGGER IF NOT EXISTS insert_resolved_point_on_observation
                AFTER INSERT ON health_observations
                WHEN :new_value IS NOT NULL AND :new_value != ''
                BEGIN
                    INSERT OR REPLACE INTO local_resolved_points (
                        metric_key, value, source, confidence_score, quality,
                        timestamp, bucket, resolution_rank, source_ids, updated_at
                    )
                    SELECT
                        :new_metric_key,
                        CAST(:new_value AS REAL),
                        :new_device_id,
                        0.7,  -- Default confidence for BLE data
                        CASE WHEN :new_sync_status = 1 THEN 'HIGH' ELSE 'MEDIUM' END,
                        :new_captured_at,
                        (:new_captured_at / 30000) * 30000,  -- 30s bucket
                        1,  -- Rank 1 = Local
                        '["' || :new_observation_id || '"]',
                        :new_created_at;
                END;
            """)
            Log.d(TAG, "Created trigger: insert_resolved_point_on_observation")

            Log.d(TAG, "All triggers created successfully")
        } catch (e: Exception) {
            Log.e(TAG, "Error creating triggers: ${e.message}", e)
        }
    }

    companion object {
        private const val TAG = "DailySummaryCallback"
    }
}
