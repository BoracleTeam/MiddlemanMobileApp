package com.sangquangnqs.BoracleApp.ble.parsers

import android.util.Log
import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Heart Rate Measurement Parser (UUID: 0x2A37)
 * NOTIFY mode - receives data continuously
 *
 * Flags byte chuẩn Bluetooth SIG:
 * - Bit 0: Format (0 = UINT8, 1 = UINT16)
 * - Bit 1: Sensor Contact Detected (0 = No contact, 1 = Contact)
 * - Bit 2: Sensor Contact Supported (0 = Not supported, 1 = Supported)
 * - Bit 3: Energy Expended present
 * - Bit 4: RR-Interval present
 */
class HeartRateParser : BleCharacteristicParser {
    override val primaryMetricType: String = "HEART_RATE"
    override val subscriptionType: SubscriptionType = SubscriptionType.NOTIFY

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.isEmpty()) return emptyList()

        val metrics = mutableListOf<ParsedMetric>()
        val flags = data[0].toInt()
        var offset = 1 // Con trỏ bắt đầu từ byte số 1 (sau cờ flags)

        // 1. Đọc Nhịp Tim (Bit 0: 0x01)
        val isUint16 = (flags and 0x01) != 0
        val hrValue = if (isUint16 && data.size >= offset + 2) {
            val hr = BleByteUtils.readUint16LE(data, offset)
            offset += 2
            hr
        } else if (data.size >= offset + 1) {
            val hr = BleByteUtils.readUint8(data, offset)
            offset += 1
            hr
        } else return emptyList()

        if (hrValue != null) {
            metrics.add(ParsedMetric("HEART_RATE", hrValue.toFloat(), "bpm"))
        }

        // 2. Đọc Tình Trạng Tiếp Xúc - Sensor Contact (Bit 1 & Bit 2)
        // Bit 2 (0x04) = Supported, Bit 1 (0x02) = Detected
        val contactSupported = (flags and 0x04) != 0
        val contactDetected = contactSupported && (flags and 0x02) != 0

        // qualityScore cho HEART_RATE dựa trên sensor contact:
        //   1.0  = tiếp xúc tốt (contact_supported=true, detected=true)
        //   0.3  = thiết bị báo không tiếp xúc (contact_supported=true, detected=false)
        //   null = thiết bị không có cờ contact → BleModule dùng brand-tier default
        val hrQuality: Float? = when {
            contactSupported && contactDetected  -> 1.0f
            contactSupported && !contactDetected -> 0.3f
            else                                -> null  // no signal → brand-tier default applies
        }

        // Patch qualityScore vào HEART_RATE metric (đã add ở bước 1)
        val hrIndex = metrics.indexOfFirst { it.type == "HEART_RATE" }
        if (hrIndex >= 0) {
            metrics[hrIndex] = metrics[hrIndex].copy(qualityScore = hrQuality)
        }

        Log.d("BleQuality", buildString {
            append("[HR] flags=0x%02X".format(flags))
            append(" | HR=${hrValue}bpm")
            append(" | contact_supported=$contactSupported")
            if (contactSupported) append(" contact_detected=$contactDetected")
            else append(" contact_detected=N/A (flag not supported)")
            if (hrQuality != null) append(" | quality=%.2f".format(hrQuality))
            else append(" | quality=null → brand-tier default in BleModule")
        })

        if (contactSupported) {
            metrics.add(ParsedMetric("SENSOR_CONTACT", if (contactDetected) 1f else 0f, "boolean"))
        }

        // 3. Đọc Năng Lượng Tiêu Thụ - Energy Expended (Bit 3: 0x08)
        if ((flags and 0x08) != 0 && data.size >= offset + 2) {
            val energy = BleByteUtils.readUint16LE(data, offset)
            if (energy != null) {
                metrics.add(ParsedMetric("ENERGY_EXPENDED", energy.toFloat(), "J"))
            }
            offset += 2
        }

        // 4. Đọc RR-Intervals (Bit 4: 0x10) - CÓ THỂ CÓ NHIỀU GIÁ TRỊ RR
        if ((flags and 0x10) != 0) {
            while (offset + 2 <= data.size) {
                val rr = BleByteUtils.readUint16LE(data, offset)
                if (rr != null) {
                    // Chuẩn SIG 3.125.2: "represented by a uint16 with 1/1024 second as the unit"
                    val rrInMs = (rr * 1000f) / 1024f
                    metrics.add(ParsedMetric("RR_INTERVAL", rrInMs, "ms"))
                }
                offset += 2
            }
        }

        return metrics
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a37-0000-1000-8000-00805f9b34fb")
    }
}