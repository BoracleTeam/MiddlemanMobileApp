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
import androidx.work.*
import com.sangquangnqs.BoracleApp.MainActivity
import java.util.concurrent.TimeUnit

/**
 * HCReminderWorker - Nhắc user mở app để đọc dữ liệu Health Connect mới
 *
 * Android không cho phép đọc HC từ background (< Android 14).
 * Worker chạy mỗi 1 giờ, kiểm tra last_read_time trong SharedPreferences.
 * Nếu chưa đọc HC trong 4 giờ → show notification → user mở app → HC sync tự động.
 */
class HCReminderWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    companion object {
        private const val TAG = "HCReminderWorker"
        private const val WORK_NAME = "HC_Sync_Reminder"

        // Channel IDs
        private const val CHANNEL_ID = "hc_reminder"
        private const val NOTIFICATION_ID = 2001

        // Reminder interval (1 giờ)
        private const val REMINDER_INTERVAL_HOURS = 1L

        // Nhắc khi chưa đọc HC trong 4 giờ
        private const val HOURS_BEFORE_REMIND = 4L

        /**
         * Schedule reminder worker
         */
        fun schedule(context: Context) {
            Log.d(TAG, "Scheduling HC reminder worker")
            
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.NOT_REQUIRED)
                .setRequiresBatteryNotLow(false)
                .build()

            val workRequest = PeriodicWorkRequestBuilder<HCReminderWorker>(
                REMINDER_INTERVAL_HOURS, TimeUnit.HOURS
            )
                .setConstraints(constraints)
                .setInitialDelay(REMINDER_INTERVAL_HOURS, TimeUnit.HOURS)
                .addTag(WORK_NAME)
                .build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                workRequest
            )
            
            Log.d(TAG, "HC reminder worker scheduled")
        }

        /**
         * Cancel reminder worker
         */
        fun cancel(context: Context) {
            Log.d(TAG, "Cancelling HC reminder worker")
            WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
        }
    }

    override suspend fun doWork(): Result {
        Log.d(TAG, "Running HC reminder check")

        try {
            if (shouldRemind()) {
                Log.d(TAG, "HC data stale, showing reminder")
                showReminderNotification()
            } else {
                Log.d(TAG, "HC data fresh enough, skipping notification")
            }

            return Result.success()

        } catch (e: Exception) {
            Log.e(TAG, "Reminder check failed", e)
            return Result.failure()
        }
    }

    // Nhắc khi chưa đọc HC trong HOURS_BEFORE_REMIND giờ
    private fun shouldRemind(): Boolean {
        val prefs = applicationContext.getSharedPreferences("hc_sync_prefs", Context.MODE_PRIVATE)
        val lastReadTime = prefs.getLong("last_read_time", 0L)
        if (lastReadTime == 0L) return true
        val hoursSinceLastRead = (System.currentTimeMillis() - lastReadTime) / (1000L * 60 * 60)
        return hoursSinceLastRead >= HOURS_BEFORE_REMIND
    }

    private fun showReminderNotification() {
        try {
            createNotificationChannel()

            val openAppIntent = Intent(applicationContext, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingIntent = PendingIntent.getActivity(
                applicationContext, 0, openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle("Cập nhật sức khỏe")
                .setContentText("Mở app để đồng bộ dữ liệu Health Connect mới nhất")
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(pendingIntent)
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .build()

            NotificationManagerCompat.from(applicationContext)
                .notify(NOTIFICATION_ID, notification)

            Log.d(TAG, "Reminder notification shown")
        } catch (e: Exception) {
            Log.e(TAG, "Error showing notification", e)
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val notificationManager = applicationContext
                .getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Health Connect Reminder",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Nhắc nhở đồng bộ dữ liệu Health Connect"
                enableVibration(true)
            }
            
            notificationManager.createNotificationChannel(channel)
        }
    }
}
