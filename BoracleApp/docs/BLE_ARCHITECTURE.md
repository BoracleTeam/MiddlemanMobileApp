# Cơ Chế Hoạt Động BLE (Bluetooth Low Energy)

> Tài liệu này mô tả kiến trúc và luồng hoạt động của hệ thống BLE trong ứng dụng Boracle.

---

## 1. Tổng Quan Kiến Trúc

Hệ thống BLE được chia thành **5 lớp chính**, mỗi lớp có trách nhiệm riêng:

```
┌─────────────────────────────────────────────────────────────┐
│                    UI Layer                                 │
│           useDeviceManager.ts (Hooks)                       │
├─────────────────────────────────────────────────────────────┤
│              Background Monitor Layer                        │
│           BackgroundMonitor.ts (Hooks)                       │
├─────────────────────────────────────────────────────────────┤
│               Edge Stream Layer                              │
│         useBleEdgeStream.ts (Hooks)                         │
├─────────────────────────────────────────────────────────────┤
│              GATT Adapter Layer                              │
│        UniversalGattAdapter.ts (Service)                    │
├─────────────────────────────────────────────────────────────┤
│              BLE Manager Layer                               │
│         BleManagerService.ts (Service)                      │
├─────────────────────────────────────────────────────────────┤
│              Native BLE Layer                                │
│         BleForegroundService.kt (Android Native)            │
│         react-native-ble-plx (iOS)                          │
└─────────────────────────────────────────────────────────────┘
```

### Android Native Layer (`BleForegroundService.kt`)

Lớp native Android quản lý BLE connections với các tính năng:

- **Smart Scan**: Tự động nghỉ để tiết kiệm pin (10s quét → 20s nghỉ)
- **Stop when all connected**: Không scan khi tất cả device đã connected
- **Bluetooth State Listener**: Lắng nghe và xử lý khi BT bị tắt/bật
- **Auto-reconnect**: Tự động reconnect khi device disconnect
- **Multi-device support**: Hỗ trợ kết nối nhiều device đồng thời
- **Foreground Service**: Chạy nền với notification hiển thị số device đã kết nối

---

## 2. Chi Tiết Từng Lớp

### 2.1 BLE Manager Layer (`BleManagerService.ts`)

Lớp thấp nhất, bao bọc `react-native-ble-plx`.

**Trách nhiệm chính:**
- Kiểm tra và yêu cầu quyền Bluetooth
- Quét thiết bị với bộ lọc GATT UUID
- Kết nối và khám phá services/characteristics
- Auto-reconnect khi mất kết nối
- Ngăn chặn reconnect với thiết bị đã bị xóa

**Luồng quét thiết bị:**
```
1. Bắt đầu quét với bộ lọc GATT UUID (từ GattDiscoveryServiceUUIDs)
2. Nếu không tìm thấy thiết bị sau 2.5-6 giây → quét toàn bộ
3. Quét trong thời gian durationMs (mặc định 15-20 giây)
4. Xử lý trạng thái quyền và trạng thái BLE
```

---

### 2.2 GATT Registry Layer (`GattRegistry.ts`)

Định nghĩa các services và characteristics mà hệ thống hiểu.

**Các nhóm dịch vụ:**

| Nhóm | Services |
|------|----------|
| System & Security | Device Information (0x180A), Battery (0x180F) |
| Basic Vitals | Heart Rate, SpO2, Temperature, Respiration Rate, Weight |
| Clinical | Blood Pressure, Blood Glucose, CGM, Insulin Delivery |
| Sports & Fitness | Running Speed, Cycling Power, Fitness Machine (FTMS) |
| Profiles & Alerts | User Data, Alert Notification |
| Telemedicine | Temperature Logger, Generic Health Sensor, HTTP Proxy |

**`GattDiscoveryServiceUUIDs`** - Mảng tất cả service UUID dùng làm bộ lọc quét. Chỉ thiết bị quảng bá các UUID này mới xuất hiện trong kết quả.

---

### 2.3 GATT Adapter Layer (`UniversalGattAdapter.ts`)

Cầu nối giữa thiết bị BLE đã kết nối và pipeline dữ liệu.

