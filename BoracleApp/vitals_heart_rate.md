# 🫀 ĐẶC TẢ KIẾN TRÚC & UI/UX: BIỂU ĐỒ NHỊP TIM (HEART RATE SPECIFICATION)
## PHẦN 1: KIẾN TRÚC "LOCAL BACKEND" (SQLITE) VÀ CƠ CHẾ ĐỒNG BỘ NGƯỢC (REVERSE SYNC)

Boracle định tuyến dữ liệu theo nguyên tắc: **Nhanh, Offline-First và Real-time cho khoảng thời gian ngắn**. Để làm được điều này, Ứng dụng Mobile phải đóng vai trò như một "Backend thu nhỏ" (Local BE) nằm ngay trên thiết bị người dùng.

### 1.1. Truy Xuất Dữ Liệu Ngắn Hạn (1 Day & 1 Week) bằng SQLite
Đối với các bộ lọc `[ Hôm nay ]` và `[ Tuần này ]`, Mobile **tuyệt đối không gọi API lên Spring Boot** để lấy dữ liệu vẽ biểu đồ, mà truy vấn trực tiếp từ cơ sở dữ liệu SQLite cục bộ (Local DB).
*   **Mục đích:** Đảm bảo biểu đồ vẽ ngay lập tức (Zero-latency) khi người dùng vừa đo xong, ngay cả khi đang chạy bộ dưới hầm gửi xe (Không có 4G).

### 1.2. Hiện Thực Hóa "Local BE" (Replicating Backend Logic)
Để biểu đồ vẽ từ SQLite khớp 100% logic với biểu đồ vẽ từ Server, Mobile phải **sao chép chính xác thuật toán lọc và gộp dữ liệu của Spring Boot**.

*   **Phân loại Nguồn (Source Classification):** Hệ thống nhận diện 4 nguồn chính, bao gồm:
    1.  `BLE`: Thiết bị kết nối trực tiếp (Bắt buộc lưu kèm Tên thiết bị, VD: `Polar H10`).
    2.  `MANUAL`: Dữ liệu người dùng tự nhập tay.
    3.  `HEALTH_CONNECT`: Hệ thống trung tâm của Android.
    4.  `HEALTH_KIT`: Hệ thống trung tâm của iOS (Apple Health).
*   **Thuật toán Gộp (Local Aggregation):** Khi truy vấn SQLite để vẽ, Mobile phải chạy logic y hệt BE

### 1.3. Cơ Chế Đồng Bộ Ngược (Reverse Sync) & Cập Nhật An Toàn
Đây là luồng xử lý cốt lõi để giữ cho Local DB và Clean DB của Spring Boot luôn đồng nhất, đồng thời bảo vệ người dùng khỏi hiện tượng "Bóng ma UI" (Biểu đồ tự nhiên giật cục, đổi hình dạng khi có mạng).

1.  **Trạng thái Chờ (Buffer & Mark):** Khi Offline, mọi raw data được lưu vào SQLite sẽ được đánh cờ `is_synced = false`. Lúc này, biểu đồ vẽ bằng Local BE sẽ hiển thị một badge mờ 🔴 *"Live - Offline Mode"* để báo cho người dùng biết đây là data xử lý tại máy.
2.  **Đồng Bộ Lên (Upload):** Khi thiết bị có mạng (Wifi/4G), Background Worker (ví dụ: React Native Background Fetch) âm thầm hốt toàn bộ data `is_synced = false` bắn lên API của BE.
3.  **Backend Xử Lý:** Spring Boot nhận Raw Data, chạy qua các bộ lọc nhiễu chuyên sâu (lọc điểm ảo, làm mịn) và lưu vào cơ sở dữ liệu chính.
4.  **Đồng Bộ Ngược (Fetch Processed Data):** App gọi API kéo lại cục dữ liệu đã được BE "nấu chín" (Processed Data) cho ngày/tuần đó.
5.  **Cập Nhật Im Lặng (Silent Replace - Cực kỳ quan trọng):**
    *   App nhận data xịn từ BE và **Ghi đè** xuống lại bảng SQLite.
    *   **TUYỆT ĐỐI KHÔNG** kích hoạt việc Re-render lại Component Chart đang mở trên màn hình để tránh làm biểu đồ nhảy giật cục.
    *   Chỉ khi người dùng chuyển sang Tab khác hoặc thoát App (Component bị Unmount), bộ đệm mới được làm mới. Lần tới khi mở lại Tab Vitals, biểu đồ sẽ bốc data xịn lên vẽ một cách mượt mà và tự nhiên nhất.

    ## PHẦN 2: CHIẾN LƯỢC RENDER BIỂU ĐỒ THEO BỘ LỌC (CHART TYPE STRATEGY)

