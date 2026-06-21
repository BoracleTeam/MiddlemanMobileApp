package com.sangquangnqs.BoracleApp

import android.content.Context
import android.util.Base64
import android.util.Log
import com.sangquangnqs.BoracleApp.ble.ParsedMetric
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs

/**
 * BleDataRouter - Singleton shared between BLE Foreground Service and BleModule
 * 
 * Architecture: Y-Split Pattern
 * - Branch 1 (Live): SharedFlow → React Native Event Emitter (throttled 1s)
 * - Branch 2 (Storage): Buffer Manager → Room Database (50 items OR 10s)
 * 
 * Thread Safety:
 * - Uses Dispatchers.Default for decode operations
 * - Uses Dispatchers.IO for database operations
 * - Flow collection happens on main thread via EventEmitter
 */
object BleDataRouter {

    private const val TAG = "BleDataRouter"

    // ═════════════════════════════════════════════════════════════════════════════
    // Configuration
    // ═════════════════════════════════════════════════════════════════════════════
    
    data class BleConfig(
        val bufferSize: Int = 50,           // Flush when buffer reaches 50 items
        val flushIntervalMs: Long = 10_000,  // OR flush every 10 seconds
        val uiThrottleMs: Long = 1_000,      // UI update every 1 second max
        val noiseFilter: NoiseFilter = NoiseFilter()
    )

    data class NoiseFilter(
        val heartRateMin: Int = 30,
        val heartRateMax: Int = 250,
        val spo2Min: Int = 50,
        val spo2Max: Int = 100,
        val temperatureMin: Float = 25f,
        val temperatureMax: Float = 45f
    )

    var config = BleConfig()

    // ═════════════════════════════════════════════════════════════════════════════
    // Alert Threshold Checking
    // ═════════════════════════════════════════════════════════════════════════════

    /** Được inject bởi BleForegroundService.onCreate() */
    var applicationContext: Context? = null

    /** Lookup tên thiết bị từ service để hiển thị trong notification */
    var deviceNameLookup: ((deviceId: String) -> String?)? = null

    private data class AlertConfig(val isEnabled: Boolean, val min: Double?, val max: Double?)
    private val alertCache = ConcurrentHashMap<String, AlertConfig>()
    @Volatile private var lastCacheRefreshTime = 0L
    private const val ALERT_CACHE_TTL_MS = 60_000L

    // ─────────────────────────────────────────────────────────────────────────
    // Metric definitions — ONE place để thêm/sửa metric.
    //
    // METRIC_ALIASES  : parser output / raw key → normalized DB key
    // ALERT_DEFS      : normalized key → (displayName, formatValue, cooldownMs)
    //
    // Thêm metric mới: thêm entry vào cả 2 map, không cần sửa chỗ nào khác.
    // ─────────────────────────────────────────────────────────────────────────

    private data class MetricAlertDef(
        val displayName: String,
        val formatValue: (Double) -> String,
        val cooldownMs: Long = AlertNotificationHelper.DEFAULT_COOLDOWN_MS
    )

    private val METRIC_ALIASES: Map<String, String> = mapOf(
        // Heart rate
        "HEART_RATE"              to "heart_rate",
        "HEARTRATE"               to "heart_rate",
        "HR"                      to "heart_rate",
        // SpO2
        "SPO2"                    to "spo2",
        "OXYGEN_SATURATION"       to "spo2",
        "OXYGEN"                  to "spo2",
        // Temperature
        "TEMPERATURE"             to "body_temperature",
        "BODY_TEMPERATURE"        to "body_temperature",
        "SKIN_TEMPERATURE"        to "body_temperature",
        // Blood pressure
        "BLOOD_PRESSURE_SYSTOLIC" to "blood_pressure_systolic",
        "SYSTOLIC"                to "blood_pressure_systolic",
        "BLOOD_PRESSURE_DIASTOLIC" to "blood_pressure_diastolic",
        "DIASTOLIC"               to "blood_pressure_diastolic",
        // Respiration
        "RESPIRATORY_RATE"        to "respiratory_rate",
        "RESPIRATION_RATE"        to "respiratory_rate",
        // Battery
        "BATTERY"                 to "battery",
        // Glucose
        "BLOOD_GLUCOSE"           to "blood_glucose",
        "GLUCOSE"                 to "blood_glucose"
    )

