package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Battery Level Parser (UUID: 0x2A19)
 * READ_NOTIFY mode - read on demand and listen for changes
 */
class BatteryParser : BleCharacteristicParser {
    override val primaryMetricType: String = "BATTERY"
    override val subscriptionType: SubscriptionType = SubscriptionType.READ_NOTIFY

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.isEmpty()) return emptyList()
        val level = BleByteUtils.readUint8(data, 0) ?: return emptyList()
        // Validate range (0-100%)
        return if (level in 0..100) {
            listOf(ParsedMetric("BATTERY", level.toFloat(), "%"))
        } else {
            emptyList()
        }
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a19-0000-1000-8000-00805f9b34fb")
    }
}
