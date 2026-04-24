# Health Connect Stream — Technical Report

**Domain:** `domains/healthconnect/`
**Platform:** Android only (Health Connect là platform API của Google cho Android)
**SDK:** react-native-health-connect
**Last Updated:** 2026-04-25

---

## 1. Tổng Quan Kiến Trúc

Health Connect là API của Google cho phép app đọc dữ liệu sức khỏe từ nhiều app health/nutrition trên Android. Khác với BLE (real-time device streaming), Health Connect cung cấp dữ liệu đã được ghi bởi các app health (VD: Samsung Health, Google Fit) ở tốc độ "human-scale" — vài phút đến vài giờ giữa các measurements.

```
┌──────────────────────────────────────────────────────────────────┐
│  LAYER 1: SDK INITIALIZATION & PERMISSIONS                      │
│  ensureInitialized() → getSdkStatus() + initialize()             │
│  requestPermissions() → PERMISSION_RECORD_TYPES[]                 │
└──────────────────────────────────┬───────────────────────────────┘
                                   │ Permissions granted
┌──────────────────────────────────▼───────────────────────────────┐
│  LAYER 2: METRIC FETCHING (HealthConnect SDK)                  │
│  fetchLatestMetrics(daysBack)                                   │
│  → readRecords("HeartRate", timeRangeFilter)                   │
│  → readRecords("Steps", timeRangeFilter)                        │
│  → readRecords("BloodPressure", timeRangeFilter)               │
│  → readRecords("OxygenSaturation", timeRangeFilter)            │
│  → readRecords("Distance", timeRangeFilter)                    │
│  → → HealthConnectMetric[]                                     │
└──────────────────────────────────┬───────────────────────────────┘
                                   │ HealthConnectMetric[]
┌──────────────────────────────────▼───────────────────────────────┐
│  LAYER 3: ADAPTER MAPPING                                       │
│  UniversalHealthConnectAdapter.mapMetric()                        │
│  HealthConnectMetric → BoraclePayload                            │
│  device_id = 'healthconnect:android'                            │
│  metric_type canonicalization (HC type → backend metric key)     │
└──────────────────────────────────┬───────────────────────────────┘
                                   │ BoraclePayload[]
┌──────────────────────────────────▼───────────────────────────────┐
│  LAYER 4: SQLite PERSISTENCE (shared queue)                    │
│  batchInsert(payloads, { skipContractValidation: true })        │
│  → metricEventEmitter.emitNewPayloads(source: 'healthconnect')   │
│  → deduplicate bằng timestamp trong session (insertedDedupRef) │
└──────────────────────────────────┬───────────────────────────────┘
                                   │
┌──────────────────────────────────▼───────────────────────────────┐
│  LAYER 5: SYNC MANAGER DRAIN → BACKEND                        │
│  syncManager.flushOnce()                                        │
│  → drainForSync() → filter device_id.startsWith('healthconnect:')│
│  → mapHCBatchToUnifiedIngestPayloadV1()                        │
│  → POST /processing/ingest/v1                                   │
│  → markSyncedAndDelete() / quarantine                           │
└──────────────────────────────────────────────────────────────────┘
```

**Key differences vs BLE:**
- Health Connect **không real-time**: data được health apps ghi trước, app chỉ đọc lại
- Health Connect **batched by time range**: query theo `daysBack` ngày, không phải continuous stream
- Health Connect **shared queue**: dùng chung SQLite + SyncManager với BLE và HealthKit
- Health Connect **no SQLite contract validation**: HC metric types không có trong `BORACLE_PAYLOAD_CONTRACTS` → bypass validation

---

## 2. HealthConnectService — SDK Abstraction

**File:** `services/HealthConnectService.ts`

### 2.1 Singleton pattern

```typescript
export const healthConnectService = new HealthConnectService();
```

