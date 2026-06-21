package com.sangquangnqs.BoracleApp.healthconnect

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.sangquangnqs.BoracleApp.MainActivity
import com.sangquangnqs.BoracleApp.R

/**
 * HCSyncNotificationHelper
 * 
 * Tạo notification native khi sync HealthConnect
 * Channel: "hc_sync" - Health Connect Sync Notifications
 */
object HCSyncNotificationHelper {

    private const val TAG = "HCSyncNotification"
    
    // Channel IDs
    const val CHANNEL_ID_SYNC = "hc_sync"
    const val CHANNEL_ID_ERROR = "hc_sync_error"
    
    // Notification IDs
    const val NOTIFICATION_ID_SYNC_PROGRESS = 1001
    const val NOTIFICATION_ID_SYNC_COMPLETE = 1002
    const val NOTIFICATION_ID_SYNC_ERROR = 1003
    const val NOTIFICATION_ID_SYNC_FOREGROUND = 1004

    /**
     * Tạo notification channels (Android 8.0+)
     */
    fun createNotificationChannels(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

            // Sync progress channel - low importance
            val syncChannel = NotificationChannel(
                CHANNEL_ID_SYNC,
                "Health Connect Sync",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Notifications for Health Connect sync progress"
                setShowBadge(false)
                enableVibration(false)
                setSound(null, null)
            }

            // Error channel - high importance
            val errorChannel = NotificationChannel(
                CHANNEL_ID_ERROR,
                "Sync Errors",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Notifications for sync errors"
                enableVibration(true)
            }

            notificationManager.createNotificationChannels(listOf(syncChannel, errorChannel))
            Log.d(TAG, "Notification channels created")
        }
    }

    /**
     * Tạo intent để mở app khi tap notification
     */
    private fun createPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("navigate_to", "healthconnect")
        }
        
        return PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    /**
     * Hiển thị notification đang sync
     * @param totalRecords Tổng số records cần sync (0 = chưa đếm được)
     */
    fun showSyncProgressNotification(context: Context, totalRecords: Int) {
        try {
            val contentText = if (totalRecords > 0) {
                "Đang đồng bộ $totalRecords bản ghi..."
            } else {
                "Đang đồng bộ dữ liệu sức khỏe..."
            }

            val builder = NotificationCompat.Builder(context, CHANNEL_ID_SYNC)
                .setSmallIcon(android.R.drawable.ic_popup_sync)
                .setContentTitle("Boracle Sync")
                .setContentText(contentText)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setOngoing(true)
                .setProgress(0, 0, true)
                .setContentIntent(createPendingIntent(context))
                .setAutoCancel(false)

            NotificationManagerCompat.from(context)
                .notify(NOTIFICATION_ID_SYNC_PROGRESS, builder.build())

            Log.d(TAG, "Showing sync progress notification for $totalRecords records")
        } catch (e: Exception) {
            Log.e(TAG, "Error showing progress notification", e)
        }
    }

    /**
     * Hiển thị notification sync thành công
     */
    fun showSyncCompleteNotification(context: Context, syncedCount: Int, failedCount: Int = 0) {
        try {
            val notificationManager = NotificationManagerCompat.from(context)
            
            // Xóa notification progress trước
            notificationManager.cancel(NOTIFICATION_ID_SYNC_PROGRESS)

            val contentText = when {
                failedCount > 0 -> "Đã tải $syncedCount bản ghi lên server, $failedCount thất bại"
                syncedCount > 0 -> "Đã tải $syncedCount bản ghi lên server thành công"
                else -> "Không có dữ liệu mới để tải lên server"
            }

            val builder = NotificationCompat.Builder(context, CHANNEL_ID_SYNC)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("Tải dữ liệu lên server hoàn tất")
                .setContentText(contentText)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true)
                .setContentIntent(createPendingIntent(context))
                .setTimeoutAfter(10_000) // Auto dismiss sau 10s

            NotificationManagerCompat.from(context)
                .notify(NOTIFICATION_ID_SYNC_COMPLETE, builder.build())
            
            Log.d(TAG, "Showing sync complete notification: $syncedCount synced, $failedCount failed")
        } catch (e: Exception) {
            Log.e(TAG, "Error showing complete notification", e)
        }
    }

    /**
     * Hiển thị notification lỗi sync
     */
    fun showSyncErrorNotification(context: Context, errorMessage: String) {
        try {
            val notificationManager = NotificationManagerCompat.from(context)
            
            // Xóa notification progress trước
            notificationManager.cancel(NOTIFICATION_ID_SYNC_PROGRESS)

            val truncatedError = if (errorMessage.length > 100) {
                errorMessage.take(100) + "..."
            } else {
                errorMessage
            }

            val builder = NotificationCompat.Builder(context, CHANNEL_ID_ERROR)
                .setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentTitle("Lỗi tải dữ liệu lên server")
                .setContentText(truncatedError)
                .setStyle(NotificationCompat.BigTextStyle()
                    .bigText(truncatedError))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(createPendingIntent(context))
                .setTimeoutAfter(30_000) // Auto dismiss sau 30s

            NotificationManagerCompat.from(context)
                .notify(NOTIFICATION_ID_SYNC_ERROR, builder.build())
            
            Log.d(TAG, "Showing sync error notification: $errorMessage")
        } catch (e: Exception) {
            Log.e(TAG, "Error showing error notification", e)
        }
    }

    /**
     * Hiển thị notification foreground service
     */
    fun showForegroundNotification(context: Context, message: String) {
        try {
            val builder = NotificationCompat.Builder(context, CHANNEL_ID_SYNC)
                .setSmallIcon(android.R.drawable.ic_popup_sync)
                .setContentTitle("Boracle")
                .setContentText(message)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setOngoing(true)
                .setContentIntent(createPendingIntent(context))

            NotificationManagerCompat.from(context)
                .notify(NOTIFICATION_ID_SYNC_FOREGROUND, builder.build())
        } catch (e: Exception) {
            Log.e(TAG, "Error showing foreground notification", e)
        }
    }

    /**
     * Hiển thị notification nhắc nhở Health Connect
     * (Android không cho đọc HC khi background)
     */
    fun showReminderNotification(context: Context, pendingCount: Int) {
        try {
            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("navigate_to", "healthconnect")
                putExtra("action", "sync_hc")
            }

            val pendingIntent = PendingIntent.getActivity(
                context,
                0,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val builder = NotificationCompat.Builder(context, CHANNEL_ID_SYNC)
                .setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle("Nhắc đồng bộ Health Connect")
                .setContentText("Có $pendingCount bản ghi chờ đồng bộ. Nhấn để đồng bộ ngay.")
                .setStyle(NotificationCompat.BigTextStyle()
                    .bigText("Có $pendingCount bản ghi Health Connect chờ đồng bộ lên server. Nhấn vào thông báo này để mở app và đồng bộ ngay."))
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setContentIntent(pendingIntent)
                .setAutoCancel(true)
                .setTimeoutAfter(30_000)

            NotificationManagerCompat.from(context)
                .notify(NOTIFICATION_ID_SYNC_ERROR + 1, builder.build())

            Log.d(TAG, "Reminder notification shown for $pendingCount pending records")
        } catch (e: Exception) {
            Log.e(TAG, "Error showing reminder notification", e)
        }
    }

    /**
     * Xóa tất cả notifications
     */
    fun cancelAllNotifications(context: Context) {
        try {
            val notificationManager = NotificationManagerCompat.from(context)
            notificationManager.cancel(NOTIFICATION_ID_SYNC_PROGRESS)
            notificationManager.cancel(NOTIFICATION_ID_SYNC_COMPLETE)
            notificationManager.cancel(NOTIFICATION_ID_SYNC_ERROR)
            notificationManager.cancel(NOTIFICATION_ID_SYNC_FOREGROUND)
            Log.d(TAG, "All notifications cancelled")
        } catch (e: Exception) {
            Log.e(TAG, "Error cancelling notifications", e)
        }
    }

    /**
     * Xóa notification progress
     */
    fun cancelProgressNotification(context: Context) {
        try {
            NotificationManagerCompat.from(context)
                .cancel(NOTIFICATION_ID_SYNC_PROGRESS)
        } catch (e: Exception) {
            Log.e(TAG, "Error cancelling progress notification", e)
        }
    }
}
