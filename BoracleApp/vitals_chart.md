# ĐẶC TẢ KỸ THUẬT: LOGIC BIỂU ĐỒ CHỈ SỐ SỨC KHỎE (CHART RENDERING LOGIC)

**Module:** Tab Chỉ số Sức khỏe (Vitals Tab)
**Dự án:** Boracle (Middleman App)
**Nền tảng:** React Native
**Mục tiêu:** Xử lý hiển thị hàng ngàn điểm dữ liệu sức khỏe một cách mượt mà, không crash app, minh bạch nguồn gốc và đảm bảo tính chính xác về mặt y tế.

**Trạng thái:** ✅ Đã implement (2026-04-28)
**Backend:** `storage-service` — `storage-service/BE_CHANGELOG.md`
**Mobile:** `BoracleApp` — `FE_CHANGELOG.md`
**API Spec:** `storage-service/BE_CHART_API.md`
**Postman Collection:** `storage-service/BE_CHART_API.postman_collection.json`

---

## 1. Kiến trúc Điều hướng Nguồn dữ liệu (Data Routing)

*Nguyên tắc: Tránh bắt thiết bị di động phải gánh dữ liệu lớn. Chia luồng xử lý theo độ sâu của thời gian.*

| Khung thời gian | Nguồn truy vấn | Chiến thuật | Trạng thái UI | Ghi chú |
|---|---|---|---|---|
| **Hôm nay** (24h) | **SQLite Cục bộ** | `GROUP BY hour` + `AVG()` trong 1 SQL query | Render ngay (No Loading) | Mobile tự downsample bằng SQL |
| **Tuần này** (7 ngày) | **SQLite Cục bộ** | `GROUP BY day` + `AVG()` trong 1 SQL query | Render ngay (No Loading) | Xem offline được, real-time |
| **Tháng này** (30 ngày) | **Backend API** | Server `GROUP BY day` + `AVG()` | Vòng xoay Loading / Skeleton | Server gánh tính toán |
| **3 tháng** | **Backend API** | Server `GROUP BY day` + `AVG()` | Vòng xoay Loading / Skeleton | Server gánh tính toán |
| **6 tháng** | **Backend API** | Server `GROUP BY day` + `AVG()` | Vòng xoay Loading / Skeleton | **Bar Chart** display |
| **Năm nay** (12 tháng) | **Backend API** | Server `GROUP BY month` + `AVG()` | Vòng xoay Loading / Skeleton | **Bar Chart** display |

**API Endpoints:**
- `GET /storage/users/me/chart/{metricKey}` — single metric
- `GET /storage/users/me/chart?metrics=...` — batch fetch nhiều metrics

**Swagger/API Doc:** `storage-service/BE_CHART_API.md`
**Postman:** `storage-service/BE_CHART_API.postman_collection.json`

**Module:** Tab Chỉ số Sức khỏe (Vitals Tab)
**Dự án:** Boracle (Middleman App)
**Nền tảng:** React Native
**Mục tiêu:** Xử lý hiển thị hàng ngàn điểm dữ liệu sức khỏe (Nhịp tim, Huyết áp...) một cách mượt mà, không crash app, minh bạch nguồn gốc và đảm bảo tính chính xác về mặt y tế.

---

## 1. Kiến trúc Điều hướng Nguồn dữ liệu (Data Routing)

*Nguyên tắc: Tránh bắt thiết bị di động phải gánh dữ liệu lịch sử quá lớn. Chia luồng xử lý theo độ sâu của thời gian.*


| Khung thời gian         | Nguồn truy vấn                | Trạng thái UI                | Giải thích Kiến trúc                                                                          |
| ----------------------- | ----------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------- |
| **Hôm nay** (24h)       | **SQLite Cục bộ** (Mobile)    | Render ngay (No Loading)     | Dữ liệu nóng. Đang được thiết bị biên (BLE) đẩy vào liên tục. Cần tính Offline-first.         |
| **Tuần này** (7 ngày)   | **SQLite Cục bộ** (Mobile)    | Render ngay (No Loading)     | Nằm trong giới hạn an toàn của bộ đệm điện thoại. Tối ưu trải nghiệm lướt nhanh.              |
| **Tháng này** (30 ngày) | **API Backend** (Spring Boot) | Vòng xoay Loading / Skeleton | Dữ liệu lớn. Chuyển gánh nặng tính toán (Group By) sang Server. Mobile chỉ nhận JSON kết quả. |
| **Năm nay** (12 tháng)  | **API Backend** (Spring Boot) | Vòng xoay Loading / Skeleton | Tương tự Tháng. Server chịu trách nhiệm Aggregate thành 12 con số trung bình.                 |


