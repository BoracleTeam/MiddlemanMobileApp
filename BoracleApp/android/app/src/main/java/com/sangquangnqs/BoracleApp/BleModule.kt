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
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import kotlinx.coroutines.*

/**
 * BleModule - Native Bridge cho BLE Foreground Service
 *
 * Chỉ chịu trách nhiệm:
 * - BLE scan/connect/disconnect operations
 * - Foreground service control
 * - Bluetooth state management
 * - Live metrics event forwarding (via BleDataRouter)
 * - Database flush callbacks (delegates to DataModule)
 *
 * Các database operations đã được tách sang DataModule, SyncModule, AnalyticsModule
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
                }
            }
        }
    }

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

        val filter = IntentFilter().apply {
            addAction("com.sangquangnqs.BLE_SCAN_RESULT")
            addAction("com.sangquangnqs.BLE_SCAN_STOPPED")
            addAction("com.sangquangnqs.BLE_STATE_UPDATE")
        }
        reactContext.registerReceiver(bleScanReceiver, filter, Context.RECEIVER_NOT_EXPORTED)

        val btStateFilter = IntentFilter().apply {
            addAction(BluetoothAdapter.ACTION_STATE_CHANGED)
        }
        reactContext.registerReceiver(bluetoothStateReceiver, btStateFilter, Context.RECEIVER_NOT_EXPORTED)

        BleDataRouter.DatabaseFlushCallback = { rawPackets, observations ->
            performDatabaseFlush(rawPackets, observations)
        }

        startLiveMetricsCollection()
    }

    private fun sendEvent(eventName: String, params: WritableMap?) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // BleDataRouter Integration
    // ═════════════════════════════════════════════════════════════════════════════

    private var bleDataRouterJob: Job? = null

    private fun performDatabaseFlush(
        rawPackets: List<BleDataRouter.BufferedRawPacket>,
        observations: List<BleDataRouter.BufferedObservation>
    ) {
        Log.d(TAG, "performDatabaseFlush START - rawPackets=${rawPackets.size}, observations=${observations.size}")

        CoroutineScope(Dispatchers.IO).launch {
            try {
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
                    BoracleDatabase.getRawPacketDao(reactContext).insertAllSync(rawEntities)
                    Log.d(TAG, "Raw packets inserted successfully")
                }

                if (observations.isNotEmpty()) {
                    Log.d(TAG, "Inserting ${observations.size} observations via HealthDataRepository")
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
                    // SINGLE ENTRY POINT - Repository handles resolution automatically
                    com.sangquangnqs.BoracleApp.database.repository.HealthDataRepository
                        .getInstance(reactContext)
                        .insertObservations(observationEntities)
                    Log.d(TAG, "Observations inserted via Repository - count=${observationEntities.size}")
                }

                Log.d(TAG, "DB Flush COMPLETE: ${rawPackets.size} raw, ${observations.size} observations")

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

    companion object {
        const val TAG = "BleModule"
        const val MODULE_NAME = "BleModule"
        const val PERMISSION_REQUEST_CODE = 1001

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
        const val ACTION_START_SCAN = "com.sangquangnqs.action.START_SCAN"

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
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {}
    override fun onNewIntent(intent: Intent) {}

    private fun isBluetoothEnabled(): Boolean {
        val bluetoothManager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return bluetoothManager?.adapter?.isEnabled == true
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // BLE Methods - Scan & Connect
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun startScan(options: ReadableMap?, promise: Promise) {
        Log.d(TAG, "startScan called")

        try {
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

            proceedWithScan(promise)
        } catch (e: Exception) {
            Log.e(TAG, "startScan failed", e)
            promise.reject("SCAN_FAILED", e.message)
        }
    }

    private fun proceedWithScan(promise: Promise) {
        Log.d(TAG, ">>> proceedWithScan START")
        try {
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

    // ═════════════════════════════════════════════════════════════════════════════
    // Bluetooth State Methods
    // ═════════════════════════════════════════════════════════════════════════════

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

            val enabled = adapter.enable()
            if (enabled) {
                promise.resolve("enabled")
            } else {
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

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for RN event emitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for RN event emitter
    }
}
