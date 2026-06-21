package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.ParsedMetric

/**
 * BLE Characteristic Parser Interface
 * GC-Optimized: Returns List<ParsedMetric> to handle multiple values per packet
 */
interface BleCharacteristicParser {
    /** Primary metric type for this characteristic */
    val primaryMetricType: String

    /** How to subscribe to this characteristic */
    val subscriptionType: SubscriptionType

    /**
     * Parse raw bytes into metrics
     * Can return multiple metrics (e.g., Heart Rate + RR-Intervals)
     */
    fun parse(data: ByteArray): List<ParsedMetric>
}

/**
 * BLE Subscription Types
 * Determines how the app interacts with each characteristic
 */
enum class SubscriptionType {
    NOTIFY,      // Characteristic sends data without acknowledgment
    INDICATE,    // Characteristic sends data WITH acknowledgment (reliable)
    READ,        // App actively requests data
    READ_NOTIFY  // Read initial value, then listen for notifications
}
