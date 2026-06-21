package com.sangquangnqs.BoracleApp.ble

import java.util.UUID

/**
 * Central registry for ALL supported BLE UUIDs.
 *
 * TWO separate registries:
 *   - SERVICE UUIDs  → used by scan filter (which Service UUIDs to scan for)
 *   - CHARACTERISTIC UUIDs → used by BleCharacteristicRegistry (how to parse received data)
 *
 * Usage for new metric:
 *   1. Add Service UUID(s) to SERVICE_ENTRIES
 *   2. Add Characteristic UUID(s) to CHARACTERISTIC_ENTRIES
 *   3. Create your parser with matching primaryMetricType
 *   4. Scan filter picks up Service UUIDs; parse() picks up Characteristic UUIDs
 */
object BleUuidRegistry {

    // ═════════════════════════════════════════════════════════════════════════════
    // SERVICE UUIDs — used for BLE scan filter
    // These tell the Nordic scanner which GATT Services to look for on devices.
    // Ref: Bluetooth SIG Assigned Numbers (16-bit Service UUIDs)
    // ═════════════════════════════════════════════════════════════════════════════

    data class ServiceEntry(
        val uuid: String,         // Full uppercase UUID string (16-bit expanded)
        val shortUuid: String,    // 4-digit short form (e.g. "180D")
        val metricTypes: List<String>, // Metric types supported by this service
    )

    val SERVICE_ENTRIES: List<ServiceEntry> = listOf(
        // ── Vital Signs ──────────────────────────────────────────────────────
        ServiceEntry("0000180d-0000-1000-8000-00805f9b34fb", "180D", listOf("HEART_RATE")),
        ServiceEntry("00001810-0000-1000-8000-00805f9b34fb", "1810", listOf("BLOOD_PRESSURE")),
        ServiceEntry("00001809-0000-1000-8000-00805f9b34fb", "1809", listOf("TEMPERATURE")),
        ServiceEntry("0000180f-0000-1000-8000-00805f9b34fb", "180F", listOf("BATTERY")),

        // ── SpO2 ────────────────────────────────────────────────────────────
        // No standard SpO2 Service UUID in BLE SIG — rely on Heart Rate / Blood Pressure devices
        // that also expose SpO2 characteristics within their own service scope.
        // For standalone SpO2 devices, add their service UUID here.

        // ── Body Composition / Weight ────────────────────────────────────────
        ServiceEntry("0000181b-0000-1000-8000-00805f9b34fb", "181B", listOf("BODY_COMPOSITION")),
        ServiceEntry("0000181d-0000-1000-8000-00805f9b34fb", "181D", listOf("WEIGHT_SCALE")),

        // ── Activity / Steps ─────────────────────────────────────────────────
        ServiceEntry("0000181a-0000-1000-8000-00805f9b34fb", "181A", listOf("STEP_COUNT")),

        // ── Diabetes Management ───────────────────────────────────────────────
        ServiceEntry("00001808-0000-1000-8000-00805f9b34fb", "1808", listOf("GLUCOSE")),

        // ── Respiration Rate ──────────────────────────────────────────────────
        // Note: 1822 is Custom SpO2 Extended — no standard Respiration Rate Service UUID
        // Device that supports Respiration Rate typically includes it within Heart Rate or
        // a custom service. No dedicated SIG service UUID for standalone Respiration Rate.
    )

    // ── Service UUID helpers ──────────────────────────────────────────────────

    val ALL_SERVICE_UUIDS: Set<String> =
        SERVICE_ENTRIES.mapTo(mutableSetOf()) { it.uuid.uppercase() }

    fun isScannableService(uuid: String): Boolean =
        ALL_SERVICE_UUIDS.contains(uuid.uppercase())

    fun isScannableService(uuid: UUID): Boolean = isScannableService(uuid.toString())

    // ═════════════════════════════════════════════════════════════════════════════
    // CHARACTERISTIC UUIDs — used by BleCharacteristicRegistry for parsing
    // These are the data-field UUIDs read from GATT characteristics.
    // ═════════════════════════════════════════════════════════════════════════════

    data class CharacteristicEntry(
        val uuid: String,         // Full uppercase UUID string
        val shortUuid: String,    // 4-digit short form (e.g. "2A37")
        val metricType: String,  // Matches parser.primaryMetricType
    )

