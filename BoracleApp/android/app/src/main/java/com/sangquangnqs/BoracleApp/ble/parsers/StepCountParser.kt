package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Step Count Parser (UUID: 0x2A4D)
 * READ_NOTIFY mode - cumulative step count
 */
class StepCountParser : BleCharacteristicParser {
    override val primaryMetricType: String = "STEP_COUNT"
    override val subscriptionType: SubscriptionType = SubscriptionType.READ_NOTIFY

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 4) return emptyList()
        val steps = BleByteUtils.readUint32LE(data, 0) ?: return emptyList()
        return listOf(ParsedMetric("STEP_COUNT", steps.toFloat(), "steps"))
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a4d-0000-1000-8000-00805f9b34fb")
    }
}
