# HealthKit Stream — Technical Report

**Domain:** `domains/healthkit/`
**Platform:** iOS only (Apple HealthKit là framework của Apple cho iOS)
**SDK:** @kingstinct/react-native-healthkit
**Last Updated:** 2026-04-25

---

## 1. Tổng Quan Kiến Trúc

Apple HealthKit là framework của Apple cho phép app đọc/ghi dữ liệu sức khỏe từ Health app trên iPhone. Tương tự Health Connect (Android), HealthKit cung cấp dữ liệu đã được ghi bởi các app health (VD: Apple Health, Strong, MyFitnessPal) — không phải real-time device stream như BLE.

Kiến trúc của HealthKit **gần như đồng nhất** với Health Connect (Android), chỉ khác ở tầng SDK và platform-specific adapter.

```
┌──────────────────────────────────────────────────────────────────┐
│  LAYER 1: AUTHORIZATION                                        │
│  useHealthkitAuthorization() → AuthorizationStatus               │
│  grantPermission() → requestAuthorization()                        │
└──────────────────────────────────┬───────────────────────────────┘
                                   │ Authorized
┌──────────────────────────────────▼───────────────────────────────┐
│  LAYER 2: METRIC FETCHING (HealthKit API)                     │
│  getMostRecentQuantitySample(typeId, unit)                       │
│  → HealthKitQuantitySample[] (1 sample mỗi loại)                 │
│  QUANTITY_TYPES[] = 20 loại metrics                              │
└──────────────────────────────────┬───────────────────────────────┘
                                   │ HealthKitQuantitySample[]
┌──────────────────────────────────▼───────────────────────────────┐
│  LAYER 3: ADAPTER MAPPING                                       │
│  UniversalHealthKitAdapter.mapQuantitySample()                    │
│  HealthKitQuantitySample → BoraclePayload                          │
│  device_id = 'healthkit:{deviceName}' | 'healthkit:ios'           │
└──────────────────────────────────┬───────────────────────────────┘
                                   │ BoraclePayload[]
┌──────────────────────────────────▼───────────────────────────────┐
│  LAYER 4: SQLite PERSISTENCE (shared queue)                   │
│  batchInsert(payloads, { skipContractValidation: true })           │
│  → metricEventEmitter.emitNewPayloads(source: 'healthkit')         │
│  → deduplicate bằng timestamp trong session (insertedDedupRef)  │
└──────────────────────────────────┬───────────────────────────────┘
                                   │
┌──────────────────────────────────▼───────────────────────────────┐
│  LAYER 5: SYNC MANAGER DRAIN → BACKEND                      │
│  syncManager.flushOnce()                                        │
│  → drainForSync() → filter device_id.startsWith('healthkit:')  │
│  → mapHealthKitBatchToUnifiedIngestPayloadV1()                 │
│  → POST /processing/ingest/v1                                  │
│  → markSyncedAndDelete() / quarantine                          │
└─────────────────────────────────────────────────────────────────┘
```

**Đặc điểm quan trọng:**
- **Auto-poll 5 giây:** HealthKit data thay đổi thường xuyên hơn Health Connect → poll ngắn hơn (5s vs 5 min)
- **20 metric types:** Nhiều hơn Health Connect (6 types)
- **UI log always updated:** Mọi sample đều vào `payloadLog` để hiển thị Latest Realtime Metrics, không chỉ những sample được insert SQLite
- **No direct bypass path:** Tất cả HC data đi qua `UniversalHealthConnectAdapter.mapMetric()` → không có direct path để bypass adapter

---

## 2. Authorization Flow

### 2.1 useHealthkitAuthorization hook

```typescript
const [authorizationStatusMap, requestAuthorization] = useHealthkitAuthorization({
  toRead: QUANTITY_TYPES as any[]
})
```

`@kingstinct/react-native-healthkit` cung cấp hook trả về:
- `authorizationStatusMap`: Object map từ typeId → AuthorizationStatus
- `requestAuthorization`: Function để trigger permission dialog

### 2.2 Authorization status check

