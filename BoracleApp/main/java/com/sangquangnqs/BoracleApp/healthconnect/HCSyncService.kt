package com.sangquangnqs.BoracleApp.healthconnect

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.database.dao.DeviceDao
import com.sangquangnqs.BoracleApp.database.dao.HealthObservationDao
import com.sangquangnqs.BoracleApp.database.dao.SyncEnvelopeDao
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * HCSyncService - Native Health Connect Reader
 *
 * CHÚ Ý: Health Connect SDK hiện tại đang được disable do API thay đổi.
 * Cần cập nhật code để tương thích với version mới của Health Connect SDK.
 *
 * TODO: Update Health Connect integration
 */
class HCSyncService(private val context: Context) {

    companion object {
        private const val TAG = "HCSyncService"

        // Virtual device ID cho Health Connect
        private const val VIRTUAL_DEVICE_ID = "VIRTUAL_HEALTH_CONNECT"

        // Data retention (30 days)
        private const val DATA_RETENTION_MS = 30L * 24 * 60 * 60 * 1000

        @Volatile
        private var INSTANCE: HCSyncService? = null

        fun getInstance(context: Context): HCSyncService {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: HCSyncService(context.applicationContext).also { INSTANCE = it }
            }
        }
    }

    private val prefs: SharedPreferences = context.getSharedPreferences("hc_sync_prefs", Context.MODE_PRIVATE)

    // Callback
    interface ReadCallback {
        fun onReadStart()
        fun onReadProgress(current: Int, total: Int)
        fun onReadComplete(count: Int)
        fun onReadError(error: String)
    }

    /**
     * Kiểm tra Health Connect có available không
     * Hiện tại luôn trả về false do SDK disable
     */
    fun isHealthConnectAvailable(): Boolean {
        return false
    }

    /**
     * Kiểm tra Health Connect app có installed không
     */
    fun isHealthConnectInstalled(): Boolean {
        return false
    }

    /**
     * Yêu cầu quyền Health Connect
     */
    suspend fun requestPermissions(callback: ReadCallback?) {
        callback?.onReadStart()
        callback?.onReadError("Health Connect is currently disabled")
    }

    /**
     * Sync dữ liệu từ Health Connect
     */
    suspend fun sync(callback: ReadCallback?) {
        callback?.onReadStart()
        callback?.onReadError("Health Connect is currently disabled")
    }

    /**
     * Đọc dữ liệu từ Health Connect
     */
    suspend fun readFromHealthConnect(): Int = withContext(Dispatchers.IO) {
        Log.w(TAG, "Health Connect is currently disabled")
        return@withContext 0
    }

    /**
     * Lấy số records chờ sync (sync_status = 0)
     */
    suspend fun getPendingCount(): Int {
        return 0
    }

    /**
     * Dọn dữ liệu cũ (retention policy)
     */
    suspend fun cleanupOldData() = withContext(Dispatchers.IO) {
        val cutoffTime = System.currentTimeMillis() - DATA_RETENTION_MS
        Log.d(TAG, "Cleanup cutoff: ${cutoffTime}")
    }
}