Là singleton được import trực tiếp bởi `useHealthConnectStream`. Dùng singleton thay vì hook-scoped instance vì:
- SDK `initialize()` chỉ nên gọi 1 lần trong app lifetime
- Permission state nên shared giữa các components

### 2.2 SDK initialization flow

```typescript
private async ensureInitialized(): Promise<boolean> {
  if (this.isInitialized) return true           // Cache
  if (this.initPromise) return this.initPromise  // Wait for in-flight init

  this.initPromise = (async () => {
    sdkStatus = await getSdkStatus()           // Check Health Connect app installed?
    if (sdkStatus !== SDK_AVAILABLE) {         // 3 = AVAILABLE
      if (sdkStatus === SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
        // Health Connect app chưa cài hoặc outdated → mở Play Store
      }
      return false
    }
    initialized = await initialize()          // Initialize SDK
    return initialized
  })()

  return this.initPromise
}
```

**SdkAvailabilityStatus values:**
- `SDK_AVAILABLE` (3): Health Connect app đã cài và hoạt động
- `SDK_UNAVAILABLE_PROVIDABLE_UPDATE_REQUIRED` (2): Health Connect app cần update/cài
- `SDK_UNAVAILABLE` (1): Không khả dụng trên thiết bị này

### 2.3 Permission model

```typescript
const PERMISSION_RECORD_TYPES = [
  'HeartRate',
  'BloodPressure',
  'OxygenSaturation',
  'Steps',
  'ActiveCaloriesBurned',
  'Distance',
] as const
```

Mỗi permission là một `Permission` object:
```typescript
{ accessType: 'read', recordType: 'HeartRate' }
```

**Tại sao 'read' accessType?** Health Connect dùng accessType cho phân biệt read vs write. Hiện tại app chỉ đọc.

**Fallback khi permission bị từ chối:**
```typescript
if (!anyGranted) {
  // Dialog bị block hoặc HC không nhận diện app
  // → Mở HC settings để user grant thủ công
  await tryOpenSettingsFallback('permission-not-granted')
}
```

### 2.4 fetchLatestMetrics — Metric fetching

```typescript
async fetchLatestMetrics(daysBack = 1): Promise<HealthConnectMetric[]> {
  ready = await ensureInitialized()
  if (!ready) return []

  now = Date.now()
  rangeStart = now - max(1, daysBack) * 24 * 60 * 60 * 1000

  // Fetch từng record type riêng biệt
  metrics: HealthConnectMetric[] = []

  // HEART RATE
  heartRateData = await readRecords('HeartRate', {
    timeRangeFilter: { operator: 'between', startTime, endTime }
  })
  if (heartRateData?.records?.length > 0) {
    latest = heartRateData.records.at(-1)
    metrics.push({
      type: 'HEART_RATE',
      value: latestHR.samples?.[0]?.beatsPerMinute || 0,
      unit: 'bpm',
      timestamp: new Date(latestHR.endTime ?? latestHR.startTime).getTime(),
      source: 'Health Connect'
    })
  }

  // STEPS (lấy bản ghi cuối cùng)
  stepsData = await readRecords('Steps', {...})
  if (stepsData?.records?.length > 0) {
    latest = stepsData.records.at(-1)
    metrics.push({
      type: 'STEPS',
      value: latestSteps.count || 0,
      unit: 'steps',
      timestamp: new Date(latestSteps.endTime ?? latestSteps.startTime).getTime(),
      source: 'Health Connect'
    })
  }

  // BLOOD PRESSURE
  bpData = await readRecords('BloodPressure', {...})
  if (bpData?.records?.length > 0) {
    latest = bpData.records.at(-1)
    metrics.push({
      type: 'BLOOD_PRESSURE',
      value: latestBP.systolic?.inMillimetersOfMercury || 0,
      unit: 'mmHg',
      timestamp: new Date(latestBP.time).getTime(),
      source: 'Health Connect'
    })
  }

  // OXYGEN SATURATION
  spo2Data = await readRecords('OxygenSaturation', {...})
  if (spo2Data?.records?.length > 0) {
    latest = spo2Data.records.at(-1)
    // HC trả percentage dạng 0.95 (= 95%), cần nhân 100
    spo2Value = latestSpo2.percentage <= 1
      ? latestSpo2.percentage * 100
      : latestSpo2.percentage
    metrics.push({ type: 'SPO2', value: spo2Value, unit: '%', ... })
  }

  // DISTANCE
  distanceData = await readRecords('Distance', {...})
  if (distanceData?.records?.length > 0) {
    latest = distanceData.records.at(-1)
    metrics.push({
      type: 'DISTANCE',
      value: latestDistance.distance?.inMeters || 0,
      unit: 'meters',
      source: 'Health Connect'
    })
  }

  this.metrics = metrics
  this.lastSyncTime = Date.now()
  return metrics
}
```

