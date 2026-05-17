package com.sangquangnqs.BoracleApp.ble

import com.sangquangnqs.BoracleApp.ble.BleConstants.HEART_RATE_MEASUREMENT
import com.sangquangnqs.BoracleApp.ble.BleConstants.HEART_RATE_SERVICE
import com.sangquangnqs.BoracleApp.ble.BleConstants.HEART_RATE_CONTROL_POINT
import com.sangquangnqs.BoracleApp.ble.BleConstants.BATTERY_SERVICE
import com.sangquangnqs.BoracleApp.ble.BleConstants.BATTERY_LEVEL
import com.sangquangnqs.BoracleApp.ble.BleConstants.SPO2_SERVICE
import com.sangquangnqs.BoracleApp.ble.BleConstants.SPO2_MEASUREMENT
import com.sangquangnqs.BoracleApp.ble.BleConstants.STEP_COUNT
import com.sangquangnqs.BoracleApp.ble.BleConstants.BODY_COMPOSITION
import com.sangquangnqs.BoracleApp.ble.BleConstants.TEMPERATURE_MEASUREMENT
import com.sangquangnqs.BoracleApp.ble.BleConstants.TEMPERATURE_TYPE
import com.sangquangnqs.BoracleApp.ble.BleConstants.BLOOD_PRESSURE_MEASUREMENT
import android.util.Log
import java.util.UUID

/**
 * BLE Subscription Types
 * Determines how the app interacts with each characteristic
 */
enum class SubscriptionType {
    NOTIFY,      // Characteristic sends data without acknowledgment
    INDICATE,    // Characteristic sends data WITH acknowledgment (reliable)
    READ,        // App actively requests data
    READ_NOTIFY  // Read initial value, then listen for notifications
}

/**
 * BLE Characteristic Parser Interface
 * GC-Optimized: Returns List<ParsedMetric> to handle multiple values per packet
 */
interface BleCharacteristicParser {
    /** Primary metric type for this characteristic */
    val primaryMetricType: String

    /** How the app should subscribe to this characteristic */
    val subscriptionType: SubscriptionType

    /**
     * Parse raw bytes into metrics
     * Can return multiple metrics (e.g., Heart Rate + RR-Intervals)
     */
    fun parse(data: ByteArray): List<ParsedMetric>
}

/**
 * Dynamic BLE Characteristic Registry
 * Thread-safe: Uses ConcurrentHashMap for concurrent access
 * NOTE: Register parsers only during initialization, NOT during data reception
 */
object BleCharacteristicRegistry {
    private const val TAG = "BleForegroundService"

    // Thread-safe map for parsers
    private val parsers = java.util.concurrent.ConcurrentHashMap<String, BleCharacteristicParser>()

