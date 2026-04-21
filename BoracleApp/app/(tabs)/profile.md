Tab 4: Profile & Settings (Hồ sơ & Cài đặt), Tab này chính là "Bảng điều khiển trung tâm" (Control Center) của toàn bộ luồng dữ liệu.

Để tui rã chi tiết Tab này ra thành 4 Phân khu (Sections), đi kèm UI/UX và logic code bên dưới để ông làm một phát ăn ngay:

👤 PHÂN KHU 1: USER HEADER (Hồ sơ cơ bản)
Khu vực này nằm trên cùng, chiếm khoảng 20% màn hình. Mục tiêu là để cá nhân hóa và cung cấp dữ liệu nền (Baseline data) cho Backend.

UI Element: * Hình Avatar tròn (Lấy từ Google Login/Apple Login mà ông định làm).

Tên người dùng to rõ (VD: Nguyễn Quang Sáng).

Dòng chữ nhỏ mô tả trạng thái (VD: "Đã đồng bộ 5 phút trước").

Grid Thông số sinh lý tĩnh (Static Vitals): 3 ô vuông nhỏ nằm ngang:

Tuổi / Giới tính: (Rất quan trọng để Backend tính toán nhịp tim tối đa Max HR = 220 - tuổi).

Chiều cao (cm) & Cân nặng (kg): Bấm vào có pop-up (Modal) để sửa.

BMI: App tự động tính và hiển thị (Cân nặng / Chiều cao^2).

Logic Code: Các thông số này lưu ở AsyncStorage hoặc Context/Redux và luôn được kẹp vào Metadata của cái Boracle Standard Payload mỗi khi gửi data lên.

⚙️ PHÂN KHU 2: SYNC & SYSTEM CONFIG (Cài đặt Đồng bộ)
Đây là trái tim của việc kiểm soát luồng SyncManager. Giao diện có thể dùng các thẻ list (List.Item trong React Native Paper).

1. Chế độ đồng bộ (Sync Mode):

Dạng Radio Button hoặc Dropdown.

Tùy chọn: [Tự động ngầm (Khuyên dùng)] / [Chỉ đồng bộ khi mở Wifi] / [Thủ công].

Logic: Gắn với biến cấu hình của bộ Worker chạy ngầm.

2. Tần suất lấy mẫu (Background Fetch Interval):

Thanh trượt (Slider) hoặc Dropdown: 15 phút, 30 phút, 1 giờ.

Lưu ý: Phải có dòng text nhỏ nhắc nhở: "Tần suất cao sẽ gây tốn pin thiết bị".

3. Quản lý Bộ nhớ đệm (Local Storage):

Hiển thị: "Dữ liệu chưa đồng bộ: 45 bản ghi (1.2 MB)".

Nút bấm: [Đẩy dữ liệu ngay - Force Sync]. Bấm vào hiện vòng xoay loading.

🛡️ PHÂN KHU 3: PERMISSIONS & PRIVACY (Quyền & Bảo mật)
Vì app y tế đòi hỏi rất nhiều quyền Hệ điều hành, ông phải có một chỗ để user kiểm tra xem họ có lỡ tay tắt quyền nào đi không. Hệ thống sẽ chết nếu thiếu quyền.

Danh sách Trạng thái Quyền (Permission Checkers): Hiển thị danh sách kèm Icon [🟢 Bật] / [🔴 Tắt]:

Sóng Bluetooth (BLE Core).

Vị trí (Location - Bắt buộc để quét BLE trên Android).

Apple HealthKit (iOS) / Google Health Connect (Android).

Thông báo (Push Notifications).

Logic: Bấm vào mục nào đang 🔴 Tắt, app sẽ tự động mở màn hình Setting của điện thoại (dùng Linking.openSettings() trong React Native) để ép user bật lại.

Xuất Dữ Liệu (Export Data):

Nút bấm: [Xuất báo cáo PDF/CSV]. Tính năng này để "khè" hội đồng, chứng minh app có tính ứng dụng cao cho bệnh nhân đưa bác sĩ xem.

Tài khoản liên kết: Hiển thị nút "Hủy liên kết tài khoản Google/Apple" (Phục vụ cho các task ông đang tính làm).

Nút Đăng xuất (Logout): Đỏ, bự, nằm dưới cùng khu này. (Lưu ý: Bấm đăng xuất phải gọi hàm wipe sạch SQLite cục bộ để chống rò rỉ dữ liệu).

🛠️ PHÂN KHU 4: DEVELOPER MODE (Vũ khí bảo vệ đồ án)
TUYỆT ĐỐI QUAN TRỌNG: Phân khu này mặc định bị ẨN. Ông làm một cái text nhỏ ghi Phiên bản: v1.0.0 ở tuốt dưới cùng. Ông code logic: Nhấp liên tục 5 lần vào dòng chữ đó thì Phân khu 4 mới hiện ra.

1. Màn hình Live Console (Log thời gian thực):

Bấm vào mở ra một màn hình đen chữ xanh lá. Nó sẽ console.log thẳng mọi hoạt động nền của app lên màn hình.

Công dụng: Lúc thầy hỏi "App em có thực sự chạy ngầm không hay em lừa thầy?", ông bật cái này lên, thầy thấy các dòng [SyncManager] Batching 50 records... [HTTP] 200 OK chạy liên tục là 10 điểm không cần trình bày thêm.

2. Nút "Nuke Database" (Hủy diệt Local DB):

Xóa sạch không tì vết file SQLite trên máy. Cực kỳ tiện khi ông test code bị lỗi data rác, bấm 1 phát làm lại từ đầu không cần gỡ app cài lại.

3. Trạm Bơm Data Giả (Mock Data Injector):

Bấm 1 nút [Bơm 100 dòng Nhịp tim]. Hệ thống tự động đẻ ra 100 JSON nhịp tim ảo nhét vào SQLite.

Công dụng: Để test luồng đồng bộ đẩy lên Spring Boot xem API có chịu tải nổi không, test phân trang biểu đồ, và để xử lý cái vụ Demo khi "không có đủ máy vật lý" mà tụi mình đã bàn.

4. Ép Lỗi (Force Error):

Nút [Giả lập rớt mạng]. Bấm vào, app sẽ khóa luồng API lại (ném throw Error). Dùng để test tính năng "Exponential Backoff" (gọi lại khi lỗi) của SyncManager.