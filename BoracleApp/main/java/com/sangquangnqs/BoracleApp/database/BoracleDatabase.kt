package com.sangquangnqs.BoracleApp.database

import android.content.Context
import android.util.Log
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import com.sangquangnqs.BoracleApp.database.DailySummaryCallback
import com.sangquangnqs.BoracleApp.database.dao.*
import com.sangquangnqs.BoracleApp.database.entity.*

/**
 * Boracle Database - Native SQLite cho app
 * Database path: /data/data/<package>/databases/boracle.db
 *
 * Các bảng:
 * - users: Thông tin người dùng, settings, preferences, subscription
 * - devices: Thông tin cố định thiết bị (Polar, Apple Watch, Omron, Health Connect, Manual...)
 * - raw_packets: Lưu raw payload Base64 (xóa khi nhận 202)
 * - sync_envelopes: Nhật ký giao hàng - trạng thái gửi batch
 * - health_observations: Dữ liệu sạch - Trái tim của App (lưu 30 ngày)
 * - daily_summaries: Tóm tắt theo ngày (cực kỳ nhẹ - 1 năm = 365 dòng/metric)
 * - local_resolved_points: Dữ liệu đã resolve cục bộ
 * - health_analytics: Dữ liệu downsample (hourly/daily)
 * - analytics_downsample_state: Trạng thái downsampling
 * - registered_devices: Thiết bị đã đăng ký
 * - health_platforms: Health platforms (Health Connect, HealthKit)
 * - user_profiles: Profile người dùng cục bộ
 * - offline_queue: Operations cần sync
 * - sync_conflicts: Conflicts cần resolve
 * - action_logs: Nhật ký actions
 */
@Database(
    entities = [
        UserEntity::class,
        DeviceEntity::class,
        PayloadEntity::class,
        RawPacketEntity::class,
        SyncEnvelopeEntity::class,
        HealthObservationEntity::class,
        DailySummaryEntity::class,
        LocalResolvedPointEntity::class,
        HealthAnalyticsEntity::class,
        AnalyticsDownsampleStateEntity::class,
        UserProfileEntity::class,
        OfflineQueueEntity::class,
        SyncConflictEntity::class,
        ActionLogEntity::class
    ],
    version = 6,
    exportSchema = false
)
abstract class BoracleDatabase : RoomDatabase() {

    abstract fun deviceDao(): DeviceDao
    abstract fun payloadDao(): PayloadDao
    abstract fun rawPacketDao(): RawPacketDao
    abstract fun syncEnvelopeDao(): SyncEnvelopeDao
    abstract fun healthObservationDao(): HealthObservationDao
    abstract fun dailySummaryDao(): DailySummaryDao
    abstract fun userDao(): UserDao

    // New DAOs for native storage services
    abstract fun localResolvedPointDao(): LocalResolvedPointDao
    abstract fun healthAnalyticsDao(): HealthAnalyticsDao
    abstract fun analyticsDownsampleStateDao(): AnalyticsDownsampleStateDao
    abstract fun userProfileDao(): UserProfileDao
    abstract fun offlineQueueDao(): OfflineQueueDao
    abstract fun syncConflictDao(): SyncConflictDao
    abstract fun actionLogDao(): ActionLogDao

    companion object {
        private const val TAG = "BoracleDatabase"
        private const val DATABASE_NAME = "boracle.db"

        @Volatile
        private var INSTANCE: BoracleDatabase? = null

        fun getInstance(context: Context): BoracleDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: buildDatabase(context).also { INSTANCE = it }
            }
        }

        private fun buildDatabase(context: Context): BoracleDatabase {
            Log.d(TAG, "=== Building Room Database v4 ===")
            Log.d(TAG, "Context: ${context.packageName}")
            Log.d(TAG, "Database name: $DATABASE_NAME")

            val db = Room.databaseBuilder(
                context.applicationContext,
                BoracleDatabase::class.java,
                DATABASE_NAME
            )
                .addCallback(DailySummaryCallback(context))
                .fallbackToDestructiveMigration()
                .build()

            Log.d(TAG, "Room database built at: ${db.openHelper.writableDatabase.path}")
            Log.d(TAG, "=== Room Database Ready ===")

            return db
        }

        /**
         * Get DAOs directly
         */
        fun getDeviceDao(context: Context): DeviceDao = getInstance(context).deviceDao()
        fun getPayloadDao(context: Context): PayloadDao = getInstance(context).payloadDao()
        fun getRawPacketDao(context: Context): RawPacketDao = getInstance(context).rawPacketDao()
        fun getSyncEnvelopeDao(context: Context): SyncEnvelopeDao = getInstance(context).syncEnvelopeDao()
        fun getHealthObservationDao(context: Context): HealthObservationDao = getInstance(context).healthObservationDao()
        fun getDailySummaryDao(context: Context): DailySummaryDao = getInstance(context).dailySummaryDao()
        fun getUserDao(context: Context): UserDao = getInstance(context).userDao()

        // New DAOs
        fun getLocalResolvedPointDao(context: Context): LocalResolvedPointDao = getInstance(context).localResolvedPointDao()
        fun getHealthAnalyticsDao(context: Context): HealthAnalyticsDao = getInstance(context).healthAnalyticsDao()
        fun getAnalyticsDownsampleStateDao(context: Context): AnalyticsDownsampleStateDao = getInstance(context).analyticsDownsampleStateDao()
        fun getUserProfileDao(context: Context): UserProfileDao = getInstance(context).userProfileDao()
        fun getOfflineQueueDao(context: Context): OfflineQueueDao = getInstance(context).offlineQueueDao()
        fun getSyncConflictDao(context: Context): SyncConflictDao = getInstance(context).syncConflictDao()
        fun getActionLogDao(context: Context): ActionLogDao = getInstance(context).actionLogDao()

        /**
         * Xóa database instance (useful khi cần reset)
         */
        fun destroyInstance() {
            synchronized(this) {
                INSTANCE?.close()
                INSTANCE = null
            }
        }
    }
}