```typescript
useEffect(() => {
  let auth = false
  if (authorizationStatusMap && typeof authorizationStatusMap === 'object') {
    // Kiểm tra tất cả entries
    auth = Object.entries(authorizationStatusMap).some(
      ([key, val]) =>
        val === AuthorizationStatus.sharingAuthorized ||  // enum value
        val === 2                                        // numeric fallback
    )
  } else if (authorizationStatusMap === 2) {
    // Trường hợp numeric literal
    auth = true
  }
  setIsAuthorized(auth)
}, [authorizationStatusMap])
```

**Tại sao 2 cách check?** `AuthorizationStatus.sharingAuthorized` là enum value, nhưng bridge có thể trả về raw numeric `2`. Check cả 2 đảm bảo không miss authorization.

### 2.3 grantPermission

```typescript
const grantPermission = useCallback(async () => {
  setStatus('fetching')
  await requestAuthorization()       // Trigger iOS HealthKit permission dialog
  setTimeout(() => setStatus('idle'), 1000)
}, [requestAuthorization])
```

**iOS Permission dialog:** iOS sẽ hiển thị danh sách các health metric types mà app muốn đọc. User chọn "Choose Selected Health Data" hoặc "Select All".

---

## 3. UniversalHealthKitAdapter — HK → BoraclePayload

**File:** `adapters/UniversalHealthKitAdapter.ts`

### 3.1 Supported metric types (20 loại)

```typescript
export const QUANTITY_TYPES: HKQuantityTypeIdentifier[] = [
  'HKQuantityTypeIdentifierHeartRate',
  'HKQuantityTypeIdentifierBloodPressureSystolic',
  'HKQuantityTypeIdentifierBloodPressureDiastolic',
  'HKQuantityTypeIdentifierOxygenSaturation',
  'HKQuantityTypeIdentifierBodyTemperature',
  'HKQuantityTypeIdentifierRespiratoryRate',
  'HKQuantityTypeIdentifierBodyMass',
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
  'HKQuantityTypeIdentifierDistanceCycling',
  'HKQuantityTypeIdentifierActiveEnergyBurned',
  'HKQuantityTypeIdentifierBasalEnergyBurned',
  'HKQuantityTypeIdentifierFlightsClimbed',
  'HKQuantityTypeIdentifierHeartRateVariabilitySDNN',
  'HKQuantityTypeIdentifierRestingHeartRate',
  'HKQuantityTypeIdentifierWalkingHeartRateAverage',
  'HKQuantityTypeIdentifierBloodGlucose',
  'HKQuantityTypeIdentifierHeight',
  'HKQuantityTypeIdentifierLeanBodyMass',
  'HKQuantityTypeIdentifierBodyFatPercentage',
  'HKQuantityTypeIdentifierBodyMassIndex',
  'HKQuantityTypeIdentifierAppleExerciseTime',
]
```

### 3.2 mapQuantitySample

```typescript
static mapQuantitySample(typeId: string, sample: HealthKitQuantitySample): BoraclePayload {
  timestampMs = new Date(sample.startDate).getTime()

  // Device name từ sample.device.name → phần trong device_id
  deviceIdRaw = sample.device?.name
    ? sample.device.name.toLowerCase().replace(/[^a-z0-9]/g, '_')
    : 'ios'
  device_id = `healthkit:${deviceIdRaw}`  // VD: healthkit:apple_watch, healthkit:ios

  deviceName = sample.device?.name
    ? `${sample.device.name} (${sample.device.model || 'Unknown'})`
    : 'Apple Health'

  const { metric_type, unit, value } = this.resolveMetricTypeAndUnit(typeId, sample.quantity)

  return {
    device_id,           // 'healthkit:{name}' hoặc 'healthkit:ios'
    device_name: deviceName,
    metric_type,
    payload: {
      value,
      secondary_values: {
        vendor_metric_key: typeId,           // HK type identifier
        sensor_type: sample.device?.model || 'system_api',
        hk_end_date: sample.endDate,
        hk_was_user_entered: sample.metadata?.HKWasUserEntered === true,
        ...sample.metadata                   // Spread all HK metadata
      },
      raw_bytes: ''                           // Legacy field
    },
    unit,
    timestamp: Number.isNaN(timestampMs) ? Date.now() : timestampMs
  }
}
```

### 3.3 Type resolution (20 mappings)

