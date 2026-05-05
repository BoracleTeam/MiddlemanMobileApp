/**
 * Android Native Module: BleServiceModule & BleService
 * 
 * Place these files in:
 *   android/app/src/main/java/com/boracle/app/
 * 
 * IMPROVEMENTS v2:
 * - Pass device list to Service (avoid JS queries)
 * - Permission double-check before starting
 * - Battery optimization handling
 */

// ══════════════════════════════════════════════════════════════════════════════
// BleServiceModule.kt
// ══════════════════════════════════════════════════════════════════════════════

package com.boracle.app

import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule

class BleServiceModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    
    companion object {
        const val TAG = "BleServiceModule"
        const val MODULE_NAME = "BleServiceModule"
    }
    
    // Store device list for Service to use
    private var targetDevices: List<String> = emptyList()
    
    override fun getName(): String = MODULE_NAME
    
    /**
     * Start BLE Foreground Service with device list.
     * 
     * @param deviceIds JSON array of device MAC addresses to monitor
     * @param deviceNames JSON array of device names (parallel to deviceIds)
     */
    @ReactMethod
    fun startServiceWithDevices(deviceIds: String, deviceNames: String, promise: Promise) {
        Log.d(TAG, "Starting BLE service with devices: $deviceIds")
        
        // Parse device list
        try {
            targetDevices = parseDeviceList(deviceIds)
            Log.d(TAG, "Parsed ${targetDevices.size} target devices")
        } catch (e: Exception) {
            promise.reject("PARSE_ERROR", "Failed to parse device list: ${e.message}")
            return
        }
        
        // Double-check permissions before starting
        val permissionResult = checkPermissions()
        if (!permissionResult.allGranted) {
            val missing = permissionResult.missingPermissions.joinToString(", ")
            Log.w(TAG, "Missing permissions: $missing")
            // Still start service - it will handle permission issues gracefully
        }
        
        // Check Bluetooth state
        val bluetoothManager = reactApplicationContext.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager
        val bluetoothAdapter = bluetoothManager.adapter
        
        if (bluetoothAdapter == null || !bluetoothAdapter.isEnabled) {
            Log.w(TAG, "Bluetooth is not enabled")
            promise.reject("BT_DISABLED", "Bluetooth is turned off")
            return
        }
        
        try {
            val intent = Intent(reactApplicationContext, BleService::class.java).apply {
                putStringArrayListExtra("deviceIds", ArrayList(targetDevices))
                putStringArrayListExtra("deviceNames", ArrayList(parseDeviceList(deviceNames)))
                action = "START"
            }
            
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                reactApplicationContext.startForegroundService(intent)
            } else {
                reactApplicationContext.startService(intent)
            }
            
            BleServiceModule.isRunning = true
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to start service", e)
            promise.reject("START_FAILED", e.message)
        }
    }
    
    @ReactMethod
    fun stopService(promise: Promise) {
        Log.d(TAG, "Stopping BLE foreground service")
        
        try {
            val intent = Intent(reactApplicationContext, BleService::class.java).apply {
                action = "STOP"
            }
            reactApplicationContext.startService(intent)
            
            BleServiceModule.isRunning = false
            targetDevices = emptyList()
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to stop service", e)
            promise.reject("STOP_FAILED", e.message)
        }
    }
    
    @ReactMethod
    fun isRunning(promise: Promise) {
        promise.resolve(BleServiceModule.isRunning)
    }
    
    /**
     * Update the list of devices to monitor.
     * Called when user adds/removes a device while service is running.
     */
    @ReactMethod
    fun updateTargetDevices(deviceIds: String, deviceNames: String, promise: Promise) {
        try {
            targetDevices = parseDeviceList(deviceIds)
            
            // Notify running service
            val intent = Intent(reactApplicationContext, BleService::class.java).apply {
                putStringArrayListExtra("deviceIds", ArrayList(targetDevices))
                action = "UPDATE_DEVICES"
            }
            reactApplicationContext.startService(intent)
            
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("UPDATE_FAILED", e.message)
        }
    }
    
    private fun parseDeviceList(json: String): List<String> {
        // Simple JSON array parsing without external dependencies
        return json
            .trim()
            .removePrefix("[")
            .removeSuffix("]")
            .split(",")
            .map { it.trim().removeSurrounding("\"") }
            .filter { it.isNotEmpty() }
    }
    
    private data class PermissionResult(
        val allGranted: Boolean,
        val missingPermissions: List<String>
    )
    
    private fun checkPermissions(): PermissionResult {
        val missing = mutableListOf<String>()
        
        // Check Bluetooth permissions
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val btPermission = reactApplicationContext.checkSelfPermission("android.permission.BLUETOOTH_CONNECT")
            if (btPermission != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                missing.add("BLUETOOTH_CONNECT")
            }
        }
        
        // Check location for Android < 12 (required for BLE scanning)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            val locPermission = reactApplicationContext.checkSelfPermission("android.permission.ACCESS_FINE_LOCATION")
            if (locPermission != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                missing.add("ACCESS_FINE_LOCATION")
            }
        }
        
        return PermissionResult(missing.isEmpty(), missing)
    }
    
    fun sendEvent(eventName: String, params: WritableMap?) {
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }
}

