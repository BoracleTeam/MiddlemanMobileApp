# Kiến Trúc GATT Registry (BoracleApp)

Tài liệu này mô tả chi tiết kiến trúc, quy ước code, và danh mục GATT Services đang dùng trong BoracleApp.

Mục tiêu chính:
- Chuẩn hóa mapping GATT theo 6 nhóm domain.
- Tách rõ trách nhiệm giữa constants/types, decoders, và service rules.
- Dễ mở rộng khi thêm dịch vụ BLE mới.
- Giữ ổn định import public cho toàn bộ app thông qua domains/ble/adapters/GattRegistry.ts.

## 1) Cấu trúc thư mục

Thư mục hiện tại:

- shared.ts
  - Nguồn chuẩn cho UUID, type payload, helper dùng chung.
- decoders.ts
  - Toàn bộ hàm decode dữ liệu từ characteristic.
- 01-system-security.ts
  - Nhóm 1: Hệ thống, Bảo mật, Quản lý thiết bị.
- 02-basic-vitals-body-metrics.ts
  - Nhóm 2: Sinh hiệu cơ bản và phân tích cơ thể.
- 03-clinical-drug-delivery.ts
  - Nhóm 3: Y tế lâm sàng, mãn tính, phân phối thuốc.
- 04-sports-fitness-machines.ts
  - Nhóm 4: Thể thao chuyên nghiệp và máy tập gym.
- 05-profiles-alerts.ts
  - Nhóm 5: Hồ sơ cá nhân và cảnh báo y tế.
- 06-logging-telemedicine.ts
  - Nhóm 6: Logging dài hạn và truyền tải Telemedicine.
- index.ts
  - Barrel export cho toàn module gatt.
- README.md
  - Tài liệu hướng dẫn này.

## 2) Barrel Pattern 

Barrel pattern là cách gom export vào một file trung tâm để các module khác import từ một điểm duy nhất.

Trong BoracleApp:
- gatt/index.ts là barrel của thư mục gatt.
- domains/ble/adapters/GattRegistry.ts import từ ./gatt thay vì import sâu từng file.

Lợi ích:
- Import path gọn, dễ đọc.
- Đổi cấu trúc nội bộ (rename/move file) ít ảnh hưởng phía consumer.
- Nhìn nhanh public API của module ở một chỗ.

## 3) Vai trò từng lớp

### 3.1 shared.ts

Chứa:
- UUID constants cho service và characteristic.
- Type chính:
  - BoracleMetricType
  - BoraclePayload
  - DecoderContext
  - CharacteristicRule
  - ServiceRule
- Helper chính:
  - normalizeUuid
  - makePayload
  - decodeUint8
  - decodeUtf8
  - decodeRawHex
  - makeRawStubPayload

Quy tắc:
- Thêm service/characteristic mới: khai báo UUID ở đây trước.
- Thêm metric mới: cập nhật BoracleMetricType.
- Thêm đơn vị mới: cập nhật union unit trong BoraclePayload.

### 3.2 decoders.ts

Chứa:
- Decoder factories:
  - createRawStubDecoder
  - createStringStubDecoder
- Decoder cụ thể theo service/characteristic.

Quy tắc:
- Không nhúng service routing vào file này.
- Output luôn normalize về BoraclePayload.
- Dịch vụ lâm sàng hoặc vendor-specific chưa đủ spec: ưu tiên raw stub an toàn.

### 3.3 01..06 group files

Chứa:
- ServiceRule[] theo đúng 1 domain group.
- Mapping serviceUUID -> characteristics -> mode -> decode function.

Quy tắc:
- File group chỉ khai báo routing, không viết parser nặng.
- Decoder tái sử dụng từ decoders.ts.

### 3.4 Discovery strategy

Luồng scan hiện tại không chỉ nhắm Heart Rate.

Quy tắc discovery:
- Dùng toàn bộ service UUID đã map trong registry để scan filter trước.
- Nếu thiết bị không quảng bá service UUID rõ ràng, app tự fallback sang broad scan.
- Sau khi connect, app vẫn discover toàn bộ services/characteristics rồi map qua UniversalGattAdapter.

