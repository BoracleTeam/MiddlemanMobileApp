# ĐẶC TẢ KỸ THUẬT: LOGIC BIỂU ĐỒ CHỈ SỐ SỨC KHỎE (CHART RENDERING LOGIC)

**Module:** Tab Chỉ số Sức khỏe (Vitals Tab)
**Dự án:** Boracle (Middleman App)
**Nền tảng:** React Native (Mobile) & Spring Boot (Backend)
**Mục tiêu:** Xử lý hiển thị hàng ngàn điểm dữ liệu sức khỏe một cách mượt mà, không crash app, minh bạch nguồn gốc và đảm bảo tính chính xác về mặt y tế.

**Trạng thái:** Đã implement
**Backend:** `storage-service` — `storage-service/BE_CHANGELOG.md`
**Mobile:** `BoracleApp` — `FE_CHANGELOG.md`
**API Spec:** `storage-service/BE_CHART_API.md`
**Postman Collection:** `storage-service/BE_CHART_API.postman_collection.json`

---

## 1. Kiến trúc Điều hướng Nguồn dữ liệu (Data Routing)

*Nguyên tắc: Tránh bắt thiết bị di động gánh dữ liệu lớn. Chia luồng xử lý theo độ sâu thời gian.*


| Khung thời gian         | Nguồn truy vấn    | Chiến thuật                                 | Trạng thái UI            |
| ----------------------- | ----------------- | ------------------------------------------- | ------------------------ |
| **Hôm nay** (24h)       | **SQLite Cục bộ** | `GROUP BY hour` + `AVG()` trong 1 SQL query | Render ngay (No Loading) |
| **Tuần này** (7 ngày)   | **SQLite Cục bộ** | `GROUP BY day` + `AVG()`                    | Render ngay (No Loading) |
| **Tháng này** (30 ngày) | **Backend API**   | Server `GROUP BY day` + `AVG()`             | Loading / Skeleton       |
| **3 tháng**             | **Backend API**   | Server `GROUP BY week` + `AVG()`            | Loading / Skeleton       |
| **6 tháng**             | **Backend API**   | Server `GROUP BY week` + `AVG()`            | Loading / Skeleton       |
| **1 năm**               | **Backend API**   | Server `GROUP BY month` + `AVG()`           | Loading / Skeleton       |


> **Quy tắc:** Body Metrics (Weight, Height, BMI, Lean Body Mass, Body Fat) — bộ lọc `Hôm nay` bị **vô hiệu hóa**. Mặc định bắt đầu từ `Tuần`.

**API Endpoints:**

- `GET /storage/users/me/chart/{metricKey}` — single metric
- `GET /storage/users/me/chart?metrics=...` — batch fetch nhiều metrics
- `GET /storage/users/me/chart/per-source?key=...` — per-source breakdown (cho comparison mode)

---

## 2. Granularity API — Quy tắc Nén Dữ liệu

*Nguyên tắc: Khoảng thời gian càng dài, hạt dữ liệu càng phải được nén lại.*


| Bộ lọc      | Granularity (BE trả về) | Tổng số bucket tối đa | Ví dụ bucket           |
| ----------- | ----------------------- | --------------------- | ---------------------- |
| **Hôm nay** | `HOURLY`                | 24                    | 08:00, 09:00, 10:00... |
| **Tuần**    | `DAILY`                 | 7                     | T2, T3, T4... CN       |
| **Tháng**   | `DAILY`                 | 30–31                 | Ngày 1, 2, 3...        |
| **3 tháng** | `WEEKLY`                | ~12–13                | Tuần 1, Tuần 2...      |
| **6 tháng** | `WEEKLY`                | ~24–26                | Tuần 1, Tuần 2...      |
| **1 năm**   | `MONTHLY`               | 12                    | Tháng 1, Tháng 2...    |


**Quy tắc gom nhóm tại Backend:**

- Trả về đầy đủ bộ `[AVG, MIN, MAX, COUNT]` cho mỗi bucket
- `topSource`: nguồn chiếm ưu thế nhất trong bucket đó
- Body Metrics: ưu tiên `LATEST` thay vì `AVG` (không dùng MIN/MAX trong UI)

---

## 3. Tiêu chuẩn Hiển thị & Trải nghiệm (UI/UX Rendering)

