package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * SpO2 Spot Check Measurement Parser (UUID: 0x2A5E)
 * INDICATE mode - spot check measurement
 */
class SpO2SpotCheckParser : BleCharacteristicParser {
    override val primaryMetricType: String = "SPO2"
    override val subscriptionType: SubscriptionType = SubscriptionType.INDICATE

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 4) return emptyList()

        val metrics = mutableListOf<ParsedMetric>()
        val flags = BleByteUtils.readUint16LE(data, 0) ?: 0
        var offset = 2

        // SpO2 (SFLOAT - 2 bytes)
        if (offset + 2 <= data.size) {
            val spo2 = BleByteUtils.readIeee11073Float(data, offset)
            spo2?.let {
                if (it >= 0 && it <= 100) {
                    metrics.add(ParsedMetric("SPO2", it, "%"))
                }
            }
            offset += 2
        }

        // Quality (uint8, optional)
        if ((flags and 0x04) != 0 && offset < data.size) {
            val quality = data[offset].toInt() and 0xFF
            metrics.add(ParsedMetric("SPO2_QUALITY", quality.toFloat(), "%"))
        }

        return metrics
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a5e-0000-1000-8000-00805f9b34fb")
    }
}
