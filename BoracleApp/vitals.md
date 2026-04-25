BẢN ĐẶC TẢ CHI TIẾT (UI/UX & LOGIC): TAB 3 - VITALS (SINH HIỆU)
Kiến trúc tổng thể: Áp dụng mô hình Master-Detail Flow (Giao diện Mẹ - Con). Luồng dữ liệu tuân thủ nguyên tắc: Lịch sử gần (≤ 7 ngày) query từ SQLite cục bộ, Lịch sử xa (> 7 ngày) gọi REST API từ Backend.

MÀN HÌNH 1: VITALS MASTER (Danh sách tổng hợp sinh hiệu)
Tên Component dự kiến: VitalsMasterScreen
Mục tiêu: Bách khoa toàn thư chứa tất cả các chỉ số mà hệ thống Boracle hỗ trợ thu thập.

1. UI Components (Thành phần Giao diện)
Header Bar: Tiêu đề "Sinh hiệu" (Vitals) to và rõ. Không có nút quay lại (Back) vì đây là Root Tab.

Search Bar (Thanh tìm kiếm): Nằm ngay dưới Header. Cho phép user gõ "Huyết áp" để filter list bên dưới.

Danh sách Group (SectionList): Chia các chỉ số thành từng cụm Y tế chuẩn:

[ 🫀 Tim mạch & Hô hấp ]

Nhịp tim (Heart Rate) | Huyết áp (Blood Pressure) | SpO2 (Oxy trong máu)

[ 🧍 Cơ thể & Thể chất ]

Cân nặng (Weight) | Chiều cao (Height) | Nhiệt độ (Body Temp)

[ 🏃 Vận động ]

Số bước chân (Steps) | Năng lượng tiêu hao (Calories)

2. Cấu trúc của một Dòng Item (VitalListItem)
Mỗi dòng trong danh sách không chỉ có cái tên, mà phải hiện luôn dữ liệu chốt (Snapshot) để user khỏi phải bấm vào mới xem được.

Icon: Nền màu nhẹ, bo tròn. (VD: Màu đỏ cho tim, màu xanh cho SpO2).

Title: Tên chỉ số (VD: Huyết áp).

Giá trị hiển thị (Latest Value): Bốc giá trị mới nhất từ SQLite đập ra ngoài này. Nếu DB chưa có dòng nào, hiện chữ Chưa có dữ liệu màu xám.

Footer Time: Ngày giờ đo của con số trên (VD: Hôm nay, 08:30 AM).

3. Logic & State Management
Query Data: Dùng hook useFocusEffect -> Chạy câu query gom nhóm (Group by metric_type) lấy dòng có event_time lớn nhất cho mỗi loại.

OnPress: Khi user bấm vào dòng Nhịp tim, gọi hàm navigation.navigate('VitalDetail', { metricType: 'HEART_RATE', metricName: 'Nhịp tim' }).

MÀN HÌNH 2: VITALS DETAIL (Chi tiết & Biểu đồ phân tích)
Tên Component dự kiến: VitalsDetailScreen
Mục tiêu: Màn hình phân tích chuyên sâu (Analytics) và là nơi giải quyết bài toán nhập liệu thủ công (Manual Entry).

1. Phân khu 1: Bộ điều khiển Thời gian (Time Controls)
Tab View / Segmented Control: 4 nút bấm ngang: [ Ngày ] | [ Tuần ] | [ Tháng ] | [ Năm ].

Date Navigator: Nút < và > để lùi tới tuần trước/tháng trước. Ở giữa hiển thị "Tuần 12 - 18 Tháng 4".

2. Phân khu 2: Biểu đồ Trực quan (Chart Component)
Khu vực này tốn chất xám nhất. Giao diện thay đổi dựa theo loại biểu đồ (Line/Bar/Scatter).

Data Fusion Representation (Biểu diễn đa nguồn):

Vẽ đường Line Chart. Nếu có data từ nhiều nguồn, sử dụng Multi-color Dots (Chấm đa màu) trên đường thẳng.

VD: Chấm Đỏ = Polar H10, Chấm Xanh = HealthKit, Chấm Vàng = Nhập tay. Có một cái Legend (Chú thích) nhỏ ở dưới biểu đồ để user hiểu.

