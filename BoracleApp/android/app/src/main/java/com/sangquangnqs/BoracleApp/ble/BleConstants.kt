package com.sangquangnqs.BoracleApp.ble

import java.util.*

/**
 * BleConstants - BLE Service Constants
 *
 * Chứa tất cả constants, UUIDs, Intent Actions, và timing constants
 */
object BleConstants {

    const val TAG = "BleForegroundService"
    const val CHANNEL_ID = "ble_foreground_channel"
    const val NOTIFICATION_ID = 1001

    // ═════════════════════════════════════════════════════════════════════════════
    // Intent Actions
    // ═════════════════════════════════════════════════════════════════════════════
    const val ACTION_START = "com.sangquangnqs.action.START_BLE"
    const val ACTION_STOP = "com.sangquangnqs.action.STOP_BLE"
    const val ACTION_CONNECT = "com.sangquangnqs.action.CONNECT"
    const val ACTION_DISCONNECT = "com.sangquangnqs.action.DISCONNECT"
    const val ACTION_SCAN = "com.sangquangnqs.action.SCAN"
    const val ACTION_STOP_SCAN = "com.sangquangnqs.action.STOP_SCAN"
    const val ACTION_ENABLE_DEVICE = "com.sangquangnqs.action.ENABLE_DEVICE"
    const val ACTION_DISABLE_DEVICE = "com.sangquangnqs.action.DISABLE_DEVICE"
    const val ACTION_ADD_DEVICE = "com.sangquangnqs.action.ADD_DEVICE"
    const val ACTION_REMOVE_DEVICE = "com.sangquangnqs.action.REMOVE_DEVICE"
    const val ACTION_GET_STATUS = "com.sangquangnqs.action.GET_STATUS"
    const val ACTION_UPDATE_DEVICES = "com.sangquangnqs.action.UPDATE_DEVICES"
    const val ACTION_START_SCAN = "com.sangquangnqs.action.START_SCAN"

    // ═════════════════════════════════════════════════════════════════════════════
    // Intent Extras
    // ═════════════════════════════════════════════════════════════════════════════
    const val EXTRA_MAC = "mac_address"
    const val EXTRA_DEVICE_NAME = "device_name"
    const val EXTRA_DEVICE_IDS = "device_ids"
    const val EXTRA_DEVICE_NAMES = "device_names"

    // ═════════════════════════════════════════════════════════════════════════════
    // BLE Standard UUIDs (Health Device Profile)
    // ═════════════════════════════════════════════════════════════════════════════
    val HEART_RATE_SERVICE: UUID = UUID.fromString("0000180d-0000-1000-8000-00805f9b34fb")
    val HEART_RATE_MEASUREMENT: UUID = UUID.fromString("00002a37-0000-1000-8000-00805f9b34fb")
    val HEART_RATE_CONTROL_POINT: UUID = UUID.fromString("00002a39-0000-1000-8000-00805f9b34fb")
    val BATTERY_SERVICE: UUID = UUID.fromString("0000180f-0000-1000-8000-00805f9b34fb")
    val BATTERY_LEVEL: UUID = UUID.fromString("00002a19-0000-1000-8000-00805f9b34fb")
    val SPO2_SERVICE: UUID = UUID.fromString("00001822-0000-1000-8000-00805f9b34fb")
    val SPO2_MEASUREMENT: UUID = UUID.fromString("00002a5f-0000-1000-8000-00805f9b34fb")
    val CLIENT_CHARACTERISTIC_CONFIG: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

    // ═════════════════════════════════════════════════════════════════════════════
    // Additional Standard UUIDs
    // ═════════════════════════════════════════════════════════════════════════════
    val STEP_COUNT: UUID = UUID.fromString("00002a4d-0000-1000-8000-00805f9b34fb")
    val BODY_COMPOSITION: UUID = UUID.fromString("00002a9c-0000-1000-8000-00805f9b34fb")
    val TEMPERATURE_MEASUREMENT: UUID = UUID.fromString("00002a6e-0000-1000-8000-00805f9b34fb")
    val TEMPERATURE_TYPE: UUID = UUID.fromString("00002a1c-0000-1000-8000-00805f9b34fb") // Also used for temperature measurement
    val BLOOD_PRESSURE_MEASUREMENT: UUID = UUID.fromString("00002a35-0000-1000-8000-00805f9b34fb")

    // ═════════════════════════════════════════════════════════════════════════════
    // Timing Constants
    // ═════════════════════════════════════════════════════════════════════════════
    const val STABILIZATION_TIME_MS = 5000L
    const val FLAPPING_GRACE_PERIOD_MS = 3000L
    const val MIN_RECONNECT_DELAY_MS = 3000L   // 3 seconds between retries
    const val MAX_RECONNECT_DELAY_MS = 5000L   // Max 5 seconds between retries
    const val MAX_RETRY_ATTEMPTS = 3  // Retry 3 times for transient errors, then switch to "out of range" mode
    const val SCAN_PERIOD_MS = 30000L
    const val STATE_BROADCAST_THROTTLE_MS = 2000L

    // ═════════════════════════════════════════════════════════════════════════════
    // Broadcast Actions
    // ═════════════════════════════════════════════════════════════════════════════
    const val BROADCAST_STATE_UPDATE = "com.sangquangnqs.BLE_STATE_UPDATE"
    const val BROADCAST_SCAN_RESULT = "com.sangquangnqs.BLE_SCAN_RESULT"
}

/**
 * Connection Status Enum
 */
enum class ConnectionStatus {
    PENDING,
    STABILIZING,
    STABLE,
    DISCONNECTING,
    DISCONNECTED,
    RECONNECTING,
    ERROR
}
