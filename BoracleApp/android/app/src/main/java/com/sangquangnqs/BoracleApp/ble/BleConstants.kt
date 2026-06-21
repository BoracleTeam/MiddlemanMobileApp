package com.sangquangnqs.BoracleApp.ble

/**
 * BleConstants - BLE Service Constants
 *
 * Chứa Intent Actions, timing constants, và ConnectionStatus enum
 */
object BleConstants {

    const val TAG = "BleForegroundService"
    const val CHANNEL_ID = "boracle_ble_channel"
    const val NOTIFICATION_ID = 1001

    // ═════════════════════════════════════════════════════════════════════════════
    // Intent Actions
    // ═════════════════════════════════════════════════════════════════════════════
    const val ACTION_START = "com.sangquangnqs.action.START_BLE"
    const val ACTION_STOP = "com.sangquangnqs.action.STOP_BLE"
    const val ACTION_CONNECT = "com.sangquangnqs.action.CONNECT"
    const val ACTION_DISCONNECT = "com.sangquangnqs.action.DISCONNECT"
    const val ACTION_DISCONNECT_ALL = "com.sangquangnqs.action.DISCONNECT_ALL"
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
    const val EXTRA_GATT_CONFIG = "gatt_config"

    // ═════════════════════════════════════════════════════════════════════════════
    // Timing Constants
    // ═════════════════════════════════════════════════════════════════════════════
    const val STABILIZATION_TIME_MS = 5000L
    const val FLAPPING_GRACE_PERIOD_MS = 3000L
    const val MIN_RECONNECT_DELAY_MS = 3000L
    const val MAX_RECONNECT_DELAY_MS = 5000L
    const val MAX_RETRY_ATTEMPTS = 3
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
    ERROR,
    REMOVED
}