**Luồng xử lý cho mỗi thiết bị:**
```
1. Liệt kê tất cả GATT services
2. Khớp services với GattRegistryByService
3. Với mỗi characteristic phù hợp:
   - Chế độ read: đọc một lần và giải mã
   - Chế độ notify: đăng ký nhận thông báo qua monitorCharacteristicForService
4. Mỗi thông báo chuyển đổi thành BOraclePayload và gọi callback onPayload
```

**Đặc điểm:**
- Bỏ qua lỗi "operation cancelled" và "disconnected"
- Lưu subscriptions theo thiết bị để dọn dẹp khi ngắt kết nối

---

### 2.4 Edge Stream Layer (`useBleEdgeStream.ts`)

Hook React điều phối vòng đời thiết bị. Đây là **trung tâm quản lý trạng thái** BLE.

**Trạng thái được quản lý:**
- `status`: `idle | scanning | connecting | listening | error`
- `connectedDeviceIds`: các thiết bị đang kết nối
- `scanList`: thiết bị đã phát hiện, sắp xếp theo RSSI
- `payloadLog`: mẫu dữ liệu BLE gần đây cho UI
- `syncLog`: nhật ký hoạt động để debug

**Chặn/Tạm dừng thiết bị:**
- `blockedDeviceIdsRef` - thiết bị user cố tình xóa (không auto-reconnect)
- `pausedDeviceIdsRef` - thiết bị user tắt (không reconnect cho đến khi bật lại)

**Luồng dữ liệu (3 đường đồng thời):**

```
BLE Notification
    │
    ├──► LiveMetricsContext (ngay lập tức)     ← Hero card hiển thị
    │
    ├──► UI Queue (500ms throttle)             ← payloadLog cho live preview
    │        │
    │        └──► setPayloadLog()              ← React state
    │
    └──► DB Batch (2s / 50 items)
             │
             ├──► SqlitePayloadStore.batchInsert()
             │
             └──► syncManager.flushOnce()       ← gửi API ngay lập tức
```

**Luồng auto-reconnect:**
```
1. Khi ngắt kết nối → kiểm tra blocked/paused → thoát nếu có
2. Debounce thông báo lỗi (2s delay) để tránh UI nhấp nháy
3. Gọi bleService.autoReconnect() với timeout 12s
4. Thành công → re-attach adapter, restart workers
5. Thất bại → DISCONNECTED, set error message
```

---

### 2.5 Background Monitor Layer (`BackgroundMonitor.ts`)

Giữ thiết bị đã biết luôn kết nối mà không cần tương tác user.

**Kiến trúc:**
- Đọc enabled device IDs từ `DeviceStateService` (in-memory, luôn mới)
- Subscribe `deviceEventEmitter` cho sự kiện thay đổi state
- Quan sát `scanList` từ `useBleEdgeStream` để tìm thiết bị đã biết

**Exponential backoff reconnect:**
```
Attempt 1: 1.5s delay
Attempt 2: 5s delay
Attempt 3: 10s delay
Attempt 4: 20s delay
Attempt 5: 40s delay
Attempt 6: 60s delay (max)
Attempt 7: 60s delay
Attempt 8: 60s delay → dừng retry
```

**Quản lý scan:**
- Khi thiết bị đã biết xuất hiện trong scan results nhưng chưa kết nối → trigger `connectById`
- Reset attempt counter khi bất kỳ thiết bị đã biết nào kết nối
- Fast-path (500ms delay) khi trở về foreground, debounced (3s) trong trạng thái ổn định

**Xử lý app state:**
- Trở về foreground: reset attempt counter
- Background: giữ status là "watching" (Android Foreground Service xử lý BLE thực sự)

---

## 3. Duty Cycling / Quản Lý Quét

Trong `useDeviceManager.ts`:

```
SCAN_DURATION_MS = 10,000  (10 giây quét tích cực)
SCAN_REST_MS = 30,000      (30 giây nghỉ)
SCAN_CYCLE_INTERVAL_MS = 1,000  (kiểm tra mỗi 1 giây)
```

**State machine của duty cycle:**
```
idle ──► scanning ──► resting ──► scanning ──► ...
              │                        ▲
              └────────────────────────┘
```

**Hành vi:**
- Khi user mở Discovery: bắt đầu duty cycle scan
- Khi user đóng Discovery: dừng duty cycle
- Khi Bluetooth tắt: dừng duty cycle ngay lập tức
- Bluetooth state polling: kiểm tra mỗi 2 giây

