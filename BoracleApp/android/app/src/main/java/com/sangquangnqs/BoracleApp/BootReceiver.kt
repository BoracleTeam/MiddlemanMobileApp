package com.sangquangnqs.BoracleApp

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.sangquangnqs.BoracleApp.ble.BleConstants

class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context?, intent: Intent?) {
        if (intent?.action == Intent.ACTION_BOOT_COMPLETED) {
            Log.d("BootReceiver", "Boot completed, starting BLE service")

            val serviceIntent = Intent(context, BleForegroundService::class.java).apply {
                action = BleConstants.ACTION_START
                // Service will auto-load devices from SQLite in onCreate
            }

            try {
                context?.startForegroundService(serviceIntent)
                Log.d("BootReceiver", "BLE service started successfully")
            } catch (e: Exception) {
                Log.e("BootReceiver", "Failed to start BLE service", e)
            }
        }
    }
}
