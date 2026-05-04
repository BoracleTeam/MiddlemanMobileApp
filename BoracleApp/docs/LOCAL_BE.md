# Local Backend (Local BE) — SQLite Resolution Engine

## Tổng Quan

Local BE là module xử lý dữ liệu vitals chạy hoàn toàn trên thiết bị di động (không cần network), cho phép biểu đồ **1 Day** và **1 Week** hiển thị ngay lập tức với logic gần nhất khớp với Spring Boot backend.

> **Mục tiêu:** Offline-first, zero-latency rendering cho 1d/1w, đảm bảo xu hướng và bucket boundaries khớp với BE.

**Files:**

```
shared/storage/
  NoiseFilter.ts              — Noise filtering (physiological plausibility)
  LocalResolutionPolicy.ts    — 5-rule conflict resolution engine
  LocalResolutionEngine.ts   — Main pipeline orchestration
app/vitals/[metricKey].tsx  — Integration in loadLocalAggregatedChart()
```

---

## 1. Kiến Trúc Pipeline

```
Raw BLE / HealthKit / HealthConnect payload
        │
        ▼
┌─────────────────────────────────────────┐
│  payloads table (raw, SQLite)          │
│  — stored by GattRegistry + IngestManager │
└─────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────┐
│  LocalResolutionEngine.resolveForMetric()│
│  Step 1: Load raw points (SQL)          │
│  Step 2: NoiseFilter.isPhysiologically  │
│           Plausible()                   │
│  Step 3: Group by 30s conflict window   │
│  Step 4: Apply 5-rule resolution policy │
│  Step 5: Store → local_resolved_points  │
└─────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────┐
│  local_resolved_points (resolved, SQLite)│
│  — mirrors BE health_metric_points       │
└─────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────┐
│  aggregateResolvedByHour / ByDay        │
│  — matches BE HealthMetricPointRepository│
│  aggregateByHour / aggregateByDay SQL    │
└─────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────┐
│  fillGaps() — gap markers               │
│  — matches BE StorageService.            │
│    buildChartSeries() gap logic         │
└─────────────────────────────────────────┘
        │
        ▼
   ChartDataPoint[] → VitalsScreen chart
```

---

## 2. Chi Tiết Từng Component

### 2.1. NoiseFilter.ts

**Role:** Filter raw data trước khi đưa vào resolution pipeline.

**Rules** (`isPhysiologicallyPlausible()`):


| Metric                                                       | Min  | Max         | BE Confirm                  |
| ------------------------------------------------------------ | ---- | ----------- | --------------------------- |
| HEART_RATE / RESTING_HEART_RATE / WALKING_HEART_RATE_AVERAGE | 25   | 250 bpm     | YES                         |
| SPO2 / OXYGEN_SATURATION                                     | 70   | 100 %       | YES                         |
| BLOOD_PRESSURE_SYSTOLIC / SYSTOLIC                           | 50   | 250 mmHg    | YES                         |
| BLOOD_PRESSURE_DIASTOLIC / DIASTOLIC                         | 30   | 150 mmHg    | YES                         |
| TEMPERATURE / BODY_TEMPERATURE / SKIN_TEMPERATURE            | 30.0 | 45.0 °C     | YES                         |
| BLOOD_GLUCOSE                                                | 20   | 600 mg/dL   | YES                         |
| WEIGHT                                                       | 20   | 300 kg      | YES                         |
| HEIGHT                                                       | 50   | 250 cm      | YES (min corrected from BE) |
| SLEEP_HOURS / SLEEP_DURATION                                 | 0    | 24 h        | YES                         |
| BMI                                                          | 10   | 60          | YES                         |
| RESPIRATION_RATE / BREATHING_RATE                            | 5    | 60 /min     | YES                         |
| HEART_RATE_VARIABILITY_SDNN / HRV_RMSSD                      | 0    | 300 ms      | YES                         |
| STEP_COUNT / STEPS                                           | 0    | 100,000     | YES                         |
| ACTIVE_ENERGY_BURNED                                         | 0    | 10,000 kcal | YES                         |


**Source Normalization** (`normalizeSource()`):


