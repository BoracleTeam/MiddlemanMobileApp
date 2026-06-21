package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Cycling Power Measurement Parser (UUID: 0x2A63)
 * NOTIFY mode - continuous monitoring
 */
class CyclingPowerParser : BleCharacteristicParser {
    override val primaryMetricType: String = "CYCLING_POWER"
    override val subscriptionType: SubscriptionType = SubscriptionType.NOTIFY

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 4) return emptyList()

        val metrics = mutableListOf<ParsedMetric>()
        val flags = BleByteUtils.readUint16LE(data, 0) ?: 0
        var offset = 2

        // Instantaneous Power (int16, W)
        if (offset + 2 <= data.size) {
            val power = BleByteUtils.readInt16LE(data, offset)
            if (power != null) {
                metrics.add(ParsedMetric("CYCLING_POWER", power.toFloat(), "W"))
            }
            offset += 2
        }

        // Pedal Power Balance (optional)
        if ((flags and 0x01) != 0 && offset < data.size) {
            val balance = (data[offset].toInt() and 0xFF) * 0.5f
            metrics.add(ParsedMetric("PEDAL_BALANCE", balance, "%"))
        }

        return metrics
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a63-0000-1000-8000-00805f9b34fb")
    }
}
