package com.sangquangnqs.BoracleApp

import android.Manifest
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import java.util.UUID

/**
 * BleModule - Native Bridge cho BLE Foreground Service
 */
class BleModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext),
    ActivityEventListener,
    PermissionListener {

    private val bleScanReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            intent?.let {
                when (it.action) {
                    "com.sangquangnqs.BLE_SCAN_RESULT" -> {
                        val address = it.getStringExtra("address") ?: return
                        val name = it.getStringExtra("name") ?: ""
                        val rssi = it.getIntExtra("rssi", 0)
                        val timestamp = it.getLongExtra("timestamp", System.currentTimeMillis())
                        val serviceUuids = it.getStringArrayListExtra("serviceUuids")

                        Log.d(TAG, "BLE scan result received: $address ($name), UUIDs: $serviceUuids")

                        val params = Arguments.createMap().apply {
                            putString("address", address)
                            putString("name", name)
                            putInt("rssi", rssi)
                            putDouble("timestamp", timestamp.toDouble())
                            if (serviceUuids != null) {
                                val uuidArray = Arguments.createArray()
                                serviceUuids.forEach { uuid -> uuidArray.pushString(uuid) }
                                putArray("serviceUUIDs", uuidArray)
                            }
                        }
                        sendEvent("com.sangquangnqs.BLE_SCAN_RESULT", params)
                    }
                    "com.sangquangnqs.BLE_SCAN_STOPPED" -> {
                        Log.d(TAG, "BLE scan stopped")
                        sendEvent("onBleScanStopped", null)
                    }
                    // FIX: Forward BLE_STATE_UPDATE from service to JS
                    "com.sangquangnqs.BLE_STATE_UPDATE" -> {
                        Log.d(TAG, "BLE state update received from service")
                        val devices = it.getParcelableArrayListExtra<android.os.Parcelable>("devices")
                        val devicesArray = Arguments.createArray()

                        devices?.forEach { parcelable ->
                            if (parcelable is android.os.Bundle) {
                                val deviceMap = Arguments.createMap().apply {
                                    putString("id", parcelable.getString("id"))
                                    putString("name", parcelable.getString("name"))
                                    putString("status", parcelable.getString("status"))
                                    putBoolean("isEnabled", parcelable.getBoolean("isEnabled"))
                                    putBoolean("isConnected", parcelable.getBoolean("isConnected"))
                                    putInt("lastHeartRate", parcelable.getInt("lastHeartRate"))
                                    putInt("lastBattery", parcelable.getInt("lastBattery"))
                                    putInt("lastSpo2", parcelable.getInt("lastSpo2"))
                                    putLong("lastSeen", parcelable.getLong("lastSeen"))
                                    putLong("connectedAt", parcelable.getLong("connectedAt"))
                                    putLong("stabilizedAt", parcelable.getLong("stabilizedAt"))
                                    putInt("retryCount", parcelable.getInt("retryCount"))
                                    putBoolean("isInGracePeriod", parcelable.getBoolean("isInGracePeriod"))
                                }
                                devicesArray.pushMap(deviceMap)
                            }
                        }

                        val params = Arguments.createMap().apply {
                            putArray("devices", devicesArray)
                        }
                        sendEvent("com.sangquangnqs.BLE_STATE_UPDATE", params)
                    }

                    // Handle metrics batch for Expo Go / dev mode (Bridge to JS)
                    // NOTE: This is deprecated - Native layer now uses BleDataRouter directly
                    "com.sangquangnqs.BLE_METRICS_BATCH" -> {
                        // Legacy support only - data now goes through BleDataRouter
                        Log.d(TAG, "BLE_METRICS_BATCH received (legacy path - data should use BleDataRouter)")
                    }
                }
            }
        }
    }

    // Bluetooth state change receiver
    private val bluetoothStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == BluetoothAdapter.ACTION_STATE_CHANGED) {
                val state = intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR)
                val previousState = intent.getIntExtra(BluetoothAdapter.EXTRA_PREVIOUS_STATE, BluetoothAdapter.ERROR)

                Log.d(TAG, "Bluetooth state changed: $previousState -> $state")

                val stateString = when (state) {
                    BluetoothAdapter.STATE_ON -> "on"
                    BluetoothAdapter.STATE_OFF -> "off"
                    BluetoothAdapter.STATE_TURNING_ON -> "turning_on"
                    BluetoothAdapter.STATE_TURNING_OFF -> "turning_off"
                    else -> "unknown"
                }

                val params = Arguments.createMap().apply {
                    putString("state", stateString)
                    putBoolean("isEnabled", state == BluetoothAdapter.STATE_ON)
                }
                sendEvent("onBluetoothStateChange", params)
            }
        }
    }

    init {
        reactContext.addActivityEventListener(this)

        // Register receiver for BLE scan results and state updates
        val filter = IntentFilter().apply {
            addAction("com.sangquangnqs.BLE_SCAN_RESULT")
            addAction("com.sangquangnqs.BLE_SCAN_STOPPED")
            addAction("com.sangquangnqs.BLE_STATE_UPDATE")
        }
        reactContext.registerReceiver(bleScanReceiver, filter, Context.RECEIVER_NOT_EXPORTED)

        // Register receiver for Bluetooth state changes (system-wide)
        val btStateFilter = IntentFilter().apply {
            addAction(BluetoothAdapter.ACTION_STATE_CHANGED)
        }
        reactContext.registerReceiver(bluetoothStateReceiver, btStateFilter, Context.RECEIVER_NOT_EXPORTED)

        // Register database flush callback for BleDataRouter
        BleDataRouter.DatabaseFlushCallback = { rawPackets, observations ->
            performDatabaseFlush(rawPackets, observations)
        }

        // Start collecting live metrics from SharedFlow
        startLiveMetricsCollection()
    }

    private fun sendEvent(eventName: String, params: WritableMap?) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // BleDataRouter Integration (Y-Split Architecture)
    // Uses BleDataRouter singleton for:
    // - Branch 1: Live metrics via SharedFlow (throttled)
    // - Branch 2: Buffer + DB via Coroutines
    // ═════════════════════════════════════════════════════════════════════════════

    private var bleDataRouterJob: Job? = null

    private fun performDatabaseFlush(
        rawPackets: List<BleDataRouter.BufferedRawPacket>,
        observations: List<BleDataRouter.BufferedObservation>
    ) {
        Log.d(TAG, "performDatabaseFlush START - rawPackets=${rawPackets.size}, observations=${observations.size}")

        CoroutineScope(Dispatchers.IO).launch {
            try {
                // Insert raw packets
                if (rawPackets.isNotEmpty()) {
                    Log.d(TAG, "Inserting ${rawPackets.size} raw packets to DB")
                    val rawEntities = rawPackets.map { p ->
                        com.sangquangnqs.BoracleApp.database.entity.RawPacketEntity(
                            rawPacketId = p.rawPacketId,
                            payload = p.payload,
                            encoding = p.encoding,
                            syncStatus = 0,
                            createdAt = p.capturedAt,
                            syncedAt = null
                        )
                    }
                    getRawPacketDao().insertAllSync(rawEntities)
                    Log.d(TAG, "Raw packets inserted successfully")
                }

                // Insert observations
                if (observations.isNotEmpty()) {
                    Log.d(TAG, "Inserting ${observations.size} observations to health_observations table")
                    observations.forEach { o ->
                        Log.v(TAG, "  OBS: device=${o.deviceId}, metric=${o.metricKey}, value=${o.value}, time=${o.capturedAt}")
                    }
                    val observationEntities = observations.map { o ->
                        com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity(
                            observationId = java.util.UUID.randomUUID().toString(),
                            deviceId = o.deviceId,
                            rawRef = o.rawRef,
                            envelopeId = null,
                            metricKey = o.metricKey,
                            valueType = o.valueType,
                            value = o.value,
                            unit = o.unit,
                            capturedAt = o.capturedAt,
                            syncStatus = 0,
                            createdAt = o.createdAt
                        )
                    }
                    getObservationDao().insertAllSync(observationEntities)
                    Log.d(TAG, "Observations inserted successfully - count=${observationEntities.size}")
                }

                Log.d(TAG, "DB Flush COMPLETE: ${rawPackets.size} raw, ${observations.size} observations")

                // Emit DB_UPDATED event to notify JS that new data is available
                Handler(Looper.getMainLooper()).post {
                    try {
                        Log.d(TAG, "EMITTING DB_UPDATED event from BleModule")
                        val params = Arguments.createMap().apply {
                            putDouble("timestamp", System.currentTimeMillis().toDouble())
                            putString("source", "ble_buffer_flush")
                            putInt("rawPacketsInserted", rawPackets.size)
                            putInt("observationsInserted", observations.size)
                        }
                        sendEvent("com.sangquangnqs.HealthDB.DB_UPDATED", params)
                        Log.d(TAG, "DB_UPDATED event emitted successfully")
                    } catch (e: Exception) {
                        Log.e(TAG, "Failed to emit DB_UPDATED event", e)
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "DB Flush failed", e)
            }
        }
    }

    private fun startLiveMetricsCollection() {
        if (bleDataRouterJob?.isActive == true) return

        bleDataRouterJob = CoroutineScope(Dispatchers.Default).launch {
            BleDataRouter.liveMetricsFlow.collect { metric ->
                // Emit to React Native
                val params = Arguments.createMap().apply {
                    putString("deviceId", metric.deviceId)
                    putString("metricKey", metric.metricKey)
                    putDouble("value", metric.value)
                    putString("unit", metric.unit ?: "")
                    putDouble("timestamp", metric.timestamp.toDouble())
                    putString("rawRef", metric.rawRef ?: "")
                }
                sendEvent("onLiveMetricUpdate", params)
            }
        }
    }

    private fun stopLiveMetricsCollection() {
        bleDataRouterJob?.cancel()
        bleDataRouterJob = null
    }

    private fun bufferObservation(deviceId: String, metricKey: String, value: Double, unit: String?, capturedAt: Long) {
        BleDataRouter.processObservation(deviceId, metricKey, value, unit, capturedAt)
    }

    private fun flushAllBuffers() {
        BleDataRouter.flushBuffers()
    }

    companion object {
        const val TAG = "BleModule"
        const val MODULE_NAME = "BleModule"
        const val PERMISSION_REQUEST_CODE = 1001
        
        // Intent Actions
        const val ACTION_START = "com.sangquangnqs.action.START_BLE"
        const val ACTION_STOP = "com.sangquangnqs.action.STOP_BLE"
        const val ACTION_CONNECT = "com.sangquangnqs.action.CONNECT"
        const val ACTION_DISCONNECT = "com.sangquangnqs.action.DISCONNECT"
        const val ACTION_SCAN = "com.sangquangnqs.action.SCAN"
        const val ACTION_STOP_SCAN = "com.sangquangnqs.action.STOP_SCAN"
        const val ACTION_ENABLE_DEVICE = "com.sangquangnqs.action.ENABLE_DEVICE"
        const val ACTION_DISABLE_DEVICE = "com.sangquangnqs.action.DISABLE_DEVICE"
        const val ACTION_ADD_DEVICE = "com.sangquangnqs.action.ADD_DEVICE"
        const val ACTION_REMOVE_DEVICE = "com.sangquangnqs.action.REMOVE_DEVICE"
        const val ACTION_GET_STATUS = "com.sangquangnqs.action.GET_STATUS"
        // NEW: Combined action for starting foreground service in scan mode
        const val ACTION_START_SCAN = "com.sangquangnqs.action.START_SCAN"
        
        // Intent Extras
        const val EXTRA_MAC = "mac_address"
        const val EXTRA_DEVICE_NAME = "device_name"
    }

    private var pendingPromise: Promise? = null

    override fun getName(): String = MODULE_NAME

    // PermissionListener implementation
    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<String>,
        grantResults: IntArray
    ): Boolean {
        if (requestCode == PERMISSION_REQUEST_CODE) {
            val allGranted = grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }
            Log.d(TAG, "Permission result: allGranted=$allGranted")
            
            pendingPromise?.let { promise ->
                if (allGranted) {
                    // Permissions granted, proceed with scan
                    Log.d(TAG, "Permissions granted, proceeding with scan")
                    proceedWithScan(promise)
                } else {
                    promise.reject("PERMISSION_DENIED", "Bluetooth permissions denied")
                }
                pendingPromise = null
            }
            return true
        }
        return false
    }

    // ActivityEventListener implementation
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        // Not used
    }

    override fun onNewIntent(intent: Intent) {
        // Not used
    }

    private fun isBluetoothEnabled(): Boolean {
        val bluetoothManager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return bluetoothManager?.adapter?.isEnabled == true
    }

    @ReactMethod
    fun startScan(options: ReadableMap?, promise: Promise) {
        Log.d(TAG, "startScan called")
        
        try {
            // Check permissions first
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val scanPerm = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.BLUETOOTH_SCAN)
                val connectPerm = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.BLUETOOTH_CONNECT)
                Log.d(TAG, "Permissions check - BLUETOOTH_SCAN: $scanPerm, BLUETOOTH_CONNECT: $connectPerm")
                
                if (scanPerm != PackageManager.PERMISSION_GRANTED || connectPerm != PackageManager.PERMISSION_GRANTED) {
                    val activity = reactContext.currentActivity as? PermissionAwareActivity
                    if (activity != null) {
                        Log.d(TAG, "Requesting permissions via PermissionAwareActivity")
                        pendingPromise = promise
                        activity.requestPermissions(
                            arrayOf(
                                Manifest.permission.BLUETOOTH_SCAN,
                                Manifest.permission.BLUETOOTH_CONNECT
                            ),
                            PERMISSION_REQUEST_CODE,
                            this
                        )
                        return
                    } else {
                        promise.reject("NO_ACTIVITY", "No activity available")
                        return
                    }
                }
            }
            
            // Permissions granted, proceed with scan
            proceedWithScan(promise)
        } catch (e: Exception) {
            Log.e(TAG, "startScan failed", e)
            promise.reject("SCAN_FAILED", e.message)
        }
    }
    
    private fun proceedWithScan(promise: Promise) {
        Log.d(TAG, ">>> proceedWithScan START")
        try {
            // Use ACTION_START_SCAN which combines starting service + initiating scan in one handler
            // This ensures the foreground service is properly initialized before scan
            val scanIntent = Intent(ACTION_START_SCAN).apply {
                setPackage(reactContext.packageName)
            }
            Log.d(TAG, ">>> proceedWithScan - starting foreground service")
            reactContext.startForegroundService(scanIntent)
            Log.d(TAG, ">>> proceedWithScan - service started")
            
            promise.resolve(true)
            Log.d(TAG, ">>> proceedWithScan END - promise resolved")
        } catch (e: Exception) {
            Log.e(TAG, ">>> proceedWithScan FAILED", e)
            promise.reject("SCAN_FAILED", e.message)
        }
    }

    @ReactMethod
    fun stopScan(promise: Promise) {
        Log.d(TAG, "stopScan called")
        
        try {
            val intent = Intent(ACTION_STOP_SCAN).apply {
                setPackage(reactContext.packageName)
            }
            reactContext.startService(intent)
            Log.d(TAG, "stopScan - stop scan intent sent")
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "stopScan failed", e)
            promise.reject("STOP_SCAN_FAILED", e.message)
        }
    }

    @ReactMethod
    fun connect(macAddress: String, deviceName: String?, promise: Promise) {
        Log.d(TAG, "connect called: $macAddress")
        
        try {
            val intent = Intent(ACTION_CONNECT).apply {
                setPackage(reactContext.packageName)
                putExtra(EXTRA_MAC, macAddress)
                deviceName?.let { putExtra(EXTRA_DEVICE_NAME, it) }
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "connect failed", e)
            promise.reject("CONNECT_FAILED", e.message)
        }
    }

    @ReactMethod
    fun disconnect(macAddress: String, promise: Promise) {
        Log.d(TAG, "disconnect called: $macAddress")

        try {
            val intent = Intent(ACTION_DISCONNECT).apply {
                setPackage(reactContext.packageName)
                putExtra(EXTRA_MAC, macAddress)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "disconnect failed", e)
            promise.reject("DISCONNECT_FAILED", e.message)
        }
    }

    @ReactMethod
    fun startService(devices: ReadableArray, promise: Promise) {
        Log.d(TAG, "startService called with ${devices.size()} devices")

        try {
            val intent = Intent(ACTION_START).apply {
                setPackage(reactContext.packageName)
                // FIX: Pass devices to service
                val ids = Arguments.createArray()
                val names = Arguments.createArray()
                for (i in 0 until devices.size()) {
                    val device = devices.getMap(i)
                    if (device != null) {
                        ids.pushString(device.getString("id"))
                        names.pushString(device.getString("name") ?: "")
                    }
                }
                putStringArrayListExtra("device_ids", ArrayList<String>().apply {
                    for (i in 0 until ids.size()) { add(ids.getString(i) ?: "") }
                })
                putStringArrayListExtra("device_names", ArrayList<String>().apply {
                    for (i in 0 until names.size()) { add(names.getString(i) ?: "") }
                })
            }
            reactContext.startForegroundService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "startService failed", e)
            promise.reject("START_SERVICE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun stopService(promise: Promise) {
        Log.d(TAG, "stopService called")
        
        try {
            val intent = Intent(ACTION_STOP).apply {
                setPackage(reactContext.packageName)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "stopService failed", e)
            promise.reject("STOP_SERVICE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun enableDevice(macAddress: String, promise: Promise) {
        Log.d(TAG, "enableDevice called: $macAddress")

        try {
            val intent = Intent(ACTION_ENABLE_DEVICE).apply {
                setPackage(reactContext.packageName)
                putExtra(EXTRA_MAC, macAddress)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "enableDevice failed", e)
            promise.reject("ENABLE_DEVICE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun disableDevice(macAddress: String, promise: Promise) {
        Log.d(TAG, "disableDevice called: $macAddress")

        try {
            val intent = Intent(ACTION_DISABLE_DEVICE).apply {
                setPackage(reactContext.packageName)
                putExtra(EXTRA_MAC, macAddress)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "disableDevice failed", e)
            promise.reject("DISABLE_DEVICE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun addDevice(deviceId: String, deviceName: String, promise: Promise) {
        Log.d(TAG, "addDevice called: $deviceId, $deviceName")

        try {
            val intent = Intent(ACTION_ADD_DEVICE).apply {
                setPackage(reactContext.packageName)
                putExtra(EXTRA_MAC, deviceId)
                putExtra(EXTRA_DEVICE_NAME, deviceName)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "addDevice failed", e)
            promise.reject("ADD_DEVICE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun removeDevice(deviceId: String, promise: Promise) {
        Log.d(TAG, "removeDevice called: $deviceId")

        try {
            val intent = Intent(ACTION_REMOVE_DEVICE).apply {
                setPackage(reactContext.packageName)
                putExtra(EXTRA_MAC, deviceId)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "removeDevice failed", e)
            promise.reject("REMOVE_DEVICE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun getServiceStatus(promise: Promise) {
        Log.d(TAG, "getServiceStatus called")

        try {
            val service = BleForegroundService.getInstance()
            val devices = service?.getCurrentDevices() ?: emptyList()

            val devicesArray = Arguments.createArray()
            devices.forEach { state ->
                val deviceMap = Arguments.createMap().apply {
                    putString("id", state.id)
                    putString("name", state.name)
                    putString("status", state.status.name.lowercase())
                    putBoolean("isEnabled", state.isEnabled)
                    putBoolean("isConnected", state.isConnected)
                    putInt("lastHeartRate", state.getMetric("HEART_RATE").toInt())
                    putInt("lastBattery", state.getMetric("BATTERY").toInt())
                    putInt("lastSpo2", state.getMetric("SPO2").toInt())
                    putLong("lastSeen", state.lastSeen)
                    putLong("connectedAt", state.connectedAt)
                    putLong("stabilizedAt", state.stabilizedAt)
                    putInt("retryCount", state.retryCount)
                    putBoolean("isInGracePeriod", state.isInGracePeriod)
                }
                devicesArray.pushMap(deviceMap)
            }

            val result = Arguments.createMap().apply {
                putBoolean("isRunning", service?.isRunning() ?: false)
                putBoolean("isScanning", service?.isScanning() ?: false)
                putArray("devices", devicesArray)
            }

            promise.resolve(result)
        } catch (e: Exception) {
            Log.e(TAG, "getServiceStatus failed", e)
            promise.reject("GET_STATUS_FAILED", e.message)
        }
    }

    @ReactMethod
    fun isBluetoothEnabled(promise: Promise) {
        promise.resolve(isBluetoothEnabled())
    }

    @ReactMethod
    fun getBluetoothState(promise: Promise) {
        val btManager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val adapter = btManager?.adapter

        if (adapter == null) {
            promise.resolve("unavailable")
            return
        }

        when (adapter.state) {
            BluetoothAdapter.STATE_ON -> promise.resolve("enabled")
            BluetoothAdapter.STATE_OFF -> promise.resolve("disabled")
            BluetoothAdapter.STATE_TURNING_ON, BluetoothAdapter.STATE_TURNING_OFF -> promise.resolve("disabled")
            else -> promise.resolve("unavailable")
        }
    }

    @ReactMethod
    fun enable(promise: Promise) {
        Log.d(TAG, "enable called")
        try {
            val btManager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
            val adapter = btManager?.adapter

            if (adapter == null) {
                promise.reject("ERROR", "Bluetooth adapter not available")
                return
            }

            if (adapter.isEnabled) {
                promise.resolve("already_enabled")
                return
            }

            // Try to enable directly
            val enabled = adapter.enable()
            if (enabled) {
                promise.resolve("enabled")
            } else {
                // Direct enable failed (may need system dialog), try with intent
                val enableIntent = Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE)
                enableIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                reactContext.startActivity(enableIntent)
                promise.resolve("request_sent")
            }
        } catch (e: SecurityException) {
            Log.e(TAG, "enable failed - permission denied", e)
            promise.reject("ERROR", "Bluetooth permission denied")
        } catch (e: Exception) {
            Log.e(TAG, "enable failed", e)
            promise.reject("ERROR", e.message)
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // DAO Getters (private)
    // ═════════════════════════════════════════════════════════════════════════════

    private fun getObservationDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getHealthObservationDao(reactContext)
    private fun getDeviceDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getDeviceDao(reactContext)
    private fun getDailySummaryDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getDailySummaryDao(reactContext)
    private fun getSyncEnvelopeDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getSyncEnvelopeDao(reactContext)
    private fun getRawPacketDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getRawPacketDao(reactContext)
    private fun getUserDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getUserDao(reactContext)
    private fun getLocalResolvedPointDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getLocalResolvedPointDao(reactContext)
    private fun getHealthAnalyticsDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getHealthAnalyticsDao(reactContext)
    private fun getAnalyticsDownsampleStateDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getAnalyticsDownsampleStateDao(reactContext)
    private fun getUserProfileDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getUserProfileDao(reactContext)
    private fun getOfflineQueueDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getOfflineQueueDao(reactContext)
    private fun getSyncConflictDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getSyncConflictDao(reactContext)
    private fun getActionLogDao() = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getActionLogDao(reactContext)

    // ═════════════════════════════════════════════════════════════════════════════
    // Health Observations Methods (dùng chung cho BLE và Health Connect)
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun upsertHealthObservations(observationsJson: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val jsonArray = org.json.JSONArray(observationsJson)
                
                // Collect all unique deviceIds and ensure they exist
                val deviceIds = mutableSetOf<String>()
                for (i in 0 until jsonArray.length()) {
                    val obj = jsonArray.getJSONObject(i)
                    val deviceId = obj.optString("deviceId", "healthconnect:android")
                    if (deviceId.isNotEmpty()) {
                        deviceIds.add(deviceId)
                    }
                }
                
                // Ensure all devices exist in database
                val deviceDao = getDeviceDao()
                deviceIds.forEach { deviceId ->
                    val existing = deviceDao.getByDeviceId(deviceId)
                    if (existing == null) {
                        Log.d(TAG, "Creating device $deviceId for foreign key constraint")
                        deviceDao.insertSync(
                            com.sangquangnqs.BoracleApp.database.entity.DeviceEntity(
                                deviceId = deviceId,
                                deviceType = if (deviceId.startsWith("healthconnect")) "HEALTH_CONNECT" else "UNKNOWN",
                                manufacturer = if (deviceId.startsWith("healthconnect")) "Google" else "",
                                name = if (deviceId.startsWith("healthconnect")) "Health Connect" else deviceId,
                                mode = if (deviceId.startsWith("healthconnect")) "HEALTH_CONNECT" else "UNKNOWN",
                                isEnabled = true,
                                isDeleted = false,
                                createdAt = System.currentTimeMillis(),
                                lastConnected = System.currentTimeMillis(),
                                lastSeen = System.currentTimeMillis(),
                                totalReadings = 0
                            )
                        )
                    }
                }
                
                // Now insert all observations
                val entities = mutableListOf<com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity>()
                for (i in 0 until jsonArray.length()) {
                    val obj = jsonArray.getJSONObject(i)
                    val deviceId = obj.optString("deviceId", "healthconnect:android")
                    if (deviceId.isEmpty()) continue
                    val metricKey = obj.optString("metricKey", obj.optString("metricType", ""))
                    val timestamp = obj.optLong("timestamp", System.currentTimeMillis())
                    Log.d(TAG, "  Inserting obs: deviceId=$deviceId, metricKey=$metricKey, value=${obj.optDouble("value", 0.0)}, timestamp=$timestamp")
                    entities.add(
                        com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity(
                            observationId = obj.optString("observationId", java.util.UUID.randomUUID().toString()),
                            deviceId = deviceId,
                            rawRef = null,
                            envelopeId = null,
                            metricKey = metricKey,
                            valueType = "Double",
                            value = obj.optDouble("value", 0.0).toString(),
                            unit = obj.optString("unit", null),
                            capturedAt = timestamp,
                            syncStatus = 0
                        )
                    )
                }
                val ids = getObservationDao().insertAll(entities)
                Log.d(TAG, "upsertHealthObservations: inserted ${ids.size} records into health_observations")
                promise.resolve(ids.size.toDouble())
            } catch (e: Exception) {
                Log.e(TAG, "upsertHealthObservations failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getUnsyncedHealthObservations(limit: Int, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val observations = getObservationDao().getUnsynced(limit)
                val result = Arguments.createArray()
                observations.forEach { obs ->
                    val map = Arguments.createMap().apply {
                        putString("observationId", obs.observationId)
                        putString("deviceId", obs.deviceId)
                        putString("metricKey", obs.metricKey)
                        putString("value", obs.value)
                        putString("unit", obs.unit ?: "")
                        putDouble("capturedAt", obs.capturedAt.toDouble())
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getUnsyncedHealthObservations failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun markHealthObservationsSynced(observationIdsJson: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val idsArray = org.json.JSONArray(observationIdsJson)
                val ids = mutableListOf<String>()
                for (i in 0 until idsArray.length()) {
                    ids.add(idsArray.getString(i))
                }
                // Update sync_status = 1 for these observations
                ids.forEach { obsId ->
                    val obs = getObservationDao().getById(obsId)
                    if (obs != null) {
                        getObservationDao().update(obs.copy(syncStatus = 1))
                    }
                }
                promise.resolve(ids.size.toDouble())
            } catch (e: Exception) {
                Log.e(TAG, "markHealthObservationsSynced failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getUnsyncedHealthObservationsCount(promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val count = getObservationDao().getUnsynced(1000).size
                promise.resolve(count.toDouble())
            } catch (e: Exception) {
                Log.e(TAG, "getUnsyncedHealthObservationsCount failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getLatestObservationForMetric(metricKey: String, sinceTime: Double, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val observation = getObservationDao().getLatestForMetricSince(metricKey, sinceTime.toLong())
                if (observation != null) {
                    val map = Arguments.createMap().apply {
                        putString("observationId", observation.observationId)
                        putString("deviceId", observation.deviceId)
                        putString("metricKey", observation.metricKey)
                        putString("value", observation.value)
                        putString("unit", observation.unit ?: "")
                        putDouble("capturedAt", observation.capturedAt.toDouble())
                        putInt("syncStatus", observation.syncStatus)
                    }
                    promise.resolve(map)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getLatestObservationForMetric failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getObservationsForChart(deviceId: String, metricKey: String, startTime: Double, endTime: Double, promise: Promise) {
        Log.d(TAG, "getObservationsForChart: device=$deviceId, key=$metricKey, range=$startTime-$endTime")

        kotlinx.coroutines.runBlocking {
            try {
                val observations = if (deviceId.isEmpty() || deviceId == "all") {
                    getObservationDao().getForChartAllDevices(metricKey, startTime.toLong(), endTime.toLong())
                } else {
                    getObservationDao().getForChart(deviceId, metricKey, startTime.toLong(), endTime.toLong())
                }
                
                Log.d(TAG, "getObservationsForChart: found ${observations.size} observations for key=$metricKey")

                val result = Arguments.createArray()
                observations.forEach { obs ->
                    val map = Arguments.createMap().apply {
                        putString("id", obs.observationId)
                        putString("deviceId", obs.deviceId)
                        putString("metricKey", obs.metricKey)
                        putDouble("value", obs.value.toDoubleOrNull() ?: 0.0)
                        putString("unit", obs.unit ?: "")
                        putDouble("timestamp", obs.capturedAt.toDouble())
                        putDouble("createdAt", obs.createdAt.toDouble())
                        putBoolean("synced", obs.syncStatus == 1)
                    }
                    result.pushMap(map)
                }

                Log.d(TAG, "getPayloadsForChart: returning ${result.size()} observations")
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getPayloadsForChart failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getLatestObservation(deviceId: String, metricKey: String, promise: Promise) {
        Log.d(TAG, "getLatestObservation: device=$deviceId, key=$metricKey")

        kotlinx.coroutines.runBlocking {
            try {
                val observation = getObservationDao().getLatest(deviceId, metricKey)

                if (observation != null) {
                    val result = Arguments.createMap().apply {
                        putString("id", observation.observationId)
                        putString("deviceId", observation.deviceId)
                        putString("metricType", observation.metricKey)
                        putDouble("value", observation.value.toDoubleOrNull() ?: 0.0)
                        putDouble("timestamp", observation.capturedAt.toDouble())
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getLatestPayload failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getUnsyncedObservations(limit: Int, promise: Promise) {
        Log.d(TAG, "getUnsyncedObservations: limit=$limit")

        kotlinx.coroutines.runBlocking {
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

                Log.d(TAG, "getUnsyncedObservations: returning ${result.size()} unsynced observations")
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

        kotlinx.coroutines.runBlocking {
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
    fun getObservationsInRange(startTime: Double, endTime: Double, promise: Promise) {
        Log.d(TAG, "getObservationsInRange: $startTime-$endTime")

        kotlinx.coroutines.runBlocking {
            try {
                val observations = getObservationDao().getByTimeRange(startTime.toLong(), endTime.toLong())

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

                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getPayloadsInRange failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getUnsyncedCount(promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val count = getObservationDao().getUnsyncedCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getTotalObservationCount(promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val count = getObservationDao().getCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Device Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getDevice(deviceId: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val dev = getDeviceDao().getByDeviceIdSync(deviceId)
                if (dev != null) {
                    val result = Arguments.createMap().apply {
                        putString("deviceId", dev.deviceId)
                        putString("deviceType", dev.deviceType)
                        putString("manufacturer", dev.manufacturer ?: "")
                        putString("name", dev.name ?: "")
                        putString("mode", dev.mode ?: "")
                        putBoolean("isEnabled", dev.isEnabled)
                        putBoolean("isDeleted", dev.isDeleted)
                        putDouble("lastConnected", dev.lastConnected?.toDouble() ?: 0.0)
                        putDouble("lastSeen", dev.lastSeen?.toDouble() ?: 0.0)
                        putInt("totalReadings", dev.totalReadings)
                        putDouble("createdAt", dev.createdAt.toDouble())
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun insertDevice(deviceId: String, deviceType: String, manufacturer: String?, name: String?, mode: String?, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.DeviceEntity(
                    deviceId = deviceId,
                    deviceType = deviceType,
                    manufacturer = manufacturer,
                    name = name,
                    mode = mode,
                    isEnabled = true,
                    isDeleted = false,
                    lastSeen = System.currentTimeMillis()
                )
                val id = getDeviceDao().insertSync(entity)
                promise.resolve(id)
            } catch (e: Exception) {
                Log.e(TAG, "insertDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun updateDeviceLastSeen(deviceId: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                getDeviceDao().updateLastSeen(deviceId)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "updateDeviceLastSeen failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun enableDeviceInDb(deviceId: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                getDeviceDao().enable(deviceId)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "enableDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun disableDeviceInDb(deviceId: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                getDeviceDao().disable(deviceId)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "disableDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getEnabledDeviceCount(promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val count = getDeviceDao().getEnabledCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // User Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getActiveUser(promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val user = getUserDao().getActiveUserSync()
                if (user != null) {
                    val result = Arguments.createMap().apply {
                        putString("userId", user.userId)
                        putString("displayName", user.displayName ?: "")
                        putString("email", user.email ?: "")
                        putString("phone", user.phone ?: "")
                        putString("avatarUrl", user.avatarUrl ?: "")
                        putString("dateOfBirth", user.dateOfBirth ?: "")
                        putString("gender", user.gender ?: "")
                        putDouble("heightCm", user.heightCm ?: 0.0)
                        putDouble("weightKg", user.weightKg ?: 0.0)
                        putString("preferredUnitSystem", user.preferredUnitSystem)
                        putString("timezone", user.timezone ?: "")
                        putString("language", user.language)
                        putBoolean("notificationsEnabled", user.notificationsEnabled)
                        putBoolean("darkModeEnabled", user.darkModeEnabled)
                        putBoolean("autoSyncEnabled", user.autoSyncEnabled)
                        putInt("syncIntervalMinutes", user.syncIntervalMinutes)
                        putString("subscriptionTier", user.subscriptionTier)
                        putDouble("subscriptionExpiresAt", user.subscriptionExpiresAt?.toDouble() ?: 0.0)
                        putString("preferredDevices", user.preferredDevices ?: "")
                        putString("defaultChartRange", user.defaultChartRange)
                        putString("chartGranularity", user.chartGranularity)
                        putBoolean("isActive", user.isActive)
                        putDouble("lastLogin", user.lastLogin?.toDouble() ?: 0.0)
                        putDouble("createdAt", user.createdAt.toDouble())
                        putDouble("updatedAt", user.updatedAt.toDouble())
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getActiveUser failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun insertUser(userId: String, displayName: String?, email: String?, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.UserEntity(
                    userId = userId,
                    displayName = displayName,
                    email = email,
                    isActive = true,
                    lastLogin = System.currentTimeMillis()
                )
                val id = getUserDao().insertSync(entity)
                promise.resolve(id)
            } catch (e: Exception) {
                Log.e(TAG, "insertUser failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun updateUserProfile(userId: String, displayName: String?, email: String?, phone: String?, avatarUrl: String?, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val existing = getUserDao().getByUserIdSync(userId)
                if (existing != null) {
                    val updated = existing.copy(
                        displayName = displayName ?: existing.displayName,
                        email = email ?: existing.email,
                        phone = phone ?: existing.phone,
                        avatarUrl = avatarUrl ?: existing.avatarUrl,
                        updatedAt = System.currentTimeMillis()
                    )
                    getUserDao().update(updated)
                    promise.resolve(true)
                } else {
                    promise.reject("NOT_FOUND", "User not found")
                }
            } catch (e: Exception) {
                Log.e(TAG, "updateUserProfile failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun updateUserSettings(userId: String, notificationsEnabled: Boolean, darkModeEnabled: Boolean, autoSyncEnabled: Boolean, syncIntervalMinutes: Int, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                getUserDao().updateAppSettings(userId, notificationsEnabled, darkModeEnabled, autoSyncEnabled, syncIntervalMinutes)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "updateUserSettings failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun updateUserSubscription(userId: String, tier: String, expiresAt: Double, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                getUserDao().updateSubscription(userId, tier, if (expiresAt > 0) expiresAt.toLong() else null)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "updateUserSubscription failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun updateUserLastLogin(userId: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                getUserDao().updateLastLogin(userId)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "updateUserLastLogin failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // DailySummary Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getDailySummaries(metricKey: String, startDate: String, endDate: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val summaries = getDailySummaryDao().getForChartAllDevices(metricKey, startDate, endDate)
                val result = Arguments.createArray()
                summaries.forEach { sum ->
                    val map = Arguments.createMap().apply {
                        putString("date", sum.date)
                        putString("metricKey", sum.metricKey)
                        putString("deviceId", sum.deviceId)
                        putDouble("avgValue", sum.avgValue ?: 0.0)
                        putDouble("maxValue", sum.maxValue ?: 0.0)
                        putDouble("minValue", sum.minValue ?: 0.0)
                        putInt("recordCount", sum.recordCount)
                        putDouble("updatedAt", sum.updatedAt.toDouble())
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getDailySummaries failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun insertDailySummary(date: String, metricKey: String, deviceId: String, avgValue: Double, maxValue: Double, minValue: Double, recordCount: Int, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.DailySummaryEntity(
                    date = date,
                    metricKey = metricKey,
                    deviceId = deviceId,
                    avgValue = if (avgValue != 0.0) avgValue else null,
                    maxValue = if (maxValue != 0.0) maxValue else null,
                    minValue = if (minValue != 0.0) minValue else null,
                    recordCount = recordCount
                )
                val id = getDailySummaryDao().insertSync(entity)
                promise.resolve(id)
            } catch (e: Exception) {
                Log.e(TAG, "insertDailySummary failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun recalculateDailySummary(date: String, metricKey: String, deviceId: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                // Calculate date range for the day
                val dateFormat = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
                val cal = java.util.Calendar.getInstance()
                cal.time = dateFormat.parse(date) ?: java.util.Date()
                cal.set(java.util.Calendar.HOUR_OF_DAY, 0)
                cal.set(java.util.Calendar.MINUTE, 0)
                cal.set(java.util.Calendar.SECOND, 0)
                cal.set(java.util.Calendar.MILLISECOND, 0)
                val startOfDay = cal.timeInMillis
                cal.add(java.util.Calendar.DAY_OF_MONTH, 1)
                val endOfDay = cal.timeInMillis

                val stats = getDailySummaryDao().calculateDailyStats(deviceId, metricKey, startOfDay, endOfDay)
                if (stats != null && stats.cnt > 0) {
                    getDailySummaryDao().recalculate(
                        date = date,
                        metricKey = metricKey,
                        deviceId = deviceId,
                        avgValue = stats.avgVal,
                        maxValue = stats.maxVal,
                        minValue = stats.minVal,
                        recordCount = stats.cnt
                    )
                }
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "recalculateDailySummary failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getDailySummaryCount(promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val count = getDailySummaryDao().getCount()
                promise.resolve(count)
            } catch (e: Exception) {
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // SyncEnvelope Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun insertSyncEnvelope(envelopeId: String, idempotencyKey: String, status: String, observationCount: Int, promise: Promise) {
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.RawPacketEntity(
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
            try {
                val count = getRawPacketDao().getUnsyncedCount()
                promise.resolve(count)
            } catch (e: Exception) {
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

    // ═════════════════════════════════════════════════════════════════════════════
    // Local Resolution Engine Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getResolvedPointsForChart(metricKey: String, sinceMs: Double, untilMs: Double, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val points = getLocalResolvedPointDao().getForChart(metricKey, sinceMs.toLong(), untilMs.toLong())
                val result = Arguments.createArray()
                points.forEach { pt ->
                    val map = Arguments.createMap().apply {
                        putInt("id", pt.id.toInt())
                        putString("metricKey", pt.metricKey)
                        putDouble("value", pt.value)
                        putString("source", pt.source)
                        putString("note", pt.note ?: "")
                        putDouble("confidenceScore", pt.confidenceScore)
                        putString("quality", pt.quality ?: "")
                        putString("resolutionReason", pt.resolutionReason ?: "")
                        putDouble("timestamp", pt.timestamp.toDouble())
                        putDouble("bucket", pt.bucket.toDouble())
                        putInt("resolutionRank", pt.resolutionRank)
                        putString("sourceIds", pt.sourceIds)
                        putDouble("updatedAt", pt.updatedAt.toDouble())
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getResolvedPointsForChart failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getLastResolvedTimestamp(metricKey: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val timestamp = getLocalResolvedPointDao().getLastTimestamp(metricKey)
                promise.resolve(timestamp?.toDouble() ?: null)
            } catch (e: Exception) {
                Log.e(TAG, "getLastResolvedTimestamp failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun upsertResolvedPoint(
        metricKey: String,
        value: Double,
        source: String,
        resolutionRank: Int,
        sourceIds: String,
        confidenceScore: Double,
        quality: String,
        resolutionReason: String,
        timestamp: Double,
        bucket: Double,
        promise: Promise
    ) {
        kotlinx.coroutines.runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.LocalResolvedPointEntity(
                    metricKey = metricKey,
                    value = value,
                    source = source,
                    resolutionRank = resolutionRank,
                    sourceIds = sourceIds,
                    confidenceScore = confidenceScore,
                    quality = quality.ifEmpty { null },
                    resolutionReason = resolutionReason,
                    timestamp = timestamp.toLong(),
                    bucket = bucket.toLong()
                )
                val id = getLocalResolvedPointDao().insert(entity)
                promise.resolve(id > 0)
            } catch (e: Exception) {
                Log.e(TAG, "upsertResolvedPoint failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun findPreviousStablePoint(metricKey: String, sinceMs: Double, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val point = getLocalResolvedPointDao().getPrevious(metricKey, sinceMs.toLong())
                if (point != null) {
                    val result = Arguments.createMap().apply {
                        putInt("id", point.id.toInt())
                        putString("metricKey", point.metricKey)
                        putDouble("value", point.value)
                        putString("source", point.source)
                        putDouble("confidenceScore", point.confidenceScore)
                        putDouble("timestamp", point.timestamp.toDouble())
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "findPreviousStablePoint failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Downsampling Engine Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getAnalyticsRows(metricKey: String, periodType: String, sinceMs: Double, untilMs: Double, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val rows = getHealthAnalyticsDao().getForChart(metricKey, periodType, sinceMs.toLong(), untilMs.toLong())
                val result = Arguments.createArray()
                rows.forEach { row ->
                    val map = Arguments.createMap().apply {
                        putString("metricKey", row.metricKey)
                        putString("periodType", row.periodType)
                        putDouble("periodStart", row.periodStart.toDouble())
                        putDouble("avgValue", row.avgValue ?: 0.0)
                        putDouble("minValue", row.minValue ?: 0.0)
                        putDouble("maxValue", row.maxValue ?: 0.0)
                        putInt("count", row.count)
                        putString("topSource", row.topSource ?: "")
                        putDouble("confidenceScore", row.confidenceScore ?: 0.0)
                        putString("quality", row.quality ?: "")
                        putString("sourceBreakdown", row.sourceBreakdown ?: "")
                        putDouble("updatedAt", row.updatedAt.toDouble())
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getAnalyticsRows failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun upsertAnalyticsRow(
        metricKey: String,
        periodType: String,
        periodStart: Double,
        avgValue: Double,
        minValue: Double,
        maxValue: Double,
        count: Int,
        topSource: String,
        confidenceScore: Double,
        quality: String,
        sourceBreakdown: String,
        updatedAt: Double,
        promise: Promise
    ) {
        kotlinx.coroutines.runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.HealthAnalyticsEntity(
                    metricKey = metricKey,
                    periodType = periodType,
                    periodStart = periodStart.toLong(),
                    avgValue = if (avgValue != 0.0) avgValue else null,
                    minValue = if (minValue != 0.0) minValue else null,
                    maxValue = if (maxValue != 0.0) maxValue else null,
                    count = count,
                    topSource = topSource.ifEmpty { null },
                    confidenceScore = if (confidenceScore != 0.0) confidenceScore else null,
                    quality = quality.ifEmpty { null },
                    sourceBreakdown = sourceBreakdown.ifEmpty { null },
                    updatedAt = updatedAt.toLong()
                )
                val id = getHealthAnalyticsDao().insert(entity)
                promise.resolve(id > 0)
            } catch (e: Exception) {
                Log.e(TAG, "upsertAnalyticsRow failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun deleteOldResolvedPoints(cutoffTimestamp: Double, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val count = getLocalResolvedPointDao().deleteOlderThan(cutoffTimestamp.toLong())
                promise.resolve(count)
            } catch (e: Exception) {
                Log.e(TAG, "deleteOldResolvedPoints failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun deleteOldHourlyAnalytics(cutoffTimestamp: Double, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val count = getHealthAnalyticsDao().deleteOldHourly(cutoffTimestamp.toLong())
                promise.resolve(count)
            } catch (e: Exception) {
                Log.e(TAG, "deleteOldHourlyAnalytics failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getDownsampleState(metricKey: String, periodType: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val state = getAnalyticsDownsampleStateDao().getState(metricKey, periodType)
                if (state != null) {
                    val result = Arguments.createMap().apply {
                        putString("metricKey", state.metricKey)
                        putString("periodType", state.periodType)
                        putDouble("lastProcessedTs", state.lastProcessedTs.toDouble())
                        putInt("processedCount", state.processedCount)
                        putString("status", state.status)
                        putDouble("updatedAt", state.updatedAt.toDouble())
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getDownsampleState failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun upsertDownsampleState(
        metricKey: String,
        periodType: String,
        lastProcessedTs: Double,
        processedCount: Int,
        status: String,
        promise: Promise
    ) {
        kotlinx.coroutines.runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.AnalyticsDownsampleStateEntity(
                    metricKey = metricKey,
                    periodType = periodType,
                    lastProcessedTs = lastProcessedTs.toLong(),
                    processedCount = processedCount,
                    status = status
                )
                val id = getAnalyticsDownsampleStateDao().insert(entity)
                promise.resolve(id > 0)
            } catch (e: Exception) {
                Log.e(TAG, "upsertDownsampleState failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Device Persistence Methods (uses devices table via DeviceDao)
    // ═════════════════════════════════════════════════════════════════════════════

    // Get all devices (BLE + virtual devices like HealthConnect, HealthKit, Manual)
    @ReactMethod
    fun getAllDevices(promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val devices = getDeviceDao().getAll()
                val result = Arguments.createArray()
                devices.forEach { dev ->
                    val map = Arguments.createMap().apply {
                        putString("deviceId", dev.deviceId)
                        putString("deviceType", dev.deviceType)
                        putString("manufacturer", dev.manufacturer ?: "")
                        putString("name", dev.name ?: "")
                        putString("mode", dev.mode ?: "")
                        putBoolean("isEnabled", dev.isEnabled)
                        putBoolean("isDeleted", dev.isDeleted)
                        putDouble("lastConnected", dev.lastConnected?.toDouble() ?: 0.0)
                        putDouble("lastSeen", dev.lastSeen?.toDouble() ?: 0.0)
                        putInt("totalReadings", dev.totalReadings)
                        putDouble("createdAt", dev.createdAt.toDouble())
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getAllDevices failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // Get devices by mode (BLE, HEALTH_CONNECT, HEALTH_KIT, MANUAL)
    @ReactMethod
    fun getDevicesByMode(mode: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val devices = getDeviceDao().getAllByMode(mode)
                val result = Arguments.createArray()
                devices.forEach { dev ->
                    val map = Arguments.createMap().apply {
                        putString("deviceId", dev.deviceId)
                        putString("deviceType", dev.deviceType)
                        putString("manufacturer", dev.manufacturer ?: "")
                        putString("name", dev.name ?: "")
                        putString("mode", dev.mode ?: "")
                        putBoolean("isEnabled", dev.isEnabled)
                        putDouble("lastConnected", dev.lastConnected?.toDouble() ?: 0.0)
                        putDouble("lastSeen", dev.lastSeen?.toDouble() ?: 0.0)
                        putInt("totalReadings", dev.totalReadings)
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getDevicesByMode failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // Get device by ID
    @ReactMethod
    fun getDeviceById(deviceId: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val dev = getDeviceDao().getByDeviceId(deviceId)
                if (dev != null) {
                    val result = Arguments.createMap().apply {
                        putString("deviceId", dev.deviceId)
                        putString("deviceType", dev.deviceType)
                        putString("manufacturer", dev.manufacturer ?: "")
                        putString("name", dev.name ?: "")
                        putString("mode", dev.mode ?: "")
                        putBoolean("isEnabled", dev.isEnabled)
                        putDouble("lastConnected", dev.lastConnected?.toDouble() ?: 0.0)
                        putDouble("lastSeen", dev.lastSeen?.toDouble() ?: 0.0)
                        putInt("totalReadings", dev.totalReadings)
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getDeviceById failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // Upsert device (insert or update)
    @ReactMethod
    fun upsertDevice(
        deviceId: String?,
        deviceType: String?,
        manufacturer: String?,
        name: String?,
        mode: String?,
        isEnabled: Boolean,
        promise: Promise
    ) {
        kotlinx.coroutines.runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.DeviceEntity(
                    deviceId = deviceId ?: "",
                    deviceType = deviceType ?: "",
                    manufacturer = manufacturer?.ifEmpty { null },
                    name = name?.ifEmpty { null },
                    mode = mode ?: "",
                    isEnabled = isEnabled,
                    isDeleted = false,
                    lastConnected = System.currentTimeMillis(),
                    lastSeen = System.currentTimeMillis(),
                    totalReadings = 0,
                    createdAt = System.currentTimeMillis()
                )
                val rowId = getDeviceDao().insert(entity)
                promise.resolve(rowId > 0)
            } catch (e: Exception) {
                Log.e(TAG, "upsertDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // Delete device (soft delete)
    @ReactMethod
    fun deleteDevice(deviceId: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                getDeviceDao().softDelete(deviceId)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "deleteDevice failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // Set device enabled/disabled
    @ReactMethod
    fun setDeviceEnabled(deviceId: String, enabled: Boolean, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val count = getDeviceDao().setEnabled(deviceId, enabled)
                promise.resolve(count > 0)
            } catch (e: Exception) {
                Log.e(TAG, "setDeviceEnabled failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // Update device last connected (TurboModule: returns Promise directly, no callback needed)
    @ReactMethod(isBlockingSynchronousMethod = false)
    fun updateDeviceLastConnected(deviceId: String?, timestamp: Double, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                Log.d(TAG, "updateDeviceLastConnected: deviceId=$deviceId, ts=$timestamp")
                deviceId?.let { getDeviceDao().updateLastConnected(it, timestamp.toLong()) }
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "updateDeviceLastConnected failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // Get enabled devices
    @ReactMethod
    fun getEnabledDevices(promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val devices = getDeviceDao().getAllEnabled()
                val result = Arguments.createArray()
                devices.forEach { dev ->
                    val map = Arguments.createMap().apply {
                        putString("deviceId", dev.deviceId)
                        putString("deviceType", dev.deviceType)
                        putString("manufacturer", dev.manufacturer ?: "")
                        putString("name", dev.name ?: "")
                        putString("mode", dev.mode ?: "")
                        putBoolean("isEnabled", dev.isEnabled)
                        putDouble("lastSeen", dev.lastSeen?.toDouble() ?: 0.0)
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getEnabledDevices failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // User Profile Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getUserProfile(scope: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val profile = getUserProfileDao().getByScope(scope)
                if (profile != null) {
                    val result = Arguments.createMap().apply {
                        putString("scope", profile.scope)
                        putString("fullName", profile.fullName)
                        putString("email", profile.email)
                        putString("phoneNumber", profile.phoneNumber ?: "")
                        putString("avatarUri", profile.avatarUri ?: "")
                        putString("gender", profile.gender ?: "")
                        putString("dateOfBirth", profile.dateOfBirth ?: "")
                        putDouble("height", profile.height ?: 0.0)
                        putDouble("weight", profile.weight ?: 0.0)
                        putString("goal", profile.goal ?: "")
                        putString("passwordHash", profile.passwordHash ?: "")
                        putString("role", profile.role)
                        putDouble("lastSignInAt", profile.lastSignInAt?.toDouble() ?: 0.0)
                        putDouble("updatedAt", profile.updatedAt.toDouble())
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getUserProfile failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun upsertUserProfile(
        scope: String,
        fullName: String,
        email: String,
        phoneNumber: String,
        avatarUri: String,
        gender: String,
        dateOfBirth: String,
        height: Double,
        weight: Double,
        goal: String,
        passwordHash: String,
        role: String,
        lastSignInAt: Double,
        updatedAt: Double,
        promise: Promise
    ) {
        kotlinx.coroutines.runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.UserProfileEntity(
                    scope = scope,
                    fullName = fullName,
                    email = email,
                    phoneNumber = phoneNumber.ifEmpty { null },
                    avatarUri = avatarUri.ifEmpty { null },
                    gender = gender.ifEmpty { null },
                    dateOfBirth = dateOfBirth.ifEmpty { null },
                    height = if (height > 0) height else null,
                    weight = if (weight > 0) weight else null,
                    goal = goal.ifEmpty { null },
                    passwordHash = passwordHash.ifEmpty { null },
                    role = role,
                    lastSignInAt = if (lastSignInAt > 0) lastSignInAt.toLong() else null,
                    updatedAt = updatedAt.toLong()
                )
                val rowId = getUserProfileDao().insert(entity)
                promise.resolve(rowId > 0)
            } catch (e: Exception) {
                Log.e(TAG, "upsertUserProfile failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun deleteUserProfile(scope: String, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val count = getUserProfileDao().delete(scope)
                promise.resolve(count > 0)
            } catch (e: Exception) {
                Log.e(TAG, "deleteUserProfile failed", e)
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
        kotlinx.coroutines.runBlocking {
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
    // Action Log Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun saveActionLog(
        id: String,
        timestamp: Double,
        level: String,
        category: String,
        action: String,
        data: String,
        durationMs: Int,
        errorMessage: String,
        sessionId: String,
        promise: Promise
    ) {
        kotlinx.coroutines.runBlocking {
            try {
                val entity = com.sangquangnqs.BoracleApp.database.entity.ActionLogEntity(
                    id = id,
                    timestamp = timestamp.toLong(),
                    level = level,
                    category = category,
                    action = action,
                    data = data.ifEmpty { null },
                    durationMs = if (durationMs > 0) durationMs else null,
                    errorMessage = errorMessage.ifEmpty { null },
                    sessionId = sessionId.ifEmpty { null }
                )
                val rowId = getActionLogDao().insert(entity)
                promise.resolve(rowId > 0)
            } catch (e: Exception) {
                Log.e(TAG, "saveActionLog failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getRecentActionLogs(limit: Int, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val logs = getActionLogDao().getRecent(limit)
                val result = Arguments.createArray()
                logs.forEach { log ->
                    val map = Arguments.createMap().apply {
                        putString("id", log.id)
                        putDouble("timestamp", log.timestamp.toDouble())
                        putString("level", log.level)
                        putString("category", log.category)
                        putString("action", log.action)
                        putString("data", log.data ?: "")
                        putInt("durationMs", log.durationMs ?: 0)
                        putString("errorMessage", log.errorMessage ?: "")
                        putString("sessionId", log.sessionId ?: "")
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getRecentActionLogs failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getErrorLogs(limit: Int, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val logs = getActionLogDao().getErrors(limit)
                val result = Arguments.createArray()
                logs.forEach { log ->
                    val map = Arguments.createMap().apply {
                        putString("id", log.id)
                        putDouble("timestamp", log.timestamp.toDouble())
                        putString("level", log.level)
                        putString("category", log.category)
                        putString("action", log.action)
                        putString("data", log.data ?: "")
                        putInt("durationMs", log.durationMs ?: 0)
                        putString("errorMessage", log.errorMessage ?: "")
                        putString("sessionId", log.sessionId ?: "")
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getErrorLogs failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun clearOldActionLogs(cutoffTimestamp: Double, promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val count = getActionLogDao().deleteOlderThan(cutoffTimestamp.toLong())
                promise.resolve(count)
            } catch (e: Exception) {
                Log.e(TAG, "clearOldActionLogs failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getActionLogCountsByLevel(promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val counts = getActionLogDao().getCountsByLevel()
                val result = Arguments.createMap()
                counts.forEach { count ->
                    result.putInt(count.level, count.cnt)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getActionLogCountsByLevel failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Table Stats Methods
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun getTableStats(promise: Promise) {
        kotlinx.coroutines.runBlocking {
            try {
                val result = Arguments.createArray()
                // Get counts for each table
                val tables = listOf(
                    "health_observations" to getObservationDao().getCount(),
                    "local_resolved_points" to getLocalResolvedPointDao().getCount(),
                    "health_analytics" to getHealthAnalyticsDao().getCount(),
                    "user_profiles" to 0,
                    "offline_queue" to getOfflineQueueDao().getPending(1000).size,
                    "sync_conflicts" to getSyncConflictDao().getPending().size,
                    "action_logs" to 0
                )
                tables.forEach { (table, count) ->
                    val map = Arguments.createMap().apply {
                        putString("table", table)
                        putInt("rowCount", count)
                        putDouble("oldestTs", 0.0)
                        putDouble("newestTs", 0.0)
                    }
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getTableStats failed", e)
                promise.reject("DB_ERROR", e.message)
            }
        }
    }
}
