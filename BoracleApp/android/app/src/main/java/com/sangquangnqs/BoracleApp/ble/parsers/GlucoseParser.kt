package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Glucose Measurement Parser (UUID: 0x2A18)
 * INDICATE mode - spot check measurement
 */
class GlucoseParser : BleCharacteristicParser {
    override val primaryMetricType: String = "BLOOD_GLUCOSE"
    override val subscriptionType: SubscriptionType = SubscriptionType.INDICATE

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 3) return emptyList()

        val flags = data[0].toInt()
        var offset = 1

        // Skip sequence number (1 byte)
        offset++

        // Skip base time (7 bytes)
        offset += 7

        // Time Offset (optional)
        if ((flags and 0x01) != 0) offset += 2

        // Glucose Concentration (SFLOAT - 2 bytes)
        if (offset + 2 <= data.size) {
            val glucose = BleByteUtils.readIeee11073Float(data, offset)
            glucose?.let {
                val isMolPerL = (flags and 0x04) != 0
                if (isMolPerL) {
                    return listOf(ParsedMetric("BLOOD_GLUCOSE", it, "mmol/L"))
                } else {
                    val mgPerDl = it * 100000f
                    return listOf(ParsedMetric("BLOOD_GLUCOSE", mgPerDl, "mg/dL"))
                }
            }
        }

        return emptyList()
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a18-0000-1000-8000-00805f9b34fb")
    }
}