Ý nghĩa thực tế:
- Thiết bị có Heart Rate chỉ là một trường hợp phổ biến, không phải giới hạn của hệ thống.
- Bất kỳ peripheral nào quảng bá một service trong registry đều có cơ hội được phát hiện.
- Device không advertise UUID vẫn có cơ hội được tìm thấy nhờ broad fallback.

## 4) Danh mục GATT Services chi tiết theo 6 nhóm

Ghi chú trạng thái:
- implemented: đã có decode thực tế một phần hoặc đầy đủ.
- conservative-stub: đã map đủ luồng, giữ raw/stub để tránh decode sai spec y tế.
- mapping-only: mới ánh xạ service/characteristic cho discovery/routing.

### 4.1 Nhóm 1: Hệ thống, Bảo mật, Quản lý thiết bị

| Service UUID | Tên dịch vụ | Chỉ số chính | Chức năng cốt lõi | Trạng thái |
| --- | --- | --- | --- | --- |
| 0x180A | Device Information | Manufacturer, Model, Firmware | Định danh phần cứng, hỗ trợ kiểm tra OTA | implemented |
| 0x180F | Battery Service | Battery % | Theo dõi pin, cảnh báo nguồn yếu | implemented |
| 0x181E | Bond Management | Authentication/Bond feature | Quản lý pairing an toàn | conservative-stub |
| 0x1843 | Central Address Resolution | Address resolution/privacy | Hỗ trợ bảo mật địa chỉ BLE | mapping-only |

### 4.2 Nhóm 2: Sinh hiệu cơ bản và phân tích cơ thể

| Service UUID | Tên dịch vụ | Chỉ số chính | Chức năng cốt lõi | Trạng thái |
| --- | --- | --- | --- | --- |
| 0x180D | Heart Rate | BPM, RR-Interval | Nhịp tim realtime, nền tảng HRV | implemented |
| 0x1809 | Health Thermometer | Nhiệt độ C/F | Spot-check nhiệt độ cơ thể | implemented |
| 0x1822 | Pulse Oximeter | SpO2, pulse-related fields | Theo dõi bão hòa oxy máu | conservative-stub |
| 0x1827 | Respiration Rate | br/min | Đánh giá nhịp hô hấp | conservative-stub |
| 0x181D | Weight Scale | kg/lbs | Theo dõi cân nặng | implemented |
| 0x181B | Body Composition | % mỡ, % nước, cơ | Phân tích thành phần cơ thể | conservative-stub |

### 4.3 Nhóm 3: Y tế lâm sàng, mãn tính, phân phối thuốc

| Service UUID | Tên dịch vụ | Chỉ số chính | Chức năng cốt lõi | Trạng thái |
| --- | --- | --- | --- | --- |
| 0x1810 | Blood Pressure | Tâm thu, tâm trương, MAP | Theo dõi huyết áp lâm sàng | conservative-stub |
| 0x1808 | Blood Glucose | mg/dL, mmol/L | Đường huyết đo máu ngón tay | conservative-stub |
| 0x183A | Continuous Glucose Monitoring | Glucose realtime, trend | Theo dõi đường huyết liên tục | conservative-stub |
| 0x183B | Insulin Delivery | Bolus, basal | Telemetry bơm insulin | conservative-stub |
| 0x183F | Medication Delivery | Liều, thời điểm | Telemetry phân phối thuốc | conservative-stub |

### 4.4 Nhóm 4: Thể thao chuyên nghiệp và máy tập gym

| Service UUID | Tên dịch vụ | Chỉ số chính | Chức năng cốt lõi | Trạng thái |
| --- | --- | --- | --- | --- |
| 0x1814 | Running Speed & Cadence | Tốc độ, cadence chạy | Đánh giá form chạy | conservative-stub |
| 0x1816 | Cycling Speed & Cadence | RPM/cadence | Cảm biến xe đạp ngoài trời | conservative-stub |
| 0x1818 | Cycling Power | Watts, torque/vector | Đo công suất đạp thực tế | implemented + stub fields |
| 0x1819 | Location & Navigation | Lat/Long, altitude | Định vị và điều hướng | conservative-stub |
| 0x1826 | Fitness Machine | Speed, incline, calories | Kết nối treadmill/bike/rower | conservative-stub |
| 0x1828 | Indoor Cycling Speed & Cadence | Indoor cadence metrics | Phân tích đạp xe trong nhà | conservative-stub |

