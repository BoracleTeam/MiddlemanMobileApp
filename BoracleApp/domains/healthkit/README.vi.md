# HealthKit Flow Report của BoracleApp

Tài liệu này là bản report chi tiết cho luồng tích hợp Apple HealthKit của BoracleApp, được viết sau đợt tái cấu trúc (refactoring) để đồng bộ hoàn toàn với kiến trúc **BLE Ingest V1** và hỗ trợ **Phase 4: Background Delivery**.

Phạm vi tài liệu:
- Luồng cấp quyền, lắng nghe sự thay đổi dữ liệu, và chuyển đổi payload.
- Giải pháp Headless JS cho Background Delivery.
- Cách thiết kế các layer Architecture giống với khuôn mẫu của BLE.
- Cách các metric được chuẩn hoá sang `BoraclePayload` trước khi sync.

## 1. Executive Summary

Trạng thái hiện tại của luồng Apple HealthKit:
1. **Kiến trúc đồng nhất**: Dữ liệu từ HealthKit giờ đây được đưa qua một Adapter chuyên dụng, xuất ra chuẩn Data Buffer dùng chung toàn hệ thống thay vì đứng riêng một cõi rời rạc.
2. **Background Delivery**: Đã hook thành công vào event của hệ điều hành. App vẫn có thể tự động bừng tỉnh trong background để chớp lấy data mới của người dùng (từ Apple Watch/Phone đẩy vào) và đưa xuống SQLite cục bộ trong im lặng.
3. **Phân tách trách nhiệm**: Hook giao diện (Presentation Layer) và phần xử lý quyền, worker background được chẻ thành các Service tách biệt, dễ bảo trì, dễ thay thế, không memory leak.

## 2. Mục tiêu kỹ thuật
- Đồng nhất `HealthKitQuantitySample` thành `BoraclePayload`.
- Lợi dụng được logic batching & SyncManager có sẵn từ luồng BLE.
- Chạy ngầm 100%, không phụ thuộc vào trạng thái mở hay tắt app của người dùng.
- Hiển thị UI sang trọng minh bạch quá trình thu thập.

---

## 3. Kiến trúc Cấu Thành (The 4 Layers)

HealthKit được chia thành 4 lớp chuyên biệt sau:

### 3.1. Core Service Layer (`core/HealthKitManagerService.ts`)
- Đống vai trò trung gian nói chuyện với OS API thông qua thư viện `@kingstinct/react-native-healthkit`.
- **Nhiệm vụ chính**: 
  - Xin các quyền Authorization đối với các Type (Nhịp tim, Bước chân, HRV, SpO2, v..v).
  - Khởi tạo Background Delivery bằng cách gọi API OS (`enableBackgroundDelivery`). OS từ đó sẽ biết: "Khi nào record sức khoẻ thay đổi, hãy trigger mở BoracleApp trong tíc tắc ngầm".

### 3.2. Headless Background Layer (`core/HealthKitBackgroundTask.ts`)
- Script này được **initialize ngay trong thẻ root index của App** (tại `app/_layout.tsx`).
- Ý nghĩa chiến lược: Khi OS bừng tỉnh app lên chạy ngầm, React Native khởi động JS context nhưng **không render màn hình UI**. Lúc này, các component UI chưa tồn tại, nhưng file `_layout.tsx` đã chạy. Từ đó, Background Task vẫn bắt được event `subscribeToChanges` một cách mượt mà.
- **Dòng chảy**: Event wake up $\to$ Bắt `getMostRecentQuantitySample` $\to$ Chạy qua `UniversalHealthKitAdapter` $\to$ Ghi một batch vào Disk (`SqlitePayloadStore`).

### 3.3. Translation / Normalization Layer (`adapters/UniversalHealthKitAdapter.ts`)
- Giống như `UniversalGattAdapter` ở BLE, bộ adapter này đứng giữa "Nguồn dữ liệu thô" và "Kho data chuẩn Boracle".
- **Tuyệt đối không side-effect**: Nhận input là class `HealthKitQuantitySample` của Apple $\to$ nhả ra Object thuần JSON tuân theo schema `BoraclePayload`. 
- Cắt gọt metadata về Sensor Type, Vendor Metric Key, và chuẩn hóa Timestamp cho đồng nhất kiến trúc.

### 3.4. Edge Stream Hook Layer (`hooks/useHealthKitEdgeStream.ts`)
- Hook này phục vụ chủ yếu cho UI (Presentation). 
- Đã loại bỏ logic polling timer 10s cồng kềnh. Thay vào đó, hook hiện đại bắt thẳng event `useEffect` focus để lấy data, tự động đẩy Data từ HealthKit API thông qua Adapter xuống UI theo kiểu Fetch on-demand.
- Quản lý các biến state báo hiệu sự kết nối và đồng bộ như `latestByType`, `authorizationStatus`, `isSyncing`, `lastSyncOk`.

