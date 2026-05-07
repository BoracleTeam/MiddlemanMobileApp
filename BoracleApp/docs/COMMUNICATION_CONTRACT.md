# BLE Communication Contract

Document này định nghĩa contract giao tiếp giữa Native và JS layers.

## Kiến trúc

```
┌──────────────────────────────────────────────────────────────────────┐
│                          Native Layer                                 │
│                                                                      │
│  BleForegroundService ──► SQLite ──► DataSyncWorker ──► Server       │
│         │                    │               │                       │
│         └──── Broadcast ─────┴───────────────┘                       │
└──────────────────────────────────────────────────────────────────────┘
                              │ Intent
┌─────────────────────────────▼───────────────────────────────────────┐
│                          JS Layer                                    │
│                                                                      │
│  NativeBleService ──► bleStore ──► Custom Hooks ──► UI Components  │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 1. Event Dictionary

### BLE Events (Native → JS)

| Event Name | Payload | Description |
|------------|---------|-------------|
| `onBleStateChanged` | `{ devices: BleDevice[] }` | Device state changed |
| `onBleDeviceDiscovered` | `{ deviceId, deviceName, rssi }` | New device found |
| `onBleDiscoveryComplete` | `{}` | Scan completed |
| `onBleScanStopped` | `{}` | Scan stopped |
| `onBleConnectionFailed` | `{ deviceId, retryCount, maxRetries }` | Connection failed |

#### BleDevice Payload

```typescript
interface BleDevice {
  id: string;           // Device MAC address
  name: string;         // Device name
  isEnabled: boolean;   // User toggle state
  isConnected: boolean; // BLE connection state
  isConnecting: boolean;// Connecting in progress
  lastHeartRate: number;
  lastBattery: number;
  lastSpo2: number;
  lastSeen: number;    // Timestamp (ms)
}
```

### Health Connect Events (Native → JS)

| Event Name | Payload | Description |
|------------|---------|-------------|
| `onHealthConnectStateChanged` | `HealthConnectState` | Sync state changed |
| `onHealthConnectNewPayloads` | `{ count, timestamp }` | New records inserted |

#### HealthConnectState Payload

```typescript
interface HealthConnectState {
  isEnabled: boolean;
  lastSyncTime: number;    // Timestamp (ms)
  state: SyncState;        // 'idle' | 'syncing' | 'synced' | 'error' | 'permission_required'
  recordsToday: number;
}
```

### Sync Events (Native → JS)

| Event Name | Payload | Description |
|------------|---------|-------------|
| `onSyncStateChanged` | `SyncStateEvent` | Server sync state changed |
| `onSyncComplete` | `{ recordsSynced: number }` | Sync completed successfully |
| `onSyncFailed` | `{ error: string, retryable: boolean }` | Sync failed |

### System Events (Native → JS)

| Event Name | Payload | Description |
|------------|---------|-------------|
| `onLowBattery` | `{ deviceId, deviceName, batteryLevel }` | Device battery low |
| `onAbnormalHeartRate` | `{ deviceId, heartRate, isHigh }` | Abnormal heart rate detected |
| `onConnectionLost` | `{ deviceId, reason }` | Device connection lost |
| `onHealthCheckResult` | `{ status, latencyMs }` | Health check result |

#### SyncStateEvent Payload

```typescript
interface SyncStateEvent {
  isScheduled: boolean;
  state: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncTime: number;
  recordsSynced: number;
  pendingQueue: number;    // Offline queue size
  hasConflicts: boolean;  // Conflict detected
}
```

---

## 2. Command Map (JS → Native)

### BLE Commands

| Method | Parameters | Returns | Description |
|--------|------------|---------|-------------|
| `startService()` | - | `boolean` | Start Foreground Service |
| `stopService()` | - | `boolean` | Stop Foreground Service |
| `isServiceRunning()` | - | `boolean` | Check if service running |
| `addDevice(deviceId, deviceName)` | `string, string` | `boolean` | Add device to monitor |
| `removeDevice(deviceId)` | `string` | `boolean` | Remove device |
| `enableDevice(deviceId)` | `string` | `boolean` | Enable device (start reconnect) |
| `disableDevice(deviceId)` | `string` | `boolean` | Disable device (stop reconnect) |
| `updateDevices(deviceIds, deviceNames)` | `string[], string[]` | `boolean` | Bulk update devices |
| `getCurrentState()` | - | `BleDevice[]` | Get all device states |
| `getBluetoothState()` | - | `string` | Hardware state |
| `checkPermissions()` | - | `PermissionResult` | Check BLE permissions |

### Health Connect Commands

| Method | Parameters | Returns | Description |
|--------|------------|---------|-------------|
| `isAvailable()` | - | `boolean` | Check HC availability |
| `getSdkStatus()` | - | `string` | SDK status |
| `checkPermissions()` | - | `PermissionResult` | Check HC permissions |
| `startSync()` | - | `boolean` | Start periodic sync |
| `stopSync()` | - | `boolean` | Stop periodic sync |
| `triggerImmediateSync()` | - | `boolean` | Trigger one-time sync |
| `getCurrentState()` | - | `HealthConnectState` | Get sync state |
| `getSyncHistory()` | - | `SyncHistory[]` | Get sync history |

### Sync Commands

| Method | Parameters | Returns | Description |
|--------|------------|---------|-------------|
| `scheduleSync(apiUrl, token, userId)` | `string, string, string` | `boolean` | Schedule periodic upload |
| `cancelSync()` | - | `boolean` | Cancel periodic upload |
| `triggerSync(apiUrl, token, userId)` | `string, string, string` | `boolean` | Trigger immediate upload |
| `getStatus()` | - | `SyncStatus` | Get sync status |

---

## 3. Intent Actions (Android)

### BLE Intent Actions

| Action | Extra Keys | Description |
|--------|------------|-------------|
| `com.sangquangnqs.action.START_BLE` | `device_ids`, `device_names` | Start service |
| `com.sangquangnqs.action.STOP_BLE` | - | Stop service |
| `com.sangquangnqs.action.UPDATE_DEVICES` | `device_ids`, `device_names` | Update device list |
| `com.sangquangnqs.action.ADD_DEVICE` | `device_id`, `device_name` | Add single device |
| `com.sangquangnqs.action.REMOVE_DEVICE` | `device_id` | Remove device |
| `com.sangquangnqs.action.ENABLE_DEVICE` | `device_id` | Enable device |
| `com.sangquangnqs.action.DISABLE_DEVICE` | `device_id` | Disable device |
| `com.sangquangnqs.action.GET_STATE` | - | Request state broadcast |

### Health Connect Intent Actions

| Action | Description |
|--------|-------------|
| `com.sangquangnqs.action.START_HC_SYNC` | Start periodic sync |
| `com.sangquangnqs.action.STOP_HC_SYNC` | Stop periodic sync |
| `com.sangquangnqs.action.TRIGGER_HC_SYNC` | Trigger immediate sync |
| `com.sangquangnqs.action.GET_HC_STATUS` | Get sync status |

### Broadcast Intents

| Intent | Extra Keys | Description |
|--------|------------|-------------|
| `com.sangquangnqs.BLE_STATE_UPDATE` | `devices: ArrayList<Bundle>` | BLE state update |
| `com.sangquangnqs.HEALTHCONNECT_STATE_UPDATE` | `isEnabled`, `lastSyncTime`, `syncState`, `recordsToday` | HC state update |

---

## 4. Error Codes

### BLE Error Codes

| Code | Native Constant | Description | User Message | Should Retry |
|------|----------------|-------------|--------------|--------------|
| `E_PERMISSION_DENIED` | - | Bluetooth permission denied | "Please enable Bluetooth permission" | No |
| `E_BLUETOOTH_DISABLED` | - | Bluetooth is turned off | "Please turn on Bluetooth" | No |
| `E_DEVICE_NOT_FOUND` | - | Device not in range | "Device not found. Check if device is on." | No |
| `E_DEVICE_OUT_OF_RANGE` | - | Device too far | "Device out of range. Move closer." | Yes |
| `E_CONNECTION_TIMEOUT` | - | Connection timed out | "Connection timed out. Retrying..." | Yes |
| `E_CONNECTION_FAILED` | - | General connection failure | "Connection failed. Please try again." | Yes |
| `E_START_FAILED` | - | Failed to start service | "Failed to start BLE service." | Yes |
| `E_STOP_FAILED` | - | Failed to stop service | "Failed to stop BLE service." | No |

### Health Connect Error Codes

| Code | Description | User Message | Should Retry |
|------|-------------|--------------|--------------|
| `E_HC_NOT_AVAILABLE` | Health Connect not installed | "Please install Health Connect" | No |
| `E_HC_UPDATE_REQUIRED` | Health Connect needs update | "Please update Health Connect" | No |
| `E_HC_PERMISSION_DENIED` | HC permissions denied | "Please grant Health Connect permissions" | No |
| `E_HC_SYNC_FAILED` | Sync operation failed | "Sync failed. Will retry." | Yes |

### Sync Error Codes

| Code | Description | User Message | Should Retry |
|------|-------------|--------------|--------------|
| `E_SYNC_NOT_CONFIGURED` | API credentials not set | "Please log in again" | No |
| `E_SYNC_NETWORK_ERROR` | Network unavailable | "Network error. Will retry when connected." | Yes |
| `E_SYNC_UNAUTHORIZED` | Invalid/expired token | "Please log in again" | No |
| `E_SYNC_SERVER_ERROR` | Server returned error | "Server error. Will retry." | Yes |
| `E_SYNC_UPLOAD_FAILED` | Upload to server failed | "Upload failed. Will retry." | Yes |
| `E_SYNC_CONFLICT` | Data conflict detected | "Data conflict resolved" | N/A |
| `E_SYNC_QUEUE_FULL` | Offline queue full | "Sync pending. Will retry." | Yes |

---

## 5. Database Schema

### SQLite Tables

#### ble_readings

| Column | Type | Description |
|--------|------|-------------|
| `id` | INTEGER | Primary key |
| `device_id` | TEXT | Device MAC address |
| `type` | TEXT | Metric type (heart_rate, spo2) |
| `value` | REAL | Measurement value |
| `timestamp` | REAL | Unix timestamp (ms) |
| `created_at` | TEXT | ISO timestamp |
| `synced` | INTEGER | 0 = unsynced, 1 = synced |

#### healthconnect_records

| Column | Type | Description |
|--------|------|-------------|
| `id` | INTEGER | Primary key |
| `record_type` | TEXT | Metric type |
| `value` | REAL | Measurement value |
| `start_time` | REAL | Unix timestamp (ms) |
| `end_time` | REAL | Unix timestamp (ms) |
| `created_at` | TEXT | ISO timestamp |
| `synced` | INTEGER | 0 = unsynced, 1 = synced |

#### offline_queue

| Column | Type | Description |
|--------|------|-------------|
| `id` | TEXT | Unique queue ID |
| `type` | TEXT | ble_reading, healthconnect_record, user_action |
| `data` | TEXT | JSON payload |
| `timestamp` | REAL | Unix timestamp (ms) |
| `retry_count` | INTEGER | Number of retries |
| `max_retries` | INTEGER | Max retry attempts |
| `status` | TEXT | pending, in_progress, failed, completed |
| `last_error` | TEXT | Last error message |
| `created_at` | TEXT | ISO timestamp |

#### sync_conflicts

| Column | Type | Description |
|--------|------|-------------|
| `id` | TEXT | Record ID |
| `local_data` | TEXT | JSON local data |
| `local_timestamp` | REAL | Local timestamp |
| `local_version` | INTEGER | Local version number |
| `server_data` | TEXT | JSON server data |
| `server_timestamp` | REAL | Server timestamp |
| `server_version` | INTEGER | Server version number |
| `status` | TEXT | none, conflict, resolved |
| `policy` | TEXT | last_write_wins, server_wins, client_wins, manual |
| `resolved_at` | REAL | Resolution timestamp |
| `resolved_data` | TEXT | JSON resolved data |

#### action_logs

| Column | Type | Description |
|--------|------|-------------|
| `id` | TEXT | Unique log ID |
| `timestamp` | REAL | Unix timestamp (ms) |
| `level` | TEXT | debug, info, warn, error, critical |
| `category` | TEXT | user_action, system, performance, error, network |
| `action` | TEXT | Action name |
| `data` | TEXT | JSON data |
| `duration_ms` | INTEGER | Duration in ms |
| `error_message` | TEXT | Error message if any |
| `session_id` | TEXT | Session ID |

---

## 6. Sync Endpoints

### Server Upload

- **Endpoint**: `POST {apiBaseUrl}/processing/ingest/v1`
- **Auth**: Bearer token
- **Content-Type**: application/json

#### BLE Payload

```json
{
  "user_id": "user123",
  "source": "ble",
  "data": [
    {
      "device_id": "XX:XX:XX:XX:XX:XX",
      "type": "heart_rate",
      "value": 72,
      "timestamp": "2026-05-05T10:30:00.000Z"
    }
  ],
  "synced_at": "2026-05-05T10:30:05.000Z"
}
```

#### Health Connect Payload

```json
{
  "user_id": "user123",
  "source": "health_connect",
  "data": [
    {
      "record_type": "heart_rate",
      "value": 72,
      "start_time": "2026-05-05T10:00:00.000Z",
      "end_time": "2026-05-05T10:30:00.000Z"
    }
  ],
  "synced_at": "2026-05-05T10:30:05.000Z"
}
```

---

## 7. State Diagrams

### BLE Device State Machine

```
                    ┌──────────────┐
                    │   DISABLED   │◄──────────────┐
                    └──────┬───────┘               │
                           │ enable()               │ disable()
                           │                        │
                           ▼                        │
                    ┌──────────────┐               │
                    │ DISCONNECTED │───────────────┤
                    └──────┬───────┘               │
                           │ connect()             │
                           │ (autoConnect=true)     │
                           ▼                        │
                    ┌──────────────┐               │
                    │  CONNECTING  │               │
                    └──────┬───────┘               │
                           │                        │
            ┌──────────────┴──────────────┐       │
            │                              │       │
            ▼                              ▼       │
     ┌──────────────┐              ┌──────────────┐│
     │  CONNECTED   │────────────►│ DISCONNECTED │┘
     └──────────────┘              └──────────────┘
            │                              ▲
            │ device out of range         │ device in range
            └──────────────────────────────┘
                    (auto-reconnect)
