package com.sangquangnqs.BoracleApp.healthconnect

import android.app.Activity
import android.content.Intent
import android.util.Log
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.ReactPackage
import com.facebook.react.uimanager.ViewManager
import com.sangquangnqs.BoracleApp.HealthDBModule
import kotlinx.coroutines.*

/**
 * HCSyncModule - React Native Bridge cho Health Connect Reader
 *
 * requestPermissions dùng createRequestPermissionResultContract() để hiện dialog
 * cấp quyền ngay trong app (không thoát ra ngoài), hoạt động trên Android 13+.
 */
class HCSyncModule(reactContext: ReactApplicationContext)
    : ReactContextBaseJavaModule(reactContext), ActivityEventListener {

    companion object {
        private const val NAME = "HCSyncModule"
        private const val TAG = "HCSyncModule"
        private const val REQUEST_CODE_PERMISSIONS = 1001
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val syncService = HCSyncService.getInstance(reactContext)
    private val notificationHelper = HCSyncNotificationHelper

    /** Giữ promise đang chờ kết quả từ onActivityResult */
    private var permissionPromise: Promise? = null

    override fun getName(): String = NAME

    init {
        reactContext.addActivityEventListener(this)
        notificationHelper.createNotificationChannels(reactContext)
    }

    /**
     * Kiểm tra Health Connect SDK có available không
     */
    @ReactMethod
    fun isAvailable(promise: Promise) {
        promise.resolve(syncService.isHealthConnectAvailable())
    }

    /**
     * Kiểm tra Health Connect app đã installed chưa
     */
    @ReactMethod
    fun isInstalled(promise: Promise) {
        promise.resolve(syncService.isHealthConnectInstalled())
    }

    /**
     * Kiểm tra đã grant permissions chưa
     */
    @ReactMethod
    fun hasPermissions(promise: Promise) {
        scope.launch {
            try {
                val result = syncService.hasPermissions()
                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("PERMISSION_CHECK_ERROR", e.message)
            }
        }
    }

    /**
     * Request permissions qua ActivityResultContract — hiện dialog HC ngay trong app.
     * Android 13: mở HC app rồi tự return về. Android 14+: overlay dialog.
     * Kết quả trả về qua onActivityResult → resolve promise với boolean granted.
     */
    @ReactMethod
    fun requestPermissions(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "No current activity")
            return
        }
        val ctx = reactApplicationContext
        try {
            when (HealthConnectClient.getSdkStatus(ctx)) {
                HealthConnectClient.SDK_AVAILABLE -> {
                    // HC đã cài và sẵn sàng → vào thẳng permission screen
                    val contract = PermissionController.createRequestPermissionResultContract()
                    val intent = contract.createIntent(ctx, HCSyncService.PERMISSIONS)
                    permissionPromise = promise
                    activity.startActivityForResult(intent, REQUEST_CODE_PERMISSIONS)
                }
                HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                    // HC chưa cài hoặc cần update → mở Play Store
                    val playIntent = Intent(Intent.ACTION_VIEW).apply {
                        data = android.net.Uri.parse(
                            "https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata"
                        )
                        setPackage("com.android.vending")
                    }
                    activity.startActivity(playIntent)
                    promise.resolve(false)
                }
                else -> {
                    promise.reject("HC_UNAVAILABLE", "Health Connect is not supported on this device")
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error launching permission request", e)
            permissionPromise = null
            promise.reject("PERMISSION_ERROR", e.message)
        }
    }

    // region ActivityEventListener

    override fun onActivityResult(
        activity: Activity,
        requestCode: Int,
        resultCode: Int,
        data: Intent?
    ) {
        if (requestCode != REQUEST_CODE_PERMISSIONS) return
        scope.launch {
            try {
                val granted = syncService.hasPermissions()
                permissionPromise?.resolve(granted)
            } catch (e: Exception) {
                permissionPromise?.reject("PERMISSION_CHECK_ERROR", e.message)
            } finally {
                permissionPromise = null
            }
        }
    }

    override fun onNewIntent(intent: Intent) {}

    // endregion

    /**
     * Mở Health Connect settings
     */
    @ReactMethod
    fun openSettings(promise: Promise) {
        try {
            syncService.openSettings()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SETTINGS_ERROR", e.message)
        }
    }

    /**
     * Read & Store: Đọc HC → Room → Notification
     * @param forceRefresh If true, ignores lastReadTime and fetches all data from 7 days ago
     */
    @ReactMethod
    fun readAndStore(forceRefresh: Boolean, promise: Promise) {
        readAndStoreInternal(forceRefresh, promise)
    }

    /**
     * Backward compatible: readAndStore() without arguments
     */
    @ReactMethod
    fun readAndStoreNoArgs(promise: Promise) {
        readAndStoreInternal(false, promise)
    }

    /**
     * Alternative method with explicit force parameter
     */
    @ReactMethod
    fun readAndStoreWithForce(forceRefresh: Boolean, promise: Promise) {
        readAndStoreInternal(forceRefresh, promise)
    }

    private fun readAndStoreInternal(forceRefresh: Boolean, promise: Promise) {
        Log.d(TAG, ">>> [MODULE] readAndStoreInternal() ENTRY, forceRefresh=$forceRefresh")
        scope.launch {
            var finalCount = 0
            var hasError = false
            var errorMsg: String? = null
            var promiseResolved = false

            try {
                Log.d(TAG, ">>> [MODULE] Launching coroutine scope")
                sendEvent("onReadStarted", Arguments.createMap().apply {
                    putDouble("timestamp", System.currentTimeMillis().toDouble())
                })
                Log.d(TAG, ">>> [MODULE] onReadStarted event sent")

                // Pass forceRefresh to syncService.syncWithForce()
                Log.d(TAG, ">>> [MODULE] Calling syncService.syncWithForce(callback, forceRefresh=$forceRefresh)")
                syncService.syncWithForce(object : HCSyncService.ReadCallback {
                    override fun onReadStart() {
                        Log.d(TAG, ">>> [CALLBACK] onReadStart() called")
                        sendEvent("onReadProgress", Arguments.createMap().apply {
                            putString("stage", "reading")
                            putInt("current", 0)
                        })
                    }

                    override fun onReadProgress(current: Int, total: Int) {
                        Log.d(TAG, ">>> [CALLBACK] onReadProgress($current, $total)")
                        sendEvent("onReadProgress", Arguments.createMap().apply {
                            putString("stage", "storing")
                            putInt("current", current)
                            putInt("total", total)
                        })
                    }

                    override fun onReadComplete(count: Int) {
                        Log.d(TAG, ">>> [CALLBACK] onReadComplete($count) called")
                        finalCount = count
                        Log.d(TAG, ">>> [CALLBACK] finalCount set to: $count")
                        sendEvent("onReadComplete", Arguments.createMap().apply {
                            putInt("recordCount", count)
                            putDouble("timestamp", System.currentTimeMillis().toDouble())
                        })

                        // Emit DB_UPDATED event to notify HomeScreen that HC data is available
                        try {
                            val healthDBModule = reactApplicationContext.getNativeModule(HealthDBModule::class.java)
                            healthDBModule?.notifyDatabaseUpdated(0, count, "health_connect_sync")
                        } catch (e: Exception) {
                            Log.e(TAG, "Failed to emit DB_UPDATED after HC sync", e)
                        }


                        // Resolve promise NOW after sync completes
                        if (!promiseResolved) {
                            promiseResolved = true
                            Log.d(TAG, ">>> [CALLBACK] Resolving promise with finalCount=$finalCount")
                            scope.launch {
                                val resultMap = Arguments.createMap().apply {
                                    putInt("recordCount", finalCount)
                                    putBoolean("success", !hasError)
                                    errorMsg?.let { putString("error", it) }
                                }
                                Log.d(TAG, ">>> [CALLBACK] Result map: recordCount=$finalCount, success=${!hasError}")
                                promise.resolve(resultMap)
                                Log.d(TAG, ">>> [CALLBACK] Promise resolved!")
                            }
                        }
                    }

                    override fun onReadError(error: String) {
                        Log.e(TAG, ">>> [CALLBACK] onReadError($error) called")
                        hasError = true
                        errorMsg = error
                        sendEvent("onReadError", Arguments.createMap().apply {
                            putString("error", error)
                        })

                        // Resolve promise with error
                        if (!promiseResolved) {
                            promiseResolved = true
                            Log.e(TAG, ">>> [CALLBACK] Resolving promise with ERROR: $error")
                            scope.launch {
                                promise.resolve(Arguments.createMap().apply {
                                    putInt("recordCount", 0)
                                    putBoolean("success", false)
                                    putString("error", error)
                                })
                            }
                        }
                    }
                }, forceRefresh)

            } catch (e: Exception) {
                Log.e(TAG, ">>> [MODULE] EXCEPTION in readAndStoreInternal", e)
                if (!promiseResolved) {
                    promiseResolved = true
                    scope.launch {
                        promise.reject("READ_ERROR", e.message)
                    }
                }
            }
        }
    }

    /**
     * Lấy số records chờ sync
     */
    @ReactMethod
    fun getPendingCount(promise: Promise) {
        scope.launch {
            try {
                val count = syncService.getPendingCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("COUNT_ERROR", e.message)
            }
        }
    }

    /**
     * Lấy tổng số records đã đọc
     */
    @ReactMethod
    fun getTotalCount(promise: Promise) {
        scope.launch {
            try {
                promise.resolve(0)
            } catch (e: Exception) {
                promise.reject("COUNT_ERROR", e.message)
            }
        }
    }

    /**
     * Lấy last read time
     */
    @ReactMethod
    fun getLastReadTime(promise: Promise) {
        try {
            val prefs = reactApplicationContext.getSharedPreferences("hc_sync_prefs", 0)
            val lastReadTime = prefs.getLong("last_read_time", 0L)
            promise.resolve(lastReadTime.toDouble())
        } catch (e: Exception) {
            promise.reject("TIME_ERROR", e.message)
        }
    }

    /**
     * Reset last read time
     */
    @ReactMethod
    fun resetLastReadTime(promise: Promise) {
        try {
            val prefs = reactApplicationContext.getSharedPreferences("hc_sync_prefs", 0)
            prefs.edit().remove("last_read_time").apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("RESET_ERROR", e.message)
        }
    }

    /**
     * Dọn dẹp old synced data
     */
    @ReactMethod
    fun cleanupOldData(promise: Promise) {
        scope.launch {
            try {
                syncService.cleanupOldData()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("CLEANUP_ERROR", e.message)
            }
        }
    }

    /**
     * Xóa tất cả notifications
     */
    @ReactMethod
    fun cancelAllNotifications(promise: Promise) {
        try {
            notificationHelper.cancelAllNotifications(reactApplicationContext)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("NOTIFICATION_ERROR", e.message)
        }
    }

    /**
     * Test notification
     */
    @ReactMethod
    fun testNotification(promise: Promise) {
        try {
            notificationHelper.showSyncCompleteNotification(reactApplicationContext, 5, 2)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("NOTIFICATION_ERROR", e.message)
        }
    }

    /**
     * Schedule reminder notifications
     */
    @ReactMethod
    fun scheduleReminder(promise: Promise) {
        try {
            HCReminderWorker.schedule(reactApplicationContext)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SCHEDULE_ERROR", e.message)
        }
    }

    /**
     * Cancel reminder notifications
     */
    @ReactMethod
    fun cancelReminder(promise: Promise) {
        try {
            HCReminderWorker.cancel(reactApplicationContext)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CANCEL_ERROR", e.message)
        }
    }

    /**
     * Test reminder notification
     */
    @ReactMethod
    fun testReminderNotification(promise: Promise) {
        try {
            HCSyncNotificationHelper.showReminderNotification(reactApplicationContext, 5)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("NOTIFICATION_ERROR", e.message)
        }
    }

    /**
     * Lấy thông tin sync status
     */
    @ReactMethod
    fun getSyncInfo(promise: Promise) {
        scope.launch {
            try {
                val pendingCount = syncService.getPendingCount()

                val result = Arguments.createMap().apply {
                    putInt("pendingCount", pendingCount)
                    putInt("totalCount", 0)
                    putDouble("lastReadTime", 0.0)
                    putBoolean("isAvailable", syncService.isHealthConnectAvailable())
                    putBoolean("isInstalled", syncService.isHealthConnectInstalled())
                }

                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("INFO_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for RN event emitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for RN event emitter
    }

    private fun sendEvent(eventName: String, params: WritableMap?) {
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    override fun onCatalystInstanceDestroy() {
        super.onCatalystInstanceDestroy()
        reactApplicationContext.removeActivityEventListener(this)
        permissionPromise = null
        scope.cancel()
    }
}

/**
 * HCSyncModule ReactPackage
 */
class HCSyncPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(HCSyncModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
