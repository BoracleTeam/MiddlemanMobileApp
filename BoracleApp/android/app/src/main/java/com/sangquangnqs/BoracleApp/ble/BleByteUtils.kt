package com.sangquangnqs.BoracleApp.ble

/**
 * Byte order constants for BLE parsing
 * BLE standard uses Little-Endian, but some devices use Big-Endian
 */
enum class ByteOrder {
    LITTLE_ENDIAN,  // BLE Standard (most devices)
    BIG_ENDIAN      // Some custom/proprietary devices
}

/**
 * GC-optimized byte parsing utilities
 * Avoids object allocation in hot paths
 */
object BleByteUtils {

    private fun pow10(exp: Int): Float {
        return when (exp) {
            -3 -> 0.001f
            -2 -> 0.01f
            -1 -> 0.1f
            0 -> 1f
            1 -> 10f
            2 -> 100f
            3 -> 1000f
            else -> {
                var result = 1f
                val absExp = if (exp < 0) -exp else exp
                repeat(absExp) { result *= 10f }
                if (exp < 0) 1f / result else result
            }
        }
    }

    /**
     * Read unsigned 8-bit value
     */
    fun readUint8(data: ByteArray, offset: Int): Int? {
        return if (offset < data.size) data[offset].toInt() and 0xFF else null
    }

    /**
     * Read unsigned 16-bit value with Little-Endian
     */
    fun readUint16LE(data: ByteArray, offset: Int): Int? {
        if (offset + 1 >= data.size) return null
        return (data[offset].toInt() and 0xFF) or
               ((data[offset + 1].toInt() and 0xFF) shl 8)
    }

    /**
     * Read unsigned 16-bit value with Big-Endian
     */
    fun readUint16BE(data: ByteArray, offset: Int): Int? {
        if (offset + 1 >= data.size) return null
        return ((data[offset].toInt() and 0xFF) shl 8) or
               (data[offset + 1].toInt() and 0xFF)
    }

    /**
     * Read unsigned 32-bit value with Little-Endian
     */
    fun readUint32LE(data: ByteArray, offset: Int): Int? {
        if (offset + 3 >= data.size) return null
        return (data[offset].toInt() and 0xFF) or
               ((data[offset + 1].toInt() and 0xFF) shl 8) or
               ((data[offset + 2].toInt() and 0xFF) shl 16) or
               ((data[offset + 3].toInt() and 0xFF) shl 24)
    }

    /**
     * Read signed 16-bit value (for temperature, etc.)
     */
    fun readInt16LE(data: ByteArray, offset: Int): Int? {
        val unsigned = readUint16LE(data, offset) ?: return null
        return if (unsigned and 0x8000 != 0) unsigned - 0x10000 else unsigned
    }

    /**
     * Read unsigned 24-bit value with Little-Endian
     */
    fun readUint24LE(data: ByteArray, offset: Int): Int? {
        if (offset + 2 >= data.size) return null
        return (data[offset].toInt() and 0xFF) or
               ((data[offset + 1].toInt() and 0xFF) shl 8) or
               ((data[offset + 2].toInt() and 0xFF) shl 16)
    }

    /**
     * Read IEEE 11073 SFLOAT (16-bit)
     * Common in health devices for temperature, etc.
     * Format: MMMM:MMMM:EEEE (12-bit mantissa, 4-bit exponent, both signed)
     */
    fun readIeee11073Float(data: ByteArray, offset: Int): Float? {
        if (offset + 1 >= data.size) return null

        val byte0 = data[offset].toInt() and 0xFF
        val byte1 = data[offset + 1].toInt() and 0xFF

        // Extract 4-bit exponent (signed)
        val exponent = (byte1 and 0xF0) shr 4
        val signedExponent = if (exponent >= 8) exponent - 16 else exponent

        // Discard unrealistic exponents (would produce values outside ±9999)
        // Real medical SFLOAT exponents for vitals: -3 to +2
        if (signedExponent < -3 || signedExponent > 2) {
            return null
        }

        // Extract 12-bit mantissa (signed)
        val mantissaRaw = byte0 or ((byte1 and 0x0F) shl 8)
        val mantissa = if (mantissaRaw and 0x0800 != 0) mantissaRaw - 0x1000 else mantissaRaw

        // Special value: NaN
        if (mantissa == 0x07FF || mantissa == -1) return Float.NaN
        // Special value: NRes (Not at this Resolution)
        if (mantissa == 0x0800) return Float.NaN
        // Special value: +INFINITY
        if (mantissa == 0x07FF && signedExponent == 15) return Float.POSITIVE_INFINITY

        return mantissa.toFloat() * pow10(signedExponent)
    }

    /**
     * Read IEEE 11073 FLOAT (32-bit)
     * Used by Temperature Measurement (0x2A1C) per Bluetooth SIG spec.
     * Format: 24-bit signed mantissa + 8-bit signed exponent
     */
    fun readIeee11073Float32(data: ByteArray, offset: Int): Float? {
        if (offset + 3 >= data.size) return null

        // Mantissa: bytes 0-2 (little-endian), sign-extend from 24-bit
        val mantissa = (data[offset].toInt() and 0xFF) or
                ((data[offset + 1].toInt() and 0xFF) shl 8) or
                ((data[offset + 2].toInt() and 0xFF) shl 16)
        val signedMantissa = if (mantissa and 0x00800000 != 0) mantissa - 0x01000000 else mantissa

        // Exponent: byte 3, signed (must mask with 0xFF — Kotlin Byte is signed)
        val expByte = data[offset + 3].toInt() and 0xFF
        val signedExponent = if (expByte and 0x80 != 0) expByte - 256 else expByte

        // Special values
        if (signedMantissa == 0x007FFFFF.toInt()) return Float.NaN        // NaN
        if (signedMantissa == 0x00800000.toInt()) return Float.NaN        // NRes
        if (signedMantissa == 0x007FFFFF.toInt() && signedExponent == 127) return Float.POSITIVE_INFINITY

        // Discard unrealistic exponents (would produce values outside ±9999)
        if (signedExponent < -3 || signedExponent > 2) return null

        return signedMantissa.toFloat() * pow10(signedExponent)
    }

    /**
     * Read multiple RR-Intervals (16-bit each, Little-Endian)
     * Returns list of intervals in milliseconds
     */
    fun readRRIntervals(data: ByteArray, startOffset: Int): List<Int> {
        val intervals = mutableListOf<Int>()
        var offset = startOffset
        while (offset + 1 < data.size) {
            val interval = readUint16LE(data, offset) ?: break
            intervals.add(interval)
            offset += 2
        }
        return intervals
    }
}