    val CHARACTERISTIC_ENTRIES: List<CharacteristicEntry> = listOf(
        // ── Vital Signs ──────────────────────────────────────────────
        CharacteristicEntry("00002a37-0000-1000-8000-00805f9b34fb", "2A37", "HEART_RATE"),
        CharacteristicEntry("00002a35-0000-1000-8000-00805f9b34fb", "2A35", "BLOOD_PRESSURE"),
        CharacteristicEntry("00002a1c-0000-1000-8000-00805f9b34fb", "2A1C", "TEMPERATURE"),
        CharacteristicEntry("00002a7e-0000-1000-8000-00805f9b34fb", "2A7E", "RESPIRATION_RATE"),
        CharacteristicEntry("00002a5f-0000-1000-8000-00805f9b34fb", "2A5F", "SPO2"),
        CharacteristicEntry("00002a5e-0000-1000-8000-00805f9b34fb", "2A5E", "SPO2_SPOT_CHECK"),

        // ── Body Composition / Weight ─────────────────────────────────
        CharacteristicEntry("00002a9c-0000-1000-8000-00805f9b34fb", "2A9C", "BODY_COMPOSITION"),
        CharacteristicEntry("00002a98-0000-1000-8000-00805f9b34fb", "2A98", "WEIGHT_SCALE"),
        CharacteristicEntry("00002a19-0000-1000-8000-00805f9b34fb", "2A19", "BATTERY"),

        // ── Activity / Steps ─────────────────────────────────────────
        CharacteristicEntry("00002a4d-0000-1000-8000-00805f9b34fb", "2A4D", "STEP_COUNT"),

        // ── Diabetes Management ──────────────────────────────────────
        CharacteristicEntry("00002a51-0000-1000-8000-00805f9b34fb", "2A51", "GLUCOSE"),

        // ── Fitness Machine ──────────────────────────────────────────
        CharacteristicEntry("00002acd-0000-1000-8000-00805f9b34fb", "2ACD", "FITNESS_MACHINE"),
        CharacteristicEntry("00002ace-0000-1000-8000-00805f9b34fb", "2ACE", "FITNESS_MACHINE"),
        CharacteristicEntry("00002acf-0000-1000-8000-00805f9b34fb", "2ACF", "FITNESS_MACHINE"),
        CharacteristicEntry("00002ad0-0000-1000-8000-00805f9b34fb", "2AD0", "FITNESS_MACHINE"),
        CharacteristicEntry("00002ad1-0000-1000-8000-00805f9b34fb", "2AD1", "FITNESS_MACHINE"),
        CharacteristicEntry("00002ad2-0000-1000-8000-00805f9b34fb", "2AD2", "FITNESS_MACHINE"),

        // ── Cycling ──────────────────────────────────────────────────
        CharacteristicEntry("00002a5b-0000-1000-8000-00805f9b34fb", "2A5B", "CYCLING_SPEED_CADENCE"),
        CharacteristicEntry("00002a63-0000-1000-8000-00805f9b34fb", "2A63", "CYCLING_POWER"),

        // ── Running ──────────────────────────────────────────────────
        CharacteristicEntry("00002a53-0000-1000-8000-00805f9b34fb", "2A53", "RUNNING_SPEED"),
    )

    // ── Characteristic helpers (backward-compatible API) ──────────────────

    val ALL_ENTRIES: List<CharacteristicEntry> get() = CHARACTERISTIC_ENTRIES

    val ALL_UUIDS: Set<String> =
        CHARACTERISTIC_ENTRIES.mapTo(mutableSetOf()) { it.uuid.uppercase() }

    private val BY_SHORT: Map<String, String> =
        CHARACTERISTIC_ENTRIES.associate { it.shortUuid.uppercase() to it.metricType }

    private val BY_UUID: Map<String, String> =
        CHARACTERISTIC_ENTRIES.associate { it.uuid.uppercase() to it.metricType }

    private val BY_METRIC: Map<String, List<String>> =
        CHARACTERISTIC_ENTRIES.groupBy({ it.metricType }, { it.uuid.uppercase() })

    // ═════════════════════════════════════════════════════════════════════════════
    // Public API
    // ═════════════════════════════════════════════════════════════════════════════

    fun isSupported(uuid: String): Boolean = ALL_UUIDS.contains(uuid.uppercase())

    fun isSupported(uuid: UUID): Boolean = isSupported(uuid.toString())

    fun metricTypeOf(uuid: String): String? = BY_UUID[uuid.uppercase()]

    fun metricTypeOf(uuid: UUID): String? = metricTypeOf(uuid.toString())

    fun uuidsFor(metricType: String): List<UUID> =
        BY_METRIC[metricType]?.map { UUID.fromString(it) } ?: emptyList()

    /** For BleCharacteristicRegistry — keeps backward-compatible signature */
    fun allUuids(): List<UUID> = CHARACTERISTIC_ENTRIES.map { UUID.fromString(it.uuid) }

    /**
     * For BleForegroundService scan filter — returns Service UUIDs to scan for.
     */
    fun allServiceUuids(): List<UUID> = SERVICE_ENTRIES.map { UUID.fromString(it.uuid) }

    /**
     * Print friendly summary — useful for debug logs
     */
    fun summary(): String = buildString {
        CHARACTERISTIC_ENTRIES.groupBy { it.metricType }.forEach { (type, entries) ->
            appendLine("  $type: ${entries.joinToString { it.shortUuid }}")
        }
        appendLine("  TOTAL: ${CHARACTERISTIC_ENTRIES.size} characteristic UUIDs, ${SERVICE_ENTRIES.size} service UUIDs for scanning")
    }
}