    init {
        // =====================================================================
        // Standard BLE Health Device Profile Parsers
        // =====================================================================

        // Heart Rate Measurement (0x2A37) - NOTIFY
        register(HEART_RATE_MEASUREMENT.toString(), object : BleCharacteristicParser {
            override val primaryMetricType: String = "HEART_RATE"
            override val subscriptionType: SubscriptionType = SubscriptionType.NOTIFY

            override fun parse(data: ByteArray): List<ParsedMetric> {
                if (data.isEmpty()) return emptyList()

                val metrics = mutableListOf<ParsedMetric>()
                val flags = data[0].toInt()

                // Bit 0: Heart Rate Value Format
                // 0 = UINT8, 1 = UINT16
                val isUint16 = (flags and 0x01) != 0
                val hrValue = if (isUint16 && data.size >= 3) {
                    BleByteUtils.readUint16LE(data, 1) ?: return emptyList()
                } else if (data.size >= 2) {
                    BleByteUtils.readUint8(data, 1) ?: return emptyList()
                } else return emptyList()

                metrics.add(ParsedMetric("HEART_RATE", hrValue.toFloat(), "bpm"))

                // RR-Intervals are present if flag bit 1 is set
                if ((flags and 0x02) != 0 && data.size > 2) {
                    val rrIntervals = BleByteUtils.readRRIntervals(data, if (isUint16) 3 else 2)
                    for (rr in rrIntervals) {
                        metrics.add(ParsedMetric("RR_INTERVAL", rr.toFloat(), "ms"))
                    }
                }

                // Energy Expended (flag bit 3)
                if ((flags and 0x08) != 0 && data.size >= (if (isUint16) 5 else 4)) {
                    val energyOffset = if (isUint16) 3 else 2
                    val energy = BleByteUtils.readUint16LE(data, energyOffset) ?: 0
                    metrics.add(ParsedMetric("ENERGY_EXPENDED", energy.toFloat(), "J"))
                }

                return metrics
            }
        })

        // Battery Level (0x2A19) - READ + NOTIFY
        register(BATTERY_LEVEL.toString(), object : BleCharacteristicParser {
            override val primaryMetricType: String = "BATTERY"
            override val subscriptionType: SubscriptionType = SubscriptionType.READ_NOTIFY

            override fun parse(data: ByteArray): List<ParsedMetric> {
                if (data.isEmpty()) return emptyList()
                val level = BleByteUtils.readUint8(data, 0) ?: return emptyList()
                return listOf(ParsedMetric("BATTERY", level.toFloat(), "%"))
            }
        })

        // SpO2 Measurement (0x2A5F) - NOTIFY
        register(SPO2_MEASUREMENT.toString(), object : BleCharacteristicParser {
            override val primaryMetricType: String = "SPO2"
            override val subscriptionType: SubscriptionType = SubscriptionType.NOTIFY

            override fun parse(data: ByteArray): List<ParsedMetric> {
                if (data.isEmpty()) return emptyList()
                val spo2 = BleByteUtils.readUint8(data, 0) ?: return emptyList()
                // Validate range (0-100%)
                return if (spo2 in 0..100) {
                    listOf(ParsedMetric("SPO2", spo2.toFloat(), "%"))
                } else emptyList()
            }
        })

        // Step Count (0x2A4D) - READ + NOTIFY
        register(STEP_COUNT.toString(), object : BleCharacteristicParser {
            override val primaryMetricType: String = "STEP_COUNT"
            override val subscriptionType: SubscriptionType = SubscriptionType.READ_NOTIFY

            override fun parse(data: ByteArray): List<ParsedMetric> {
                if (data.size < 4) return emptyList()
                val steps = BleByteUtils.readUint32LE(data, 0) ?: return emptyList()
                return listOf(ParsedMetric("STEP_COUNT", steps.toFloat(), "steps"))
            }
        })

        // Body Composition (0x2A9C) - INDICATE (includes weight, BMI, height)
        register(BODY_COMPOSITION.toString(), object : BleCharacteristicParser {
            override val primaryMetricType: String = "BODY_WEIGHT"
            override val subscriptionType: SubscriptionType = SubscriptionType.INDICATE

            override fun parse(data: ByteArray): List<ParsedMetric> {
                if (data.size < 10) return emptyList()
                val metrics = mutableListOf<ParsedMetric>()

                // Body composition features flag (2 bytes)
                val features = BleByteUtils.readUint16LE(data, 0) ?: return emptyList()

                var offset = 2

                // Height (if present)
                if ((features and 0x01) != 0 && offset + 2 <= data.size) {
                    val height = BleByteUtils.readIeee11073Float(data, offset)
                    height?.let { metrics.add(ParsedMetric("HEIGHT", it, "m")) }
                    offset += 2
                }

                // Weight (if present)
                if ((features and 0x02) != 0 && offset + 2 <= data.size) {
                    val weight = BleByteUtils.readIeee11073Float(data, offset)
                    weight?.let { metrics.add(ParsedMetric("BODY_WEIGHT", it, "kg")) }
                }

                return metrics
            }
        })

        // Temperature Measurement (0x2A1C) - Format: flags(1) + temp_uint16_LE(2) + timestamp(? bytes)
        // Temperature value = uint16 / 100
        register(TEMPERATURE_TYPE.toString(), object : BleCharacteristicParser {
            override val primaryMetricType: String = "TEMPERATURE"
            override val subscriptionType: SubscriptionType = SubscriptionType.INDICATE

            override fun parse(data: ByteArray): List<ParsedMetric> {
                // Need at least 3 bytes: flags + temp (2 bytes)
                if (data.size < 3) return emptyList()

                val flags = data[0].toInt()
                val isFahrenheit = (flags and 0x01) != 0

                // Read temperature as uint16 LE at offset 1
                val tempRaw = BleByteUtils.readUint16LE(data, 1) ?: return emptyList()

                // Convert: value / 100
                val temp = tempRaw / 100f

                // Sanity check: reasonable body temperature range
                if (temp < 20f || temp > 50f) {
                    Log.w(BleConstants.TAG, "Temperature out of range: $tempRaw -> $temp°C")
                    return emptyList()
                }

                val unit = if (isFahrenheit) "°F" else "°C"
                Log.v(BleConstants.TAG, "Parsed temperature: $temp$unit (raw: $tempRaw)")
                return listOf(ParsedMetric("TEMPERATURE", temp, unit))
            }
        })

        // Temperature Measurement (0x2A6E) - INDICATE
        register(TEMPERATURE_MEASUREMENT.toString(), object : BleCharacteristicParser {
            override val primaryMetricType: String = "TEMPERATURE"
            override val subscriptionType: SubscriptionType = SubscriptionType.INDICATE

            override fun parse(data: ByteArray): List<ParsedMetric> {
                if (data.size < 3) return emptyList()

                // Flags byte (1 byte)
                // Bit 0: 0 = Celsius, 1 = Fahrenheit
                val flags = data[0].toInt()
                val isFahrenheit = (flags and 0x01) != 0

                // Temperature (2 bytes IEEE 11073 FLOAT)
                val tempRaw = BleByteUtils.readIeee11073Float(data, 1) ?: return emptyList()

                val (tempValue, unit) = if (isFahrenheit) {
                    Pair(tempRaw, "°F")
                } else {
                    Pair(tempRaw, "°C")
                }

                return listOf(ParsedMetric("TEMPERATURE", tempValue, unit))
            }
        })

        // Blood Pressure Measurement (0x2A35) - INDICATE
        register(BLOOD_PRESSURE_MEASUREMENT.toString(), object : BleCharacteristicParser {
            override val primaryMetricType: String = "BLOOD_PRESSURE"
            override val subscriptionType: SubscriptionType = SubscriptionType.INDICATE

            override fun parse(data: ByteArray): List<ParsedMetric> {
                if (data.size < 7) return emptyList()
                val metrics = mutableListOf<ParsedMetric>()

                val flags = data[0].toInt()
                var offset = 1

                // Systolic (mmHg)
                val systolic = BleByteUtils.readIeee11073Float(data, offset)
                systolic?.let { metrics.add(ParsedMetric("SYSTOLIC", it, "mmHg")) }
                offset += 2

                // Diastolic (mmHg)
                val diastolic = BleByteUtils.readIeee11073Float(data, offset)
                diastolic?.let { metrics.add(ParsedMetric("DIASTOLIC", it, "mmHg")) }
                offset += 2

                // MAP (Mean Arterial Pressure) if flag bit 0 set
                if ((flags and 0x01) != 0 && offset + 2 <= data.size) {
                    val map = BleByteUtils.readIeee11073Float(data, offset)
                    map?.let { metrics.add(ParsedMetric("MAP", it, "mmHg")) }
                }

                return metrics
            }
        })
    }

