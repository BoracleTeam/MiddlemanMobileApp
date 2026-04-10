# BLE Flow Guide của BoracleApp

Tài liệu này mô tả luồng BLE cấp module trong BoracleApp. Phần này tập trung vào cách app scan, connect, listen, buffer, persist, và sync dữ liệu BLE. Chi tiết về registry GATT, UUID, decoder, và capability tags được tách riêng sang tài liệu GATT.

Tài liệu tham chiếu chính:
- GATT registry và decoder: [domains/ble/adapters/gatt/README.vi.md](adapters/gatt/README.vi.md)
- Entry public cho registry: [domains/ble/adapters/GattRegistry.ts](adapters/GattRegistry.ts)
- Hook điều phối runtime: [domains/ble/hooks/useBleEdgeStream.ts](hooks/useBleEdgeStream.ts)
- BLE service wrapper: [domains/ble/core/BleManagerService.ts](core/BleManagerService.ts)
- GATT adapter runtime: [domains/ble/adapters/UniversalGattAdapter.ts](adapters/UniversalGattAdapter.ts)

## 1) Mục tiêu của luồng BLE

Luồng BLE trong BoracleApp được thiết kế để:
- Quét được thiết bị BLE tương thích bằng service UUID đã map sẵn.
- Kết nối và discover đầy đủ services/characteristics trước khi đọc dữ liệu.
- Decode payload GATT thành một chuẩn nội bộ thống nhất là `BoraclePayload`.
- Giữ được dữ liệu realtime mà không làm nghẽn UI.
- Lưu bền dữ liệu vào SQLite để không mất khi app bị ngắt hoặc backend chưa nhận kịp.
- Hỗ trợ sync dữ liệu lên backend theo batch.
- Dễ mở rộng thêm service mới hoặc vendor-specific stream mà không phá cấu trúc hiện tại.

## 2) Kiến trúc tổng quan

Module BLE chia thành 4 lớp chính:

1. Core BLE runtime
   - Quản lý radio state, permission, scan, connect, disconnect, reconnect.
   - File chính: `core/BleManagerService.ts`.

2. GATT registry và adapter
   - Định nghĩa UUID, service rule, characteristic rule, decoder.
   - Compose registry cuối cùng ở `adapters/GattRegistry.ts`.
   - Adapter gắn vào device thật và phát payload đã decode ở `adapters/UniversalGattAdapter.ts`.

3. Application hook
   - Điều phối toàn bộ luồng scan/connect/listen/buffer/store.
   - File chính: `hooks/useBleEdgeStream.ts`.

4. UI consumer
   - Màn hình BLE console trong app.
   - File chính: `app/(tabs)/ble.tsx`.

## 3) Flow runtime

Luồng thực tế hiện tại gồm 4 bước.

### 3.1 Discovery

`BleManagerService.startScan()` là điểm khởi đầu của scan.

Nó làm các việc sau:
- Kiểm tra permission Bluetooth trên Android.
- Kiểm tra trạng thái radio Bluetooth có đang bật hay không.
- Quét theo danh sách service UUID đang có trong registry GATT.
- Nếu filter không hiệu quả, tự fallback sang broad scan sau một khoảng thời gian.

Ý nghĩa:
- Thiết bị quảng bá đúng GATT service sẽ được ưu tiên tìm trước.
- Thiết bị không advertise UUID rõ ràng vẫn còn cơ hội được phát hiện.
- App không bị khóa vào một device family duy nhất.

### 3.2 Connection & discovery

Khi người dùng chọn một device từ danh sách scan, `useBleEdgeStream.connectById()` sẽ:
- Dừng scan.
- Chuyển trạng thái sang `connecting`.
- Gọi `BleManagerService.connectAndDiscover()`.
- Sau khi connect thành công, gọi `discoverAllServicesAndCharacteristics()`.

Kết quả:
- Device đã sẵn sàng để adapter đọc hoặc monitor characteristic.

### 3.3 Attach & decode

Sau khi connect xong, `UniversalGattAdapter.attachToDevice()` sẽ:
- Lấy toàn bộ services từ device.
- Tìm service tương ứng trong registry.
- Tìm characteristic tương ứng trong service đó.
- Với characteristic `read`, đọc một lần rồi decode.
- Với characteristic `notify`, monitor liên tục rồi decode mỗi khi có dữ liệu mới.

Adapter này chỉ làm nhiệm vụ nối device thật với payload nội bộ.
Nó không xử lý UI, không xử lý database, và không quyết định logic sync.

### 3.4 Buffer / storage / sync

