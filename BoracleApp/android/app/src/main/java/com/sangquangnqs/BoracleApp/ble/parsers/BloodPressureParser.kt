package com.sangquangnqs.BoracleApp.ble.parsers

import android.util.Log
import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Blood Pressure Measurement Parser (UUID: 0x2A35)
 * INDICATE mode - spot check measurement
 * Note: reads values as plain uint16/10 (e.g. 1200 = 120 mmHg)
 */
class BloodPressureParser : BleCharacteristicParser {
    override val primaryMetricType: String = "BLOOD_PRESSURE"
    override val subscriptionType: SubscriptionType = SubscriptionType.INDICATE

    override fun parse(data: ByteArray): List<ParsedMetric> {
        // Minimum: flags (1) + systolic (2) + diastolic (2) + map (2) = 7 bytes
        if (data.size < 7) return emptyList()

        val metrics = mutableListOf<ParsedMetric>()
        val flags = data[0].toInt()
        var offset = 1

        // 1. Check unit (Bit 0: 0x01)
        // 0 = mmHg, 1 = kPa
        val isKpa = (flags and 0x01) != 0
        val unit = if (isKpa) "kPa" else "mmHg"

        // 2. Read Blood Pressure compound (6 bytes total)
        // Values sent as uint16 × 10 (e.g. 1200 = 120 mmHg)
        val systolic = BleByteUtils.readUint16LE(data, offset)
        if (systolic != null && systolic > 0) {
            val sysMmHg = Math.round(systolic / 10.0f)
            metrics.add(ParsedMetric("BLOOD_PRESSURE_SYSTOLIC", sysMmHg.toFloat(), unit))
            Log.d("BPParser", "Systolic raw=$systolic, mmHg=$sysMmHg, bytes=[%02X %02X]".format(data[offset], data[offset + 1]))
        }
        offset += 2

        val diastolic = BleByteUtils.readUint16LE(data, offset)
        if (diastolic != null && diastolic > 0) {
            val diaMmHg = Math.round(diastolic / 10.0f)
            metrics.add(ParsedMetric("BLOOD_PRESSURE_DIASTOLIC", diaMmHg.toFloat(), unit))
        }
        offset += 2

        val map = BleByteUtils.readUint16LE(data, offset)
        if (map != null && map > 0) {
            val mapMmHg = Math.round(map / 10.0f)
            metrics.add(ParsedMetric("BLOOD_PRESSURE_MAP", mapMmHg.toFloat(), unit))
        }
        offset += 2

        // 3. Timestamp (Bit 1: 0x02)
        val hasTimestamp = (flags and 0x02) != 0
        if (hasTimestamp) offset += 7

        // 4. Pulse Rate (Bit 2: 0x04)
        val hasPulseRate = (flags and 0x04) != 0
        if (hasPulseRate && data.size >= offset + 2) {
            val pulse = BleByteUtils.readUint16LE(data, offset)
            pulse?.let {
                if (it > 0) metrics.add(ParsedMetric("PULSE_RATE", Math.round(it / 10.0f).toFloat(), "bpm"))
            }
            offset += 2
        }

        // 5. User ID (Bit 3: 0x08)
        val hasUserId = (flags and 0x08) != 0
        if (hasUserId) offset += 1

        // 6. Measurement Status (Bit 4: 0x10)
        val hasMeasurementStatus = (flags and 0x10) != 0
        var bpQuality: Float? = null
        if (hasMeasurementStatus && data.size >= offset + 2) {
            val statusFlags = BleByteUtils.readUint16LE(data, offset)
            statusFlags?.let { sf ->
                val bodyMovement    = (sf and 0x01) != 0
                val cuffTooLoose    = (sf and 0x02) != 0
                val irregularPulse  = (sf and 0x04) != 0
                val improperPos     = (sf and 0x20) != 0

                // Mỗi lỗi trừ điểm theo mức độ ảnh hưởng đến độ chính xác:
                //   cuffTooLoose      -0.4  (ảnh hưởng trực tiếp đến giá trị đo)
                //   bodyMovement      -0.3  (nhiễu cơ học)
                //   improperPosition  -0.2  (vị trí sai)
                //   irregularPulse    -0.1  (bất thường nhịp, giá trị vẫn có thể đúng)
                bpQuality = (1.0f
                    - (if (cuffTooLoose)    0.4f else 0f)
                    - (if (bodyMovement)    0.3f else 0f)
                    - (if (improperPos)     0.2f else 0f)
                    - (if (irregularPulse)  0.1f else 0f)
                ).coerceAtLeast(0.1f)

                Log.d("BleQuality", buildString {
                    val sys = metrics.find { it.type == "BLOOD_PRESSURE_SYSTOLIC" }?.value?.toInt()
                    val dia = metrics.find { it.type == "BLOOD_PRESSURE_DIASTOLIC" }?.value?.toInt()
                    append("[BP] flags=0x%02X statusFlags=0x%04X".format(flags, sf))
                    append(" | ${sys}/${dia}mmHg")
                    append(" | bodyMovement=$bodyMovement cuffLoose=$cuffTooLoose improperPos=$improperPos irregularPulse=$irregularPulse")
                    append(" | quality=%.2f".format(bpQuality))
                    if (bodyMovement || cuffTooLoose || improperPos || irregularPulse) {
                        val deductions = buildList {
                            if (cuffTooLoose)   add("cuffLoose-0.4")
                            if (bodyMovement)   add("bodyMove-0.3")
                            if (improperPos)    add("improperPos-0.2")
                            if (irregularPulse) add("irregularPulse-0.1")
                        }
                        append(" (deductions: ${deductions.joinToString(", ")})")
                    }
                })

                metrics.add(ParsedMetric("BODY_MOVEMENT_DETECTED", if (bodyMovement) 1f else 0f, "boolean"))
                metrics.add(ParsedMetric("CUFF_TOO_LOOSE", if (cuffTooLoose) 1f else 0f, "boolean"))
                metrics.add(ParsedMetric("IRREGULAR_PULSE", if (irregularPulse) 1f else 0f, "boolean"))
                metrics.add(ParsedMetric("IMPROPER_POSITION", if (improperPos) 1f else 0f, "boolean"))
            }
        }

        if (bpQuality == null) {
            val sys = metrics.find { it.type == "BLOOD_PRESSURE_SYSTOLIC" }?.value?.toInt()
            val dia = metrics.find { it.type == "BLOOD_PRESSURE_DIASTOLIC" }?.value?.toInt()
            Log.d("BleQuality", "[BP] flags=0x%02X | ${sys}/${dia}mmHg | status_present=false → no quality flag, will use brand-tier default".format(flags))
        }

        // Patch qualityScore vào tất cả BP metrics nếu có status flags
        if (bpQuality != null) {
            val bpTypes = setOf("BLOOD_PRESSURE_SYSTOLIC", "BLOOD_PRESSURE_DIASTOLIC", "BLOOD_PRESSURE_MAP", "PULSE_RATE")
            for (i in metrics.indices) {
                if (metrics[i].type in bpTypes) {
                    metrics[i] = metrics[i].copy(qualityScore = bpQuality)
                }
            }
        }

        return metrics
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a35-0000-1000-8000-00805f9b34fb")
    }
}
