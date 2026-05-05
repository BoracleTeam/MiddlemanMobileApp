# FE — Vitals Chart Changelog

**Project:** BoracleApp (React Native / Expo)
**Date:** 2026-04-28
**Author:** Codex Agent
**Spec:** `vitals_chart.md`

---

## Tổng quan thay đổi

Triển khai tính năng **Chart Rendering Logic** theo đặc tả `vitals_chart.md`. Thay đổi tập trung vào `app/vitals/[metricKey].tsx`.

---

## 1. Files mới

### 1.1. `services/chartService.ts`

API client cho backend chart endpoints.

**Chức năng:**
- `fetchChartSeries()` — fetch 1 metric từ backend API
- `fetchBatchChartSeries()` — batch fetch nhiều metrics (khuyến khích dùng)
- `granularityForRange()` — map range → granularity enum
- `toBackendMetricKey()` — map app key (PascalCase) → backend key (snake_case)
- `buildWindow()` — build `{ since, until }` từ range + offset
- `resolveChartSourceColor()` — map source → màu theo spec

**Source colors (theo spec):**
```typescript
HEALTH_KIT     → #3b82f6 (Xanh dương)
BLE            → #ef4444 (Đỏ)
POLAR_H10      → #dc2626 (Đỏ đậm)
HEALTH_CONNECT → #06b6d4 (Cyan)
MANUAL         → #f59e0b (Vàng)
DERIVED        → #6366f1 (Indigo)
DEFAULT        → #94a3b8 (Xám)
```

### 1.2. `services/chartAggregation.ts`

Client-side aggregation utility — dùng khi SQLite GROUP BY chưa đủ hoặc cần preprocess.

**Chức năng:**
- `aggregateRawPoints()` — bucket raw points và tính avg/min/max/count
- `processRawSeriesForChart()` — convert raw `SeriesPoint[]` → `ChartDataPoint[]`
- `mergeChartSeries()` — merge local data + API data (ưu tiên local cho real-time)
- `downsampleLTTB()` — LTTB algorithm cho chart rộng nhưng data dày

---

## 2. Files sửa đổi

### 2.1. `app/vitals/[metricKey].tsx`

**Imports mới:**
```typescript
import {
  fetchChartSeries,
  fetchBatchChartSeries,
  granularityForRange,
  resolveChartSourceColor,
  type ChartDataPoint,
  type ChartSeriesResponse,
} from '@/services/chartService';
import {
  processRawSeriesForChart,
  mergeChartSeries,
  downsampleLTTB,
  type RawSeriesPoint,
} from '@/services/chartAggregation';
```

**State mới:**
```typescript
const [apiSeriesByKey, setApiSeriesByKey] = useState<...>({});
const [localAggByKey, setLocalAggByKey] = useState<...>({});
const [apiLoading, setApiLoading] = useState(false);
const [localAggLoading, setLocalAggLoading] = useState(false);
```

**Routing logic (đúng spec):**

| Range | Nguồn | Chiến thuật |
|---|---|---|
| `1d` | SQLite | `GROUP BY hour` + AVG() |
| `1w` | SQLite | `GROUP BY day` + AVG() |
| `1m` | Backend API | `DAILY` buckets |
| `3m` | Backend API | `DAILY` buckets |
| `6m` | Backend API + Bar chart | `DAILY` buckets |
| `1y` | Backend API + Bar chart | `MONTHLY` buckets |

**Functions mới:**
- `loadApiChart()` — gọi `fetchBatchChartSeries()` cho `1m/3m/6m/1y`
- `loadLocalAggregatedChart()` — gọi SQLite GROUP BY cho `1d/1w`
- `chartDisplayPoints` useMemo — chọn nguồn data đúng theo range

**VitalChart signature đổi:**
```typescript
// TRƯỚC: points: SeriesPoint[]
// SAU:    points: ChartDataPoint[]

function VitalChart({
  points: ChartDataPoint[],  // từ API hoặc SQLite GROUP BY
  ...
})
```

**Chart rendering updates:**
- `buildSmoothPathFromChart()` — bezier path từ `ChartDataPoint[]`
- Smart dots — hiện dots khi ≤ 20 điểm, hoặc gần điểm được chọn
- Bar chart cho `6m` và `1y` — `Rect` elements trong SVG
- Source color từ `resolveChartSourceColor()`
- `gap: true` → không vẽ line qua điểm đó (đứt quãng)

