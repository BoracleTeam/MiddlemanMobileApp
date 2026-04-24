# BLE Edge Stream — Technical Report

**Domain:** `domains/ble/`
**Last Updated:** 2026-04-25
**Platform:** iOS / Android (Cross-platform BLE)
**Framework:** react-native-ble-plx

---

## 1. Tổng Quan Kiến Trúc

Luồng BLE hoạt động theo mô hình **5-layer pipeline**:

```
┌──────────────────────────────────────────────────────────────────────┐
│  LAYER 1: DEVICE DISCOVERY                                          │
│  BleManagerService.startScan() → BLE Scan (Filtered / Broad)         │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ Device discovered
┌──────────────────────────────────▼───────────────────────────────────┐
│  LAYER 2: GATT CONNECTION & SERVICE DISCOVERY                      │
│  BleManagerService.connectAndDiscover() → connect + discover GATT   │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ Device connected
┌──────────────────────────────────▼───────────────────────────────────┐
│  LAYER 3: CHARACTERISTIC DECODING                                   │
│  UniversalGattAdapter.attachToDevice() → monitor/read chars         │
│  GattRegistry rules → decode base64 → BoraclePayload                │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ BoraclePayload[]
┌──────────────────────────────────▼───────────────────────────────────┐
│  LAYER 4: DUAL-BUFFER PERSISTENCE                                  │
│  DataBuffer (RAM) + SqlitePayloadStore (SQLite)                     │
│  UI Throttle (500ms) + DB Batch (2s / 50 items)                   │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ batchInsert → SQLite
┌──────────────────────────────────▼───────────────────────────────────┐
│  LAYER 5: SYNC MANAGER DRAIN → BACKEND                             │
│  SyncManager.flushOnce() → mapBleBatchToUnifiedIngestPayloadV1()    │
│  → apiCall POST /processing/ingest/v1 → markSyncedAndDelete()       │
└─────────────────────────────────────────────────────────────────────┘
```

**Key Design Principles:**
- **Dual buffering:** RAM buffer cho tốc độ cao (live metrics), SQLite cho durability và retry
- **Idempotency:** Mỗi envelope có `idempotencyKey` dựa trên SHA-256 của batch signature
- **3 destination routing:** SyncManager phân chia batch theo `device_id` prefix (`healthkit:`, `healthconnect:`, BLE devices)
- **Exponential backoff:** Khi backend reject, tăng backoff từ 5s → max 5 phút

---

## 2. GattRegistry — Service & Characteristic Registry

**File:** `adapters/GattRegistry.ts`

### 2.1 Cấu trúc dữ liệu

```typescript
type BoracleMetricType =
  | 'HEART_RATE' | 'BLOOD_PRESSURE' | 'SPO2' | 'TEMPERATURE'
  | 'RESPIRATION_RATE' | 'WEIGHT' | 'BODY_COMPOSITION'
  | 'BLOOD_GLUCOSE' | 'CONTINUOUS_GLUCOSE_MONITORING'
  | 'INSULIN_DELIVERY' | 'MEDICATION_DELIVERY'
  | 'RUNNING_SPEED_CADENCE' | 'CYCLING_SPEED_CADENCE' | 'CYCLING_POWER'
  | 'LOCATION_AND_NAVIGATION' | 'FITNESS_MACHINE' | 'INDOOR_CYCLING_SPEED_CADENCE'
  | 'USER_DATA' | 'ALERT_NOTIFICATION' | 'USER_DATA_ADVERTISING'
  | 'TEMPERATURE_LOGGER' | 'GENERIC_HEALTH_SENSOR'
  | 'HTTP_PROXY' | 'HTTP_PROXY_LEGACY'
  | 'POLAR_PMD_RAW' | 'DEVICE_INFO' | 'BATTERY' | 'BOND_MANAGEMENT' | 'ADDRESS_RESOLUTION';

type BoraclePayload = {
  device_id: string;          // Device MAC/UUID
  device_name: string;         // Human-readable name
  metric_type: BoracleMetricType;
  payload: {
    value: number | string;   // Primary value
    secondary_values: Record<string, unknown>;  // Extended metadata
  };
  unit: 'bpm' | '%' | 'Celsius' | 'Fahrenheit' | 'mmHg' | 'kg' | 'lbs' | 'W' | ...;
  timestamp: number;          // Unix ms
  serviceUuid?: string;
  characteristicUuid?: string;
  sensorType?: string;
  vendorMetricKey?: string;
};
```

