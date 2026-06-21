package com.sangquangnqs.BoracleApp.ble.parsers

import android.util.Log
import com.sangquangnqs.BoracleApp.ble.BleUuidRegistry
import java.util.UUID

/**
 * BLE Characteristic Registry
 * Thread-safe registry for characteristic parsers.
 *
 * Parsers register themselves with their metricType.
 * BleUuidRegistry is the single source of truth for UUID ↔ metricType mapping.
 * This registry looks up the metricType for an incoming UUID and delegates to the right parser.
 *
 * Adding a new metric:
 *   1. Add UuidEntry to BleUuidRegistry.ALL_ENTRIES
 *   2. Create your parser with matching primaryMetricType
 *   3. Done — parse() and scan filter both work automatically
 */
object BleCharacteristicRegistry {

    private const val TAG = "BleCharRegistry"

    /** metricType → parser instance (kept so we can find by type) */
    private val parsersByType = java.util.concurrent.ConcurrentHashMap<String, BleCharacteristicParser>()

    /** uuid → parser instance (built from the same source) */
    private val parsersByUuid = java.util.concurrent.ConcurrentHashMap<String, BleCharacteristicParser>()

    init {
        // ── Step 1: Register all known parser instances ───────────────
        registerParser(HeartRateParser())
        registerParser(BatteryParser())
        registerParser(SpO2Parser())
        registerParser(SpO2SpotCheckParser())
        registerParser(StepCountParser())
        registerParser(BodyCompositionParser())
        registerParser(WeightScaleParser())
        registerParser(TemperatureParser())
        registerParser(BloodPressureParser())
        registerParser(GlucoseParser())
        registerParser(CgmParser())
        registerParser(RespirationRateParser())
        registerParser(RunningSpeedParser())
        registerParser(CyclingSpeedCadenceParser())
        registerParser(CyclingPowerParser())
        registerParser(FitnessMachineParser())

        // ── Step 2: For each registered parser, register all UUIDs it handles
        //            by looking up BleUuidRegistry ─────────────────────
        parsersByType.forEach { (metricType, parser) ->
            val uuids = BleUuidRegistry.uuidsFor(metricType)
            for (uuid in uuids) {
                parsersByUuid[uuid.toString().uppercase()] = parser
            }
        }

        // Log summary of what got wired up
        Log.d(TAG, "Registered ${parsersByUuid.size} UUIDs → parsers (${parsersByType.size} parser types):")
        parsersByType.forEach { (type, _) ->
            val count = parsersByUuid.count { (_, p) -> p.primaryMetricType == type }
            Log.d(TAG, "  $type: $count UUID(s)")
        }
    }

    private fun registerParser(parser: BleCharacteristicParser) {
        parsersByType[parser.primaryMetricType] = parser
    }

    /**
     * Main parse entry point.
     * Looks up the parser by UUID using BleUuidRegistry → metricType → parser.
     */
    fun parse(uuid: UUID, data: ByteArray): List<com.sangquangnqs.BoracleApp.ble.ParsedMetric> {
        val key = uuid.toString().uppercase()
        val parser = parsersByUuid[key] ?: return emptyList()
        return parser.parse(data)
    }

    fun getParser(uuid: UUID): BleCharacteristicParser? =
        parsersByUuid[uuid.toString().uppercase()]

    fun hasParser(uuid: UUID): Boolean =
        parsersByUuid.containsKey(uuid.toString().uppercase())

    fun getRegisteredParsers(): Map<String, String> =
        parsersByUuid.mapValues { it.value.primaryMetricType }
}
