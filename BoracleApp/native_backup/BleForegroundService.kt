package com.sangquangnqs.BoracleApp

import android.Manifest
import android.annotation.SuppressLint
import android.app.*
import android.bluetooth.*
import android.bluetooth.le.*
import android.content.*
import android.content.pm.PackageManager
import android.database.sqlite.SQLiteOpenHelper
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteStatement
import android.os.*
import android.util.Log
import androidx.core.content.ContextCompat
import java.util.*
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/**
 * BleForegroundService - Native BLE Foreground Service
 * 
 * Kiến trúc Native-First: Native nắm quyền điều hành dữ liệu.
 * SQLite là "Single Source of Truth". React Native chỉ lo giao diện.
 */
class BleForegroundService : Service() {

    companion object {
        const val TAG = "BleForegroundService"
        const val CHANNEL_ID = "ble_foreground_channel"
        const val NOTIFICATION_ID = 1001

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
        const val ACTION_UPDATE_DEVICES = "com.sangquangnqs.action.UPDATE_DEVICES"
        const val ACTION_BLE_DATA = "com.sangquangnqs.action.BLE_DATA_RECEIVED"

        // Intent Extras
        const val EXTRA_MAC = "mac_address"
        const val EXTRA_DEVICE_NAME = "device_name"
        const val EXTRA_DEVICE_IDS = "device_ids"
        const val EXTRA_DEVICE_NAMES = "device_names"

        // BLE UUIDs
        val HEART_RATE_SERVICE: UUID = UUID.fromString("0000180d-0000-1000-8000-00805f9b34fb")
        val HEART_RATE_MEASUREMENT: UUID = UUID.fromString("00002a37-0000-1000-8000-00805f9b34fb")
        val BATTERY_SERVICE: UUID = UUID.fromString("0000180f-0000-1000-8000-00805f9b34fb")
        val BATTERY_LEVEL: UUID = UUID.fromString("00002a19-0000-1000-8000-00805f9b34fb")
        val SPO2_SERVICE: UUID = UUID.fromString("00001822-0000-1000-8000-00805f9b34fb")
        val SPO2_MEASUREMENT: UUID = UUID.fromString("00002a5f-0000-1000-8000-00805f9b34fb")
        val CLIENT_CHARACTERISTIC_CONFIG: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

        // Timing Constants
        const val STABILIZATION_TIME_MS = 5000L
        const val FLAPPING_GRACE_PERIOD_MS = 3000L
        const val MIN_RECONNECT_DELAY_MS = 1000L
        const val MAX_RECONNECT_DELAY_MS = 30000L
        const val MAX_RETRY_ATTEMPTS = 5
        const val SCAN_PERIOD_MS = 30000L

        // Singleton instance
        @Volatile
        private var instance: BleForegroundService? = null

        fun getInstance(): BleForegroundService? = instance

        // Database name
        const val DATABASE_NAME = "boracle.db"
        const val TABLE_BLE_READINGS = "ble_readings"
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Connection Status Enum
    // ═════════════════════════════════════════════════════════════════════════════
    
    enum class ConnectionStatus {
        PENDING,
        STABILIZING,
        STABLE,
        DISCONNECTING,
        DISCONNECTED,
        RECONNECTING,
        ERROR
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Device State Class
    // ═════════════════════════════════════════════════════════════════════════════
    
    class BleDeviceState {
        var id: String = ""
        var name: String = ""
        var isEnabled: Boolean = true
        var status: ConnectionStatus = ConnectionStatus.DISCONNECTED
        var isConnected: Boolean = false
        var lastHeartRate: Int = 0
        var lastBattery: Int = 0
        var lastSpo2: Int = 0
        var lastSeen: Long = 0
        var connectedAt: Long = 0
        var stabilizedAt: Long = 0
        var retryCount: Int = 0
        var lastErrorTime: Long = 0
        var lastDisconnectTime: Long = 0
        var reconnectAttempts: Int = 0
        var currentBackoffMs: Long = MIN_RECONNECT_DELAY_MS
        var isInGracePeriod: Boolean = false
        var gracePeriodEndTime: Long = 0
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Thread-Safe SQLite Helper
    // ═════════════════════════════════════════════════════════════════════════════
    
    inner class BleDatabaseHelper(context: Context) : SQLiteOpenHelper(context, DATABASE_NAME, null, 1) {
        
        private val dbLock = ReentrantLock()
        
        override fun onCreate(db: SQLiteDatabase) {
            // payloads table (shared with JS SyncManager)
            db.execSQL("""
                CREATE TABLE IF NOT EXISTS payloads (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    device_id TEXT NOT NULL,
                    device_name TEXT,
                    metric_type TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    unit TEXT,
                    timestamp INTEGER NOT NULL,
                    created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
                    user_id TEXT,
                    synced_at INTEGER,
                    deleted_at INTEGER,
                    retry_count INTEGER NOT NULL DEFAULT 0,
                    quarantined_at INTEGER,
                    quarantine_reason TEXT,
                    last_error_code TEXT,
                    last_error_message TEXT
                )
            """.trimIndent())

            db.execSQL("""
                CREATE INDEX IF NOT EXISTS idx_synced ON payloads(synced_at)
            """.trimIndent())

            db.execSQL("""
                CREATE INDEX IF NOT EXISTS idx_timestamp ON payloads(timestamp)
            """.trimIndent())

            db.execSQL("""
                CREATE INDEX IF NOT EXISTS idx_device ON payloads(device_id)
            """.trimIndent())

            db.execSQL("""
                CREATE INDEX IF NOT EXISTS idx_quarantined ON payloads(quarantined_at)
            """.trimIndent())

            db.execSQL("""
                CREATE TABLE IF NOT EXISTS $TABLE_BLE_READINGS (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    device_id TEXT NOT NULL,
                    type TEXT NOT NULL,
                    value REAL NOT NULL,
                    timestamp INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    synced INTEGER DEFAULT 0
                )
            """.trimIndent())
            
            db.execSQL("""
                CREATE INDEX IF NOT EXISTS idx_ble_readings_device_sync 
                ON $TABLE_BLE_READINGS(device_id, synced)
            """.trimIndent())
            
            db.execSQL("""
                CREATE TABLE IF NOT EXISTS ble_devices (
                    mac_address TEXT PRIMARY KEY,
                    name TEXT,
                    enabled INTEGER DEFAULT 1,
                    last_connected INTEGER,
                    last_seen INTEGER,
                    total_readings INTEGER DEFAULT 0
                )
            """.trimIndent())
        }
        
        override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {}
        
        /**
         * Insert health data into payloads table (shared with JS SyncManager).
         * Uses UUID for idempotency and stores full payload_json.
         */
        fun insertHealthData(deviceId: String, type: String, value: Double): Long {
            return dbLock.withLock {
                val db = writableDatabase
                val timestamp = System.currentTimeMillis()
                val deviceName = getDeviceName(deviceId) ?: deviceId
                val unit = getUnitForType(type)
                val metricType = normalizeMetricType(type)

                // Build payload JSON similar to JS layer
                val payloadJson = """
                    {
                        "metric_type": "$metricType",
                        "value": $value,
                        "unit": "$unit",
                        "timestamp": $timestamp,
                        "device_id": "$deviceId",
                        "device_name": "$deviceName",
                        "source": "BLE",
                        "dataQuality": "MEDIUM"
                    }
                """.trimIndent()

                val sql = """
                    INSERT INTO payloads (device_id, device_name, metric_type, payload_json, unit, timestamp, user_id)
                    VALUES (?, ?, ?, ?, ?, ?, NULL)
                """.trimIndent()

                val stmt: SQLiteStatement = db.compileStatement(sql)
                try {
                    stmt.bindString(1, deviceId)
                    stmt.bindString(2, deviceName)
                    stmt.bindString(3, metricType)
                    stmt.bindString(4, payloadJson)
                    stmt.bindString(5, unit)
                    stmt.bindLong(6, timestamp)
                    val result = stmt.executeInsert()
                    updateDeviceStats(deviceId)
                    Log.v(TAG, "Inserted into payloads: $metricType=$value from $deviceId")
                    result
                } finally {
                    stmt.close()
                }
            }
        }

        private fun getUnitForType(type: String): String {
            return when (type.lowercase()) {
                "heart_rate", "heartrate" -> "bpm"
                "spo2", "spO2" -> "%"
                "temperature", "body_temperature" -> "Celsius"
                "blood_pressure", "bloodpressure" -> "mmHg"
                "step_count", "steps" -> "steps"
                "blood_glucose", "glucose" -> "mg/dL"
                else -> ""
            }
        }

        private fun normalizeMetricType(type: String): String {
            return when (type.lowercase()) {
                "heartrate" -> "HEART_RATE"
                "spo2", "spo2" -> "SPO2"
                "temperature", "body_temperature" -> "TEMPERATURE"
                "bloodpressure", "blood_pressure" -> "BLOOD_PRESSURE"
                "stepcount", "step_count", "steps" -> "STEP_COUNT"
                else -> type.uppercase()
            }
        }

        private fun getDeviceName(macAddress: String): String? {
            val db = readableDatabase
            val cursor = db.rawQuery(
                "SELECT name FROM ble_devices WHERE mac_address = ?",
                arrayOf(macAddress)
            )
            return try {
                if (cursor.moveToFirst()) cursor.getString(0) else null
            } finally {
                cursor.close()
            }
        }
        
        fun registerDevice(macAddress: String, name: String): Boolean {
            return dbLock.withLock {
                val db = writableDatabase
                val sql = "INSERT OR REPLACE INTO ble_devices (mac_address, name, last_connected, enabled) VALUES (?, ?, ?, 1)"
                val stmt: SQLiteStatement = db.compileStatement(sql)
                try {
                    stmt.bindString(1, macAddress)
                    stmt.bindString(2, name)
                    stmt.bindLong(3, System.currentTimeMillis())
                    stmt.executeInsert()
                    true
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to register device", e)
                    false
                } finally {
                    stmt.close()
                }
            }
        }
        
        private fun updateDeviceStats(deviceId: String) {
            val db = writableDatabase
            val sql = "UPDATE ble_devices SET last_seen = ?, total_readings = total_readings + 1 WHERE mac_address = ?"
            val stmt: SQLiteStatement = db.compileStatement(sql)
            try {
                stmt.bindLong(1, System.currentTimeMillis())
                stmt.bindString(2, deviceId)
                stmt.execute()
            } finally {
                stmt.close()
            }
        }

        fun getRegisteredDevices(): List<BleDeviceInfo> {
            return dbLock.withLock {
                val db = readableDatabase
                val devices = mutableListOf<BleDeviceInfo>()
                val cursor = db.rawQuery(
                    "SELECT mac_address, name, enabled FROM ble_devices WHERE enabled = 1",
                    null
                )
                try {
                    while (cursor.moveToNext()) {
                        devices.add(BleDeviceInfo(
                            id = cursor.getString(0),
                            name = cursor.getString(1) ?: "",
                            isEnabled = cursor.getInt(2) == 1
                        ))
                    }
                } finally {
                    cursor.close()
                }
                devices
            }
        }

        fun disableDevice(macAddress: String) {
            dbLock.withLock {
                val db = writableDatabase
                db.execSQL("UPDATE ble_devices SET enabled = 0 WHERE mac_address = ?", arrayOf(macAddress))
                Log.d(TAG, "Disabled device in SQLite: $macAddress")
            }
        }
    }

    data class BleDeviceInfo(val id: String, val name: String, val isEnabled: Boolean)

    // ═════════════════════════════════════════════════════════════════════════════
    // Properties
    // ═════════════════════════════════════════════════════════════════════════════
    
    private var bluetoothAdapter: BluetoothAdapter? = null
    private var bleScanner: BluetoothLeScanner? = null
    
    private val handler = Handler(Looper.getMainLooper())
    private var periodicScanRunnable: Runnable? = null
    
    private val deviceStates = ConcurrentHashMap<String, BleDeviceState>()
    private val gattConnections = ConcurrentHashMap<String, BluetoothGatt>()
    
    private lateinit var dbHelper: BleDatabaseHelper
    
    private val isScanning = AtomicBoolean(false)
    private var currentScanCallback: ScanCallback? = null
    
    @Volatile
    private var serviceRunning = false

    // ═════════════════════════════════════════════════════════════════════════════
    // Lifecycle
    // ═════════════════════════════════════════════════════════════════════════════

    override fun onCreate() {
        super.onCreate()
        Log.d(TAG, "BleForegroundService onCreate")
        instance = this

        createNotificationChannel()
        initBluetooth()
        dbHelper = BleDatabaseHelper(applicationContext)

        // Load registered devices from SQLite and auto-start monitoring
        val registeredDevices = dbHelper.getRegisteredDevices()
        if (registeredDevices.isNotEmpty()) {
            Log.d(TAG, "Auto-restoring ${registeredDevices.size} devices from SQLite")
            registeredDevices.forEach { device ->
                if (!deviceStates.containsKey(device.id)) {
                    val state = BleDeviceState().apply {
                        this.id = device.id
                        this.name = device.name
                        this.isEnabled = device.isEnabled
                    }
                    deviceStates[device.id] = state
                }
            }
            startForeground(NOTIFICATION_ID, createNotification())
            startMonitoring()
            serviceRunning = true
            broadcastStateUpdate()
        }
    }

    private fun initBluetooth() {
        val bluetoothManager = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        bluetoothAdapter = bluetoothManager?.adapter
        bleScanner = bluetoothAdapter?.bluetoothLeScanner
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.d(TAG, "onStartCommand: ${intent?.action}")

        when (intent?.action) {
            ACTION_START -> handleStart(intent)
            ACTION_STOP -> handleStop()
            ACTION_CONNECT -> handleConnect(intent)
            ACTION_DISCONNECT -> handleDisconnect(intent)
            ACTION_SCAN -> handleScan(intent)
            ACTION_STOP_SCAN -> handleStopScan()
            ACTION_ENABLE_DEVICE -> handleEnableDevice(intent)
            ACTION_DISABLE_DEVICE -> handleDisableDevice(intent)
            ACTION_ADD_DEVICE -> handleAddDevice(intent)
            ACTION_REMOVE_DEVICE -> handleRemoveDevice(intent)
            ACTION_GET_STATUS -> handleGetStatus()
            ACTION_UPDATE_DEVICES -> handleUpdateDevices(intent)
        }

        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = Binder()

    inner class Binder : android.os.Binder() {
        fun getService(): BleForegroundService = this@BleForegroundService
    }

    override fun onDestroy() {
        Log.d(TAG, "BleForegroundService onDestroy")
        
        stopMonitoring()
        
        gattConnections.values.forEach { gatt ->
            try {
                gatt.disconnect()
                gatt.close()
            } catch (e: Exception) {
                Log.e(TAG, "Error closing GATT", e)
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
        Log.d(TAG, "handleStart called")
        val ids = intent.getStringArrayListExtra(EXTRA_DEVICE_IDS) ?: arrayListOf()
        val names = intent.getStringArrayListExtra(EXTRA_DEVICE_NAMES) ?: arrayListOf()

        ids.forEachIndexed { index, id ->
            val state = BleDeviceState().apply {
                this.id = id
                this.name = names.getOrElse(index) { "" }
            }
            deviceStates[id] = state
            dbHelper.registerDevice(id, names.getOrElse(index) { "" })
        }

        startForeground(NOTIFICATION_ID, createNotification())
        startMonitoring()
        serviceRunning = true
        broadcastStateUpdate()
    }

    private fun handleStop() {
        Log.d(TAG, "Stopping service")
        
        stopMonitoring()
        
        gattConnections.values.forEach { gatt ->
            try {
                gatt.disconnect()
                gatt.close()
            } catch (e: Exception) {
                Log.e(TAG, "Error closing GATT", e)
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
        val mac = intent.getStringExtra(EXTRA_MAC) ?: return
        val name = intent.getStringExtra(EXTRA_DEVICE_NAME) ?: ""
        
        Log.d(TAG, "handleConnect: $mac")
        
        if (!deviceStates.containsKey(mac)) {
            val state = BleDeviceState().apply {
                this.id = mac
                this.name = name
                this.isEnabled = true // FIX: Enable device when connecting
            }
            deviceStates[mac] = state
        } else {
            deviceStates[mac]?.let {
                it.name = name
                it.isEnabled = true // FIX: Re-enable if already exists
            }
        }
        
        startConnection(mac)
    }

    private fun handleDisconnect(intent: Intent) {
        val mac = intent.getStringExtra(EXTRA_MAC) ?: return
        Log.d(TAG, "handleDisconnect: $mac")
        disconnectDevice(mac)
    }

    private fun handleScan(intent: Intent) {
        Log.d(TAG, "handleScan called")
        performScan(null)
    }

    private fun handleStopScan() {
        stopScan()
    }

    private fun handleEnableDevice(intent: Intent) {
        val mac = intent.getStringExtra(EXTRA_MAC) ?: return
        Log.d(TAG, "handleEnableDevice: $mac")
        
        deviceStates[mac]?.let { state ->
            state.isEnabled = true
            state.retryCount = 0
            state.currentBackoffMs = MIN_RECONNECT_DELAY_MS
            broadcastStateUpdate()
            
            if (!state.isConnected && state.status != ConnectionStatus.RECONNECTING) {
                performScan(listOf(mac))
            }
        }
    }

    private fun handleDisableDevice(intent: Intent) {
        val mac = intent.getStringExtra(EXTRA_MAC) ?: return
        Log.d(TAG, "handleDisableDevice: $mac")

        // CRITICAL: Always update SQLite FIRST, even if device is already removed from memory
        // This ensures device won't auto-reconnect on app restart
        dbHelper.disableDevice(mac)

        deviceStates[mac]?.let { state ->
            state.isEnabled = false
            disconnectDevice(mac)
        }

        // Auto-stop service if no enabled devices remain
        val hasEnabledDevices = deviceStates.values.any { it.isEnabled }
        if (!hasEnabledDevices) {
            Log.d(TAG, "No enabled devices, stopping service")
            stopSelf()
        }
    }

    private fun handleAddDevice(intent: Intent) {
        val mac = intent.getStringExtra(EXTRA_MAC) ?: return
        val name = intent.getStringExtra(EXTRA_DEVICE_NAME) ?: mac
        Log.d(TAG, "handleAddDevice: $mac, $name")

        // Add device to monitoring list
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
        val mac = intent.getStringExtra(EXTRA_MAC) ?: return
        Log.d(TAG, "handleRemoveDevice: $mac")

        deviceStates.remove(mac)
        disconnectDevice(mac)

        // Auto-stop service if no devices remain
        if (deviceStates.isEmpty()) {
            Log.d(TAG, "No devices remaining, stopping service")
            stopSelf()
        }
    }

    private fun handleGetStatus() {
        broadcastStateUpdate()
    }

    private fun handleUpdateDevices(intent: Intent) {
        val ids = intent.getStringArrayListExtra(EXTRA_DEVICE_IDS) ?: arrayListOf()
        val names = intent.getStringArrayListExtra(EXTRA_DEVICE_NAMES) ?: arrayListOf()

        deviceStates.clear()
        ids.forEachIndexed { index, id ->
            val state = BleDeviceState().apply {
                this.id = id
                this.name = names.getOrElse(index) { "" }
            }
            deviceStates[id] = state
        }
        broadcastStateUpdate()
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // BLE Scanning
    // ═════════════════════════════════════════════════════════════════════════════

    private fun startMonitoring() {
        Log.d(TAG, "Starting BLE monitoring")
        startPeriodicScan()
        performScan(null)
    }

    private fun stopMonitoring() {
        Log.d(TAG, "Stopping BLE monitoring")
        
        periodicScanRunnable?.let { handler.removeCallbacks(it) }
        periodicScanRunnable = null
        
        stopScan()
    }

    private fun startPeriodicScan() {
        periodicScanRunnable = object : Runnable {
            override fun run() {
                val enabledDevices = deviceStates.values
                    .filter { it.isEnabled && !it.isConnected && it.status != ConnectionStatus.RECONNECTING }
                    .map { it.id }
                    .toList()
                
                if (enabledDevices.isNotEmpty()) {
                    performScan(enabledDevices)
                }
                handler.postDelayed(this, SCAN_PERIOD_MS)
            }
        }
        handler.post(periodicScanRunnable!!)
    }

    @SuppressLint("MissingPermission")
    private fun performScan(targetDevices: List<String>?) {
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
        
        Log.d(TAG, "performScan called with targetDevices: $targetDevices")
        Log.d(TAG, "bleScanner is null: ${bleScanner == null}")
        Log.d(TAG, "bluetoothAdapter is null: ${bluetoothAdapter == null}")
        
        val enabledDevices = if (targetDevices.isNullOrEmpty()) {
            val all = deviceStates.values.filter { it.isEnabled && !it.isConnected }.map { it.id }
            Log.d(TAG, "No targetDevices, filtered enabled devices: $all")
            all
        } else {
            val filtered = targetDevices.filter { deviceStates[it]?.isEnabled == true }
            Log.d(TAG, "Filtered targetDevices: $filtered")
            filtered
        }
        
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .setReportDelay(0)
            .build()

        val filters = if (enabledDevices.isNotEmpty()) {
            enabledDevices.map { address ->
                ScanFilter.Builder()
                    .setDeviceAddress(address)
                    .build()
            }
        } else {
            emptyList()
        }

        try {
            currentScanCallback = createScanCallback()
            if (filters.isNotEmpty()) {
                bleScanner?.startScan(filters, settings, currentScanCallback)
                Log.d(TAG, "Scanning for ${enabledDevices.size} specific devices")
            } else {
                bleScanner?.startScan(null, settings, currentScanCallback)
                Log.d(TAG, "Scanning for all BLE devices")
            }
            
            handler.postDelayed({
                stopScan()
            }, 10_000)
            
        } catch (e: Exception) {
            Log.e(TAG, "Scan failed", e)
            isScanning.set(false)
        }
    }

    @SuppressLint("MissingPermission")
    private fun stopScan() {
        currentScanCallback?.let { callback ->
            try {
                bleScanner?.stopScan(callback)
            } catch (e: Exception) {
                Log.e(TAG, "Error stopping scan", e)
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

                Log.d(TAG, "Found device: $address (${name.ifEmpty { "Unknown" }})")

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
                val scanIntent = Intent("com.sangquangnqs.BLE_SCAN_RESULT").apply {
                    putExtra("address", address)
                    putExtra("name", name)
                    putExtra("rssi", result.rssi)
                    putStringArrayListExtra("serviceUuids", ArrayList(serviceUuids))
                    setPackage(packageName)
                }
                sendBroadcast(scanIntent)

                // FIX: Only try to connect if this is a device we want, don't stop scan
                val deviceState = deviceStates[address]
                if (deviceState != null && deviceState.isEnabled && !deviceState.isConnected) {
                    if (!foundTargetDevices.contains(address)) {
                        foundTargetDevices.add(address)
                        Log.d(TAG, "Target device found, initiating connection: $address")
                        startConnection(address)
                    }
                }
                // Don't stop scan here - let it continue to find other target devices
            }

            override fun onBatchScanResults(results: List<ScanResult>) {
                results.forEach { onScanResult(0, it) }
            }

            override fun onScanFailed(errorCode: Int) {
                Log.e(TAG, "Scan failed: $errorCode")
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
            Log.e(TAG, "Device not found in state map: $mac")
            return
        }
        
        Log.d(TAG, "=== START CONNECTION ===")
        Log.d(TAG, "MAC: $mac")
        Log.d(TAG, "Current status: ${device.status}")
        Log.d(TAG, "Is enabled: ${device.isEnabled}")
        Log.d(TAG, "Is already connected: ${device.isConnected}")
        Log.d(TAG, "========================")
        
        handler.removeCallbacksAndMessages("reconnect_$mac")
        
        device.status = ConnectionStatus.PENDING
        device.isInGracePeriod = false
        broadcastStateUpdate()
        
        val bluetoothDevice = try {
            bluetoothAdapter?.getRemoteDevice(mac)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to get remote device", e)
            device.status = ConnectionStatus.ERROR
            device.lastErrorTime = System.currentTimeMillis()
            return
        }
        
        if (bluetoothDevice == null) {
            Log.e(TAG, "BluetoothDevice is null for: $mac - device may be out of range or address is invalid")
            device.status = ConnectionStatus.ERROR
            device.lastErrorTime = System.currentTimeMillis()
            return
        }
        
        Log.d(TAG, "Got BluetoothDevice: ${bluetoothDevice.name}, address: ${bluetoothDevice.address}")
        
        try {
            val gatt = bluetoothDevice.connectGatt(
                this,
                false,
                createGattCallback(mac),
                BluetoothDevice.TRANSPORT_LE
            )
            
            gattConnections[mac] = gatt
            Log.d(TAG, "connectGatt() called for $mac, waiting for onConnectionStateChange callback...")
            
        } catch (e: Exception) {
            Log.e(TAG, "connectGatt() threw exception", e)
            device.status = ConnectionStatus.ERROR
            device.lastErrorTime = System.currentTimeMillis()
            scheduleReconnect(mac)
        }
    }

    @SuppressLint("MissingPermission")
    private fun disconnectDevice(mac: String) {
        val device = deviceStates[mac] ?: return
        
        Log.d(TAG, "Disconnecting: $mac")
        
        handler.removeCallbacksAndMessages("reconnect_$mac")
        
        device.status = ConnectionStatus.DISCONNECTING
        
        gattConnections[mac]?.let { gatt ->
            try {
                gatt.disconnect()
                gatt.close()
            } catch (e: Exception) {
                Log.e(TAG, "Error disconnecting", e)
            }
        }
        
        gattConnections.remove(mac)
        device.isConnected = false
        device.status = ConnectionStatus.DISCONNECTED
        device.retryCount = 0
        device.currentBackoffMs = MIN_RECONNECT_DELAY_MS
        
        broadcastStateUpdate()
    }

    @SuppressLint("MissingPermission")
    private fun createGattCallback(mac: String): BluetoothGattCallback {
        return object : BluetoothGattCallback() {
            
            override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
                val device = deviceStates[mac]
                
                Log.d(TAG, "onConnectionStateChange: $mac, status=$status, newState=$newState")
                Log.d(TAG, "  STATE_CONNECTED=${BluetoothProfile.STATE_CONNECTED}, STATE_DISCONNECTED=${BluetoothProfile.STATE_DISCONNECTED}")
                
                when (newState) {
                    BluetoothProfile.STATE_CONNECTED -> {
                        Log.d(TAG, "✓ GATT Connected: $mac - CONNECTION SUCCESS!")
                        
                        device?.status = ConnectionStatus.STABILIZING
                        device?.isConnected = true
                        device?.connectedAt = System.currentTimeMillis()
                        device?.lastSeen = System.currentTimeMillis()
                        
                        broadcastStateUpdate()
                        gatt.discoverServices()
                    }
                    
                    BluetoothProfile.STATE_DISCONNECTED -> {
                        Log.w(TAG, "✗ GATT Disconnected: $mac, status=$status")
                        handleDisconnection(mac, status)
                    }
                    
                    else -> {
                        Log.w(TAG, "? Unknown connection state: $newState for $mac")
                    }
                }
            }

            override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
                val device = deviceStates[mac]
                
                if (status == BluetoothGatt.GATT_SUCCESS) {
                    Log.d(TAG, "Services discovered for: $mac, service count: ${gatt.services.size}")
                    
                    device?.status = ConnectionStatus.STABILIZING
                    subscribeToHealthServices(gatt)
                    
                    handler.postDelayed({
                        stabilizeDevice(mac)
                    }, STABILIZATION_TIME_MS)
                    
                } else {
                    Log.e(TAG, "Service discovery failed for: $mac, status: $status (failure codes: 1=GATT_INTERNAL, 2=GATT_PERMISSION, 4=GATT_NOT_SUPPORTED, 8=GATT_INVALID_OFFSET, 15=GATT_INVALID_ATTR_LENGTH)")
                    
                    device?.status = ConnectionStatus.ERROR
                    device?.lastErrorTime = System.currentTimeMillis()
                    
                    scheduleReconnect(mac)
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

            override fun onCharacteristicWrite(
                gatt: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic,
                status: Int
            ) {
                if (status == BluetoothGatt.GATT_SUCCESS) {
                    Log.d(TAG, "Characteristic write success: ${characteristic.uuid}")
                } else {
                    Log.w(TAG, "Characteristic write failed: ${characteristic.uuid}, status: $status")
                }
            }

            override fun onDescriptorWrite(
                gatt: BluetoothGatt,
                descriptor: BluetoothGattDescriptor,
                status: Int
            ) {
                if (status == BluetoothGatt.GATT_SUCCESS) {
                    Log.d(TAG, "Descriptor write success for notification enable")
                } else {
                    Log.w(TAG, "Descriptor write failed, status: $status")
                }
            }
        }
    }

    private fun stabilizeDevice(mac: String) {
        val device = deviceStates[mac] ?: return
        
        if (device.status == ConnectionStatus.STABILIZING && device.isConnected) {
            // Check if we received any data during stabilization
            val hasData = device.lastHeartRate > 0 || device.lastSpo2 > 0 || device.lastBattery > 0
            
            if (hasData) {
                Log.d(TAG, "Device stabilized with data: $mac, HR=${device.lastHeartRate}, SpO2=${device.lastSpo2}, Battery=${device.lastBattery}")
                device.status = ConnectionStatus.STABLE
                device.stabilizedAt = System.currentTimeMillis()
                device.retryCount = 0
                device.currentBackoffMs = MIN_RECONNECT_DELAY_MS
            } else {
                // Device connected but no data received - might be using proprietary protocol
                Log.w(TAG, "Device connected but no data received: $mac. Checking services...")
                // Try refreshing services and characteristics
                gattConnections[mac]?.let { gatt ->
                    @SuppressLint("MissingPermission")
                    gatt.services.forEach { service ->
                        service.characteristics.forEach { char ->
                            if (char.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0) {
                                gatt.setCharacteristicNotification(char, true)
                                enableNotification(gatt, char)
                            }
                            if (char.properties and BluetoothGattCharacteristic.PROPERTY_READ != 0) {
                                gatt.readCharacteristic(char)
                            }
                        }
                    }
                }
                
                // Give it more time - extend stabilization period
                device.status = ConnectionStatus.STABILIZING
                handler.postDelayed({
                    stabilizeDeviceExtended(mac)
                }, STABILIZATION_TIME_MS)
                return
            }
            
            dbHelper.registerDevice(mac, device.name)
            broadcastStateUpdate()
        }
    }
    
    private fun stabilizeDeviceExtended(mac: String) {
        val device = deviceStates[mac] ?: return
        
        if (device.status == ConnectionStatus.STABILIZING && device.isConnected) {
            val hasData = device.lastHeartRate > 0 || device.lastSpo2 > 0 || device.lastBattery > 0
            
            if (hasData) {
                Log.d(TAG, "Device stabilized after extended wait: $mac")
                device.status = ConnectionStatus.STABLE
                device.stabilizedAt = System.currentTimeMillis()
                device.retryCount = 0
                device.currentBackoffMs = MIN_RECONNECT_DELAY_MS
            } else {
                // Still no data - mark as connected but with warning
                Log.w(TAG, "Device connected but no data after extended wait: $mac. Protocol may not be supported.")
                device.status = ConnectionStatus.STABLE
                device.stabilizedAt = System.currentTimeMillis()
            }
            
            dbHelper.registerDevice(mac, device.name)
            broadcastStateUpdate()
        }
    }

    private fun handleDisconnection(mac: String, status: Int) {
        val device = deviceStates[mac] ?: return
        
        gattConnections.remove(mac)
        
        val wasStable = device.status == ConnectionStatus.STABLE
        
        device.isConnected = false
        device.lastDisconnectTime = System.currentTimeMillis()
        
        if (wasStable) {
            Log.d(TAG, "Stable device disconnected: $mac, entering grace period")
            
            device.status = ConnectionStatus.RECONNECTING
            device.isInGracePeriod = true
            device.gracePeriodEndTime = System.currentTimeMillis() + FLAPPING_GRACE_PERIOD_MS
            
            handler.postDelayed({
                if (deviceStates[mac]?.isInGracePeriod == true) {
                    deviceStates[mac]?.isInGracePeriod = false
                    scheduleReconnect(mac)
                }
            }, FLAPPING_GRACE_PERIOD_MS)
            
            broadcastStateUpdate()
        } else {
            device.status = ConnectionStatus.RECONNECTING
            scheduleReconnect(mac)
        }
    }

    private fun scheduleReconnect(mac: String) {
        val device = deviceStates[mac] ?: return
        
        if (!device.isEnabled) {
            Log.d(TAG, "Device $mac is disabled, skipping reconnect")
            device.status = ConnectionStatus.DISCONNECTED
            return
        }
        
        if (device.retryCount >= MAX_RETRY_ATTEMPTS) {
            Log.w(TAG, "Max retry attempts reached for: $mac")
            device.status = ConnectionStatus.ERROR
            device.lastErrorTime = System.currentTimeMillis()
            broadcastStateUpdate()
            return
        }
        
        val delay = device.currentBackoffMs
        Log.d(TAG, "Scheduling reconnect for $mac in ${delay}ms (attempt ${device.retryCount + 1})")
        
        device.status = ConnectionStatus.RECONNECTING
        broadcastStateUpdate()
        
        handler.postDelayed({
            if (deviceStates[mac]?.isEnabled == true) {
                Log.d(TAG, "Attempting reconnect to: $mac")
                startConnection(mac)
            }
        }, delay)
        
        device.currentBackoffMs = minOf(delay * 2, MAX_RECONNECT_DELAY_MS)
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Health Data Subscription
    // ═════════════════════════════════════════════════════════════════════════════

    // Heart Rate Control Point UUID (required to trigger heart rate data)
    private val HEART_RATE_CONTROL_POINT: UUID = UUID.fromString("00002a39-0000-1000-8000-00805f9b34fb")

    @SuppressLint("MissingPermission")
    private fun subscribeToHealthServices(gatt: BluetoothGatt) {
        Log.d(TAG, "Available services on device:")
        gatt.services.forEach { service ->
            Log.d(TAG, "  Service: ${service.uuid}")
            service.characteristics.forEach { char ->
                Log.d(TAG, "    Characteristic: ${char.uuid}, props: ${char.properties}")
            }
        }
        
        // Try standard health services
        var subscribed = false
        gatt.services.forEach { service ->
            when (service.uuid) {
                HEART_RATE_SERVICE -> {
                    service.getCharacteristic(HEART_RATE_MEASUREMENT)?.let { char ->
                        Log.d(TAG, "Found Heart Rate characteristic, enabling notifications")
                        gatt.setCharacteristicNotification(char, true)
                        enableNotification(gatt, char)
                        subscribed = true
                    }
                    // Write Heart Rate Control Point to trigger data transmission
                    service.getCharacteristic(HEART_RATE_CONTROL_POINT)?.let { char ->
                        if (char.properties and BluetoothGattCharacteristic.PROPERTY_WRITE != 0 ||
                            char.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE != 0) {
                            Log.d(TAG, "Writing Heart Rate Control Point to trigger data")
                            val value = byteArrayOf(0x01) // Reset Energy Expended
                            gatt.writeCharacteristic(char, value, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT)
                        }
                    }
                }
                BATTERY_SERVICE -> {
                    service.getCharacteristic(BATTERY_LEVEL)?.let { char ->
                        Log.d(TAG, "Found Battery characteristic, reading value")
                        gatt.readCharacteristic(char)
                        gatt.setCharacteristicNotification(char, true)
                        enableNotification(gatt, char)
                        subscribed = true
                    }
                }
                SPO2_SERVICE -> {
                    service.getCharacteristic(SPO2_MEASUREMENT)?.let { char ->
                        Log.d(TAG, "Found SpO2 characteristic, enabling notifications")
                        gatt.setCharacteristicNotification(char, true)
                        enableNotification(gatt, char)
                        subscribed = true
                    }
                }
                else -> {
                    // Try to find any characteristic with NOTIFY property
                    service.characteristics.forEach { char ->
                        if (char.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0) {
                            Log.d(TAG, "Found notify characteristic: ${char.uuid} in service ${service.uuid}")
                            gatt.setCharacteristicNotification(char, true)
                            enableNotification(gatt, char)
                            subscribed = true
                        }
                        // Also check for READ property
                        if (char.properties and BluetoothGattCharacteristic.PROPERTY_READ != 0) {
                            Log.d(TAG, "Reading characteristic: ${char.uuid}")
                            gatt.readCharacteristic(char)
                        }
                    }
                }
            }
        }
        
        if (!subscribed) {
            Log.w(TAG, "No standard health services found. Device may use proprietary protocol.")
        }
    }

    @SuppressLint("MissingPermission")
    private fun enableNotification(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
        val descriptor = characteristic.getDescriptor(CLIENT_CHARACTERISTIC_CONFIG)
        descriptor?.let {
            it.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
            gatt.writeDescriptor(it)
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Data Processing
    // ═════════════════════════════════════════════════════════════════════════════

    private fun handleCharacteristicUpdate(mac: String, uuid: UUID, value: ByteArray) {
        val device = deviceStates[mac] ?: return
        
        device.lastSeen = System.currentTimeMillis()
        
        when (uuid) {
            HEART_RATE_MEASUREMENT -> {
                val hr = parseHeartRate(value)
                device.lastHeartRate = hr
                Log.v(TAG, "Heart Rate: $hr bpm from $mac")
                dbHelper.insertHealthData(mac, "heart_rate", hr.toDouble())
                
                // Broadcast heart rate data to JS
                val dataIntent = Intent("com.sangquangnqs.BLE_DATA_RECEIVED").apply {
                    putExtra("mac", mac)
                    putStringArrayListExtra("types", arrayListOf("heart_rate"))
                    putIntegerArrayListExtra("values", arrayListOf(hr))
                    putExtra("timestamp", System.currentTimeMillis())
                    setPackage(packageName)
                }
                sendBroadcast(dataIntent)
            }
            BATTERY_LEVEL -> {
                val battery = value[0].toInt() and 0xFF
                device.lastBattery = battery
                Log.v(TAG, "Battery: $battery% from $mac")
            }
            SPO2_MEASUREMENT -> {
                val spo2 = parseSpO2(value)
                device.lastSpo2 = spo2
                Log.v(TAG, "SpO2: $spo2% from $mac")
                dbHelper.insertHealthData(mac, "spo2", spo2.toDouble())
                
                // Broadcast SpO2 data to JS
                val spo2Intent = Intent("com.sangquangnqs.BLE_DATA_RECEIVED").apply {
                    putExtra("mac", mac)
                    putStringArrayListExtra("types", arrayListOf("spo2"))
                    putIntegerArrayListExtra("values", arrayListOf(spo2))
                    putExtra("timestamp", System.currentTimeMillis())
                    setPackage(packageName)
                }
                sendBroadcast(spo2Intent)
            }
        }
        
        broadcastStateUpdate()
    }

    private fun parseHeartRate(value: ByteArray): Int {
        return if (value.isNotEmpty() && value[0].toInt() and 0x01 == 0) {
            value[1].toInt() and 0xFF
        } else if (value.size >= 3) {
            (value[1].toInt() and 0xFF) or ((value[2].toInt() and 0xFF) shl 8)
        } else {
            0
        }
    }

    private fun parseSpO2(value: ByteArray): Int {
        return if (value.isNotEmpty()) value[0].toInt() and 0xFF else 0
    }

    private fun formatTimestamp(ts: Long): String {
        val sdf = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US)
        sdf.timeZone = java.util.TimeZone.getTimeZone("UTC")
        return sdf.format(java.util.Date(ts))
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Notifications
    // ═════════════════════════════════════════════════════════════════════════════

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "BLE Health Monitoring",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Maintains connection to health monitoring devices"
                setShowBadge(false)
                enableLights(false)
                enableVibration(false)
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
            enabledCount > 0 -> "Scanning for $enabledCount device${if (enabledCount > 1) "s" else ""}..."
            else -> "BLE Service Running"
        }

        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Boracle Health")
            .setContentText(contentText)
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setPriority(Notification.PRIORITY_LOW)
            .setCategory(Notification.CATEGORY_SERVICE)
            .build()
    }

    private fun updateNotification() {
        val notificationManager = getSystemService(NotificationManager::class.java)
        notificationManager.notify(NOTIFICATION_ID, createNotification())
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // Broadcast State to JS
    // ═════════════════════════════════════════════════════════════════════════════

    private fun broadcastStateUpdate() {
        val stateList = deviceStates.values.map { state ->
            android.os.Bundle().apply {
                putString("id", state.id)
                putString("name", state.name)
                putString("status", state.status.name.lowercase())
                putBoolean("isEnabled", state.isEnabled)
                putBoolean("isConnected", state.isConnected)
                putInt("lastHeartRate", state.lastHeartRate)
                putInt("lastBattery", state.lastBattery)
                putInt("lastSpo2", state.lastSpo2)
                putLong("lastSeen", state.lastSeen)
                putLong("connectedAt", state.connectedAt)
                putLong("stabilizedAt", state.stabilizedAt)
                putInt("retryCount", state.retryCount)
                putBoolean("isInGracePeriod", state.isInGracePeriod)
            }
        }

        val intent = Intent("com.sangquangnqs.BLE_STATE_UPDATE").apply {
            putParcelableArrayListExtra("devices", ArrayList(stateList))
            setPackage(packageName)
        }
        sendBroadcast(intent)
        updateNotification()
    }
}