**Key implementation details:**
- Lấy **bản ghi cuối cùng** của mỗi record type (`.at(-1)`)
- Heart rate: lấy `samples[0]?.beatsPerMinute` (latest sample trong record)
- SpO2: HC SDK trả giá trị dạng `0.95` (0-1 range) → nhân 100 để thành `%`
- Distance: dùng `distance?.inMeters` (HC SDK trả `Quantity` object với unit)
- Mỗi record type wrapped trong `try/catch riêng` → 1 type lỗi không ảnh hưởng các type khác

### 2.5 Type definitions

```typescript
export type HealthConnectMetric = {
  type: 'HEART_RATE' | 'BLOOD_PRESSURE' | 'SPO2' | 'STEPS' | 'CALORIES' | 'DISTANCE'
  value: number
  unit: string
  timestamp: number    // Unix ms
  source?: string
}

export type SyncStatus = 'idle' | 'syncing' | 'success' | 'error'
```

---

## 3. UniversalHealthConnectAdapter — HC → BoraclePayload

**File:** `adapters/UniversalHealthConnectAdapter.ts`

### 3.1 Mapping logic

```typescript
static mapMetric(metric: HealthConnectMetric): BoraclePayload {
  const { metric_type, unit, value } = this.resolveMetricTypeAndUnit(metric)

  return {
    device_id: 'healthconnect:android',         // Prefix để SyncManager nhận diện
    device_name: 'Health Connect (Android)',
    metric_type: metric_type as any,           // Canonical type
    payload: {
      value,
      secondary_values: {
        source: metric.source ?? 'Health Connect',
        original_type: metric.type              // Giữ lại HC type gốc
      }
    },
    unit: unit as any,
    timestamp: metric.timestamp               // Giữ nguyên timestamp từ HC record
  }
}
```

### 3.2 Type canonicalization

```typescript
private static resolveMetricTypeAndUnit(metric): { metric_type, unit, value } {
  switch (metric.type) {
    case 'HEART_RATE':
      return { metric_type: 'HEART_RATE', unit: 'bpm', value: Math.round(metric.value) }
    case 'BLOOD_PRESSURE':
      // HC trả systolic; diastolic/map ở secondary_values
      return { metric_type: 'BLOOD_PRESSURE_SYSTOLIC', unit: 'mmHg', value: metric.value }
    case 'SPO2':
      return { metric_type: 'SPO2', unit: '%', value: metric.value }
    case 'STEPS':
      return { metric_type: 'STEP_COUNT', unit: 'count', value: Math.round(metric.value) }
    case 'CALORIES':
      return { metric_type: 'ACTIVE_ENERGY_BURNED', unit: 'kcal', value: Math.round(metric.value) }
    case 'DISTANCE':
      return { metric_type: 'DISTANCE_WALKING_RUNNING', unit: 'm', value: Math.round(metric.value) }
    default:
      // Fallback: giữ nguyên type và unit
      return { metric_type: metric.type, unit: metric.unit, value: metric.value }
  }
}
```