---

## 2. Thuật toán Phân giải & Gom nhóm (Data Granularity)

*Nguyên tắc: Áp dụng kỹ thuật Downsampling. Khoảng thời gian càng dài, hạt dữ liệu càng phải được nén lại để biểu đồ không bị "đóng cục".*


| Bộ lọc chọn   | Trục X (Thời gian hiển thị) | Thuật toán Gom điểm (Aggregating)                           | Dạng biểu đồ (Chart Type)  |
| ------------- | --------------------------- | ----------------------------------------------------------- | -------------------------- |
| **Hôm nay**   | 0h, 3h, 6h, 9h... 24h       | Trung bình cộng mỗi **15 phút** (VD: 8:00 - 8:15 là 1 điểm) | Line Chart (Biểu đồ đường) |
| **Tuần này**  | Thứ 2, Thứ 3 ... Chủ Nhật   | Trung bình cộng của **1 ngày**                              | Line Chart / Bar Chart     |
| **Tháng này** | Ngày 1, 5, 10, 15... 30     | Trung bình cộng của **1 ngày**                              | Line Chart                 |
| **Năm nay**   | Tháng 1, 2, 3 ... 12        | Trung bình cộng của **1 tháng**                             | Bar Chart (Biểu đồ cột)    |


---

## 3. Tiêu chuẩn Hiển thị & Trải nghiệm (UI/UX Rendering)

Đây là các quy tắc bắt buộc để đảm bảo tính minh bạch và tránh làm sai lệch dữ liệu y tế của người dùng:

### 3.1. Phân biệt Nguồn gốc Dữ liệu (Source Legend)

Đường thẳng (Line) nối các điểm có màu trung tính (VD: Xám nhạt). Điểm giao (Dot/Scatter) bắt buộc phải đổi màu dựa theo thuộc tính `source`:

- 🔵 **Màu Xanh Dương:** Đo bằng thiết bị Hệ điều hành (Apple Health / Google Health Connect).
- 🔴 **Màu Đỏ:** Đo bằng phần cứng chuyên dụng kết nối trực tiếp (VD: Polar H10 qua BLE).
- 🟡 **Màu Vàng:** Dữ liệu do người dùng tự nhập tay (Manual Entry).

### 3.2. Xử lý Dữ liệu Khuyết (Missing Data & Break Line)

- **Nghiêm cấm:** Không tự động vẽ đường thẳng nối 2 điểm dữ liệu cách xa nhau quá khung thời gian quy định (Ví dụ: Từ 8h sáng đến 14h chiều không đo). Việc nội suy trên UI sẽ tạo ra "dữ liệu giả".
- **Giải pháp:** Biểu đồ phải bị **đứt quãng** tại những điểm `null`. Tới thời điểm có dữ liệu lại thì bắt đầu vẽ một đoạn đường mới.

### 3.3. Tương tác Người dùng (Touch Event)

- **Chạm (Tap) / Ấn giữ (Hold):** Khi thao tác lên một điểm trên biểu đồ, hệ thống tự động khóa vị trí (Highlight) và bật Tooltip nổi.
- **Cấu trúc Tooltip:** `[Giá trị] [Đơn vị] | Đo lúc: [HH:mm] | Nguồn: [Tên nguồn]`
  - *Ví dụ:* `85 BPM | Đo lúc 14:00 | Nguồn: Polar H10`

### 3.4. Cập nhật Thời gian thực (Real-time Scroll)

- Áp dụng cho bộ lọc **[Hôm nay]**.
- Khi có kết nối BLE Live, nếu có dữ liệu mới sinh ra (đã qua thuật toán gom 15 phút), biểu đồ sẽ **tự động vẽ thêm đuôi** và tự động cuộn (scroll) nhẹ về phía trục thời gian mới nhất mà không yêu cầu người dùng phải kéo thả để làm mới (Pull-to-refresh).

---

## 4. Ghi chú Kỹ thuật cho Đội Mobile (Tech Stack)

Để đáp ứng các yêu cầu khắt khe về UI/UX trên, khuyến nghị không dùng các thư viện chart quá cơ bản. Xem xét tích hợp 1 trong 2 giải pháp sau:

1. `victory-native`: Hỗ trợ cực mạnh việc tách rời Line và Scatter, dễ dàng thay đổi màu từng điểm tròn dựa trên data truyền vào.
2. `react-native-echarts`: Dựa trên Apache Echarts, có hiệu năng tốt khi render lượng lớn dữ liệu, hỗ trợ cấu hình đứt nét (break line) dễ dàng thông qua thuộc tính `connectNulls: false`.

