package com.sangquangnqs.BoracleApp.ble.parsers

import android.util.Log
import com.sangquangnqs.BoracleApp.ble.BleByteUtils
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import java.util.UUID

/**
 * Temperature Measurement Parser (UUID: 0x2A1C)
 * INDICATE mode - spot check measurement per Bluetooth SIG Health Thermometer Service spec.
 *
 * Data format (minimum 5 bytes):
 *   Byte 0: Flags
 *     bit 0 = 0: Celsius, bit 0 = 1: Fahrenheit
 *     bit 1 = 1: Timestamp present (we ignore it)
 *   Bytes 1-4: Temperature FLOAT (IEEE 11073, 24-bit mantissa + 8-bit exponent)
 *   Bytes 5-11: Optional Timestamp (7 bytes) — ignored
 */
class TemperatureParser : BleCharacteristicParser {
    override val primaryMetricType: String = "TEMPERATURE"
    override val subscriptionType: SubscriptionType = SubscriptionType.INDICATE

    override fun parse(data: ByteArray): List<ParsedMetric> {
        if (data.size < 5) return emptyList()

        Log.d("TempParser", "Raw temperature data: ${data.joinToString { "%02X".format(it) }}, size=${data.size}")

        val flags = data[0].toInt()
        val isFahrenheit = (flags and 0x01) != 0

        // 4-byte FLOAT per Bluetooth SIG spec for 0x2A1C
        val temp = BleByteUtils.readIeee11073Float32(data, 1)
        Log.d("TempParser", "After readIeee11073Float32: $temp")

        if (temp == null) {
            Log.e("TempParser", "readIeee11073Float32 returned null — check if data matches FLOAT or SFLOAT format")
            return emptyList()
        }

        // Sanity check per unit
        val tempCelsius = if (isFahrenheit) (temp - 32f) * 5f / 9f else temp
        if (tempCelsius < 20f || tempCelsius > 45f) {
            Log.v("TempParser", "Temperature out of range: $temp ${if (isFahrenheit) "°F" else "°C"} -> ${tempCelsius}C would be invalid")
            return emptyList()
        }

        val unit = if (isFahrenheit) "°F" else "°C"
        return listOf(ParsedMetric("TEMPERATURE", temp, unit))
    }

    companion object {
        val CHARACTERISTIC_UUID = UUID.fromString("00002a1c-0000-1000-8000-00805f9b34fb")
    }
}