### 2.2 6 nhóm dịch vụ GATT

| Nhóm | Services | Mục đích |
|---|---|---|
| **Group 1: System/Security** | Device Info, Battery, Bond Management, Central Address Resolution | Identity, power, pairing |
| **Group 2: Basic Vitals** | Heart Rate, Thermometer, Pulse Oximeter, Respiration Rate, Weight Scale, Body Composition | Consumer biometrics |
| **Group 3: Clinical/Drug Delivery** | Blood Pressure, Blood Glucose, CGM, Insulin Delivery, Medication Delivery | Chronic care, therapeutic |
| **Group 4: Sports/Fitness** | RSC, CSC, Cycling Power, Location/Navigation, Fitness Machine (FTMS), Indoor CSC | Performance telemetry |
| **Group 5: Profiles/Alerts** | User Data, Alert Notification, User Data Advertising | Patient context, alerts |
| **Group 6: Logging/Telemedicine** | Temperature Logger, Generic Health Sensor, HTTP Proxy (Legacy) | Long-term transfer, batch upload |
| **Vendor Extension** | Polar PMD (ECG/ACC raw) | Proprietary high-res streams |

**Discovery filter:** `GattDiscoveryServiceUUIDs = Array.from(Set(GattRegistry.map(r => r.serviceUUID)))` — tất cả service UUIDs được dùng làm scan filter để chỉ nhận thiết bị tương thích.

### 2.3 Decoder pipeline

Mỗi characteristic có một `decode(base64Value, ctx) → BoraclePayload | null`:

| Decoder | Mô tả |
|---|---|
| `decodeHeartRateMeasurement` | Parse flags byte → uint8/uint16 BPM, RR intervals (ms), energy expended |
| `decodeBloodPressureMeasurement` | Parse IEEE 11073 sfloat → systolic/diastolic/MAP in mmHg |
| `decodeTemperatureMeasurement` | Parse flags → Celsius/Fahrenheit float |
| `decodeSpO2Measurement` | Parse sfloat → SpO2%, pulse rate |
| `decodeCyclingPowerMeasurement` | Parse uint16LE → power in Watts |
| `createRawStubDecoder` | Fallback: trả raw hex cho các char chưa decode |
| `createStringStubDecoder` | Fallback: decode UTF-8 string cho device info |

### 2.4 Payload normalization (`makePayload`)

```typescript
makePayload(ctx, metricType, unit, value, secondaryValues) → BoraclePayload
```

- Inject `service_uuid`, `characteristic_uuid`, `sensor_type`, `vendor_metric_key` vào `secondary_values`
- Device name: `ctx.deviceName ?? 'Unknown'`
- Device ID: `ctx.deviceId` (native BLE device UUID)
- Timestamp: `Date.now()` (thời điểm decode, không phải lúc measure)

---

## 3. BleManagerService — BLE Radio Abstraction

**File:** `core/BleManagerService.ts`

### 3.1 Permission handling

**Android:** Yêu cầu 2 quyền runtime:
```typescript
PermissionsAndroid.request(PERMISSIONS.BLUETOOTH_SCAN)
PermissionsAndroid.request(PERMISSIONS.BLUETOOTH_CONNECT)
```

**iOS:** Xử lý qua Info.plist (không cần code request).

### 3.2 Scan flow (FLOW 1)

