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
 * HCReminderWorker - Scheduled Notification cho Health Connect Sync
 * 
 * Android không cho phép đọc Health Connect khi background.
 * Worker này chạy định kỳ để nhắc user mở app và sync dữ liệu HC.
 * 
 * Flow:
 * 1. Worker chạy (mỗi 1-2 giờ)
 * 2. Kiểm tra pending records trong Room
 * 3. Nếu có pending → show notification nhắc user
 * 4. User tap notification → mở app → gọi HCSyncService.readAndStore()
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
            // Check pending records
            val pendingCount = checkPendingRecords()
            
            if (pendingCount > 0) {
                Log.d(TAG, "Found $pendingCount pending HC records, showing reminder")
                showReminderNotification(pendingCount)
            } else {
                Log.d(TAG, "No pending HC records, skipping notification")
            }
            
            return Result.success()
            
        } catch (e: Exception) {
            Log.e(TAG, "Reminder check failed", e)
            return Result.failure()
        }
    }

    private suspend fun checkPendingRecords(): Int {
        return try {
            val observationDao = com.sangquangnqs.BoracleApp.database.BoracleDatabase
                .getHealthObservationDao(applicationContext)
            observationDao.getUnsyncedCount()
        } catch (e: Exception) {
            Log.e(TAG, "Error checking pending records", e)
            0
        }
    }

    private fun showReminderNotification(pendingCount: Int) {
        try {
            createNotificationChannel()

            val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle("Health Connect")
                .setContentText("$pendingCount bản ghi chờ đồng bộ")
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setAutoCancel(false)
                .setOnlyAlertOnce(true)
                .build()

            NotificationManagerCompat.from(applicationContext)
                .notify(NOTIFICATION_ID, notification)

            Log.d(TAG, "Reminder notification shown for $pendingCount records")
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
