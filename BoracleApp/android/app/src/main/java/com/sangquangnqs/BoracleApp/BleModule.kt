package com.sangquangnqs.BoracleApp

import android.Manifest
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.*
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.ble.BleConstants
import kotlinx.coroutines.*

/**
 * BleModule - Native Bridge cho BLE Foreground Service
 *
 * Chịu trách nhiệm:
 * - BLE scan/connect/disconnect operations
 * - Foreground service control
 * - Bluetooth state management
 * - Live metrics event forwarding (via BleDataRouter)
 * - Database flush callbacks (delegates to DataModule)
 *
 * Events:
 * - BLE_DATA_RECEIVED: { deviceId, uuid, value, timestamp }
 * - BLE_CONNECTION_STATE: { deviceId, state }
 * - BLE_ERROR: { deviceId, errorCode, message }
 */
class BleModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext),
    ActivityEventListener,
    PermissionListener {

    init {
        injectContext(reactContext)
    }

    companion object {
        const val TAG = "BleModule"
        const val MODULE_NAME = "BleModule"
        const val PERMISSION_REQUEST_CODE = 1001

        // Event names
        const val EVENT_BLE_DATA_RECEIVED = "BLE_DATA_RECEIVED"
        const val EVENT_BLE_CONNECTION_STATE = "BLE_CONNECTION_STATE"
        const val EVENT_BLE_ERROR = "BLE_ERROR"
        const val EVENT_BLE_SCAN_RESULT = "com.sangquangnqs.BLE_SCAN_RESULT"
        const val EVENT_BLE_STATE_UPDATE = "com.sangquangnqs.BLE_STATE_UPDATE"
        const val EVENT_BLUETOOTH_STATE_CHANGE = "onBluetoothStateChange"
        const val EVENT_DB_UPDATED = "com.sangquangnqs.HealthDB.DB_UPDATED"
        const val EVENT_LIVE_METRIC_UPDATE = "onLiveMetricUpdate"

        // Error codes
        const val ERR_BLUETOOTH_UNAVAILABLE = "E_BLUETOOTH_UNAVAILABLE"
        const val ERR_BLUETOOTH_DISABLED = "E_BLUETOOTH_DISABLED"
        const val ERR_PERMISSION_DENIED = "E_PERMISSION_DENIED"
        const val ERR_DEVICE_NOT_FOUND = "E_DEVICE_NOT_FOUND"
        const val ERR_CONNECTION_FAILED = "E_CONNECTION_FAILED"
        const val ERR_DISCONNECTION_FAILED = "E_DISCONNECTION_FAILED"
        const val ERR_INVALID_CONFIG = "E_INVALID_CONFIG"
        const val ERR_SERVICE_NOT_RUNNING = "E_SERVICE_NOT_RUNNING"
        const val ERR_TIMEOUT = "E_TIMEOUT"
        const val ERR_GATT_ERROR = "E_GATT_ERROR"

        @Volatile
        private var injectedContext: ReactApplicationContext? = null

        fun injectContext(context: ReactApplicationContext) {
            injectedContext = context
        }

        fun getInjectedContext(): ReactApplicationContext? = injectedContext
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Service Connection for ReactContext injection
    // ═════════════════════════════════════════════════════════════════════════════

    private var serviceBinder: BleForegroundService.LocalBinder? = null
    private var isBound = false
    private val pendingActions = mutableListOf<PendingAction>()

    private val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            serviceBinder = binder as? BleForegroundService.LocalBinder
            serviceBinder?.injectContext(reactContext)
            isBound = true
            Log.d(TAG, "Service bound, ReactContext injected")
            flushPendingActions()
        }

        override fun onServiceDisconnected(name: ComponentName) {
            serviceBinder = null
            isBound = false
            Log.d(TAG, "Service unbound")
        }
    }

    /**
     * Represents a pending action to execute once the service is bound.
     */
    private data class PendingAction(
        val deviceAddress: String,
        val gattConfigJson: String?,
        val promise: Promise
    )

    /**
     * Flushes all queued pending actions — call from onServiceConnected.
     * Must run on the main thread.
     */
    private fun flushPendingActions() {
        Log.d(TAG, "flushPendingActions: called, queue size=${pendingActions.size}")
        val actions = synchronized(pendingActions) { pendingActions.toList().also { pendingActions.clear() } }
        for (action in actions) {
            Log.d(TAG, "flushPendingActions: processing ${action.deviceAddress}")
            val intent = Intent(BleConstants.ACTION_CONNECT).apply {
                setPackage(reactContext.packageName)
                putExtra(BleConstants.EXTRA_MAC, action.deviceAddress)
                putExtra(BleConstants.EXTRA_DEVICE_NAME, "")
                action.gattConfigJson?.let { putExtra(BleConstants.EXTRA_GATT_CONFIG, it) }
            }
            reactContext.startForegroundService(intent)

            Handler(Looper.getMainLooper()).post {
                val params = Arguments.createMap().apply {
                    putString("deviceId", action.deviceAddress)
                    putString("state", "connecting")
                }
                sendEvent(EVENT_BLE_CONNECTION_STATE, params)
            }

            action.promise.resolve(true)
            Log.d(TAG, "Flushed pending connect for ${action.deviceAddress}")
        }
    }

    /**
     * Ensures the service is bound. If already bound, flushes pending actions immediately.
     * If not bound, enqueues the action and initiates the bind (onServiceConnected will flush).
     * Must be called from the main thread.
     */
    private fun ensureServiceBound(deviceAddress: String, gattConfigJson: String?, promise: Promise) {
        Log.d(TAG, "ensureServiceBound: isBound=$isBound, address=$deviceAddress")
        // CRITICAL: Always add to queue FIRST, before any state checks.
        // This prevents a race condition where flushPendingActions() could run
        // on the main thread (via onServiceConnected) before the action is added.
        synchronized(pendingActions) {
            pendingActions.add(PendingAction(deviceAddress, gattConfigJson, promise))
        }

        if (isBound && serviceBinder != null) {
            // Service already ready — flush immediately
            Log.d(TAG, "ensureServiceBound: already bound, flushing")
            flushPendingActions()
        } else {
            // Not bound yet — initiate bind, onServiceConnected will flush
            Log.d(TAG, "ensureServiceBound: NOT bound, queueing action and initiating bind")
            val intent = Intent(reactContext, BleForegroundService::class.java)
            reactContext.bindService(intent, serviceConnection, Context.BIND_AUTO_CREATE)
            Log.d(TAG, "ensureServiceBound: bindService called, waiting for onServiceConnected...")
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Event Receivers
    // ═════════════════════════════════════════════════════════════════════════════

    private val bleDataReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            intent?.let {
                when (it.action) {
                    EVENT_BLE_DATA_RECEIVED -> {
                        handleBleDataReceived(it)
                    }
                    EVENT_BLE_CONNECTION_STATE -> {
                        handleBleConnectionState(it)
                    }
                    EVENT_BLE_ERROR -> {
                        handleBleError(it)
                    }
                }
            }
        }
    }

    private val bleScanReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            intent?.let {
                when (it.action) {
                    EVENT_BLE_SCAN_RESULT -> {
                        val address = it.getStringExtra("address") ?: return
                        val name = it.getStringExtra("name") ?: ""
                        val rssi = it.getIntExtra("rssi", 0)
                        val timestamp = it.getLongExtra("timestamp", System.currentTimeMillis())
                        val serviceUuids = it.getStringArrayListExtra("serviceUuids")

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
                        sendEvent(EVENT_BLE_SCAN_RESULT, params)
                    }
                    EVENT_BLE_STATE_UPDATE -> {
                        val devices = it.getParcelableArrayListExtra<android.os.Parcelable>("devices")
                        val devicesArray = Arguments.createArray()

                        devices?.forEach { parcelable ->
                            if (parcelable is android.os.Bundle) {
                                val deviceMap = Arguments.createMap().apply {
                                    putString("id", parcelable.getString("id"))
                                    putString("name", parcelable.getString("name"))
                                    putString("status", parcelable.getString("status"))
                                    putBoolean("isEnabled", parcelable.getBoolean("isEnabled"))
                                    putBoolean("isRegistered", parcelable.getBoolean("isRegistered", false))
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
                        sendEvent(EVENT_BLE_STATE_UPDATE, params)
                    }
                }
            }
        }
    }

    private val bluetoothStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == BluetoothAdapter.ACTION_STATE_CHANGED) {
                val state = intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR)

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
                sendEvent(EVENT_BLUETOOTH_STATE_CHANGE, params)

                if (state == BluetoothAdapter.STATE_ON) {
                    BleForegroundService.getInstance()?.onBluetoothTurnedOn()
                }
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Event Handlers
    // ═════════════════════════════════════════════════════════════════════════════

    private fun handleBleDataReceived(intent: Intent) {
        val deviceId = intent.getStringExtra("deviceId") ?: return
        val uuid = intent.getStringExtra("uuid") ?: return
        val timestamp = intent.getLongExtra("timestamp", System.currentTimeMillis())

        // Get value as integer array
        val valueArray = intent.getIntegerArrayListExtra("value")
        val valueWritableArray = Arguments.createArray()
        valueArray?.forEach { valueWritableArray.pushInt(it) }

        val params = Arguments.createMap().apply {
            putString("deviceId", deviceId)
            putString("uuid", uuid)
            putArray("value", valueWritableArray)
            putDouble("timestamp", timestamp.toDouble())
        }

        sendEvent(EVENT_BLE_DATA_RECEIVED, params)
    }

    private fun handleBleConnectionState(intent: Intent) {
        val deviceId = intent.getStringExtra("deviceId") ?: return
        val state = intent.getStringExtra("state") ?: "disconnected"

        val params = Arguments.createMap().apply {
            putString("deviceId", deviceId)
            putString("state", state)
        }

        sendEvent(EVENT_BLE_CONNECTION_STATE, params)
    }

    private fun handleBleError(intent: Intent) {
        val deviceId = intent.getStringExtra("deviceId") ?: "unknown"
        val errorCode = intent.getStringExtra("errorCode") ?: ERR_GATT_ERROR
        val message = intent.getStringExtra("message") ?: "Unknown error"

        val params = Arguments.createMap().apply {
            putString("deviceId", deviceId)
            putString("errorCode", errorCode)
            putString("message", message)
        }

        sendEvent(EVENT_BLE_ERROR, params)
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Initialization
    // ═════════════════════════════════════════════════════════════════════════════

    private val moduleScope = CoroutineScope(Dispatchers.Main + SupervisorJob())

    init {
        reactContext.addActivityEventListener(this)
        registerReceivers()

        BleDataRouter.DatabaseFlushCallback = { rawPackets, observations ->
            performDatabaseFlush(rawPackets, observations)
        }

        startLiveMetricsCollection()
    }

    private fun registerReceivers() {
        // BLE Data, Connection State, and Error events
        val bleDataFilter = IntentFilter().apply {
            addAction(EVENT_BLE_DATA_RECEIVED)
            addAction(EVENT_BLE_CONNECTION_STATE)
            addAction(EVENT_BLE_ERROR)
        }
        reactContext.registerReceiver(bleDataReceiver, bleDataFilter, Context.RECEIVER_NOT_EXPORTED)

        // Scan results and state updates
        val scanFilter = IntentFilter().apply {
            addAction(EVENT_BLE_SCAN_RESULT)
            addAction(EVENT_BLE_STATE_UPDATE)
        }
        reactContext.registerReceiver(bleScanReceiver, scanFilter, Context.RECEIVER_NOT_EXPORTED)

        // Bluetooth state changes
        val btStateFilter = IntentFilter().apply {
            addAction(BluetoothAdapter.ACTION_STATE_CHANGED)
        }
        reactContext.registerReceiver(bluetoothStateReceiver, btStateFilter, Context.RECEIVER_NOT_EXPORTED)
    }

    private fun sendEvent(eventName: String, params: WritableMap?) {
        Handler(Looper.getMainLooper()).post {
            try {
                reactContext
                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit(eventName, params)
            } catch (e: Exception) {
                Log.e(TAG, "Failed to emit event $eventName", e)
            }
        }
    }

    override fun getName(): String = MODULE_NAME

    // ═════════════════════════════════════════════════════════════════════════════
    // PermissionListener implementation
    // ═════════════════════════════════════════════════════════════════════════════

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<String>,
        grantResults: IntArray
    ): Boolean {
        if (requestCode == PERMISSION_REQUEST_CODE) {
            val allGranted = grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }

            pendingPromise?.let { promise ->
                if (allGranted) {
                    pendingAction?.invoke(promise)
                } else {
                    promise.reject(ERR_PERMISSION_DENIED, "Bluetooth permissions denied")
                }
                pendingPromise = null
                pendingAction = null
            }
            return true
        }
        return false
    }

    private var pendingPromise: Promise? = null
    private var pendingAction: ((Promise) -> Unit)? = null

    // ActivityEventListener implementation
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {}
    override fun onNewIntent(intent: Intent) {}

    // ═════════════════════════════════════════════════════════════════════════════
    // Core BLE Methods (Phase 3 - New API)
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * Connect to a BLE device with optional GATT config
     *
     * @param deviceAddress MAC address of the device
     * @param gattConfigJson Optional JSON config for Nordic BleManager
     * @param promise Promise to resolve/reject
     */
    @ReactMethod
    fun connectDevice(
        deviceAddress: String,
        gattConfigJson: String?,
        promise: Promise
    ) {
        Log.d(TAG, "connectDevice: $deviceAddress")

        moduleScope.launch {
            try {
                // Check Bluetooth availability
                if (!isBluetoothAvailable()) {
                    Log.e(TAG, "connectDevice: Bluetooth unavailable")
                    promise.reject(ERR_BLUETOOTH_UNAVAILABLE, "Bluetooth adapter not available")
                    return@launch
                }

                // Check if Bluetooth is enabled
                if (!isBluetoothEnabled()) {
                    Log.e(TAG, "connectDevice: Bluetooth disabled")
                    promise.reject(ERR_BLUETOOTH_DISABLED, "Bluetooth is disabled")
                    return@launch
                }

                // Check permissions
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val hasPermissions = checkBluetoothPermissions()
                    if (!hasPermissions) {
                        Log.d(TAG, "connectDevice: requesting permissions")
                        requestBluetoothPermissions(promise) {
                            moduleScope.launch {
                                performConnect(deviceAddress, gattConfigJson, promise)
                            }
                        }
                        return@launch
                    }
                }

                performConnect(deviceAddress, gattConfigJson, promise)
            } catch (e: Exception) {
                Log.e(TAG, "connectDevice failed", e)
                promise.reject(ERR_CONNECTION_FAILED, e.message ?: "Connection failed")
            }
        }
    }

    private suspend fun performConnect(
        deviceAddress: String,
        gattConfigJson: String?,
        promise: Promise
    ) = withContext(Dispatchers.IO) {
        try {
            // Ensure service is bound (queues action if not yet bound).
            // If already bound → flushPendingActions fires immediately.
            // If not bound → onServiceConnected will fire on main thread → flushPendingActions.
            withContext(Dispatchers.Main) {
                ensureServiceBound(deviceAddress, gattConfigJson, promise)
            }
            // NOTE: promise.resolve(true) is called inside flushPendingActions
            // when the service is already bound, so we skip duplicate resolve here.
            // When the service is not yet bound, promise.resolve is also called
            // inside flushPendingActions (triggered by onServiceConnected).
        } catch (e: Exception) {
            withContext(Dispatchers.Main) {
                promise.reject(ERR_CONNECTION_FAILED, e.message ?: "Failed to start connection")
            }
            emitErrorEvent(deviceAddress, ERR_CONNECTION_FAILED, e.message ?: "Connection failed")
        }
    }

    /**
     * Disconnect a BLE device
     *
     * @param deviceAddress MAC address of the device
     * @param promise Promise to resolve/reject
     */
    @ReactMethod
    fun disconnectDevice(deviceAddress: String, promise: Promise) {
        Log.d(TAG, "disconnectDevice: $deviceAddress")

        moduleScope.launch {
            try {
                val intent = Intent(BleConstants.ACTION_DISCONNECT).apply {
                    setPackage(reactContext.packageName)
                    putExtra(BleConstants.EXTRA_MAC, deviceAddress)
                }
                reactContext.startService(intent)

                // Send disconnection state event
                Handler(Looper.getMainLooper()).post {
                    val params = Arguments.createMap().apply {
                        putString("deviceId", deviceAddress)
                        putString("state", "disconnecting")
                    }
                    sendEvent(EVENT_BLE_CONNECTION_STATE, params)
                }

                promise.resolve(true)
                Log.d(TAG, "disconnectDevice: disconnection initiated for $deviceAddress")
            } catch (e: Exception) {
                Log.e(TAG, "disconnectDevice failed", e)
                promise.reject(ERR_DISCONNECTION_FAILED, e.message ?: "Disconnection failed")
                emitErrorEvent(deviceAddress, ERR_DISCONNECTION_FAILED, e.message ?: "Disconnection failed")
            }
        }
    }

    /**
     * Get connection state for a specific device
     *
     * @param deviceAddress MAC address of the device
     * @param promise Promise to resolve with connection state
     */
    @ReactMethod
    fun getConnectionState(deviceAddress: String, promise: Promise) {
        Log.d(TAG, "getConnectionState: $deviceAddress")

        moduleScope.launch {
            try {
                val service = BleForegroundService.getInstance()

                if (service == null) {
                    // Service not running, return disconnected state
                    val result = Arguments.createMap().apply {
                        putString("deviceId", deviceAddress)
                        putString("state", "disconnected")
                        putBoolean("isConnected", false)
                    }
                    promise.resolve(result)
                    return@launch
                }

                // Check Nordic managers first
                val device = service.getCurrentDevices().find { it.id == deviceAddress }

                val state = when {
                    device?.isConnected == true -> "connected"
                    device?.status == com.sangquangnqs.BoracleApp.ble.ConnectionStatus.PENDING ||
                            device?.status == com.sangquangnqs.BoracleApp.ble.ConnectionStatus.STABILIZING -> "connecting"
                    device?.status == com.sangquangnqs.BoracleApp.ble.ConnectionStatus.RECONNECTING -> "reconnecting"
                    else -> "disconnected"
                }

                val result = Arguments.createMap().apply {
                    putString("deviceId", deviceAddress)
                    putString("state", state)
                    putBoolean("isConnected", device?.isConnected == true)
                    device?.let {
                        putBoolean("isEnabled", it.isEnabled)
                        putLong("lastSeen", it.lastSeen)
                        putLong("connectedAt", it.connectedAt)
                    }
                }
                promise.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "getConnectionState failed", e)
                promise.reject(ERR_SERVICE_NOT_RUNNING, e.message ?: "Failed to get connection state")
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Helper Methods
    // ═════════════════════════════════════════════════════════════════════════════

    private fun isBluetoothAvailable(): Boolean {
        val bluetoothManager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return bluetoothManager?.adapter != null
    }

    private fun isBluetoothEnabled(): Boolean {
        val bluetoothManager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return bluetoothManager?.adapter?.isEnabled == true
    }

    private fun checkBluetoothPermissions(): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val scanPerm = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.BLUETOOTH_SCAN)
            val connectPerm = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.BLUETOOTH_CONNECT)
            return scanPerm == PackageManager.PERMISSION_GRANTED && connectPerm == PackageManager.PERMISSION_GRANTED
        }
        return true
    }

    private fun requestBluetoothPermissions(promise: Promise, onGranted: () -> Unit) {
        val activity = reactContext.currentActivity as? PermissionAwareActivity
        if (activity != null) {
            pendingPromise = promise
            pendingAction = { p -> onGranted() }
            activity.requestPermissions(
                arrayOf(
                    Manifest.permission.BLUETOOTH_SCAN,
                    Manifest.permission.BLUETOOTH_CONNECT
                ),
                PERMISSION_REQUEST_CODE,
                this
            )
        } else {
            promise.reject(ERR_PERMISSION_DENIED, "No activity available for permission request")
        }
    }

    private fun emitErrorEvent(deviceId: String, errorCode: String, message: String) {
        Handler(Looper.getMainLooper()).post {
            val params = Arguments.createMap().apply {
                putString("deviceId", deviceId)
                putString("errorCode", errorCode)
                putString("message", message)
            }
            sendEvent(EVENT_BLE_ERROR, params)
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // BleDataRouter Integration
    // ═════════════════════════════════════════════════════════════════════════════

    private var bleDataRouterJob: Job? = null

    private fun performDatabaseFlush(
        rawPackets: List<BleDataRouter.BufferedRawPacket>,
        observations: List<BleDataRouter.BufferedObservation>
    ) {
        moduleScope.launch(Dispatchers.IO) {
            try {
                if (rawPackets.isNotEmpty()) {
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
                }

                if (observations.isNotEmpty()) {
                    val deviceDao = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getDeviceDao(reactContext)
                    val priorityByDevice = observations.map { it.deviceId }.distinct().associate { deviceId ->
                        val stored = deviceDao.getByDeviceId(deviceId)?.dataPriority ?: 0
                        deviceId to if (stored > 0) stored else
                            com.sangquangnqs.BoracleApp.ble.BrandTierConfig.resolve(mode = "BLE", manufacturer = null)
                    }

                    val observationEntities = observations.map { o ->
                        val srcPriority = priorityByDevice[o.deviceId] ?: 3
                        val confidence = o.qualityScore?.toDouble() ?: when (srcPriority) {
                            1    -> 0.85
                            2    -> 0.80
                            3    -> 0.65
                            else -> 0.60
                        }
                        if (o.qualityScore == null) {
                            val tierLabel = when (srcPriority) {
                                1    -> "medical(1)→0.85"
                                2    -> "specialized(2)→0.80"
                                3    -> "generic(3)→0.65"
                                else -> "hc/manual(${srcPriority})→0.60"
                            }
                            android.util.Log.d("BleQuality",
                                "[BleModule] ${o.metricKey} device=${o.deviceId.takeLast(6)} | no quality flag → brand-tier $tierLabel"
                            )
                        }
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
                            createdAt = o.createdAt,
                            sourcePriority = srcPriority,
                            confidenceScore = confidence
                        )
                    }
                    com.sangquangnqs.BoracleApp.database.repository.HealthDataRepository
                        .getInstance(reactContext)
                        .insertObservations(observationEntities)
                }

                Handler(Looper.getMainLooper()).post {
                    val params = Arguments.createMap().apply {
                        putDouble("timestamp", System.currentTimeMillis().toDouble())
                        putString("source", "ble_buffer_flush")
                        putInt("rawPacketsInserted", rawPackets.size)
                        putInt("observationsInserted", observations.size)
                    }
                    sendEvent(EVENT_DB_UPDATED, params)
                }
            } catch (e: Exception) {
                Log.e(TAG, "DB Flush failed", e)
            }
        }
    }

    private fun startLiveMetricsCollection() {
        if (bleDataRouterJob?.isActive == true) return

        bleDataRouterJob = moduleScope.launch {
            BleDataRouter.liveMetricsFlow.collect { metric ->
                val params = Arguments.createMap().apply {
                    putString("deviceId", metric.deviceId)
                    putString("metricKey", metric.metricKey)
                    putDouble("value", metric.value)
                    putString("unit", metric.unit ?: "")
                    putDouble("timestamp", metric.timestamp.toDouble())
                    putString("rawRef", metric.rawRef ?: "")
                }
                sendEvent(EVENT_LIVE_METRIC_UPDATE, params)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Legacy Methods (Kept for backward compatibility)
    // ═════════════════════════════════════════════════════════════════════════════

    @ReactMethod
    fun startScan(options: ReadableMap?, promise: Promise) {
        Log.d(TAG, "startScan called with options: $options")

        moduleScope.launch {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    if (!checkBluetoothPermissions()) {
                        requestBluetoothPermissions(promise) {
                            performStartScanWithFiltersInternal(options, promise)
                        }
                        return@launch
                    }
                }
                performStartScanWithFiltersInternal(options, promise)
            } catch (e: Exception) {
                Log.e(TAG, "startScan failed", e)
                promise.reject("SCAN_FAILED", e.message)
            }
        }
    }

    /**
     * Start scan — always uses BleUuidRegistry defaults (no JS-side filter)
     */
    private fun performStartScanWithFiltersInternal(options: ReadableMap?, promise: Promise) {
        try {
            val scanIntent = Intent(BleConstants.ACTION_SCAN).apply {
                setPackage(reactContext.packageName)
            }
            reactContext.startForegroundService(scanIntent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SCAN_FAILED", e.message)
        }
    }

    private fun performStartScan(promise: Promise) {
        performStartScanWithFiltersInternal(null, promise)
    }

    @ReactMethod
    fun stopScan(promise: Promise) {
        try {
            val intent = Intent(BleConstants.ACTION_STOP_SCAN).apply {
                setPackage(reactContext.packageName)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("STOP_SCAN_FAILED", e.message)
        }
    }

    @ReactMethod
    fun connect(macAddress: String, deviceName: String?, promise: Promise) {
        // Delegate to new connectDevice method
        connectDevice(macAddress, null, promise)
    }

    @ReactMethod
    fun disconnect(macAddress: String, promise: Promise) {
        disconnectDevice(macAddress, promise)
    }

    @ReactMethod
    fun startService(devices: ReadableArray, promise: Promise) {
        try {
            val intent = Intent(BleConstants.ACTION_START).apply {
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
                putStringArrayListExtra(BleConstants.EXTRA_DEVICE_IDS, ArrayList<String>().apply {
                    for (i in 0 until ids.size()) { add(ids.getString(i) ?: "") }
                })
                putStringArrayListExtra(BleConstants.EXTRA_DEVICE_NAMES, ArrayList<String>().apply {
                    for (i in 0 until names.size()) { add(names.getString(i) ?: "") }
                })
            }
            reactContext.startForegroundService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("START_SERVICE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun stopService(promise: Promise) {
        try {
            val intent = Intent(BleConstants.ACTION_STOP).apply {
                setPackage(reactContext.packageName)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("STOP_SERVICE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun enableDevice(macAddress: String, promise: Promise) {
        try {
            val intent = Intent(BleConstants.ACTION_ENABLE_DEVICE).apply {
                setPackage(reactContext.packageName)
                putExtra(BleConstants.EXTRA_MAC, macAddress)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("ENABLE_DEVICE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun disableDevice(macAddress: String, promise: Promise) {
        try {
            val intent = Intent(BleConstants.ACTION_DISABLE_DEVICE).apply {
                setPackage(reactContext.packageName)
                putExtra(BleConstants.EXTRA_MAC, macAddress)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("DISABLE_DEVICE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun getServiceStatus(promise: Promise) {
        moduleScope.launch {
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
                promise.reject("GET_STATUS_FAILED", e.message)
            }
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

        when {
            adapter == null -> promise.resolve("unavailable")
            adapter.state == BluetoothAdapter.STATE_ON -> promise.resolve("enabled")
            adapter.state == BluetoothAdapter.STATE_OFF -> promise.resolve("disabled")
            else -> promise.resolve("disabled")
        }
    }

    @ReactMethod
    fun enable(promise: Promise) {
        try {
            val btManager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
            val adapter = btManager?.adapter

            if (adapter == null) {
                promise.reject(ERR_BLUETOOTH_UNAVAILABLE, "Bluetooth adapter not available")
                return
            }

            if (adapter.isEnabled) {
                promise.resolve("already_enabled")
                return
            }

            val enableIntent = Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE)
            enableIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactContext.startActivity(enableIntent)
            promise.resolve("request_sent")
        } catch (e: SecurityException) {
            promise.reject(ERR_PERMISSION_DENIED, "Bluetooth permission denied")
        } catch (e: Exception) {
            promise.reject("ERROR", e.message)
        }
    }

    @ReactMethod
    fun addDevice(macAddress: String, deviceName: String, promise: Promise) {
        Log.d(TAG, "addDevice: $macAddress, name=$deviceName")
        try {
            val intent = Intent(BleConstants.ACTION_ADD_DEVICE).apply {
                setPackage(reactContext.packageName)
                putExtra(BleConstants.EXTRA_MAC, macAddress)
                putExtra(BleConstants.EXTRA_DEVICE_NAME, deviceName)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("ADD_DEVICE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun removeDevice(macAddress: String, promise: Promise) {
        Log.d(TAG, "removeDevice: $macAddress")
        try {
            val intent = Intent(BleConstants.ACTION_REMOVE_DEVICE).apply {
                setPackage(reactContext.packageName)
                putExtra(BleConstants.EXTRA_MAC, macAddress)
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("REMOVE_DEVICE_FAILED", e.message)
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
    // Cleanup
    // ═════════════════════════════════════════════════════════════════════════════

    override fun onCatalystInstanceDestroy() {
        super.onCatalystInstanceDestroy()
        moduleScope.cancel()
        bleDataRouterJob?.cancel()

        try {
            reactContext.unregisterReceiver(bleDataReceiver)
            reactContext.unregisterReceiver(bleScanReceiver)
            reactContext.unregisterReceiver(bluetoothStateReceiver)
        } catch (e: Exception) {
            Log.w(TAG, "Error unregistering receivers", e)
        }
    }
}
