package com.sangquangnqs.BoracleApp

import android.Manifest
import android.annotation.SuppressLint
import android.app.*
import android.bluetooth.*
import android.content.*
import android.content.pm.PackageManager
import android.os.*
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.Lifecycle
import com.facebook.react.bridge.ReactApplicationContext
import com.sangquangnqs.BoracleApp.ble.*
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import no.nordicsemi.android.support.v18.scanner.BluetoothLeScannerCompat
import no.nordicsemi.android.support.v18.scanner.ScanCallback
import no.nordicsemi.android.support.v18.scanner.ScanResult
import no.nordicsemi.android.support.v18.scanner.ScanSettings
import no.nordicsemi.android.support.v18.scanner.ScanFilter
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

@SuppressLint("MissingPermission")
class BleForegroundService : Service(), LifecycleOwner {

    companion object {
        @Volatile
        private var instance: BleForegroundService? = null
        fun getInstance(): BleForegroundService? = instance

        private const val TAG = "BoracleFgService"
        private const val DISCONNECT_NOTIF_DELAY_MS = 30_000L
    }

    private val lifecycleRegistry = LifecycleRegistry(this)

    override val lifecycle: Lifecycle
        get() = lifecycleRegistry

    // ═════════════════════════════════════════════════════════════════════════════
    // Properties
    // ═════════════════════════════════════════════════════════════════════════════

    private var bluetoothAdapter: BluetoothAdapter? = null
    private var reactContext: ReactApplicationContext? = null

    private val binder = LocalBinder()

    inner class LocalBinder : Binder() {
        fun getService(): BleForegroundService = this@BleForegroundService
        fun injectContext(context: ReactApplicationContext) {
            reactContext = context
            Log.d(TAG, "ReactContext injected via IBinder")
        }
    }

    private val handler = Handler(Looper.getMainLooper())

    private val deviceStates = ConcurrentHashMap<String, BleDeviceState>()

    // Nordic BLE Managers - Map address -> BoracleBleManager
    private val nordicManagers = ConcurrentHashMap<String, BoracleBleManager>()

    // Pending out-of-range notifications — fired after DISCONNECT_NOTIF_DELAY_MS if device hasn't reconnected
    private val pendingDisconnectNotifs = ConcurrentHashMap<String, Runnable>()

    // Devices that had their out-of-range notification already fired — used to trigger reconnect notification
    private val outOfRangeNotifiedDevices = ConcurrentHashMap.newKeySet<String>()

    private val isScanning = AtomicBoolean(false)
    private var currentNordicScanCallback: ScanCallback? = null

    @Volatile
    private var serviceRunning = false

    private var lastStateBroadcastTime = 0L

    // ═════════════════════════════════════════════════════════════════════════════
    // Lifecycle
    // ═════════════════════════════════════════════════════════════════════════════

    override fun onCreate() {
        super.onCreate()
        try {
            Log.d(TAG, "BleForegroundService onCreate")
            instance = this

            lifecycleRegistry.currentState = Lifecycle.State.STARTED

            createNotificationChannel()
            AlertNotificationHelper.createAlertChannel(this)
            BleDataRouter.applicationContext = applicationContext
            BleDataRouter.deviceNameLookup = { mac -> deviceStates[mac]?.name }
            initBluetooth()

            // Đảm bảo metric_config table có default rows (isAlertEnabled=false ban đầu)
            // để user chỉ cần bật toggle trong UI là hoạt động ngay
            kotlinx.coroutines.runBlocking {
                try {
                    com.sangquangnqs.BoracleApp.database.repository.MetricConfigRepository
                        .getInstance(applicationContext)
                        .initializeIfNeeded()
                } catch (e: Exception) {
                    Log.w(TAG, "Failed to initialize metric configs: ${e.message}")
                }
            }

            // Initialize Room Database
            val database = BoracleDatabase.getInstance(applicationContext)
            Log.d(TAG, "Room database path: ${database.openHelper.writableDatabase.path}")

            // Load chỉ BLE device từ Room (loại bỏ virtual device như healthconnect:android)
            kotlinx.coroutines.runBlocking {
                val deviceDao = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getDeviceDao(applicationContext)
                val bleDevices = deviceDao.getAllEnabled().filter { isBleDevice(it.deviceId, it.mode) }
                if (bleDevices.isNotEmpty()) {
                    Log.d(TAG, "Auto-restoring ${bleDevices.size} BLE devices from Room")
                    bleDevices.forEach { device ->
                        if (!deviceStates.containsKey(device.deviceId)) {
                            val state = BleDeviceState().apply {
                                this.id = device.deviceId
                                this.name = device.name ?: ""
                                this.isEnabled = device.isEnabled
                                this.isRegistered = true
                            }
                            deviceStates[device.deviceId] = state
                        }
                    }
                }
            }

            // Start foreground service immediately (Android 8+ requirement)
            Log.d(TAG, "Starting foreground service with ${deviceStates.size} devices")
            startForeground(BleConstants.NOTIFICATION_ID, createNotification())
            if (deviceStates.isNotEmpty()) {
                startMonitoring()
            }
            serviceRunning = true
            broadcastStateUpdate()
        } catch (e: Exception) {
            Log.e(TAG, "FATAL: onCreate crashed", e)
        }
    }