    private val ALERT_DEFS: Map<String, MetricAlertDef> = mapOf(
        "heart_rate"               to MetricAlertDef("Nhịp tim",            { "${it.toInt()} bpm" }),
        "spo2"                     to MetricAlertDef("SpO2",                 { "${it.toInt()}%" }),
        "body_temperature"         to MetricAlertDef("Nhiệt độ",             { "${"%.1f".format(it)}°C" }),
        "blood_pressure_systolic"  to MetricAlertDef("Huyết áp tâm thu",     { "${it.toInt()} mmHg" }),
        "blood_pressure_diastolic" to MetricAlertDef("Huyết áp tâm trương",  { "${it.toInt()} mmHg" }),
        "respiratory_rate"         to MetricAlertDef("Nhịp thở",             { "${it.toInt()} lần/phút" }),
        "battery"                  to MetricAlertDef("Pin thiết bị",         { "${it.toInt()}%" },
                                                     cooldownMs = 30 * 60 * 1000L),
        "blood_glucose"            to MetricAlertDef("Đường huyết",          { "${"%.1f".format(it)} mmol/L" })
    )

    private fun normalizeMetricKey(key: String): String =
        METRIC_ALIASES[key.uppercase()] ?: key.lowercase()

    /** Buộc refresh cache ngay lập tức (gọi sau khi user thay đổi alert config). */
    fun invalidateAlertCache() {
        lastCacheRefreshTime = 0L
        Log.d(TAG, "Alert cache invalidated — will refresh on next metric")
    }

    /** Load tất cả config có isAlertEnabled=true từ DB vào cache. */
    private suspend fun refreshAlertCacheIfNeeded() {
        val ctx = applicationContext ?: run {
            Log.w(TAG, "checkAlert: applicationContext is null — BleDataRouter not initialized by service yet")
            return
        }
        val now = System.currentTimeMillis()
        if (now - lastCacheRefreshTime < ALERT_CACHE_TTL_MS) return
        lastCacheRefreshTime = now // optimistic — tránh nhiều coroutine cùng refresh
        withContext(Dispatchers.IO) {
            try {
                val dao = BoracleDatabase.getMetricConfigDao(ctx)
                val allConfigs = dao.getAll()
                Log.d(TAG, "DB total rows=${allConfigs.size}: ${allConfigs.map { "${it.metricKey}:enabled=${it.isAlertEnabled}:min=${it.alertMin}:max=${it.alertMax}" }}")
                val configs = dao.getAlertEnabledConfigs()
                alertCache.clear()
                // Normalize key khi lưu cache để lookup luôn khớp dù DB lưu upper/lowercase
                configs.forEach { cfg ->
                    val normalizedKey = normalizeMetricKey(cfg.metricKey)
                    alertCache[normalizedKey] = AlertConfig(cfg.isAlertEnabled, cfg.alertMin, cfg.alertMax)
                }
                Log.d(TAG, "Alert cache refreshed: ${alertCache.size} active configs → ${alertCache.keys.toList()}")
            } catch (e: Exception) {
                Log.e(TAG, "Failed to refresh alert cache", e)
            }
        }
    }

