# BLE FE Alignment voi BE Ingest V1

## 1. Muc tieu

Tai lieu nay mo ta chi tiet phan FE (BLE flow) can sua de match dung voi luong BE moi:

- Endpoint: `/api/processing/ingest/v1`
- Request contract: `UnifiedIngestRequest`
- Response contract: `UnifiedIngestResponse`

Scope tai lieu nay tap trung vao BLE ingestion tu mobile app.

## 2. Kiem tra hien trang FE

### 2.1 Dinh dang payload hien tai (chua match ingest v1)

Trong BLE module, payload noi bo dang co shape `BoraclePayload`:

- `device_id`
- `device_name`
- `metric_type`
- `payload.value`
- `payload.secondary_values`
- `unit`
- `timestamp` (epoch ms)

Hien tai FE luu xuong SQLite theo schema cu va `SyncManager` POST body dang:

```json
{
  "items": [ ... ]
}
```

Body nay KHONG phu hop `UnifiedIngestRequest` cua BE.

### 2.2 Gap chinh giua FE va BE

1. FE chua dong goi envelope v1 (`schemaVersion`, `envelopeId`, `idempotencyKey`, `source`, `syncContext`, `observations`, ...).
2. FE chua map `metric_type` -> `metricKey` theo naming canonic (snake_case lowercase).
3. FE unit dang theo convention BLE (`bpm`, `%`, `mmHg`, `Celsius`...), chua map ve enum unit canonic cua BE (`BPM`, `PERCENT`, `MMHG`, `CELSIUS`, ...).
4. FE chua gui cac field BLE discriminator trong observation (`serviceUuid`, `characteristicUuid`, `vendorMetricKey`, `sensorType`).
5. FE sync worker dang dung `fetch` truc tiep, chua dung auth flow tu `apiClient` (de kem Bearer token va refresh token).
6. FE chua co strategy idempotency key theo batch/lan retry.

## 3. Hop dong can FE xuat ra cho BLE

## 3.1 Envelope level

FE can tao 1 request theo schema sau:

```json
{
  "schemaVersion": 1,
  "envelopeId": "uuid-v4",
  "idempotencyKey": "stable-key",
  "source": "BLE",
  "sourceVersion": "ble-adapter-<appVersion>",
  "userId": "<current-user-id>",
  "device": {
    "deviceId": "<mobile-installation-id-or-phone-id>",
    "deviceType": "ANDROID_PHONE|IOS_PHONE",
    "osName": "ANDROID|IOS",
    "deviceName": "optional",
    "manufacturer": "optional",
    "model": "optional",
    "osVersion": "optional"
  },
  "syncContext": {
    "appVersion": "x.y.z",
    "platform": "ANDROID|IOS",
    "syncMode": "BATCH|REALTIME|RETRY",
    "timezone": "Asia/Ho_Chi_Minh",
    "locale": "vi-VN",
    "syncedAt": "ISO-8601"
  },
  "observations": [ ... ],
  "sentAt": "ISO-8601"
}
```

## 3.2 Observation level (tu BLE payload)

Moi `BoraclePayload` can map thanh 1 `Observation`:

- `observationId`: uuid v4 moi item
- `metricKey`: map tu `metric_type` sang canonic key
- `valueType`: `NUMBER` (da so BLE metric), fallback `STRING` neu payload string
- `value`: tu `payload.value`
- `unit`: map unit BLE sang unit canonic
- `capturedAt`: convert `timestamp` epoch ms -> ISO-8601 UTC
- `source`: `BLE`
- `valueSource`: `device`
- `measurementMethod`: `DEVICE_SYNC`
- `dataQuality`: `HIGH|MEDIUM|LOW|UNKNOWN` (de xuat default `MEDIUM` neu chua co score)
- `confidenceScore`: optional
- `secondaryValues`: tu `payload.secondary_values`
- `vendorMetricKey`: giu metric goc neu co
- `sensorType`: uu tien characteristic UUID, fallback metric key
- `serviceUuid`: service UUID cua BLE frame
- `characteristicUuid`: characteristic UUID cua BLE frame

## 4. Mapping table bat buoc cho BLE

## 4.1 Metric mapping: `metric_type` -> `metricKey`

Mapping de xuat (toi thieu):

- `HEART_RATE` -> `heart_rate`
- `BLOOD_PRESSURE` -> `blood_pressure`
- `TEMPERATURE` -> `temperature`
- `SPO2` -> `spo2`
- `RESPIRATION_RATE` -> `respiratory_rate`
- `WEIGHT` -> `weight`
- `BLOOD_GLUCOSE` -> `blood_glucose`
- `CYCLING_POWER` -> `cycling_power`
- `BATTERY` -> `battery_level`
- unknown metric -> `unknown_metric`

Luu y:

- Khong nen gui truc tiep UPPER_SNAKE_CASE len BE cho `metricKey`.
- Nen map canonic o FE de giam warning/defer logic o processing/transformation.

## 4.2 Unit mapping: unit BLE -> unit canonic BE

