# Unified Ingest Contract V1 (Canonical)

## 1. Muc tieu

He thong Boracle nhan du lieu tu nhieu nguon (BLE, Apple HealthKit, Google Health Connect). V1 nay chuan hoa mot schema ingest duy nhat de:

- Giam coupling giua backend va tung nguon du lieu.
- Co kha nang mo rong metric moi ma khong vo contract cu.
- Co idempotency, duplicate control, audit va trace.
- Dam bao ETL pipeline van hanh on dinh.

## 2. Pham vi va source of truth

- File nay la source of truth cho request/response contract ingest.
- FE/BE phai map va validate theo file nay.

## 3. Endpoint

- Method: `POST`
- Path: `/processing/ingest/v1`
- Auth: `Authorization: Bearer <jwt>`
- Content-Type: `application/json`
- Optional header: `X-Idempotency-Key`

## 4. Tong quan schema

Root request object: `BoracleIngestEnvelopeV1`

```json
{
  "schemaVersion": 1,
  "envelopeId": "uuid",
  "idempotencyKey": "string",
  "source": "BLE",
  "sourceVersion": "string",
  "userId": "42",
  "device": {},
  "syncContext": {},
  "observations": [],
  "sentAt": "2026-04-12T10:23:02Z"
}
```

## 5. Data dictionary chi tiet

### 5.1 Root fields (BoracleIngestEnvelopeV1)

| Field | Type | Required | Meaning | Constraints | Example |
|---|---|---|---|---|---|
| schemaVersion | number | Yes | Version contract, de backend route dung validator | Phai = 1 | 1 |
| envelopeId | string (uuid) | Yes | ID duy nhat cua goi ingest, dung cho tracing | UUID v4 hop le | "3f8b3f8a-2a7e-4f72-8b1a-6fc1b0db8b91" |
| idempotencyKey | string | Yes | Khoa chong replay duplicate o cap request | 16-128 ky tu, stable tren retry | "usr42-20260412T102300Z-batch-001" |
| source | enum | Yes | Nguon tao goi du lieu | BLE, HEALTH_KIT, HEALTH_CONNECT, MANUAL, UNKNOWN | "BLE" |
| sourceVersion | string | Yes | Version adapter/module tao payload | Non-empty | "ble-adapter-1.2.0" |
| userId | string/number | Yes | Dinh danh user logic cua Boracle | Parse duoc ve user id noi bo | "42" |
| device | object | Yes | Metadata thiet bi/phien ban he thong tao du lieu | Theo schema Device | {...} |
| syncContext | object | Yes | Metadata cua lan dong bo | Theo schema SyncContext | {...} |
| observations | array | Yes | Danh sach metric chuan hoa | Min 1 item | [...] |
| sentAt | ISO datetime | Yes | Thoi diem app gui request | ISO-8601 UTC khuyen nghi | "2026-04-12T10:23:02Z" |
| capturedAt | ISO datetime | No | Moc thoi gian tong quan cua envelope | Neu co, khong muon hon sentAt | "2026-04-12T10:22:58Z" |
| rawPayload | object | No | Du lieu goc de audit/trace | Nen khong chua PII khong can thiet | {...} |
| tags | object<string,string> | No | Metadata bo sung cho routing/analytics | Key/value ngan gon | {"project":"boracle"} |
| trace | object | No | Diagnostic info cho debugging | Optional | {"traceId":"..."} |

### 5.2 Device object

| Field | Type | Required | Meaning | Constraints | Example |
|---|---|---|---|---|---|
| deviceId | string | Yes | ID thiet bi o cap source | Non-empty | "polar-h10-abc123" |
| deviceType | string | Yes | Loai thiet bi/nguon do | Non-empty | "BLE_HEART_RATE_SENSOR" |
| osName | enum | Yes | He dieu hanh thiet bi gui | IOS, ANDROID, UNKNOWN | "ANDROID" |
| deviceName | string | No | Ten hien thi thiet bi | Optional | "Polar H10" |
| manufacturer | string | No | Hang san xuat | Optional | "Polar" |
| model | string | No | Model | Optional | "H10" |
| osVersion | string | No | Version OS | Optional | "14" |
| hardwareVersion | string | No | Version hardware | Optional | "rev-a" |
| firmwareVersion | string | No | Version firmware | Optional | "3.2.11" |
| appInstalledDeviceId | string | No | Internal app device id neu co | Optional | "app-dev-91" |