    /**
     * Register parser for characteristic UUID
     * NOTE: Should only be called during initialization
     */
    fun register(uuid: String, parser: BleCharacteristicParser) {
        parsers[uuid.uppercase()] = parser
        Log.d(TAG, "Registered parser: $uuid -> ${parser.primaryMetricType}")
    }

    /**
     * Register parser with service UUID (for documentation purposes)
     */
    fun registerWithService(serviceUuid: String, charUuid: String, parser: BleCharacteristicParser) {
        register(charUuid, parser)
    }

    /**
     * Parse data from characteristic UUID
     * Returns list of parsed metrics
     */
    fun parse(uuid: UUID, data: ByteArray): List<ParsedMetric> {
        val parser = parsers[uuid.toString().uppercase()] ?: return emptyList()
        return parser.parse(data)
    }

    /**
     * Get parser for characteristic UUID
     * Returns null if no parser registered
     */
    fun getParser(uuid: UUID): BleCharacteristicParser? {
        return parsers[uuid.toString().uppercase()]
    }

    /**
     * Get subscription type for characteristic UUID
     */
    fun getSubscriptionType(uuid: UUID): SubscriptionType? {
        return parsers[uuid.toString().uppercase()]?.subscriptionType
    }

    /**
     * Get primary metric type without parsing
     */
    fun getPrimaryMetricType(uuid: UUID): String? {
        return parsers[uuid.toString().uppercase()]?.primaryMetricType
    }

    /**
     * Check if UUID has registered parser
     */
    fun hasParser(uuid: UUID): Boolean {
        return parsers.containsKey(uuid.toString().uppercase())
    }

    /**
     * Get all registered parsers (for debugging)
     */
    fun getRegisteredParsers(): Map<String, String> {
        return parsers.mapValues { it.value.primaryMetricType }
    }

    /**
     * Unregister parser (use only during initialization)
     */
    fun unregister(uuid: String) {
        parsers.remove(uuid.uppercase())
    }

    /**
     * Clear all parsers (use only during initialization)
     */
    fun clear() {
        parsers.clear()
    }
}