```
startScan(serviceUUIDFilters)
  → ensurePermissions()
  → check Bluetooth state === 'PoweredOn'
  → stopScan() (clear previous)
  → setTimeout(durationMs) → stopScan() + onDone()
  → runScan(filters ?? null, 'filtered' | 'broad')
      → manager.startDeviceScan(filters, null, callback)
          → onDevice(device) → thêm vào scanMapRef
  → [FALLBACK] nếu sau 2.5–6s không tìm được thiết bị nào:
      → stopDeviceScan()
      → runScan(null, 'broad') → quét toàn bộ
```

**Tại sao fallback?** Một số thiết bị (đặc biệt iPad) không quảng bá service UUIDs khi ở trạng thái firmware nhất định → broad scan vẫn tìm được.

### 3.3 Connect & Discover (FLOW 2)

```typescript
async connectAndDiscover(deviceId, timeoutMs = 20000) {
  stopScan();                          // Ngưng scan khi connect
  check Bluetooth === PoweredOn
  device = await manager.connectToDevice(deviceId, { timeout: 20000 })
  await device.discoverAllServicesAndCharacteristics()
  return device  // Đã có full service tree
}
```

### 3.4 Auto-reconnect

```typescript
async autoReconnect(deviceId, scanMs = 10000) {
  // Promise-based: resolve khi tìm lại được device, reject sau timeout
  manager.startDeviceScan(filters, null, async (error, device) => {
    if (device?.id === deviceId) {
      connected = await connectAndDiscover(deviceId)
      resolve(connected)
    }
  })
  setTimeout(scanMs) → reject('timeout')
}
```

---

## 4. UniversalGattAdapter — GATT-to-Payload Bridge

**File:** `adapters/UniversalGattAdapter.ts`

### 4.1 Attach flow

```typescript
async attachToDevice(device, onPayload, onLog?) {
  detachDevice(device.id)  // Cleanup cũ trước
  services = await device.services()
  for (svc of services) {
    rule = GattRegistryByService.get(normalizeUuid(svc.uuid))
    if (!rule) continue  // Service không có trong registry

    chars = await device.characteristicsForService(svc.uuid)
    for (charRule of rule.characteristics) {
      c = chars.get(normalizeUuid(charRule.characteristicUUID))
      if (!c) continue

      ctx = build DecoderContext { deviceId, deviceName, serviceUuid, charUuid, sensorType, vendorMetricKey }

      if (charRule.mode === 'read') {
        safeReadAndDecode(device, svcUuid, c, ctx, onPayload, onLog)
      } else {
        safeMonitorAndDecode(device, svcUuid, c, ctx, onPayload, onLog)
      }
    }
  }
}
```

### 4.2 Read path (`safeReadAndDecode`)

```typescript
async safeReadAndDecode(device, serviceUuid, char, ctx, onPayload, onLog) {
  try {
    read = await device.readCharacteristicForService(serviceUuid, char.uuid)
    if (!read.value) return
    payload = charRule.decode(read.value, ctx)  // base64 → BoraclePayload
    if (payload) onPayload(payload)
  } catch (e) {
    onLog?.(`read-failed ${serviceUuid}/${char.uuid}: ${e}`)
  }
}
```

### 4.3 Notify/Monitor path (`safeMonitorAndDecode`)

```typescript
safeMonitorAndDecode(device, serviceUuid, char, ctx, onPayload, onLog) {
  sub = device.monitorCharacteristicForService(
    serviceUuid, char.uuid,
    (error, characteristic) => {
      if (error) {
        // Benign errors: "operation was cancelled", "disconnected"
        if (isBenignNotifyError(error)) return
        onLog?.(`notify-failed: ${error}`)
        return
      }
      if (!characteristic?.value) return
      payload = charRule.decode(characteristic.value, ctx)
      if (payload) onPayload(payload)
    }
  )
  subscriptionsByDevice.get(deviceId).push(sub)
}
```

**Benign errors được bỏ qua:** Khi device disconnect trong khi notify đang active, BLE stack bắn error "operation was cancelled" — đây là behavior bình thường, không cần log.