### 5.3 SyncContext object

| Field | Type | Required | Meaning | Constraints | Example |
|---|---|---|---|---|---|
| appVersion | string | Yes | Version app mobile | Non-empty | "2.3.1" |
| platform | enum | Yes | Nen tang gui du lieu | IOS, ANDROID, UNKNOWN | "ANDROID" |
| syncMode | enum | Yes | Co che dong bo | REALTIME, BATCH, MANUAL, RETRY | "BATCH" |
| timezone | string | Yes | Timezone phia client | IANA timezone khuyen nghi | "Asia/Ho_Chi_Minh" |
| locale | string | Yes | Locale cua app | Non-empty | "vi-VN" |
| syncedAt | ISO datetime | Yes | Moc bat dau/hoan tat sync o app | ISO-8601 | "2026-04-12T10:23:02Z" |
| sessionId | string | No | Session logic cua dot sync | Optional | "sync-session-88" |
| appBuildNumber | string | No | Build number app | Optional | "20301" |
| networkType | string | No | Loai mang khi gui | wifi/cellular/offline_flush | "wifi" |
| retryCount | number | No | So lan retry da thu | >= 0 | 0 |
| ingestionWindowStart | ISO datetime | No | Cua so du lieu bat dau | <= ingestionWindowEnd | "2026-04-12T10:00:00Z" |
| ingestionWindowEnd | ISO datetime | No | Cua so du lieu ket thuc | >= ingestionWindowStart | "2026-04-12T10:20:00Z" |

### 5.4 ObservationV1 object

Mỗi observation la don vi metric nho nhat backend xu ly.

| Field | Type | Required | Meaning | Constraints | Example |
|---|---|---|---|---|---|
| observationId | string (uuid) | Yes | ID duy nhat cua observation | UUID hop le | "74f6f905-3c96-4a35-bf8d-61fbb9ce2ca1" |
| metricKey | string | Yes | Khoa metric chuan hoa | snake_case, non-empty | "heart_rate" |
| valueType | enum | Yes | Kieu du lieu cua value | NUMBER, STRING, BOOLEAN | "NUMBER" |
| value | number/string/boolean | Yes | Gia tri metric chuan hoa | Phu hop valueType | 92 |
| unit | enum | Yes | Don vi chuan | Tuong thich metricKey | "BPM" |
| capturedAt | ISO datetime | Yes | Thoi diem metric duoc do/ghi nhan | ISO-8601 | "2026-04-12T10:22:58Z" |
| source | enum | Yes | Nguon metric nay den tu dau | BLE, HEALTH_KIT, HEALTH_CONNECT, MANUAL, UNKNOWN | "BLE" |
| valueSource | string | Yes | Nguon logic cua gia tri | device/system_api/manual/derived | "device" |
| measurementMethod | enum | Yes | Cach thu metric | DEVICE_SYNC, SYSTEM_API, MANUAL_INPUT, DERIVED, UNKNOWN | "DEVICE_SYNC" |
| dataQuality | enum | Yes | Danh gia chat luong du lieu | HIGH, MEDIUM, LOW, UNKNOWN | "HIGH" |
| confidenceScore | number | No | Muc tin cay metric | 0.0..1.0 | 0.92 |
| secondaryValues | object | No | Cac field phu cua metric | Key/value JSON hop le | {"rr_intervals_ms":[820,810]} |
| rawRef | string | No | Link toi item trong rawPayload | Optional | "raw-0" |
| notes | string | No | Ghi chu bo sung | Optional | "artifact filtered" |
| flags | object | No | Flag source/vendor | Optional | {"motion":true} |
| derivedFrom | string[] | No | Observation cha de tinh toan | Optional | ["obs-a","obs-b"] |
| vendorMetricKey | string | No | Metric key goc cua vendor | Optional | "HKQuantityTypeIdentifierHeartRate" |
| sensorType | string | No | Loai sensor | Optional | "heart_rate_monitor" |
| serviceUuid | string | No | UUID service (BLE) | UUID string | "0000180d-0000-1000-8000-00805f9b34fb" |
| characteristicUuid | string | No | UUID characteristic (BLE) | UUID string | "00002a37-0000-1000-8000-00805f9b34fb" |

