# App Sync & Conflict Resolution Refactor

> Tài liệu này mô tả các thay đổi server-side và những gì app cần implement để đồng bộ đúng với kiến trúc mới.

---

## 1. Tổng quan kiến trúc

### Mental model: App là "tentative", Server là "authoritative"

```
App (offline-first)                      Server (authoritative)
────────────────────                     ──────────────────────
Raw observations → local resolution  →   Nhận observations → re-score độc lập
= "good enough" cho UX offline           = "correct" cho lịch sử và model tương lai

Khi online:
App push raw ─────────────────────────→ Server re-score
             ←───────────────────────── GET /canonical/sync
App reconcile local cache
```

App chạy conflict resolution cho **offline-first UX**, không phải vì nó chính xác hơn server.
Server là source of truth. App chỉ cần reconcile khi online.

### Hai loại delete — phân biệt quan trọng

| Loại | Ý nghĩa | Hành vi |
|---|---|---|
| **User-initiated delete** | User nói "data này sai/không muốn" | Permanent. Server không bao giờ resurrect. |
| **Algorithm demotion** | Record thua conflict resolution | Reversible. Server có thể re-evaluate. |

**Nguyên tắc cốt lõi: User intent > Algorithm decision, mọi lúc, mọi model version.**

---

## 2. Thay đổi server-side (app cần biết)

### 2.1 Conflict window: 30s → 60s

Server giờ dùng `conflictWindowSeconds = 60` để khớp với bucket 60s của app.
App cần verify lại không có chỗ nào hardcode 30s.

### 2.2 `resolutionVersion` trên mỗi canonical record

Server stamp mỗi canonical record với version của policy/model đã quyết định:
- Hiện tại: `"rule-v1"` (rule-based engine)
- Tương lai: `"model-v2"` khi deploy ML model

App dùng field này để biết record đã được re-score chưa.

### 2.3 Delete flow: hard-delete → soft-delete observations

**API không thay đổi.** App vẫn gửi `MetricSoftDeleteEvent` như cũ.

Thay đổi internal: server không còn hard-delete `metric_observations` nữa — thay vào đó set `user_deleted_at`. Hệ quả:
- Re-sync cùng `observationId` sau khi đã delete → server silently skip, không error
- Server re-score trong tương lai → không bao giờ chọn observation đã bị user xóa làm winner

### 2.4 Migrations DB đã chạy

| Migration | Column mới |
|---|---|
| V2 | `health_metric_points.resolution_version VARCHAR(32)` |
| V3 | `metric_observations.user_deleted_at TIMESTAMP` |
| V4 | `health_metric_points.updated_at TIMESTAMP` |

---

## 3. API Changes

### 3.1 Fields mới trong response đã có

#### `GET /storage/users/me/latest?metrics=heart_rate,spo2,...`

```jsonc
// Response item — fields mới thêm:
{
  "metricKey": "heart_rate",
  "metricValue": 72.0,
  "healthStatus": "NORMAL",
  "dataQuality": "HIGH",
  "confidenceScore": 0.85,
  "winnerSource": "POLAR_H10",

  // MỚI
  "resolutionVersion": "rule-v1",  // version nào đã resolve record này
  "idempotencyKey": "abc-123-xyz", // link về ingest request gốc
  "updatedAt": "2026-06-08T10:00:00", // lần cuối server cập nhật

  "recordedAt": "2026-06-08T09:55:00",
  "createdAt": "2026-06-08T09:56:00"
}
```

---

### 3.2 Endpoint mới — Reconcile Sync

```
GET /storage/users/me/canonical/sync
Authorization: Bearer <JWT>
```

**Query parameters:**

| Param | Required | Mô tả |
|---|---|---|
| `since` | Có | ISO-8601 datetime. Lần đầu dùng `1970-01-01T00:00:00`. Các lần sau dùng `syncedAt` từ response trước. |
| `metrics` | Không | Comma-separated metric keys. Bỏ trống = tất cả metrics. |

**Ví dụ request:**
```
GET /storage/users/me/canonical/sync?since=2026-06-07T10:00:00&metrics=heart_rate,spo2
```

**Response 200:**
```jsonc
{
  "syncedAt": "2026-06-08T10:30:00",  // ← lưu lại, dùng làm `since` lần sau
  "items": [
    {
      "metricKey": "heart_rate",
      "metricValue": 72.0,
      "healthStatus": "NORMAL",
      "dataQuality": "HIGH",
      "confidenceScore": 0.85,
      "winnerSource": "POLAR_H10",
      "resolutionReason": "SOURCE_PRIORITY",
      "resolutionVersion": "rule-v1",
      "idempotencyKey": "abc-123-xyz",  // ← cross-check với user-deleted list
      "recordedAt": "2026-06-08T09:55:00",
      "updatedAt": "2026-06-08T10:00:00"
    },
    {
      "metricKey": "spo2",
      "metricValue": 98.0,
      // ...
    }
  ]
}
```

**`items` rỗng** = không có gì thay đổi kể từ `since`. App không cần làm gì thêm.

---

## 4. App cần implement

### 4.1 Local record: thêm `syncStatus`