---

## 5. useBleEdgeStream — React Hook Orchestrator

**File:** `hooks/useBleEdgeStream.ts`

### 5.1 Khởi tạo

```typescript
const bleService      = useMemo(() => new BleManagerService(), [])
const buffer         = useMemo(() => new DataBuffer(5000), [])
const store          = useMemo(() => getSharedPayloadStore(), [])   // SQLite singleton
const adapter        = useMemo(() => new UniversalGattAdapter(), [])
const syncManager    = useMemo(() => getSharedSyncManager(), [])    // SyncManager singleton
```

`store.init()` được gọi trong `useEffect` (mount) → đảm bảo SQLite schema sẵn sàng trước khi BLE data đến.

### 5.2 State management

| State | Type | Mục đích |
|---|---|---|
| `status` | `'idle' \| 'scanning' \| 'connecting' \| 'listening' \| 'error'` | BLE radio state |
| `sqliteState` | `'loading' \| 'ready' \| 'error'` | SQLite init state |
| `bleRadioState` | string | Native BLE state |
| `scanMode` | `'filtered' \| 'broad' \| null` | Scan mode |
| `connectedDeviceIds` | string[] | Connected devices |
| `payloadLog` | `BoraclePayload[]` | UI log (max 120) |
| `syncLog` | `BleSyncLogEntry[]` | Sync events (max 80) |

### 5.3 3 concurrent data flows (từ `pushPayload`)

```
pushPayload(BoraclePayload)
  │
  ├──→ DataBuffer.push()          (RAM, unlimited, auto-evict oldest)
  │
  ├──→ uiQueueRef.current.push() (RAM, 500ms throttle → LiveMetricsContext)
  │
  └──→ dbBatchRef.current.push() (RAM, flush at 50 items OR 2s timer → SQLite)
```

### 5.4 UI Throttle (500ms)

```typescript
setInterval(() => {
  queued = uiQueueRef.current.splice(0)  // Lấy hết, clear queue
  for (p of queued) {
    // Update LiveMetricsContext for Hero display (fast RAM path)
    liveDevicesRef.current[deviceId] = {
      deviceId, deviceName, status: 'CONNECTED',
      metrics: { [metricTypeToLiveKey(p.metric_type)]: p.payload.value }
    }
  }
  setPayloadLog(prev => [...queued.reverse(), ...prev].slice(0, 120))
}, 500)
```

Mục đích: tránh re-render React quá nhiều lần khi BLE notify liên tục (VD: HR sensor gửi 1 sample/giây).

### 5.5 DB Batch Worker (2s / 50 items)

```typescript
setInterval(() => {
  flushDbBatch('timer')
}, 2000)

// Hoặc trigger ngay khi đạt 50 items
if (dbBatchRef.current.length >= 50) flushDbBatch('size')
```

**flushDbBatch flow:**
```typescript
async flushDbBatch(reason) {
  if (dbBatchFlushInFlightRef.current) return  // Mutex: chỉ 1 flush tại thời điểm
  if (reason === 'size' && dbBatchRef.current.length < 5) return

  batch = dbBatchRef.current.splice(0)  // Lấy batch, clear ref
  insertedCount = await store.batchInsert(batch)  // SQLite INSERT
  metricEventEmitter.emitNewPayloads(...)  // Trigger UI refresh
  syncOk = await syncManager.flushOnce()  // Drain → backend ngay
  // Log: "soLuongNhan={batch.length}, soLuongDaLuu={insertedCount}"
}
```

**Tại sao flush ngay sau khi insert?** Tránh chờ 60s sync tick khi network đã sẵn sàng. BLE data cần lên backend nhanh nhất có thể.

### 5.6 Connect flow chi tiết