```typescript
private static resolveMetricTypeAndUnit(typeId, rawValue): { metric_type, unit, value } {
  switch (typeId) {
    // === VITAL SIGNS ===
    case 'HKQuantityTypeIdentifierHeartRate':
      return { metric_type: 'HEART_RATE', unit: 'bpm', value: Math.round(rawValue) }
    case 'HKQuantityTypeIdentifierRestingHeartRate':
      return { metric_type: 'RESTING_HEART_RATE', unit: 'bpm', value: Math.round(rawValue) }
    case 'HKQuantityTypeIdentifierWalkingHeartRateAverage':
      return { metric_type: 'WALKING_HEART_RATE_AVERAGE', unit: 'bpm', value: Math.round(rawValue) }
    case 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN':
      return { metric_type: 'HEART_RATE_VARIABILITY_SDNN', unit: 'ms', value: Number(rawValue.toFixed(2)) }

    // === BLOOD PRESSURE ===
    case 'HKQuantityTypeIdentifierBloodPressureSystolic':
      return { metric_type: 'BLOOD_PRESSURE_SYSTOLIC', unit: 'mmHg', value: rawValue }
    case 'HKQuantityTypeIdentifierBloodPressureDiastolic':
      return { metric_type: 'BLOOD_PRESSURE_DIASTOLIC', unit: 'mmHg', value: rawValue }

    // === BODY METRICS ===
    case 'HKQuantityTypeIdentifierOxygenSaturation':
      // HK trả giá trị dạng 0.95 (= 95%), cần nhân 100
      return { metric_type: 'SPO2', unit: '%', value: Number((rawValue * 100).toFixed(1)) }
    case 'HKQuantityTypeIdentifierBodyTemperature':
      return { metric_type: 'TEMPERATURE', unit: 'Celsius', value: Number(rawValue.toFixed(2)) }
    case 'HKQuantityTypeIdentifierRespiratoryRate':
      return { metric_type: 'RESPIRATION_RATE', unit: 'br/min', value: Math.round(rawValue) }
    case 'HKQuantityTypeIdentifierBodyMass':
      return { metric_type: 'WEIGHT', unit: 'kg', value: Number(rawValue.toFixed(2)) }
    case 'HKQuantityTypeIdentifierLeanBodyMass':
      return { metric_type: 'LEAN_BODY_MASS', unit: 'kg', value: Number(rawValue.toFixed(2)) }
    case 'HKQuantityTypeIdentifierBodyFatPercentage':
      return { metric_type: 'BODY_FAT_PERCENTAGE', unit: '%', value: Number((rawValue * 100).toFixed(1)) }
    case 'HKQuantityTypeIdentifierHeight':
      return { metric_type: 'HEIGHT', unit: 'raw', value: Number(rawValue.toFixed(2)) }
    case 'HKQuantityTypeIdentifierBodyMassIndex':
      return { metric_type: 'BODY_MASS_INDEX', unit: 'raw', value: Number(rawValue.toFixed(1)) }

    // === ACTIVITY ===
    case 'HKQuantityTypeIdentifierStepCount':
      return { metric_type: 'STEP_COUNT', unit: 'count', value: Math.round(rawValue) }
    case 'HKQuantityTypeIdentifierDistanceWalkingRunning':
      return { metric_type: 'DISTANCE_WALKING_RUNNING', unit: 'm', value: Math.round(rawValue) }
    case 'HKQuantityTypeIdentifierDistanceCycling':
      return { metric_type: 'DISTANCE_CYCLING', unit: 'm', value: Math.round(rawValue) }
    case 'HKQuantityTypeIdentifierFlightsClimbed':
      return { metric_type: 'FLIGHTS_CLIMBED', unit: 'count', value: Math.round(rawValue) }
    case 'HKQuantityTypeIdentifierActiveEnergyBurned':
      return { metric_type: 'ACTIVE_ENERGY_BURNED', unit: 'kcal', value: Math.round(rawValue) }
    case 'HKQuantityTypeIdentifierBasalEnergyBurned':
      return { metric_type: 'BASAL_ENERGY_BURNED', unit: 'kcal', value: Math.round(rawValue) }
    case 'HKQuantityTypeIdentifierAppleExerciseTime':
      return { metric_type: 'EXERCISE_TIME', unit: 'raw', value: Math.round(rawValue) }

    // === CLINICAL ===
    case 'HKQuantityTypeIdentifierBloodGlucose':
      return { metric_type: 'BLOOD_GLUCOSE', unit: 'mg/dL', value: Number(rawValue.toFixed(1)) }

    default:
      return { metric_type: typeId, unit: 'raw', value: rawValue }
  }
}
```

