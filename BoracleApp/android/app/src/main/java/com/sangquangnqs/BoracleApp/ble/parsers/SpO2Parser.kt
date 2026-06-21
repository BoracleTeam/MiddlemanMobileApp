package com.sangquangnqs.BoracleApp.ble.parsers

import android.util.Log
import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * SpO2 Continuous Measurement Parser (UUID: 0x2A5F)
 * NOTIFY mode - continuous monitoring
 */
class SpO2Parser : BleCharacteristicParser {
    override val primaryMetricType: String = "SPO2"
    override val subscriptionType: SubscriptionType = SubscriptionType.NOTIFY

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 4) return emptyList()

        val metrics = mutableListOf<ParsedMetric>()
        val flags = data[0].toInt()
        var offset = 1

        // SpO2 Normal/Continuous (SFLOAT - 2 bytes)
        val spo2 = BleByteUtils.readIeee11073Float(data, offset)
        spo2?.let {
            if (it >= 0 && it <= 100) {
                metrics.add(ParsedMetric("SPO2", it, "%"))
            }
        }
        offset += 2

        // Pulse Rate (SFLOAT - 2 bytes)
        if (offset + 2 <= data.size) {
            val pulseRate = BleByteUtils.readIeee11073Float(data, offset)
            pulseRate?.let {
                if (it in 20f..300f) {
                    metrics.add(ParsedMetric("PULSE_RATE", it, "bpm"))
                }
            }
            offset += 2
        }

        // Bit 1 (0x02): SpO2PR-Device and Sensor Status field present
        // Chứa các cờ lỗi đo như sensor displaced, low perfusion, pulse search...
        var spo2Quality: Float? = null
        val hasDeviceSensorStatus = (flags and 0x02) != 0
        if (hasDeviceSensorStatus && offset + 2 <= data.size) {
            val statusWord = BleByteUtils.readUint16LE(data, offset)
            statusWord?.let { sw ->
                val measuring          = (sw and 0x0020) == 0  // Bit 5: 0 = measuring OK
                val sensorDisplaced    = (sw and 0x0008) != 0  // Bit 3
                val lowPerfusion       = (sw and 0x0010) != 0  // Bit 4
                val poorSignal         = (sw and 0x0004) != 0  // Bit 2

                spo2Quality = (1.0f
                    - (if (!measuring)       0.5f else 0f)
                    - (if (sensorDisplaced)  0.4f else 0f)
                    - (if (lowPerfusion)     0.2f else 0f)
                    - (if (poorSignal)       0.2f else 0f)
                ).coerceAtLeast(0.1f)

                val spo2Val = metrics.find { it.type == "SPO2" }?.value
                val pulseVal = metrics.find { it.type == "PULSE_RATE" }?.value
                Log.d("BleQuality", buildString {
                    append("[SpO2] flags=0x%02X statusWord=0x%04X".format(flags, sw))
                    append(" | SpO2=${spo2Val}% pulse=${pulseVal}bpm")
                    append(" | measuring=$measuring sensorDisplaced=$sensorDisplaced lowPerfusion=$lowPerfusion poorSignal=$poorSignal")
                    append(" | quality=%.2f".format(spo2Quality))
                    if (!measuring || sensorDisplaced || lowPerfusion || poorSignal) {
                        val deductions = buildList {
                            if (!measuring)      add("notMeasuring-0.5")
                            if (sensorDisplaced) add("sensorDisplaced-0.4")
                            if (lowPerfusion)    add("lowPerfusion-0.2")
                            if (poorSignal)      add("poorSignal-0.2")
                        }
                        append(" (deductions: ${deductions.joinToString(", ")})")
                    }
                })
            }
        }

        if (spo2Quality == null) {
            val spo2Val = metrics.find { it.type == "SPO2" }?.value
            Log.d("BleQuality", "[SpO2] flags=0x%02X | SpO2=${spo2Val}%% | status_present=false → no quality flag, will use brand-tier default".format(flags))
        }

        if (spo2Quality != null) {
            for (i in metrics.indices) {
                if (metrics[i].type == "SPO2" || metrics[i].type == "PULSE_RATE") {
                    metrics[i] = metrics[i].copy(qualityScore = spo2Quality)
                }
            }
        }

        return metrics
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a5f-0000-1000-8000-00805f9b34fb")
    }
}