**Auto-reconnect khi mount:**
1. Load thiết bị đã đăng ký từ SQLite (local)
2. Bắt đầu duty cycle scan
3. Attempt kết nối đến tất cả thiết bị enabled (với timeout 10s)
4. Giới hạn concurrent reconnects = 2 để tránh connection storm

---

## 4. Background Service Handling

### Android (`BleServiceBridge.ts`)

- `startBleForegroundService()` - bắt đầu native service để duy trì BLE ở background
- `stopBleForegroundService()` - dừng khi tất cả thiết bị ngắt kết nối
- `isBleForegroundServiceRunning()` - kiểm tra service status
- UI poll mỗi 5 giây khi có thiết bị kết nối

### iOS

- No-ops (Core Bluetooth tự xử lý background qua `bluetooth-central` background mode)

### WorkManager (Android - chỉ sync dữ liệu)

- `scheduleSyncWork()` - lên lịch periodic WorkManager job (15 phút)
- `saveSyncConfig()` - lưu API credentials cho background sync
- `cancelSyncWork()` - hủy khi logout
- `getWorkManagerStatus()` - truy vấn sync job state

---

## 5. Kiến Trúc Lưu Trữ Dữ Liệu

### SQLite (`SqlitePayloadStore`)

- `batchInsert()` - ghi payloads theo batch
- `unsyncedCount()` / `quarantinedCount()` - theo dõi sync queue
- `deleteByDeviceId()` - xóa dữ liệu khi ngắt kết nối

### Device State (`DeviceStateService`)

- In-memory Map của `deviceId → enabled` state
- Nguồn thật cho `BackgroundMonitor`
- Sync sang SQLite khi có thay đổi
- Emit `deviceEventEmitter` events cho giao tiếp cross-module

### Device Registry (`DevicePersistenceService`)

**⚠️ THAY ĐỔI QUAN TRỌNG: Local-first architecture**

```
┌─────────────────────────────────────────────────────────────┐
│                    Local SQLite                            │
│              (Source of Truth)                              │
│                                                              │
│  • registered_devices: BLE device registry                   │
│  • health_platforms: HealthKit/HealthConnect platforms      │
│                                                              │
│  ✅ Đọc khi app khởi động                                  │
│  ✅ Ghi khi user pair/unpair thiết bị                      │
│  ✅ Tồn tại qua logout/login cycles                        │
└─────────────────────────────────────────────────────────────┘
                            │
                            │ Sync lên server (non-blocking)
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                    Backend Server                           │
│                   (Backup/Restore)                          │
│                                                              │
│  • Lưu trữ device registry khi user logout                 │
│  • Dùng để restore khi app bị xóa/cài lại                 │
│  • Không dùng làm nguồn thật khi app khởi động           │
└─────────────────────────────────────────────────────────────┘
```

**Luồng sync:**
```
App Start:
  1. Đọc từ Local SQLite ✅ (không gọi API)
  2. Load vào DeviceStateService
  3. Bắt đầu BLE scan

Khi pair thiết bị:
  1. Lưu vào Local SQLite ✅ (ngay lập tức)
  2. Sync lên Server (background, non-blocking)

Khi unpair thiết bị:
  1. Xóa khỏi Local SQLite ✅ (ngay lập tức)
  2. Gọi DELETE /users/me/sources/BLE/{id} (background)

Logout:
  1. Device data vẫn giữ trong Local SQLite
  2. Chỉ clear auth credentials

Login lại:
  1. Đọc từ Local SQLite ✅ (không gọi API)
  2. Tiếp tục auto-reconnect với thiết bị đã pair
```

---

## 6. Auto-Reconnect Logic (Hai Lớp)

### Lớp 1: Per-device reconnect (`useBleEdgeStream`)
- Trigger khi thiết bị đã kết nối bị ngắt
- Debounce thông báo lỗi (1.5s delay)
- Sử dụng `blockedDeviceIdsRef` và `pausedDeviceIdsRef` để chặn

### Lớp 2: Background monitor (`BackgroundMonitor`)
- Trigger khi thiết bị đã biết xuất hiện trong scan results
- Exponential backoff: **1.5s → 5s → 10s → 20s → 40s → 60s (max)**
- Tối đa 8 attempts trước khi bỏ cuộc
- Reset attempt counter khi:
  - Thiết bị kết nối thành công
  - App trở về foreground
