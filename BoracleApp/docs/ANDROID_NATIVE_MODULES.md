# Android Native Modules

Document này mô tả các native modules cho Android.

## Kiến trúc: Native nắm quyền, JS chỉ hiển thị

```
┌─────────────────────────────────────────────────────────────┐
│                        JS Layer                              │
│  (Chỉ hiển thị, gửi lệnh qua Intent/Promise)               │
└─────────────────────────┬───────────────────────────────────┘
                          │ Intent + Events
┌─────────────────────────▼───────────────────────────────────┐
│                     Native Layer                             │
│                                                              │
│  ┌─────────────────────────────────────────────────────┐    │
│  │         BleForegroundService (Singleton)             │    │
│  │  - Quản lý BluetoothGatt connections               │    │
│  │  - Auto-reconnect khi mất kết nối                  │    │
│  │  - Lưu device list vào SharedPreferences           │    │
│  │  - Broadcast state qua Intent                       │    │
│  └─────────────────────────────────────────────────────┘    │
│                                                              │
│  ┌─────────────────────────────────────────────────────┐    │
│  │         HealthConnectSyncWorker (Singleton)          │    │
│  │  - Quản lý WorkManager sync định kỳ               │    │
│  │  - Lưu state vào SharedPreferences                  │    │
│  │  - Broadcast state qua Intent                       │    │
│  └─────────────────────────────────────────────────────┘    │
│                                                              │
│  ┌─────────────────────────────────────────────────────┐    │
│  │              SqliteModule                            │    │
│  │  - Lưu trữ dữ liệu BLE và Health Connect          │    │
│  └─────────────────────────────────────────────────────┘    │
│                                                              │
│  ┌─────────────────────────────────────────────────────┐    │
│  │              DataSyncWorker                          │    │
│  │  - Upload dữ liệu lên server                       │    │
│  └─────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────┘
```

## 4 Native Modules chính

1. **SqliteModule** - SQLite database operations
2. **BleServiceModule** + **BleForegroundService** - BLE foreground service
3. **HealthConnectModule** + **HealthConnectSyncWorker** - Health Connect sync
4. **SyncSchedulerModule** + **DataSyncWorker** - Data sync to server

## File Structure

```
android/app/src/main/java/com/sangquangnqs/
├── sqlite/
│   └── SqliteModule.kt              # SQLite CRUD operations
├── ble/
│   ├── BleServiceModule.kt          # RN bridge (JS gọi)
│   └── BleForegroundService.kt       # Foreground service (Singleton)
├── healthconnect/
│   ├── HealthConnectModule.kt        # RN bridge (JS gọi)
│   └── HealthConnectSyncWorker.kt    # WorkManager (Singleton)
├── sync/
│   ├── SyncSchedulerModule.kt        # RN bridge (JS gọi)
│   └── DataSyncWorker.kt             # WorkManager for server sync
└── BoracleApp/
    ├── MainApplication.kt            # Package registration
    └── BoraclePackage.kt            # ReactPackage
```

---

## 1. BLE Module

### BleServiceModule (JS Bridge)

```typescript
// Service control
startService(): Promise<boolean>
stopService(): Promise<boolean>
isServiceRunning(): Promise<boolean>

// Device management (lưu vào SharedPreferences)
addDevice(deviceId: string, deviceName: string): Promise<boolean>
removeDevice(deviceId: string): Promise<boolean>
enableDevice(deviceId: string): Promise<boolean>
disableDevice(deviceId: string): Promise<boolean>
updateDevices(deviceIds: string, deviceNames: string): Promise<boolean>

// State sync
getCurrentState(): Promise<DeviceState[]>
getBluetoothState(): Promise<'unavailable' | 'disabled' | 'enabled'>
checkPermissions(): Promise<{hasPermissions: boolean, bluetoothEnabled: boolean}>

// Events
onBleStateChanged: (devices: DeviceState[]) => void
```

### DeviceState Interface

```typescript
interface DeviceState {
  id: string;           // Device MAC address
  name: string;         // Device name
  isEnabled: boolean;   // User toggle state
  isConnected: boolean;  // BLE connection state
  isConnecting: boolean; // Connecting in progress
  lastHeartRate: number;
  lastBattery: number;
  lastSpo2: number;
  lastSeen: number;     // Timestamp
}
```

### BleForegroundService (Native Singleton)