### 4.5 Nhóm 5: Hồ sơ cá nhân và cảnh báo y tế

| Service UUID | Tên dịch vụ | Chỉ số chính | Chức năng cốt lõi | Trạng thái |
| --- | --- | --- | --- | --- |
| 0x181C | User Data | Tuổi, giới tính, chiều cao, profile fields | Hồ sơ người dùng trên thiết bị | conservative-stub |
| 0x1811 | Alert Notification | Alert status, category | Cảnh báo y tế theo sự kiện | conservative-stub |
| 0x181F | User Data Advertising | Advertising profile data | Broadcast hồ sơ có kiểm soát | conservative-stub |

Lưu ý:
- Trong chuẩn BLE chung, mã 0x181F thường gặp ở context khác.
- Ở Boracle mapping hiện tại, 0x181F đang dùng cho User Data Advertising theo yêu cầu domain.

### 4.6 Nhóm 6: Logging dài hạn và Telemedicine

| Service UUID | Tên dịch vụ | Chỉ số chính | Chức năng cốt lõi | Trạng thái |
| --- | --- | --- | --- | --- |
| 0x1823 | Temperature Logger | Logged temperature records | Lưu chuỗi nhiệt độ dài hạn | conservative-stub |
| 0x1840 | Generic Health Sensor | Sample array, bundled observations | Gói dữ liệu đa cảm biến | conservative-stub |
| 0x1824 | HTTP Proxy | Header/body chunks, transfer status | Truyền dữ liệu y tế lớn qua BLE | conservative-stub |
| 0x1829 | HTTP Proxy Legacy | Legacy transfer frames | Tương thích ngược thiết bị cũ | conservative-stub |

## 5) Mapping file theo nhóm domain

| Nhóm | File |
| --- | --- |
| Group 01 | 01-system-security.ts |
| Group 02 | 02-basic-vitals-body-metrics.ts |
| Group 03 | 03-clinical-drug-delivery.ts |
| Group 04 | 04-sports-fitness-machines.ts |
| Group 05 | 05-profiles-alerts.ts |
| Group 06 | 06-logging-telemedicine.ts |

Gateway compose cuối cùng nằm ở domains/ble/adapters/GattRegistry.ts.

## 6) Chuẩn comment style đồng nhất

Tất cả file group dùng chung format:

1. Header file:
   - Group NN
   - Purpose
2. Mỗi service trong mảng có 1 comment mô tả:
   - Tên service
   - UUID
   - Vai trò ngắn
3. Không nhồi logic parser vào file group.
4. Mọi note decode đặc thù để trong decoders.ts.

Ví dụ format comment:
- Group 04: Sports and Fitness Machines.
- Cycling Power Service (0x1818): power, vector, and control channels.

## 7) Quy trình thêm service mới

1. Khai báo service/characteristic UUID trong shared.ts.
2. Nếu phát sinh metric mới, cập nhật BoracleMetricType.
3. Nếu phát sinh đơn vị mới, cập nhật union unit của BoraclePayload.
4. Viết decoder tương ứng trong decoders.ts.
5. Gắn rule vào file group đúng domain.
6. Nếu là vendor extension, cân nhắc compose ở gateway.
7. Chạy kiểm tra:
   - npx tsc --noEmit
   - test runtime với thiết bị BLE thật.

## 8) Capability tags

Capability tags là lớp hiển thị và phân loại ở mức service, được map trực tiếp từ toàn bộ registry GATT hiện tại.

Mục đích:
- Cho biết thiết bị đang mang capability gì, không chỉ device family chung chung.
- Bao phủ đầy đủ 6 nhóm GATT đã setup + Polar vendor stream.
- Dùng cho UI scan list, legend catalog, và debug khi inspect peripheral.

Quy tắc:
- Một tag tương ứng một service chính đã map.
- Device có nhiều advertised service UUID thì sẽ nhận nhiều tag.
- Nếu device không advertise service UUID nào phù hợp, capability tag sẽ rỗng.

Các nhóm capability:
- System / Security
- Basic Vitals / Body Metrics
- Clinical / Drug Delivery
- Sports / Fitness Machines
- Profiles / Alerts
- Logging / Telemedicine
- Vendor / Polar