- Fast-path: 500ms khi trở về foreground, 3s debounce khi steady-state
- Đọc từ `DeviceStateService` cho trạng thái enabled hiện tại

---

## 7. Centralized Discovery (Bản đồ thiết bị tập trung)

Trong `useDeviceManager.ts`:

```typescript
// Map in-memory lưu trữ tất cả thiết bị đã phát hiện
// Key = device id (BLE address)
// Value = thông tin thiết bị + lastSeenAt
const discoveredDevicesMap = useRef<Map<string, DiscoveredDevice>>(new Map());
```

**Luồng xử lý thiết bị:**
```
Thiết bị mới phát hiện
        │
        ├──► Kiểm tra: đã đăng ký trong SQLite?
        │          │
        │          ├──► CÓ → Trigger auto-reconnect
        │          │
        │          └──► KHÔNG → Thêm vào map cho UI hiển thị
        │
        └──► Cập nhật lastSeenAt timestamp
```

**Duty cycle state:**
```typescript
dutyCycleStateRef = {
  phase: 'idle' | 'scanning' | 'resting',
  scanStartTime: number | null,
  lastCycleAt: number,
  intervalId: ReturnType<typeof setInterval> | null
}
```

---

## 8. Discovery Handler (`handleDeviceDiscovered`)

```typescript
const handleDeviceDiscovered = (device: DiscoveredDevice) => {
  // 1. Cập nhật discoveredDevicesMap
  discoveredDevicesMap.current.set(device.id, {
    ...device,
    lastSeenAt: Date.now()
  });

  // 2. Kiểm tra xem có phải thiết bị đã đăng ký?
  const registered = registeredDevices.find(
    d => d.lastKnownBleId === device.id || d.id === device.id
  );

  // 3. Nếu đã đăng ký và enabled → trigger reconnect
  if (registered?.enabled) {
    const bleId = registered.lastKnownBleId ?? registered.id;
    if (!ble.connectedDeviceIds.includes(bleId)) {
      ble.connectById(bleId);
    }
  }
};
```

---

## 9. Tóm Tắt Các File Chính

| File | Trách nhiệm |
|------|-------------|
| `BleManagerService.ts` | BLE scanning, kết nối, native lifecycle |
| `UniversalGattAdapter.ts` | GATT notification subscription, data decoding |
| `GattRegistry.ts` | Service/characteristic definitions |
| `useBleEdgeStream.ts` | Device lifecycle, data pipeline, reconnect logic |
| `BackgroundMonitor.ts` | Auto-reconnect, scan management |
| `useDeviceManager.ts` | UI orchestration, duty cycling, state coordination |
| `DevicePersistenceService.ts` | Local SQLite storage (source of truth), server sync |
| `BleServiceBridge.ts` | Android Foreground Service, WorkManager |
| `BleOfflineMonitor.ts` | Offline disconnection alerts via local notifications |

---

## 10. Sơ Đồ Luồng Hoàn Chỉnh

```
┌──────────────────────────────────────────────────────────────────────┐
│                         APP START                                     │
│                              │                                        │
│    ┌─────────────────────────┴─────────────────────────┐             │
│    │           useDeviceManager (Mount)                │             │
│    │  1. Load registered devices from LOCAL SQLite ✅  │             │
│    │  2. Start duty cycle scan                        │             │
│    │  3. Attempt reconnect to enabled devices         │             │
│    │  ❌ NO API call to get device list!               │             │
│    └─────────────────────────┬─────────────────────────┘             │
│                              │                                        │
│    ┌─────────────────────────┴─────────────────────────┐             │
│    │              BackgroundMonitor                     │             │
│    │  Watch scanList for known devices                 │             │
│    │  Exponential backoff reconnect                     │             │
│    └─────────────────────────┬─────────────────────────┘             │
│                              │                                        │
│    ┌─────────────────────────┴─────────────────────────┐             │
│    │              useBleEdgeStream                     │             │
│    │  Manage connectedDeviceIds                        │             │
│    │  Stream payloads to UI, SQLite, API              │             │
│    └─────────────────────────┬─────────────────────────┘             │
│                              │                                        │
│                              ▼                                        │
│                    BLE DEVICE CONNECTED                               │
│                              │                                        │
│    ┌─────────────────────────┼─────────────────────────┐             │
│    │                         │                         │             │
│    ▼                         ▼                         ▼             │
│ Hero Card              Live Preview           SQLite + API           │
│ (Immediate)            (500ms throttle)       (2s / 50 batch)        │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 11. Cấu Hình Quan Trọng

```typescript
// useDeviceManager.ts
const SCAN_DURATION_MS = 10_000;    // 10 giây quét
const SCAN_REST_MS = 30_000;        // 30 giây nghỉ
const SCAN_CYCLE_INTERVAL_MS = 1_000; // Check mỗi 1 giây