```typescript
async connectById(deviceId) {
  1. liveDevicesRef[deviceId].status = 'CONNECTING'   // Hero UI update
  2. device = await bleService.connectAndDiscover(deviceId)  // FLOW 2
  3. connectedRef.current.set(device.id, device)
  4. upsertBleDevice({ deviceId, deviceName, serviceUuid })  // Backend persistence
  5. disconnectSub = bleService.onDeviceDisconnected(deviceId, async () => {
       // FLOW 4: auto-reconnect
       adapter.detachDevice(device.id)
       liveDevicesRef[deviceId].status = 'RECONNECTING'
       try {
         reconnected = await bleService.autoReconnect(deviceId)
         await adapter.attachToDevice(reconnected, pushPayload)
         liveDevicesRef[deviceId].status = 'CONNECTED'
       } catch {
         liveDevicesRef[deviceId].status = 'DISCONNECTED'
       }
     })
  6. startUiThrottle()
  7. startDbBatchWorker()
  8. adapter.attachToDevice(device, pushPayload)  // Attach GATT
  9. liveDevicesRef[deviceId].status = 'CONNECTED'
}
```

### 5.7 Disconnect flow

```typescript
async disconnect(deviceId?) {
  targets = deviceId ? [deviceId] : connectedRef.current.keys()
  for (id of targets) {
    adapter.detachDevice(id)           // Unsubscribe all GATT notifications
    disconnectSubByDeviceRef.remove() // Remove disconnect listener
    connectedRef.current.delete(id)
    liveDevicesRef[id].status = 'DISCONNECTED'
    bleService.disconnect(id)         // Native BLE disconnect
  }
  if (no more connected) {
    stopUiThrottle()
    stopDbBatchWorker()
  }
}
```

---

## 6. Sync Pipeline (SyncManager → Backend)

**File:** `shared/storage/SyncManager.ts`

### 6.1 Drain & Split

```typescript
batch = await store.drainForSync(100)  // SELECT id, device_id, ... WHERE synced_at IS NULL LIMIT 100

// Split theo device_id prefix
bleBatch   = batch.filter(i => !i.device_id.startsWith('healthkit:') && !i.device_id.startsWith('healthconnect:'))
hkBatch    = batch.filter(i => i.device_id.startsWith('healthkit:'))
hcBatch    = batch.filter(i => i.device_id.startsWith('healthconnect:'))
```

### 6.2 BLE Ingest mapping (`mapBleBatchToUnifiedIngestPayloadV1`)

- `source: 'BLE'`
- `idempotencyKey: 'ble-{sha256(batchSignature)}'`
- Observation: mỗi payload → 1 observation với `metricKey` snake_case, `unit` canonical
- `valueSource: 'gatt_characteristic'`, `measurementMethod: 'BLE_GATT_NOTIFY'`

### 6.3 HTTP response handling

| Backend Response | Hành động |
|---|---|
| `ACCEPTED` | `markSyncedAndDelete(dbIds)` — xóa vĩnh viễn |
| `PARTIAL` (all accepted) | `markSyncedAndDelete(dbIds)` |
| `PARTIAL` (some rejected) | Accepted → delete, Rejected → quarantine |
| `REJECTED` | `markRejectedAndMaybeQuarantine()` — quarantine tất cả |
| Network error | Tăng backoff, retry với jitter |

### 6.4 Backoff strategy

```typescript
baseBackoff = initialBackoffMs * 2^(consecutiveFailures - 1)  // 5s, 10s, 20s, 40s, 80s...
jitter = baseBackoff * (0.85 + random() * 0.3)
backoffMs = min(jitter, maxBackoffMs)  // max = 5 phút
```

Backoff state được **persist vào SQLite** (`sync_runtime_state` table) → survive app restart.

### 6.5 Unauthenticated guard

```typescript
if (!userId) {
  await store.markSyncedAndDelete(dbIds)  // Drop silently (not auth-required data)
  logSyncEvent('SKIP_UNAUTHENTICATED', { source, droppedCount })
}
```

---

## 7. SQLite Schema

**File:** `shared/storage/DatabaseSchema.ts`