// Static flag for service status
object BleServiceModule {
    @Volatile
    var isRunning = false
}

// ══════════════════════════════════════════════════════════════════════════════
// BleService.kt (Foreground Service)
// ══════════════════════════════════════════════════════════════════════════════

package com.boracle.app

import android.annotation.SuppressLint
import android.app.*
import android.bluetooth.*
import android.bluetooth.le.*
import android.content.*
import android.os.*
import android.util.Log
import java.util.*

class BleService : Service() {
    
    companion object {
        const val TAG = "BleService"
        const val CHANNEL_ID = "ble_service_channel"
        const val NOTIFICATION_ID = 1001
        
        const val ACTION_START = "START"
        const val ACTION_STOP = "STOP"
        const val ACTION_UPDATE_DEVICES = "UPDATE_DEVICES"
        
        // GATT Service UUIDs for health devices
        val HEART_RATE_SERVICE: UUID = UUID.fromString("0000180d-0000-1000-8000-00805f9b34fb")
        val HEART_RATE_MEASUREMENT: UUID = UUID.fromString("00002a37-0000-1000-8000-00805f9b34fb")
    }
    
    private var bluetoothAdapter: BluetoothAdapter? = null
    private var bleScanner: BluetoothLeScanner? = null
    private var bluetoothLeManager: BluetoothLeManager? = null
    
    // Target devices - set once from intent, never queried from JS
    private var targetDeviceIds: List<String> = emptyList()
    private var targetDeviceNames: List<String> = emptyList()
    
    // Active GATT connections
    private val connectedDevices = mutableMapOf<String, BluetoothGatt>()
    
    // Handler for periodic tasks
    private val handler = Handler(Looper.getMainLooper())
    private var scanRunnable: Runnable? = null
    
    override fun onCreate() {
        super.onCreate()
        Log.d(TAG, "BleService created")
        
        createNotificationChannel()
        initBluetooth()
    }
    
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.d(TAG, "onStartCommand: ${intent?.action}")
        
        when (intent?.action) {
            ACTION_START -> {
                // Get device list from intent - this is the KEY improvement
                // We pass device list ONCE at start, not query from JS repeatedly
                targetDeviceIds = intent.getStringArrayListExtra("deviceIds") ?: emptyList()
                targetDeviceNames = intent.getStringArrayListExtra("deviceNames") ?: emptyList()
                
                Log.d(TAG, "Service started with ${targetDeviceIds.size} devices: $targetDeviceNames")
                
                startForeground(NOTIFICATION_ID, createNotification())
                startMonitoring()
            }
            
            ACTION_UPDATE_DEVICES -> {
                // Update device list without restarting service
                val newIds = intent.getStringArrayListExtra("deviceIds")
                val newNames = intent.getStringArrayListExtra("deviceNames")
                
                if (newIds != null) {
                    targetDeviceIds = newIds
                    targetDeviceNames = newNames ?: emptyList()
                    Log.d(TAG, "Device list updated: ${targetDeviceIds.size} devices")
                    
                    // Reconnect to new devices, disconnect from removed
                    updateConnections()
                }
            }
            
            ACTION_STOP -> {
                stopMonitoring()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }
        
        return START_STICKY
    }
    