### 3.4 Unit mapping

```typescript
static getAppleHealthUnitForType(typeId): string | undefined {
  switch (typeId) {
    case 'HKQuantityTypeIdentifierHeartRate':
    case 'HKQuantityTypeIdentifierRestingHeartRate':
    case 'HKQuantityTypeIdentifierWalkingHeartRateAverage':
      return 'count/min'
    case 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN':
      return 'ms'
    case 'HKQuantityTypeIdentifierBloodPressureSystolic':
    case 'HKQuantityTypeIdentifierBloodPressureDiastolic':
      return 'mmHg'
    case 'HKQuantityTypeIdentifierBloodGlucose':
      return 'mg/dL'
    case 'HKQuantityTypeIdentifierOxygenSaturation':
      return '%'
    case 'HKQuantityTypeIdentifierBodyTemperature':
      return 'degC'
    case 'HKQuantityTypeIdentifierActiveEnergyBurned':
    case 'HKQuantityTypeIdentifierBasalEnergyBurned':
      return 'kcal'
    case 'HKQuantityTypeIdentifierRespiratoryRate':
      return 'count/min'
    case 'HKQuantityTypeIdentifierBodyMass':
    case 'HKQuantityTypeIdentifierLeanBodyMass':
      return 'kg'
    case 'HKQuantityTypeIdentifierBodyFatPercentage':
      return '%'
    case 'HKQuantityTypeIdentifierBodyMassIndex':
      return undefined   // Không có unit cho BMI
    case 'HKQuantityTypeIdentifierStepCount':
      return 'count'
    case 'HKQuantityTypeIdentifierDistanceWalkingRunning':
    case 'HKQuantityTypeIdentifierDistanceCycling':
      return 'm'
    case 'HKQuantityTypeIdentifierFlightsClimbed':
      return 'count'
    case 'HKQuantityTypeIdentifierHeight':
      return 'm'
    case 'HKQuantityTypeIdentifierAppleExerciseTime':
      return 'min'
    default:
      return undefined
  }
}
```

---

## 4. useHealthKitEdgeStream — React Hook

**File:** `hooks/useHealthKitEdgeStream.ts`

### 4.1 Auto-poll

```typescript
useEffect(() => {
  if (!isAuthorized) return
  const autoFetchPoll = setInterval(() => {
    fetchLatestData(true)   // isAuto = true
  }, 5000)                 // 5 GIÂY — ngắn hơn HC (5 phút)
  return () => clearInterval(autoFetchPoll)
}, [isAuthorized, fetchLatestData])
```

**Tại sao 5 giây?** iPhone có nhiều background processes ghi vào HealthKit (Apple Watch sync, workout apps) → data thay đổi thường xuyên hơn Android → cần poll ngắn hơn để capture kịp thời.

### 4.2 fetchLatestData — Core logic