| Pattern                        | Normalized Label |
| ------------------------------ | ---------------- |
| `HEALTHKIT:`*                  | HEALTH_KIT       |
| `HEALTHCONNECT:*`              | HEALTH_CONNECT   |
| `BLE:*`                        | BLE              |
| `POLAR:*`                      | POLAR            |
| `WAHOO:*`                      | WAHOO            |
| Contains MANUAL / USER_ENTERED | MANUAL           |
| Everything else                | WEARABLE         |


**Confidence Score Estimation** (`estimateConfidenceScore()`):


| Source Pattern                                      | Score |
| --------------------------------------------------- | ----- |
| BLE:* / POLAR:* / Wahoo:*                           | 0.85  |
| Apple Watch / Galaxy Watch / Fitbit / Garmin / etc. | 0.85  |
| HEALTHKIT:*                                         | 0.70  |
| HEALTHCONNECT:*                                     | 0.65  |
| MANUAL / USER_ENTERED                               | 0.50  |
| Unknown                                             | 0.60  |


> **Ghi chú:** BE có thêm quality modifier (HIGH/LOW bonus/penalty) không có trong TS. Đây là thông tin chỉ BE mới có (transformed data).

---

### 2.2. LocalResolutionPolicy.ts

**Role:** Replicate 5-rule conflict resolution pipeline từ `MetricResolutionPolicyService.java`.

#### Rule 1 — CriticalOverrideRule (Order 10)

Nếu một trong hai giá trị nằm trong vùng nguy hiểm, giá trị đó thắng ngay lập tức.


| Metric       | High Threshold | Low Threshold |
| ------------ | -------------- | ------------- |
| heart_rate   | >= 140 bpm     | <= 40 bpm     |
| spo2         | —              | <= 90 %       |
| systolic_bp  | >= 180 mmHg    | <= 70 mmHg    |
| diastolic_bp | >= 120 mmHg    | —             |


#### Rule 2 — SourcePriorityRule (Order 20)

Khi cả hai giá trị đều không có confidence score, source có priority cao hơn thắng.


| Source              | Priority Score |
| ------------------- | -------------- |
| MEDICAL_DEVICE      | 120            |
| CERTIFIED_WEARABLE  | 110            |
| POLAR / WAHOO / BLE | 100            |
| WEARABLE            | 90             |
| HEALTH_KIT          | 80             |
| HEALTH_CONNECT      | 70             |
| MANUAL              | 40             |
| UNKNOWN             | 0              |


> BE có thêm `GARMIN:90`, `APPLE_HEALTH:80`, `GOOGLE_FIT:70`, `CONSUMER_WEARABLE:60`. Mobile map các label này vào HEALTH_KIT/HEALTH_CONNECT/WEARABLE.

#### Rule 3 — DataQualityRule (Order 30)

Khi cả hai đều có confidence score, score cao hơn thắng.

- `null` confidence → treated as **0.5** (BE DEFAULT_CONFIDENCE_SCORE)
- Higher score → REPLACE
- Equal → defer

#### Rule 4 — AntiSpikeAndPersistenceRule (Order 40)

Phát hiện spike (thay đổi đột ngột bất thường so với baseline).

**Anti-spike thresholds** (max % change từ stable baseline):


| Metric       | Threshold | BE Confirm                          |
| ------------ | --------- | ----------------------------------- |
| heart_rate   | 35 %      | YES                                 |
| spo2         | 8 %       | YES                                 |
| systolic_bp  | 30 %      | YES                                 |
| diastolic_bp | 30 %      | YES                                 |
| weight       | 20 %      | YES                                 |
| **Default**  | **100 %** | YES (corrected from TS default 30%) |


**Logic:**

1. Tính delta % từ `previousStablePoint` baseline
2. Nếu cả hai đều spike → defer
3. Nếu candidate spike nhưng có `>= 2` readings tương tự gần đây → **PERSISTENCE_OVERRIDE** (chấp nhận)
4. Nếu candidate spike → KEEP (bỏ spike)
5. Nếu current spike, candidate không → REPLACE (lấy giá trị bình thường)

**Similarity tolerance** (dùng cho `countRecentSimilarPoints`):