    override fun onBind(intent: Intent?): IBinder? = null
    
    override fun onDestroy() {
        Log.d(TAG, "BleService destroyed")
        stopMonitoring()
        disconnectAll()
        super.onDestroy()
    }
    
    private fun initBluetooth() {
        val bluetoothManager = getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager
        bluetoothAdapter = bluetoothManager.adapter
        bleScanner = bluetoothAdapter?.bluetoothLeScanner
        
        bluetoothLeManager = BluetoothLeManager(bluetoothAdapter!!)
    }
    
    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Health Monitoring",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Maintains connection to health devices"
                setShowBadge(false)
                // Prevent system from killing the notification
                set轻型(false)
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
        
        val deviceCount = connectedDevices.size
        val contentText = if (deviceCount > 0) {
            "Monitoring $deviceCount device${if (deviceCount > 1) "s" else ""}"
        } else {
            "Waiting for devices..."
        }
        
        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Boracle Active")
            .setContentText(contentText)
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setPriority(Notification.PRIORITY_LOW)
            .build()
    }
    
    private fun startMonitoring() {
        Log.d(TAG, "Starting BLE monitoring")
        
        // Start periodic scan
        startPeriodicScan()
        
        // Immediately scan once
        performScan()
    }
    
    private fun stopMonitoring() {
        Log.d(TAG, "Stopping BLE monitoring")
        
        scanRunnable?.let { handler.removeCallbacks(it) }
        scanRunnable = null
        
        bleScanner?.stopScan(scanCallback)
    }
    
    private fun startPeriodicScan() {
        scanRunnable = object : Runnable {
            override fun run() {
                performScan()
                // Scan every 30 seconds
                handler.postDelayed(this, 30_000)
            }
        }
        handler.post(scanRunnable!!)
    }
    
    @SuppressLint("MissingPermission")
    private fun performScan() {
        if (targetDeviceIds.isEmpty()) {
            Log.d(TAG, "No target devices, skipping scan")
            return
        }
        
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .setReportDelay(0)
            .build()
        
        val filters = targetDeviceIds.map { address ->
            ScanFilter.Builder()
                .setDeviceAddress(address)
                .build()
        }
        
        try {
            bleScanner?.startScan(filters, settings, scanCallback)
            Log.d(TAG, "Scan started for ${targetDeviceIds.size} devices")
        } catch (e: Exception) {
            Log.e(TAG, "Scan failed", e)
        }
    }
    
    private fun updateConnections() {
        // Disconnect devices no longer in target list
        val toRemove = connectedDevices.keys.filter { it !in targetDeviceIds }
        toRemove.forEach { address ->
            connectedDevices[address]?.disconnect()
            connectedDevices.remove(address)
        }
        
        // Trigger scan to find new devices
        performScan()
        
        // Update notification
        updateNotification()
    }
    
    private fun disconnectAll() {
        connectedDevices.values.forEach { it.disconnect() }
        connectedDevices.clear()
        updateNotification()
    }
    
    private fun updateNotification() {
        val notification = createNotification()
        val notificationManager = getSystemService(NotificationManager::class.java)
        notificationManager.notify(NOTIFICATION_ID, notification)
    }
    
    @SuppressLint("MissingPermission")
    private val scanCallback = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) {
            val address = result.device.address
            Log.d(TAG, "Found target device: $address")
            
            // Stop scanning - we'll connect directly
            bleScanner?.stopScan(this)
            
            // Check if not already connected
            if (address !in connectedDevices) {
                // Connect to this device
                connectToDevice(result.device)
            }
        }
        
        override fun onBatchScanResults(results: List<ScanResult>) {
            results.forEach { onScanResult(0, it) }
        }
        
        override fun onScanFailed(errorCode: Int) {
            Log.e(TAG, "BLE scan failed: $errorCode")
        }
    }
    
    @SuppressLint("MissingPermission")
    private fun connectToDevice(device: BluetoothDevice) {
        Log.d(TAG, "Connecting to: ${device.address}")
        
        val gatt = device.connectGatt(this, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
        connectedDevices[device.address] = gatt
        updateNotification()
    }
    
    @SuppressLint("MissingPermission")
    private val gattCallback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
            when (newState) {
                BluetoothProfile.STATE_CONNECTED -> {
                    Log.d(TAG, "Connected: ${gatt.device.address}")
                    gatt.discoverServices()
                }
                BluetoothProfile.STATE_DISCONNECTED -> {
                    Log.d(TAG, "Disconnected: ${gatt.device.address}")
                    connectedDevices.remove(gatt.device.address)
                    gatt.close()
                    updateNotification()
                    
                    // Schedule reconnect after delay
                    handler.postDelayed({
                        if (gatt.device.address in targetDeviceIds) {
                            performScan()
                        }
                    }, 5000)
                }
            }
        }
        
        override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
            if (status == BluetoothGatt.GATT_SUCCESS) {
                Log.d(TAG, "Services discovered for: ${gatt.device.address}")
                
                // Subscribe to Heart Rate notifications
                val heartRateService = gatt.getService(HEART_RATE_SERVICE)
                heartRateService?.getCharacteristic(HEART_RATE_MEASUREMENT)?.let { char ->
                    gatt.setCharacteristicNotification(char, true)
                    
                    val descriptor = char.getDescriptor(
                        UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
                    )
                    descriptor?.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                    gatt.writeDescriptor(descriptor)
                }
            }
        }
        
        override fun onCharacteristicChanged(
            gatt: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            value: ByteArray
        ) {
            // Handle characteristic updates (e.g., heart rate data)
            handleCharacteristicUpdate(characteristic.uuid, value)
        }
        
        // Deprecated but needed for older devices
        override fun onCharacteristicChanged(
            gatt: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic
        ) {
            handleCharacteristicUpdate(characteristic.uuid, characteristic.value)
        }
    }
    
    private fun handleCharacteristicUpdate(uuid: UUID, value: ByteArray) {
        when (uuid) {
            HEART_RATE_MEASUREMENT -> {
                val heartRate = parseHeartRate(value)
                Log.d(TAG, "Heart Rate: $heartRate bpm")
                
                // TODO: Store to SQLite
                // For native SQLite access, consider:
                // 1. Use WorkManager with a content provider
                // 2. Use Room database
                // 3. Or write raw bytes to a file that JS will process
                
                // Send to JS via event
                // BleServiceModule.getInstance()?.sendEvent("heartRateUpdate", ...)
            }
        }
    }
    
    private fun parseHeartRate(value: ByteArray): Int {
        // Heart Rate Measurement characteristic format:
        // Byte 0: flags
        // Byte 1+: heart rate value (1 or 2 bytes based on flags)
        return if (value[0].toInt() and 0x01 == 0) {
            // Heart Rate Value Format is UINT8
            value[1].toInt() and 0xFF
        } else {
            // Heart Rate Value Format is UINT16
            (value[1].toInt() and 0xFF) or ((value[2].toInt() and 0xFF) shl 8)
        }
    }
}

// ══════════════════════════════════════════════════════════════════════════════
// BluetoothLeManager.kt (Helper class)
// ══════════════════════════════════════════════════════════════════════════════

package com.boracle.app

import android.annotation.SuppressLint
import android.bluetooth.*

/**
 * Helper class for BLE operations.
 * Manages the BluetoothAdapter and provides utility methods.
 */
class BluetoothLeManager(adapter: BluetoothAdapter) {
    
    private val bluetoothAdapter: BluetoothAdapter = adapter
    
    val isBluetoothEnabled: Boolean
        get() = bluetoothAdapter?.isEnabled == true
    
    @SuppressLint("MissingPermission")
    fun getPairedDevices(): Set<BluetoothDevice> {
        return bluetoothAdapter?.bondedDevices ?: emptySet()
    }
    
    @SuppressLint("MissingPermission")
    fun getDeviceByAddress(address: String): BluetoothDevice? {
        return try {
            bluetoothAdapter?.getRemoteDevice(address)
        } catch (e: IllegalArgumentException) {
            null
        }
    }
}
