# API Documentation: `/processing/ingest/v1`

## Mục lục

1. [Tổng quan](#1-tổng-quan)
2. [Authentication](#2-authentication)
3. [Endpoint Details](#3-endpoint-details)
4. [Request Schema](#4-request-schema)
5. [Response Schema](#5-response-schema)
6. [HTTP Status Codes](#6-http-status-codes)
7. [Error Handling](#7-error-handling)
8. [Idempotency & Deduplication](#8-idempotency--deduplication)
9. [Data Quality Guidelines](#9-data-quality-guidelines)
10. [Use Cases & Examples](#10-use-cases--examples)
11. [Postman Collection](#11-postman-collection)
12. [Mobile Integration Guide](#12-mobile-integration-guide)
13. [Rate Limiting](#13-rate-limiting)
14. [Changelog](#14-changelog)

---

## 1. Tổng quan

### Mục đích

Endpoint `/processing/ingest/v1` là canonical API endpoint của hệ thống Boracle dùng để tiếp nhận dữ liệu sức khỏe từ nhiều nguồn khác nhau (BLE sensors, Apple HealthKit, Google Health Connect, manual input).

### Đặc điểm chính

| Đặc điểm | Mô tả |
|----------|-------|
| **Method** | `POST` |
| **Path** | `/processing/ingest/v1` |
| **Content-Type** | `application/json` |
| **Authentication** | JWT Bearer Token |
| **Idempotency** | Hỗ trợ qua `X-Idempotency-Key` header |
| **Max Request Size** | 1MB |
| **Max Observations** | 500 per request |

### Data Flow

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│  Mobile App │────▶│  API Gateway │────▶│ Processing  │────▶│   MongoDB   │
│   / BLE     │     │   (8080)    │     │  Service    │     │  (Raw Data) │
└─────────────┘     └─────────────┘     └─────────────┘     └─────────────┘
                                               │
                                               ▼
                                        ┌─────────────┐
                                        │   Kafka     │
                                        │   Queue     │
                                        └─────────────┘
                                               │
                    ┌──────────────────────────────────────┐
                    │                                      │
                    ▼                                      ▼
           ┌─────────────┐                      ┌─────────────┐
           │Transformation│                      │   Storage   │
           │  Service    │                      │  Service   │
           └─────────────┘                      └─────────────┘
```

---

## 2. Authentication

### Headers bắt buộc

```http
POST /api/processing/ingest/v1
Authorization: Bearer <jwt_token>
Content-Type: application/json
```

### JWT Token Structure

Token được tạo từ User Service sau khi đăng nhập thành công.

| Claim | Mô tả | Ví dụ |
|-------|-------|-------|
| `sub` | User ID | `42` |
| `email` | User email | `user@example.com` |
| `iat` | Issued at timestamp | `1704067200` |
| `exp` | Expiration timestamp | `1704153600` |

### Ví dụ đăng nhập để lấy token

```bash
# Bước 1: Đăng nhập
curl -X POST http://localhost:8080/api/users/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "user@example.com",
    "password": "password123"
  }'

# Response:
# {
#   "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
#   "userId": 42
# }

# Bước 2: Sử dụng token để gọi ingest
curl -X POST http://localhost:8080/api/processing/ingest/v1 \
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." \
  -H "Content-Type: application/json" \
  -d '{...}'
```

---

## 3. Endpoint Details

### URL

```
Development:  http://localhost:8084/processing/ingest/v1
Production:    http://<api-gateway>/api/processing/ingest/v1
```

### Headers

| Header | Bắt buộc | Mô tả |
|--------|-----------|-------|
| `Authorization` | ✅ | `Bearer <jwt_token>` |
| `Content-Type` | ✅ | `application/json` |
| `X-Idempotency-Key` | ❌ | UUID cho idempotency (khuyến nghị) |
| `X-Request-ID` | ❌ | Request tracking ID |

---

## 4. Request Schema

### 4.1 Root Object: `BoracleIngestEnvelopeV1`

```json
{
  "schemaVersion": 1,
  "envelopeId": "uuid-v4",
  "idempotencyKey": "string-16-to-128-chars",
  "source": "BLE | HEALTH_KIT | HEALTH_CONNECT | MANUAL | UNKNOWN",
  "sourceVersion": "string",
  "userId": "string-or-number",
  "device": { ... },
  "syncContext": { ... },
  "observations": [ ... ],
  "sentAt": "ISO-8601-datetime",
  "capturedAt": "ISO-8601-datetime",
  "rawPayload": { ... },
  "tags": { ... },
  "trace": { ... }
}
```

### 4.2 Field Details

#### Root Fields

| Field | Type | Required | Mô tả | Constraints |
|-------|------|----------|-------|-------------|
| `schemaVersion` | `number` | ✅ | Version của contract | Phải = 1 |
| `envelopeId` | `string` (UUID) | ✅ | ID duy nhất của request | UUID v4 hợp lệ |
| `idempotencyKey` | `string` | ✅ | Key chống trùng lặp | 16-128 ký tự |
| `source` | `enum` | ✅ | Nguồn dữ liệu | Xem enum bên dưới |
| `sourceVersion` | `string` | ✅ | Version của adapter | Non-empty |
| `userId` | `string \| number` | ✅ | User ID trong hệ thống | Parse được về integer |
| `device` | `object` | ✅ | Thông tin thiết bị | Theo Device schema |
| `syncContext` | `object` | ✅ | Context của sync | Theo SyncContext schema |
| `observations` | `array` | ✅ | Danh sách observations | Min 1 item |
| `sentAt` | `string` | ✅ | Thời điểm gửi | ISO-8601 UTC |
| `capturedAt` | `string` | ❌ | Thời điểm capture tổng quát | <= sentAt |
| `rawPayload` | `object` | ❌ | Payload gốc để audit | Không chứa PII |
| `tags` | `object` | ❌ | Metadata bổ sung | Key/value pairs |
| `trace` | `object` | ❌ | Diagnostic info | Optional |

### 4.3 Device Schema

```json
{
  "deviceId": "polar-h10-abc123",
  "deviceType": "BLE_HEART_RATE_SENSOR",
  "osName": "ANDROID | IOS | UNKNOWN",
  "deviceName": "Polar H10",
  "manufacturer": "Polar",
  "model": "H10",
  "osVersion": "14",
  "hardwareVersion": "rev-a",
  "firmwareVersion": "3.2.11",
  "appInstalledDeviceId": "app-dev-91"
}
```

| Field | Type | Required | Mô tả |
|-------|------|----------|-------|
| `deviceId` | `string` | ✅ | ID thiết bị ở nguồn |
| `deviceType` | `string` | ✅ | Loại thiết bị/nguồn |
| `osName` | `enum` | ✅ | Hệ điều hành |
| `deviceName` | `string` | ❌ | Tên hiển thị |
| `manufacturer` | `string` | ❌ | Hãng sản xuất |
| `model` | `string` | ❌ | Model |
| `osVersion` | `string` | ❌ | Version OS |
| `hardwareVersion` | `string` | ❌ | Version hardware |
| `firmwareVersion` | `string` | ❌ | Version firmware |
| `appInstalledDeviceId` | `string` | ❌ | Internal device ID |

### 4.4 SyncContext Schema

```json
{
  "appVersion": "2.3.1",
  "platform": "ANDROID | IOS | UNKNOWN",
  "syncMode": "REALTIME | BATCH | MANUAL | RETRY",
  "timezone": "Asia/Ho_Chi_Minh",
  "locale": "vi-VN",
  "syncedAt": "2026-04-12T10:23:02Z",
  "sessionId": "sync-session-88",
  "appBuildNumber": "20301",
  "networkType": "wifi",
  "retryCount": 0,
  "ingestionWindowStart": "2026-04-12T10:00:00Z",
  "ingestionWindowEnd": "2026-04-12T10:20:00Z"
}
```

### 4.5 Observation Schema

```json
{
  "observationId": "uuid-v4",
  "metricKey": "heart_rate",
  "valueType": "NUMBER | STRING | BOOLEAN",
  "value": 92,
  "unit": "BPM",
  "capturedAt": "2026-04-12T10:22:58Z",
  "source": "BLE",
  "valueSource": "device",
  "measurementMethod": "DEVICE_SYNC | SYSTEM_API | MANUAL_INPUT | DERIVED | UNKNOWN",
  "dataQuality": "HIGH | MEDIUM | LOW | UNKNOWN",
  "confidenceScore": 0.92,
  "secondaryValues": {
    "rr_intervals_ms": [820, 810, 830]
  },
  "rawRef": "raw-0",
  "notes": "artifact filtered",
  "flags": {
    "motion": true
  },
  "derivedFrom": ["obs-a", "obs-b"],
  "vendorMetricKey": "HKQuantityTypeIdentifierHeartRate",
  "sensorType": "heart_rate_monitor",
  "serviceUuid": "0000180d-0000-1000-8000-00805f9b34fb",
  "characteristicUuid": "00002a37-0000-1000-8000-00805f9b34fb"
}
```

### 4.6 Enums Catalog

#### Source Enum

```typescript
enum Source {
  BLE              = "BLE",              // Bluetooth Low Energy sensors
  HEALTH_KIT       = "HEALTH_KIT",       // Apple HealthKit
  HEALTH_CONNECT   = "HEALTH_CONNECT",   // Google Health Connect
  MANUAL           = "MANUAL",            // Manual user input
  UNKNOWN          = "UNKNOWN"            // Unknown source
}
```

#### ValueType Enum

```typescript
enum ValueType {
  NUMBER  = "NUMBER",   // Numeric values
  STRING  = "STRING",   // Text values
  BOOLEAN = "BOOLEAN"   // True/false values
}
```

#### MeasurementMethod Enum

```typescript
enum MeasurementMethod {
  DEVICE_SYNC    = "DEVICE_SYNC",    // Synced from device
  SYSTEM_API     = "SYSTEM_API",     // Retrieved from system API
  MANUAL_INPUT   = "MANUAL_INPUT",   // User manually entered
  DERIVED        = "DERIVED",        // Calculated from other values
  UNKNOWN        = "UNKNOWN"         // Unknown method
}
```

#### DataQuality Enum

```typescript
enum DataQuality {
  HIGH    = "HIGH",    // High confidence, reliable
  MEDIUM  = "MEDIUM",  // Medium confidence
  LOW     = "LOW",     // Low confidence, may need review
  UNKNOWN = "UNKNOWN"  // Quality unknown
}
```

#### Unit Enum

```typescript
enum Unit {
  // Heart rate & vitals
  BPM        = "BPM",         // Beats per minute
  PERCENT    = "PERCENT",     // Percentage (0-100)
  MMHG       = "MMHG",        // Blood pressure mmHg
  BR_PER_MIN = "BR_PER_MIN",  // Breaths per minute

  // Body metrics
  KG         = "KG",          // Kilograms
  LBS        = "LBS",         // Pounds
  CM         = "CM",          // Centimeters
  M          = "M",           // Meters

  // Activity
  STEPS      = "STEPS",       // Step count
  KCAL       = "KCAL",        // Kilocalories
  METER      = "METER",       // Meters
  KM         = "KM",          // Kilometers
  FLOOR      = "FLOOR",       // Floors climbed

  // Blood
  MG_DL      = "MG_DL",       // mg/dL blood glucose
  MMOL_L     = "MMOL_L",      // mmol/L blood glucose

  // Temperature
  CELSIUS    = "CELSIUS",     // Celsius
  FAHRENHEIT = "FAHRENHEIT",  // Fahrenheit

  // Other
  WATT       = "WATT",        // Power
  COUNT      = "COUNT",       // Generic count
  HOUR       = "HOUR",         // Hours
  MS         = "MS",          // Milliseconds
  RAW        = "RAW",         // Raw/unprocessed
  STRING     = "STRING",      // String value
  UNKNOWN    = "UNKNOWN"      // Unknown unit
}
```

### 4.7 Metric Catalog

| Metric Key | Unit | Mô tả | Nguồn phổ biến |
|------------|------|-------|---------------|
| `heart_rate` | BPM | Nhịp tim | BLE, HealthKit |
| `resting_heart_rate` | BPM | Nhịp tim nghỉ | HealthKit |
| `steps` | STEPS | Số bước chân | HealthKit, Health Connect |
| `sleep_hours` | HOUR | Giờ ngủ | HealthKit, Health Connect |
| `sleep_deep_hours` | HOUR | Giấc ngủ sâu | HealthKit |
| `sleep_light_hours` | HOUR | Giấc ngủ nông | HealthKit |
| `sleep_rem_hours` | HOUR | Giấc ngủ REM | HealthKit |
| `spo2` | PERCENT | Độ bão hòa oxy | BLE |
| `systolic_bp` | MMHG | Huyết áp tâm thu | MANUAL |
| `diastolic_bp` | MMHG | Huyết áp tâm trương | MANUAL |
| `weight` | KG | Cân nặng | MANUAL, Scale |
| `height` | CM | Chiều cao | MANUAL |
| `bmi` | COUNT | Chỉ số BMI | DERIVED |
| `respiratory_rate` | BR_PER_MIN | Tần số hô hấp | HealthKit |
| `active_energy` | KCAL | Năng lượng hoạt động | HealthKit |
| `distance` | KM | Quãng đường | HealthKit |
| `floors_climbed` | FLOOR | Số tầng leo | HealthKit |
| `hrv_sdnn` | MS | HRV SDNN | HealthKit |
| `temperature` | CELSIUS | Nhiệt độ cơ thể | HEALTH_CONNECT |
| `blood_glucose` | MG_DL hoặc MMOL_L | Đường huyết | MANUAL |

---

## 5. Response Schema

### 5.1 Success Response (HTTP 202)

```json
{
  "ingestId": "a2cf08c5-7d2d-47b5-a50d-2f6ad6f8e2d1",
  "schemaVersion": 1,
  "status": "ACCEPTED | PARTIAL | REJECTED",
  "envelopeId": "3f8b3f8a-2a7e-4f72-8b1a-6fc1b0db8b91",
  "acceptedCount": 10,
  "rejectedCount": 2,
  "warnings": [
    {
      "code": "INGEST_UNKNOWN_METRIC_ACCEPTED_AS_DYNAMIC",
      "message": "Metric accepted as dynamic",
      "observationId": "optional-uuid",
      "metricKey": "custom_metric"
    }
  ],
  "errors": [
    {
      "code": "INGEST_INVALID_UNIT_FOR_METRIC",
      "message": "Unit not allowed for metric",
      "field": "observations[1].unit",
      "observationId": "uuid",
      "metricKey": "heart_rate"
    }
  ],
  "serverTime": "2026-04-12T10:23:03Z",
  "processingLatencyMs": 38
}
```

### 5.2 Response Fields

| Field | Type | Mô tả |
|-------|------|-------|
| `ingestId` | `string` (UUID) | Server-generated ID cho request này |
| `schemaVersion` | `number` | Version của response schema (luôn = 1) |
| `status` | `enum` | ACCEPTED, PARTIAL, hoặc REJECTED |
| `envelopeId` | `string` | Echo của request envelopeId |
| `acceptedCount` | `number` | Số observation được chấp nhận |
| `rejectedCount` | `number` | Số observation bị từ chối |
| `warnings` | `array` | Danh sách cảnh báo (không ngăn ingest) |
| `errors` | `array` | Danh sách lỗi (ngăn ingest) |
| `serverTime` | `string` | Thời điểm server xử lý xong |
| `processingLatencyMs` | `number` | Thời gian xử lý tính bằng ms |

### 5.3 Status Definitions

| Status | Ý nghĩa | Khi nào |
|--------|---------|---------|
| `ACCEPTED` | Tất cả observations đều được chấp nhận | `rejectedCount = 0` |
| `PARTIAL` | Một số observations được chấp nhận | `acceptedCount > 0 && rejectedCount > 0` |
| `REJECTED` | Tất cả observations bị từ chối | `acceptedCount = 0` |

---

## 6. HTTP Status Codes

| Status Code | Ý nghĩa | Khi nào server trả về |
|-------------|---------|------------------------|
| `202` | Accepted | Request hợp lệ, đang xử lý |
| `200` | OK | Idempotent replay (trả kết quả cũ) |
| `400` | Bad Request | Schema/field không hợp lệ |
| `401` | Unauthorized | Token không hợp lệ hoặc hết hạn |
| `409` | Conflict | Idempotency key trùng với request khác |
| `413` | Payload Too Large | Body vượt quá 1MB |
| `422` | Unprocessable Entity | Semantic validation fail |
| `429` | Too Many Requests | Rate limit exceeded |
| `500` | Internal Server Error | Lỗi server |

---

## 7. Error Handling

### 7.1 Error Codes

| Code | Mô tả | HTTP Status |
|------|-------|-------------|
| `INGEST_INVALID_SCHEMA_VERSION` | schemaVersion không = 1 | 400 |
| `INGEST_MISSING_REQUIRED_FIELD` | Thiếu field bắt buộc | 400 |
| `INGEST_INVALID_ENUM` | Enum value không hợp lệ | 400 |
| `INGEST_INVALID_UNIT_FOR_METRIC` | Unit không phù hợp với metric | 422 |
| `INGEST_INVALID_VALUE_TYPE` | Value type không khớp value | 400 |
| `INGEST_INVALID_TIMESTAMP` | Timestamp không hợp lệ | 400 |
| `INGEST_DUPLICATE_IDEMPOTENCY_KEY` | Idempotency key trùng (content khác) | 409 |
| `INGEST_PAYLOAD_TOO_LARGE` | Body > 1MB | 413 |
| `INGEST_TOO_MANY_OBSERVATIONS` | Observations > 500 | 413 |
| `INGEST_INTERNAL_ERROR` | Lỗi server nội bộ | 500 |

### 7.2 Error Response Example

```json
{
  "ingestId": "a2cf08c5-7d2d-47b5-a50d-2f6ad6f8e2d1",
  "schemaVersion": 1,
  "status": "REJECTED",
  "envelopeId": "3f8b3f8a-2a7e-4f72-8b1a-6fc1b0db8b91",
  "acceptedCount": 0,
  "rejectedCount": 3,
  "warnings": [],
  "errors": [
    {
      "code": "INGEST_MISSING_REQUIRED_FIELD",
      "message": "Required field is missing",
      "field": "device.deviceId"
    },
    {
      "code": "INGEST_INVALID_ENUM",
      "message": "Invalid enum value",
      "field": "source",
      "observationId": null
    },
    {
      "code": "INGEST_INVALID_UNIT_FOR_METRIC",
      "message": "Unit 'STEPS' is not valid for metric 'heart_rate'",
      "field": "observations[0].unit",
      "observationId": "74f6f905-3c96-4a35-bf8d-61fbb9ce2ca1",
      "metricKey": "heart_rate"
    }
  ],
  "serverTime": "2026-04-12T10:23:03Z",
  "processingLatencyMs": 15
}
```

### 7.3 Client Error Handling Guidelines

```typescript
// Pseudocode for error handling
async function handleIngestResponse(response: Response) {
  switch (response.status) {
    case 202:
      // Success - check status field
      const data = await response.json();
      if (data.status === 'ACCEPTED') {
        console.log('All observations accepted');
      } else if (data.status === 'PARTIAL') {
        console.log(`${data.acceptedCount} accepted, ${data.rejectedCount} rejected`);
        // Handle individual errors
        data.errors.forEach(e => console.error(`${e.metricKey}: ${e.message}`));
      } else if (data.status === 'REJECTED') {
        // All rejected - log and retry with fixes
        console.error('All observations rejected');
        // Fix issues and retry
      }
      break;

    case 200:
      // Idempotent replay - same result as before
      console.log('Idempotent replay, no action needed');
      break;

    case 400:
      // Fix payload and retry
      const errors = await response.json();
      console.error('Validation errors:', errors.errors);
      break;

    case 401:
      // Re-authenticate
      await reAuthenticate();
      break;

    case 409:
      // Idempotency conflict - same key, different payload
      console.error('Idempotency key conflict');
      break;

    case 413:
      // Reduce batch size
      await sendInSmallerBatches();
      break;

    case 429:
      // Rate limited - wait and retry
      const retryAfter = response.headers.get('Retry-After');
      await sleep(parseInt(retryAfter) * 1000);
      break;

    default:
      console.error('Unexpected error:', response.status);
  }
}
```

---

## 8. Idempotency & Deduplication

### 8.1 Idempotency Headers

```http
X-Idempotency-Key: usr42-20260412T102300Z-batch-001
```

### 8.2 Idempotency Rules

| Scenario | Behavior |
|----------|----------|
| First request | Xử lý bình thường, lưu result với key |
| Replay với cùng key + body | Trả về result cũ (HTTP 200) |
| Replay với cùng key + khác body | Trả về HTTP 409 Conflict |
| TTL expired (24h) | Coi như request mới |

### 8.3 Idempotency Key Format

```
Format: {userId}-{timestamp}-{batchId}
Example: usr42-20260412T102300Z-batch-001
```

### 8.4 Observation Deduplication

Backend deduplicate observations dựa trên:

```
userId + metricKey + capturedAt + value + source + deviceId
```

---

## 9. Data Quality Guidelines

### 9.1 Quality Scoring

| Quality | Confidence Score | Use Case |
|---------|------------------|----------|
| `HIGH` | 0.9 - 1.0 | Production metrics, alerts |
| `MEDIUM` | 0.6 - 0.89 | Analytics, trends |
| `LOW` | 0.3 - 0.59 | Debugging, manual review |
| `UNKNOWN` | < 0.3 hoặc null | Exclude from critical features |

### 9.2 Quality Indicators

```typescript
function determineDataQuality(observation: Observation): DataQuality {
  // HIGH quality indicators
  if (
    observation.measurementMethod === 'DEVICE_SYNC' &&
    observation.valueSource === 'device' &&
    observation.confidenceScore >= 0.9
  ) {
    return 'HIGH';
  }

  // MEDIUM quality indicators
  if (
    observation.measurementMethod === 'SYSTEM_API' &&
    observation.confidenceScore >= 0.6
  ) {
    return 'MEDIUM';
  }

  // LOW quality indicators
  if (
    observation.measurementMethod === 'MANUAL_INPUT' ||
    observation.confidenceScore < 0.6
  ) {
    return 'LOW';
  }

  return 'UNKNOWN';
}
```

### 9.3 Secondary Values Examples

| Metric | Secondary Values | Purpose |
|--------|-----------------|---------|
| `heart_rate` | `rr_intervals_ms` | RR intervals for HRV analysis |
| `heart_rate` | `sample_count` | Number of samples averaged |
| `steps` | `distance_meters` | Calculated distance |
| `sleep_hours` | `awake_minutes` | Time awake during sleep |

---

## 10. Use Cases & Examples

### 10.1 BLE Heart Rate Sensor

```json
{
  "schemaVersion": 1,
  "envelopeId": "3f8b3f8a-2a7e-4f72-8b1a-6fc1b0db8b91",
  "idempotencyKey": "usr42-20260412T102300Z-hr-001",
  "source": "BLE",
  "sourceVersion": "ble-adapter-1.2.0",
  "userId": "42",
  "device": {
    "deviceId": "polar-h10-abc123",
    "deviceType": "BLE_HEART_RATE_SENSOR",
    "osName": "ANDROID",
    "deviceName": "Polar H10",
    "manufacturer": "Polar",
    "model": "H10",
    "firmwareVersion": "3.2.11"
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
      "value": 72,
      "unit": "BPM",
      "capturedAt": "2026-04-12T10:22:58Z",
      "source": "BLE",
      "valueSource": "device",
      "measurementMethod": "DEVICE_SYNC",
      "dataQuality": "HIGH",
      "confidenceScore": 0.95,
      "secondaryValues": {
        "rr_intervals_ms": [833, 845, 828]
      },
      "serviceUuid": "0000180d-0000-1000-8000-00805f9b34fb",
      "characteristicUuid": "00002a37-0000-1000-8000-00805f9b34fb"
    }
  ]
}
```

### 10.2 Apple HealthKit (iOS)

```json
{
  "schemaVersion": 1,
  "envelopeId": "4a9c4e9b-3b8f-5d83-9c2b-7ed1c0fe3db2",
  "idempotencyKey": "usr42-20260412T093000Z-hk-001",
  "source": "HEALTH_KIT",
  "sourceVersion": "healthkit-adapter-1.0.0",
  "userId": "42",
  "device": {
    "deviceId": "iphone-15-pro-abc123",
    "deviceType": "MOBILE_PHONE",
    "osName": "IOS",
    "deviceName": "iPhone 15 Pro",
    "manufacturer": "Apple",
    "model": "iPhone 15 Pro",
    "osVersion": "17.4"
  },
  "syncContext": {
    "appVersion": "2.3.1",
    "platform": "IOS",
    "syncMode": "BATCH",
    "timezone": "Asia/Ho_Chi_Minh",
    "locale": "vi-VN",
    "syncedAt": "2026-04-12T09:30:00Z",
    "ingestionWindowStart": "2026-04-11T00:00:00Z",
    "ingestionWindowEnd": "2026-04-12T09:30:00Z"
  },
  "sentAt": "2026-04-12T09:30:00Z",
  "observations": [
    {
      "observationId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      "metricKey": "steps",
      "valueType": "NUMBER",
      "value": 8500,
      "unit": "STEPS",
      "capturedAt": "2026-04-12T09:00:00Z",
      "source": "HEALTH_KIT",
      "valueSource": "device",
      "measurementMethod": "DEVICE_SYNC",
      "dataQuality": "HIGH",
      "confidenceScore": 0.98,
      "vendorMetricKey": "HKQuantityTypeIdentifierStepCount"
    },
    {
      "observationId": "b2c3d4e5-f6a7-8901-bcde-f23456789012",
      "metricKey": "heart_rate",
      "valueType": "NUMBER",
      "value": 68,
      "unit": "BPM",
      "capturedAt": "2026-04-12T09:00:00Z",
      "source": "HEALTH_KIT",
      "valueSource": "device",
      "measurementMethod": "DEVICE_SYNC",
      "dataQuality": "HIGH",
      "confidenceScore": 0.92,
      "vendorMetricKey": "HKQuantityTypeIdentifierHeartRate"
    },
    {
      "observationId": "c3d4e5f6-a7b8-9012-cdef-345678901234",
      "metricKey": "sleep_hours",
      "valueType": "NUMBER",
      "value": 7.5,
      "unit": "HOUR",
      "capturedAt": "2026-04-12T07:00:00Z",
      "source": "HEALTH_KIT",
      "valueSource": "device",
      "measurementMethod": "DEVICE_SYNC",
      "dataQuality": "MEDIUM",
      "confidenceScore": 0.78,
      "secondaryValues": {
        "sleep_stage": "REM"
      },
      "vendorMetricKey": "HKCategoryTypeIdentifierSleepAnalysis"
    }
  ]
}
```

### 10.3 Google Health Connect (Android)

```json
{
  "schemaVersion": 1,
  "envelopeId": "5b0d5fac-4c9a-6e94-ad3c-8fe2d1af4ec3",
  "idempotencyKey": "usr42-20260412T080000Z-hc-001",
  "source": "HEALTH_CONNECT",
  "sourceVersion": "health-connect-1.0.0",
  "userId": "42",
  "device": {
    "deviceId": "pixel-8-pro-xyz789",
    "deviceType": "MOBILE_PHONE",
    "osName": "ANDROID",
    "deviceName": "Pixel 8 Pro",
    "manufacturer": "Google",
    "model": "Pixel 8 Pro",
    "osVersion": "14"
  },
  "syncContext": {
    "appVersion": "2.3.1",
    "platform": "ANDROID",
    "syncMode": "BATCH",
    "timezone": "Asia/Ho_Chi_Minh",
    "locale": "vi-VN",
    "syncedAt": "2026-04-12T08:00:00Z"
  },
  "sentAt": "2026-04-12T08:00:00Z",
  "observations": [
    {
      "observationId": "d4e5f6a7-b8c9-0123-defa-456789012345",
      "metricKey": "active_energy",
      "valueType": "NUMBER",
      "value": 450,
      "unit": "KCAL",
      "capturedAt": "2026-04-12T07:30:00Z",
      "source": "HEALTH_CONNECT",
      "valueSource": "device",
      "measurementMethod": "DEVICE_SYNC",
      "dataQuality": "HIGH",
      "confidenceScore": 0.94,
      "vendorMetricKey": "ActiveCaloriesBurned"
    },
    {
      "observationId": "e5f6a7b8-c9d0-1234-efab-567890123456",
      "metricKey": "distance",
      "valueType": "NUMBER",
      "value": 5.2,
      "unit": "KM",
      "capturedAt": "2026-04-12T07:30:00Z",
      "source": "HEALTH_CONNECT",
      "valueSource": "device",
      "measurementMethod": "DEVICE_SYNC",
      "dataQuality": "HIGH",
      "confidenceScore": 0.91
    }
  ]
}
```

### 10.4 Manual Input

```json
{
  "schemaVersion": 1,
  "envelopeId": "6c1e6d9c-5daa-7fa5-be4d-9f03e2bf5ed4",
  "idempotencyKey": "usr42-20260412T120000Z-manual-001",
  "source": "MANUAL",
  "sourceVersion": "manual-input-1.0.0",
  "userId": "42",
  "device": {
    "deviceId": "app-user-42",
    "deviceType": "MOBILE_APP",
    "osName": "ANDROID",
    "deviceName": "Samsung Galaxy S24"
  },
  "syncContext": {
    "appVersion": "2.3.1",
    "platform": "ANDROID",
    "syncMode": "MANUAL",
    "timezone": "Asia/Ho_Chi_Minh",
    "locale": "vi-VN",
    "syncedAt": "2026-04-12T12:00:00Z"
  },
  "sentAt": "2026-04-12T12:00:00Z",
  "observations": [
    {
      "observationId": "f6a7b8c9-d0e1-2345-fabc-678901234567",
      "metricKey": "weight",
      "valueType": "NUMBER",
      "value": 70.5,
      "unit": "KG",
      "capturedAt": "2026-04-12T12:00:00Z",
      "source": "MANUAL",
      "valueSource": "manual",
      "measurementMethod": "MANUAL_INPUT",
      "dataQuality": "LOW",
      "confidenceScore": 0.5,
      "notes": "Self-reported weight"
    },
    {
      "observationId": "a7b8c9d0-e1f2-3456-abcd-789012345678",
      "metricKey": "systolic_bp",
      "valueType": "NUMBER",
      "value": 120,
      "unit": "MMHG",
      "capturedAt": "2026-04-12T12:00:00Z",
      "source": "MANUAL",
      "valueSource": "manual",
      "measurementMethod": "MANUAL_INPUT",
      "dataQuality": "LOW",
      "confidenceScore": 0.5,
      "notes": "Blood pressure reading"
    },
    {
      "observationId": "b8c9d0e1-f2a3-4567-bcde-890123456789",
      "metricKey": "diastolic_bp",
      "valueType": "NUMBER",
      "value": 80,
      "unit": "MMHG",
      "capturedAt": "2026-04-12T12:00:00Z",
      "source": "MANUAL",
      "valueSource": "manual",
      "measurementMethod": "MANUAL_INPUT",
      "dataQuality": "LOW",
      "confidenceScore": 0.5,
      "notes": "Blood pressure reading"
    }
  ]
}
```

### 10.5 Multiple Observations (Mixed Sources)

```json
{
  "schemaVersion": 1,
  "envelopeId": "7d2e7eae-6ebc-8fb6-cf5e-a014f3cf6fe5",
  "idempotencyKey": "usr42-20260412T110000Z-mixed-001",
  "source": "BLE",
  "sourceVersion": "multi-source-adapter-1.0.0",
  "userId": "42",
  "device": {
    "deviceId": "boracle-app-device-42",
    "deviceType": "MOBILE_APP",
    "osName": "ANDROID"
  },
  "syncContext": {
    "appVersion": "2.3.1",
    "platform": "ANDROID",
    "syncMode": "BATCH",
    "timezone": "Asia/Ho_Chi_Minh",
    "locale": "vi-VN",
    "syncedAt": "2026-04-12T11:00:00Z"
  },
  "sentAt": "2026-04-12T11:00:00Z",
  "observations": [
    {
      "observationId": "uuid-1",
      "metricKey": "heart_rate",
      "valueType": "NUMBER",
      "value": 75,
      "unit": "BPM",
      "capturedAt": "2026-04-12T10:55:00Z",
      "source": "BLE",
      "valueSource": "device",
      "measurementMethod": "DEVICE_SYNC",
      "dataQuality": "HIGH",
      "confidenceScore": 0.95,
      "serviceUuid": "0000180d-0000-1000-8000-00805f9b34fb",
      "characteristicUuid": "00002a37-0000-1000-8000-00805f9b34fb"
    },
    {
      "observationId": "uuid-2",
      "metricKey": "spo2",
      "valueType": "NUMBER",
      "value": 98,
      "unit": "PERCENT",
      "capturedAt": "2026-04-12T10:55:00Z",
      "source": "BLE",
      "valueSource": "device",
      "measurementMethod": "DEVICE_SYNC",
      "dataQuality": "HIGH",
      "confidenceScore": 0.92
    },
    {
      "observationId": "uuid-3",
      "metricKey": "steps",
      "valueType": "NUMBER",
      "value": 10000,
      "unit": "STEPS",
      "capturedAt": "2026-04-12T10:50:00Z",
      "source": "HEALTH_CONNECT",
      "valueSource": "device",
      "measurementMethod": "DEVICE_SYNC",
      "dataQuality": "HIGH",
      "confidenceScore": 0.96
    }
  ]
}
```

---

## 11. Postman Collection

### 11.1 Environment Variables

```json
{
  "id": "boracle-local",
  "name": "Boracle Local",
  "values": [
    {
      "key": "baseUrl",
      "value": "http://localhost:8080",
      "type": "default"
    },
    {
      "key": "jwtToken",
      "value": "",
      "type": "secret"
    },
    {
      "key": "userId",
      "value": "42",
      "type": "default"
    }
  ]
}
```

### 11.2 Collections

```json
{
  "info": {
    "name": "Boracle Ingest API",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "variable": [
    {
      "key": "baseUrl",
      "value": "http://localhost:8080"
    }
  ],
  "item": [
    {
      "name": "1. Authentication",
      "item": [
        {
          "name": "Login",
          "event": [
            {
              "listen": "test",
              "script": {
                "exec": [
                  "var jsonData = pm.response.json();",
                  "pm.collectionVariables.set('jwtToken', jsonData.token);",
                  "pm.collectionVariables.set('userId', jsonData.userId);"
                ]
              }
            }
          ],
          "request": {
            "method": "POST",
            "header": [],
            "body": {
              "mode": "raw",
              "raw": "{\n    \"email\": \"user@example.com\",\n    \"password\": \"password123\"\n}"
            },
            "url": {
              "raw": "{{baseUrl}}/api/users/auth/login",
              "host": ["{{baseUrl}}"],
              "path": ["api", "users", "auth", "login"]
            }
          }
        }
      ]
    },
    {
      "name": "2. Ingest",
      "item": [
        {
          "name": "Ingest BLE Heart Rate",
          "request": {
            "method": "POST",
            "header": [
              {
                "key": "Authorization",
                "value": "Bearer {{jwtToken}}",
                "type": "text"
              },
              {
                "key": "X-Idempotency-Key",
                "value": "{{userId}}-{{$timestamp}}-hr-{{$guid}}",
                "type": "text"
              }
            ],
            "body": {
              "mode": "raw",
              "raw": "{\n    \"schemaVersion\": 1,\n    \"envelopeId\": \"{{$guid}}\",\n    \"idempotencyKey\": \"{{userId}}-{{$timestamp}}-hr-001\",\n    \"source\": \"BLE\",\n    \"sourceVersion\": \"ble-adapter-1.2.0\",\n    \"userId\": \"{{userId}}\",\n    \"device\": {\n        \"deviceId\": \"polar-h10-abc123\",\n        \"deviceType\": \"BLE_HEART_RATE_SENSOR\",\n        \"osName\": \"ANDROID\",\n        \"deviceName\": \"Polar H10\",\n        \"manufacturer\": \"Polar\",\n        \"model\": \"H10\"\n    },\n    \"syncContext\": {\n        \"appVersion\": \"2.3.1\",\n        \"platform\": \"ANDROID\",\n        \"syncMode\": \"BATCH\",\n        \"timezone\": \"Asia/Ho_Chi_Minh\",\n        \"locale\": \"vi-VN\",\n        \"syncedAt\": \"{{$isoTimestamp}}\"\n    },\n    \"sentAt\": \"{{$isoTimestamp}}\",\n    \"observations\": [\n        {\n            \"observationId\": \"{{$guid}}\",\n            \"metricKey\": \"heart_rate\",\n            \"valueType\": \"NUMBER\",\n            \"value\": 72,\n            \"unit\": \"BPM\",\n            \"capturedAt\": \"{{$isoTimestamp}}\",\n            \"source\": \"BLE\",\n            \"valueSource\": \"device\",\n            \"measurementMethod\": \"DEVICE_SYNC\",\n            \"dataQuality\": \"HIGH\",\n            \"confidenceScore\": 0.95,\n            \"secondaryValues\": {\n                \"rr_intervals_ms\": [833, 845, 828]\n            },\n            \"serviceUuid\": \"0000180d-0000-1000-8000-00805f9b34fb\",\n            \"characteristicUuid\": \"00002a37-0000-1000-8000-00805f9b34fb\"\n        }\n    ]\n}"
            },
            "url": {
              "raw": "{{baseUrl}}/api/processing/ingest/v1",
              "host": ["{{baseUrl}}"],
              "path": ["api", "processing", "ingest", "v1"]
            }
          },
          "event": [
            {
              "listen": "test",
              "script": {
                "exec": [
                  "pm.test('Status is 202 or 200', function() {",
                  "    pm.expect(pm.response.code).to.be.oneOf([202, 200]);",
                  "});",
                  "",
                  "pm.test('Response has status field', function() {",
                  "    var jsonData = pm.response.json();",
                  "    pm.expect(jsonData).to.have.property('status');",
                  "});"
                ]
              }
            }
          ]
        },
        {
          "name": "Ingest HealthKit Data",
          "request": {
            "method": "POST",
            "header": [
              {
                "key": "Authorization",
                "value": "Bearer {{jwtToken}}",
                "type": "text"
              },
              {
                "key": "X-Idempotency-Key",
                "value": "{{userId}}-{{$timestamp}}-hk-{{$guid}}",
                "type": "text"
              }
            ],
            "body": {
              "mode": "raw",
              "raw": "{\n    \"schemaVersion\": 1,\n    \"envelopeId\": \"{{$guid}}\",\n    \"idempotencyKey\": \"{{userId}}-{{$timestamp}}-hk-001\",\n    \"source\": \"HEALTH_KIT\",\n    \"sourceVersion\": \"healthkit-adapter-1.0.0\",\n    \"userId\": \"{{userId}}\",\n    \"device\": {\n        \"deviceId\": \"iphone-15-pro-abc123\",\n        \"deviceType\": \"MOBILE_PHONE\",\n        \"osName\": \"IOS\",\n        \"deviceName\": \"iPhone 15 Pro\",\n        \"manufacturer\": \"Apple\",\n        \"model\": \"iPhone 15 Pro\",\n        \"osVersion\": \"17.4\"\n    },\n    \"syncContext\": {\n        \"appVersion\": \"2.3.1\",\n        \"platform\": \"IOS\",\n        \"syncMode\": \"BATCH\",\n        \"timezone\": \"Asia/Ho_Chi_Minh\",\n        \"locale\": \"vi-VN\",\n        \"syncedAt\": \"{{$isoTimestamp}}\"\n    },\n    \"sentAt\": \"{{$isoTimestamp}}\",\n    \"observations\": [\n        {\n            \"observationId\": \"{{$guid}}\",\n            \"metricKey\": \"steps\",\n            \"valueType\": \"NUMBER\",\n            \"value\": 8500,\n            \"unit\": \"STEPS\",\n            \"capturedAt\": \"{{$isoTimestamp}}\",\n            \"source\": \"HEALTH_KIT\",\n            \"valueSource\": \"device\",\n            \"measurementMethod\": \"DEVICE_SYNC\",\n            \"dataQuality\": \"HIGH\",\n            \"confidenceScore\": 0.98,\n            \"vendorMetricKey\": \"HKQuantityTypeIdentifierStepCount\"\n        }\n    ]\n}"
            },
            "url": {
              "raw": "{{baseUrl}}/api/processing/ingest/v1",
              "host": ["{{baseUrl}}"],
              "path": ["api", "processing", "ingest", "v1"]
            }
          }
        },
        {
          "name": "Ingest Manual Blood Pressure",
          "request": {
            "method": "POST",
            "header": [
              {
                "key": "Authorization",
                "value": "Bearer {{jwtToken}}",
                "type": "text"
              },
              {
                "key": "X-Idempotency-Key",
                "value": "{{userId}}-{{$timestamp}}-manual-{{$guid}}",
                "type": "text"
              }
            ],
            "body": {
              "mode": "raw",
              "raw": "{\n    \"schemaVersion\": 1,\n    \"envelopeId\": \"{{$guid}}\",\n    \"idempotencyKey\": \"{{userId}}-{{$timestamp}}-manual-001\",\n    \"source\": \"MANUAL\",\n    \"sourceVersion\": \"manual-input-1.0.0\",\n    \"userId\": \"{{userId}}\",\n    \"device\": {\n        \"deviceId\": \"app-user-{{userId}}\",\n        \"deviceType\": \"MOBILE_APP\",\n        \"osName\": \"ANDROID\"\n    },\n    \"syncContext\": {\n        \"appVersion\": \"2.3.1\",\n        \"platform\": \"ANDROID\",\n        \"syncMode\": \"MANUAL\",\n        \"timezone\": \"Asia/Ho_Chi_Minh\",\n        \"locale\": \"vi-VN\",\n        \"syncedAt\": \"{{$isoTimestamp}}\"\n    },\n    \"sentAt\": \"{{$isoTimestamp}}\",\n    \"observations\": [\n        {\n            \"observationId\": \"{{$guid}}\",\n            \"metricKey\": \"systolic_bp\",\n            \"valueType\": \"NUMBER\",\n            \"value\": 120,\n            \"unit\": \"MMHG\",\n            \"capturedAt\": \"{{$isoTimestamp}}\",\n            \"source\": \"MANUAL\",\n            \"valueSource\": \"manual\",\n            \"measurementMethod\": \"MANUAL_INPUT\",\n            \"dataQuality\": \"LOW\",\n            \"confidenceScore\": 0.5,\n            \"notes\": \"Self-reported blood pressure\"\n        },\n        {\n            \"observationId\": \"{{$guid}}\",\n            \"metricKey\": \"diastolic_bp\",\n            \"valueType\": \"NUMBER\",\n            \"value\": 80,\n            \"unit\": \"MMHG\",\n            \"capturedAt\": \"{{$isoTimestamp}}\",\n            \"source\": \"MANUAL\",\n            \"valueSource\": \"manual\",\n            \"measurementMethod\": \"MANUAL_INPUT\",\n            \"dataQuality\": \"LOW\",\n            \"confidenceScore\": 0.5,\n            \"notes\": \"Self-reported blood pressure\"\n        }\n    ]\n}"
            },
            "url": {
              "raw": "{{baseUrl}}/api/processing/ingest/v1",
              "host": ["{{baseUrl}}"],
              "path": ["api", "processing", "ingest", "v1"]
            }
          }
        }
      ]
    }
  ]
}
```

---

## 12. Mobile Integration Guide

### 12.1 Android (Kotlin) Example

```kotlin
import kotlinx.coroutines.*
import java.util.UUID
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

class BoracleIngestClient(
    private val baseUrl: String,
    private val tokenProvider: suspend () -> String
) {
    private val httpClient = OkHttpClient()
    private val json = Gson()

    data class IngestRequest(
        val schemaVersion: Int = 1,
        val envelopeId: String,
        val idempotencyKey: String,
        val source: String,
        val sourceVersion: String,
        val userId: String,
        val device: Device,
        val syncContext: SyncContext,
        val sentAt: String,
        val observations: List<Observation>
    )

    data class Device(
        val deviceId: String,
        val deviceType: String,
        val osName: String,
        val deviceName: String? = null,
        val manufacturer: String? = null,
        val model: String? = null,
        val osVersion: String? = null
    )

    data class SyncContext(
        val appVersion: String,
        val platform: String,
        val syncMode: String,
        val timezone: String,
        val locale: String,
        val syncedAt: String
    )

    data class Observation(
        val observationId: String,
        val metricKey: String,
        val valueType: String,
        val value: Any,
        val unit: String,
        val capturedAt: String,
        val source: String,
        val valueSource: String,
        val measurementMethod: String,
        val dataQuality: String,
        val confidenceScore: Double? = null,
        val secondaryValues: Map<String, Any>? = null
    )

    data class IngestResponse(
        val ingestId: String,
        val schemaVersion: Int,
        val status: String,
        val envelopeId: String,
        val acceptedCount: Int,
        val rejectedCount: Int,
        val warnings: List<WarningItem>,
        val errors: List<ErrorItem>,
        val serverTime: String,
        val processingLatencyMs: Long
    )

    data class WarningItem(
        val code: String,
        val message: String,
        val observationId: String? = null,
        val metricKey: String? = null
    )

    data class ErrorItem(
        val code: String,
        val message: String,
        val field: String? = null,
        val observationId: String? = null,
        val metricKey: String? = null
    )

    suspend fun ingest(
        userId: String,
        source: String,
        sourceVersion: String,
        observations: List<Observation>,
        deviceInfo: DeviceInfo
    ): Result<IngestResponse> = withContext(Dispatchers.IO) {
        try {
            val token = tokenProvider()
            val now = Instant.now()
            val formatter = DateTimeFormatter.ISO_INSTANT

            val request = IngestRequest(
                schemaVersion = 1,
                envelopeId = UUID.randomUUID().toString(),
                idempotencyKey = "$userId-${now.epochSecond}-${UUID.randomUUID().toString().take(8)}",
                source = source,
                sourceVersion = sourceVersion,
                userId = userId,
                device = Device(
                    deviceId = deviceInfo.deviceId,
                    deviceType = deviceInfo.deviceType,
                    osName = "ANDROID",
                    deviceName = deviceInfo.deviceName,
                    manufacturer = deviceInfo.manufacturer,
                    model = deviceInfo.model,
                    osVersion = deviceInfo.osVersion
                ),
                syncContext = SyncContext(
                    appVersion = BuildConfig.VERSION_NAME,
                    platform = "ANDROID",
                    syncMode = "BATCH",
                    timezone = ZoneId.systemDefault().id,
                    locale = Locale.getDefault().toString(),
                    syncedAt = formatter.format(now)
                ),
                sentAt = formatter.format(now),
                observations = observations
            )

            val requestBody = json.toJson(request)
            val httpRequest = Request.Builder()
                .url("$baseUrl/api/processing/ingest/v1")
                .addHeader("Authorization", "Bearer $token")
                .addHeader("Content-Type", "application/json")
                .addHeader("X-Idempotency-Key", request.idempotencyKey)
                .post(RequestBody.create(
                    MediaType.parse("application/json"),
                    requestBody
                ))
                .build()

            val response = httpClient.newCall(httpRequest).execute()
            val responseBody = response.body()?.string() ?: ""

            if (response.isSuccessful || response.code() == 202) {
                val ingestResponse = json.fromJson(responseBody, IngestResponse::class.java)
                Result.success(ingestResponse)
            } else {
                Result.failure(Exception("HTTP ${response.code()}: $responseBody"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    data class DeviceInfo(
        val deviceId: String,
        val deviceType: String,
        val deviceName: String,
        val manufacturer: String,
        val model: String,
        val osVersion: String
    )
}

// Usage
val client = BoracleIngestClient(
    baseUrl = "http://localhost:8080",
    tokenProvider = { getJwtToken() }
)

val observations = listOf(
    BoracleIngestClient.Observation(
        observationId = UUID.randomUUID().toString(),
        metricKey = "heart_rate",
        valueType = "NUMBER",
        value = 72,
        unit = "BPM",
        capturedAt = Instant.now().toString(),
        source = "BLE",
        valueSource = "device",
        measurementMethod = "DEVICE_SYNC",
        dataQuality = "HIGH",
        confidenceScore = 0.95
    )
)

val result = client.ingest(
    userId = "42",
    source = "BLE",
    sourceVersion = "ble-adapter-1.2.0",
    observations = observations,
    deviceInfo = BoracleIngestClient.DeviceInfo(
        deviceId = "polar-h10-abc123",
        deviceType = "BLE_HEART_RATE_SENSOR",
        deviceName = "Polar H10",
        manufacturer = "Polar",
        model = "H10",
        osVersion = Build.VERSION.SDK_INT.toString()
    )
)

result.onSuccess { response ->
    when (response.status) {
        "ACCEPTED" -> println("All accepted!")
        "PARTIAL" -> println("${response.acceptedCount} accepted, ${response.rejectedCount} rejected")
        "REJECTED" -> println("All rejected: ${response.errors}")
    }
}
```

### 12.2 iOS (Swift) Example

```swift
import Foundation

struct IngestRequest: Codable {
    let schemaVersion: Int = 1
    let envelopeId: String
    let idempotencyKey: String
    let source: String
    let sourceVersion: String
    let userId: String
    let device: Device
    let syncContext: SyncContext
    let sentAt: String
    let observations: [Observation]
}

struct Device: Codable {
    let deviceId: String
    let deviceType: String
    let osName: String
    let deviceName: String?
    let manufacturer: String?
    let model: String?
    let osVersion: String?
}

struct SyncContext: Codable {
    let appVersion: String
    let platform: String
    let syncMode: String
    let timezone: String
    let locale: String
    let syncedAt: String
}

struct Observation: Codable {
    let observationId: String
    let metricKey: String
    let valueType: String
    let value: AnyCodableValue
    let unit: String
    let capturedAt: String
    let source: String
    let valueSource: String
    let measurementMethod: String
    let dataQuality: String
    let confidenceScore: Double?
}

struct IngestResponse: Codable {
    let ingestId: String
    let schemaVersion: Int
    let status: String
    let envelopeId: String
    let acceptedCount: Int
    let rejectedCount: Int
    let warnings: [WarningItem]
    let errors: [ErrorItem]
    let serverTime: String
    let processingLatencyMs: Int
}

struct WarningItem: Codable {
    let code: String
    let message: String
    let observationId: String?
    let metricKey: String?
}

struct ErrorItem: Codable {
    let code: String
    let message: String
    let field: String?
    let observationId: String?
    let metricKey: String?
}

class BoracleIngestClient {
    private let baseUrl: String
    private let tokenProvider: () async -> String?

    init(baseUrl: String, tokenProvider: @escaping () async -> String?) {
        self.baseUrl = baseUrl
        self.tokenProvider = tokenProvider
    }

    func ingest(
        userId: String,
        source: String,
        sourceVersion: String,
        observations: [Observation]
    ) async throws -> IngestResponse {
        guard let token = await tokenProvider() else {
            throw BoracleError.unauthorized
        }

        let now = ISO8601DateFormatter().string(from: Date())
        let envelopeId = UUID().uuidString
        let idempotencyKey = "\(userId)-\(Int(now.timeIntervalSince1970))-\(UUID().uuidString.prefix(8))"

        let device = Device(
            deviceId: UIDevice.current.identifierForVendor?.uuidString ?? "unknown",
            deviceType: "MOBILE_PHONE",
            osName: "IOS",
            deviceName: UIDevice.current.name,
            manufacturer: "Apple",
            model: UIDevice.current.model,
            osVersion: UIDevice.current.systemVersion
        )

        let syncContext = SyncContext(
            appVersion: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0",
            platform: "IOS",
            syncMode: "BATCH",
            timezone: TimeZone.current.identifier,
            locale: Locale.current.identifier,
            syncedAt: now
        )

        let request = IngestRequest(
            envelopeId: envelopeId,
            idempotencyKey: idempotencyKey,
            source: source,
            sourceVersion: sourceVersion,
            userId: userId,
            device: device,
            syncContext: syncContext,
            sentAt: now,
            observations: observations
        )

        var urlRequest = URLRequest(url: URL(string: "\(baseUrl)/api/processing/ingest/v1")!)
        urlRequest.httpMethod = "POST"
        urlRequest.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        urlRequest.setValue("application/json", forHTTPHeaderField: "Content-Type")
        urlRequest.setValue(idempotencyKey, forHTTPHeaderField: "X-Idempotency-Key")
        urlRequest.httpBody = try JSONEncoder().encode(request)

        let (data, response) = try await URLSession.shared.data(for: urlRequest)

        guard let httpResponse = response as? HTTPURLResponse else {
            throw BoracleError.invalidResponse
        }

        if httpResponse.statusCode == 200 || httpResponse.statusCode == 202 {
            return try JSONDecoder().decode(IngestResponse.self, from: data)
        } else {
            throw BoracleError.serverError(statusCode: httpResponse.statusCode)
        }
    }
}

enum BoracleError: Error {
    case unauthorized
    case invalidResponse
    case serverError(statusCode: Int)
}

// Usage
let client = BoracleIngestClient(
    baseUrl: "http://localhost:8080",
    tokenProvider: { await getJwtToken() }
)

let observations = [
    Observation(
        observationId: UUID().uuidString,
        metricKey: "heart_rate",
        valueType: "NUMBER",
        value: AnyCodableValue(72),
        unit: "BPM",
        capturedAt: ISO8601DateFormatter().string(from: Date()),
        source: "HEALTH_KIT",
        valueSource: "device",
        measurementMethod: "DEVICE_SYNC",
        dataQuality: "HIGH",
        confidenceScore: 0.95
    )
]

let response = try await client.ingest(
    userId: "42",
    source: "HEALTH_KIT",
    sourceVersion: "healthkit-adapter-1.0.0",
    observations: observations
)

switch response.status {
case "ACCEPTED":
    print("All observations accepted")
case "PARTIAL":
    print("\(response.acceptedCount) accepted, \(response.rejectedCount) rejected")
case "REJECTED":
    print("All rejected: \(response.errors)")
default:
    break
}
```

---

## 13. Rate Limiting

### 13.1 Limits

| Endpoint | Limit | Window |
|----------|-------|--------|
| `/processing/ingest/v1` | 100 requests | Per minute per user |
| `/processing/ingest/v1` | 10,000 observations | Per minute per user |

### 13.2 Rate Limit Headers

```http
HTTP/1.1 202 Accepted
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 95
X-RateLimit-Reset: 1704067260
Retry-After: 60
```

### 13.3 Handling 429

```typescript
async function ingestWithRetry(
  request: IngestRequest,
  maxRetries: number = 3
): Promise<IngestResponse> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const response = await fetch('/api/processing/ingest/v1', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': request.idempotencyKey
      },
      body: JSON.stringify(request)
    });

    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After') || '60';
      await sleep(parseInt(retryAfter) * 1000);
      continue;
    }

    return response.json();
  }

  throw new Error('Rate limit exceeded after retries');
}
```

---

## 14. Changelog

### v1.0.0 (2026-04-12)

- **Added**: Initial release
- **Feature**: Canonical ingest endpoint for multi-source health data
- **Feature**: Idempotency support via `X-Idempotency-Key` header
- **Feature**: Detailed response with per-observation status
- **Feature**: Support for BLE, HealthKit, Health Connect, and manual sources
- **Feature**: Data quality scoring
- **Feature**: Unit validation per metric
- **Feature**: Raw payload preservation for audit

---

## Quick Reference Card

```
┌─────────────────────────────────────────────────────────────────┐
│  POST /api/processing/ingest/v1                                │
├─────────────────────────────────────────────────────────────────┤
│  Auth:     Bearer <jwt>                                         │
│  Headers:  X-Idempotency-Key: <uuid>                           │
├─────────────────────────────────────────────────────────────────┤
│  Required Fields:                                              │
│    schemaVersion = 1                                            │
│    envelopeId = UUID                                           │
│    idempotencyKey = string (16-128 chars)                      │
│    source = BLE|HEALTH_KIT|HEALTH_CONNECT|MANUAL|UNKNOWN       │
│    userId = string                                              │
│    device.* (deviceId, deviceType, osName required)            │
│    syncContext.* (appVersion, platform, syncMode, etc.)       │
│    observations[] (min 1, max 500)                             │
│    sentAt = ISO-8601                                            │
├─────────────────────────────────────────────────────────────────┤
│  Success:  HTTP 202                                             │
│    status = ACCEPTED | PARTIAL | REJECTED                      │
├─────────────────────────────────────────────────────────────────┤
│  Errors:                                                        │
│    400 - Validation error                                       │
│    401 - Unauthorized                                           │
│    409 - Idempotency conflict                                   │
│    413 - Payload too large                                      │
│    429 - Rate limited                                            │
└─────────────────────────────────────────────────────────────────┘
```

---

**Document Version**: 1.0.0  
**Last Updated**: 2026-04-12  
**Maintained By**: Boracle Backend Team