| Metric       | Absolute | Ratio | BE Confirm |
| ------------ | -------- | ----- | ---------- |
| heart_rate   | ±3 bpm   | 10%   | YES        |
| spo2         | ±1 %     | 3%    | YES        |
| systolic_bp  | ±5 mmHg  | 8%    | YES        |
| diastolic_bp | ±3 mmHg  | 8%    | YES        |
| weight       | ±0.3 kg  | 2%    | YES        |
| **Default**  | ±0.5     | 15%   | YES        |


#### Rule 5 — RecencyRule (Order 50)

Khi tất cả rules trên đều defer, giá trị **mới hơn** thắng.

---

### 2.3. LocalResolutionEngine.ts

**Table:** `local_resolved_points`

```sql
CREATE TABLE local_resolved_points (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  metric_key        TEXT NOT NULL,
  value             REAL NOT NULL,
  source            TEXT NOT NULL,
  confidence_score REAL NOT NULL DEFAULT 0,
  quality           TEXT,
  resolution_reason TEXT,
  timestamp         INTEGER NOT NULL,
  bucket            INTEGER NOT NULL,  -- 30s window key
  created_at        INTEGER
)
```

**Aggregation queries** (khớp BE `HealthMetricPointRepository`):

- `aggregateResolvedByHour`: GROUP BY 1-hour bucket, AVG/SUM, MIN, MAX, COUNT, top_source
- `aggregateResolvedByDay`: GROUP BY 1-day bucket, tương tự

**Gap filling** (khớp BE `StorageService.buildChartSeries()`):

- Truncate window start → bucket boundary
- Fill gap markers cho mỗi missing bucket
- Loop từ start đến end

---

## 3. Gap Analysis vs Spring Boot BE

### 3.1. Đã Fix (Verified Match)


| Component                  | BE Source            | Status |
| -------------------------- | -------------------- | ------ |
| Conflict window            | 30s                  | MATCH  |
| Persistence lookback       | 300s                 | MATCH  |
| Min persistent count       | 2                    | MATCH  |
| `defaultMaxRelativeChange` | 1.0                  | FIXED  |
| `heart_rate` anti-spike    | 0.35                 | MATCH  |
| `spo2` anti-spike          | 0.08                 | MATCH  |
| `systolic_bp` anti-spike   | 0.30                 | MATCH  |
| `diastolic_bp` anti-spike  | 0.30                 | MATCH  |
| `weight` anti-spike        | 0.20                 | FIXED  |
| `UNKNOWN` priority         | 0                    | FIXED  |
| `null` confidence          | 0.5                  | FIXED  |
| RecencyRule                | timestamp comparison | FIXED  |
| SimilarityToleranceRatio   | absolute bands       | FIXED  |
| `height` min               | 50                   | FIXED  |
| `sleep_hours` range        | [0, 24]              | FIXED  |
| DataQualityRule null       | `!= null` guard      | FIXED  |
| SourcePriorityRule null    | `!= null` guard      | FIXED  |
| Physiological rules        | 16 metrics           | MATCH  |
| Source aliases             | 12 aliases           | FIXED  |


### 3.2. Known Deviations (Không thể replicate trên mobile)


| Issue                                         | Reason                                                             | Impact                                   |
| --------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------- |
| Quality modifier (HIGH/LOW bonus)             | BE tính từ transformed data, mobile không có context               | LOW — confidence scores ít chính xác hơn |
| `top_source` aggregation                      | BE `MIN(winner_source)`, TS `ORDER BY COUNT(*) DESC`               | MEDIUM — khác cách chọn top source       |
| `GARMIN`, `APPLE_HEALTH`, `GOOGLE_FIT` labels | BE có trong config, TS map sang HEALTH_KIT/HEALTH_CONNECT/WEARABLE | LOW — cùng priority score                |
| `CONSUMER_WEARABLE:60`                        | BE có trong config, TS không                                       | LOW — fallback vào WEARABLE=90           |
| `criticalOverrideRule` current-only-critical  | BE defer khi chỉ current critical, TS KEEP                         | LOW — trường hợp hiếm                    |
| Cumulative metrics SUM vs AVG                 | BE comment nói SUM nhưng code dùng AVG                             | BE có bug, TS đúng                       |


