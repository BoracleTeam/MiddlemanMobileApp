package com.sangquangnqs.BoracleApp

import android.Manifest
import android.annotation.SuppressLint
import android.app.*
import android.bluetooth.*
import android.bluetooth.le.*
import android.content.*
import android.content.pm.PackageManager
import android.os.*
import android.util.Log
import androidx.core.content.ContextCompat
import com.sangquangnqs.BoracleApp.ble.*
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

/**
 * BleForegroundService - Native BLE Foreground Service
 *
 * Kiến trúc Native-First: Native nắm quyền điều hành dữ liệu.
 * SQLite là "Single Source of Truth". React Native chỉ lo giao diện.
 *
 * Native Batching: Để giảm tải cho React Native Bridge, dữ liệu BLE được
 * buffer ở tầng native và gửi theo batch thay vì từng event riêng lẻ.
 */
class BleForegroundService : Service() {

    companion object {
        @Volatile
        private var instance: BleForegroundService? = null
        fun getInstance(): BleForegroundService? = instance
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Properties
    // ═════════════════════════════════════════════════════════════════════════════

    private var bluetoothAdapter: BluetoothAdapter? = null
    private var bleScanner: BluetoothLeScanner? = null

    private val handler = Handler(Looper.getMainLooper())

    private val deviceStates = ConcurrentHashMap<String, BleDeviceState>()
    private val gattConnections = ConcurrentHashMap<String, BluetoothGatt>()

    private val isScanning = AtomicBoolean(false)
    private var currentScanCallback: ScanCallback? = null

    @Volatile
    private var serviceRunning = false

    private var lastStateBroadcastTime = 0L

    // MTU Fragment Handler - xử lý fragmented BLE packets
    private lateinit var mtuFragmentHandler: MtuFragmentHandler

    // ═════════════════════════════════════════════════════════════════════════════
    // Lifecycle
    // ═════════════════════════════════════════════════════════════════════════════

    override fun onCreate() {
        super.onCreate()
        try {
            Log.d(BleConstants.TAG, "BleForegroundService onCreate")
            instance = this

            createNotificationChannel()
            initBluetooth()
            
            // Initialize Room Database
            val database = BoracleDatabase.getInstance(applicationContext)
            Log.d(BleConstants.TAG, "Room database path: ${database.openHelper.writableDatabase.path}")

            // Initialize MTU fragment handler
            mtuFragmentHandler = MtuFragmentHandler(packageName)

            // Load registered devices from Room using DeviceDao directly
            kotlinx.coroutines.runBlocking {
                val deviceDao = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getDeviceDao(applicationContext)
                val registeredDevices = deviceDao.getAllEnabled()
                if (registeredDevices.isNotEmpty()) {
                    Log.d(BleConstants.TAG, "Auto-restoring ${registeredDevices.size} devices from Room")
                    registeredDevices.forEach { device ->
                        if (!deviceStates.containsKey(device.deviceId)) {
                            val state = BleDeviceState().apply {
                                this.id = device.deviceId
                                this.name = device.name ?: ""
                                this.isEnabled = device.isEnabled
                            }
                            deviceStates[device.deviceId] = state
                        }
                    }
                }
            }

            // Start foreground service immediately (notification always shows)
            Log.d(BleConstants.TAG, "Starting foreground service with ${deviceStates.size} devices")
            startForeground(BleConstants.NOTIFICATION_ID, createNotification())
            if (deviceStates.isNotEmpty()) {
                startMonitoring()
            }
            serviceRunning = true
            broadcastStateUpdate()
        } catch (e: Exception) {
            Log.e(BleConstants.TAG, "FATAL: onCreate crashed", e)
        }
    }

    private fun initBluetooth() {
        val bluetoothManager = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        bluetoothAdapter = bluetoothManager?.adapter
        bleScanner = bluetoothAdapter?.bluetoothLeScanner
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.d(BleConstants.TAG, "onStartCommand: ${intent?.action}")

        when (intent?.action) {
            BleConstants.ACTION_START -> handleStart(intent)
            BleConstants.ACTION_STOP -> handleStop()
            BleConstants.ACTION_CONNECT -> handleConnect(intent)
            BleConstants.ACTION_DISCONNECT -> handleDisconnect(intent)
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

    override fun onBind(intent: Intent?): IBinder? = Binder()

    inner class Binder : android.os.Binder() {
        fun getService(): BleForegroundService = this@BleForegroundService
    }

    override fun onDestroy() {
        Log.d(BleConstants.TAG, "BleForegroundService onDestroy")

        // Flush BleDataRouter buffers before stopping
        BleDataRouter.shutdown()

        // Clear MTU fragment handler
        if (::mtuFragmentHandler.isInitialized) {
            mtuFragmentHandler.clearAll()
        }

        stopMonitoring()

        gattConnections.values.forEach { gatt ->
            try {
                gatt.disconnect()
                gatt.close()
            } catch (e: Exception) {
                Log.e(BleConstants.TAG, "Error closing GATT", e)
            }
        }
        gattConnections.clear()

        serviceRunning = false
        instance = null

        super.onDestroy()
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Public API
    // ═════════════════════════════════════════════════════════════════════════════

    fun isRunning(): Boolean = serviceRunning
    fun isScanning(): Boolean = isScanning.get()

    fun getCurrentDevices(): List<BleDeviceState> {
        return deviceStates.values.toList()
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Intent Handlers
    // ═════════════════════════════════════════════════════════════════════════════

    private fun handleStart(intent: Intent) {
        Log.d(BleConstants.TAG, "handleStart called")
        val ids = intent.getStringArrayListExtra(BleConstants.EXTRA_DEVICE_IDS) ?: arrayListOf()
        val names = intent.getStringArrayListExtra(BleConstants.EXTRA_DEVICE_NAMES) ?: arrayListOf()

        createNotificationChannel()

        ids.forEachIndexed { index, id ->
            val deviceName = names.getOrElse(index) { "" }
            val state = BleDeviceState().apply {
                this.id = id
                this.name = deviceName
            }
            deviceStates[id] = state
            // Register device in Room using DeviceDao
            kotlinx.coroutines.runBlocking {
                val deviceDao = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getDeviceDao(applicationContext)
                val existingDevice = deviceDao.getByDeviceId(id)
                if (existingDevice == null) {
                    // Don't save empty name - JS will update it later
                    val dbName = if (deviceName.isNotEmpty()) deviceName else "Unknown Device"
                    val newDevice = com.sangquangnqs.BoracleApp.database.entity.DeviceEntity(
                        deviceId = id,
                        deviceType = "BLE_UNKNOWN",
                        name = dbName,
                        mode = "BLE"
                    )
                    deviceDao.insert(newDevice)
                }
            }
        }

        Log.d(BleConstants.TAG, "handleStart: starting foreground with ${deviceStates.size} devices")
        startForeground(BleConstants.NOTIFICATION_ID, createNotification())
        if (deviceStates.isNotEmpty()) {
            startMonitoring()
        }
        serviceRunning = true
        broadcastStateUpdate()
    }

    private fun handleStop() {
        Log.d(BleConstants.TAG, "Stopping service")

        stopMonitoring()

        gattConnections.values.forEach { gatt ->
            try {
                gatt.disconnect()
                gatt.close()
            } catch (e: Exception) {
                Log.e(BleConstants.TAG, "Error closing GATT", e)
            }
        }
        gattConnections.clear()

        deviceStates.values.forEach { it.status = ConnectionStatus.DISCONNECTED }
        serviceRunning = false
        broadcastStateUpdate()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun handleConnect(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        val name = intent.getStringExtra(BleConstants.EXTRA_DEVICE_NAME) ?: ""

        Log.d(BleConstants.TAG, "handleConnect: $mac")

        if (!deviceStates.containsKey(mac)) {
            val state = BleDeviceState().apply {
                this.id = mac
                this.name = name
                this.isEnabled = true
            }
            deviceStates[mac] = state
        } else {
            deviceStates[mac]?.let {
                // Only update name if provided (don't overwrite existing name with empty string)
                if (name.isNotEmpty()) {
                    it.name = name
                }
                it.isEnabled = true
            }
        }

        startConnection(mac)
    }

    private fun handleDisconnect(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        Log.d(BleConstants.TAG, "handleDisconnect: $mac")
        disconnectDevice(mac)
    }

    private fun handleScan(intent: Intent) {
        Log.d(BleConstants.TAG, "handleScan called")
        performScan(null)
    }

    private fun handleStopScan() {
        stopScan()
    }

    private fun handleEnableDevice(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        Log.d(BleConstants.TAG, "handleEnableDevice: $mac")

        deviceStates[mac]?.let { state ->
            state.isEnabled = true
            state.retryCount = 0
            state.currentBackoffMs = BleConstants.MIN_RECONNECT_DELAY_MS
            broadcastStateUpdate()

            if (!state.isConnected && state.status != ConnectionStatus.RECONNECTING) {
                performScan(listOf(mac))
            }
        }
    }

    private fun handleDisableDevice(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        Log.d(BleConstants.TAG, "handleDisableDevice: $mac")

        // Disable in Room using DeviceDao
        kotlinx.coroutines.runBlocking {
            val deviceDao = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getDeviceDao(applicationContext)
            deviceDao.disable(mac)
        }

        deviceStates[mac]?.let { state ->
            state.isEnabled = false
            disconnectDevice(mac)
        }

        // Auto-stop service if no enabled devices remain
        val hasEnabledDevices = deviceStates.values.any { it.isEnabled }
        if (!hasEnabledDevices) {
            Log.d(BleConstants.TAG, "No enabled devices, stopping service")
            stopSelf()
        }
    }

    private fun handleAddDevice(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        // DON'T use MAC as fallback name - let JS update it later with proper device name
        val name = intent.getStringExtra(BleConstants.EXTRA_DEVICE_NAME) ?: ""
        Log.d(BleConstants.TAG, "handleAddDevice: $mac, name='$name'")

        if (!deviceStates.containsKey(mac)) {
            val state = BleDeviceState().apply {
                this.id = mac
                this.name = name
                this.isEnabled = true
                this.isConnected = false
            }
            deviceStates[mac] = state
        }
    }

    private fun handleRemoveDevice(intent: Intent) {
        val mac = intent.getStringExtra(BleConstants.EXTRA_MAC) ?: return
        Log.d(BleConstants.TAG, "handleRemoveDevice: $mac")

        deviceStates.remove(mac)
        disconnectDevice(mac)

        if (deviceStates.isEmpty()) {
            Log.d(BleConstants.TAG, "No devices remaining, stopping service")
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
        Log.d(BleConstants.TAG, "=== handleStartScan CALLED ===")

        startForeground(BleConstants.NOTIFICATION_ID, createNotification())
        Log.d(BleConstants.TAG, "Foreground service started")

        serviceRunning = true

        Log.d(BleConstants.TAG, "Calling startMonitoring...")
        startMonitoring()
        Log.d(BleConstants.TAG, "startMonitoring completed")

        broadcastStateUpdate()
        Log.d(BleConstants.TAG, "=== handleStartScan COMPLETED ===")
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // BLE Scanning
    // ═════════════════════════════════════════════════════════════════════════════

    private fun startMonitoring() {
        Log.d(BleConstants.TAG, "=== startMonitoring called ===")
        Log.d(BleConstants.TAG, "Current deviceStates size: ${deviceStates.size}")
        deviceStates.forEach { (mac, state) ->
            Log.d(BleConstants.TAG, "  Device: $mac, isEnabled=${state.isEnabled}, isConnected=${state.isConnected}, status=${state.status}")
        }
        // Initial scan to find and connect devices
        // After that, Android autoConnect=true will handle reconnection automatically
        performScan(null)
        Log.d(BleConstants.TAG, "=== startMonitoring completed ===")
    }

    private fun stopMonitoring() {
        Log.d(BleConstants.TAG, "Stopping BLE monitoring")
        stopScan()
    }
    
    // NOTE: Periodic scan removed - Android autoConnect=true handles reconnection automatically
    // No need for manual periodic scan to avoid double connection issues

    @SuppressLint("MissingPermission")
    private fun performScan(targetDevices: List<String>?) {
        Log.d(BleConstants.TAG, "=== performScan called ===")
        Log.d(BleConstants.TAG, "  targetDevices: $targetDevices")

        if (isScanning.getAndSet(true)) {
            Log.d(BleConstants.TAG, "Already scanning, skipping")
            return
        }

        // Check BLUETOOTH_SCAN permission (required for Android 12+)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_SCAN)
                != PackageManager.PERMISSION_GRANTED) {
                Log.e(BleConstants.TAG, "BLUETOOTH_SCAN permission not granted!")
                isScanning.set(false)
                return
            }
        }

        val enabledDevices = if (targetDevices.isNullOrEmpty()) {
            deviceStates.values.filter { it.isEnabled && !it.isConnected }.map { it.id }
        } else {
            targetDevices.filter { deviceStates[it]?.isEnabled == true }
        }

        Log.d(BleConstants.TAG, "performScan - Will scan for ${enabledDevices.size} devices")

        val settings = BleScanSettings.createLowLatencySettings()

        val filters = when {
            enabledDevices.isNotEmpty() -> {
                // Normal mode: scan for known devices only (by MAC address)
                BleScanSettings.createFiltersForDevices(enabledDevices)
            }
            else -> {
                // Discovery mode (no target devices): filter by health service UUIDs
                BleScanSettings.createDiscoveryFilters()
            }
        }

        try {
            currentScanCallback = createScanCallback()
            if (filters.isNotEmpty()) {
                bleScanner?.startScan(filters, settings, currentScanCallback)
                val modeLabel = if (enabledDevices.isNotEmpty()) "specific devices" else "health devices (discovery)"
                Log.d(BleConstants.TAG, "Scanning for $modeLabel: ${filters.size} filters")
            } else {
                bleScanner?.startScan(null, settings, currentScanCallback)
                Log.d(BleConstants.TAG, "Scanning for ALL BLE devices (no filters)")
            }

            handler.postDelayed({
                Log.d(BleConstants.TAG, "Auto-stopping scan after timeout")
                stopScan()
            }, 10_000)

        } catch (e: Exception) {
            Log.e(BleConstants.TAG, "Scan failed", e)
            isScanning.set(false)
        }

        Log.d(BleConstants.TAG, "=== performScan completed ===")
    }

    @SuppressLint("MissingPermission")
    private fun stopScan() {
        currentScanCallback?.let { callback ->
            try {
                bleScanner?.stopScan(callback)
            } catch (e: Exception) {
                Log.e(BleConstants.TAG, "Error stopping scan", e)
            }
            currentScanCallback = null
        }
        isScanning.set(false)
    }

    @SuppressLint("MissingPermission")
    private fun createScanCallback(): ScanCallback {
        return object : ScanCallback() {
            private val foundTargetDevices = mutableSetOf<String>()

            override fun onScanResult(callbackType: Int, result: ScanResult) {
                val address = result.device.address
                val name = result.device.name ?: result.scanRecord?.deviceName ?: ""

                Log.d(BleConstants.TAG, "Found device: $address (${name.ifEmpty { "Unknown" }})")

                // Extract service UUIDs from scan record
                val serviceUuids = mutableListOf<String>()
                result.scanRecord?.serviceUuids?.forEach { uuid ->
                    serviceUuids.add(uuid.toString())
                }
                result.scanRecord?.serviceData?.keys?.forEach { uuid ->
                    if (!serviceUuids.contains(uuid.toString())) {
                        serviceUuids.add(uuid.toString())
                    }
                }

                // Emit scan result event
                val scanIntent = Intent(BleConstants.BROADCAST_SCAN_RESULT).apply {
                    putExtra("address", address)
                    putExtra("name", name)
                    putExtra("rssi", result.rssi)
                    putStringArrayListExtra("serviceUuids", ArrayList(serviceUuids))
                    setPackage(packageName)
                }
                sendBroadcast(scanIntent)

                // Only try to connect if this is a device we want
                val deviceState = deviceStates[address]
                if (deviceState != null && deviceState.isEnabled && !deviceState.isConnected) {
                    if (!foundTargetDevices.contains(address)) {
                        foundTargetDevices.add(address)
                        Log.d(BleConstants.TAG, "Target device found, initiating connection: $address")
                        startConnection(address)
                    }
                }
            }

            override fun onBatchScanResults(results: List<ScanResult>) {
                results.forEach { onScanResult(0, it) }
            }

            override fun onScanFailed(errorCode: Int) {
                Log.e(BleConstants.TAG, "Scan failed: $errorCode")
                isScanning.set(false)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // BLE Connection & State Machine
    // ═════════════════════════════════════════════════════════════════════════════

    @SuppressLint("MissingPermission")
    private fun startConnection(mac: String) {
        val device = deviceStates[mac] ?: run {
            Log.e(BleConstants.TAG, "Device not found in state map: $mac")
            return
        }

        Log.d(BleConstants.TAG, "=== START CONNECTION ===")
        Log.d(BleConstants.TAG, "MAC: $mac, Current status: ${device.status}")
        Log.d(BleConstants.TAG, "Is enabled: ${device.isEnabled}, Is already connected: ${device.isConnected}")
        Log.d(BleConstants.TAG, "========================")

        handler.removeCallbacksAndMessages("reconnect_$mac")

        device.status = ConnectionStatus.PENDING
        device.isInGracePeriod = false
        broadcastStateUpdate()

        val bluetoothDevice = try {
            bluetoothAdapter?.getRemoteDevice(mac)
        } catch (e: Exception) {
            Log.e(BleConstants.TAG, "Failed to get remote device", e)
            device.status = ConnectionStatus.ERROR
            device.lastErrorTime = System.currentTimeMillis()
            return
        }

        if (bluetoothDevice == null) {
            Log.e(BleConstants.TAG, "BluetoothDevice is null for: $mac")
            device.status = ConnectionStatus.ERROR
            device.lastErrorTime = System.currentTimeMillis()
            return
        }

        try {
            // Use autoConnect = true for automatic reconnection
            // Android will automatically reconnect when device comes back in range
            // No need for manual retry logic with exponential backoff
            val gatt = bluetoothDevice.connectGatt(
                this,
                true,  // autoConnect = true
                createGattCallback(mac),
                BluetoothDevice.TRANSPORT_LE
            )

            gattConnections[mac] = gatt
            Log.d(BleConstants.TAG, "connectGatt() called for $mac with autoConnect=true")

        } catch (e: Exception) {
            Log.e(BleConstants.TAG, "connectGatt() threw exception", e)
            device.status = ConnectionStatus.ERROR
            device.lastErrorTime = System.currentTimeMillis()
            // Android autoConnect will handle reconnection automatically
            Log.d(BleConstants.TAG, "Connection failed, Android autoConnect will retry")
        }
    }

    @SuppressLint("MissingPermission")
    private fun disconnectDevice(mac: String) {
        val device = deviceStates[mac] ?: return

        Log.d(BleConstants.TAG, "Disconnecting: $mac")

        // CRITICAL: Mark as DISCONNECTING to prevent auto-reconnect
        device.status = ConnectionStatus.DISCONNECTING
        broadcastStateUpdate()

        // Stop any ongoing scan to prevent immediate reconnect
        stopScan()

        gattConnections[mac]?.let { gatt ->
            try {
                gatt.disconnect()
            } catch (e: Exception) {
                Log.e(BleConstants.TAG, "Error calling gatt.disconnect()", e)
            }
        }

        // Close GATT in a separate delayed block to ensure disconnect completes first
        handler.postDelayed({
            gattConnections[mac]?.let { gatt ->
                try {
                    gatt.close()
                } catch (e: Exception) {
                    Log.e(BleConstants.TAG, "Error calling gatt.close()", e)
                }
            }
            gattConnections.remove(mac)
        }, 100) // Small delay to ensure gatt.disconnect() completes before close

        device.isConnected = false
        // Keep DISCONNECTING status until GATT close completes
        handler.postDelayed({
            device.status = ConnectionStatus.DISCONNECTED
            device.retryCount = 0
            device.currentBackoffMs = BleConstants.MIN_RECONNECT_DELAY_MS
            broadcastStateUpdate()
        }, 200) // Delay to ensure both disconnect and close complete
    }

    @SuppressLint("MissingPermission")
    private fun createGattCallback(mac: String): BluetoothGattCallback {
        return object : BluetoothGattCallback() {

            override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
                val device = deviceStates[mac]

                when (newState) {
                    BluetoothProfile.STATE_CONNECTED -> {
                        Log.d(BleConstants.TAG, "GATT Connected: $mac")

                        device?.status = ConnectionStatus.STABILIZING
                        device?.isConnected = true
                        device?.connectedAt = System.currentTimeMillis()
                        device?.lastSeen = System.currentTimeMillis()

                        broadcastStateUpdate()
                        gatt.discoverServices()
                    }

                    BluetoothProfile.STATE_DISCONNECTED -> {
                        Log.w(BleConstants.TAG, "GATT Disconnected: $mac, status=$status")
                        handleDisconnection(mac, status)
                    }
                }
            }

            override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
                val device = deviceStates[mac]

                if (status == BluetoothGatt.GATT_SUCCESS) {
                    Log.d(BleConstants.TAG, "Services discovered for: $mac, count: ${gatt.services.size}")

                    device?.status = ConnectionStatus.STABILIZING
                    subscribeToHealthServices(gatt)

                    handler.postDelayed({
                        stabilizeDevice(mac)
                    }, BleConstants.STABILIZATION_TIME_MS)

                } else {
                    Log.e(BleConstants.TAG, "Service discovery failed for: $mac, status: $status")

                    device?.status = ConnectionStatus.ERROR
                    device?.lastErrorTime = System.currentTimeMillis()

                    // Android autoConnect will handle reconnection automatically
                    Log.d(BleConstants.TAG, "Service discovery failed, Android autoConnect will retry")
                }
            }

            @Suppress("DEPRECATION")
            override fun onCharacteristicChanged(
                gatt: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic
            ) {
                handleCharacteristicUpdate(mac, characteristic.uuid, characteristic.value)
            }

            @Suppress("DEPRECATION")
            override fun onCharacteristicRead(
                gatt: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic,
                status: Int
            ) {
                if (status == BluetoothGatt.GATT_SUCCESS) {
                    handleCharacteristicUpdate(mac, characteristic.uuid, characteristic.value)
                }
            }

            override fun onDescriptorWrite(
                gatt: BluetoothGatt,
                descriptor: BluetoothGattDescriptor,
                status: Int
            ) {
                if (status == BluetoothGatt.GATT_SUCCESS) {
                    Log.d(BleConstants.TAG, "Descriptor write success for notification enable")
                } else {
                    Log.w(BleConstants.TAG, "Descriptor write failed, status: $status")
                }
            }
        }
    }

    private fun stabilizeDevice(mac: String) {
        val device = deviceStates[mac] ?: return

        if (device.status == ConnectionStatus.STABILIZING && device.isConnected) {
            // Dynamic: check if ANY metric has data
            val hasData = device.lastMetrics.values.any { it > 0 }

            if (hasData) {
                Log.d(BleConstants.TAG, "Device stabilized with data: $mac, metrics=${device.lastMetrics}")
                device.status = ConnectionStatus.STABLE
                device.stabilizedAt = System.currentTimeMillis()
                device.retryCount = 0
                device.currentBackoffMs = BleConstants.MIN_RECONNECT_DELAY_MS
            } else {
                // Try refreshing services and characteristics using Registry
                gattConnections[mac]?.let { gatt ->
                    @SuppressLint("MissingPermission")
                    gatt.services.forEach { service ->
                        service.characteristics.forEach { char ->
                            val parser = BleCharacteristicRegistry.getParser(char.uuid)
                            if (parser != null) {
                                // Use registry-based subscription
                                subscribeCharacteristic(gatt, char, parser.subscriptionType)
                            } else if (char.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0) {
                                // Fallback for unregistered characteristics
                                gatt.setCharacteristicNotification(char, true)
                                writeCccdDescriptor(gatt, char, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
                            }
                            if (char.properties and BluetoothGattCharacteristic.PROPERTY_READ != 0) {
                                gatt.readCharacteristic(char)
                            }
                        }
                    }
                }

                device.status = ConnectionStatus.STABILIZING
                handler.postDelayed({
                    stabilizeDeviceExtended(mac)
                }, BleConstants.STABILIZATION_TIME_MS)
                return
            }

            // Register device in Room using DeviceDao
            kotlinx.coroutines.runBlocking {
                val deviceDao = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getDeviceDao(applicationContext)
                val existingDevice = deviceDao.getByDeviceId(mac)
                if (existingDevice == null) {
                    val newDevice = com.sangquangnqs.BoracleApp.database.entity.DeviceEntity(
                        deviceId = mac,
                        deviceType = "BLE_UNKNOWN",
                        name = device.name,
                        mode = "BLE"
                    )
                    deviceDao.insert(newDevice)
                }
            }
            broadcastStateUpdate()
        }
    }

    private fun stabilizeDeviceExtended(mac: String) {
        val device = deviceStates[mac] ?: return

        if (device.status == ConnectionStatus.STABILIZING && device.isConnected) {
            // Dynamic: check if ANY metric has data
            val hasData = device.lastMetrics.values.any { it > 0 }

            if (hasData) {
                Log.d(BleConstants.TAG, "Device stabilized after extended wait: $mac")
                device.status = ConnectionStatus.STABLE
            } else {
                Log.w(BleConstants.TAG, "Device connected but no data after extended wait: $mac")
                device.status = ConnectionStatus.STABLE
            }

            device.stabilizedAt = System.currentTimeMillis()
            device.retryCount = 0
            device.currentBackoffMs = BleConstants.MIN_RECONNECT_DELAY_MS

            // Register device in Room using DeviceDao
            kotlinx.coroutines.runBlocking {
                val deviceDao = com.sangquangnqs.BoracleApp.database.BoracleDatabase.getDeviceDao(applicationContext)
                val existingDevice = deviceDao.getByDeviceId(mac)
                if (existingDevice == null) {
                    // Don't save empty name - use "Unknown Device" placeholder
                    // JS will update this later via registerDevice
                    val deviceName = if (device.name.isNotEmpty()) device.name else "Unknown Device"
                    val newDevice = com.sangquangnqs.BoracleApp.database.entity.DeviceEntity(
                        deviceId = mac,
                        deviceType = "BLE_UNKNOWN",
                        name = deviceName,
                        mode = "BLE"
                    )
                    deviceDao.insert(newDevice)
                }
            }
            broadcastStateUpdate()
        }
    }

    private fun handleDisconnection(mac: String, status: Int) {
        val device = deviceStates[mac] ?: return

        // If device was manually disconnected, don't trigger auto-reconnect
        if (device.status == ConnectionStatus.DISCONNECTING) {
            Log.d(BleConstants.TAG, "Device $mac was manually disconnected, skipping auto-reconnect")
            device.status = ConnectionStatus.DISCONNECTED
            device.isConnected = false
            gattConnections.remove(mac)
            broadcastStateUpdate()
            return
        }

        gattConnections.remove(mac)
        device.isConnected = false
        device.lastDisconnectTime = System.currentTimeMillis()

        // NOTE: Android autoConnect=true handles reconnection automatically
        // No manual scheduleReconnect needed
        // Just update status to show device is trying to reconnect
        if (device.isEnabled) {
            Log.d(BleConstants.TAG, "Device $mac disconnected, Android autoConnect will handle reconnection")
            device.status = ConnectionStatus.RECONNECTING
        } else {
            Log.d(BleConstants.TAG, "Device $mac is disabled, staying disconnected")
            device.status = ConnectionStatus.DISCONNECTED
        }
        
        broadcastStateUpdate()
    }
    
    // NOTE: scheduleReconnect removed - Android autoConnect=true handles reconnection automatically
    // Manual reconnection caused double connection issues

    // ═════════════════════════════════════════════════════════════════════════════
    // Health Data Subscription
    // ═════════════════════════════════════════════════════════════════════════════

    @SuppressLint("MissingPermission")
    private fun subscribeToHealthServices(gatt: BluetoothGatt) {
        Log.d(BleConstants.TAG, "Available services on device:")
        gatt.services.forEach { service ->
            Log.d(BleConstants.TAG, "  Service: ${service.uuid}")
            service.characteristics.forEach { char ->
                Log.d(BleConstants.TAG, "    Characteristic: ${char.uuid}, props: ${char.properties}")
            }
        }

        var subscribed = false
        gatt.services.forEach { service ->
            // Special handling for Heart Rate Service - needs Control Point write
            if (service.uuid == BleConstants.HEART_RATE_SERVICE) {
                // Write Heart Rate Control Point first
                service.getCharacteristic(BleConstants.HEART_RATE_CONTROL_POINT)?.let { char ->
                    if (char.properties and BluetoothGattCharacteristic.PROPERTY_WRITE != 0 ||
                        char.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE != 0) {
                        Log.d(BleConstants.TAG, "Writing Heart Rate Control Point")
                        val value = byteArrayOf(0x01)
                        gatt.writeCharacteristic(char, value, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT)
                    }
                }
            }

            // Process all characteristics using Registry
            service.characteristics.forEach { char ->
                val parser = BleCharacteristicRegistry.getParser(char.uuid)
                if (parser != null) {
                    Log.d(BleConstants.TAG, "Found registered characteristic: ${char.uuid} (${parser.primaryMetricType})")
                    subscribeCharacteristic(gatt, char, parser.subscriptionType)
                    subscribed = true
                }
            }
        }

        if (!subscribed) {
            Log.w(BleConstants.TAG, "No standard health services found. Device may use proprietary protocol.")
        }
    }

    @SuppressLint("MissingPermission")
    private fun subscribeCharacteristic(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic,
        subscriptionType: SubscriptionType
    ) {
        when (subscriptionType) {
            SubscriptionType.NOTIFY -> {
                gatt.setCharacteristicNotification(characteristic, true)
                writeCccdDescriptor(gatt, characteristic, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
                Log.d(BleConstants.TAG, "Enabled NOTIFY for ${characteristic.uuid}")
            }
            SubscriptionType.INDICATE -> {
                gatt.setCharacteristicNotification(characteristic, true)
                // CRITICAL: Use ENABLE_INDICATION_VALUE for characteristics requiring acknowledgment
                writeCccdDescriptor(gatt, characteristic, BluetoothGattDescriptor.ENABLE_INDICATION_VALUE)
                Log.d(BleConstants.TAG, "Enabled INDICATE for ${characteristic.uuid}")
            }
            SubscriptionType.READ -> {
                gatt.readCharacteristic(characteristic)
                Log.d(BleConstants.TAG, "Requested READ for ${characteristic.uuid}")
            }
            SubscriptionType.READ_NOTIFY -> {
                // Read initial value immediately
                gatt.readCharacteristic(characteristic)
                // Then enable notifications for future updates
                gatt.setCharacteristicNotification(characteristic, true)
                writeCccdDescriptor(gatt, characteristic, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
                Log.d(BleConstants.TAG, "Enabled READ_NOTIFY for ${characteristic.uuid}")
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun writeCccdDescriptor(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic,
        enableValue: ByteArray
    ) {
        val descriptor = characteristic.getDescriptor(BleConstants.CLIENT_CHARACTERISTIC_CONFIG)
        if (descriptor != null) {
            descriptor.value = enableValue
            gatt.writeDescriptor(descriptor)
        } else {
            Log.e(BleConstants.TAG, "CCCD Descriptor not found for: ${characteristic.uuid}")
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Data Processing
    // ═════════════════════════════════════════════════════════════════════════════

    private fun handleCharacteristicUpdate(mac: String, uuid: UUID, value: ByteArray) {
        val device = deviceStates[mac] ?: return

        device.lastSeen = System.currentTimeMillis()
        val now = System.currentTimeMillis()

        // Parse using dynamic registry
        val metrics = BleCharacteristicRegistry.parse(uuid, value)

        if (metrics.isNotEmpty()) {
            for (metric in metrics) {
                Log.v(BleConstants.TAG, "Parsed ${metric.type}: ${metric.value}${metric.unit} from $mac")

                // Dynamic: update metric in map (works for ANY metric type)
                device.updateMetric(metric.type, metric.value)

                // Send to BleDataRouter (Y-Split: Live UI + DB persistence)
                BleDataRouter.processObservation(
                    deviceId = mac,
                    metricKey = metric.type,
                    value = metric.value.toDouble(),
                    unit = metric.unit,
                    timestamp = now
                )
            }

            if (now - device.lastBroadcastTime >= BleConstants.STATE_BROADCAST_THROTTLE_MS) {
                device.lastBroadcastTime = now
                broadcastStateUpdate()
            }
        } else {
            Log.v(BleConstants.TAG, "Unknown characteristic: $uuid from $mac (${value.size} bytes): ${value.joinToString { "%02X".format(it) }}")
            discoverUnknownCharacteristic(mac, uuid)
        }
    }

    @SuppressLint("MissingPermission")
    private fun discoverUnknownCharacteristic(mac: String, unknownUuid: UUID) {
        val gatt = gattConnections[mac] ?: return

        gatt.services.forEach { service ->
            service.characteristics.forEach { char ->
                if (char.uuid == unknownUuid) {
                    Log.d(BleConstants.TAG, "Discovered unknown characteristic: ${char.uuid}")
                    Log.d(BleConstants.TAG, "  Properties: ${char.properties}")
                    suggestParser(char)
                }
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun suggestParser(char: BluetoothGattCharacteristic) {
        val serviceUuid = char.service?.uuid?.toString() ?: "unknown"
        val charUuid = char.uuid.toString()

        val suggestions = mutableListOf<String>()

        when {
            serviceUuid.contains("180d") -> suggestions.add("Try HEART_RATE_MEASUREMENT parser")
            serviceUuid.contains("180f") -> suggestions.add("Try BATTERY_LEVEL parser")
            serviceUuid.contains("1822") -> suggestions.add("Try SPO2_MEASUREMENT parser")
        }

        when {
            charUuid.contains("2a37") -> suggestions.add("Probably HEART_RATE_MEASUREMENT")
            charUuid.contains("2a19") -> suggestions.add("Probably BATTERY_LEVEL")
            charUuid.contains("2a5f") -> suggestions.add("Probably SPO2_MEASUREMENT")
        }

        suggestions.forEach { Log.i(BleConstants.TAG, "  Suggestion: $it") }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Notifications
    // ═════════════════════════════════════════════════════════════════════════════

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                BleConstants.CHANNEL_ID,
                "BLE Health Monitoring",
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

        val stableCount = deviceStates.values.count { it.status == ConnectionStatus.STABLE }
        val connectingCount = deviceStates.values.count {
            it.status == ConnectionStatus.PENDING ||
            it.status == ConnectionStatus.STABILIZING ||
            it.status == ConnectionStatus.RECONNECTING
        }
        val enabledCount = deviceStates.values.count { it.isEnabled }

        val contentText = when {
            stableCount > 0 -> "Monitoring $stableCount device${if (stableCount > 1) "s" else ""}"
            connectingCount > 0 -> "Connecting to $connectingCount device${if (connectingCount > 1) "s" else ""}..."
            isScanning.get() && (enabledCount > 0 || stableCount > 0 || connectingCount > 0) -> "Scanning for BLE devices..."
            enabledCount > 0 -> "Scanning for $enabledCount device${if (enabledCount > 1) "s" else ""}..."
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

    private fun updateNotification() {
        val notificationManager = getSystemService(NotificationManager::class.java)
        notificationManager.notify(BleConstants.NOTIFICATION_ID, createNotification())
    }
}
