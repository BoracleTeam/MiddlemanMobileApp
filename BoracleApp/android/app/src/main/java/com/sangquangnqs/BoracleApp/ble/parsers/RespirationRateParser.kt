package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Respiration Rate Measurement Parser (UUID: 0x2A7E)
 * NOTIFY mode - continuous monitoring
 */
class RespirationRateParser : BleCharacteristicParser {
    override val primaryMetricType: String = "RESPIRATION_RATE"
    override val subscriptionType: SubscriptionType = SubscriptionType.NOTIFY

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 2) return emptyList()

        // Respiration Rate (SFLOAT - 2 bytes)
        val rate = BleByteUtils.readIeee11073Float(data, 1)
        rate?.let {
            if (it in 4f..60f) {
                return listOf(ParsedMetric("RESPIRATION_RATE", it, "br/min"))
            }
        }

        return emptyList()
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a7e-0000-1000-8000-00805f9b34fb")
    }
}