### 3.3. Metric Keys Normalization

BE dùng snake_case (`heart_rate`), mobile dùng PascalCase (`HEART_RATE`). `toSnakeCase()` function normalize cả hai:


| PascalCase              | snake_case       |
| ----------------------- | ---------------- |
| HEART_RATE              | heart_rate       |
| BLOOD_PRESSURE_SYSTOLIC | systolic_bp      |
| HRV_RMSSD               | hrv_rmssd        |
| OXYGEN_SATURATION       | spo2             |
| BODY_TEMPERATURE        | temperature      |
| SLEEP_DURATION          | sleep_duration   |
| BREATHING_RATE          | respiratory_rate |


---

## 4. Usage Guide

### 4.1. Resolution Flow trong loadLocalAggregatedChart

```typescript
// 1. Get singleton engine
const engine = await getLocalResolutionEngine();

// 2. Resolve for each metric
const resolved = await engine.resolveForMetric('HEART_RATE', sinceMs, untilMs, true);

// 3. Aggregate from resolved table
const hourlyRows = await engine.aggregateResolvedByHour('HEART_RATE', sinceMs, untilMs);

// 4. Fill gaps
const filled = engine.fillGaps(hourlyRows, 'HOURLY', sinceMs, untilMs);

// 5. Map to ChartDataPoint[]
const chartPoints = filled.map(r => ({ bucket: new Date(r.bucket).toISOString(), ... }));
```

### 4.2. Fallback Strategy

Nếu LocalResolutionEngine fail, tự động fallback về raw SQL aggregation:

```typescript
// loadLocalAggregatedChart trong [metricKey].tsx
try {
  // Primary: Local BE pipeline
  const resolved = await engine.resolveForMetric(...);
  const aggregated = await engine.aggregateResolvedByHour(...);
} catch (e) {
  // Fallback: raw SQL aggregation (legacy behavior)
  const results = await store.aggregateByHour(...);
}
```

---

## 5. Performance Considerations


| Aspect                | Recommendation                                       |
| --------------------- | ---------------------------------------------------- |
| Resolution cost       | O(n log n) per metric, n = points in window          |
| DB writes             | 1 INSERT per resolved point (not per raw point)      |
| First load            | ~100-500ms cho 24h window với ~1000 points           |
| Subsequent loads      | ~20-50ms (data đã resolved, dùng aggregate query)    |
| Background resolution | Nên chạy async sau khi raw data được insert          |
| DB size               | `local_resolved_points` ≈ 10-30% size của `payloads` |


---

## 6. Cấu Hình (Có Thể Tunning)

File: `shared/storage/LocalResolutionPolicy.ts`

```typescript
export const LOCAL_RESOLUTION_CONFIG = {
  // Thay đổi conflict window
  conflictWindowSeconds: 30,

  // Thay đổi persistence threshold
  minPersistentCount: 2,

  // Điều chỉnh spike sensitivity
  defaultMaxRelativeChange: 1.0,      // 100% = ít nhạy, thay đổi gấp đôi mới bị flag
  // Đổi thành 0.30 để nhạy hơn (như bản đầu tiên)

  maxRelativeChangeByMetric: {
    heart_rate: 0.35,  // Điều chỉnh per-metric
    spo2: 0.08,
    // ...
  },

  // Ngưỡng tuyệt đối cho similarity
  similarityToleranceByMetric: {
    heart_rate: [3.0, 0.10],  // ±3 bpm hoặc ±10%
    // ...
  },
};
```

---

## 8. Giải Thích Chi Tiết Từng Component

### 8.1. NoiseFilter.ts — Lọc rác trước khi xử lý

**Vấn đề thực tế:** Thiết bị đeo tay đôi khi gửi giá trị vô lý do mất cảm biến, nhiễu RF, hoặc bug firmware. Ví dụ: Apple Watch đột ngột gửi HR = 0, hoặc Glucose = -50 mg/dL.

**File này làm gì:**
- Chạy **trước** toàn bộ resolution pipeline
- Kiểm tra từng giá trị raw có nằm trong range sinh lý hợp lý không
- Nếu không → loại bỏ, không đưa vào pipeline xử lý conflict

