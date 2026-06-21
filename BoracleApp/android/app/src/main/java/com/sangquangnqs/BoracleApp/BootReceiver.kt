package com.sangquangnqs.BoracleApp

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.sangquangnqs.BoracleApp.ble.BleConstants
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking

class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context?, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED || context == null) return

        Log.d("BootReceiver", "Boot completed, checking registered devices")

        val macRegex = Regex("^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$")
        val hasDevices = try {
            runBlocking(Dispatchers.IO) {
                BoracleDatabase.getDeviceDao(context).getAllEnabled()
                    .any { it.mode == "BLE" || macRegex.matches(it.deviceId) }
            }
        } catch (e: Exception) {
            Log.e("BootReceiver", "DB check failed, skipping service start", e)
            false
        }

        if (!hasDevices) {
            Log.d("BootReceiver", "No registered devices, skipping BLE service start")
            return
        }

        try {
            val serviceIntent = Intent(context, BleForegroundService::class.java).apply {
                action = BleConstants.ACTION_START
            }
            context.startForegroundService(serviceIntent)
            Log.d("BootReceiver", "BLE service started")
        } catch (e: Exception) {
            Log.e("BootReceiver", "Failed to start BLE service", e)
        }
    }
}