    /** Kiểm tra ngưỡng và bắn notification nếu cần. Suspend — gọi trong coroutine context. */
    private suspend fun checkAndFireAlert(deviceId: String, metricKey: String, value: Double) {
        val ctx = applicationContext ?: return
        refreshAlertCacheIfNeeded()
        val key = normalizeMetricKey(metricKey)
        val alertConfig = alertCache[key]
        Log.d(TAG, "checkAlert: $metricKey($key)=$value | cacheSize=${alertCache.size} config=$alertConfig")
        if (alertConfig == null || !alertConfig.isEnabled) return
        val def = ALERT_DEFS[key] ?: run {
            Log.w(TAG, "checkAlert: no MetricAlertDef for '$key' — add entry to ALERT_DEFS in BleDataRouter")
            return
        }
        val threshold = when {
            alertConfig.max != null && value > alertConfig.max -> alertConfig.max
            alertConfig.min != null && value < alertConfig.min -> alertConfig.min
            else -> { Log.d(TAG, "checkAlert: $key=$value in range - no alert"); return }
        }
        val isAboveMax = threshold == alertConfig.max
        val deviceName = deviceNameLookup?.invoke(deviceId)?.ifEmpty { "…${deviceId.takeLast(5)}" }
            ?: "…${deviceId.takeLast(5)}"
        val direction = if (isAboveMax) "vượt ngưỡng tối đa ${def.formatValue(threshold)}"
                        else "dưới ngưỡng tối thiểu ${def.formatValue(threshold)}"

        Log.i(TAG, "ALERT: $key=$value ${if (isAboveMax) ">" else "<"} $threshold")
        AlertNotificationHelper.fire(
            context    = ctx,
            cooldownKey = "$deviceId/$key",
            notifId    = 3000 + abs((deviceId + key).hashCode()) % 1000,
            title      = "Cảnh báo ${def.displayName}",
            body       = "[${java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault()).format(java.util.Date())}] $deviceName: ${def.formatValue(value)} - $direction",
            cooldownMs = def.cooldownMs
        )
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Live Data Flow (Branch 1 - UI)
    // ═════════════════════════════════════════════════════════════════════════════
    
    /**
     * SharedFlow for live metrics - throttled to avoid overwhelming React Native
     * Flow: BLE → SharedFlow → EventEmitter (throttled 1s) → React Native
     */
    private val _liveMetricsFlow = MutableSharedFlow<LiveMetric>(
        replay = 1,
        extraBufferCapacity = 100
    )
    
    val liveMetricsFlow: Flow<LiveMetric> = _liveMetricsFlow
        .conflate()  // Keep only latest value, drop older ones

    // ═════════════════════════════════════════════════════════════════════════════
    // Data Classes
    // ═════════════════════════════════════════════════════════════════════════════
    
    data class LiveMetric(
        val deviceId: String,
        val metricKey: String,
        val value: Double,
        val unit: String?,
        val timestamp: Long,
        val rawRef: String? = null  // For linking to raw packet
    )

    data class DecodedPacket(
        val rawRef: String,           // UUID for raw packet
        val deviceId: String,
        val metricKey: String,        // "heart_rate", "spo2", etc.
        val value: Double,
        val unit: String?,
        val capturedAt: Long,
        val rawPayload: String?,      // Base64 encoded raw data
        val isValid: Boolean = true,
        val filteredReason: String? = null
    )

    // ═════════════════════════════════════════════════════════════════════════════
    // Buffer Storage (Branch 2 - Database)
    // ═════════════════════════════════════════════════════════════════════════════
    
    private val rawPacketBuffer = mutableListOf<BufferedRawPacket>()
    private val observationBuffer = mutableListOf<BufferedObservation>()
    private val bufferLock = Any()
    
    private val bufferTimerHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private val flushRunnable = Runnable { flushBuffers() }
    private var isTimerRunning = false

    data class BufferedRawPacket(
        val rawPacketId: String,
        val deviceId: String,
        val payload: String,
        val encoding: String = "base64",
        val capturedAt: Long
    )

    data class BufferedObservation(
        val deviceId: String,
        val metricKey: String,
        val valueType: String = "NUMBER",
        val value: String,
        val unit: String?,
        val capturedAt: Long,
        val rawRef: String?,
        val envelopeId: String? = null,
        val syncStatus: Int = 0,
        val createdAt: Long = System.currentTimeMillis(),
        val qualityScore: Float? = null
    )

    // ═════════════════════════════════════════════════════════════════════════════
    // Process Data (Y-Split Entry Point)
    // ═════════════════════════════════════════════════════════════════════════════
    
    /**
     * Main entry point for BLE data from Foreground Service
     * This should be called from any thread - processing happens on Default dispatcher
     * 
     * @param deviceId MAC address
     * @param rawPayloads List of Base64 encoded raw BLE packets
     * @param decodedMetrics Map of metricKey -> (value, unit, timestamp)
     */
    fun processRawData(
        deviceId: String,
        rawPayloads: List<ByteArray>,
        decodedMetrics: Map<String, Triple<Double, String?, Long>>
    ) {
        CoroutineScope(Dispatchers.Default).launch {
            processDataInternal(deviceId, rawPayloads, decodedMetrics)
        }
    }

    private suspend fun processDataInternal(
        deviceId: String,
        rawPayloads: List<ByteArray>,
        decodedMetrics: Map<String, Triple<Double, String?, Long>>
    ) {
        // Generate raw packet IDs and create raw packets
        val rawPackets = rawPayloads.map { rawBytes ->
            val rawRef = UUID.randomUUID().toString()
            val base64Payload = Base64.encodeToString(rawBytes, Base64.NO_WRAP)
            BufferedRawPacket(
                rawPacketId = rawRef,
                deviceId = deviceId,
                payload = base64Payload,
                capturedAt = System.currentTimeMillis()
            )
        }

        // Create raw ref map for linking observations
        val rawRefMap = rawPackets.associateBy { it.rawPacketId }
        var rawRefIndex = 0

        // Process each decoded metric
        for ((metricKey, metricData) in decodedMetrics) {
            val (value, unit, timestamp) = metricData
            
            // Apply noise filter
            val filtered = applyNoiseFilter(deviceId, metricKey, value, unit, timestamp)
            
            if (filtered.isValid) {
                // Y-SPLIT: Send to both branches

                // Branch 1: Live UI (throttled by SharedFlow)
                _liveMetricsFlow.emit(
                    LiveMetric(
                        deviceId = deviceId,
                        metricKey = metricKey,
                        value = value,
                        unit = unit,
                        timestamp = timestamp,
                        rawRef = rawRefMap.keys.elementAtOrNull(rawRefIndex)
                    )
                )

                // Branch 3: Alert check (non-blocking, cooldown handled inside)
                checkAndFireAlert(deviceId, metricKey, value)

                // Branch 2: Storage Buffer
                synchronized(bufferLock) {
                    observationBuffer.add(
                        BufferedObservation(
                            deviceId = deviceId,
                            metricKey = metricKey,
                            valueType = "NUMBER",
                            value = value.toString(),
                            unit = unit,
                            capturedAt = timestamp,
                            rawRef = rawRefMap.keys.elementAtOrNull(rawRefIndex),
                            createdAt = System.currentTimeMillis(),
                            qualityScore = null  // decodedMetrics path không có BLE flags
                        )
                    )
                    
                    // Add raw packet to buffer
                    rawRefMap.values.forEach { rawPacket ->
                        rawPacketBuffer.add(rawPacket)
                    }
                    
                    // Check if should flush
                    if (observationBuffer.size >= config.bufferSize) {
                        flushBuffersInternal()
                    }
                    
                    // Start/reset timer
                    startBufferTimer()
                }
            } else {
                Log.d(TAG, "Filtered out: ${filtered.filteredReason} for $metricKey=$value at $timestamp")
            }
            
            rawRefIndex++
        }
    }

    /**
     * Alternative entry: direct observation (already decoded, with optional raw packet)
     */
    fun processObservation(
        deviceId: String,
        metricKey: String,
        value: Double,
        unit: String?,
        timestamp: Long,
        rawBytes: ByteArray? = null
    ) {
        CoroutineScope(Dispatchers.Default).launch {
            val filtered = applyNoiseFilter(deviceId, metricKey, value, unit, timestamp)

            if (filtered.isValid) {
                // Generate raw ref if raw bytes provided
                val rawRef: String? = if (rawBytes != null) {
                    val ref = UUID.randomUUID().toString()
                    // Buffer raw packet
                    val base64Payload = Base64.encodeToString(rawBytes, Base64.NO_WRAP)
                    val rawPacket = BufferedRawPacket(
                        rawPacketId = ref,
                        deviceId = deviceId,
                        payload = base64Payload,
                        encoding = "base64",
                        capturedAt = timestamp
                    )
                    synchronized(bufferLock) {
                        rawPacketBuffer.add(rawPacket)
                    }
                    ref
                } else null

                // Y-SPLIT

                // Branch 1: Live UI
                _liveMetricsFlow.emit(
                    LiveMetric(deviceId, metricKey, value, unit, timestamp, rawRef)
                )

                // Branch 3: Alert check
                checkAndFireAlert(deviceId, metricKey, value)

                // Branch 2: Storage Buffer
                synchronized(bufferLock) {
                    observationBuffer.add(
                        BufferedObservation(
                            deviceId = deviceId,
                            metricKey = metricKey,
                            value = value.toString(),
                            unit = unit,
                            capturedAt = timestamp,
                            rawRef = rawRef,
                            createdAt = System.currentTimeMillis()
                        )
                    )

                    if (observationBuffer.size >= config.bufferSize) {
                        flushBuffersInternal()
                    }
                    startBufferTimer()
                }
            }
        }
    }

    /**
     * Entry point for multiple metrics from ONE raw packet
     * - Creates 1 rawRef for the entire packet
     * - Multiple observations share the same rawRef
     */
    fun processMetricsWithRaw(
        deviceId: String,
        rawBytes: ByteArray,
        metrics: List<ParsedMetric>,
        timestamp: Long
    ) {
        CoroutineScope(Dispatchers.Default).launch {
            // Create 1 rawRef for this packet
            val rawRef = UUID.randomUUID().toString()
            val base64Payload = Base64.encodeToString(rawBytes, Base64.NO_WRAP)
            val rawPacket = BufferedRawPacket(
                rawPacketId = rawRef,
                deviceId = deviceId,
                payload = base64Payload,
                encoding = "base64",
                capturedAt = timestamp
            )

            synchronized(bufferLock) {
                // Buffer raw packet ONCE
                rawPacketBuffer.add(rawPacket)
            }

            // Process each metric - all share same rawRef
            for (metric in metrics) {
                val filtered = applyNoiseFilter(deviceId, metric.type, metric.value.toDouble(), metric.unit, timestamp)

                if (filtered.isValid) {
                    // Y-SPLIT

                    // Branch 1: Live UI
                    _liveMetricsFlow.emit(
                        LiveMetric(deviceId, metric.type, metric.value.toDouble(), metric.unit, timestamp, rawRef)
                    )

                    // Branch 3: Alert check
                    checkAndFireAlert(deviceId, metric.type, metric.value.toDouble())

                    // Branch 2: Storage Buffer
                    synchronized(bufferLock) {
                        observationBuffer.add(
                            BufferedObservation(
                                deviceId = deviceId,
                                metricKey = metric.type,
                                value = metric.value.toString(),
                                unit = metric.unit,
                                capturedAt = timestamp,
                                rawRef = rawRef,
                                createdAt = System.currentTimeMillis(),
                                qualityScore = metric.qualityScore
                            )
                        )

                        if (observationBuffer.size >= config.bufferSize) {
                            flushBuffersInternal()
                        }
                        startBufferTimer()
                    }
                }
            }
        }
    }

    /**
     * Noise filtering based on physiological limits
     */
    private fun applyNoiseFilter(
        deviceId: String,
        metricKey: String,
        value: Double,
        unit: String?,
        timestamp: Long
    ): DecodedPacket {
        val isValid: Boolean
        val reason: String?
        
        when (metricKey.uppercase()) {
            "HEART_RATE", "HEARTRATE", "HR" -> {
                isValid = value.toInt() in config.noiseFilter.heartRateMin..config.noiseFilter.heartRateMax
                reason = if (!isValid) "Heart rate out of range [$value]" else null
            }
            "SPO2", "OXYGEN_SATURATION", "OXYGEN", "SPO2" -> {
                isValid = value.toInt() in config.noiseFilter.spo2Min..config.noiseFilter.spo2Max
                reason = if (!isValid) "SpO2 out of range [$value]" else null
            }
            "temperature", "body_temperature", "skin_temperature" -> {
                isValid = value.toFloat() in config.noiseFilter.temperatureMin..config.noiseFilter.temperatureMax
                reason = if (!isValid) "Temperature out of range [$value]" else null
            }
            else -> {
                // No filter for unknown metrics - accept all
                isValid = true
                reason = null
            }
        }
        
        return DecodedPacket(
            rawRef = UUID.randomUUID().toString(),
            deviceId = deviceId,
            metricKey = metricKey,
            value = value,
            unit = unit,
            capturedAt = timestamp,
            rawPayload = null,
            isValid = isValid,
            filteredReason = reason
        )
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Buffer Timer Management
    // ═════════════════════════════════════════════════════════════════════════════
    
    private fun startBufferTimer() {
        if (!isTimerRunning) {
            isTimerRunning = true
            bufferTimerHandler.postDelayed(flushRunnable, config.flushIntervalMs)
        }
    }

    private fun stopBufferTimer() {
        isTimerRunning = false
        bufferTimerHandler.removeCallbacks(flushRunnable)
    }

    fun flushBuffers() {
        synchronized(bufferLock) {
            flushBuffersInternal()
        }
    }

    private fun flushBuffersInternal() {
        stopBufferTimer()

        val bufferSize = rawPacketBuffer.size + observationBuffer.size
        Log.d(TAG, "flushBuffersInternal called - rawPackets=${rawPacketBuffer.size}, observations=${observationBuffer.size}, total=$bufferSize")

        if (rawPacketBuffer.isEmpty() && observationBuffer.isEmpty()) {
            Log.d(TAG, "flushBuffersInternal - buffers empty, skipping")
            return
        }

        Log.d(TAG, "flushBuffersInternal - START FLUSH to DB")

        // Copy buffers
        val rawPacketsToFlush = rawPacketBuffer.toList()
        val observationsToFlush = observationBuffer.toList()
        
        // Clear originals
        rawPacketBuffer.clear()
        observationBuffer.clear()

        // Flush to database on IO thread
        CoroutineScope(Dispatchers.IO).launch {
            try {
                databaseFlush(rawPacketsToFlush, observationsToFlush)
                Log.d(TAG, "Flushed ${rawPacketsToFlush.size} raw packets, ${observationsToFlush.size} observations")
            } catch (e: Exception) {
                Log.e(TAG, "Flush failed", e)
                // Re-add to buffers on failure for retry
                synchronized(bufferLock) {
                    rawPacketBuffer.addAll(0, rawPacketsToFlush)
                    observationBuffer.addAll(0, observationsToFlush)
                }
            }
        }
    }

    private suspend fun databaseFlush(
        rawPackets: List<BufferedRawPacket>,
        observations: List<BufferedObservation>
    ) {
        // This will be called from BleModule which has access to DAOs
        // Or via a direct database call through the module
        DatabaseFlushCallback?.invoke(rawPackets, observations)
    }

    var DatabaseFlushCallback: ((List<BufferedRawPacket>, List<BufferedObservation>) -> Unit)? = null

    // ═════════════════════════════════════════════════════════════════════════════
    // Utility Methods
    // ═════════════════════════════════════════════════════════════════════════════
    
    fun getBufferStats(): Map<String, Any> = synchronized(bufferLock) {
        mapOf(
            "rawPacketBufferSize" to rawPacketBuffer.size,
            "observationBufferSize" to observationBuffer.size,
            "timerRunning" to isTimerRunning
        )
    }

    fun shutdown() {
        stopBufferTimer()
        flushBuffers()
    }
}
