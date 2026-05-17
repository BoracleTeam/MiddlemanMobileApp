package com.sangquangnqs.BoracleApp.healthconnect

import android.content.Context
import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.ReactPackage
import com.facebook.react.uimanager.ViewManager
import com.sangquangnqs.BoracleApp.HealthDBModule
import kotlinx.coroutines.*

/**
 * HCSyncModule - React Native Bridge cho Health Connect Reader
 *
 * CHÚ Ý: Health Connect SDK hiện tại đang disable do API thay đổi.
 *
 * TODO: Update Health Connect integration
 */
class HCSyncModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val NAME = "HCSyncModule"
        private const val TAG = "HCSyncModule"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val syncService = HCSyncService.getInstance(reactContext)
    private val notificationHelper = HCSyncNotificationHelper

    override fun getName(): String = NAME

    init {
        // Create notification channels
        notificationHelper.createNotificationChannels(reactContext)
    }

    /**
     * Kiểm tra Health Connect có available không
     */
    @ReactMethod
    fun isAvailable(promise: Promise) {
        promise.resolve(syncService.isHealthConnectAvailable())
    }

    /**
     * Kiểm tra Health Connect đã installed chưa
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
                promise.resolve(false)
            } catch (e: Exception) {
                promise.reject("PERMISSION_CHECK_ERROR", e.message)
            }
        }
    }

    /**
     * Request permissions - mở Health Connect app để user grant
     */
    @ReactMethod
    fun requestPermissions(promise: Promise) {
        scope.launch {
            try {
                syncService.requestPermissions(null)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("PERMISSION_ERROR", e.message)
            }
        }
    }

    /**
     * Read & Store: Đọc HC → Room → Notification
     */
    @ReactMethod
    fun readAndStore(promise: Promise) {
        scope.launch {
            try {
                sendEvent("onReadStarted", Arguments.createMap().apply {
                    putDouble("timestamp", System.currentTimeMillis().toDouble())
                })

                syncService.sync(object : HCSyncService.ReadCallback {
                    override fun onReadStart() {
                        sendEvent("onReadProgress", Arguments.createMap().apply {
                            putString("stage", "reading")
                            putInt("current", 0)
                        })
                    }

                    override fun onReadProgress(current: Int, total: Int) {
                        sendEvent("onReadProgress", Arguments.createMap().apply {
                            putString("stage", "storing")
                            putInt("current", current)
                            putInt("total", total)
                        })
                    }

                    override fun onReadComplete(count: Int) {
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
                    }

                    override fun onReadError(error: String) {
                        sendEvent("onReadError", Arguments.createMap().apply {
                            putString("error", error)
                        })
                    }
                })

                val resultMap = Arguments.createMap().apply {
                    putInt("recordCount", 0)
                    putString("error", "Health Connect is currently disabled")
                }
                promise.resolve(resultMap)

            } catch (e: Exception) {
                Log.e(TAG, "Read failed", e)
                promise.reject("READ_ERROR", e.message)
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
            promise.resolve(0.0)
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
