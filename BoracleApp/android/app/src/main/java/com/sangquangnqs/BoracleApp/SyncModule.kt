package com.sangquangnqs.BoracleApp

import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.database.entity.RawPacketEntity
import kotlinx.coroutines.runBlocking

/**
 * SyncModule - Native Bridge cho Sync Operations
 *
 * Chịu trách nhiệm:
 * - SyncEnvelopes: sync batch management
 * - RawPackets: raw BLE data storage
 * - OfflineQueue: offline operation queue
 * - SyncConflicts: conflict resolution
 */
class SyncModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "SyncModule"
        const val TAG = "SyncModule"
    }

    override fun getName(): String = NAME

    private fun sendEvent(eventName: String, params: WritableMap?) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // DAO Getters
    // ═════════════════════════════════════════════════════════════════════════════

    private fun getSyncEnvelopeDao() = BoracleDatabase.getSyncEnvelopeDao(reactContext)
    private fun getRawPacketDao() = BoracleDatabase.getRawPacketDao(reactContext)
    private fun getOfflineQueueDao() = BoracleDatabase.getOfflineQueueDao(reactContext)
    private fun getSyncConflictDao() = BoracleDatabase.getSyncConflictDao(reactContext)
    private fun getObservationDao() = BoracleDatabase.getHealthObservationDao(reactContext)

    // ═════════════════════════════════════════════════════════════════════════════
    // SyncEnvelope Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun insertSyncEnvelope(envelopeId: String, idempotencyKey: String, status: String, observationCount: Int, promise: Promise) {
        runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.SyncEnvelopeEntity(
                    envelopeId = envelopeId,
                    idempotencyKey = idempotencyKey,
                    status = status,
                    observationCount = observationCount
                )
                val id = getSyncEnvelopeDao().insertSync(entity)
                promise.resolve(id)
            } catch (e: Exception) {
                Log.e(TAG, "insertSyncEnvelope failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun updateSyncEnvelopeStatus(envelopeId: String, status: String, sentAt: Double, promise: Promise) {
        runBlocking {
            try {
                getSyncEnvelopeDao().updateStatus(envelopeId, status, if (sentAt > 0) sentAt.toLong() else null)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "updateSyncEnvelopeStatus failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun markSyncEnvelopeFailed(envelopeId: String, error: String, promise: Promise) {
        runBlocking {
            try {
                getSyncEnvelopeDao().markFailed(envelopeId, error)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "markSyncEnvelopeFailed failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getSyncEnvelope(envelopeId: String, promise: Promise) {
        runBlocking {
            try {
                val env = getSyncEnvelopeDao().getByIdSync(envelopeId)
                if (env != null) {
                    val result = Arguments.createMap().apply {
                        putString("envelopeId", env.envelopeId)
                        putString("idempotencyKey", env.idempotencyKey)
                        putString("status", env.status)
                        putDouble("sentAt", env.sentAt?.toDouble() ?: 0.0)
                        putInt("retryCount", env.retryCount)
                        putString("lastError", env.lastError ?: "")
                        putInt("observationCount", env.observationCount)
                        putDouble("createdAt", env.createdAt.toDouble())
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getSyncEnvelope failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getFailedEnvelopeCount(promise: Promise) {
        runBlocking {
            try {
                val count = getSyncEnvelopeDao().getFailedCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getRecentSyncEnvelopes(limit: Int, promise: Promise) {
        runBlocking {
            try {
                val envelopes = getSyncEnvelopeDao().getRecent(limit)
                val result = Arguments.createArray()
                envelopes.forEach { env ->
                    val map = Arguments.createMap().apply {
                        putString("envelopeId", env.envelopeId)
                        putString("idempotencyKey", env.idempotencyKey)
                        putString("status", env.status)
                        putDouble("sentAt", env.sentAt?.toDouble() ?: 0.0)
                        putInt("retryCount", env.retryCount)
                        putString("lastError", env.lastError ?: "")
                        putInt("observationCount", env.observationCount)
                        putDouble("createdAt", env.createdAt.toDouble())
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getRecentSyncEnvelopes failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // RawPacket Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getUnsyncedRawPackets(limit: Int, promise: Promise) {
        runBlocking {
            try {
                val packets = getRawPacketDao().getUnsynced(limit)
                val result = Arguments.createArray()
                packets.forEach { pkt ->
                    val map = Arguments.createMap().apply {
                        putString("rawPacketId", pkt.rawPacketId)
                        putString("payload", pkt.payload)
                        putString("encoding", pkt.encoding)
                        putInt("syncStatus", pkt.syncStatus)
                        putDouble("createdAt", pkt.createdAt.toDouble())
                        putDouble("syncedAt", pkt.syncedAt?.toDouble() ?: 0.0)
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getUnsyncedRawPackets failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun insertRawPacket(rawPacketId: String, payload: String, encoding: String, promise: Promise) {
        runBlocking {
            try {
                val entity = RawPacketEntity(
                    rawPacketId = rawPacketId,
                    payload = payload,
                    encoding = encoding
                )
                val id = getRawPacketDao().insertSync(entity)
                promise.resolve(id)
            } catch (e: Exception) {
                Log.e(TAG, "insertRawPacket failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun markRawPacketsSynced(ids: String, promise: Promise) {
        runBlocking {
            try {
                val idList = ids.split(",").map { it.trim() }
                getRawPacketDao().markSynced(idList)
                promise.resolve(idList.size)
            } catch (e: Exception) {
                Log.e(TAG, "markRawPacketsSynced failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun deleteSyncedRawPackets(beforeTime: Double, promise: Promise) {
        runBlocking {
            try {
                getRawPacketDao().deleteSyncedBefore(beforeTime.toLong())
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "deleteSyncedRawPackets failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getRawPacketCount(promise: Promise) {
        runBlocking {
            try {
                val count = getRawPacketDao().getCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getUnsyncedRawPacketCount(promise: Promise) {
        runBlocking {
            try {
                val count = getRawPacketDao().getUnsyncedCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Offline Queue Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun saveOfflineQueueItem(
        id: String,
        type: String,
        data: String,
        timestamp: Double,
        retryCount: Int,
        maxRetries: Int,
        status: String,
        lastError: String,
        promise: Promise
    ) {
        runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.OfflineQueueEntity(
                    id = id,
                    type = type,
                    data = data,
                    timestamp = timestamp.toLong(),
                    retryCount = retryCount,
                    maxRetries = maxRetries,
                    status = status,
                    lastError = lastError.ifEmpty { null },
                    createdAt = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).format(java.util.Date())
                )
                val rowId = getOfflineQueueDao().insert(entity)
                promise.resolve(rowId > 0)
            } catch (e: Exception) {
                Log.e(TAG, "saveOfflineQueueItem failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getPendingOfflineQueueItems(limit: Int, promise: Promise) {
        runBlocking {
            try {
                val items = getOfflineQueueDao().getPending(limit)
                val result = Arguments.createArray()
                items.forEach { item ->
                    val map = Arguments.createMap().apply {
                        putString("id", item.id)
                        putString("type", item.type)
                        putString("data", item.data)
                        putDouble("timestamp", item.timestamp.toDouble())
                        putInt("retryCount", item.retryCount)
                        putInt("maxRetries", item.maxRetries)
                        putString("status", item.status)
                        putString("lastError", item.lastError ?: "")
                        putString("createdAt", item.createdAt)
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getPendingOfflineQueueItems failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun updateOfflineQueueItemStatus(id: String, status: String, lastError: String, promise: Promise) {
        runBlocking {
            try {
                val count = getOfflineQueueDao().updateStatus(id, status, lastError.ifEmpty { null })
                promise.resolve(count > 0)
            } catch (e: Exception) {
                Log.e(TAG, "updateOfflineQueueItemStatus failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun deleteOfflineQueueItem(id: String, promise: Promise) {
        runBlocking {
            try {
                val count = getOfflineQueueDao().delete(id)
                promise.resolve(count > 0)
            } catch (e: Exception) {
                Log.e(TAG, "deleteOfflineQueueItem failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun clearCompletedOfflineQueueItems(promise: Promise) {
        runBlocking {
            try {
                val count = getOfflineQueueDao().clearCompleted()
                promise.resolve(count)
            } catch (e: Exception) {
                Log.e(TAG, "clearCompletedOfflineQueueItems failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getOfflineQueueCounts(promise: Promise) {
        runBlocking {
            try {
                val counts = getOfflineQueueDao().getCountsByStatus()
                val result = Arguments.createMap().apply {
                    counts.forEach { count ->
                        when (count.status) {
                            "pending", "in_progress" -> putInt("pending", count.cnt)
                            "failed" -> putInt("failed", count.cnt)
                            "completed" -> putInt("completed", count.cnt)
                        }
                    }
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getOfflineQueueCounts failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Sync Conflict Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun saveSyncConflict(
        id: String,
        localData: String,
        localTimestamp: Double,
        localVersion: Int,
        serverData: String,
        serverTimestamp: Double,
        serverVersion: Int,
        policy: String,
        promise: Promise
    ) {
        runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.SyncConflictEntity(
                    id = id,
                    localData = localData.ifEmpty { null },
                    localTimestamp = if (localTimestamp > 0) localTimestamp.toLong() else null,
                    localVersion = if (localVersion > 0) localVersion else null,
                    serverData = serverData.ifEmpty { null },
                    serverTimestamp = if (serverTimestamp > 0) serverTimestamp.toLong() else null,
                    serverVersion = if (serverVersion > 0) serverVersion else null,
                    policy = policy.ifEmpty { null }
                )
                val rowId = getSyncConflictDao().insert(entity)
                promise.resolve(rowId > 0)
            } catch (e: Exception) {
                Log.e(TAG, "saveSyncConflict failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getPendingSyncConflicts(promise: Promise) {
        runBlocking {
            try {
                val conflicts = getSyncConflictDao().getPending()
                val result = Arguments.createArray()
                conflicts.forEach { conflict ->
                    val map = Arguments.createMap().apply {
                        putString("id", conflict.id)
                        putString("localData", conflict.localData ?: "")
                        putDouble("localTimestamp", conflict.localTimestamp?.toDouble() ?: 0.0)
                        putInt("localVersion", conflict.localVersion ?: 0)
                        putString("serverData", conflict.serverData ?: "")
                        putDouble("serverTimestamp", conflict.serverTimestamp?.toDouble() ?: 0.0)
                        putInt("serverVersion", conflict.serverVersion ?: 0)
                        putString("status", conflict.status)
                        putString("policy", conflict.policy ?: "")
                        putDouble("resolvedAt", conflict.resolvedAt?.toDouble() ?: 0.0)
                        putString("resolvedData", conflict.resolvedData ?: "")
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getPendingSyncConflicts failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun resolveSyncConflict(id: String, resolvedData: String, resolvedAt: Double, promise: Promise) {
        runBlocking {
            try {
                val count = getSyncConflictDao().resolve(id, resolvedAt.toLong(), resolvedData)
                promise.resolve(count > 0)
            } catch (e: Exception) {
                Log.e(TAG, "resolveSyncConflict failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun clearOldSyncConflicts(cutoffTimestamp: Double, promise: Promise) {
        runBlocking {
            try {
                val count = getSyncConflictDao().clearOldResolved(cutoffTimestamp.toLong())
                promise.resolve(count)
            } catch (e: Exception) {
                Log.e(TAG, "clearOldSyncConflicts failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Observations Sync Helpers
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getUnsyncedObservations(limit: Int, promise: Promise) {
        Log.d(TAG, "getUnsyncedObservations: limit=$limit")

        runBlocking {
            try {
                val observations = getObservationDao().getUnsynced(limit)

                val result = Arguments.createArray()
                observations.forEach { obs ->
                    val map = Arguments.createMap().apply {
                        putString("id", obs.observationId)
                        putString("deviceId", obs.deviceId)
                        putString("metricKey", obs.metricKey)
                        putDouble("value", obs.value.toDoubleOrNull() ?: 0.0)
                        putDouble("timestamp", obs.capturedAt.toDouble())
                    }
                    result.pushMap(map)
                }

                Log.d(TAG, "getUnsyncedObservations: returning ${result.size()} observations")
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getUnsyncedObservations failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun markObservationsSynced(ids: String, promise: Promise) {
        Log.d(TAG, "markObservationsSynced: ids=$ids")

        runBlocking {
            try {
                val idList = ids.split(",").map { it.trim() }
                getObservationDao().markSynced(idList)

                Log.d(TAG, "markObservationsSynced: marked ${idList.size} observations as synced")
                promise.resolve(idList.size)
            } catch (e: Exception) {
                Log.e(TAG, "markObservationsSynced failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for RN event emitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for RN event emitter
    }
}