Khi adapter bắn payload ra ngoài, `useBleEdgeStream()` đẩy dữ liệu vào 3 lớp cùng lúc:

- RAM buffer
  - Giữ lại lịch sử gần nhất trong `DataBuffer`.
  - Giới hạn theo dung lượng để tránh phình bộ nhớ.

- UI queue
  - Gom payload rồi update UI theo nhịp chậm hơn để đỡ render dày.
  - Mục tiêu là giữ giao diện mượt khi dữ liệu BLE tới liên tục.

- DB batch queue
  - Gom payload để insert theo batch xuống SQLite.
  - Flush khi đủ ngưỡng hoặc theo timer.
  - Nếu insert lỗi, batch được đưa lại vào queue để thử lại.

Sau đó `SyncManager` có thể drain dữ liệu từ SQLite và gửi lên backend theo batch.

## 4) Các file quan trọng

### 4.1 `core/BleManagerService.ts`

Lớp này bao bọc `react-native-ble-plx`.

Trách nhiệm chính:
- Theo dõi state của Bluetooth radio.
- Kiểm tra permission Android.
- Start/stop scan.
- Connect và discover device.
- Theo dõi disconnect.
- Hỗ trợ auto reconnect.
- Destroy manager khi không còn dùng nữa.

### 4.2 `adapters/GattRegistry.ts`

Đây là điểm compose cuối cùng của registry GATT.

Nó làm 3 việc:
- Re-export public API từ thư mục `gatt`.
- Ghép 6 nhóm domain vào một registry duy nhất.
- Bổ sung vendor extension như Polar PMD ở tầng gateway.

File này cũng cung cấp:
- `GattRegistryByService`
- `GattDiscoveryServiceUUIDs`

### 4.3 `adapters/UniversalGattAdapter.ts`

Adapter này dùng để attach device sau khi connect.

Nó:
- Duyệt services/characteristics đã discover.
- So khớp với registry.
- Gắn listener cho notify.
- Đọc characteristic khi rule yêu cầu `read`.
- Decode base64 value thành `BoraclePayload`.
- Hủy toàn bộ subscription bằng `detachAll()` khi disconnect hoặc reconnect.

### 4.4 `hooks/useBleEdgeStream.ts`

Đây là hook quan trọng nhất của module BLE.

Nó giữ các state chính:
- `status`: `idle`, `scanning`, `connecting`, `listening`, `error`
- `sqliteState`: `loading`, `ready`, `error`
- `bleRadioState`
- `scanMode`
- `connectedDeviceId`
- `scanList`
- `payloadLog`
- `bufferSize`

Ngoài ra hook này còn triển khai:
- UI throttle 500ms.
- DB batch flush theo size hoặc theo timer.
- Auto reconnect khi mất device.
- Khởi tạo SQLite khi app vào màn hình BLE.

### 4.5 `app/(tabs)/ble.tsx`

Đây là màn hình BLE console của app.

Nó làm các việc:
- Hiển thị trạng thái scan/connect/listen.
- Hiển thị danh sách thiết bị tìm được.
- Cho phép connect/disconnect.
- Hiển thị log payload gần nhất.
- Vẽ chart realtime cho Heart Rate.
- Hiển thị capability tags để debug nhanh.

## 5) Storage và sync

### 5.1 `shared/storage/DataBuffer.ts`

Buffer RAM dùng để giữ một lượng payload gần nhất.

Tác dụng:
- Giữ lại dữ liệu gần realtime.
- Hỗ trợ các thao tác nội bộ không phụ thuộc ngay vào UI hoặc DB.
- Tránh mất hoàn toàn dữ liệu nếu UI update chậm hơn tốc độ incoming payload.

### 5.2 `shared/storage/DatabaseMigration.ts`

Đây là lớp khởi tạo SQLite.

Nó tạo:
- Database file.
- Table payloads.
- Indexes cần thiết cho query theo timestamp, device, và trạng thái sync.

### 5.3 `shared/storage/SqlitePayloadStore.ts`

Đây là lớp CRUD cho payload trong SQLite.

Nó chịu trách nhiệm:
- Validate payload trước khi insert.
- Insert theo batch.
- Drain các row chưa sync để gửi backend.
- Xóa các row đã sync thành công.
- Dọn rác dữ liệu synced cũ nếu cần.

### 5.4 `shared/storage/SyncManager.ts`

SyncManager là worker đẩy dữ liệu từ SQLite lên backend.

Luồng của nó:
- Drain một batch payload chưa sync.
- POST lên endpoint backend.
- Nếu HTTP thành công, xóa hard-delete các row tương ứng.
- Nếu thất bại, giữ lại dữ liệu trong DB để retry sau.