```typescript
async fetchLatestData(isAuto = false) {
  if (!isAuthorized) {
    if (!isAuto) setErrorMessage('Chưa có quyền Apple Health...')
    return
  }

  uiPayloads = []         // Tất cả samples — vào UI log
  newPayloadsForSqlite = [] // Chỉ samples đã deduplicate — vào SQLite

  for (typeId of QUANTITY_TYPES) {           // 20 loại
    try {
      unit = UniversalHealthKitAdapter.getAppleHealthUnitForType(typeId)
      sample = await getMostRecentQuantitySample(typeId, unit)  // Gọi HK API

      if (sample) {
        payload = UniversalHealthKitAdapter.mapQuantitySample(typeId, sample)

        // === LUÔN thêm vào UI log ===
        uiPayloads.push(payload)

        // === DEDUP cho SQLite ===
        dedupKey = `${typeId}:${payload.timestamp}:${payload.payload.value}`
        prevTs = insertedDedupRef.current[typeId]?.ts ?? 0
        if (payload.timestamp > prevTs) {     // FIXED: dùng > thay vì >=
          insertedDedupRef.current[typeId] = { ts: payload.timestamp, key: dedupKey }
          newPayloadsForSqlite.push(payload)
        }
      }
    } catch (e: any) {
      // Ignore API limits hoặc unit mismatch crashes
    }
  }

  // UI log: luôn cập nhật
  if (uiPayloads.length > 0) {
    setPayloadLog(prev => [...uiPayloads, ...prev].slice(0, 350))
  }

  if (newPayloadsForSqlite.length > 0) {
    insertedCount = await store.batchInsert(newPayloadsForSqlite, { skipContractValidation: true })
    metricEventEmitter.emitNewPayloads(...)  // Refresh UI cards

    logHkSync('Da luu batch vao SQLite thanh cong', {
      soLuongNhan: newPayloadsForSqlite.length,
      soLuongDaLuu: insertedCount,   // FIXED: giờ trả về số đúng
      choDongBo: unsyncedAfterInsert,
      daCachLy: quarantinedAfterInsert
    })
  }

  // Luôn flush — cả manual và auto
  syncOk = await syncManager.flushOnce()

  logHkSync(syncOk ? 'Dong bo API thanh cong' : 'Dong bo API ket thuc', {
    ketQua: syncOk ? 'thanh_cong' : 'khong_co_data_hoac_that_bai',
    conChoDongBo: unsyncedAfterFlush,
    daCachLy: quarantinedAfterFlush
  })
}
```

### 4.3 Dual-path data flow

```
getMostRecentQuantitySample(typeId)
         │
         ├──→ payload = mapQuantitySample(typeId, sample)
         │         │
         │         ├──→ uiPayloads.push(payload)     ← LUÔN, kể cả trùng lặp
         │         │         └──→ setPayloadLog()    ← Realtime Metrics UI
         │         │
         │         └──→ dedupCheck (timestamp > lastTs)
         │                   │
         │                   └──→ newPayloadsForSqlite.push(payload)
         │                             │
         │                             ├──→ batchInsert()     ← SQLite
         │                             │         └──→ syncManager.flushOnce()
         │                             │
         │                             └──→ metricEventEmitter.emitNewPayloads()
```

**Điều này đảm bảo:**
- **UI luôn hiển thị data mới nhất:** Dù sample trùng timestamp, payload vẫn vào UI log
- **SQLite không bị tràn:** Chỉ những sample mới (timestamp tăng) mới được insert

### 4.4 Dedup bug và fix

**Bug trước đây:**
```typescript
if (payload.timestamp >= prevTs) {  // BUG: >= cho phép trùng timestamp
```

**Fix hiện tại:**
```typescript
if (payload.timestamp > prevTs) {   // CORRECT: strictly greater
```

**Tại sao bug này nghiêm trọng?** Nếu HealthKit trả về cùng timestamp cho 2 consecutive polls (VD: không có new HR sample), `>=` sẽ luôn insert cùng data → trùng lặp rows trong SQLite → backend nhận duplicate observations.

### 4.5 Session dedup ref

```typescript
insertedDedupRef = useRef<Record<string, { ts: number; key: string }>>({})
```

| Field | Type | Mục đích |
|---|---|---|
| `ts` | `number` | Timestamp của record cuối cùng đã insert (để so sánh `>`) |
| `key` | `string` | `typeId:timestamp:value` — để debug/logging |

**Session-only:** `insertedDedupRef` chỉ tồn tại trong React component lifetime. App restart → ref reset → dedup không áp dụng cho data đến từ background.

### 4.6 UI state

```typescript
const [payloadLog, setPayloadLog] = useState<BoraclePayload[]>([])
// max 350 entries, newest first
const [syncLog, setSyncLog] = useState<Array<{id, timestamp, message, context}>>([])
// max 80 entries, newest first
const [sqliteState, setSqliteState] = useState<string>('Đang truy xuất...')
// "Chưa đồng bộ: X | Tổng bộ đệm: Y"
```

### 4.7 clearMemory