---

## 4. Chi tiết luồng Dữ Liệu (The Data Flow)

Dữ liệu đi từ phần cứng tới Database trải qua các bước chớp nhoáng sau:

1. Thiết bị người dùng (Apple Watch, Third-party Health Apps) sinh dữ liệu và ghi vào kho Health của iOS.
2. iOS nhận thấy Boracle có đăng ký `<ObserverQuery / Background Delivery>`.
3. iOS đánh thức Boracle lên dưới nền máy (Background Thread).
4. `HealthKitBackgroundTask` trong ứng dụng Boracle nhận Broadcast.
5. App chớp lấy sample mới nhất. Map qua Universal Adapter thành cấu trúc chuẩn:
   ```json
   {
      "device_id": "healthkit:apple_watch",
      "device_name": "Apple HealthKit",
      "metric_type": "HEART_RATE",
      "payload": {
          "value": 85,
          "secondary_values": {
             "vendor_metric_key": "HKQuantityTypeIdentifierHeartRate"
          }
      },
      "unit": "bpm",
      "timestamp": 1713000500000
   }
   ```
6. Bắn gói dữ liệu này vào queue của `SqlitePayloadStore.ts`. Background Thread kết thúc nhiệm vụ và tắt dần luồng xử lý.
7. Song song đó, ở life-cycle khác của UI hoặc Worker, cái xe tải `SyncManager` đọc DB $\to$ đóng Envelope chuẩn Ingest V1 $\to$ đẩy lên Backend HTTP API.

---

## 5. Danh Sách Các Định Dạng Hiện Được Hỗ Trợ
Bộ đọc HealthKit Background đang ưu tiên quét vòng các tham số sức khoẻ gồm:
- **HEART_RATE**: Nhịp tim (BPM)
- **HRV_SDNN**: Độ biến thiên nhịp tim (ms)
- **STEPS**: Số bước chân (count)
- **ACTIVE_ENERGY**: Mức Kcal tiêu diệt (kcal)
- **DISTANCE**: Quãng đường (m)
- **FLIGHTS_CLIMBED**: Số tầng leo (count)
- **RESPIRATORY_RATE**: Nhịp hô hấp (br/min)
- **OXYGEN_SATURATION**: Nồng độ SpO2 (%)

Việc mở rộng thêm tham số sức khoẻ rất dễ dàng tiến hành tại ba file: cập nhật Type Identifier tại thư viện khai báo đầu `HealthKitManagerService.ts`, mapping nội dung `UniversalHealthKitAdapter.ts`, và cuối cùng register Type Identifier đó vào `HealthKitBackgroundTask.ts`.

---

## 6. Hướng dẫn Setup và Debug Background Delivery trên thực tế

1. Ở môi trường local, hãy build lại project bằng lệnh `npx expo prebuild --platform ios --clean` để các cấu hình Permission trong Info.plist của dự án Expo được update triệt để cho `@kingstinct/react-native-healthkit`.
2. Khởi chạy app Boracle trên môi trường máy thật iOS (Dùng `npx expo run:ios --device`). Tính năng HealthKit **hoàn toàn báo lỗi** trên thiết bị Android, bị hạn chế cứng ở Simulator, hoặc văng màn hình trên ExpoGo.
3. Khi app bật lên trên iPhone của bạn, chọn Tab "HealthKit" nằm ở cạnh dưới TabBar.
4. Bấm "Cấp quyền" để kích hoạt cửa sổ Health Access gốc của hệ điều hành. "Turn All On" để tiếp tục.
5. Kiểm tra badge UI báo xanh lá `Background Delivery: Online`. Nếu báo như vậy tức thiết lập Hook listener nền đã xong.
6. **Kiểm thử chạy ngầm (Sức mạnh của Phase 4)**: Cố tình vuốt lên trong đa nhiệm (App Switcher) để Kill/Tắt hẳn app Boracle.
7. Mở ứng dụng "**Chăm sóc Sức khoẻ (Health)**" có sẵn của Apple trên góc màn hình chính iPhone. Vào phần Vitals (Sinh tồn) $\to$ Heart Rate (Nhịp Tim) $\to$ Chọn Add Data (Thêm dữ liệu thủ công) ở góc phải trên cùng $\dots$ Điền một con số không tưởng như **175 BPM**, bấm Lưu.
8. Yên tĩnh chờ khoảng 3-4 giây.
9. Khi bạn khởi động app Boracle lên lại, lưới trạng thái dashboard sẽ trình diễn ngay con số 175 BPM ở thẻ Nhịp tim mà chúng ta vừa add. Không cần phải bấm nút đồng bộ, mọi thứ đã diễn ra ở Background Mode!
