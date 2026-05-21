package com.sangquangnqs.BoracleApp.ble

import android.util.Log
import java.util.UUID

/**
 * Handles fragmented BLE packets when characteristic value exceeds MTU
 * BLE has default MTU of 23 bytes; larger values require fragmentation
 */
class MtuFragmentHandler(private val packageName: String) {
    private val TAG = "BleForegroundService"

    // Buffer for incomplete packets: MAC_UUID -> ByteArray
    private val pendingBuffers = HashMap<String, ByteArray>()
    private val pendingSizes = HashMap<String, Int>()
    private val lock = Object()

    /**
     * Process incoming characteristic value with fragmentation handling
     * @return Complete data if packet is complete, null if more data expected
     */
    fun processPacket(mac: String, uuid: UUID, offset: Int, data: ByteArray, isLastPacket: Boolean): ByteArray? {
        synchronized(lock) {
            val key = "$mac:$uuid"

            if (offset == 0 && isLastPacket) {
                // Single packet, no fragmentation
                return data
            }

            if (offset == 0) {
                // First packet of fragmented data
                val estimatedLength = data.size * 4
                pendingBuffers[key] = ByteArray(estimatedLength)
                pendingSizes[key] = data.size
                System.arraycopy(data, 0, pendingBuffers[key]!!, 0, data.size)
                Log.v(TAG, "Fragmented packet started: $key, ${data.size} bytes")
                return null
            }

            // Subsequent packet
            val buffer = pendingBuffers[key]
            val currentSize = pendingSizes[key] ?: -1
            if (buffer == null || currentSize < 0) {
                Log.w(TAG, "Received fragmented packet without start: $key")
                return data
            }

            // Append data
            if (offset + data.size <= buffer.size) {
                System.arraycopy(data, 0, buffer, offset, data.size)
                pendingSizes[key] = maxOf(currentSize, offset + data.size)
            } else {
                // Buffer overflow - clear and return partial
                Log.w(TAG, "Fragmented packet buffer overflow for $key, clearing")
                pendingBuffers.remove(key)
                pendingSizes.remove(key)
                return data
            }

            if (isLastPacket) {
                val completeData = buffer.copyOf(pendingSizes[key]!!)
                pendingBuffers.remove(key)
                pendingSizes.remove(key)
                Log.v(TAG, "Fragmented packet complete: $key, ${completeData.size} bytes")
                return completeData
            }

            return null
        }
    }

    /**
     * Clear pending packet for device
     */
    fun clearPending(mac: String) {
        synchronized(lock) {
            val keysToRemove = pendingBuffers.keys.filter { it.startsWith("$mac:") }
            keysToRemove.forEach {
                pendingBuffers.remove(it)
                pendingSizes.remove(it)
            }
        }
    }

    /**
     * Clear all pending packets
     */
    fun clearAll() {
        synchronized(lock) {
            pendingBuffers.clear()
            pendingSizes.clear()
        }
    }
}