**Lưu ý Blood Pressure:** HC `BloodPressure` record có cả `systolic` và `diastolic`, nhưng hiện tại chỉ lấy `systolic` value. Diastolic và MAP nên được thêm vào `secondary_values` trong tương lai.

---

## 4. useHealthConnectStream — React Hook

**File:** `hooks/useHealthConnectStream.ts`

### 4.1 Scheduling

```typescript
const HC_POLL_MS_DEFAULT = 5 * 60 * 1000   // 5 phút
const MIN_FOREGROUND_REFETCH_MS = 60 * 1000 // 1 phút
```

**Tại sao 5 phút?** Health Connect data được health apps ghi với tần suất "human-scale" (vài phút đến vài giờ). Poll 5 phút là đủ để capture hầu hết thay đổi mà không gây spam.

### 4.2 Initialization effect

```typescript
useEffect(() => {
  const init = async () => {
    hasPermission = await healthConnectService.hasPermissions()
    isAuthorizedRef.current = hasPermission

    if (hasPermission) {
      await performHcFetch(false)  // Sync ngay khi init (manual, không phải auto)

      // Bắt đầu auto-poll
      pollTimerRef.current = setInterval(() => {
        performHcFetch(true)  // isAuto = true
      }, pollEveryMs)
    }
  }
  init()
}, [pollEveryMs, performHcFetch])
```

### 4.3 Foreground resume handling

```typescript
AppState.addEventListener('change', async (nextState) => {
  if (prevState.match(/inactive|background/) && nextState === 'active') {
    pendingSettingsReturnRef.current = false
    hasPermission = await healthConnectService.hasPermissions()

    if (!isAuthorizedRef.current && hasPermission) {
      // User quay lại sau khi grant permission trong HC settings
      isAuthorizedRef.current = true
      await performHcFetch(false)
      startPollTimer()
      return
    }

    if (hasPermission) {
      // Refetch nếu đã đủ thời gian kể từ lần fetch trước
      elapsed = Date.now() - lastHcFetchAtRef.current
      if (elapsed >= MIN_FOREGROUND_REFETCH_MS) {
        performHcFetch(true)
      }
    }
  }
})
```

**Scenario:** User mở app → check permission → mở Health Connect settings → grant → quay lại app → foreground resume → `hasPermissions()` trả `true` → trigger sync.

### 4.4 performHcFetch — Core fetch logic

```typescript
async performHcFetch(isAuto = false) {
  if (!isAuthorizedRef.current) return

  freshMetrics = await healthConnectService.fetchLatestMetrics()

  if (freshMetrics.length === 0) {
    setSyncLog(prev => [..., { status: 'no_data', count: 0 }])
    return
  }

  // Map HC → BoraclePayload
  newPayloadsForSqlite = []
  for (metric of freshMetrics) {
    payload = UniversalHealthConnectAdapter.mapMetric(metric)

    // Session dedup: chỉ insert nếu timestamp > last inserted của type này
    prevTs = insertedDedupRef.current[metric.type] ?? 0
    if (payload.timestamp > prevTs) {
      insertedDedupRef.current[metric.type] = payload.timestamp
      newPayloadsForSqlite.push(payload)
    }
  }

  if (newPayloadsForSqlite.length === 0) {
    setSyncLog(prev => [..., { status: 'skipped', count: 0 }])
    return
  }

  // ── Write to SQLite ──
  await store.batchInsert(newPayloadsForSqlite, { skipContractValidation: true })

  // Emit cho UI refresh
  for (metricType of unique(newPayloadsForSqlite)) {
    metricEventEmitter.emitNewPayloads({ metricType, source: 'healthconnect' })
  }

  // ── Drain to backend ──
  syncOk = await syncManager.flushOnce()

  // Log: "[AUTO-POLL] [HealthConnect] flush batch → SQLite: {len} pending: {n} quarantine: {n}"
  setSyncLog(prev => [..., {
    status: syncOk ? 'success' : 'error',
    count: newPayloadsForSqlite.length,
    error: syncOk ? undefined : 'pending=X, quarantine=Y'
  }])
}
```