```sql
CREATE TABLE payloads (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id       TEXT NOT NULL,
  device_name     TEXT,
  metric_type     TEXT NOT NULL,
  payload_json    TEXT NOT NULL,   -- JSON.stringify(BoraclePayload.payload)
  unit            TEXT,
  timestamp       INTEGER NOT NULL,
  synced_at       INTEGER,         -- NULL = chưa sync
  deleted_at      INTEGER,         -- NULL = chưa xóa
  retry_count     INTEGER DEFAULT 0,
  quarantine_at    INTEGER,         -- NULL = không cách ly
  quarantine_reason TEXT,
  last_error_code  TEXT,
  last_error_message TEXT,
  created_at      INTEGER DEFAULT (strftime('%s','now') * 1000),
  updated_at      INTEGER DEFAULT (strftime('%s','now') * 1000)
);

CREATE INDEX idx_payloads_unsynced ON payloads (synced_at, deleted_at, quarantine_at);
CREATE INDEX idx_payloads_device  ON payloads (device_id);
CREATE INDEX idx_payloads_metric  ON payloads (metric_type);
CREATE INDEX idx_payloads_timestamp ON payloads (timestamp);

CREATE TABLE sync_runtime_state (
  key    TEXT PRIMARY KEY,
  value_text TEXT,
  updated_at INTEGER
);
```

**Key indexes:**
- `idx_payloads_unsynced`: cho `drainForSync` — tìm nhanh rows chưa sync
- `idx_payloads_timestamp`: cho `selectOldestUnsyncedIds` (size cap enforcement)

---

## 8. MetricEventEmitter — Cross-layer UI sync

**File:** `shared/events/MetricEventEmitter.ts`

Khi `batchInsert` thành công → emit event → UI component đăng ký `onNewPayloads` sẽ tự động re-query SQLite để cập nhật dashboard:

```typescript
metricEventEmitter.emitNewPayloads({
  metricType: 'HEART_RATE',   // Hoặc 'all' để refresh tất cả
  timestamp: Date.now(),
  source: 'ble' | 'healthkit' | 'healthconnect'
})
```

---

## 9. Error Handling Matrix

| Error Type | Xử lý |
|---|---|
| BLE permission denied | `onError('Bluetooth permission denied')` → status = 'error' |
| Bluetooth not PoweredOn | `onError('Bluetooth chưa sẵn sàng')` → status = 'error' |
| GATT read failed | `onLog('read-failed: ...')` → tiếp tục, không crash |
| GATT notify benign error | `isBenignNotifyError` → bỏ qua, không log |
| `batchInsert` failed | Đưa batch trở lại queue → retry next flush cycle |
| Backend REJECTED | Quarantine rows, increment retry_count, backoff |
| Backend PARTIAL | Tách accepted/rejected → delete + quarantine riêng |
| DB not initialized | `getDatabase()` throws → batchInsert propagates error |

---

## 10. Capability Discovery System

**File:** `adapters/gatt/capabilities.ts`

```typescript
getPrimaryCapabilityTagForDevice(device) → CapabilityTag
```

Hệ thống capability tags cho phép:
- **Device fingerprinting:** Map service UUIDs → capability tags (VD: UUID 0x180D → `heart_rate_stream`)
- **Capability priority:** 30 tags được xếp thứ tự ưu tiên để hiển thị device icon/label phù hợp
- **Signal mapping:** Mỗi capability có `signals[]` để biết device hỗ trợ những metrics nào

---

## 11. Environment Variables

| Variable | Default | Mục đích |
|---|---|---|
| `EXPO_PUBLIC_SYNC_ENDPOINT` | `/processing/ingest/v1` | Backend ingest endpoint |
| `EXPO_PUBLIC_SYNC_INTERVAL_MS` | `60000` | SyncManager periodic tick |
| `EXPO_PUBLIC_SYNC_DB_MAX_SIZE_MB` | `64` | SQLite size cap |
| `EXPO_PUBLIC_SYNC_STORAGE_PRESSURE_POLICY` | `drop_oldest` | Size cap action |
