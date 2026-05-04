# ĐẶC TẢ KỸ THUẬT: PHÂN LOẠI CHART THEO NHÓM CHỈ SỐ (METRIC-SPECIFIC RULES)

**Dự án:** Boracle (Middleman App)
**Nền tảng:** React Native (Mobile)
**Mô-đun:** Tab Chỉ số Sức khỏe (Vitals Tab)
**Trọng tâm:** Quy tắc render riêng cho từng nhóm metric qua 6 bộ lọc thời gian.

---

## TỔNG QUAN CÁC NHÓM CHART

| Nhóm | Metrics | Chart Style |
|---|---|---|
| **Continuous Vitals** | HEART_RATE, RESTING_HEART_RATE, WALKING_HEART_RATE_AVERAGE, SPO2, TEMPERATURE, RESPIRATION_RATE, HEART_RATE_VARIABILITY_SDNN, BLOOD_GLUCOSE | `1d` → Line+Dots; `1w+` → Range Bar |
| **Cumulative / Activity** | STEP_COUNT, ACTIVE_ENERGY_BURNED, DISTANCE_WALKING_RUNNING, DISTANCE_CYCLING, FLIGHTS_CLIMBED, EXERCISE_TIME, BASAL_ENERGY_BURNED, CYCLING_POWER | Luôn → Bar Chart |
| **Range Vitals** | BLOOD_PRESSURE, BLOOD_PRESSURE_SYSTOLIC, BLOOD_PRESSURE_DIASTOLIC | Range Chart (Dot + Connector) |
| **Body Composition** | WEIGHT, HEIGHT, BODY_MASS_INDEX, LEAN_BODY_MASS, BODY_FAT_PERCENTAGE | Area Chart; **Ẩn** `1d` |

---

## NHÓM 1: CHỈ SỐ DAO ĐỘNG LIÊN TỤC (Continuous Vitals)

### Metrics
`HEART_RATE` · `RESTING_HEART_RATE` · `WALKING_HEART_RATE_AVERAGE` · `SPO2` · `TEMPERATURE` · `RESPIRATION_RATE` · `HEART_RATE_VARIABILITY_SDNN` · `BLOOD_GLUCOSE`

### Đặc tính
Thay đổi liên tục 24/7, biên độ dao động trong ngày lớn. Cần bắt khoảnh khắc bất thường (outliers).

### Quy tắc Chart Style theo Bộ lọc

| Bộ lọc | Chart Style | Mô tả |
|---|---|---|
| **1d (Hôm nay)** | **Line + Scatter Dots** | Line xu hướng nối các điểm trung bình mỗi giờ. Dots hiển thị từng điểm dữ liệu. Thể hiện chi tiết nhịp nhô theo từng giờ. |
| **1w / 1m / 3m / 6m / 1y** | **Range Bar Chart** | Mỗi bucket (day/week/month) vẽ: |
| | | - Đáy cột = `MIN` (giá trị thấp nhất) |
| | | - Đỉnh cột = `MAX` (giá trị cao nhất) |
| | | - Chiều dài cột = độ biến động trong bucket đó |
| | | - Nếu `MIN = MAX` (chỉ 1 lần đo) → vẽ 1 chấm tròn duy nhất |

### Safe Zone (Vùng an toàn)
- Vẽ dải màu nền mờ phía sau chart thể hiện dải bình thường:
  - Heart Rate: 60–100 bpm (xanh), 100–150 bpm (vàng)
  - SpO2: 95–100% (xanh), 90–95% (vàng)
  - Temperature: 36.1–37.2°C (xanh), 37.2–38°C (vàng), >38°C (đỏ)
  - Blood Glucose: 70–100 mg/dL (xanh), 100–126 mg/dL (vàng)
  - Respiration Rate: 12–20 /min (xanh)
  - Blood Pressure: 90–120 mmHg (xanh), 120–140 (vàng), >140 (đỏ)

### SpO2 Goal Line
- Goal line 95% (đường đứt nét) hiển thị trên **tất cả chart styles** của SpO2.

### Fixed Y-Axis Bounds
Y-axis dùng giá trị cố định (không nhảy theo data):

| Metric | Y-Axis (lo → hi) |
|---|---|
| HEART_RATE | 0 → 200 bpm |
| RESTING_HEART_RATE | 0 → 200 bpm |
| WALKING_HEART_RATE_AVERAGE | 0 → 200 bpm |
| SPO2 | 80 → 100 % |
| TEMPERATURE | 35 → 42 °C |
| RESPIRATION_RATE | 0 → 60 /min |
| HEART_RATE_VARIABILITY_SDNN | 0 → 200 ms |
| BLOOD_GLUCOSE | 20 → 400 mg/dL |

---

## NHÓM 2: CHỈ SỐ TÍCH LŨY (Cumulative / Activity)

### Metrics
`STEP_COUNT` · `ACTIVE_ENERGY_BURNED` · `BASAL_ENERGY_BURNED` · `DISTANCE_WALKING_RUNNING` · `DISTANCE_CYCLING` · `FLIGHTS_CLIMBED` · `EXERCISE_TIME` · `CYCLING_POWER`