## 6. Enum va catalog

### 6.1 Source enum

- BLE
- HEALTH_KIT
- HEALTH_CONNECT
- MANUAL
- UNKNOWN

### 6.2 ValueType enum

- NUMBER
- STRING
- BOOLEAN

### 6.3 MeasurementMethod enum

- DEVICE_SYNC
- SYSTEM_API
- MANUAL_INPUT
- DERIVED
- UNKNOWN

### 6.4 DataQuality enum

- HIGH
- MEDIUM
- LOW
- UNKNOWN

### 6.5 Unit enum

- BPM, PERCENT, MMHG, KG, LBS
- CELSIUS, FAHRENHEIT, BR_PER_MIN
- STEPS, KCAL, METER, KM, MS
- MG_DL, MMOL_L, WATT, COUNT
- RAW, STRING, UNKNOWN

### 6.6 Metric catalog (khuyen nghi)

- heart_rate, steps, sleep_hours, spo2
- systolic_bp, diastolic_bp, weight, height, bmi
- respiratory_rate, active_energy, distance, floors_climbed
- hrv_sdnn, temperature, blood_glucose
- cycling_power, cadence, resting_heart_rate, vo2_max

## 7. RawPayload dictionary

`rawPayload` dung cho audit/forensics, khong dung de thay the observations chuan hoa.

| Field | Type | Required | Meaning | Example |
|---|---|---|---|---|
| sourceRawType | string | No | Loai payload goc theo nguon | "BLE_GATT_PACKET" |
| sourceRawVersion | string | No | Version schema payload goc | "1" |
| payload | object/string | No | Du lieu goc chua parse het | {...} |
| decodeTrace | object | No | Metadata decoder da su dung | {"decoder":"StandardHrmDecodeStrategy"} |
| ingestWarnings | string[] | No | Warning khi normalize | ["unknown field dropped"] |
| checksum | string | No | Kiem tra integrity du lieu goc | "sha256:..." |
| compressed | boolean | No | payload da compressed hay chua | false |

## 8. Validation semantics (chi tiet)

### 8.1 Structural validation

- Reject neu thieu bat ky field required nao.
- Reject neu enum khong thuoc danh sach cho phep.
- Reject neu valueType khong khop kieu value.
- Reject neu observations rong.

### 8.2 Domain validation

- `confidenceScore` neu co phai nam trong [0,1].
- `metricKey` phai non-empty va snake_case.
- `unit` phai hop le voi `metricKey` (theo mapping backend).
- `capturedAt` observation khong duoc qua xa trong tuong lai.

### 8.3 Time validation

- `sentAt` la moc tham chieu ingest.
- `capturedAt` (envelope/observation) khuyen nghi <= sentAt.
- Co the cho phep skew nho (vi du 5-10 phut) do clock drift.

### 8.4 Size validation

- Gioi han observation/request (khuyen nghi <= 500).
- Gioi han kich thuoc body (khuyen nghi <= 1MB).

## 9. Idempotency va dedup

### 9.1 Idempotency cap request

- Khoa chinh: `idempotencyKey`.
- Neu co header `X-Idempotency-Key`, phai trung body.
- Replay cung key trong TTL (khuyen nghi 24h) tra lai ket qua cu.

### 9.2 Dedup cap observation

Khoa dedup khuyen nghi:

- userId + metricKey + capturedAt + value + source + deviceId

## 10. Response contract

Object: `BoracleIngestResponseV1`

| Field | Type | Required | Meaning |
|---|---|---|---|
| ingestId | string (uuid) | Yes | ID xu ly phia server |
| schemaVersion | number | Yes | Version response schema |
| status | enum | Yes | ACCEPTED/PARTIAL/REJECTED |
| envelopeId | string | Yes | Echo request envelopeId |
| acceptedCount | number | Yes | So observation accepted |
| rejectedCount | number | Yes | So observation rejected |
| warnings | WarningItem[] | Yes | Danh sach canh bao |
| errors | ErrorItem[] | Yes | Danh sach loi |
| serverTime | ISO datetime | Yes | Moc thoi gian server |
| processingLatencyMs | number | Yes | Do tre xu ly |

WarningItem:

- code: string
- message: string
- observationId: string (optional)
- metricKey: string (optional)

