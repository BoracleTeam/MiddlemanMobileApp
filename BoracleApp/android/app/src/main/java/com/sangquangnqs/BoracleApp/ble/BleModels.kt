package com.sangquangnqs.BoracleApp.ble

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
    var isRegistered: Boolean = false
    var status: ConnectionStatus = ConnectionStatus.DISCONNECTED
    var isConnected: Boolean = false
    var gattConfig: String? = null

    val lastMetrics: MutableMap<String, Float> = mutableMapOf()

    var lastSeen: Long = 0
    var connectedAt: Long = 0
    var stabilizedAt: Long = 0
    var retryCount: Int = 0
    var lastErrorTime: Long = 0
    var lastDisconnectTime: Long = 0
    var reconnectAttempts: Int = 0
    var currentBackoffMs: Long = 3000L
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
