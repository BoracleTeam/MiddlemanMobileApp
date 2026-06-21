package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Running Speed and Cadence Measurement Parser (UUID: 0x2A53)
 * NOTIFY mode - continuous monitoring
 */
class RunningSpeedParser : BleCharacteristicParser {
    override val primaryMetricType: String = "RUNNING_SPEED"
    override val subscriptionType: SubscriptionType = SubscriptionType.NOTIFY

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 2) return emptyList()

        val metrics = mutableListOf<ParsedMetric>()
        val flags = data[0].toInt()
        var offset = 1

        // Instantaneous Running Speed (uint16, 0.01 m/s)
        if (offset + 2 <= data.size) {
            val speedRaw = BleByteUtils.readUint16LE(data, offset) ?: 0
            val speedMps = speedRaw / 100f
            if (speedMps > 0) {
                metrics.add(ParsedMetric("RUNNING_SPEED", speedMps, "m/s"))
                metrics.add(ParsedMetric("RUNNING_SPEED_KMH", speedMps * 3.6f, "km/h"))
            }
            offset += 2
        }

        // Instantaneous Cadence (uint8, spm)
        if (offset < data.size) {
            val cadence = data[offset].toInt() and 0xFF
            if (cadence > 0) {
                metrics.add(ParsedMetric("RUNNING_CADENCE", cadence.toFloat(), "spm"))
            }
            offset++
        }

        return metrics
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a53-0000-1000-8000-00805f9b34fb")
    }
}