**3 functions chính:**

1. **`isPhysiologicallyPlausible(metricKey, value)`** — kiểm tra giá trị có hợp lý về mặt sinh học không
   - HR: 25–250 bpm (không ai có nhịp tim = 0 hoặc 300)
   - SpO2: 70–100% (không ai có oxy = 50%)
   - Glucose: 20–600 mg/dL (dưới 20 = hạ đường huyết nguy hiểm, trên 600 = cơn đái tháo đường)
   - Unknown metric → chấp nhận tất cả (không block data mới)

2. **`estimateConfidenceScore(deviceId)`** — ước tính độ tin cậy dựa trên nguồn thiết bị
   - Polar H10 (BLE): 0.85 — thiết bị y tế, đáng tin cậy cao
   - Apple Watch: 0.85 — FDA-cleared wearable
   - HealthKit: 0.70 — tổng hợp từ nhiều nguồn, có thể có smoothing
   - HealthConnect: 0.65 — tương tự Android
   - Manual entry: 0.50 — người dùng có thể nhập sai

3. **`normalizeSource(deviceId)`** — chuẩn hóa device_id thành nhãn nguồn thống nhất
   - `HEALTHKIT:AppleWatch:ABC123` → `HEALTH_KIT`
   - `POLAR:H10:DEF456` → `POLAR`
   - `BLE:SensorTag:GHI789` → `BLE`
   - `Garmin:Fenix:JKL012` → `WEARABLE` (không có alias riêng → fallback)

**Tại sao không lọc trong BE?**
- BE nhận data từ nhiều nguồn, đã được transform → ít noise hơn
- Mobile nhận trực tiếp từ BLE/HealthKit → nhiều noise hơn
- Lọc sớm trên mobile giảm data size trước khi resolution

---

### 8.2. LocalResolutionPolicy.ts — 5 luật quyết định giá trị nào thắng

**Vấn đề thực tế:** Khi đeo Apple Watch + dùng Polar H10 cùng lúc, cả hai đều gửi HR về app trong cùng 1 khoảng thời gian. Giá trị nào hiển thị trên chart?

**File này làm gì:**
- Khi có 2+ giá trị conflict trong **cùng 1 window 30 giây**, chạy tuần tự 5 luật
- Luật đầu tiên đưa ra quyết định → dừng, không chạy tiếp
- Tất cả luật đều "defer" (không quyết được) → luật cuối cùng (Recency) luôn có kết quả

**Giải thích từng luật:**

#### Luật 1: CriticalOverrideRule — Giá trị nguy hiểm luôn thắng

```
Ngữ cảnh: HR của bạn bình thường 70 bpm, nhưng Apple Watch gửi HR = 180 (nguy hiểm)
          Polar H10 gửi HR = 72 (bình thường)
Kết quả:  Polar thắng vì 72 không nguy hiểm, Apple Watch 180 có thể là spike
          NHƯNG nếu Polar gửi 185 → cả hai đều nguy hiểm → defer sang luật tiếp
          Nếu Polar = 185, Apple Watch = 190 → cả hai critical → defer
          Nếu Polar = 72, Apple Watch = 185 → candidate (185) critical → REPLACE
```

Ngưỡng nguy hiểm:
- HR >= 140 hoặc <= 40 bpm
- SpO2 <= 90%
- Huyết áp tâm thu >= 180 hoặc <= 70 mmHg
- Huyết áp tâm trương >= 120 mmHg

#### Luật 2: SourcePriorityRule — Thiết bị đáng tin hơn thắng

```
Ngữ cảnh: Polar H10 (BLE) gửi HR = 72, HealthKit gửi HR = 74
          Cả hai đều không có confidence score rõ ràng
Kết quả:  Polar thắng vì priority = 100 > HealthKit = 80
```

