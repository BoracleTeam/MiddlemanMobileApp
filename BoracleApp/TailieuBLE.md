TÀI LIỆU LUỒNG END-TO-END BLE - BORACLE APP
1. TỔNG QUAN KIẾN TRÚC
Hệ thống BLE của Boracle App được chia thành 3 tầng chính:

Tầng 1: React Native (JS/TS)
├── hooks/useBleDevice.ts       - React Hook cho device management
├── domains/ble/core/          - Service wrappers
│   ├── NativeBleService.ts     - Main TS wrapper
│   └── BleServiceBridge.ts    - Legacy bridge
└── NativeModules.BleModule    - React Native Bridge
Tầng 2: Android Native Module (Kotlin)
├── BleModule.kt               - Native Module (entry point)
├── BleForegroundService.kt    - Foreground Service (multi-device)
├── BleForegroundServiceHelper.kt - Static helpers
└── BoracleBleManager.kt      - Nordic BleManager wrapper
Tầng 3: Data Layer (Kotlin)
├── BleDataRouter.kt           - Y-Split data routing
├── BleCharacteristicRegistry.kt - Byte parsing
├── Room Database             - SQLite persistence
└── BleByteUtils.kt           - Byte utilities
2. LUỒNG KẾT NỐI DEVICE
Bước 1: User gọi connect từ React Native
// useBleDevice.ts
const { connect } = useBleDevice(deviceAddress, gattConfig);
connect();
Bước 2: Native Module nhận request
// BleModule.kt
@ReactMethod
fun connectDevice(deviceAddress: String, gattConfigJson: String?, promise: Promise) {
    // 1. Check Bluetooth enabled
    // 2. Check permissions (Android 12+)
    // 3. Gọi Foreground Service via Intent
    val intent = Intent(BleConstants.ACTION_CONNECT)
    intent.putExtra(BleConstants.EXTRA_MAC, deviceAddress)
    intent.putExtra(BleConstants.EXTRA_GATT_CONFIG, gattConfigJson)
    startForegroundService(intent)
    
    // 4. Emit connection state event
    sendEvent(EVENT_BLE_CONNECTION_STATE, { deviceId, state: "connecting" })
    
    promise.resolve(true)
}
Bước 3: Foreground Service xử lý Intent
// BleForegroundService.kt
private fun handleConnect(intent: Intent) {
    val mac = intent.getStringExtra(BleConstants.EXTRA_MAC)
    val gattConfigJson = intent.getStringExtra(BleConstants.EXTRA_GATT_CONFIG)
    
    // Nếu có gattConfig -> dùng Nordic
    if (gattConfigJson != null) {
        startNordicConnection(mac, gattConfigJson)
    } else {
        // Fallback: dùng legacy connectGatt
        startConnection(mac)
    }
}
Bước 4: Nordic BleManager kết nối
// BoracleBleManager.kt
fun connectToDevice(device: BluetoothDevice) {
    _connectionState.value = ConnectionState.CONNECTING
    
    connect(device)
        .timeout(15_000)          // Timeout 15 giây
        .retry(3, 200)             // Retry 3 lần, delay 200ms
        .useAutoConnect(false)      // Không auto reconnect
        .enqueue()
}
// GattCallbackImpl.initialize() được gọi tự động khi kết nối thành công
override fun initialize() {
    for (charRule in deviceConfig.characteristics) {
        when (charRule.mode) {
            CharacteristicMode.NOTIFY -> {
                setNotificationCallback(charUuid)
                    .with(notificationCallback)
                enableNotifications(charUuid).enqueue()
            }
            CharacteristicMode.INDICATE -> {
                setIndicationCallback(charUuid)
                    .with(indicationCallback)
                enableIndications(charUuid).enqueue()
            }
            CharacteristicMode.READ -> {
                // Tạo polling handler
                val runnable = createPollingRunnable(charUuid)
                pollingHandler.postDelayed(runnable, pollingInterval)
            }
        }
    }
}
Bước 5: Connection State Events
Event: BLE_CONNECTION_STATE
{
  deviceId: "AA:BB:CC:DD:EE:FF",
  state: "connecting"  // hoặc "connected"
}
3. LUỒNG NHẬN DATA TỪ DEVICE
Bước 1: BLE Callback được gọi
// BoracleBleManager.kt
private val notificationCallback = NotificationCallback { device, data ->
    val uuid = findCharacteristicUuid(data.value, CharacteristicMode.NOTIFY)
    uuid?.let { onDataReceived(device, it, data.value) }
}
Bước 2: onDataReceived xử lý
// BoracleBleManager.kt
private fun onDataReceived(device: BluetoothDevice, charUuid: UUID, rawData: ByteArray) {
    val timestamp = System.currentTimeMillis()
    
    // Convert ByteArray → number[]
    val valueArray = Arguments.createArray()
    for (byte in rawData) {
        valueArray.pushInt(byte.toInt() and 0xFF)
    }
    
    // Emit event
    emitEvent("onBoracleBleData", Arguments.createMap().apply {
        putString("deviceId", device.address)
        putString("uuid", charUuid.toString())
        putArray("value", valueArray)
        putDouble("timestamp", timestamp.toDouble())
    })
}
Bước 3: BleDataRouter Y-Split
// BleDataRouter.kt
fun processObservation(deviceId, metricKey, value, unit, timestamp) {
    // 1. Apply Noise Filter
    val filtered = applyNoiseFilter(deviceId, metricKey, value, unit, timestamp)
    
    if (filtered.isValid) {
        // 2. Y-SPLIT
        
        // Branch 1: Live UI (SharedFlow)
        _liveMetricsFlow.emit(LiveMetric(deviceId, metricKey, value, unit, timestamp))
        
        // Branch 2: Storage Buffer
        synchronized(bufferLock) {
            observationBuffer.add(BufferedObservation(...))
            
            // Flush khi buffer đủ hoặc timeout
            if (observationBuffer.size >= config.bufferSize) {  // 50 items
                flushBuffersInternal()
            }
            startBufferTimer()  // 10 giây timeout
        }
    }
}
Bước 4: Noise Filter
// Noise filter limits
Heart Rate:    30-250 bpm
SpO2:          50-100%
Temperature:    25-45°C
Bước 5: Database Flush
// BleModule.kt
private fun performDatabaseFlush(rawPackets, observations) {
    CoroutineScope(Dispatchers.IO).launch {
        // Insert raw_packets
        rawPacketDao.insertAllSync(rawEntities)
        
        // Insert health_observations via Repository
        healthDataRepository.insertObservations(observationEntities)
        
        // Emit DB_UPDATED event
        sendEvent("DB_UPDATED", { rawPacketsInserted, observationsInserted })
    }
}
4. LUỒNG SCAN & DISCOVER DEVICE
Bước 1: Start Scan
// NativeBleService.ts
async startScan() {
    await AndroidModule.startScan(options)
}
Bước 2: Foreground Service scan
// BleForegroundService.kt
private fun performScan(targetDevices: List<String>?) {
    // 1. Create scan settings
    val settings = BleScanSettings.createLowLatencySettings()
    
    // 2. Create filters
    val filters = if (targetDevices.isNotEmpty()) {
        // Target mode: scan specific MAC addresses
        BleScanSettings.createFiltersForDevices(targetDevices)
    } else {
        // Discovery mode: scan by GATT service UUIDs
        BleScanSettings.createDiscoveryFilters()
    }
    
    // 3. Start scanner
    bleScanner?.startScan(filters, settings, scanCallback)
    
    // 4. Auto-stop after 10s
    handler.postDelayed({ stopScan() }, 10_000)
}
Bước 3: Device Found Callback
// BleForegroundService.kt
private fun createScanCallback(): ScanCallback {
    return object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) {
            val address = result.device.address
            val name = result.device.name ?: result.scanRecord?.deviceName ?: ""
            
            // Broadcast scan result
            val intent = Intent(BleConstants.BROADCAST_SCAN_RESULT)
            intent.putExtra("address", address)
            intent.putExtra("name", name)
            intent.putExtra("rssi", result.rssi)
            sendBroadcast(intent)
            
            // Auto-connect nếu là target device
            if (deviceStates[address]?.isEnabled == true && 
                !deviceStates[address]?.isConnected) {
                startConnection(address)
            }
        }
    }
}
Bước 4: Event được nhận ở React Native
// NativeBleService.ts
emitter.addListener('com.sangquangnqs.BLE_SCAN_RESULT', (device) => {
    deviceDiscoveredListeners.forEach(cb => cb({
        id: device.address,
        name: device.name,
        rssi: device.rssi
    }))
})
5. DEVICE GATT CONFIG - JSON FORMAT
Cấu trúc DeviceGattConfig
interface DeviceGattConfig {
  deviceId: string;       // MAC address
  deviceName?: string;    // Tên device
  characteristics: CharacteristicConfig[];
}
interface CharacteristicConfig {
  characteristicUUID: string;  // UUID của characteristic
  mode: 'notify' | 'indicate' | 'read';
  pollingIntervalMs?: number; // Chỉ cho 'read' mode
}
Ví dụ JSON
{
  "deviceId": "AA:BB:CC:DD:EE:FF",
  "deviceName": "Polar H10",
  "characteristics": [
    {
      "characteristicUUID": "00002a37-0000-1000-8000-00805f9b34fb",
      "mode": "notify"
    },
    {
      "characteristicUUID": "00002a19-0000-1000-8000-00805f9b34fb",
      "mode": "read",
      "pollingIntervalMs": 30000
    }
  ]
}
Mode hoạt động
Mode	Mô tả	Use case
notify
Server push không cần ACK
Heart rate liên tục
indicate
Server push có ACK (reliable)
Blood pressure, SpO2 spot-check
read
Client chủ động đọc
Battery level
6. EVENTS TỪ NATIVE SANG JS
Event List
Event Name	Payload	Mô tả
BLE_DATA_RECEIVED
{ deviceId, uuid, value, timestamp }
Raw data từ characteristic
BLE_CONNECTION_STATE
{ deviceId, state }
Trạng thái kết nối
BLE_ERROR
{ deviceId, errorCode, message }
Lỗi BLE/GATT
BLE_STATE_UPDATE
{ devices: [] }
Danh sách device states
BLE_SCAN_RESULT
{ address, name, rssi }
Device được discover
DB_UPDATED
{ rawPacketsInserted, observationsInserted }
Database flush hoàn tất
LIVE_METRIC_UPDATE
{ deviceId, metricKey, value, unit, timestamp }
Live metric (throttled 1s)
Error Codes
Code	Mô tả
E_BLUETOOTH_UNAVAILABLE
Bluetooth adapter không có
E_BLUETOOTH_DISABLED
Bluetooth đang tắt
E_PERMISSION_DENIED
Thiếu quyền
E_CONNECTION_FAILED
Kết nối thất bại
E_DISCONNECTION_FAILED
Ngắt kết nối thất bại
E_GATT_ERROR
Lỗi GATT (device + code)
7. CONNECTION STATE MACHINE
                    DISCONNECTED
                        |
                        | connect()
                        v
                    CONNECTING
                        |
                        | success
                        v
                  DISCOVERING_SERVICES
                        |
                        | services discovered
                        v
                    STABILIZING (5s)
                        |
                        | data received
                        v
                      STABLE
                        |
                        | disconnect()
                        v
                   DISCONNECTING
