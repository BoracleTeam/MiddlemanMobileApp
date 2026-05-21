package com.sangquangnqs.BoracleApp

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Headless JS Task Service for unified background sync
 *
 * This service is triggered by native WorkManager and runs the JS task
 * in a headless (no UI) context.
 *
 * Flow:
 * 1. WorkManager triggers BackgroundSyncWorker
 * 2. Worker starts this service
 * 3. Service runs JS Headless Task ("UnifiedBackgroundSyncTask")
 * 4. JS handler calls unifiedBackgroundSyncHandler() in BackgroundTaskManager.ts
 */
class BackgroundSyncHeadlessService : HeadlessJsTaskService() {

    companion object {
        const val TAG = "BgSyncHeadless"
        const val TASK_NAME = "UnifiedBackgroundSyncTask"
        private const val CHANNEL_ID = "background_sync_channel"
        private const val NOTIFICATION_ID = 1001
    }

    override fun onCreate() {
        super.onCreate()
        Log.d(TAG, "Service created")
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.d(TAG, "onStartCommand called")

        // Start as foreground service (required for Android 8+)
        val notification = createNotification()
        startForeground(NOTIFICATION_ID, notification)

        return super.onStartCommand(intent, flags, startId)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Background Sync",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Background health data synchronization"
                setShowBadge(false)
            }

            val notificationManager = getSystemService(NotificationManager::class.java)
            notificationManager?.createNotificationChannel(channel)
        }
    }

    private fun createNotification(): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Boracle")
            .setContentText("Syncing health data...")
            .setSmallIcon(android.R.drawable.ic_popup_sync)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build()
    }

    /**
     * Override getTaskConfig to return the HeadlessJsTaskConfig for this intent.
     * This is called by the parent class's onStartCommand.
     */
    override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
        Log.d(TAG, "getTaskConfig called with intent: ${intent?.extras?.keySet()?.joinToString() ?: "null"}")

        if (intent == null) {
            Log.w(TAG, "Null intent received")
            return null
        }

        val syncType = intent.getStringExtra("syncType") ?: "periodic"
        val timestamp = intent.getLongExtra("timestamp", System.currentTimeMillis())

        Log.d(TAG, "Creating task config: type=$syncType, timestamp=$timestamp")

        val taskData = createTaskData(syncType, timestamp)

        // timeout = 60000ms (60s), isAllowedInForeground = true (for immediate test)
        // Note: For periodic sync when app is killed, this will still work because app is in background
        return HeadlessJsTaskConfig(
            TASK_NAME,
            taskData,
            60000L,
            true  // Allow running even when app is in foreground (for testing)
        ).also {
            Log.d(TAG, "HeadlessJsTaskConfig created successfully, taskName=$TASK_NAME, isAllowedInForeground=true")
        }
    }

    private fun createTaskData(syncType: String, timestamp: Long): WritableMap {
        return Arguments.createMap().apply {
            putString("syncType", syncType)
            putDouble("timestamp", timestamp.toDouble())
        }
    }
}