### 2.2. `shared/storage/SqlitePayloadStore.ts`

**Type mới:**
```typescript
export interface SqliteAggregationRow {
  bucket: number;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  topSource: string;
}
```

**Methods mới:**
- `aggregateByHour()` — SQL GROUP BY theo tiếng
- `aggregateByDay()` — SQL GROUP BY theo ngày

**SQL queries:**
```typescript
// aggregateByHour (Hôm nay: 1 bucket = 1 tiếng)
SELECT
  (timestamp / 3600000) * 3600000 AS bucket,
  AVG(json_extract(payload_json, '$.value')) AS avg_value,
  MIN(json_extract(payload_json, '$.value')) AS min_value,
  MAX(json_extract(payload_json, '$.value')) AS max_value,
  COUNT(*) AS point_count,
  device_name AS top_source
FROM payloads
WHERE deleted_at IS NULL AND metric_type = ? AND timestamp >= ? AND timestamp < ?
GROUP BY (timestamp / 3600000), device_name
ORDER BY bucket ASC

// aggregateByDay (Tuần: 1 bucket = 1 ngày)
// Tương tự, thay 3600000 → 86400000
```

### 2.3. `app/vitals/SwipeableRow.tsx`

**Đổi màu sáng hơn (dark mode card background):**
```typescript
// TRƯỚC: '#3d4663'
// SAU:   '#1e2a3a'
const rowBg = isDark ? '#1e2a3a' : '#ffffff';

// TRƯỚC: '#4a5578'
// SAU:   '#2d3a4d'
const borderColor = isDark ? '#2d3a4d' : '#e5e7eb';
```

### 2.4. `app/vitals/[metricKey].tsx` — chart styling

**Đổi card background sáng hơn:**
```typescript
const cardBg = isDark ? '#1e2a3a' : '#ffffff';
```

**Range chip styling:**
```typescript
// TRƯỚC: borderWidth: 1
// SAU:   borderWidth: 1.5 + shadow
rangeChip: {
  borderRadius: 999,
  paddingHorizontal: 14, paddingVertical: 6,
  borderWidth: 1.5,
  shadowColor: '#000', shadowOpacity: 0.04,
  shadowRadius: 4, elevation: 1,
}
```

---

## 3. Chi tiết kỹ thuật

### 3.1. Data Flow

```
1d / 1w:
  loadLocalAggregatedChart()
    → store.aggregateByHour / aggregateByDay()
    → SQL GROUP BY + AVG() tại SQLite
    → localAggByKey[metricKey] = ChartDataPoint[]
    → chartDisplayPoints = localAggByKey[selectedKey]

1m / 3m / 6m / 1y:
  loadApiChart()
    → fetchBatchChartSeries(metrics, since, until, granularity)
    → HTTP GET /storage/users/me/chart?metrics=...
    → apiSeriesByKey[metricKey] = ChartSeriesResponse
    → chartDisplayPoints = apiSeriesByKey[selectedKey].points
```

### 3.2. Auto-refresh (Real-time)

```typescript
useFocusEffect(() => {
  void load(false);
  void loadApiChart(false);        // chỉ gọi khi range cần API
  void loadLocalAggregatedChart(false); // chỉ gọi khi range = 1d/1w
  const iv = setInterval(() => {
    void load(true);               // silent = true
    void loadApiChart(true);
    void loadLocalAggregatedChart(true);
  }, 15000);  // 15 giây
  return () => clearInterval(iv);
});
```

### 3.3. Break-line (Gap Handling)

```typescript
// Backend trả về gap markers
// VD: points = [01/01(gap=false), 01/02(gap=false), 01/03(gap=true), 01/04(gap=true), ...]

// VitalChart render:
const validPoints = points.filter(p => !p.gap && p.avg != null);
// Chỉ vẽ line qua các điểm không phải gap
```

### 3.4. Bar Chart (6 tháng / 1 năm)

```typescript
const isBarChart = ['6m', '1y'].includes(range);

// Bar chart: Rect elements với chiều cao = giá trị
const barH = ((pt.avg! - lo) / span) * (height - pad * 2);
const barY = pad + (height - pad * 2) - barH;
```

---

## 4. Environment Variables cần thiết