8. DATA FLOW - Y-SPLIT PATTERN
BLE Device
    |
    v
[Raw Bytes]
    |
    v
Parsing (BleCharacteristicRegistry)
    |
    v
ParsedMetric { type, value, unit }
    |
    v
+----------+----------+
|                 |
v                 v
Noise Filter   Buffer Storage
(30-250 bpm)    (50 items OR 10s)
    |                 |
    v                 v
Live UI          Database
(throttled)     (Room SQLite)
9. CÁC FILE CHÍNH
Kotlin (Android Native)
File	Lines	Mô tả
BleModule.kt
~700
Native Module entry point
BleForegroundService.kt
~1200
Foreground Service multi-device
BoracleBleManager.kt
~300
Nordic BleManager wrapper
BleDataRouter.kt
~400
Y-Split data routing
BleCharacteristicRegistry.kt
~340
GATT parsing
BleConstants.kt
~90
Constants & UUIDs
TypeScript (React Native)
File	Mô tả
domains/ble/core/NativeBleService.ts
Main service wrapper
domains/ble/core/BleServiceBridge.ts
Legacy bridge
hooks/useBleDevice.ts
React Hook mới
domains/ble/adapters/gatt/shared.ts
UUIDs & contracts
domains/ble/adapters/GattRegistry.ts
GATT lookup
10. USAGE MẪU
React Native - Kết nối device
import { useBleDevice, decodeHeartRate } from '@/hooks/useBleDevice';
const heartRateConfig = {
  deviceId: "AA:BB:CC:DD:EE:FF",
  deviceName: "Polar H10",
  characteristics: [
    { characteristicUUID: "00002a37-...", mode: "notify" }
  ]
};
function HeartRateMonitor() {
  const { 
    connectionState, 
    lastMetric,
    connect, 
    disconnect 
  } = useBleDevice("AA:BB:CC:DD:EE:FF", heartRateConfig, {
    decoder: decodeHeartRate,
    onMetric: (m) => console.log('HR:', m.value)
  });
  useEffect(() => {
    connect();
    return () => disconnect();
  }, []);
  return (
    <View>
      <Text>State: {connectionState}</Text>
      <Text>HR: {lastMetric?.value ?? '--'} bpm</Text>
    </View>
  );
}
Native Module - Gọi trực tiếp
import { NativeModules } from 'react-native';
const { BleModule } = NativeModules;
// Connect với GATT config
await BleModule.connectDevice(
  "AA:BB:CC:DD:EE:FF",
  JSON.stringify(gattConfig)
);
// Disconnect
await BleModule.disconnectDevice("AA:BB:CC:DD:EE:FF");
// Get connection state
const state = await BleModule.getConnectionState("AA:BB:CC:DD:EE:FF");
11. DATABASE TABLES
raw_packets
Column	Type	Mô tả
raw_packet_id
TEXT PK
UUID
device_id
TEXT
MAC address
payload
TEXT
Base64 encoded
encoding
TEXT
"base64"
captured_at
INTEGER
Timestamp
sync_status
INTEGER
0=pending, 1=synced
health_observations
Column	Type	Mô tả
observation_id
TEXT PK
UUID
device_id
TEXT
MAC address
raw_ref
TEXT FK
raw_packet_id
metric_key
TEXT
"HEART_RATE", "SPO2", ...
value_type
TEXT
"NUMBER"
value
TEXT
String value
unit
TEXT
"bpm", "%", ...
captured_at
INTEGER
Timestamp
sync_status
INTEGER
0=pending, 1=synced
Document này cover đầy đủ luồng BLE từ JS → Native → Hardware và ngược lại. Bạn cần bổ sung phần nào không?