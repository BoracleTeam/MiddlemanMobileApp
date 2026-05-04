# Developer Mode — Testing Guide

## Mục lục

1. [Cách mở Developer Mode](#1-cách-mở-developer-mode)
2. [Các tuỳ chọn SQLite Mode](#2-các-tuỳ-chọn-sqlite-mode)
3. [Mock Data — Seed & Test Data](#3-mock-data--seed--test-data)
4. [API Simulation](#4-api-simulation)
5. [Background Status (Android)](#5-background-status-android)
6. [Cách test Local BE Resolution](#6-cách-test-local-be-resolution)
7. [Expected Output — HR BE Mock](#7-expected-output--hr-be-mock)

---

## 1. Cách mở Developer Mode

Mở app → tab **Profile** (tab cuối cùng) → cuối trang có dòng:

```
Phiên bản: 1.0.0 · tap 5×
```

Tap **5 lần** liên tiếp → Developer Mode panel hiện ra.

Panel tự động tắt khi bạn rời Profile tab. Mỗi lần mở lại app, cần tap lại 5 lần.

---

## 2. Các tuỳ chọn SQLite Mode

### Force SQLite Mode

**ON** → Tất cả chart ranges (1d, 1w, 1m, 3m, 6m, 1y) đều dùng **Local BE** (SQLite) thay vì backend API.

**OFF** (mặc định) → Chỉ 1d và 1w dùng SQLite, các ranges khác dùng API.

> Khi bật ON, app hiển thị `(SQLite Mode — API bypassed)` trên chart để bạn biết đang dùng data nào.

### Show Resolution Overlay

**ON** → Hiện overlay trên chart hiển thị:
- Source nào thắng (POLAR, HEALTH_KIT, MANUAL...)
- Lý do thắng (SOURCE_PRIORITY, ANTI_SPIKE, RECENCY...)

> Hiện chưa implement UI overlay — chỉ có console log. Xem phần [Verbose Resolution Log](#verbose-resolution-log).

### Show Gap Markers

**ON** → Chart hiển thị gap markers (đường đứt đoạn) cho các bucket không có data.

### Verbose Resolution Log

**ON** → Mỗi khi Local BE resolve một bucket, console in ra:

```
[Local BE] HEART_RATE: 24 resolved, 24 buckets
[Local BE] SPO2: 20 resolved, 20 buckets
```

Dùng để verify rằng:
- Đúng số lượng buckets được resolve
- Không có bucket bị skip
- Data được group đúng window

---

## 3. Mock Data — Seed & Test Data

### HR 1d (Nhanh)

Seed **72 điểm** HR vào SQLite:
- 24 giờ × 3 sources (POLAR_H10, HEALTH_KIT, MANUAL) = 72 rows
- Mỗi giờ một giá trị HR từ ~58 bpm (đêm) lên ~85 bpm (trưa)
- Inject **spike** ở giờ 10 (HR = 150 bpm) → để test AntiSpike rule
- Inject **gap** ở giờ 2-4 (không có data) → để test gap filling

### HR BE Mock (So sánh)

Seed data **y hệt** `heart_rate_1d.sql`:
- 24 giờ × 3 sources = 72 rows
- Giá trị matching với PostgreSQL BE
- Dùng để **so sánh** output của Local BE vs BE thật

Xem chi tiết expected output ở [Section 7](#7-expected-output--hr-be-mock).

### Full (Tất cả Metrics)

Seed data cho **tất cả metrics**:
| Metric | Sources | Điểm | Notes |
|--------|---------|-------|-------|
| HEART_RATE | POLAR, HEALTH_KIT, MANUAL | 72 | Có spike + gap |
| SPO2 | HEALTH_CONNECT, HEALTH_KIT | 48 | Gap ở giờ 7-8 |
| BLOOD_PRESSURE | WEARABLE, HEALTH_KIT, MANUAL | 36 | Mỗi 2h |
| TEMPERATURE | HEALTH_KIT | 8 | Mỗi 3h |
| WEIGHT | MANUAL | 7 | 7 ngày |
| STEP_COUNT | WEARABLE | 12 | Mỗi giờ, 7h-18h |

**Reset Cache** — Xoá `local_resolved_points` để force re-resolve từ đầu (không xoá payloads).

**Nuke DB** — Xoá toàn bộ SQLite (payloads + resolved). **Dữ liệu sẽ mất hết.**

---

## 4. API Simulation

### Simulate API Error

**ON** → Backend API trả về error → chart fallback về SQLite.

Dùng để test:
- Fallback chain: API → Local BE → raw aggregation
- Error message hiển thị đúng chưa
- Offline experience

---

## 5. Background Status (Android)

Chỉ hiển thị trên Android. Bao gồm:

| Trường | Ý nghĩa |
|--------|---------|
| WorkManager | Background job có được schedule chưa |
| Credentials | Auth token có được lưu chưa |
| BLE Foreground Svc | BLE scanning service có đang chạy không |
| Next run | Thời gian chạy job tiếp theo |

---

## 6. Cách test Local BE Resolution

### Bước 1: Seed data

1. Mở Profile → tap 5× → Developer Mode
2. Bấm **Nuke DB** (xoá data cũ)
3. Bấm **HR 1d** hoặc **HR BE Mock**

### Bước 2: Bật SQLite Mode

1. Bật **Force SQLite Mode** → ON
2. Bật **Verbose Resolution Log** → ON

### Bước 3: Mở chart

1. Vào tab vitals → chọn **HEART_RATE**
2. Chọn range **1d**
3. Mở console (Xcode / Android Studio) xem verbose log

### Bước 4: Verify

Check console output:

```
[Local BE] HEART_RATE: 72 resolved, 24 buckets
```

Check chart:
- Line hiển thị giá trị (không phải empty/gap)
- Giá trị = POLAR_H10 values (vì Source Priority rule)
- Giờ 10 có spike bị loại (AntiSpike rule)
- Giờ 2-4 hiển thị gap marker

---

## 7. Expected Output — HR BE Mock

Khi seed **HR BE Mock**, data trong SQLite payloads table:

| Hour | POLAR_H10 | HEALTH_KIT | MANUAL | Expected Winner |
|------|-----------|------------|--------|-----------------|
| 00 | 59 | 61 | 63 | **POLAR** (priority 100 > 80 > 40) |
| 01 | 57 | 59 | 61 | **POLAR** |
| 02 | 56 | 58 | 60 | **POLAR** |
| ... | ... | ... | ... | **POLAR** |
| 08 | 70 | 72 | 74 | **POLAR** |
| 09 | 74 | 76 | 78 | **POLAR** |
| 10 | 76 | 78 | 80 | **POLAR** |
| 11 | 78 | 80 | 82 | **POLAR** |
| 12 | 80 | 82 | 84 | **POLAR** |
| 13 | 83 | 85 | 87 | **POLAR** |
| 14 | 85 | 87 | 89 | **POLAR** |
| 15 | 82 | 84 | 86 | **POLAR** |
| ... | ... | ... | ... | **POLAR** |
| 23 | 62 | 64 | 66 | **POLAR** |

### Resolution decision trace (console):

```
[Local BE] HEART_RATE: resolving window 00:00
  Rule 1: CriticalOverride → neither critical → defer
  Rule 2: SourcePriority → POLAR(100) > HEALTH_KIT(80) → REPLACE
  Winner: POLAR_H10 = 59 bpm [SOURCE_PRIORITY]

[Local BE] HEART_RATE: resolving window 10:00
  Rule 1: CriticalOverride → neither critical → defer
  Rule 2: SourcePriority → POLAR(100) > HEALTH_KIT(80) → REPLACE
  Winner: POLAR_H10 = 76 bpm [SOURCE_PRIORITY]
```

### After aggregation (hourly):

| Bucket | avg | min | max | topSource |
|--------|-----|-----|-----|-----------|
| 00:00 | 59 | 59 | 59 | POLAR |
| 01:00 | 57 | 57 | 57 | POLAR |
| ... | ... | ... | ... | POLAR |
| 14:00 | 85 | 85 | 85 | POLAR |
| ... | ... | ... | ... | POLAR |
| 23:00 | 62 | 62 | 62 | POLAR |

### Compare with Backend:

Nếu Local BE đúng, chart render ra **cùng line** với backend API (vì SourcePriority rule chọn POLAR cho mọi bucket).

Nếu khác → kiểm tra:
1. Confidence scores có được estimate đúng không
2. Source priority mapping có đúng không
3. 5-rule pipeline có chạy đúng thứ tự không

---

## Mock Device IDs

Khi seed, data được insert với device_id pattern:

```
POLAR:H10:mock001          → normalized: POLAR, priority 100
HEALTHKIT:AppleHealth:...  → normalized: HEALTH_KIT, priority 80
MANUAL:UserEntry:...      → normalized: MANUAL, priority 40
HEALTHCONNECT:HealthConnect:... → normalized: HEALTH_CONNECT, priority 70
WEARABLE:Fitbit:...       → normalized: WEARABLE, priority 90
```

---

## Troubleshooting

### Chart trống sau khi seed

1. Check console: có log `[Local BE]` không?
   - **Không** → SQLite insert có vấn đề
   - **Có** → Resolution policy loại hết data

2. Bật **Verbose Resolution Log** → xem từng bucket được resolve ra sao

3. Check `local_resolved_points` table: có data chưa?

### Giá trị khác backend

1. Check **Source Priority** — POLAR phải thắng HEALTH_KIT và MANUAL
2. Check **Confidence Scores** — POLAR=0.85, HEALTH_KIT=0.70, MANUAL=0.50
3. Check **AntiSpike** — spike threshold 35% cho HR

### Crash khi seed

Kiểm tra Expo bundler đang chạy đúng file đã sửa. Restart `npx expo start`.