- **Singleton pattern** - Giữ instance xuyên suốt app lifecycle
- **SharedPreferences** - Lưu device list persistence
- **AutoConnect** - Tự reconnect khi device trong tầm
- **Broadcast** - Gửi state update qua Intent

### Intent Actions

```kotlin
ACTION_START           // Start service với device list
ACTION_STOP            // Stop service
ACTION_UPDATE_DEVICES  // Cập nhật danh sách device
ACTION_ADD_DEVICE      // Thêm 1 device
ACTION_REMOVE_DEVICE   // Xóa 1 device
ACTION_ENABLE_DEVICE   // Bật device (auto reconnect)
ACTION_DISABLE_DEVICE  // Tắt device (disconnect + không reconnect)
ACTION_GET_STATE      // Yêu cầu broadcast state
```

### Event Broadcasting

```kotlin
Intent("com.sangquangnqs.BLE_STATE_UPDATE")
// Gửi khi: connect, disconnect, nhận data mới
```

---

## 2. Health Connect Module

### HealthConnectModule (JS Bridge)

```typescript
// Availability
isAvailable(): Promise<boolean>
getSdkStatus(): Promise<'available' | 'unavailable' | 'update_required' | 'unknown'>

// Permissions
checkPermissions(): Promise<{
  hasAllPermissions: boolean;
  grantedPermissions: string[];
  requiredPermissions: string[];
}>

// Sync control
startSync(): Promise<boolean>           // Bắt đầu periodic sync
stopSync(): Promise<boolean>            // Dừng periodic sync
triggerImmediateSync(): Promise<boolean> // Sync ngay lập tức

// State
getCurrentState(): Promise<{
  isEnabled: boolean;
  lastSyncTime: number;
  state: 'idle' | 'syncing' | 'synced' | 'error' | 'permission_required';
  recordsToday: number;
}>
getSyncHistory(): Promise<SyncHistory[]>

// Events
onHealthConnectStateChanged: (state: HealthConnectState) => void
```

### HealthConnectState Interface

```typescript
interface HealthConnectState {
  isEnabled: boolean;
  lastSyncTime: number;
  state: 'idle' | 'syncing' | 'synced' | 'error' | 'permission_required';
  recordsToday: number;
}
```

### HealthConnectSyncWorker (Native Singleton)

- **WorkManager** - Sync định kỳ 15 phút
- **SharedPreferences** - Lưu sync state persistence
- **Broadcast** - Gửi state update qua Intent

---

## 3. Sync Module

### SyncSchedulerModule (JS Bridge)

```typescript
schedulePeriodicSync(apiBaseUrl: string, authToken: string, userId: string): Promise<boolean>
cancelPeriodicSync(): Promise<boolean>
triggerImmediateSync(apiBaseUrl: string, authToken: string, userId: string): Promise<boolean>
getStatus(): Promise<{isScheduled: boolean, state: string}>
```

### DataSyncWorker

- **WorkManager** - Sync định kỳ 15 phút
- **Upload endpoint** - POST `/processing/ingest/v1`
- **Batch size** - 100 records mỗi lần
- **Retry** - Exponential backoff khi fail
- **Conflict Resolution** - Last Write Wins với timestamp

---

## 4. SQLite Module

### SqliteModule (JS Bridge)

```typescript
// Insert
insertBleReading(deviceId: string, heartRate: number, timestamp: number): Promise<number>
insertBleReadingBatch(readingsJson: string): Promise<number>
insertHealthConnectRecord(type: string, value: number, startTime: number, endTime: number): Promise<number>
insertHealthConnectBatch(recordsJson: string): Promise<number>

// Query
getBleReadingsSince(sinceTimestamp: number): Promise<BleReading[]>
getUnsyncedBleReadings(limit: number): Promise<BleReading[]>
getUnsyncedHealthConnectRecords(limit: number): Promise<HealthRecord[]>
getRecordCount(tableName: string): Promise<number>

// Update
markBleReadingsSynced(idsJson: string): Promise<number>
markHealthConnectRecordsSynced(idsJson: string): Promise<number>

// Delete
deleteOldRecords(daysOld: number): Promise<{bleDeleted: number, healthConnectDeleted: number}>
clearAllData(): Promise<boolean>
```

---

## Database Schema

### ble_readings