Tương tác (Tooltip): Bấm giữ vào 1 điểm trên biểu đồ, hiện ra pop-up nổi: 85 BPM | Lúc 14:00 | Nguồn: BLE.

Logic Data Fetching (Siêu quan trọng):

Trạng thái [Ngày] hoặc [Tuần]: Đọc thẳng từ local_metrics trong SQLite. (Vì SQLite giữ data 7 ngày).

Trạng thái [Tháng] hoặc [Năm]: Mở vòng xoay Loading -> Gọi API GET /api/v1/metrics/history?type=HEART_RATE&range=MONTH lên Spring Boot của Tác. Nhận JSON mảng data về và vẽ.

3. Phân khu 3: Thống kê trung bình (Stats Summary)
Một hàng 3 ô vuông nhỏ nằm dưới biểu đồ:

Trung bình (Avg)

Thấp nhất (Min)

Cao nhất (Max)

Logic: Tính toán (reduce) trực tiếp từ mảng data đang dùng để vẽ biểu đồ phía trên.

4. Phân khu 4: Nhật ký Dữ liệu Thô (Raw Data Log)
Dạng danh sách (FlatList) liệt kê từ trên xuống dưới tất cả các điểm data trong khoảng thời gian đang chọn.

Vuốt để Xóa (Swipe-to-delete): * Cực kỳ cần thiết cho data "Nhập tay" lỡ gõ sai.

Logic Xóa: Không dùng DELETE cứng ngay lập tức. Update biến is_deleted = 1 trong SQLite -> SyncManager sẽ gom lệnh này tạo thành một Standard Envelope loại ACTION: DELETE đẩy lên Backend để đồng bộ việc xóa rác.

5. Phân khu 5: Nút "Thêm Dữ Liệu" (Floating Action Button - FAB)
Nút tròn to, dấu + nằm ở góc dưới cùng bên phải màn hình.

Mục đích: Gọi Modal cho phép nhập tay.

MÀN HÌNH 3: MODAL NHẬP LIỆU THỦ CÔNG (Manual Entry Form)
Tên Component dự kiến: ManualEntryBottomSheet
Mục tiêu: Cho phép người dùng hoặc bác sĩ tự gõ các chỉ số (VD: Huyết áp 120/80) đo bằng máy cơ.

1. UI Components
Xuất hiện dạng Bottom Sheet (Vuốt từ dưới lên, chiếm 50% màn hình).

Tiêu đề: Thêm dữ liệu: [Tên chỉ số]

Input Field (Giá trị): Bàn phím số to rõ (Numpad). Đối với Huyết áp phải chia làm 2 ô (Tâm thu / Tâm trương).

Date & Time Picker: Mặc định lấy Date.now(). Cho phép user lùi lại (VD: Đo lúc nãy mà giờ mới rảnh nhập).

Ghi chú (Notes - Optional): Textbox nhỏ. VD: "Đo sau khi chạy bộ" (Metadata này đính kèm vào Envelope).

Nút "Lưu dữ liệu" (Save): Màu chủ đạo, to bản.

2. Luồng Logic khi bấm "Lưu dữ liệu" (Save Flow)
Luồng này ông phải quản lý thật chặt để không phá vỡ Data Pipeline hiện tại:

Validate (Kiểm tra hợp lệ): Nhịp tim gõ "999" -> Chặn lại báo lỗi cấu trúc sinh hiệu (Out of bounds).

Tạo Payload:

JSON
{
  "id": "UUIDv4",
  "metric_type": "HEART_RATE",
  "value": 85,
  "source": "MANUAL_ENTRY", // Đánh dấu rõ ràng là nhập tay
  "priority": 3, // Uy tín thấp nhất
  "event_time": "Thời gian user chọn",
  "is_synced": 0 // Để chờ SyncManager hốt
}
Lưu thẳng vào local_metrics (SQLite).

Tắt Bottom Sheet, đóng form.

Component VitalsDetailScreen bên dưới sẽ tự động re-render, biểu đồ lập tức lòi ra 1 cái chấm màu vàng (Nhập tay), danh sách Raw Data thêm 1 dòng.

Thằng SyncManager chạy ngầm phát hiện có is_synced = 0, tự động bưng cục này ném lên Spring Boot.