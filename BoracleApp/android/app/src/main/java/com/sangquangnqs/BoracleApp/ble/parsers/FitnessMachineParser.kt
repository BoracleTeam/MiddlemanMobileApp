package com.sangquangnqs.BoracleApp.ble.parsers

import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Fitness Machine Data Parser
 * NOTIFY mode - continuous monitoring
 */
class FitnessMachineParser : BleCharacteristicParser {
    override val primaryMetricType: String = "FITNESS_MACHINE"
    override val subscriptionType: SubscriptionType = SubscriptionType.NOTIFY

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 2) return emptyList()

        val metrics = mutableListOf<ParsedMetric>()
        val flags = BleByteUtils.readUint16LE(data, 0) ?: 0
        var offset = 2

        // Instantaneous Speed (optional)
        if ((flags and 0x01) != 0 && offset + 2 <= data.size) {
            val speed = BleByteUtils.readUint16LE(data, offset) ?: 0
            metrics.add(ParsedMetric("MACHINE_SPEED", speed / 100f, "m/s"))
            offset += 2
        }

        // Instantaneous Power (optional)
        if ((flags and 0x20) != 0 && offset + 2 <= data.size) {
            val power = BleByteUtils.readInt16LE(data, offset)
            power?.let { metrics.add(ParsedMetric("MACHINE_POWER", it.toFloat(), "W")) }
        }

        return metrics
    }

    companion object {
        // Fitness Machine Data UUIDs
        val TREADMILL = UUID.fromString("00002acd-0000-1000-8000-00805f9b34fb")
        val CROSS_TRAINER = UUID.fromString("00002ace-0000-1000-8000-00805f9b34fb")
        val STEP_CLIMBER = UUID.fromString("00002acf-0000-1000-8000-00805f9b34fb")
        val STAIR_CLIMBER = UUID.fromString("00002ad0-0000-1000-8000-00805f9b34fb")
        val ROWER = UUID.fromString("00002ad1-0000-1000-8000-00805f9b34fb")
        val INDOOR_BIKE = UUID.fromString("00002ad2-0000-1000-8000-00805f9b34fb")
    }
}
