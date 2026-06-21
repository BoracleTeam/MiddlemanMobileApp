package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Cycling Speed and Cadence Measurement Parser (UUID: 0x2A5B)
 * NOTIFY mode - continuous monitoring
 */
class CyclingSpeedCadenceParser : BleCharacteristicParser {
    override val primaryMetricType: String = "CYCLING_SPEED"
    override val subscriptionType: SubscriptionType = SubscriptionType.NOTIFY

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 1) return emptyList()

        val metrics = mutableListOf<ParsedMetric>()
        val flags = data[0].toInt()
        var offset = 1

        // Wheel Revolution Data (optional)
        if ((flags and 0x01) != 0 && offset + 6 <= data.size) {
            val wheelRevs = BleByteUtils.readUint32LE(data, offset) ?: 0L
            metrics.add(ParsedMetric("WHEEL_REVOLUTIONS", wheelRevs.toFloat(), "rev"))
            offset += 6
        }

        // Crank Revolution Data (optional)
        if ((flags and 0x02) != 0 && offset + 4 <= data.size) {
            val crankRevs = BleByteUtils.readUint16LE(data, offset) ?: 0
            metrics.add(ParsedMetric("CRANK_REVOLUTIONS", crankRevs.toFloat(), "rev"))
        }

        return metrics
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a5b-0000-1000-8000-00805f9b34fb")
    }
}