### 4.5 requestSync — Manual sync

```typescript
async requestSync(options?: { daysBack?: number }) {
  // 1. Kiểm tra/ request permission
  authorized = isAuthorized
  if (!authorized) {
    authorized = await healthConnectService.requestPermissions()
    if (!authorized) {
      if (pendingSettingsReturnRef.current) {
        // User từ chối hoàn toàn → mở HC settings
        setError('Opening Health Connect settings...')
        return
      }
    }
  }

  // 2. Fetch với daysBack tùy chỉnh (mặc định 1 ngày)
  freshMetrics = await healthConnectService.fetchLatestMetrics(daysBack)

  // 3. Map + dedup + insert + flush
  //  (cùng logic với performHcFetch)
}
```

### 4.6 State shape

```typescript
export type HealthConnectStreamState = {
  isAuthorized: boolean
  metrics: HealthConnectMetric[]       // HealthConnectMetric[] gốc (cho debug UI)
  lastSyncTime: number | null
  syncStatus: 'idle' | 'syncing' | 'success' | 'error'
  isLoading: boolean
  error: string | null
  requestSync: (options?: { daysBack?: number }) => Promise<void>
  syncLog: SyncLogEntry[]             // max 30 entries
}

export type SyncLogEntry = {
  ts: number
  status: 'success' | 'error' | 'skipped' | 'no_data'
  count: number
  error?: string
}
```

---

## 5. SyncManager Integration

**File:** `shared/storage/SyncManager.ts` + `shared/ingest/hcIngestMapper.ts`

### 5.1 Health Connect routing

```typescript
hcBatch = batch.filter(item => item.device_id.startsWith('healthconnect:'))
// hcBatch được xử lý riêng trong vòng for (group of groups)
```

### 5.2 HC Batch → UnifiedIngestPayloadV1

```typescript
// Trong SyncManager.flushInternal()
if (group.source === 'HEALTH_CONNECT') {
  mapped = await mapHCBatchToUnifiedIngestPayloadV1(group.data, syncOptions)
}
```

**hcIngestMapper mapHCBatchToUnifiedIngestPayloadV1:**

```typescript
async function mapHCBatchToUnifiedIngestPayloadV1(batch, options) {
  // Observation mapping: mỗi BoraclePayload → 1 UnifiedIngestObservation
  observationResults = await Promise.all(batch.map(item => mapObservationFromPayload(item)))

  // Metric key canonicalization (HC type → backend snake_case key)
  metricKey = mapHCMetricKeyFromPayload(item.metric_type)
  // HEART_RATE → heart_rate
  // BLOOD_PRESSURE_SYSTOLIC → blood_pressure
  // STEP_COUNT → steps
  // ACTIVE_ENERGY_BURNED → active_calories
  // DISTANCE_WALKING_RUNNING → distance
  // SPO2 → spo2

  // Unit canonicalization (app unit → backend canonical unit)
  unit = mapUnitFromPayload(item.unit)
  // bpm → BPM, % → PERCENT, mmHg → MMHG, kcal → KCAL, m → METER, count → COUNT

  // Idempotency key
  idempotencyKey = `hc-${sha256(batchSignature)}`
  envelopeId = uuidFromHexHash(sha256(`${userId}:${batchSignature}`))

  return {
    envelope: {
      source: 'HEALTH_CONNECT',
      sourceVersion: `healthconnect-adapter-${appVersion}`,
      observations: [...],
      syncContext: {
        syncMode: options.syncMode ?? 'BATCH',
        measurementMethod: 'SYSTEM_API',
        valueSource: 'health_connect_sdk',
        dataQuality: 'HIGH'
      }
    },
    observationDbIdByObservationId  // map observation → SQLite row id
  }
}
```