Nhịp tim là dữ liệu dao động liên tục (Continuous Vitals). Tuy nhiên, cách não bộ con người tiếp nhận thông tin theo Giờ sẽ khác hoàn toàn so với theo Tuần/Tháng. Do đó, hệ thống bắt buộc sử dụng cơ chế **Biểu đồ Đa hình (Polymorphic Charts)**.

### 2.1. Chế Độ Xem Chi Tiết (Tab: Today / 1 Day)
*   **Loại Biểu Đồ:** `Line Chart` (Biểu đồ đường) kết hợp `Scatter Dots` (Chấm tròn).
*   **Mục đích:** Thể hiện "nhịp điệu" (rhythm) lượn sóng liên tục của tim từ sáng đến tối.
*   **Kiến trúc Dữ liệu:**
    *   Trục X chia theo các "xô" thời gian siêu nhỏ (VD: 15 phút hoặc 1 giờ).
    *   Mỗi "xô" vẽ 1 chấm tròn tương ứng với giá trị Trung bình (`AVG`).
    *   Dùng một đường thẳng (Line) nối các chấm này lại với nhau.
*   **Đặc tính Bắt buộc:**
    *   **Quy tắc Đứt gãy (Break Line):** Nếu một khung giờ không có dữ liệu (User tháo đồng hồ, kết quả trả về `null`), **tuyệt đối không được nối liền** điểm trước và điểm sau. Đường biểu đồ phải bị ngắt quãng.
    *   **Minh bạch Nguồn:** Tâm của các chấm `Scatter Dot` phải tự động đổi màu theo thiết bị nào đang "thắng" quyền ưu tiên ở khung giờ đó (VD: 🔴 Đỏ cho Polar, 🔵 Xanh cho Apple Health).

### 2.2. Chế Độ Xem Xu Hướng (Tab: Week, Month, 3 Months... 1 Year)
*   **Loại Biểu Đồ:** `Range Bar Chart` (Biểu đồ Cột Biên Độ).
*   **Mục đích:** Không quan tâm chi tiết từng giờ. Tập trung "bắt" các điểm bất thường (Spikes - lúc tim đập quá cao hoặc quá thấp) trong một khoảng thời gian dài.
*   **Kiến trúc Dữ liệu:**
    *   Trục X chia theo ngày (với Week/Month) hoặc theo Tuần/Tháng (với mốc dài hơn).
    *   Các cột thẳng đứng lơ lửng, mọc lên từ tọa độ `MIN` (Đáy) và kết thúc ở tọa độ `MAX` (Đỉnh) của khung thời gian đó.
    *   *Ngoại lệ:* Nếu khung thời gian đó User chỉ đo đúng 1 lần (`MIN` = `MAX`), Component sẽ vẽ 1 chấm tròn thay vì 1 nét gạch mỏng để đảm bảo UI không bị lỗi hiển thị.

---

## PHẦN 3: CÁC CHẾ ĐỘ HIỂN THỊ & SO SÁNH (VIEWER MODES)

Phần này áp dụng riêng cho `Range Bar Chart` (Từ Tab Week trở đi) để giải quyết bài toán: *Hiển thị nhiều nguồn thiết bị cùng lúc mà không làm rác UI.*

