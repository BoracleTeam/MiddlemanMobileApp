package com.sangquangnqs.BoracleApp.ble

import com.sangquangnqs.BoracleApp.ble.BleConstants.BROADCAST_SCAN_RESULT
import android.annotation.SuppressLint
import android.bluetooth.*
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Intent
import android.util.Log
import java.util.UUID

/**
 * BLE Scan Callback
 */
class BleScanCallback(
    private val packageName: String,
    private val tag: String = "BleForegroundService",
    private val onDeviceFound: (address: String, name: String, rssi: Int, serviceUuids: List<String>) -> Unit,
    private val onDeviceTargetFound: (address: String) -> Unit,
    private val isTargetDevice: (address: String) -> Boolean,
    private val onScanFailed: (errorCode: Int) -> Unit
) : ScanCallback() {

    private val foundTargetDevices = mutableSetOf<String>()

    override fun onScanResult(callbackType: Int, result: ScanResult) {
        val address = result.device.address
        val name = result.device.name ?: result.scanRecord?.deviceName ?: ""

        Log.d(tag, "Found device: $address (${name.ifEmpty { "Unknown" }})")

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
        val scanIntent = Intent(BROADCAST_SCAN_RESULT).apply {
            putExtra("address", address)
            putExtra("name", name)
            putExtra("rssi", result.rssi)
            putStringArrayListExtra("serviceUuids", ArrayList(serviceUuids))
            setPackage(packageName)
        }

        // Notify about found device
        onDeviceFound(address, name, result.rssi, serviceUuids)

        // Check if this is a target device we want to connect
        if (isTargetDevice(address)) {
            if (!foundTargetDevices.contains(address)) {
                foundTargetDevices.add(address)
                Log.d(tag, "Target device found, initiating connection: $address")
                onDeviceTargetFound(address)
            }
        }
    }

    override fun onBatchScanResults(results: List<ScanResult>) {
        results.forEach { onScanResult(0, it) }
    }

    override fun onScanFailed(errorCode: Int) {
        Log.e(tag, "Scan failed: $errorCode")
        onScanFailed(errorCode)
    }
}

/**
 * BLE GATT Callback
 */
class BleGattCallback(
    private val mac: String,
    private val tag: String = "BleForegroundService",
    private val onConnected: () -> Unit,
    private val onDisconnected: (status: Int) -> Unit,
    private val onServicesDiscovered: (gatt: BluetoothGatt, status: Int) -> Unit,
    private val onCharacteristicChanged: (uuid: UUID, value: ByteArray) -> Unit,
    private val onCharacteristicRead: (uuid: UUID, value: ByteArray, status: Int) -> Unit,
    private val onDescriptorWrite: (status: Int) -> Unit
) : BluetoothGattCallback() {

    override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
        Log.d(tag, "onConnectionStateChange: $mac, status=$status, newState=$newState")
        Log.d(tag, "  STATE_CONNECTED=${BluetoothProfile.STATE_CONNECTED}, STATE_DISCONNECTED=${BluetoothProfile.STATE_DISCONNECTED}")

        when (newState) {
            BluetoothProfile.STATE_CONNECTED -> {
                Log.d(tag, "GATT Connected: $mac - CONNECTION SUCCESS!")
                onConnected()
                gatt.discoverServices()
            }
            BluetoothProfile.STATE_DISCONNECTED -> {
                Log.w(tag, "GATT Disconnected: $mac, status=$status")
                onDisconnected(status)
            }
            else -> {
                Log.w(tag, "? Unknown connection state: $newState for $mac")
            }
        }
    }

    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
        onServicesDiscovered(gatt, status)
    }

    @Suppress("DEPRECATION")
    override fun onCharacteristicChanged(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic
    ) {
        onCharacteristicChanged(characteristic.uuid, characteristic.value)
    }

    @Suppress("DEPRECATION")
    override fun onCharacteristicRead(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic,
        status: Int
    ) {
        if (status == BluetoothGatt.GATT_SUCCESS) {
            onCharacteristicRead(characteristic.uuid, characteristic.value, status)
        }
    }

    override fun onCharacteristicWrite(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic,
        status: Int
    ) {
        if (status == BluetoothGatt.GATT_SUCCESS) {
            Log.d(tag, "Characteristic write success: ${characteristic.uuid}")
        } else {
            Log.w(tag, "Characteristic write failed: ${characteristic.uuid}, status: $status")
        }
    }

    override fun onDescriptorWrite(
        gatt: BluetoothGatt,
        descriptor: BluetoothGattDescriptor,
        status: Int
    ) {
        onDescriptorWrite(status)
    }
}

/**
 * Health Device Service UUIDs - standard BLE Health Device Profile
 */
object HealthServiceUuids {
    val HEART_RATE = UUID.fromString("0000180d-0000-1000-8000-00805f9b34fb")
    val SPO2 = UUID.fromString("00001822-0000-1000-8000-00805f9b34fb")
    val BLOOD_PRESSURE = UUID.fromString("00001810-0000-1000-8000-00805f9b34fb")
    val TEMPERATURE = UUID.fromString("00001809-0000-1000-8000-00805f9b34fb")
    val WEIGHT = UUID.fromString("0000181d-0000-1000-8000-00805f9b34fb")
    val GLUCOSE = UUID.fromString("00001808-0000-1000-8000-00805f9b34fb")

    val ALL = listOf(HEART_RATE, SPO2, BLOOD_PRESSURE, TEMPERATURE, WEIGHT, GLUCOSE)
}

/**
 * Scan settings builder helper
 */
object BleScanSettings {
    private val MAC_ADDRESS_REGEX = "^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$".toRegex()

    fun isValidMacAddress(address: String?): Boolean {
        return address != null && MAC_ADDRESS_REGEX.matches(address)
    }

    fun createLowLatencySettings(): ScanSettings {
        return ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .setReportDelay(0)
            .build()
    }

    fun createBalancedSettings(): ScanSettings {
        return ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_BALANCED)
            .setReportDelay(0)
            .build()
    }

    fun createFiltersForDevices(addresses: List<String>): List<ScanFilter> {
        return addresses
            .filter { isValidMacAddress(it) }
            .map { address ->
                ScanFilter.Builder()
                    .setDeviceAddress(address)
                    .build()
            }
    }

    /**
     * Create filters for health device discovery mode.
     * Filters devices that advertise health-related service UUIDs.
     */
    fun createDiscoveryFilters(): List<ScanFilter> {
        return HealthServiceUuids.ALL.map { serviceUuid ->
            ScanFilter.Builder()
                .setServiceUuid(android.os.ParcelUuid(serviceUuid))
                .build()
        }
    }
}