### 3.1. Phân biệt Nguồn gốc Dữ liệu (Source Legend)

Điểm giao (Dot/Scatter) đổi màu theo thuộc tính `source`:


| Nguồn            | Thiết bị / Nền tảng                  | Màu            |
| ---------------- | ------------------------------------ | -------------- |
| **HEALTH_KIT**   | Apple Health / Google Health Connect | 🔵 Xanh dương  |
| **POLAR_H10**    | Polar H10 (BLE)                      | 🔴 Đỏ          |
| **BLE**          | Thiết bị BLE khác                    | 🔴 Đỏ          |
| **MANUAL_ENTRY** | Người dùng tự nhập                   | 🟡 Vàng        |
| **DERIVED**      | Tính toán (BMI...)                   | 🟣 Tím         |
| **DEFAULT**      | Không xác định                       | Xám trung tính |


### 3.2. Xử lý Dữ liệu Khuyết (Missing Data & Break Line)

- **Nghiêm cấm:** Không tự động nối đường giữa 2 điểm cách xa nhau quá khung thời gian quy định. Nội suy trên UI sẽ tạo "dữ liệu giả".
- **Giải pháp:** Biểu đồ **đứt quãng** tại những điểm `null` / `gap`. Đến thời điểm có dữ liệu lại thì bắt đầu một đoạn đường mới.

### 3.3. Tương tác Người dùng (Touch Event)

- **Tap / Hold:** Khóa vị trí (Highlight) + bật Tooltip nổi.
- **Cấu trúc Tooltip Range Bar:** `[Giá trị trung bình] [Đơn vị] | Min: X / Max: Y | [Số lần đo] | Nguồn: [Tên]`
- **Cấu trúc Tooltip Line/Area:** `[Giá trị] [Đơn vị] | Đo lúc: [HH:mm] | Nguồn: [Tên]`
- **Swipe Left/Right:** Chuyển kỳ (period offset) — đặc biệt hữu ích cho tuần/tháng/năm.

### 3.4. Cập nhật Thời gian thực (Real-time Scroll)

- Áp dụng cho bộ lọc **[Hôm nay]** khi có kết nối BLE Live.
- Khi có dữ liệu mới, biểu đồ tự động **vẽ thêm đuôi** mà không cần Pull-to-refresh.

### 3.5. Comparison Mode (Per-Source Overlay)

- Khi người dùng bật chế độ so sánh nguồn, chart hiển thị overlay bars cho từng nguồn (HEALTH_KIT, BLE, MANUAL...) xếp chồng lên nhau.
- Bar "Tổng quát" (ALL) hiển thị mờ (ghost) trừ khi người dùng focus vào nó.
- Tap vào bar nào → highlight bar đó, các bar khác mờ đi.

---

## 4. Kiến trúc Kỹ thuật (Tech Stack)


| Lớp                  | Công nghệ                           | Ghi chú                                       |
| -------------------- | ----------------------------------- | --------------------------------------------- |
| **Chart Rendering**  | `react-native-svg` (hand-coded SVG) | Được chọn thay vì victory-native hoặc echarts |
| **State Management** | React hooks (`useState`, `useMemo`) |                                               |
| **Data Fetching**    | SQLite (local) + Axios (remote)     |                                               |
| **Haptics**          | `expo-haptics`                      | Feedback khi tap vào chart point              |
| **Navigation**       | `expo-router`                       |                                               |


---

## 5. Các Nhóm Chart & Phong cách Hiển thị


| Nhóm                      | Metrics                                                                                | Chart Style                                             |
| ------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **Continuous Vitals**     | Heart Rate, Resting HR, Walking HR, SpO2, Temperature, Respiration, HRV, Blood Glucose | `1d` → Line+Dots; `1w+` → Range Bar (MIN-MAX + AVG dot) |
| **Cumulative / Activity** | Steps, Calories, Distance, Flights, Exercise, Cycling Power                            | Luôn → Bar Chart + Goal Line                            |
| **Range Vitals**          | Blood Pressure, Systolic, Diastolic                                                    | Range Chart (Dot + Connector)                           |
| **Body Composition**      | Weight, Height, BMI, Lean Mass, Body Fat                                               | Area Chart; **Ẩn** bộ lọc `Hôm nay`                     |


Chi tiết từng nhóm: xem `**vitals_chart_part2.md`**.