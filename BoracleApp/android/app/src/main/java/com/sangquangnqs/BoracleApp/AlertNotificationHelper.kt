package com.sangquangnqs.BoracleApp

import android.app.*
import android.content.Context
import android.os.Build
import android.util.Log
import java.util.concurrent.ConcurrentHashMap

/**
 * AlertNotificationHelper — hiển thị notification có cooldown.
 *
 * Chỉ có một API công khai: fire().
 * Caller tự build title/body và cung cấp cooldownKey duy nhất.
 */
object AlertNotificationHelper {

    private const val TAG = "AlertNotificationHelper"
    const val ALERT_CHANNEL_ID = "boracle_health_alerts"
    const val DEFAULT_COOLDOWN_MS = 5 * 60 * 1000L

    private val lastAlertTime = ConcurrentHashMap<String, Long>()

    fun createAlertChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                ALERT_CHANNEL_ID,
                "Health Alerts",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Cảnh báo chỉ số sức khỏe bất thường và trạng thái thiết bị"
                enableLights(true)
                enableVibration(true)
                setShowBadge(true)
            }
            context.getSystemService(NotificationManager::class.java)
                .createNotificationChannel(channel)
        }
    }

    /**
     * Bắn notification, bỏ qua nếu vẫn trong cooldown.
     *
     * @param cooldownKey  key duy nhất để track cooldown, VD: "$deviceId/heart_rate"
     * @param notifId      Android notification ID — caller tự tính để tránh đè nhau
     * @param cooldownMs   thời gian chờ tối thiểu giữa 2 lần hiện cùng alert
     */
    fun resetCooldown(cooldownKey: String) {
        lastAlertTime.remove(cooldownKey)
    }

    fun fire(
        context: Context,
        cooldownKey: String,
        notifId: Int,
        title: String,
        body: String,
        cooldownMs: Long = DEFAULT_COOLDOWN_MS
    ) {
        val now = System.currentTimeMillis()
        if ((lastAlertTime[cooldownKey] ?: 0L) + cooldownMs > now) return
        lastAlertTime[cooldownKey] = now

        val pendingIntent = PendingIntent.getActivity(
            context, 0,
            context.packageManager.getLaunchIntentForPackage(context.packageName),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, ALERT_CHANNEL_ID)
                .setContentTitle(title)
                .setContentText(body)
                .setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentIntent(pendingIntent)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_ALARM)
                .build()
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
                .setContentTitle(title)
                .setContentText(body)
                .setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentIntent(pendingIntent)
                .setAutoCancel(true)
                .setPriority(Notification.PRIORITY_HIGH)
                .build()
        }

        context.getSystemService(NotificationManager::class.java).notify(notifId, notification)
        Log.i(TAG, "fire: id=$notifId '$title'")
    }
}