Thêm vào `.env`:

```bash
# Backend API base URL (thường là API Gateway)
EXPO_PUBLIC_API_BASE_URL=http://localhost:8080
```

---

## 5. Metric Key Mapping (FE → Backend)

| App Key | Backend Key |
|---|---|
| `HEART_RATE` | `heart_rate` |
| `SPO2` | `spo2` |
| `BODY_MASS_INDEX` | `bmi` |
| `BLOOD_PRESSURE_SYSTOLIC` | `systolic_bp` |
| `BLOOD_PRESSURE_DIASTOLIC` | `diastolic_bp` |
| `RESTING_HEART_RATE` | `resting_heart_rate` |
| `HEART_RATE_VARIABILITY_SDNN` | `heart_rate_variability_sdnn` |
| `BLOOD_GLUCOSE` | `blood_glucose` |
| `LEAN_BODY_MASS` | `lean_body_mass` |
| `DISTANCE_WALKING_RUNNING` | `distance_walking_running` |
| `DISTANCE_CYCLING` | `distance_cycling` |
| `FLIGHTS_CLIMBED` | `flights_climbed` |
| `BASAL_ENERGY_BURNED` | `basal_energy_burned` |
| `EXERCISE_TIME` | `exercise_time` |
| `CYCLING_POWER` | `cycling_power` |
| `ACTIVE_ENERGY_BURNED` | `active_energy_burned` |
| `RESPIRATION_RATE` | `respiratory_rate` |
| `BODY_FAT_PERCENTAGE` | `body_fat_percentage` |
| `TEMPERATURE` | `temperature` |
| `STEP_COUNT` | `steps` |
| `WEIGHT` | `weight` |
| `HEIGHT` | `height` |

---

## 6. Testing Checklist

- [ ] `npm run android` hoặc `npx expo start`
- [ ] Mở chart cho 1 metric (VD: HEART_RATE)
- [ ] Chọn range **Hôm nay** → verify line chart (không loading)
- [ ] Chọn range **Tuần** → verify line chart (không loading)
- [ ] Chọn range **Tháng** → verify loading spinner, sau đó line chart
- [ ] Chọn range **6 tháng** → verify bar chart xuất hiện
- [ ] Chọn range **1 năm** → verify bar chart xuất hiện
- [ ] Tap vào 1 điểm trên chart → verify tooltip hiện
- [ ] Verify tooltip có format: `[Giá trị] [Đơn vị] · [HH:mm] · [Nguồn]`
- [ ] Pull-to-refresh → chart cập nhật
- [ ] Test offline mode (bật airplane mode) → range 1d/1w vẫn xem được
- [ ] Test break-line: tạo data có khoảng trống → line bị đứt

---

## 7. Dependencies

Không thêm thư viện mới — tất cả đều dùng thư viện sẵn có:

| Thư viện | Mục đích |
|---|---|
| `react-native-svg` | Chart rendering (SVG-based) |
| `@expo/vector-icons` | MaterialIcons cho UI |
| `expo-secure-store` | JWT token storage |
| `expo-router` | Navigation |
| `react-native-quick-sqlite` | SQLite database |

---

## 8. Performance Notes

- **SQLite GROUP BY** — server không cần, mobile tự tính AVG() trong SQL query
- **Batch API** — dùng `fetchBatchChartSeries()` thay vì gọi từng metric riêng
- **LTTB downsampling** — giảm số điểm vẽ khi chart rộng nhưng data dày
- **15s polling** — real-time update mà không tốn pin (chỉ khi app đang mở)
- **Silent refresh** — `silent=true` không hiện loading spinner

---

## 9. API Response Shape

```typescript
interface ChartSeriesResponse {
  userId: number;
  metricKey: string;           // snake_case
  granularity: 'HOURLY' | 'DAILY' | 'MONTHLY';
  windowStart: string;          // ISO-8601
  windowEnd: string;            // ISO-8601
  totalRawPoints: number;
  points: ChartDataPoint[];
}

interface ChartDataPoint {
  bucket: string;       // ISO-8601
  avg: number | null;  // AVG value
  min: number | null;
  max: number | null;
  count: number;       // raw points trong bucket
  topSource: string | null;  // most frequent source
  topQuality: string | null;
  gap: boolean;        // true = missing bucket → break line
}
```
