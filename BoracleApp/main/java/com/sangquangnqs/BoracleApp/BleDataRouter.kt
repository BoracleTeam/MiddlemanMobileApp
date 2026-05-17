package com.sangquangnqs.BoracleApp

import android.util.Base64
import android.util.Log
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.flow.internal.ChannelFlow
import java.util.UUID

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
        val createdAt: Long = System.currentTimeMillis()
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
                            createdAt = System.currentTimeMillis()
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
     * Alternative entry: direct observation (already decoded, no raw packet)
     */
    fun processObservation(
        deviceId: String,
        metricKey: String,
        value: Double,
        unit: String?,
        timestamp: Long,
        rawRef: String? = null
    ) {
        CoroutineScope(Dispatchers.Default).launch {
            val filtered = applyNoiseFilter(deviceId, metricKey, value, unit, timestamp)
            
            if (filtered.isValid) {
                // Y-SPLIT
                
                // Branch 1: Live UI
                _liveMetricsFlow.emit(
                    LiveMetric(deviceId, metricKey, value, unit, timestamp, rawRef)
                )
                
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