### 5.3 Unauthenticated guard

```typescript
if (!userId) {
  // Health data không yêu cầu auth strict (offline-first)
  // → Drop silently thay vì quarantine
  await store.markSyncedAndDelete(dbIds)
  logSyncEvent('SKIP_UNAUTHENTICATED', { source: 'HEALTH_CONNECT' })
  continue
}
```

Khác với BLE (có thể sensitive), Health Connect data từ system API được coi là less sensitive → drop khi chưa auth.

---

## 6. Dedup Strategy

### 6.1 Session-level dedup (useHealthConnectStream)

```typescript
insertedDedupRef = useRef<Record<string, number>>({})

// Trong performHcFetch
prevTs = insertedDedupRef.current[metric.type] ?? 0
if (payload.timestamp > prevTs) {
  insertedDedupRef.current[metric.type] = payload.timestamp
  newPayloadsForSqlite.push(payload)
}
```

**Điều kiện:** `timestamp > prevTs` (strictly greater)

**Tại sao dùng `>` thay vì `>=`?** Nếu health app ghi cùng 1 sample 2 lần với cùng timestamp, chỉ giữ bản đầu tiên.

**Session-only:** `insertedDedupRef` reset khi app restart → các samples từ background tasks không bị skip.

### 6.2 SQLite-level persistence

Dữ liệu đã insert vào SQLite tồn tại độc lập với session. `drainForSync` SELECT theo `synced_at IS NULL` → những rows đã sync sẽ không bị drain lại.

---

## 7. Error Handling

| Scenario | Behavior |
|---|---|
| Health Connect app chưa cài | `sdkStatus !== SDK_AVAILABLE` → `tryOpenSettingsFallback` → open Play Store |
| SDK init fail | `initialize()` returns false → return empty array |
| 1 record type fetch lỗi | `try/catch` riêng → bỏ qua type đó, tiếp tục các type khác |
| Không có permission | `hasPermissions()` returns false → skip sync, show error |
| User từ chối permission | Mở HC settings → `pendingSettingsReturnRef = true` → wait for foreground resume |
| fetchLatestMetrics throws | `catch` → setError → syncStatus = 'error' |
| batchInsert fails | Error propagate → `syncLog` ghi 'error' |
| Backend REJECTED | Quarantine trong SyncManager |

---

## 8. Metric Types Supported

| HealthConnectMetric.type | BoraclePayload.metric_type | Unit | Backend metric_key |
|---|---|---|---|
| `HEART_RATE` | `HEART_RATE` | `bpm` | `heart_rate` |
| `BLOOD_PRESSURE` | `BLOOD_PRESSURE_SYSTOLIC` | `mmHg` | `blood_pressure` |
| `SPO2` | `SPO2` | `%` | `spo2` |
| `STEPS` | `STEP_COUNT` | `count` | `steps` |
| `CALORIES` | `ACTIVE_ENERGY_BURNED` | `kcal` | `active_calories` |
| `DISTANCE` | `DISTANCE_WALKING_RUNNING` | `m` | `distance` |

---

## 9. SDK Availability Status Reference

| Constant | Value | Meaning |
|---|---|---|
| `SDK_AVAILABLE` | 3 | Health Connect installed and functional |
| `SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED` | 2 | Health Connect missing or outdated — update required |
| `SDK_UNAVAILABLE` | 1 | Not available on this device |

---

## 10. Platform-specific Notes

- **Android only:** Health Connect là Google API, không có trên iOS
- **minSdkVersion:** Yêu cầu Android 6.0+ (API 23)
- **Health Connect app:** Người dùng phải cài Health Connect app từ Play Store
- **Multi-app access:** Nhiều app có thể đọc cùng nguồn dữ liệu Health Connect
- **Data source tracking:** `metric.source` giữ tên app nguồn (VD: "Samsung Health")
