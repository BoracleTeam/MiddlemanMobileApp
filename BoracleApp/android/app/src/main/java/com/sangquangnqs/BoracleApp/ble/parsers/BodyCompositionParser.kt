package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Body Composition Parser (UUID: 0x2A9C)
 * INDICATE mode - spot check measurement
 *
 * Returns weight, height based on feature flags
 */
class BodyCompositionParser : BleCharacteristicParser {
    override val primaryMetricType: String = "WEIGHT"
    override val subscriptionType: SubscriptionType = SubscriptionType.INDICATE

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 10) return emptyList()

        val metrics = mutableListOf<ParsedMetric>()
        val features = BleByteUtils.readUint16LE(data, 0) ?: return emptyList()

        var offset = 2

        // Height (if present)
        if ((features and 0x01) != 0 && offset + 2 <= data.size) {
            val height = BleByteUtils.readIeee11073Float(data, offset)
            height?.let { metrics.add(ParsedMetric("HEIGHT", it, "m")) }
            offset += 2
        }

        // Weight (if present)
        if ((features and 0x02) != 0 && offset + 2 <= data.size) {
            val weight = BleByteUtils.readIeee11073Float(data, offset)
            weight?.let { metrics.add(ParsedMetric("WEIGHT", it, "kg")) }
        }

        return metrics
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a9c-0000-1000-8000-00805f9b34fb")
    }
}