| Column     | Type    | Description              |
|------------|---------|-------------------------|
| id         | INTEGER | Primary key             |
| device_id  | TEXT    | Device MAC address      |
| type       | TEXT    | heart_rate, spo2, etc. |
| value      | REAL    | Measurement value       |
| timestamp  | REAL    | Unix timestamp (ms)     |
| created_at | TEXT    | ISO timestamp           |
| synced     | INTEGER | 0 = unsynced, 1 = synced|

### healthconnect_records

| Column      | Type    | Description                |
|-------------|---------|---------------------------|
| id          | INTEGER | Primary key               |
| record_type | TEXT    | heart_rate, steps, etc.   |
| value       | REAL    | Measurement value         |
| start_time  | REAL    | Unix timestamp (ms)       |
| end_time    | REAL    | Unix timestamp (ms)       |
| created_at  | TEXT    | ISO timestamp             |
| synced      | INTEGER | 0 = unsynced, 1 = synced |

---

## Permissions Required

```xml
<!-- BLE -->
<uses-permission android:name="android.permission.BLUETOOTH"/>
<uses-permission android:name="android.permission.BLUETOOTH_ADMIN"/>
<uses-permission android:name="android.permission.BLUETOOTH_CONNECT"/>
<uses-permission android:name="android.permission.BLUETOOTH_SCAN"/>
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"/>
<uses-permission android:name="android.permission.FOREGROUND_SERVICE"/>
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE"/>

<!-- Health Connect -->
<uses-permission android:name="android.permission.health.READ_HEART_RATE"/>
<uses-permission android:name="android.permission.health.READ_STEPS"/>
<uses-permission android:name="android.permission.health.READ_BLOOD_PRESSURE"/>
<uses-permission android:name="android.permission.health.READ_OXYGEN_SATURATION"/>
```

---

## Sync Flow

```
┌──────────────────────────────────────────────────────────────────────┐
│                          Data Flow                                     │
└──────────────────────────────────────────────────────────────────────┘

BLE Device ──► BleForegroundService ──► SQLite ──► DataSyncWorker ──► Server
                    │                       │              │
                    │                       │              │
                    ▼                       ▼              ▼
              Broadcast state          Broadcast          Broadcast
              to JS (UI)            to JS (status)    to JS (status)

Health Connect ──► HealthConnectSyncWorker ──► SQLite ──► DataSyncWorker ──► Server
                         │                       │              │
                         ▼                       ▼              ▼
                   Broadcast state          Broadcast       Broadcast
                   to JS (UI)            to JS (status)   to JS (status)
```

---

## WorkManager Configuration

| Worker                | Interval | Purpose                    |
|-----------------------|----------|---------------------------|
| HealthConnectSync     | 15 min   | Đọc Health Connect → SQLite |
| DataSync              | 15 min   | Upload SQLite → Server     |

---

## Health Connect Record Types

| Type                    | Unit      | Description           |
|-------------------------|-----------|----------------------|
| heart_rate              | BPM       | Nhịp tim             |
| steps                   | count     | Số bước chân         |
| blood_pressure_systolic | mmHg      | Huyết áp tâm thu     |
| blood_pressure_diastolic| mmHg      | Huyết áp tâm trương |
| oxygen_saturation       | %         | SpO2                 |
| body_temperature        | °C        | Nhiệt độ cơ thể      |

---

## BLE Services & Characteristics

| Service               | Characteristic | Description   |
|-----------------------|----------------|---------------|
| Heart Rate (180D)     | 2A37           | Heart Rate    |
| Battery (180F)        | 2A19           | Battery Level |
| Pulse Oximeter (1822) | 2A5F           | SpO2          |

---

## JS Usage Example

```typescript
import { NativeModules, NativeEventEmitter, AppState } from 'react-native';

const { BleServiceModule, HealthConnectModule, SyncSchedulerModule } = NativeModules;
const bleEmitter = new NativeEventEmitter(BleServiceModule);
const hcEmitter = new NativeEventEmitter(HealthConnectModule);

// Listen to BLE state changes
bleEmitter.addListener('onBleStateChanged', (event) => {
  console.log('BLE devices:', event.devices);
  // Update UI
});

// Listen to Health Connect state changes
hcEmitter.addListener('onHealthConnectStateChanged', (state) => {
  console.log('HC state:', state);
  // Update UI
});

// On app resume - sync state from Native
AppState.addEventListener('change', async (nextState) => {
  if (nextState === 'active') {
    const bleState = await BleServiceModule.getCurrentState();
    const hcState = await HealthConnectModule.getCurrentState();
    // Update Redux/Zustand store
  }
});
```