Thứ tự ưu tiên (cao → thấp):
1. MEDICAL_DEVICE (120) — thiết bị y tế ECG, monitor bệnh viện
2. CERTIFIED_WEARABLE (110) — FDA-cleared wearables (Apple Watch, Galaxy Watch)
3. POLAR / WAHOO / BLE (100) — thiết bị BLE direct, thường là sensor y tế
4. WEARABLE (90) — đồng hồ không rõ nguồn gốc
5. HEALTH_KIT (80) — tổng hợp từ iOS Health app
6. HEALTH_CONNECT (70) — tổng hợp từ Android Health Connect
7. MANUAL (40) — người dùng nhập tay
8. UNKNOWN (0) — không xác định được

**Lưu ý:** Luật này chỉ chạy khi **ít nhất một trong hai không có confidence score**. Nếu cả hai đều có → skip sang luật 3.

#### Luật 3: DataQualityRule — Confidence cao hơn thắng

```
Ngữ cảnh: Cả hai nguồn đều có confidence score rõ ràng
          Polar H10 (auto) = 0.85, Apple Watch (auto) = 0.85
          Cả hai bằng nhau → defer
Kết quả:  Nếu Polar = 0.90, Apple Watch = 0.80 → Polar thắng
          Nếu cả hai = 0.85 → defer sang luật tiếp
```

`null` confidence → tự động coi là 0.5 (BE default).

#### Luật 4: AntiSpikeAndPersistenceRule — Loại bỏ giá trị nhảy đột ngột

**Vấn đề:** Cảm biến HR đôi khi "nhảy" vì rung động, nhiễu. HR đang 70 bình thường, đột ngột nhảy lên 150 rồi về lại 72 → cái 150 là spike.

```
Ngữ cảnh: Baseline = 70 bpm (từ 5 phút trước)
          Polar gửi HR = 150 (thay đổi 114% so với baseline)
          Apple Watch gửi HR = 73 (thay đổi 4%)
          Spike threshold cho HR = 35%
Kết quả:  Polar spike (114% > 35%) → bị loại
          Apple Watch không spike → thắng

PERSISTENCE_OVERRIDE: Nếu trước đó 5 phút có 2+ giá trị tương tự 150
          (vd: 148, 152, 150) → có thể đang tập thể dục → chấp nhận 150
```

Cách tính spike:
```
delta % = |value - baseline| / |baseline| × 100
Nếu delta % > threshold → spike
```

Per-metric thresholds:
- HR: 35% (thay đổi hơn 35% = đáng ngờ)
- SpO2: 8% (oxy máu rất stable, nhảy 8% = bất thường)
- Huyết áp: 30%
- Cân nặng: 20% (không ai tăng/giảm 20% trong 5 phút)

#### Luật 5: RecencyRule — Giá trị mới hơn thắng (fallback cuối)

```
Ngữ cảnh: Tất cả 4 luật trên đều defer
          Polar gửi lúc 10:00:15, Apple Watch gửi lúc 10:00:20
Kết quả:  Apple Watch thắng vì mới hơn 5 giây
          Nếu cùng timestamp → defer (sẽ never happen trong thực tế)
```

---

### 8.3. LocalResolutionEngine.ts — Điều phối toàn bộ pipeline

**File này làm gì:**
- Là "người điều phối" — gọi NoiseFilter + LocalResolutionPolicy theo đúng thứ tự
- Quản lý SQLite database (tạo bảng, insert, query)
- Cung cấp kết quả aggregation cho chart rendering

**6 bước trong pipeline `resolveForMetric()`:**

```
Bước 1: Load raw points
├── Đọc từ bảng payloads trong SQLite
├── Parse payload_json để lấy giá trị
├── Trả về mảng ResolutionPoint[]
└── Ví dụ: [{value: 72, timestamp: 1712000000000, source: 'POLAR'}, ...]

Bước 2: Apply noise filter
├── Gọi isPhysiologicallyPlausible() cho từng point
├── Loại bỏ HR = 0, SpO2 = 50, v.v.
└── Ví dụ: 1000 points → 980 points còn lại

Bước 3: Sort by timestamp
├── Sắp xếp tăng dần theo timestamp
└── Chuẩn bị cho conflict window grouping

Bước 4: Find previous stable point
├── Tìm điểm "baseline" gần nhất trước window
├── Dùng cho AntiSpikeRule tính delta %
└── Nếu không có → AntiSpikeRule skip

Bước 5: Apply resolution policy
├── Group points theo 30s window
├── Window có 1 point → auto-accept
├── Window có 2+ points → gọi resolveConflict()
└── Gọi 5 luật lần lượt, quyết định winner

Bước 6: Store resolved points
├── Insert vào bảng local_resolved_points
├── Lưu resolution_reason (INITIAL_ACCEPT / RESOLVED / ANTI_SPIKE / ...)
└── Các lần load sau → đọc trực tiếp từ bảng resolved
```

