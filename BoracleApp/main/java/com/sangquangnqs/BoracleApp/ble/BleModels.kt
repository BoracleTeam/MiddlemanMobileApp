package com.sangquangnqs.BoracleApp.ble

import com.sangquangnqs.BoracleApp.ble.BleConstants.MIN_RECONNECT_DELAY_MS

/**
 * Parsed metric result from characteristic data
 */
data class ParsedMetric(
    val type: String,
    val value: Float,
    val unit: String = ""
)

/**
 * Data point for native buffer
 */
data class BleDataPoint(
    val mac: String,
    val type: String,
    val value: Float,
    val timestamp: Long,
    val unit: String = ""
)

/**
 * BLE Device State
 */
class BleDeviceState {
    var id: String = ""
    var name: String = ""
    var isEnabled: Boolean = true
    var status: ConnectionStatus = ConnectionStatus.DISCONNECTED
    var isConnected: Boolean = false

    val lastMetrics: MutableMap<String, Float> = mutableMapOf()

    var lastSeen: Long = 0
    var connectedAt: Long = 0
    var stabilizedAt: Long = 0
    var retryCount: Int = 0
    var lastErrorTime: Long = 0
    var lastDisconnectTime: Long = 0
    var reconnectAttempts: Int = 0
    var currentBackoffMs: Long = MIN_RECONNECT_DELAY_MS
    var isInGracePeriod: Boolean = false
    var gracePeriodEndTime: Long = 0
    var lastBroadcastTime: Long = 0

    fun updateMetric(type: String, value: Float) {
        lastMetrics[type] = value
    }

    fun getMetric(type: String): Float {
        return lastMetrics[type] ?: 0f
    }
}

/**
 * BLE Device Info (for database queries)
 */
data class BleDeviceInfo(val id: String, val name: String, val isEnabled: Boolean)