```typescript
const clearMemory = useCallback(async () => {
  setHasStartedSync(false)
  setPayloadLog([])
  setSyncLog([])
  insertedDedupRef.current = {}        // Reset dedup ref
  hasSetStartedOnFirstFetchRef.current = false
  // Log ra màn hình
  setSyncLog([{ id: 'reset', timestamp: Date.now(),
    message: 'Đã xóa toàn bộ bộ nhớ Cache HealthKit Local!' }])
}, [])
```

---

## 5. SyncManager Integration

**File:** `shared/storage/SyncManager.ts` + `shared/ingest/healthKitIngestMapper.ts`

### 5.1 HealthKit routing

```typescript
hkBatch = batch.filter(item => item.device_id.startsWith('healthkit:'))
```

### 5.2 HK Batch → UnifiedIngestPayloadV1

```typescript
if (group.source === 'HEALTH_KIT') {
  mapped = await mapHealthKitBatchToUnifiedIngestPayloadV1(group.data, syncOptions)
}
```

### 5.3 Metric key canonicalization (20 mappings)

```typescript
function mapMetricKey(metricType: string): string {
  const canonical: Record<string, string> = {
    HEART_RATE: 'heart_rate',
    RESTING_HEART_RATE: 'resting_heart_rate',
    WALKING_HEART_RATE_AVERAGE: 'walking_heart_rate_average',
    HEART_RATE_VARIABILITY_SDNN: 'heart_rate_variability_sdnn',
    BLOOD_PRESSURE_SYSTOLIC: 'blood_pressure_systolic',
    BLOOD_PRESSURE_DIASTOLIC: 'blood_pressure_diastolic',
    BLOOD_GLUCOSE: 'blood_glucose',
    SPO2: 'spo2',
    TEMPERATURE: 'body_temperature',
    WEIGHT: 'body_weight',
    HEIGHT: 'body_height',
    BODY_FAT_PERCENTAGE: 'body_fat_percentage',
    BODY_MASS_INDEX: 'body_mass_index',
    LEAN_BODY_MASS: 'lean_body_mass',
    RESPIRATION_RATE: 'respiratory_rate',
    STEP_COUNT: 'step_count',
    ACTIVE_ENERGY_BURNED: 'active_energy_burned',
    BASAL_ENERGY_BURNED: 'basal_energy_burned',
    DISTANCE_WALKING_RUNNING: 'distance_walking_running',
    DISTANCE_CYCLING: 'distance_cycling',
    FLIGHTS_CLIMBED: 'flights_climbed',
    EXERCISE_TIME: 'exercise_time',
    CYCLING_POWER: 'cycling_power',
    BATTERY: 'battery_level',
  }
  return canonical[metricType] ?? fallback
}
```

### 5.4 Observation metadata

```typescript
observation = {
  observationId: uuidFromHexHash(digest),
  metricKey: mapMetricKey(item.metric_type),
  valueType: typeof value === 'number' ? 'NUMBER' : 'STRING',
  value: item.payload.value,
  unit: mapUnit(item.unit),
  capturedAt: new Date(item.timestamp).toISOString(),
  source: 'HEALTH_KIT',
  valueSource: 'system_api',
  measurementMethod: 'SYSTEM_API',
  dataQuality: 'HIGH',
  secondaryValues: normalizeObject(item.payload.secondary_values),
  vendorMetricKey: item.payload.secondary_values.vendor_metric_key ?? item.metric_type,
  sensorType: item.payload.secondary_values.sensor_type ?? item.metric_type,
  serviceUuid: item.payload.secondary_values.service_uuid,
  characteristicUuid: item.payload.secondary_values.characteristic_uuid,
}
```

---

## 6. Metric Types Complete Reference (HealthKit vs Backend)