**Aggregation queries:**

`aggregateResolvedByHour()` — cho chart "Hôm nay" (1d)
- GROUP BY 1 tiếng
- Tính AVG/MIN/MAX/COUNT cho mỗi giờ
- Tính top_source (nguồn nào nhiều nhất trong giờ đó)
- Cumulative metrics (steps, calories) dùng SUM thay vì AVG

`aggregateResolvedByDay()` — cho chart "Tuần này" (1w)
- GROUP BY 1 ngày
- Tương tự nhưng bucket = 86400000 ms

**Gap filling (`fillGaps()`):**

```
Vấn đề: Từ 10:00–10:30 không có data (người dùng không đeo tay)
         Từ 10:30–11:00 có data
         Chart sẽ có "gap" trống ở 10:00–10:30

Logic:
1. Truncate window start → bucket boundary (10:00 → 10:00)
2. Loop từ 10:00 đến end của window
3. Nếu bucket có data → thêm data row
4. Nếu bucket không có data → thêm gap marker {gap: true, avg: null}
5. Trả về array đầy đủ, chart biết cách vẽ đứt đoạn
```

**Tại sao cần bảng trung gian `local_resolved_points`?**

- **Caching:** Resolution tốn CPU, đã resolve rồi thì không cần resolve lại
- **Consistency:** Mỗi lần load chart đều ra cùng kết quả
- **Auditability:** Lưu `resolution_reason` để debug/lý giải tại sao giá trị X được chọn

---

### 8.4. Tổng Hợp: Flow Từ Raw Data Đến Chart

```
1. User đeo Apple Watch + Polar H10 cùng lúc

2. GattRegistry nhận BLE packets → parse → insert vào payloads table
   payloads: {id: 1, metric_type: 'HEART_RATE', value: 72, timestamp: ..., device_id: 'POLAR:H10:ABC'}
   payloads: {id: 2, metric_type: 'HEART_RATE', value: 74, timestamp: ..., device_id: 'HEALTHKIT:AppleWatch:XYZ'}

3. User mở app → load chart "Hôm nay"

4. App gọi LocalResolutionEngine.resolveForMetric('HEART_RATE', sinceMs, untilMs)

5. Engine load 2 points từ payloads

6. NoiseFilter: cả 2 đều plausible (72 và 74 trong range 25-250)

7. Group by 30s window: cả 2 trong cùng window → conflict!

8. Gọi resolveConflict():
   - Rule 1: 72 và 74 đều không critical → defer
   - Rule 2: POLAR priority=100, HEALTH_KIT priority=80 → POLAR thắng → REPLACE
   - Stop, không chạy tiếp

9. Winner: Polar HR = 72 bpm

10. Insert vào local_resolved_points:
    {metric_key: 'HEART_RATE', value: 72, source: 'POLAR', resolution_reason: 'SOURCE_PRIORITY', ...}

11. aggregateResolvedByHour() → tính avg/min/max cho từng giờ

12. fillGaps() → thêm gap markers cho các giờ không có data

13. Map sang ChartDataPoint[] → render lên chart

14. User thấy: đường line liền với giá trị từ Polar H10 ✓
```

---

## 9. Testing Checklist

- HR = 0 (mất cảm biến) → bị loại bởi noise filter
- HR = 200 (spike) → bị reject bởi anti-spike rule
- Polar H10 vs Apple Health cùng lúc → Polar thắng (priority cao hơn)
- Offline mode → chart hiển thị từ SQLite
- Gap markers → hiển thị khi không có data trong bucket
- 1d và 1w → dùng Local BE thay vì API
- 1m, 3m, 6m, 1y → vẫn dùng backend API
- Demo data seed → hoạt động bình thường sau khi reset DB