// BackgroundMonitor.ts
const INITIAL_RETRY_DELAY_MS = 1_500;  // 1.5 giây delay ban đầu
const BASE_RETRY_MS = 5_000;            // Base multiplier
const MAX_RETRY_MS = 60_000;            // 60 giây delay tối đa
const MAX_ATTEMPTS = 8;                // Tối đa 8 attempts
const FAST_PATH_DELAY_MS = 500;         // Quick rescan khi trở về foreground
const STEADY_STATE_DEBOUNCE_MS = 3_000; // Debounce khi steady-state

// Exponential backoff timeline:
// Attempt 1: 1.5s, Attempt 2: 5s, Attempt 3: 10s, Attempt 4: 20s,
// Attempt 5: 40s, Attempt 6-8: 60s (max)

// BleManagerService.ts
const DEFAULT_SCAN_TIMEOUT_MS = 15_000;  // 15 giây timeout quét

// useBleEdgeStream.ts
const UI_THROTTLE_MS = 500;        // Throttle UI updates
const DB_BATCH_INTERVAL_MS = 2_000; // Batch interval
const DB_BATCH_SIZE = 50;          // Batch size
```

---

*Document version: 1.2*
*Last updated: 2026-05-04*
*Changelog:*
- *v1.2: Added Native Android BLE flow (BleForegroundService.kt) with Smart Scan, Bluetooth State Listener*
- *v1.1: Changed from server-first to local-first architecture - devices loaded from SQLite on startup, server used only for backup/restore*

---

## 12. Native Android BLE Flow (`BleForegroundService.kt`)

Foreground Service native Android quản lý BLE connections.

### 12.1 Smart Scan Logic

```
┌────────────────────────────────────────────────────────────────────┐
│                      SMART SCAN FLOW                               │
├────────────────────────────────────────────────────────────────────┤
│                                                                    │
│   ┌──────────┐    ┌──────────────┐    ┌───────────────────────┐    │
│   │ Start   │───►│ Scan 10 giây │───►│ Device found?        │    │
│   │ Scan    │    │ (SCAN_DUR)   │    │                       │    │
│   └──────────┘    └──────────────┘    └───────────┬───────────┘    │
│                                                  │                │
│                              ┌────────────────────┼────────────┐    │
│                              │ YES                │ NO        │    │
│                              ▼                    ▼            │    │
│                    ┌──────────────────┐  ┌───────────────┐      │    │
│                    │ Try connect to    │  │ Stop scan    │      │    │
│                    │ the device       │  │ (SCAN_PAUSE) │      │    │
│                    └────────┬─────────┘  └───────┬───────┘      │    │
│                             │                  │              │    │
│                             │      ┌───────────┴───────────┐   │    │
│                             │      │ Wait 20 seconds      │   │    │
│                             │      │ Then retry scan      │   │    │
│                             │      └───────────────────────┘   │    │
│                             │                                    │
│                             ▼                                    │
│                    ┌─────────────────────────┐                   │
│                    │ isAllDevicesConnected()? │                  │
│                    └───────────┬───────────────┘                   │
│                                │                                  │
│               ┌────────────────┼────────────────┐                │
│               │ YES            │ NO             │                │
│               ▼                ▼                │                │
│    ┌──────────────────┐  ┌──────────────┐       │                │
│    │ STOP SCANNING    │  │ Continue     │       │                │
│    │ (Battery saved)  │  │ scan cycle   │       │                │
│    └──────────────────┘  └──────────────┘       │                │
│                                                  │                │
└────────────────────────────────────────────────────────────────────┘
```

### 12.2 Bluetooth State Handling

```kotlin
// Lắng nghe BluetoothAdapter.ACTION_STATE_CHANGED