| HKQuantityTypeIdentifier | BoraclePayload.metric_type | Backend metric_key | Unit | Notes |
|---|---|---|---|---|
| HeartRate | HEART_RATE | heart_rate | bpm | Rounded |
| RestingHeartRate | RESTING_HEART_RATE | resting_heart_rate | bpm | |
| WalkingHeartRateAverage | WALKING_HEART_RATE_AVERAGE | walking_heart_rate_average | bpm | |
| HeartRateVariabilitySDNN | HEART_RATE_VARIABILITY_SDNN | heart_rate_variability_sdnn | ms | 2 decimal places |
| BloodPressureSystolic | BLOOD_PRESSURE_SYSTOLIC | blood_pressure_systolic | mmHg | |
| BloodPressureDiastolic | BLOOD_PRESSURE_DIASTOLIC | blood_pressure_diastolic | mmHg | |
| OxygenSaturation | SPO2 | spo2 | % | ×100 từ 0.95 → 95 |
| BodyTemperature | TEMPERATURE | body_temperature | Celsius | 2 decimal places |
| RespiratoryRate | RESPIRATION_RATE | respiratory_rate | br/min | Rounded |
| BodyMass | WEIGHT | body_weight | kg | 2 decimal places |
| LeanBodyMass | LEAN_BODY_MASS | lean_body_mass | kg | 2 decimal places |
| BodyFatPercentage | BODY_FAT_PERCENTAGE | body_fat_percentage | % | ×100 |
| Height | HEIGHT | body_height | raw | meters in HK |
| BodyMassIndex | BODY_MASS_INDEX | body_mass_index | raw | 1 decimal |
| StepCount | STEP_COUNT | step_count | count | Rounded |
| DistanceWalkingRunning | DISTANCE_WALKING_RUNNING | distance_walking_running | m | Rounded |
| DistanceCycling | DISTANCE_CYCLING | distance_cycling | m | Rounded |
| ActiveEnergyBurned | ACTIVE_ENERGY_BURNED | active_energy_burned | kcal | Rounded |
| BasalEnergyBurned | BASAL_ENERGY_BURNED | basal_energy_burned | kcal | Rounded |
| FlightsClimbed | FLIGHTS_CLIMBED | flights_climbed | count | Rounded |
| AppleExerciseTime | EXERCISE_TIME | exercise_time | raw | min |
| BloodGlucose | BLOOD_GLUCOSE | blood_glucose | mg/dL | 1 decimal |

---

## 7. Error Handling

| Scenario | Behavior |
|---|---|
| `!isAuthorized` | Show error message "Chưa có quyền Apple Health..." |
| `getMostRecentQuantitySample` throws | Silently ignore (`try/catch`), tiếp tục type khác |
| `batchInsert` returns 0 (fixed) | Log "soLuongDaLuu: 0" → backend không nhận duplicate |
| Backend ACCEPTED | `markSyncedAndDelete` → SQLite row gone |
| Backend PARTIAL | Accepted → delete, Rejected → quarantine |
| Backend REJECTED | Quarantine all rows |

---

## 8. Platform-specific Notes

- **iOS only:** HealthKit là Apple framework, không có trên Android
- **Requires entitlement:** App phải có HealthKit entitlement trong provisioning profile
- **Background delivery:** iOS có thể notify app khi Health data thay đổi (HealthKit background delivery) — hiện tại chưa implement
- **Apple Watch:** `sample.device.name` thường là "Apple Watch" → `device_id = 'healthkit:apple_watch'`
- **Source tracking:** `hk_was_user_entered` metadata field cho biết sample là từ device tự động hay user nhập tay

---

## 9. So sánh HealthKit vs HealthConnect

| Aspect | HealthKit (iOS) | HealthConnect (Android) |
|---|---|---|
| **Platform** | iOS only | Android only |
| **SDK** | @kingstinct/react-native-healthkit | react-native-health-connect |
| **Poll interval** | 5 giây | 5 phút |
| **Metric types** | 20 loại | 6 loại |
| **device_id format** | `healthkit:{deviceName}` | `healthkit:android` |
| **device_name** | Từ sample.device.name | 'Health Connect (Android)' |
| **Blood Pressure** | 2 records: systolic + diastolic | 1 record: systolic only |
| **SpO2 value** | ×100 (0.95 → 95) | giữ nguyên hoặc ×100 |
| **SDK availability** | Luôn available trên iPhone | Phải cài Health Connect app |
| **Auto-poll** | 5s setInterval | 5 min setInterval |
| **Foreground resume** | Không cần (auto-poll liên tục) | Cần kiểm tra permission sau khi quay lại |
