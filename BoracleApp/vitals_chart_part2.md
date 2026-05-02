# 📊 ĐẶC TẢ KỸ THUẬT: HIỂN THỊ BIỂU ĐỒ SỨC KHỎE (CHART RENDERING SPECS) - V2

**Dự án:** Boracle (Middleman App)  
**Nền tảng:** React Native (Mobile) & Spring Boot (Backend)  
**Mô-đun:** Tab Chỉ số Sức khỏe (Vitals Tab)  
**Trọng tâm:** Xử lý render đa hình (Polymorphism) cho 23 loại chỉ số sức khỏe qua 6 bộ lọc thời gian. Nâng cấp trải nghiệm chuẩn Y khoa với Range Bar Chart.

---

## PHẦN 1: NGUYÊN TẮC LÕI VÀ GOM NHÓM DỮ LIỆU (GLOBAL CHART LOGIC)

Quy định cách Component biểu đồ fetch dữ liệu dựa trên các mốc thời gian. Khung thời gian càng rộng, hạt dữ liệu càng phải được nén (Downsampling).

### 1.1. Ma trận Điều hướng Nguồn (Data Routing Matrix)

> **⚠️ LƯU Ý QUAN TRỌNG CHO BACKEND:** Trừ bộ lọc `Today` ra, tất cả các bộ lọc khác Backend bắt buộc phải trả về đầy đủ bộ 3 giá trị `[AVG, MIN, MAX]` trong Object JSON để Mobile có thể vẽ được Range Bar.

| Bộ lọc Thời Gian | Nguồn Fetch Data | Lệnh Xử lý (Aggregation) | Kết quả Render dự kiến |
| :--- | :--- | :--- | :--- |
| **Today** (Hôm nay) | **SQLite** (Local DB) | Trung bình/Tổng mỗi **1 Giờ hoặc 15 phút** | Tối đa 24 - 96 điểm |
| **Week** (Tuần này) | **SQLite** (Local DB) | Nhóm theo **1 Ngày** (Lấy `MIN`, `MAX`, `AVG`) | 7 cột/điểm |
| **Month** (1 Tháng) | **API Spring Boot** | Nhóm theo **1 Ngày** (Lấy `MIN`, `MAX`, `AVG`) | Tối đa 31 cột/điểm |
| **3 Months** (3 Tháng)| **API Spring Boot** | Nhóm theo **1 Tuần** (Lấy `MIN`, `MAX`, `AVG`) | ~12 cột/điểm |
| **6 Months** (6 Tháng)| **API Spring Boot** | Nhóm theo **1 Tuần** (Lấy `MIN`, `MAX`, `AVG`) | ~24 cột/điểm |
| **1 Year** (1 Năm) | **API Spring Boot** | Nhóm theo **1 Tháng** (Lấy `MIN`, `MAX`, `AVG`) | 12 cột/điểm |

### 1.2. Cấu trúc Giao diện Cốt lõi (Chart Anatomy)

1.  **Header:** Luôn hiển thị con số Tổng/Trung bình của khoảng thời gian đang chọn (Kèm Min/Max nếu có).
2.  **Break Line (Đứt quãng):** Nếu dữ liệu bị `null` (khuyết), biểu đồ phải ngắt quãng/bỏ trống cột ngày đó, **KHÔNG** tự động nối điểm để tránh nội suy sai y tế.
3.  **Tooltip (Tương tác chạm):** Chạm vào biểu đồ phải hiển thị chi tiết: `[Giá trị/Biên độ] | [Thời gian] | [Nguồn ưu thế]`.

---

## PHẦN 2: ĐẶC TẢ RIÊNG THEO NHÓM CHỈ SỐ (METRIC-SPECIFIC RULES)

Dựa vào `metric_type`, UI sẽ render Component tương ứng.

### 🔴 NHÓM 1: CHỈ SỐ DAO ĐỘNG LIÊN TỤC (Continuous Vitals)

*   **Bao gồm:** Heart rate, Resting heart rate, Blood oxygen (SpO2), Temperature, Breathing rate, Blood sugar.
*   **Đặc tính:** Thay đổi liên tục 24/7, biên độ dao động trong ngày lớn. Cần bắt được khoảnh khắc bất thường (Outliers).
*   **Trục Y:** Bắt đầu từ dải gần nhất (VD: Nhiệt độ bắt đầu từ 35°C), có vẽ **Safe Zone** (Vùng an toàn mờ phía sau).
*   **Quy tắc Filter (Kiến trúc Lai - Hybrid Rendering):**
    *   **`Today`:** Vẽ `Line Chart` (Đường xu hướng) + `Scatter Dots` (Chấm tròn). Thể hiện chi tiết sự nhấp nhô theo từng giờ.
    *   **`Week` -> `1 Year`:** Chuyển sang vẽ **`Range Bar Chart` (Biểu đồ Cột Biên độ)**.
        *   Đáy cột = Giá trị Thấp nhất (`MIN`).
        *   Đỉnh cột = Giá trị Cao nhất (`MAX`).
        *   Chiều dài cột thể hiện độ biến động trong ngày/tuần đó.
        *   *Ngoại lệ:* Nếu ngày đó đo đúng 1 lần (`MIN` = `MAX`) -> Vẽ 1 chấm tròn duy nhất.