```

### Health Connect Sync State Machine

```
         ┌─────────┐
         │  IDLE   │◄───────────────────────────────┐
         └────┬────┘                                │
              │ startSync()                         │
              ▼                                     │
         ┌─────────┐                                │
         │SYNCING  │────────────────────────────────┘
         └────┬────┘          │
              │               │ error
              ▼               ▼
         ┌─────────┐    ┌──────────┐
         │ SYNCED  │    │  ERROR   │
         └─────────┘    └────┬─────┘
              ▲              │
              │              │ triggerImmediateSync()
              │              └──────────► (retry loop)
              │ stopSync()
         ┌────┴────┐
         │PERMISSION│
         │REQUIRED │
         └─────────┘
```



┌─────────────────────────────────────────────────────────────────┐
│                         Native Layer                             │
│  BleForegroundService / HealthConnectSyncWorker / DataSyncWorker │
└─────────────────────────┬───────────────────────────────────────┘
                          │ Broadcast Events
┌─────────────────────────▼───────────────────────────────────────┐
│                    JS Service Wrappers                           │
│     NativeBleService / HealthConnectBridge / BackgroundSync      │
└─────────────────────────┬───────────────────────────────────────┘
                          │ Update state
┌─────────────────────────▼───────────────────────────────────────┐
│                      Zustand Stores                              │
│          bleStore / healthConnectStore (syncWithNative)          │
└─────────────────────────┬───────────────────────────────────────┘
                          │ Selectors
┌─────────────────────────▼───────────────────────────────────────┐
│                       Custom Hooks                              │
│   useBleConnection / useDataStream / useBleScanner / useDataIntegrity │
└─────────────────────────┬───────────────────────────────────────┘
                          │ Render
┌─────────────────────────▼───────────────────────────────────────┐
│                      UI Components                               │
└─────────────────────────────────────────────────────────────────┘