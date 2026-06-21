package com.sangquangnqs.BoracleApp.ble

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattService
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.bridge.ReactApplicationContext
import com.sangquangnqs.BoracleApp.BleDataRouter
import com.sangquangnqs.BoracleApp.ble.parsers.BleCharacteristicRegistry
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import no.nordicsemi.android.ble.BleManager
import no.nordicsemi.android.ble.data.Data
import no.nordicsemi.android.ble.observer.BondingObserver
import no.nordicsemi.android.ble.observer.ConnectionObserver
import java.util.UUID

@SuppressLint("MissingPermission")
class BoracleBleManager(
    context: Context,
    private val reactContext: ReactApplicationContext?,
    private val deviceId: String,
    private val deviceName: String? = null,
    private val connectionStateListener: ((String, ConnectionState) -> Unit)? = null
) : BleManager(context) {

    companion object {
        private const val TAG = "BoracleBleManager"
        private const val DEFAULT_POLLING_INTERVAL_MS = 5000L

        private const val RECONNECT_DELAY_MS = 2000L
        private const val RECONNECT_TIMEOUT_MS = 15_000L
    }

    enum class ConnectionState {
        DISCONNECTED,
        CONNECTING,
        CONNECTED,
        DISCONNECTING
    }

    private val _connectionState = MutableStateFlow(ConnectionState.DISCONNECTED)
    val connectionState: StateFlow<ConnectionState> = _connectionState.asStateFlow()

    private val pollingHandler = Handler(Looper.getMainLooper())
    private val pollingRunnables = mutableMapOf<UUID, Runnable>()
    private val pollingIntervals = mutableMapOf<UUID, Long>()

    private var currentDevice: BluetoothDevice? = null
    private var cachedGatt: BluetoothGatt? = null

    var wasEverReady = false
        private set
    private var isFirstConnect = true
    private var userInitiatedDisconnect = false

    override fun isRequiredServiceSupported(gatt: BluetoothGatt): Boolean {
        cachedGatt = gatt
        return true
    }

    override fun initialize() {
        Log.d(TAG, "initialize() called — auto-discovering characteristics for ${deviceId}")

        val gatt = cachedGatt
        if (gatt == null) {
            Log.e(TAG, "initialize: cachedGatt is null — cannot discover characteristics")
            return
        }

        val services: List<BluetoothGattService>? = gatt.services
        if (services == null) {
            Log.d(TAG, "initialize: No services found on device ${deviceId}")
            return
        }

        Log.d(TAG, "initialize: Found ${services.size} service(s) on device ${deviceId}")

        for (service in services) {
            Log.d(TAG, "  Service: ${service.uuid}")

            val characteristics: List<BluetoothGattCharacteristic>? = service.characteristics
            if (characteristics == null) continue

            for (characteristic in characteristics) {
                val charUuid = characteristic.uuid
                val props = characteristic.properties

                Log.d(TAG, "    Characteristic: $charUuid, props=$props (READ=${props and 0x02}, NOTIFY=${props and 0x10}, INDICATE=${props and 0x20})")

                val parser = BleCharacteristicRegistry.getParser(charUuid)
                if (parser == null) {
                    Log.v(TAG, "      -> No parser registered — skipping")
                    continue
                }

                Log.d(TAG, "      -> Parser found: ${parser.javaClass.simpleName}")

                when {
                    (props and BluetoothGattCharacteristic.PROPERTY_INDICATE) != 0 -> {
                        Log.d(TAG, "      -> Enabling INDICATE for $charUuid")
                        try {
                            setIndicationCallback(characteristic)
                                .with { _, data ->
                                    handleIncomingData(charUuid, data)
                                }
                            enableIndications(characteristic).enqueue()
                            Log.d(TAG, "      -> INDICATE enabled for $charUuid")
                        } catch (e: Exception) {
                            Log.w(TAG, "      -> Failed to enable INDICATE: ${e.message}")
                        }
                    }

                    (props and BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0 -> {
                        Log.d(TAG, "      -> Enabling NOTIFY for $charUuid")
                        try {
                            setNotificationCallback(characteristic)
                                .with { _, data ->
                                    handleIncomingData(charUuid, data)
                                }
                            enableNotifications(characteristic).enqueue()
                            Log.d(TAG, "      -> NOTIFY enabled for $charUuid")
                        } catch (e: Exception) {
                            Log.w(TAG, "      -> Failed to enable NOTIFY: ${e.message}")
                        }
                    }

                    (props and BluetoothGattCharacteristic.PROPERTY_READ) != 0 -> {
                        val interval = DEFAULT_POLLING_INTERVAL_MS
                        pollingIntervals[charUuid] = interval
                        Log.d(TAG, "      -> Scheduling READ polling (interval=${interval}ms)")

                        try {
                            val runnable = createPollingRunnable(characteristic)
                            pollingRunnables[charUuid] = runnable
                            pollingHandler.postDelayed(runnable, interval)
                        } catch (e: Exception) {
                            Log.w(TAG, "      -> Failed to schedule polling: ${e.message}")
                        }
                    }

                    else -> {
                        Log.v(TAG, "      -> No supported operations")
                    }
                }
            }
        }

        Log.d(TAG, "initialize: Auto-discovery complete for ${deviceId}")
    }

    init {
        setConnectionObserver(object : ConnectionObserver {
            override fun onDeviceConnecting(device: BluetoothDevice) {
                Log.d(TAG, "Device connecting: ${device.address}")
                _connectionState.value = ConnectionState.CONNECTING
                connectionStateListener?.invoke(deviceId, ConnectionState.CONNECTING)
            }

            override fun onDeviceConnected(device: BluetoothDevice) {
                Log.d(TAG, "Device connected: ${device.address}")
                currentDevice = device
            }

            override fun onDeviceDisconnecting(device: BluetoothDevice) {
                Log.d(TAG, "Device disconnecting: ${device.address}")
                _connectionState.value = ConnectionState.DISCONNECTING
                connectionStateListener?.invoke(deviceId, ConnectionState.DISCONNECTING)
            }

            override fun onDeviceDisconnected(device: BluetoothDevice, reason: Int) {
                Log.d(TAG, "Device disconnected: ${device.address}, reason: $reason (${disconnectReasonStr(reason)})")
                stopAllPolling()
                _connectionState.value = ConnectionState.DISCONNECTED
                currentDevice = null
                connectionStateListener?.invoke(deviceId, ConnectionState.DISCONNECTED)

                if (userInitiatedDisconnect) {
                    userInitiatedDisconnect = false
                    Log.d(TAG, "User-initiated disconnect — not reconnecting")
                    return
                }

                val reconnectDevice = currentDevice ?: device
                if (wasEverReady) {
                    Log.d(TAG, "Link loss on known device — scheduling background reconnect (autoConnect=true)")
                    scheduleReconnect(reconnectDevice, autoConnect = true)
                } else if (isFirstConnect) {
                    Log.d(TAG, "First connect failed — retrying with background mode (autoConnect=true)")
                    scheduleReconnect(reconnectDevice, autoConnect = true)
                    isFirstConnect = false
                } else {
                    Log.w(TAG, "Both connection attempts exhausted for ${device.address}")
                }
            }

            override fun onDeviceFailedToConnect(device: BluetoothDevice, reason: Int) {
                Log.e(TAG, "Device failed to connect: ${device.address}, reason: $reason (${disconnectReasonStr(reason)})")
                stopAllPolling()
                _connectionState.value = ConnectionState.DISCONNECTED
                currentDevice = null
                connectionStateListener?.invoke(deviceId, ConnectionState.DISCONNECTED)

                if (userInitiatedDisconnect) {
                    userInitiatedDisconnect = false
                    return
                }

                if (wasEverReady) {
                    // Device was previously connected — always retry, don't give up on timeout
                    Log.d(TAG, "Reconnect timed out for ${device.address} (was ready before) — retrying")
                    scheduleReconnect(device, autoConnect = true)
                } else if (isFirstConnect) {
                    Log.d(TAG, "First connect failed ($reason) — retrying with background mode")
                    scheduleReconnect(device, autoConnect = true)
                    isFirstConnect = false
                } else {
                    Log.w(TAG, "All connection attempts exhausted for ${device.address}")
                }
            }

            override fun onDeviceReady(device: BluetoothDevice) {
                Log.d(TAG, "onDeviceReady fired for ${device.address} — Nordic initialization complete")
                wasEverReady = true
                isFirstConnect = false
                _connectionState.value = ConnectionState.CONNECTED
                connectionStateListener?.invoke(deviceId, ConnectionState.CONNECTED)
            }
        })

        setBondingObserver(object : BondingObserver {
            override fun onBondingRequired(device: BluetoothDevice) {
                Log.d(TAG, "Bonding required for: ${device.address} — waiting for user to confirm")
            }

            override fun onBonded(device: BluetoothDevice) {
                Log.d(TAG, "Bonded with: ${device.address}")
            }

            override fun onBondingFailed(device: BluetoothDevice) {
                Log.w(TAG, "Bonding failed for ${device.address}")
            }
        })
    }

    private fun disconnectReasonStr(reason: Int): String = when (reason) {
        ConnectionObserver.REASON_SUCCESS -> "SUCCESS"
        ConnectionObserver.REASON_TERMINATE_LOCAL_HOST -> "TERMINATE_LOCAL_HOST"
        ConnectionObserver.REASON_TERMINATE_PEER_USER -> "TERMINATE_PEER_USER"
        ConnectionObserver.REASON_LINK_LOSS -> "LINK_LOSS"
        ConnectionObserver.REASON_NOT_SUPPORTED -> "NOT_SUPPORTED"
        ConnectionObserver.REASON_CANCELLED -> "CANCELLED"
        ConnectionObserver.REASON_TIMEOUT -> "TIMEOUT"
        ConnectionObserver.REASON_UNSUPPORTED_CONFIGURATION -> "UNSUPPORTED_CONFIGURATION"
        else -> "UNKNOWN($reason)"
    }

    private fun scheduleReconnect(device: BluetoothDevice, autoConnect: Boolean) {
        Log.d(TAG, "scheduleReconnect: scheduling for ${device.address} (autoConnect=$autoConnect) in $RECONNECT_DELAY_MS ms")
        pollingHandler.postDelayed({
            Log.d(TAG, "scheduleReconnect: NOW executing reconnect for ${device.address}")
            reconnectDevice(device, autoConnect)
        }, RECONNECT_DELAY_MS)
    }

    fun connectToDevice(device: BluetoothDevice) {
        Log.d(TAG, "connectToDevice: ${device.address}")
        Log.d(TAG, "  device.name = ${device.name}")
        Log.d(TAG, "  device.type = ${device.type} (0=unknown, 1=classic, 2=le, 3=dual)")
        currentDevice = device
        isFirstConnect = true
        reconnectDevice(device, autoConnect = false)
    }

    private fun reconnectDevice(device: BluetoothDevice, autoConnect: Boolean) {
        Log.d(TAG, "reconnectDevice: ${device.address}, autoConnect=$autoConnect")
        currentDevice = device

        val req = connect(device).useAutoConnect(autoConnect)
        if (!autoConnect) {
            // First-time connect: use timeout so user gets quick feedback on failure
            req.timeout(RECONNECT_TIMEOUT_MS).retry(2, 300)
        }
        // autoConnect=true: let OS manage reconnection indefinitely — no timeout needed
        req.enqueue()
        Log.d(TAG, "connect().enqueue() submitted for ${device.address}")
    }

    fun disconnectDevice() {
        Log.d(TAG, "disconnectDevice — user initiated")
        userInitiatedDisconnect = true
        stopAllPolling()
        disconnect().enqueue()
    }

    private fun stopAllPolling() {
        pollingHandler.removeCallbacksAndMessages(null)
        pollingRunnables.clear()
        pollingIntervals.clear()
    }

    override fun close() {
        Log.d(TAG, "Closing BoracleBleManager")
        stopAllPolling()
        currentDevice = null
        cachedGatt = null
        wasEverReady = false
        isFirstConnect = true
        userInitiatedDisconnect = false
        super.close()
    }

    private fun createPollingRunnable(characteristic: BluetoothGattCharacteristic): Runnable {
        val charUuid = characteristic.uuid
        return Runnable {
            if (_connectionState.value == ConnectionState.CONNECTED) {
                try {
                    readCharacteristic(characteristic).enqueue()
                } catch (e: Exception) {
                    Log.w(TAG, "Polling read error for $charUuid: ${e.message}")
                }

                val interval = pollingIntervals[charUuid] ?: DEFAULT_POLLING_INTERVAL_MS
                pollingHandler.postDelayed(createPollingRunnable(characteristic), interval)
            }
        }
    }

    private fun handleIncomingData(charUuid: UUID, data: Data) {
        val value = data.value
        if (value != null && value.isNotEmpty()) {
            onDataReceived(charUuid, value)
        }
    }

    private fun onDataReceived(charUuid: UUID, rawData: ByteArray) {
        Log.d(TAG, "onDataReceived: device=$deviceId, uuid=$charUuid, length=${rawData.size}")
        val timestamp = System.currentTimeMillis()
        val deviceAddress = deviceId

        val parser = BleCharacteristicRegistry.getParser(charUuid)
        if (parser != null) {
            val metrics = parser.parse(rawData)
            if (metrics.isNotEmpty()) {
                Log.v(TAG, "Parsed ${metrics.size} metrics from $deviceAddress")

                BleDataRouter.processMetricsWithRaw(
                    deviceId = deviceAddress,
                    rawBytes = rawData,
                    metrics = metrics,
                    timestamp = timestamp
                )
            }
        } else {
            Log.v(TAG, "Unknown characteristic: $charUuid (${rawData.size} bytes)")
        }

        val valueArray = Arguments.createArray()
        for (byte in rawData) {
            valueArray.pushInt(byte.toInt() and 0xFF)
        }

        val eventData = Arguments.createMap().apply {
            putString("deviceId", deviceAddress)
            putString("uuid", charUuid.toString())
            putArray("value", valueArray)
            putDouble("timestamp", timestamp.toDouble())
        }

        emitEvent("onBoracleBleData", eventData)
    }

    private fun emitEvent(eventName: String, params: WritableMap) {
        if (reactContext == null) {
            Log.e(TAG, "emitEvent: reactContext is null — event '$eventName' NOT sent to JS")
            return
        }
        try {
            reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(eventName, params)
            Log.v(TAG, "emitEvent: '$eventName' sent to JS")
        } catch (e: Exception) {
            Log.e(TAG, "emitEvent: Failed to emit event $eventName", e)
        }
    }
}