Bluetooth OFF:
  1. forceStopScan() - dừng scan ngay
  2. Disconnect all GATT connections
  3. Clear connectedGatts map
  4. Update notification (0/X connected)

Bluetooth ON:
  1. attemptScanWithSmartLogic() - thử scan lại
  2. startScan() sẽ tự kiểm tra:
     - Nếu all devices connected → không scan
     - Nếu có device disconnected → scan để tìm lại
```

### 12.3 Device Connection States

| State | Description |
|-------|-------------|
| `DISCONNECTED` | Device không kết nối, có thể scan để tìm |
| `CONNECTING` | Đang trong quá trình kết nối (pending) |
| `CONNECTED` | Đã kết nối thành công, nhận data |

### 12.4 Multi-Device Support

```kotlin
// connectedGatts: Map<String, BluetoothGatt>
// Key = device MAC address
// Value = GATT connection object

// Khi nhận data từ device:
handleCharacteristicValue(address, characteristic) {
  // Tách data theo từng device address
  // Save vào SQLite với device_id
  // Broadcast lên JS layer
}
```

### 12.5 Auto-Reconnect Flow

```
Device Disconnected
        │
        ├── isRunning && isDeviceEnabled? ──NO──► Exit
        │
        YES
        │
        ▼
Schedule reconnect after 3 seconds
        │
        ▼
tryConnectDevice(deviceId)
        │
        ├── Check: isDeviceEnabled? ──NO──► Exit
        ├── Check: already connected? ──YES──► Exit
        ├── Check: connection pending? ──YES──► Exit
        │
        YES to all
        │
        ▼
Add to pendingConnections
Update state to CONNECTING
Call device.connectGatt(..., autoConnect=true)
        │
        ▼
GATT Callback: onConnectionStateChange
        │
        ├── STATE_CONNECTED:
        │   ├── Remove from pendingConnections
        │   ├── Add to connectedGatts
        │   ├── Update state to CONNECTED
        │   ├── Discover services
        │   └── Enable notifications (HR, Battery)
        │
        └── STATE_DISCONNECTED:
            ├── Remove from pendingConnections
            ├── Remove from connectedGatts
            ├── Close GATT
            ├── Update state to DISCONNECTED
            └── scheduleReconnect() ──► Loop back
```

### 12.6 Constants Configuration

```kotlin
// Smart Scan
SCAN_DURATION = 10000L    // 10 giây quét tích cực
SCAN_PAUSE = 20000L       // 20 giây nghỉ

// Auto-reconnect
RECONNECT_DELAY = 3000L   // 3 giây delay trước khi reconnect

// BLE UUIDs
HEALTH_SERVICE_UUID = "0000180D-..."  // Heart Rate Service
HEART_RATE_MEASUREMENT_UUID = "00002A37-..."
BATTERY_SERVICE_UUID = "0000180F-..."
BATTERY_LEVEL_UUID = "00002A19-..."
```

### 12.7 Service Lifecycle

```
onCreate()
  ├── Initialize BluetoothAdapter
  ├── Load devices from SharedPreferences
  └── Register BluetoothStateReceiver

onStartCommand("START")
  ├── Load devices if empty
  ├── Update target devices from intent
  ├── isRunning = true
  ├── startForegroundScan()
  │   ├── Create notification channel
  │   ├── Show notification (0/X connected)
  │   └── startScan()
  └── connectAllEnabledDevices()

onStartCommand("STOP")
  ├── isRunning = false
  ├── disconnectAll()
  └── stopForeground(STOP_FOREGROUND_REMOVE)

onDestroy()
  ├── disconnectAll()
  ├── stopScan()
  └── unregisterReceiver(BluetoothStateReceiver)
```

### 12.8 Data Flow

```
BLE Device (Heart Rate Sensor)
        │
        │ GATT Notification
        ▼
onCharacteristicChanged(gatt, characteristic)
        │
        ▼
handleCharacteristicValue(deviceAddress, characteristic)
        │
        ├── Parse Heart Rate value
        │
        ▼
saveHealthData(deviceAddress, "heart_rate", value)
        │
        ├── Create payload JSON
        │
        ├── SqliteAccessor.insertBlePayloads()
        │
        └── sendDataEvent() ──► Broadcast to JS layer
```