ErrorItem:

- code: string
- message: string
- field: string (optional)
- observationId: string (optional)
- metricKey: string (optional)

## 11. Error code catalog

- INGEST_INVALID_SCHEMA_VERSION
- INGEST_MISSING_REQUIRED_FIELD
- INGEST_INVALID_ENUM
- INGEST_INVALID_UNIT_FOR_METRIC
- INGEST_INVALID_VALUE_TYPE
- INGEST_INVALID_TIMESTAMP
- INGEST_DUPLICATE_IDEMPOTENCY_KEY
- INGEST_PAYLOAD_TOO_LARGE
- INGEST_TOO_MANY_OBSERVATIONS
- INGEST_INTERNAL_ERROR

## 12. HTTP status mapping

- 202: ACCEPTED hoac PARTIAL
- 400: schema/field invalid
- 401: unauthorized
- 409: idempotency conflict
- 413: payload too large
- 422: semantically invalid
- 500: internal error

## 13. Vi du request (rut gon)

```json
{
  "schemaVersion": 1,
  "envelopeId": "3f8b3f8a-2a7e-4f72-8b1a-6fc1b0db8b91",
  "idempotencyKey": "usr42-20260412T102300Z-batch-001",
  "source": "BLE",
  "sourceVersion": "ble-adapter-1.2.0",
  "userId": "42",
  "device": {
    "deviceId": "polar-h10-abc123",
    "deviceName": "Polar H10",
    "deviceType": "BLE_HEART_RATE_SENSOR",
    "manufacturer": "Polar",
    "model": "H10",
    "osName": "ANDROID",
    "osVersion": "14"
  },
  "syncContext": {
    "appVersion": "2.3.1",
    "platform": "ANDROID",
    "syncMode": "BATCH",
    "timezone": "Asia/Ho_Chi_Minh",
    "locale": "vi-VN",
    "syncedAt": "2026-04-12T10:23:02Z"
  },
  "sentAt": "2026-04-12T10:23:02Z",
  "observations": [
    {
      "observationId": "74f6f905-3c96-4a35-bf8d-61fbb9ce2ca1",
      "metricKey": "heart_rate",
      "valueType": "NUMBER",
      "value": 92,
      "unit": "BPM",
      "capturedAt": "2026-04-12T10:22:58Z",
      "source": "BLE",
      "valueSource": "device",
      "measurementMethod": "DEVICE_SYNC",
      "dataQuality": "HIGH",
      "confidenceScore": 0.92,
      "serviceUuid": "0000180d-0000-1000-8000-00805f9b34fb",
      "characteristicUuid": "00002a37-0000-1000-8000-00805f9b34fb",
      "secondaryValues": {
        "rr_intervals_ms": [820, 810, 830]
      }
    }
  ],
  "rawPayload": {
    "sourceRawType": "BLE_GATT_PACKET",
    "sourceRawVersion": "1",
    "payload": {
      "packets": [
        {
          "rawRef": "raw-0",
          "encoding": "base64",
          "value": "E1oA..."
        }
      ]
    }
  }
}
```

## 14. Vi du response PARTIAL

```json
{
  "ingestId": "a2cf08c5-7d2d-47b5-a50d-2f6ad6f8e2d1",
  "schemaVersion": 1,
  "status": "PARTIAL",
  "envelopeId": "3f8b3f8a-2a7e-4f72-8b1a-6fc1b0db8b91",
  "acceptedCount": 1,
  "rejectedCount": 1,
  "warnings": [
    {
      "code": "INGEST_UNKNOWN_METRIC_ACCEPTED_AS_DYNAMIC",
      "message": "Metric accepted as dynamic"
    }
  ],
  "errors": [
    {
      "code": "INGEST_INVALID_UNIT_FOR_METRIC",
      "message": "Unit not allowed for metric",
      "field": "observations[1].unit",
      "metricKey": "heart_rate"
    }
  ],
  "serverTime": "2026-04-12T10:23:03Z",
  "processingLatencyMs": 38
}
```

## 15. Rollout khuyen nghi

1. Chay endpoint `ingest/v1` song song endpoint cu.
2. Mobile map day du 3 nguon theo V1.
3. Bat shadow validation truoc, hard validation sau.
4. Theo doi ty le reject/partial, sau do moi deprecate endpoint cu.
