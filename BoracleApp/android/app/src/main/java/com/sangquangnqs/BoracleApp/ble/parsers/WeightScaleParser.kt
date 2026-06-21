package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Weight Measurement Parser (UUID: 0x2A98)
 * INDICATE mode - spot check measurement
 */
class WeightScaleParser : BleCharacteristicParser {
    override val primaryMetricType: String = "WEIGHT"
    override val subscriptionType: SubscriptionType = SubscriptionType.INDICATE

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 2) return emptyList()

        val metrics = mutableListOf<ParsedMetric>()
        val flags = data[0].toInt()
        var offset = 1

        // Weight (SFLOAT - 2 bytes)
        if (offset + 2 <= data.size) {
            val weight = BleByteUtils.readIeee11073Float(data, offset)
            weight?.let {
                val isImperial = (flags and 0x01) != 0
                if (isImperial) {
                    metrics.add(ParsedMetric("WEIGHT", it, "lbs"))
                } else {
                    metrics.add(ParsedMetric("WEIGHT", it, "kg"))
                }
            }
            offset += 2
        }

        // Timestamp (7 bytes, optional)
        if ((flags and 0x02) != 0) offset += 7

        // BMI (SFLOAT, optional)
        if ((flags and 0x04) != 0 && offset + 2 <= data.size) {
            val bmi = BleByteUtils.readIeee11073Float(data, offset)
            bmi?.let { metrics.add(ParsedMetric("BMI", it, "kg/m²")) }
        }

        return metrics
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a98-0000-1000-8000-00805f9b34fb")
    }
}