    private fun initBluetooth() {
        val bluetoothManager = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        bluetoothAdapter = bluetoothManager?.adapter
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.d(TAG, "onStartCommand: ${intent?.action}")

        when (intent?.action) {
            BleConstants.ACTION_START -> handleStart(intent)
            BleConstants.ACTION_STOP -> handleStop()
            BleConstants.ACTION_CONNECT -> handleConnect(intent)
            BleConstants.ACTION_DISCONNECT -> handleDisconnect(intent)
            BleConstants.ACTION_DISCONNECT_ALL -> handleDisconnectAll()
            BleConstants.ACTION_SCAN -> handleScan(intent)
            BleConstants.ACTION_STOP_SCAN -> handleStopScan()
            BleConstants.ACTION_ENABLE_DEVICE -> handleEnableDevice(intent)
            BleConstants.ACTION_DISABLE_DEVICE -> handleDisableDevice(intent)
            BleConstants.ACTION_ADD_DEVICE -> handleAddDevice(intent)
            BleConstants.ACTION_REMOVE_DEVICE -> handleRemoveDevice(intent)
            BleConstants.ACTION_GET_STATUS -> handleGetStatus()
            BleConstants.ACTION_UPDATE_DEVICES -> handleUpdateDevices(intent)
            BleConstants.ACTION_START_SCAN -> handleStartScan(intent)
        }

        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = binder

    inner class LegacyBinder : android.os.Binder() {
        fun getService(): BleForegroundService = this@BleForegroundService
    }

    override fun onDestroy() {
        Log.d(TAG, "BleForegroundService onDestroy")

        lifecycleRegistry.currentState = Lifecycle.State.DESTROYED

        // Cancel all pending out-of-range notifications
        pendingDisconnectNotifs.values.forEach { handler.removeCallbacks(it) }
        pendingDisconnectNotifs.clear()
        outOfRangeNotifiedDevices.clear()

        // Flush BleDataRouter buffers before stopping
        BleDataRouter.shutdown()

        stopMonitoring()

        // Close all Nordic BLE managers
        closeAllNordicManagers()

        serviceRunning = false
        instance = null

        super.onDestroy()
    }

    private fun closeAllNordicManagers() {
        nordicManagers.forEach { (address, manager) ->
            try {
                Log.d(TAG, "Closing Nordic manager for: $address")
                manager.disconnectDevice()
                manager.close()
            } catch (e: Exception) {
                Log.e(TAG, "Error closing Nordic manager for $address", e)
            }
        }
        nordicManagers.clear()
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Public API
    // ═════════════════════════════════════════════════════════════════════════════

    fun isRunning(): Boolean = serviceRunning
    fun isScanning(): Boolean = isScanning.get()

    fun getCurrentDevices(): List<BleDeviceState> {
        return deviceStates.values.toList()
    }

    fun onBluetoothTurnedOn() {
        Log.d(TAG, "onBluetoothTurnedOn: resetting enabled devices and rescanning")
        deviceStates.values.forEach { state ->
            if (state.isEnabled && (state.status == ConnectionStatus.ERROR || state.status == ConnectionStatus.DISCONNECTED)) {
                state.status = ConnectionStatus.DISCONNECTED
                state.retryCount = 0
                state.currentBackoffMs = BleConstants.MIN_RECONNECT_DELAY_MS
                nordicManagers[state.id]?.let { manager ->
                    try { manager.close() } catch (e: Exception) { /* stale manager, ignore */ }
                }
                nordicManagers.remove(state.id)
            }
        }
        if (deviceStates.values.any { it.isEnabled }) {
            startMonitoring()
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Intent Handlers
    // ═════════════════════════════════════════════════════════════════════════════

    private fun handleStart(intent: Intent) {
        Log.d(TAG, "handleStart called")
        val ids = intent.getStringArrayListExtra(BleConstants.EXTRA_DEVICE_IDS) ?: arrayListOf()
        val names = intent.getStringArrayListExtra(BleConstants.EXTRA_DEVICE_NAMES) ?: arrayListOf()

        createNotificationChannel()

        ids.forEachIndexed { index, id ->
            val deviceName = names.getOrElse(index) { "" }

            if (!deviceStates.containsKey(id)) {
                // New device — create fresh state
                val state = BleDeviceState().apply {
                    this.id = id
                    this.name = deviceName
                    this.isRegistered = true
                }
                deviceStates[id] = state
            } else {
                // Device already exists — preserve connection state, mark as registered, update name
                deviceStates[id]?.let {
                    it.isRegistered = true
                    if (deviceName.isNotEmpty()) it.name = deviceName
                }
            }

            // Register device in Room using DeviceDao
            kotlinx.coroutines.runBlocking {
                val deviceDao = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getDeviceDao(applicationContext)
                val existingDevice = deviceDao.getByDeviceId(id)
                if (existingDevice == null) {
                    val dbName = if (deviceName.isNotEmpty()) deviceName else "Unknown Device"
                    val newDevice = com.sangquangnqs.BoracleApp.database.entity.DeviceEntity(
                        deviceId = id,
                        deviceType = "BLE_UNKNOWN",
                        manufacturer = dbName,
                        name = dbName,
                        mode = "BLE",
                        dataPriority = com.sangquangnqs.BoracleApp.ble.BrandTierConfig.resolve(mode = "BLE", manufacturer = deviceName)
                    )
                    deviceDao.insert(newDevice)
                }
            }
        }

        Log.d(TAG, "handleStart: starting foreground with ${deviceStates.size} devices")
        startForeground(BleConstants.NOTIFICATION_ID, createNotification())
        if (deviceStates.isNotEmpty()) {
            startMonitoring()
        }
        serviceRunning = true
        broadcastStateUpdate()
    }

    private fun handleStop() {
        Log.d(TAG, "Stopping service")

        stopMonitoring()

        deviceStates.values.forEach { it.status = ConnectionStatus.DISCONNECTED }
        serviceRunning = false
        broadcastStateUpdate()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun handleConnect(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        val name = intent.getStringExtra(BleConstants.EXTRA_DEVICE_NAME) ?: ""

        Log.d(TAG, "handleConnect: $mac")

        // Sync is_enabled = 1 to SQLite so that service restart after app swipe
        // correctly restores this device as auto-reconnect enabled.
        kotlinx.coroutines.runBlocking {
            try {
                val deviceDao = BoracleDatabase.getDeviceDao(applicationContext)
                deviceDao.enable(mac)
            } catch (e: Exception) {
                Log.w(TAG, "handleConnect: failed to enable device in DB: ${e.message}")
            }
        }

        if (!deviceStates.containsKey(mac)) {
            val state = BleDeviceState().apply {
                this.id = mac
                this.name = name
                this.isEnabled = true
            }
            deviceStates[mac] = state
        } else {
            deviceStates[mac]?.let {
                if (name.isNotEmpty()) {
                    it.name = name
                }
                it.isEnabled = true
            }
        }

        deviceStates[mac]?.let { state ->
            // Prevent duplicate connection attempt if already connected
            if (state.isConnected) {
                Log.d(TAG, "handleConnect: $mac already connected, skipping")
                return
            }
            state.status = ConnectionStatus.PENDING
            state.isConnected = false
            state.lastSeen = System.currentTimeMillis()
        }
        broadcastStateUpdate()

        // Use Nordic connection - auto-discovers characteristics
        startNordicConnection(mac, name.ifEmpty { null })
    }

    /**
     * Start connection using Nordic BleManager.
     * Auto-discovers and handles all characteristics on the device.
     */
    @SuppressLint("MissingPermission")
    private fun startNordicConnection(mac: String, deviceName: String? = null) {
        try {
            Log.d(TAG, "=== startNordicConnection ===")
            Log.d(TAG, "  mac: $mac")
            Log.d(TAG, "  deviceName: $deviceName")
            Log.d(TAG, "  bluetoothAdapter: ${bluetoothAdapter?.address ?: "null"}")

            // Close existing manager if any
            nordicManagers[mac]?.close()

            // Create new Nordic manager - no config needed, auto-discovers
            // Context is injected via IBinder before any connect calls
            val reactCtx = reactContext ?: run {
                Log.w(TAG, "ReactContext not injected yet via IBinder, using module fallback")
                BleModule.getInjectedContext() ?: run {
                    Log.e(TAG, "Cannot get ReactContext - Nordic connection aborted")
                    return
                }
            }

            val manager = BoracleBleManager(
                this,
                reactCtx,
                mac,
                deviceName,
                connectionStateListener = { address, state ->
                    applyNordicConnectionState(address, state)
                }
            )
            nordicManagers[mac] = manager

            // Get BluetoothDevice and connect
            val bluetoothDevice = bluetoothAdapter?.getRemoteDevice(mac)
            if (bluetoothDevice != null) {
                Log.d(TAG, "  bluetoothDevice: ${bluetoothDevice.address} (${bluetoothDevice.name ?: "unnamed"})")
                Log.d(TAG, "  bluetoothDevice.type: ${bluetoothDevice.type}")
                manager.connectToDevice(bluetoothDevice)
                Log.d(TAG, "=== startNordicConnection: connectToDevice called ===")
            } else {
                Log.e(TAG, "  Cannot get BluetoothDevice for $mac — device may not exist or BluetoothAdapter is null")
            }

        } catch (e: Exception) {
            Log.e(TAG, "Error starting Nordic connection for $mac", e)
        }
    }

    private fun handleDisconnect(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        Log.d(TAG, "handleDisconnect: $mac")

        val device = deviceStates[mac] ?: return

        // Cancel any pending out-of-range notification for this device
        pendingDisconnectNotifs.remove(mac)?.let { handler.removeCallbacks(it) }
        outOfRangeNotifiedDevices.remove(mac)

        // CRITICAL: Disable device IMMEDIATELY to prevent auto-reconnect
        // This must be done BEFORE closing the Nordic manager so that if
        // onDeviceDisconnected fires asynchronously, the auto-reconnect guard
        // sees isEnabled=false and does not reconnect.
        device.isEnabled = false
        device.status = ConnectionStatus.DISCONNECTING
        broadcastStateUpdate()

        // Stop any ongoing scan to prevent immediate reconnect
        stopScan()

        // Disconnect Nordic manager (if exists)
        nordicManagers[mac]?.let { manager ->
            try {
                manager.disconnectDevice()  // Sets userInitiatedDisconnect=true
                manager.close()
                Log.d(TAG, "Nordic manager disconnected for $mac")
            } catch (e: Exception) {
                Log.e(TAG, "Error disconnecting Nordic manager", e)
            }
        }
        nordicManagers.remove(mac)

        device.isConnected = false
        device.status = ConnectionStatus.DISCONNECTED
        device.retryCount = 0
        device.currentBackoffMs = BleConstants.MIN_RECONNECT_DELAY_MS
        broadcastStateUpdate()
    }

    private fun handleDisconnectAll() {
        Log.d(TAG, "handleDisconnectAll - disconnecting all ${nordicManagers.size} Nordic + legacy devices")

        // Disconnect all Nordic managers
        val nordicAddresses = nordicManagers.keys.toList()
        nordicAddresses.forEach { address ->
            nordicManagers[address]?.let { manager ->
                Log.d(TAG, "Disconnecting Nordic manager: $address")
                manager.disconnectDevice()
                manager.close()
            }
        }
        nordicManagers.clear()

        // Update device states
        deviceStates.values.forEach { it.status = ConnectionStatus.DISCONNECTED }
        broadcastStateUpdate()
    }

    private fun handleScan(intent: Intent) {
        Log.d(TAG, "handleScan called")
        performScan(null)
    }

    private fun handleStopScan() {
        stopScan()
        evaluateServiceState()
    }

    private fun handleEnableDevice(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        Log.d(TAG, "handleEnableDevice: $mac")

        // Persist enabled state to SQLite so service restart sees is_enabled = 1.
        kotlinx.coroutines.runBlocking {
            try {
                val deviceDao = BoracleDatabase.getDeviceDao(applicationContext)
                deviceDao.enable(mac)
            } catch (e: Exception) {
                Log.w(TAG, "handleEnableDevice: failed to enable device in DB: ${e.message}")
            }
        }

        deviceStates[mac]?.let { state ->
            Log.d(TAG, "  before: isEnabled=${state.isEnabled}, status=${state.status}, isConnected=${state.isConnected}")
            state.isEnabled = true
            state.retryCount = 0
            state.currentBackoffMs = BleConstants.MIN_RECONNECT_DELAY_MS
            Log.d(TAG, "  after: isEnabled=${state.isEnabled}")
            broadcastStateUpdate()

            if (!state.isConnected && state.status != ConnectionStatus.RECONNECTING) {
                Log.d(TAG, "  triggering performScan for $mac")
                performScan(listOf(mac))
            }
        } ?: Log.w(TAG, "  device $mac not found in deviceStates")
    }

    private fun handleDisableDevice(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        Log.d(TAG, "handleDisableDevice: $mac")

        // Disable in Room using DeviceDao
        kotlinx.coroutines.runBlocking {
            val deviceDao = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getDeviceDao(applicationContext)
            deviceDao.disable(mac)
        }

        deviceStates[mac]?.let { state ->
            state.isEnabled = false
            state.status = ConnectionStatus.DISCONNECTING
            broadcastStateUpdate()
            disconnectDevice(mac)
        }

        evaluateServiceState()
    }

    private fun handleAddDevice(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        // DON'T use MAC as fallback name - let JS update it later with proper device name
        val name = intent.getStringExtra(BleConstants.EXTRA_DEVICE_NAME) ?: ""
        Log.d(TAG, "handleAddDevice: $mac, name='$name'")

        val state = deviceStates.getOrPut(mac) {
            BleDeviceState().apply {
                this.id = mac
            }
        }
        state.isRegistered = true
        state.isEnabled = true
        if (name.isNotEmpty()) state.name = name
        broadcastStateUpdate()
    }

    private fun handleRemoveDevice(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        Log.d(TAG, "handleRemoveDevice: $mac")

        disconnectDevice(mac)

        // Broadcast REMOVED status so JS can clean up state authoritatively
        deviceStates[mac]?.let { state ->
            state.status = ConnectionStatus.REMOVED
            state.isRegistered = false
            broadcastStateUpdate()
        }

        deviceStates.remove(mac)
        evaluateServiceState()
    }

    // BLE device: có MAC address (XX:XX:XX:XX:XX:XX) hoặc mode == "BLE"
    private fun isBleDevice(deviceId: String, mode: String?): Boolean {
        if (mode == "BLE") return true
        val macRegex = Regex("^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$")
        return macRegex.matches(deviceId)
    }

    // Quyết định service có nên tiếp tục chạy không.
    // Gọi sau bất kỳ thao tác nào thay đổi danh sách/trạng thái thiết bị.
    // deviceStates chỉ chứa BLE device nên không cần filter thêm.
    private fun evaluateServiceState() {
        val shouldRun = deviceStates.values.any { it.isEnabled }
        if (!shouldRun && serviceRunning) {
            Log.d(TAG, "No active BLE devices, stopping service")
            stopMonitoring()
            serviceRunning = false
            broadcastStateUpdate()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    private fun handleGetStatus() {
        broadcastStateUpdate()
    }

    private fun handleUpdateDevices(intent: Intent) {
        val ids = intent.getStringArrayListExtra(BleConstants.EXTRA_DEVICE_IDS) ?: arrayListOf()
        val names = intent.getStringArrayListExtra(BleConstants.EXTRA_DEVICE_NAMES) ?: arrayListOf()

        // Preserve existing state (including metrics) when updating devices
        ids.forEachIndexed { index, id ->
            val existingState = deviceStates[id]
            val state = if (existingState != null) {
                // Update name if provided, preserve everything else including metrics
                existingState.apply {
                    this.name = names.getOrElse(index) { this.name }
                }
            } else {
                // Create new state if doesn't exist
                BleDeviceState().apply {
                    this.id = id
                    this.name = names.getOrElse(index) { "" }
                }
            }
            deviceStates[id] = state
        }
        broadcastStateUpdate()
    }

    private fun handleStartScan(intent: Intent) {
        Log.d(TAG, "=== handleStartScan CALLED ===")

        startForeground(BleConstants.NOTIFICATION_ID, createNotification())
        Log.d(TAG, "Foreground service started")

        serviceRunning = true

        Log.d(TAG, "Calling startMonitoring...")
        startMonitoring()
        Log.d(TAG, "startMonitoring completed")

        broadcastStateUpdate()
        Log.d(TAG, "=== handleStartScan COMPLETED ===")
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // BLE Scanning
    // ═════════════════════════════════════════════════════════════════════════════

    private fun startMonitoring() {
        Log.d(TAG, "=== startMonitoring called ===")
        Log.d(TAG, "Current deviceStates size: ${deviceStates.size}")
        deviceStates.forEach { (mac, state) ->
            Log.d(TAG, "  Device: $mac, isEnabled=${state.isEnabled}, isConnected=${state.isConnected}, status=${state.status}")
        }
        // Initial scan to find and connect devices
        // After that, Android autoConnect=true will handle reconnection automatically
        performScan(null)
        Log.d(TAG, "=== startMonitoring completed ===")
    }

    private fun stopMonitoring() {
        Log.d(TAG, "Stopping BLE monitoring")
        stopScan()
    }
    
    // NOTE: Periodic scan removed - Android autoConnect=true handles reconnection automatically
    // No need for manual periodic scan to avoid double connection issues

    @SuppressLint("MissingPermission")
    private fun performScan(targetDevices: List<String>?) {
        Log.d(TAG, "=== performScan called ===")
        Log.d(TAG, "  targetDevices: $targetDevices")

        if (isScanning.getAndSet(true)) {
            Log.d(TAG, "Already scanning, skipping")
            return
        }

        // Check BLUETOOTH_SCAN permission (required for Android 12+)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_SCAN)
                != PackageManager.PERMISSION_GRANTED) {
                Log.e(TAG, "BLUETOOTH_SCAN permission not granted!")
                isScanning.set(false)
                return
            }
        }

        val enabledDevices = if (targetDevices.isNullOrEmpty()) {
            deviceStates.values.filter { it.isEnabled && !it.isConnected }.map { it.id }
        } else {
            targetDevices.filter { deviceStates[it]?.isEnabled == true }
        }

        Log.d(TAG, "performScan - Will scan for ${enabledDevices.size} devices")

        try {
            // Use Nordic BluetoothLeScannerCompat (NOT Android's bluetoothAdapter.bluetoothLeScanner)
            val scanner = BluetoothLeScannerCompat.getScanner()

            // Build Nordic ScanSettings - immediate results, low latency
            val settings = ScanSettings.Builder()
                .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                .setReportDelay(0) // Report results immediately
                .build()

            // [TEMP DISABLED] No UUID filters - scan all BLE devices
            // Previously filtered by health service UUIDs via BleUuidRegistry
            // This prevented devices that don't advertise their service UUID in advertisement data
            val filters = emptyList<ScanFilter>()

            // Create Nordic callback
            currentNordicScanCallback = createNordicScanCallback()

            // Start scan with Nordic scanner
            scanner.startScan(filters, settings, currentNordicScanCallback!!)

            // Auto-stop after timeout
            handler.postDelayed({
                Log.d(TAG, "Auto-stopping scan after timeout")
                stopScan()
            }, 10_000)

            Log.d(TAG, "Nordic scan started successfully - NO UUID filters (scanning all BLE devices)")

        } catch (e: Exception) {
            Log.e(TAG, "Scan failed", e)
            isScanning.set(false)
        }

        Log.d(TAG, "=== performScan completed ===")
    }

    /**
     * Build Nordic ScanFilters using all supported UUIDs from BleUuidRegistry.
     * Adding a new supported UUID: add it to BleUuidRegistry.ALL_ENTRIES.
     */
    private fun buildNordicScanFilters(): List<ScanFilter> {
        val serviceUuids = BleUuidRegistry.allServiceUuids()
        val filters = serviceUuids.map { uuid ->
            ScanFilter.Builder().setServiceUuid(android.os.ParcelUuid(uuid)).build()
        }
        Log.d(TAG, "Scan filters: ${filters.size} service UUIDs:\n${BleUuidRegistry.summary()}")
        return filters
    }

    @SuppressLint("MissingPermission")
    private fun stopScan() {
        if (!isScanning.get()) return

        Log.d(TAG, "Stopping Nordic scan")

        try {
            currentNordicScanCallback?.let { callback ->
                // Use Nordic BluetoothLeScannerCompat
                val scanner = BluetoothLeScannerCompat.getScanner()
                scanner.stopScan(callback)
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error stopping scan", e)
        }

        currentNordicScanCallback = null
        isScanning.set(false)
    }

    /**
     * Create Nordic ScanCallback for handling scan results
     * Uses no.nordicsemi.android.support.v18.scanner.ScanCallback (NOT Android's)
     */
    private fun createNordicScanCallback(): ScanCallback {
        return object : ScanCallback() {
            private val foundTargetDevices = mutableSetOf<String>()

            override fun onBatchScanResults(results: List<ScanResult>) {
                Log.d(TAG, "Nordic onBatchScanResults: ${results.size} results")
                results.forEach { result ->
                    onScanResult(0, result)
                }
            }

            override fun onScanFailed(errorCode: Int) {
                Log.e(TAG, "Nordic scan failed with error code: $errorCode")
                isScanning.set(false)
            }

            override fun onScanResult(errorCode: Int, result: ScanResult) {
                // Nordic ScanResult has better parsing for device name
                val device = result.device
                val address = device.address
                // Nordic's ScanRecord extracts device name better than Android native
                val deviceName = result.scanRecord?.deviceName ?: device.name ?: ""

                Log.d(TAG, "Nordic found device: $address (${deviceName.ifEmpty { "Unknown" }}) RSSI: ${result.rssi}")

                // Extract service UUIDs from Nordic ScanRecord
                val serviceUuids = mutableListOf<String>()
                result.scanRecord?.serviceUuids?.forEach { uuid ->
                    serviceUuids.add(uuid.toString())
                }
                result.scanRecord?.serviceData?.keys?.forEach { uuid ->
                    if (!serviceUuids.contains(uuid.toString())) {
                        serviceUuids.add(uuid.toString())
                    }
                }

                // Emit scan result event - same structure as before for JS compatibility
                val scanIntent = Intent(BleConstants.BROADCAST_SCAN_RESULT).apply {
                    putExtra("address", address)
                    putExtra("name", deviceName)
                    putExtra("rssi", result.rssi)
                    putStringArrayListExtra("serviceUUIDs", ArrayList(serviceUuids))
                    setPackage(packageName)
                }
                sendBroadcast(scanIntent)

                // Only try to connect if this is a device we want (auto-connect mode)
                val deviceState = deviceStates[address]
                if (deviceState != null && deviceState.isEnabled && !deviceState.isConnected) {
                    if (!foundTargetDevices.contains(address)) {
                        foundTargetDevices.add(address)
                        Log.d(TAG, "Target device found, initiating connection: $address")
                        startNordicConnection(address, deviceState.name.ifEmpty { null })
                    }
                }
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun disconnectDevice(mac: String) {
        val device = deviceStates[mac] ?: return

        Log.d(TAG, "disconnectDevice: $mac")

        // Cancel any pending out-of-range notification for this device
        pendingDisconnectNotifs.remove(mac)?.let { handler.removeCallbacks(it) }
        outOfRangeNotifiedDevices.remove(mac)

        // CRITICAL: Disable device IMMEDIATELY to prevent auto-reconnect
        device.isEnabled = false
        device.status = ConnectionStatus.DISCONNECTING
        broadcastStateUpdate()

        // Stop any ongoing scan to prevent immediate reconnect
        stopScan()

        // Disconnect Nordic manager (if exists)
        nordicManagers[mac]?.let { manager ->
            try {
                manager.disconnectDevice()  // sets userInitiatedDisconnect=true + enqueues disconnect
                manager.close()
                Log.d(TAG, "Nordic manager disconnected for $mac")
            } catch (e: Exception) {
                Log.e(TAG, "Error disconnecting Nordic manager", e)
            }
        }
        nordicManagers.remove(mac)

        device.isConnected = false
        device.status = ConnectionStatus.DISCONNECTED
        device.retryCount = 0
        device.currentBackoffMs = BleConstants.MIN_RECONNECT_DELAY_MS
        broadcastStateUpdate()
    }

    private fun applyNordicConnectionState(mac: String, state: BoracleBleManager.ConnectionState) {
        val deviceState = deviceStates[mac] ?: return
        val now = System.currentTimeMillis()

        when (state) {
            BoracleBleManager.ConnectionState.CONNECTING -> {
                deviceState.status = if (nordicManagers[mac]?.wasEverReady == true)
                    ConnectionStatus.RECONNECTING else ConnectionStatus.PENDING
                deviceState.isConnected = false
                deviceState.lastSeen = now
            }
            BoracleBleManager.ConnectionState.CONNECTED -> {
                // Cancel any pending out-of-range notification (device came back within 30s)
                pendingDisconnectNotifs.remove(mac)?.let { handler.removeCallbacks(it) }

                // If out-of-range notification was already fired, notify user it's back
                if (outOfRangeNotifiedDevices.remove(mac)) {
                    AlertNotificationHelper.resetCooldown("$mac/out_of_range")
                    AlertNotificationHelper.resetCooldown("$mac/reconnected")
                    val displayName = deviceState.name.ifEmpty { "…${mac.takeLast(5)}" }
                    AlertNotificationHelper.fire(
                        context     = applicationContext,
                        cooldownKey = "$mac/reconnected",
                        notifId     = 2000 + kotlin.math.abs(mac.hashCode()) % 1000,
                        title       = "Thiết bị đã kết nối lại",
                        body        = "$displayName đã trong tầm trở lại"
                    )
                }

                deviceState.status = ConnectionStatus.STABLE
                deviceState.isConnected = true
                deviceState.retryCount = 0
                deviceState.connectedAt = if (deviceState.connectedAt > 0) deviceState.connectedAt else now
                deviceState.lastSeen = now
            }
            BoracleBleManager.ConnectionState.DISCONNECTING -> {
                deviceState.status = ConnectionStatus.DISCONNECTING
                deviceState.isConnected = false
                deviceState.lastSeen = now
            }
            BoracleBleManager.ConnectionState.DISCONNECTED -> {
                deviceState.status = ConnectionStatus.DISCONNECTED
                deviceState.isConnected = false
                deviceState.lastDisconnectTime = now
                deviceState.lastSeen = now

                // Schedule out-of-range notification if device was previously connected and still enabled
                if (deviceState.isEnabled && nordicManagers[mac]?.wasEverReady == true
                    && !pendingDisconnectNotifs.containsKey(mac)) {
                    val displayName = deviceState.name.ifEmpty { "…${mac.takeLast(5)}" }
                    val notifRunnable = Runnable {
                        pendingDisconnectNotifs.remove(mac)
                        // Re-check isEnabled in case user disconnected manually while waiting
                        if (deviceStates[mac]?.isEnabled == true) {
                            outOfRangeNotifiedDevices.add(mac)
                            AlertNotificationHelper.fire(
                                context     = applicationContext,
                                cooldownKey = "$mac/out_of_range",
                                notifId     = 2000 + kotlin.math.abs(mac.hashCode()) % 1000,
                                title       = "Thiết bị ngoài tầm",
                                body        = "$displayName đã mất kết nối"
                            )
                        }
                    }
                    pendingDisconnectNotifs[mac] = notifRunnable
                    handler.postDelayed(notifRunnable, DISCONNECT_NOTIF_DELAY_MS)
                    Log.d(TAG, "Scheduled out-of-range notification for $mac in ${DISCONNECT_NOTIF_DELAY_MS}ms")
                }
            }
        }

        broadcastStateUpdate()
    }

    private fun updateNotification() {
        val notificationManager = getSystemService(NotificationManager::class.java)
        notificationManager.notify(BleConstants.NOTIFICATION_ID, createNotification())
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Notifications
    // ═════════════════════════════════════════════════════════════════════════════

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                BleConstants.CHANNEL_ID,
                "Boracle BLE Monitoring",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Maintains connection to health monitoring devices"
                setShowBadge(false)
                enableLights(false)
                enableVibration(false)
                setSound(null, null)
            }

            val notificationManager = getSystemService(NotificationManager::class.java)
            notificationManager.createNotificationChannel(channel)
        }
    }

    private fun createNotification(): Notification {
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            packageManager.getLaunchIntentForPackage(packageName),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        // Count connected devices from Nordic managers
        val totalConnected = nordicManagers.count { (_, manager) ->
            manager.connectionState.value == BoracleBleManager.ConnectionState.CONNECTED
        }

        val enabledCount = deviceStates.values.count { it.isEnabled }

        val contentText = when {
            totalConnected > 0 -> "$totalConnected device${if (totalConnected > 1) "s" else ""} connected"
            enabledCount > 0 -> "Monitoring $enabledCount device${if (enabledCount > 1) "s" else ""}..."
            else -> "BLE Service Running"
        }

        return Notification.Builder(this, BleConstants.CHANNEL_ID)
            .setContentTitle("Boracle Health")
            .setContentText(contentText)
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setPriority(Notification.PRIORITY_LOW)
            .setCategory(Notification.CATEGORY_SERVICE)
            .build()
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Broadcast State to JS
    // ═════════════════════════════════════════════════════════════════════════════

    private fun broadcastStateUpdate() {
        val now = System.currentTimeMillis()
        if (now - lastStateBroadcastTime < BleConstants.STATE_BROADCAST_THROTTLE_MS) {
            return
        }
        lastStateBroadcastTime = now

        val stateList = deviceStates.values.map { state ->
            android.os.Bundle().apply {
                putString("id", state.id)
                putString("name", state.name)
                putString("status", state.status.name.lowercase())
                putBoolean("isEnabled", state.isEnabled)
                putBoolean("isRegistered", state.isRegistered)
                putBoolean("isConnected", state.isConnected)

                // Send dynamic metrics as JSON string for flexibility
                val metricsJson = state.lastMetrics.entries.joinToString(",") { "${it.key}:${it.value}" }
                putString("metrics", metricsJson)

                // Individual fields for backward compatibility with JS layer
                putInt("lastHeartRate", state.getMetric("HEART_RATE").toInt())
                putInt("lastBattery", state.getMetric("BATTERY").toInt())
                putInt("lastSpo2", state.getMetric("SPO2").toInt())

                putLong("lastSeen", state.lastSeen)
                putLong("connectedAt", state.connectedAt)
                putLong("stabilizedAt", state.stabilizedAt)
                putInt("retryCount", state.retryCount)
                putBoolean("isInGracePeriod", state.isInGracePeriod)
            }
        }

        val intent = Intent(BleConstants.BROADCAST_STATE_UPDATE).apply {
            putParcelableArrayListExtra("devices", ArrayList(stateList))
            setPackage(packageName)
        }
        sendBroadcast(intent)
        updateNotification()
    }
}