Thêm field `syncStatus` vào schema local SQLite (hoặc tương đương):

```
enum SyncStatus {
  LOCAL_PENDING,    // App tự resolve khi offline, chưa được server confirm
  SERVER_CONFIRMED  // Server đã confirm đây là canonical winner
}
```

Khi nào set:
- Record mới từ offline resolution → `LOCAL_PENDING`
- Sau khi nhận từ `/canonical/sync` và apply → `SERVER_CONFIRMED`
- Sau khi user xóa → xóa record hoặc mark deleted (xem mục 4.2)

---

### 4.2 User-deleted list — phải persist qua session

App phải duy trì một **persistent list** các `idempotencyKey` mà user đã xóa.
Không được để trong memory — nếu app restart, list phải còn đó.

```
// Khi user xóa record:
localUserDeletedKeys.add(record.idempotencyKey)
// Gửi MetricSoftDeleteEvent lên server (như hiện tại)
// Chạy lại local conflict resolution
```

List này **không bao giờ bị xóa tự động** — chỉ được clear nếu user revoke hoặc reset data.

---

### 4.3 Reconcile flow

Gọi `GET /canonical/sync` sau mỗi lần app về online. Logic xử lý response:

```
// Pseudocode
fun reconcile(since: DateTime, metrics: List<String>?) {
  val response = api.getCanonicalSync(since, metrics)

  for item in response.items:
    if localUserDeletedKeys.contains(item.idempotencyKey):
      // User đã xóa record này → bỏ qua, server không được override user intent
      continue

    val local = localDb.getCanonical(item.metricKey, item.recordedAt.bucket60s())
    if local == null || local.syncStatus == LOCAL_PENDING || local.updatedAt < item.updatedAt:
      localDb.upsert(
        metricKey       = item.metricKey,
        metricValue     = item.metricValue,
        winnerSource    = item.winnerSource,
        resolutionVersion = item.resolutionVersion,
        idempotencyKey  = item.idempotencyKey,
        recordedAt      = item.recordedAt,
        syncStatus      = SERVER_CONFIRMED
      )

  lastSyncAt = response.syncedAt  // persist này
}
```

**Khi nào gọi reconcile:**
- App foreground sau khi mất kết nối
- App launch (gọi 1 lần với `since = lastSyncAt`)
- Background refresh (tùy app schedule)

---

### 4.4 Khi user xóa record `SERVER_CONFIRMED`

Record đã được server confirm — nếu user xóa phải sync lên ngay (không defer):

```
// Khi user xóa một record SERVER_CONFIRMED:
1. Xóa local (hoặc mark deleted)
2. Thêm idempotencyKey vào localUserDeletedKeys (persist)
3. Gọi ngay MetricSoftDeleteEvent lên server (không để offline accumulate)
   → Vì nếu để offline: server có thể re-score trước khi nhận delete
     → Server gửi lại record đó qua /canonical/sync
     → App sẽ nhận item có idempotencyKey trong deleted list → skip đúng
   → Gửi ngay vẫn tốt hơn để đảm bảo server và app nhất quán sớm nhất
```

---

### 4.5 Conflict bucket: verify 60s

Server dùng `conflictWindowSeconds = 60`. App cần đảm bảo:
- Bucket grouping dùng `floor(timestamp / 60s) * 60s`
- Không hardcode 30s ở bất kỳ chỗ nào

---

### 4.6 Critical thresholds (khuyến nghị — không bắt buộc ngay)

Server config hiện tại (có thể thay đổi runtime không cần release):

```
heart_rate:   low < 40,   high > 140
spo2:         low < 90
systolic_bp:  high > 180
diastolic_bp: high > 120
```

App đang hardcode các ngưỡng này. Về sau nên pull từ server qua remote config để:
- Ngưỡng thay đổi → app offline vẫn alert đúng mà không cần release
- Đảm bảo app và server dùng cùng ngưỡng cho critical override logic

---

## 5. Tóm tắt việc cần làm

### Bắt buộc ngay

| # | Việc | Lý do |
|---|---|---|
| 1 | Thêm `syncStatus` (LOCAL_PENDING / SERVER_CONFIRMED) vào local record schema | Foundation cho reconcile |
| 2 | Persistent `localUserDeletedKeys` list (survive app restart) | User intent phải survive mọi hoàn cảnh |
| 3 | Implement reconcile flow gọi `GET /canonical/sync` | Core của server↔app consistency |
| 4 | Verify conflict bucket = 60s, không hardcode 30s | Align với server |

### Sprint tiếp theo

| # | Việc | Lý do |
|---|---|---|
| 5 | Ưu tiên sync delete ngay thay vì defer khi record là SERVER_CONFIRMED | Giảm inconsistency window |
| 6 | Hiển thị `resolutionVersion` trong debug/dev mode | Dễ trace khi cần debug |
| 7 | Pull critical thresholds từ server remote config | Tránh hardcode, giảm release dependency |

---

## 6. Không thay đổi

- `MetricSoftDeleteEvent` schema — giữ nguyên
- Delete API — giữ nguyên
- Ingest flow — giữ nguyên
- BLE/HealthKit sync flow — giữ nguyên