### 3.1. View Tổng Quát (Default View)
*   **Trạng thái:** Mặc định được bật khi User vừa chuyển sang Tab Week/Month.
*   **Hiển thị:** Chỉ vẽ 1 cột Range Bar duy nhất cho mỗi mốc thời gian trục X.
*   **Nguồn Dữ liệu:** Sử dụng nguồn `ALL` (Tổng hợp). Cột này đại diện cho `MIN` thấp nhất và `MAX` cao nhất được gộp từ TẤT CẢ các thiết bị đo được trong ngày hôm đó.
*   **Màu sắc:** Sử dụng màu trung tính (VD: Xám nhạt hoặc màu Brand chìm) để tạo cảm giác gọn gàng, sạch sẽ.

### 3.2. View So Sánh Đa Nguồn (Comparison Mode / X-Ray)
*   **Kích hoạt:** User nhấn vào nút/toggle `"So sánh thiết bị"` trên màn hình.
*   **Hiển thị:** Cột `ALL` xám chìm xuống làm nền. Từ vị trí đó bung ra thêm các cột dải màu khác nhau (VD: Cột đỏ của Polar H10, Cột xanh của Health Connect) lồng vào nhau hoặc đứng sát nhau.
*   **Cơ Chế Focus (Trọng tâm trải nghiệm):**
    *   User chạm vào một tên thiết bị cụ thể ở phần Chú thích (Legend) - VD: Chạm vào "Polar H10".
    *   Lập tức, dải màu đỏ của Polar H10 sáng rực lên 100% Opacity.
    *   Các dải màu của thiết bị khác (và dải All) tự động mờ xuống còn 30% Opacity (Thành dạng Ghost Bar).
    *   *Tác dụng:* Giúp User/Bác sĩ nhìn xuyên thấu dữ liệu, phát hiện ngay lập tức sự "lệch pha" (Ví dụ: Polar luôn bắt được nhịp tim cao hơn Apple Health 10 nhịp).

### 3.3. Giới hạn An toàn "Chống Bụi Rậm" (Overcrowding Prevention)
Cơ chế Comparison Mode bung ra quá nhiều cột sẽ phá nát UI nếu nhét vào một khung thời gian hẹp. Hệ thống quy định bắt buộc:
*   **Được phép bật So sánh:** Ở các Tab `[ Hôm nay ]` và `[ Tuần này ]` (Số lượng cột ít, màn hình đủ sức chứa).
#### 3.3.1. Áp Dụng Toàn Cục Chế Độ So Sánh (Universal Comparison Mode)
Nhờ cơ chế hiển thị **Chồng lớp (Overlapping Ghost Bars)**, chế độ So Sánh Đa Nguồn (X-Ray) có thể được bật ở BẤT KỲ bộ lọc thời gian nào mà không lo vỡ UI hay quá tải không gian ngang (Overcrowding).

*   **1 Tháng (Nhóm theo Ngày):** Hiển thị tối đa 31 cột chồng lớp. Mật độ vừa phải, tạo hiệu ứng dải màu sống động.
*   **3 Tháng / 6 Tháng (Nhóm theo Tuần):** Hiển thị 12 - 24 cột chồng lớp. Khoảng cách giữa các tuần rộng rãi, Focus vào các thiết bị rất dễ dàng.
*   **1 Năm (Nhóm theo Tháng):** Hiển thị 12 cột chồng lớp. 
*   **Kỹ thuật Z-Index (Z-Axis Layering):** 
    *   Mobile Dev cần chú ý thứ tự render chồng lớp (Z-index). Cột `ALL` (Tổng hợp) bao giờ cũng là cột to nhất, mập nhất và nằm ở lớp dưới cùng (Background Layer).
    *   Các dải màu của từng thiết bị cụ thể (Polar, Health Connect...) sẽ được vẽ hẹp hơn một chút (để không che lấp hoàn toàn mép cột ALL) và đặt đè lên trên (Foreground Layers).
    *   Khi chạm Focus vào thiết bị nào, thiết bị đó được đẩy Z-index lên cao nhất kèm 100% Opacity.