*   **Minh bạch Nguồn (Source Legend):** Tâm của `Scatter Dot` (hoặc màu của cột) phải đổi màu theo Nguồn gốc.
    *   🔵 Xanh dương = Apple Health
    *   🔴 Đỏ = BLE (Thiết bị trực tiếp)
    *   🟡 Vàng = Nhập tay (Manual)
    *   🟣 Tím = Health Connect

### 🟢 NHÓM 2: CHỈ SỐ TÍCH LŨY (Cumulative / Activity)

*   **Bao gồm:** Steps, Walking/running distance, Cycling distance, Cycling power, Flights climbed, Calories, Resting calories, Exercise time.
*   **Đặc tính:** Bắt đầu từ 0 vào mỗi sáng và chỉ có cộng dồn (SUM) tiến lên.
*   **UI Component:** `Bar Chart` (Biểu đồ cột thẳng đứng bình thường, mọc từ trục X = 0).
*   **Quy tắc Filter:**
    *   `Today`: Cột chia theo giờ, mỗi cột là **TỔNG (`SUM`)** của giờ đó.
    *   `Week` / `Month`: Mỗi cột là **TỔNG (`SUM`)** của 1 ngày.
    *   `3 Months` -> `1 Year`: Gộp TỔNG theo Tuần/Tháng để cột không bị ép thành sợi chỉ, hoặc linh hoạt chuyển sang `Line Chart` xu hướng.
*   **Thành phần phụ:** Luôn có `Goal Line` (Đường mục tiêu đứt nét vắt ngang).

### 🟣 NHÓM 3: CHỈ SỐ BIÊN ĐỘ KÉP (Range Vitals)

*   **Bao gồm:** Blood pressure (Systolic - Tâm thu & Diastolic - Tâm trương).
*   **Đặc tính:** 2 chỉ số đi song hành tại một thời điểm, tạo thành một biên độ (Range). Khác với Nhóm 1 là MIN/MAX của cùng 1 chỉ số.
*   **UI Component:** `Vertical Connected Scatter` (Hai chấm nối dọc).
*   **Quy tắc Hiển thị:**
    *   Cùng 1 mốc thời gian: Vẽ chấm Tâm thu (VD: 120) và Tâm trương (VD: 80). Vẽ thanh dọc (Bar/Line) mỏng nối 2 chấm này lại.
    *   *Xử lý lỗi:* Nếu dữ liệu bị khuyết 1 trong 2 (Ví dụ chỉ có Tâm thu do người dùng quên nhập) -> Chỉ vẽ 1 chấm tròn lơ lửng, không vẽ thanh nối dọc.
*   **Quy tắc Filter (`Week` -> `1 Year`):** Tính `AVG` riêng cho mảng Tâm thu và `AVG` riêng cho mảng Tâm trương trước khi vẽ biên độ.

### 🔵 NHÓM 4: CHỈ SỐ HÌNH THỂ (Body Composition)

*   **Bao gồm:** Weight, Height, BMI, Lean body mass, Body fat.
*   **Đặc tính:** Thay đổi siêu chậm theo tuần/tháng. Xem theo ngày là vô nghĩa.
*   **UI Component:** `Area Chart` (Biểu đồ miền cong mượt với nền Gradient chìm xuống trục X).
*   **Quy tắc Filter:**
    *   **Vô hiệu hóa (Disable) bộ lọc `Today`.** Mặc định Tab bắt đầu từ `Week` hoặc `Month`.
    *   Thuật toán: Không dùng `AVG`, ưu tiên dùng con số đo được **Mới nhất (Latest)** của ngày/tuần đó để vẽ.

### ⚠️ NGOẠI LỆ: NHỊP ĐIỆU TIM (Heart Rhythm / ECG)

*   **Quy tắc:** Vô hiệu hóa toàn bộ ma trận Chart phía trên. Không vẽ bằng thư viện Chart.
*   **UI Component:** Render dưới dạng `List View` các bản ghi. Khi người dùng bấm vào sẽ gọi màn hình render Grid Waveform (Lưới điện tâm đồ) tĩnh dạng PDF hoặc XML.