- `bpm` -> `BPM`
- `%` -> `PERCENT`
- `mmHg` -> `MMHG`
- `kg` -> `KG`
- `lbs` -> `LBS`
- `Celsius` -> `CELSIUS`
- `Fahrenheit` -> `FAHRENHEIT`
- `br/min` -> `BR_PER_MIN`
- `W` -> `WATT`
- `raw` -> `RAW`
- `string` -> `STRING`
- unknown -> `UNKNOWN`

## 5. Huong sua code FE theo module

## 5.1 Tao adapter map BoraclePayload -> UnifiedIngestRequest

Them module moi, de xuat:

- `shared/ingest/bleIngestMapper.ts`

Module nay chiu trach nhiem:

1. Nhan `batch: BoraclePayload[]` + context user/device/app
2. Build envelope v1
3. Build list observations
4. Tao `idempotencyKey` on dinh cho moi batch

## 5.2 Sua SyncManager de gui dung endpoint va auth

`SyncManager` hien dang:

- gui `fetch(this.endpoint, { body: { items } })`
- khong dung auth interceptor

Can sua:

1. Dung `apiCall` (hoac 1 wrapper co cung logic token refresh).
2. Endpoint chuyen sang `/api/processing/ingest/v1`.
3. Body gui envelope v1, KHONG gui `{ items }` nua.
4. Set header `X-Idempotency-Key` trung voi body `idempotencyKey`.
5. Xu ly response theo `status`:
   - `ACCEPTED` -> delete db ids trong batch
   - `PARTIAL` -> can strategy chi tiet (xem muc 6)
   - `REJECTED` -> giu lai de retry/co quarantine

## 5.3 Bo sung metadata BLE vao payload tai diem decode

Tai adapter decode, can dam bao secondary metadata co:

- service UUID
- characteristic UUID
- vendor-specific discriminator (neu co)

Muc tieu la de `resolveSensorType` phia BE map dung hon.

## 5.4 Chinh schema SQLite (neu can)

Hien tai schema SQLite luu payload cu. Co 2 huong:

1. Keep schema cu, map sang v1 luc flush (de xai duoc data cu).
2. Luu them cot envelope metadata (phuc tap hon, nhung debug de hon).

De xuat ngan han: giu schema cu, map khi flush.

## 6. Partial acceptance strategy tren FE

BE co the tra `PARTIAL` voi `acceptedCount > 0` va `rejectedCount > 0`.

Neu FE delete toan bo batch khi gap `PARTIAL` thi se mat data reject.

De xuat:

1. Gan `clientLocalId` vao moi observation khi map.
2. Neu `PARTIAL`, doc `errors[].observationId` de biet item nao fail.
3. Chi delete cac row da accepted.
4. Cac row reject:
   - tang retry_count,
   - neu vuot threshold thi move sang dead-letter table (hoac gan `deleted_at` + ly do).

Trong giai doan dau, neu chua co split-chinh-xac theo observation:

- tam thoi coi `PARTIAL` nhu failed batch (giu lai de retry),
- doi khi map stable roi moi toi uu delete tung phan.

## 7. Pseudo-code de FE implement

```ts
const batch = await store.drainForSync(limit);
if (!batch.length) return true;

const envelope = buildBleIngestEnvelopeV1({
  userId,
  appInfo,
  deviceInfo,
  sourceVersion,
  items: batch,
});

const response = await apiCall('/api/processing/ingest/v1', {
  method: 'POST',
  headers: {
    'X-Idempotency-Key': envelope.idempotencyKey,
  },
  body: JSON.stringify(envelope),
});

if (response.status === 'ACCEPTED') {
  await store.markSyncedAndDelete(batch.map(x => x.db_id));
  return true;
}

if (response.status === 'PARTIAL') {
  // short-term safe behavior
  return false;
}

// REJECTED
return false;
```

## 8. Test checklist FE truoc khi merge

1. Send 1 envelope co 1 observation HEART_RATE, verify 202 ACCEPTED.
2. Retry cung idempotency key, verify 202 ACCEPTED + duplicate warning.
3. Send batch > 500 observations, verify 413 tu BE.
4. Send payload > 1MB, verify 413 tu BE.
5. Send timestamp qua xa trong tuong lai, verify reject.
6. Validate token refresh van hoat dong khi access token het han.
7. Verify BLE uuids duoc day du vao observation (`serviceUuid`, `characteristicUuid`).

## 9. Thu tu implementation de xuat

Phase 1 (bat buoc):

1. Tao mapper BLE -> ingest v1 envelope.
2. Sua SyncManager gui endpoint ingest v1 + auth + idempotency header.
3. Add metric/unit mapping toi thieu.
4. Smoke test ACCEPTED flow.

Phase 2 (on dinh):

1. Handle PARTIAL theo observation-level.
2. Add dead-letter/retry policy cho row reject.
3. Hoan thien quality/confidence rules.

## 10. Definition of done

FE BLE duoc xem la match voi BE ingest v1 khi:

1. Khong con gui body `{ items: [...] }`.
2. Tat ca BLE sync deu gui qua `/api/processing/ingest/v1`.
3. Co idempotency key on dinh va header/body khop nhau.
4. MetricKey + Unit da duoc map canonic.
5. Co auth header va refresh token flow cho sync worker.
6. E2E test qua gateway tra ve ACCEPTED/PARTIAL dung ky vong.