### Đặc tính
Bắt đầu từ 0 vào mỗi sáng, chỉ cộng dồn (SUM) tiến lên trong ngày.

### Chart Style
**Bar Chart** (cột thẳng đứng mọc từ trục X = 0) — áp dụng cho **tất cả** bộ lọc thời gian.

### Goal Lines
Đường mục tiêu đứt nét ngang chart (dashed line):

| Metric | Goal |
|---|---|
| STEP_COUNT | 10.000 bước |
| ACTIVE_ENERGY_BURNED | 500 kcal |
| FLIGHTS_CLIMBED | 10 tầng |
| EXERCISE_TIME | 30 phút |

### Aggregation
- `Today`: mỗi cột = TỔNG (SUM) của giờ đó
- `Week` / `Month`: mỗi cột = TỔNG (SUM) của 1 ngày
- `3m` / `6m` / `1y`: mỗi cột = TỔNG (SUM) theo Tuần/Tháng

---

## NHÓM 3: CHỈ SỐ BIÊN ĐỘ KÉP (Range Vitals)

### Metrics
`BLOOD_PRESSURE` · `BLOOD_PRESSURE_SYSTOLIC` · `BLOOD_PRESSURE_DIASTOLIC`

### Đặc tính
2 chỉ số đi song hành tại cùng thời điểm: Systolic (tâm thu) và Diastolic (tâm trương).

### Chart Style
**Range Chart** — 2 dots nối nhau bằng đường thẳng đứng:
- Chấm trên (systolic): giá trị tâm thu
- Chấm dưới (diastolic): giá trị tâm trương
- Thanh dọc mỏng nối 2 chấm

### Xử lý Missing Data
- Nếu chỉ có 1 trong 2 giá trị → vẽ 1 chấm tròn lơ lửng, **không** vẽ thanh nối
- Trong comparison mode, systolic và diastolic có thể hiển thị overlay per-source

### Fixed Y-Axis Bounds

| Metric | Y-Axis (lo → hi) |
|---|---|
| BLOOD_PRESSURE (combined) | 40 → 200 mmHg |
| BLOOD_PRESSURE_SYSTOLIC | 70 → 200 mmHg |
| BLOOD_PRESSURE_DIASTOLIC | 40 → 140 mmHg |

---

## NHÓM 4: CHỈ SỐ HÌNH THỂ (Body Composition)

### Metrics
`WEIGHT` · `HEIGHT` · `BODY_MASS_INDEX` · `LEAN_BODY_MASS` · `BODY_FAT_PERCENTAGE`

### Đặc tính
Thay đổi siêu chậm theo tuần/tháng. Xem theo ngày là vô nghĩa.

### Chart Style
**Area Chart** (miền cong mượt với nền gradient chìm xuống trục X) — áp dụng cho **tất cả** bộ lọc.

### Bộ lọc `Today` bị vô hiệu hóa
- Body metrics **không có** tab `Hôm nay`. Mặc định bắt đầu từ `Tuần`.

### Aggregation
- Ưu tiên dùng con số **Mới nhất (Latest)** của ngày/tuần thay vì AVG
- BMI được tính động từ WEIGHT + HEIGHT gần nhất (derived)

---

## NHÓM 5: NGOẠI LỆ — NHỊP ĐIỆU TIM (ECG / Heart Rhythm)

### Metrics
`HEART_RATE_VARIABILITY_SDNN` → xử lý như **Continuous Vital** (đã liệt kê ở Nhóm 1).

### Quy tắc đặc biệt
Vô hiệu hóa toàn bộ chart matrix. Không vẽ bằng thư viện chart thông thường.
- UI Component: `List View` các bản ghi ECG
- Khi người dùng bấm vào bản ghi → màn hình render Grid Waveform (lưới điện tâm đồ) dạng PDF hoặc XML.

---

## GRANULARITY & CHART STYLE MATRIX

| Bộ lọc | Continuous Vitals | Activity | Blood Pressure | Body Metrics |
|---|---|---|---|---|
| **1d** | Line + Dots | Bar | Range (Dots) | — (Ẩn) |
| **1w** | Range Bar | Bar | Range (Dots) | Area |
| **1m** | Range Bar | Bar | Range (Dots) | Area |
| **3m** | Range Bar | Bar | Range (Dots) | Area |
| **6m** | Range Bar | Bar | Range (Dots) | Area |
| **1y** | Range Bar | Bar | Range (Dots) | Area |

---

## TOOLTIP CONTENT THEO CHART STYLE

| Chart Style | Nội dung Tooltip |
|---|---|
| **Line / Area** | `[Giá trị] [Đơn vị]` · `[Thời gian]` · `[Nguồn]` |
| **Range Bar** | `[Giá trị TB] [Đơn vị]` · `Min: X / Max: Y` · `[Số lần đo]` · `[Nguồn]` |
| **Bar (Activity)** | `[Giá trị] [Đơn vị]` · `[Ngày]` · `[Nguồn]` |
| **Range (BP)** | `[SYS/DIA] mmHg` · `[Ngày]` · `[Nguồn]` |