## 6) Quy ước payload nội bộ

Dữ liệu BLE sau khi normalize đều đi về cùng shape `BoraclePayload`.

Các field cốt lõi:
- `device_id`
- `device_name`
- `metric_type`
- `payload.value`
- `payload.secondary_values`
- `unit`
- `timestamp`

Nguyên tắc chính:
- `metric_type` là trung tâm của contract.
- `unit` phải hợp lệ theo metric.
- `secondary_values` chỉ giữ các key được cho phép.
- Key lạ sẽ bị lọc bỏ để tránh làm bẩn DB và backend.

## 7) Vai trò của GATT README

README chi tiết ở `domains/ble/adapters/gatt/README.vi.md` là tài liệu kỹ thuật chuyên sâu cho:
- UUID
- service groups
- characteristic rules
- decoder rules
- capability tags
- cách thêm service mới

README BLE này chỉ cần tham chiếu đến nó khi cần đi sâu vào registry hoặc decoder.

Nói ngắn gọn:
- README BLE: mô tả luồng và runtime.
- README GATT: mô tả registry, mapping, và decoder chi tiết.

## 8) Cách mở rộng module BLE

Khi muốn thêm một service hoặc flow mới, nên đi theo thứ tự sau:

1. Thêm UUID service/characteristic vào `adapters/gatt/shared.ts`.
2. Nếu có metric mới, mở rộng `BoracleMetricType`.
3. Nếu có unit mới, mở rộng union unit trong `BoraclePayload`.
4. Viết decoder tương ứng trong `adapters/gatt/decoders.ts`.
5. Gắn rule vào file group đúng domain.
6. Nếu là vendor-specific, có thể compose ở `adapters/GattRegistry.ts`.
7. Cập nhật capability tags nếu cần hiển thị trên UI.
8. Test với thiết bị BLE thật.

Nguyên tắc an toàn:
- Đừng decode đoán mò khi spec chưa chắc.
- Nếu frame chưa đủ rõ, nên trả raw/stub trước.
- Không đẩy logic UI vào adapter.
- Không trộn logic sync vào decoder.

## 9) Trạng thái xử lý lỗi

Một số tình huống quan trọng đã được xử lý trong code:

- Thiếu permission Bluetooth trên Android
  - Scan sẽ dừng và báo lỗi.

- Bluetooth radio chưa bật
  - App báo rõ trạng thái hiện tại.

- Device disconnect trong lúc listen
  - Hook tự detach adapter và chuyển sang reconnect.

- Notify error dạng cancelled/disconnected
  - Được xem là benign để tránh spam log.

- Insert DB lỗi
  - Batch sẽ được trả lại queue để thử lại.

- Backend sync lỗi
  - Dữ liệu vẫn nằm trong SQLite để retry sau.

## 10) Tóm tắt file map

| File | Vai trò |
| --- | --- |
| [core/BleManagerService.ts](core/BleManagerService.ts) | Wrapper BLE native, scan/connect/reconnect |
| [adapters/GattRegistry.ts](adapters/GattRegistry.ts) | Compose registry và export public API |
| [adapters/UniversalGattAdapter.ts](adapters/UniversalGattAdapter.ts) | Gắn device thật và emit payload đã decode |
| [hooks/useBleEdgeStream.ts](hooks/useBleEdgeStream.ts) | Điều phối toàn bộ runtime BLE |
| [shared/storage/DataBuffer.ts](../shared/storage/DataBuffer.ts) | Buffer RAM |
| [shared/storage/DatabaseMigration.ts](../shared/storage/DatabaseMigration.ts) | Khởi tạo SQLite schema |
| [shared/storage/SqlitePayloadStore.ts](../shared/storage/SqlitePayloadStore.ts) | Lưu payload và drain cho sync |
| [shared/storage/SyncManager.ts](../shared/storage/SyncManager.ts) | Sync payload lên backend |
| [adapters/gatt/README.vi.md](adapters/gatt/README.vi.md) | Tài liệu registry GATT chi tiết |
| [../app/(tabs)/ble.tsx](../app/(tabs)/ble.tsx) | Màn hình BLE console trong app |

## 11) Tóm tắt ngắn

Nếu tóm gọn module BLE này trong một câu:

> BoracleApp quét BLE theo registry GATT, connect và attach adapter để decode payload về BoraclePayload, rồi đẩy song song vào buffer, UI, SQLite, và sync worker.

Ba nguyên tắc cần giữ khi sửa module này:
- Registry là nguồn chuẩn.
- Decoder chỉ decode.
- Storage và sync không được làm bẩn luồng realtime.
