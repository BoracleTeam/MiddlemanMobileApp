package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Continuous Glucose Measurement Parser (UUID: 0x2AA7)
 * NOTIFY mode - continuous monitoring
 */
class CgmParser : BleCharacteristicParser {
    override val primaryMetricType: String = "CGM"
    override val subscriptionType: SubscriptionType = SubscriptionType.NOTIFY

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 2) return emptyList()

        val metrics = mutableListOf<ParsedMetric>()
        val flags = data[0].toInt()
        var offset = 1

        // Session Start Time (7 bytes)
        offset += 7

        // Session Run Time (uint24 - 3 bytes)
        if (offset + 3 <= data.size) offset += 3

        // Glucose Concentration (SFLOAT - 2 bytes)
        if (offset + 2 <= data.size) {
            val glucose = BleByteUtils.readIeee11073Float(data, offset)
            glucose?.let {
                val isMolPerL = (flags and 0x04) == 0
                if (isMolPerL) {
                    metrics.add(ParsedMetric("CGM_GLUCOSE", it, "mmol/L"))
                } else {
                    metrics.add(ParsedMetric("CGM_GLUCOSE", it * 1000f, "mg/dL"))
                }
            }
            offset += 2
        }

        // Glucose Concentration Trend (optional)
        if ((flags and 0x01) != 0 && offset + 2 <= data.size) {
            val trend = BleByteUtils.readIeee11073Float(data, offset)
            trend?.let { metrics.add(ParsedMetric("CGM_TREND", it, "mmol/L")) }
        }

        return metrics
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002aa7-0000-1000-8000-00805f9b34fb")
    }
}
