# BLE Flow Report của BoracleApp

Tài liệu này là bản report cập nhật cho luồng BLE của BoracleApp sau các thay đổi gần đây ở cả FE và BE. Mục tiêu không chỉ là mô tả flow cũ, mà còn ghi rõ trạng thái hiện tại của hệ thống, những gì đã sửa để FE match với BE ingest v1, và những điểm nào đã được harden để hệ thống có thể chạy thực tế ổn định hơn.

Phạm vi tài liệu:
- Luồng scan, connect, listen, buffer, persist, sync của BLE ở mobile app.
- Cách BLE payload nội bộ được map sang ingest v1 envelope để đẩy lên backend.
- Những thay đổi mới về idempotency, auth, retry/quarantine, backoff persistence, và auto sync.
- Cách kiểm thử E2E cho contract BLE ingest v1.

Tài liệu tham chiếu chính:
- GATT registry và decoder: [domains/ble/adapters/gatt/README.vi.md](adapters/gatt/README.vi.md)
- Entry public cho registry: [domains/ble/adapters/GattRegistry.ts](adapters/GattRegistry.ts)
- Hook điều phối runtime: [domains/ble/hooks/useBleEdgeStream.ts](hooks/useBleEdgeStream.ts)
- BLE service wrapper: [domains/ble/core/BleManagerService.ts](core/BleManagerService.ts)
- GATT adapter runtime: [domains/ble/adapters/UniversalGattAdapter.ts](adapters/UniversalGattAdapter.ts)
- Mapper BLE sang ingest v1: [shared/ingest/bleIngestMapper.ts](../../shared/ingest/bleIngestMapper.ts)
- Sync runtime singleton: [shared/storage/syncRuntime.ts](../../shared/storage/syncRuntime.ts)
- Sync manager: [shared/storage/SyncManager.ts](../../shared/storage/SyncManager.ts)
- E2E checklist: [E2E_INGEST_V1_CHECKLIST.md](../../E2E_INGEST_V1_CHECKLIST.md)
- FE alignment report: [BLE_INGEST_V1_FE_ALIGNMENT.md](../../BLE_INGEST_V1_FE_ALIGNMENT.md)

## 1) Executive summary

Trạng thái hiện tại của luồng BLE có thể tóm tắt như sau:

1. Luồng BLE nội bộ vẫn giữ vai trò decode và persist dữ liệu realtime dưới dạng `BoraclePayload`.
2. Khi sync, dữ liệu không còn đi theo body cũ kiểu `{ items: [...] }`, mà đã được map sang `UnifiedIngestRequest` / `UnifiedIngestEnvelopeV1` để khớp contract BE ingest v1.
3. Sync đã được harden bằng auth-aware flow, idempotency, exponential backoff, retry_count, quarantine, và persist backoff state vào SQLite.
4. Auto sync đã được chuyển sang dùng runtime singleton để tránh nhiều screen tạo nhiều worker song song.
5. UI đã bổ sung hiển thị quarantined count và backoff countdown để debug vận hành trực tiếp trên app.
6. Có bộ checklist + payload mẫu + script E2E để kiểm tra replay, oversize, over-count, timestamp invalid, và auth behavior.
7. Storage pressure giờ được chốt theo DB-size cap tính bằng MB, và policy mặc định là `drop_oldest` để ưu tiên ổn định vận hành khi app offline lâu.

Kết luận ngắn:
- Về contract: FE và BE đã match đáng kể hơn trước.
- Về runtime: flow đã có đủ các lớp chống lỗi cơ bản.
- Về xác minh thực tế: vẫn cần chạy live E2E với backend/gateway thật để chốt production readiness.

## 2) Mục tiêu của luồng BLE

Luồng BLE trong BoracleApp được thiết kế để:
- Quét được thiết bị BLE tương thích bằng service UUID đã map sẵn.
- Kết nối và discover đầy đủ services/characteristics trước khi đọc dữ liệu.
- Decode payload GATT thành một chuẩn nội bộ thống nhất là `BoraclePayload`.
- Giữ được dữ liệu realtime mà không làm nghẽn UI.
- Lưu bền dữ liệu vào SQLite để không mất khi app bị ngắt hoặc backend chưa nhận kịp.
- Sync dữ liệu lên backend theo batch, có auth, idempotency, retry, và quarantine.
- Dễ mở rộng thêm service mới hoặc vendor-specific stream mà không phá cấu trúc hiện tại.
- Có thể kiểm thử được end-to-end theo contract ingest v1.

## 3) Kiến trúc tổng quan

Module BLE chia thành 5 lớp chính:

1. Core BLE runtime
   - Quản lý radio state, permission, scan, connect, disconnect, reconnect.
   - File chính: [core/BleManagerService.ts](core/BleManagerService.ts)

2. GATT registry và adapter
   - Định nghĩa UUID, service rule, characteristic rule, decoder.
   - Compose registry cuối cùng ở [adapters/GattRegistry.ts](adapters/GattRegistry.ts)
   - Adapter gắn vào device thật và phát payload đã decode ở [adapters/UniversalGattAdapter.ts](adapters/UniversalGattAdapter.ts)

3. Application hook
   - Điều phối toàn bộ luồng scan/connect/listen/buffer/store.
   - File chính: [hooks/useBleEdgeStream.ts](hooks/useBleEdgeStream.ts)

4. Storage và sync runtime
   - Lưu payload, theo dõi retry/quarantine, persist backoff state, và drain dữ liệu lên backend.
   - File chính: [shared/storage/SqlitePayloadStore.ts](../../shared/storage/SqlitePayloadStore.ts), [shared/storage/SyncManager.ts](../../shared/storage/SyncManager.ts), [shared/storage/syncRuntime.ts](../../shared/storage/syncRuntime.ts)

5. UI consumer
   - Màn hình BLE console trong app.
   - File chính: [app/(tabs)/ble.tsx](../../app/(tabs)/ble.tsx)

## 4) Kiến trúc dữ liệu: nội bộ và outbound

Điểm quan trọng sau các thay đổi gần đây là hệ thống BLE hiện không còn chỉ có một shape dữ liệu duy nhất.

### 4.1 Shape nội bộ

Trong runtime BLE, dữ liệu vẫn đi qua chuẩn nội bộ `BoraclePayload` để:
- dễ decode từ GATT,
- dễ render realtime,
- dễ batch persist xuống SQLite,
- không phụ thuộc ngay vào contract backend.

`BoraclePayload` vẫn là lớp dữ liệu tối ưu cho flow realtime.

### 4.2 Shape outbound

Khi sync lên backend, `BoraclePayload` được map sang envelope ingest v1:
- `UnifiedIngestRequest`
- `UnifiedIngestEnvelopeV1`
- `UnifiedIngestResponse`

Tức là:
- nội bộ dùng payload nhẹ và gần với BLE,
- outbound dùng envelope chuẩn hóa để khớp BE.

Đây là thay đổi nền tảng nhất của toàn bộ flow gần đây.

## 5) Flow runtime hiện tại

Luồng thực tế hiện tại gồm 4 bước.

### 5.1 Discovery

`BleManagerService.startScan()` là điểm khởi đầu của scan.

Nó làm các việc sau:
- Kiểm tra permission Bluetooth trên Android.
- Kiểm tra trạng thái radio Bluetooth có đang bật hay không.
- Quét theo danh sách service UUID đang có trong registry GATT.
- Nếu filter không hiệu quả, tự fallback sang broad scan sau một khoảng thời gian.

Ý nghĩa vận hành:
- Thiết bị quảng bá đúng GATT service sẽ được ưu tiên tìm trước.
- Thiết bị không advertise UUID rõ ràng vẫn còn cơ hội được phát hiện.
- App không bị khóa vào một device family duy nhất.

### 5.2 Connection và discovery

Khi người dùng chọn một device từ danh sách scan, `useBleEdgeStream.connectById()` sẽ:
- Dừng scan.
- Chuyển trạng thái sang `connecting`.
- Gọi `BleManagerService.connectAndDiscover()`.
- Sau khi connect thành công, gọi `discoverAllServicesAndCharacteristics()`.

Kết quả:
- Device đã sẵn sàng để adapter đọc hoặc monitor characteristic.
- Runtime đã có đủ metadata để emit đúng `serviceUuid` và `characteristicUuid` xuống observation/outbound payload.

### 5.3 Attach và decode

Sau khi connect xong, `UniversalGattAdapter.attachToDevice()` sẽ:
- Lấy toàn bộ services từ device.
- Tìm service tương ứng trong registry.
- Tìm characteristic tương ứng trong service đó.
- Với characteristic `read`, đọc một lần rồi decode.
- Với characteristic `notify`, monitor liên tục rồi decode mỗi khi có dữ liệu mới.

Adapter này chỉ làm nhiệm vụ nối device thật với payload nội bộ.
Nó không xử lý UI, không xử lý database, và không quyết định logic sync.

### 5.4 Buffer, storage, và sync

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

Sau đó `SyncManager` drain dữ liệu từ SQLite, map sang ingest v1 envelope, và gửi lên backend theo batch.

## 6) Những thay đổi đã sửa gần đây

Đây là phần quan trọng nhất của report, vì nó phản ánh các thay đổi làm cho BLE flow hiện tại khác với bản cũ.

### 6.1 FE BLE đã map sang BE ingest v1

Trước đây sync worker còn dùng body cũ kiểu `{ items: [...] }`. Hiện tại flow đã được chỉnh để đi qua mapper ingest v1.

Tác động của thay đổi này:
- FE không còn gửi payload “raw batch” trực tiếp lên BE.
- Mỗi batch được đóng gói thành envelope có `schemaVersion`, `envelopeId`, `idempotencyKey`, `source`, `syncContext`, và `observations`.
- Observation-level metadata được chuẩn hóa hơn, giúp BE xử lý stable hơn.

Tham chiếu:
- [BLE_INGEST_V1_FE_ALIGNMENT.md](../../BLE_INGEST_V1_FE_ALIGNMENT.md)
- [shared/ingest/bleIngestMapper.ts](../../shared/ingest/bleIngestMapper.ts)

### 6.2 Sync worker đã dùng auth-aware flow

Sync không còn là một `fetch` tĩnh không có bối cảnh nữa.

Hiện tại hướng triển khai là:
- dùng runtime chung cho endpoint,
- dùng env để cấu hình endpoint và interval,
- đi theo flow có auth header / refresh token logic của app.

Tác động thực tế:
- giảm nguy cơ sync lỗi vì thiếu token,
- giảm duplication giữa các màn hình,
- dễ đổi endpoint theo môi trường.

Tham chiếu:
- [shared/storage/syncRuntime.ts](../../shared/storage/syncRuntime.ts)
- [.env.example](../../.env.example)

### 6.3 Idempotency đã được làm chặt hơn

Hệ thống hiện có idempotency key cho batch sync.

Mục tiêu:
- tránh duplicate khi retry,
- tránh double submit khi app restart,
- giúp BE xử lý replay có kiểm soát.

Điểm đáng chú ý:
- idempotency key không chỉ là header; nó phải khớp với body envelope.
- batch retry phải giữ được tính ổn định theo cùng một logical batch.

### 6.4 Retry và quarantine đã được đưa vào storage layer

Đây là thay đổi lớn để flow BLE không bị kẹt ở trạng thái “retry vô hạn”.

Hiện tại SQLite store đã có thêm:
- `retry_count`
- `quarantined_at`
- `quarantine_reason`

Ý nghĩa:
- row lỗi sẽ không bị retry mãi như trước,
- row fail nhiều lần có thể được cách ly,
- app vẫn giữ dấu vết để debug và xử lý sau.

Tham chiếu:
- [shared/storage/DatabaseSchema.ts](../../shared/storage/DatabaseSchema.ts)
- [shared/storage/DatabaseMigration.ts](../../shared/storage/DatabaseMigration.ts)
- [shared/storage/SqlitePayloadStore.ts](../../shared/storage/SqlitePayloadStore.ts)

### 6.5 Backoff state được persist qua SQLite

Backoff hiện không còn là trạng thái “bay hơi” chỉ nằm trong RAM.

Hệ thống lưu và khôi phục:
- `consecutiveFailures`
- `nextAllowedSyncAt`
- `lastBackoffMs`

Mục tiêu:
- app restart không reset cooldown,
- giảm spam request khi backend đang lỗi,
- giữ nhịp retry có kiểm soát giữa các phiên ứng dụng.

Tham chiếu:
- [shared/storage/SqlitePayloadStore.ts](../../shared/storage/SqlitePayloadStore.ts)
- [shared/storage/SyncManager.ts](../../shared/storage/SyncManager.ts)

### 6.6 Auto sync đã chuyển sang singleton runtime

Trước đây dễ phát sinh nhiều luồng sync nếu nhiều màn hình cùng mount worker.

Hiện tại auto sync đã được gom vào runtime singleton để:
- chỉ có một worker chính điều phối sync,
- tránh overlap giữa screen-level sync trigger,
- giữ state backoff/quarantine nhất quán.

Tham chiếu:
- [shared/storage/syncRuntime.ts](../../shared/storage/syncRuntime.ts)
- [app/(tabs)/_layout.tsx](../../app/(tabs)/_layout.tsx)

### 6.7 UI đã hiển thị trạng thái vận hành thật

UI debug không còn chỉ hiển thị pending count.

Hiện tại đã có:
- quarantined count,
- backoff active/idle,
- retry countdown,
- pending queue visibility.

Điều này giúp việc kiểm tra BLE flow ở app dễ hơn nhiều khi chạy thật.

Tham chiếu:
- [app/(tabs)/profile.tsx](../../app/(tabs)/profile.tsx)
- [app/profile-actions/sync-preferences.tsx](../../app/profile-actions/sync-preferences.tsx)

### 6.8 Có bộ E2E checklist và payload mẫu

Đây là phần chứng minh flow đã được nghĩ theo hướng kiểm thử chứ không chỉ code path.

Đã có:
- checklist vận hành,
- payload mẫu hợp lệ và invalid,
- script E2E để replay/smoke test contract.

Tham chiếu:
- [E2E_INGEST_V1_CHECKLIST.md](../../E2E_INGEST_V1_CHECKLIST.md)
- [scripts/e2e-ingest-v1-checklist.mjs](../../scripts/e2e-ingest-v1-checklist.mjs)

### 6.9 Storage pressure đã chuyển sang cap theo MB

Đây là thay đổi mới nhất trong luồng BLE và cũng là điểm cần ghi rõ trong report vì nó ảnh hưởng trực tiếp tới hành vi khi app bị offline lâu.

Trước đây, queue bị giới hạn theo số lượng row chưa sync. Cách đó đơn giản, nhưng không phản ánh đúng áp lực thật lên SQLite vì kích thước mỗi payload có thể rất khác nhau.

Hiện tại hệ thống chuyển sang:
- cap theo dung lượng DB thực tế, tính bằng MB;
- policy mặc định là `drop_oldest`;
- nếu cần điều tra dữ liệu, có thể đổi sang `quarantine_oldest` qua env.

Ý nghĩa vận hành:
- cap theo MB bám sát disk pressure hơn cap theo row count;
- `drop_oldest` giúp giải phóng dung lượng ngay, tránh DB phình quá mức;
- dữ liệu mới hơn được ưu tiên giữ lại cho lần sync kế tiếp;
- runtime vẫn giữ được phản hồi tốt khi có burst BLE kéo dài.

Tham chiếu:
- [shared/storage/SqlitePayloadStore.ts](../../shared/storage/SqlitePayloadStore.ts)
- [.env.example](../../.env.example)

## 7) Các file quan trọng

### 7.1 `core/BleManagerService.ts`

Lớp này bao bọc `react-native-ble-plx`.

Trách nhiệm chính:
- Theo dõi state của Bluetooth radio.
- Kiểm tra permission Android.
- Start/stop scan.
- Connect và discover device.
- Theo dõi disconnect.
- Hỗ trợ auto reconnect.
- Destroy manager khi không còn dùng nữa.

### 7.2 `adapters/GattRegistry.ts`

Đây là điểm compose cuối cùng của registry GATT.

Nó làm 3 việc:
- Re-export public API từ thư mục `gatt`.
- Ghép các nhóm domain vào một registry duy nhất.
- Bổ sung vendor extension như Polar PMD ở tầng gateway.

File này cũng cung cấp:
- `GattRegistryByService`
- `GattDiscoveryServiceUUIDs`

### 7.3 `adapters/UniversalGattAdapter.ts`

Adapter này dùng để attach device sau khi connect.

Nó:
- Duyệt services/characteristics đã discover.
- So khớp với registry.
- Gắn listener cho notify.
- Đọc characteristic khi rule yêu cầu `read`.
- Decode base64 value thành `BoraclePayload`.
- Hủy toàn bộ subscription bằng `detachAll()` khi disconnect hoặc reconnect.

### 7.4 `hooks/useBleEdgeStream.ts`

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
- Gắn runtime sync mới để tránh tạo worker chồng nhau.

### 7.5 `app/(tabs)/ble.tsx`

Đây là màn hình BLE console của app.

Nó làm các việc:
- Hiển thị trạng thái scan/connect/listen.
- Hiển thị danh sách thiết bị tìm được.
- Cho phép connect/disconnect.
- Hiển thị log payload gần nhất.
- Vẽ chart realtime cho Heart Rate.
- Hiển thị capability tags để debug nhanh.

## 8) Storage và sync

### 8.1 `shared/storage/DataBuffer.ts`

Buffer RAM dùng để giữ một lượng payload gần nhất.

Tác dụng:
- Giữ lại dữ liệu gần realtime.
- Hỗ trợ các thao tác nội bộ không phụ thuộc ngay vào UI hoặc DB.
- Tránh mất hoàn toàn dữ liệu nếu UI update chậm hơn tốc độ incoming payload.

### 8.2 `shared/storage/DatabaseMigration.ts`

Đây là lớp khởi tạo SQLite.

Nó tạo:
- Database file.
- Table payloads.
- Table runtime state cho sync backoff.
- Indexes cần thiết cho query theo timestamp, device, và trạng thái sync.

### 8.3 `shared/storage/SqlitePayloadStore.ts`

Đây là lớp CRUD cho payload trong SQLite.

Nó chịu trách nhiệm:
- Validate payload trước khi insert.
- Insert theo batch.
- Drain các row chưa sync để gửi backend.
- Xóa các row đã sync thành công.
- Đánh dấu row fail, increment retry_count, và quarantine khi cần.
- Persist / load / clear backoff state.
- Enforce DB-size cap theo MB và áp policy storage pressure tương ứng.

### 8.4 `shared/storage/SyncManager.ts`

SyncManager là worker đẩy dữ liệu từ SQLite lên backend.

Luồng của nó hiện tại:
- Drain một batch payload chưa sync.
- Map batch đó sang ingest v1 envelope.
- POST lên endpoint backend có auth và idempotency.
- Nếu HTTP thành công, xóa hard-delete các row tương ứng.
- Nếu backend trả PARTIAL hoặc REJECTED, giữ lại hoặc chuyển row sang retry/quarantine tùy chính sách.
- Nếu gặp lỗi mạng hoặc lỗi hệ thống, áp backoff và ghi backoff state xuống SQLite.

### 8.5 `shared/storage/syncRuntime.ts`

File này đóng vai trò runtime singleton cho sync.

Mục tiêu:
- chỉ tạo một store / one shared manager dùng chung cho app,
- tránh các màn hình tạo sync instance riêng,
- gom cấu hình endpoint và interval từ env vào cùng một nơi.

## 9) Contract outbound sang backend

### 9.1 Envelope-level contract

Khi sync, hệ thống tạo envelope chuẩn v1 có các trường cốt lõi như:
- `schemaVersion`
- `envelopeId`
- `idempotencyKey`
- `source`
- `sourceVersion`
- `userId`
- `device`
- `syncContext`
- `observations`
- `sentAt`

Ý nghĩa vận hành:
- BE có thể kiểm tra version rõ ràng,
- replay có thể được nhận diện bằng idempotency,
- sync context đủ để trace lỗi theo app/platform/version.

### 9.2 Observation-level contract

Mỗi `BoraclePayload` được map thành một observation.

Observation thường chứa:
- `observationId`
- `metricKey`
- `valueType`
- `value`
- `unit`
- `capturedAt`
- `source`
- `valueSource`
- `measurementMethod`
- `dataQuality`
- `secondaryValues`
- `vendorMetricKey`
- `sensorType`
- `serviceUuid`
- `characteristicUuid`

Điểm quan trọng là metadata BLE không còn bị mất trên đường đi:
- service UUID,
- characteristic UUID,
- vendor discriminator,
- sensor type.

### 9.3 Ý nghĩa cho BE processing

BE có thể dùng các metadata này để:
- parse đúng metric hơn,
- giảm ambiguity khi cùng một value xuất hiện từ nhiều service,
- trace raw BLE source tốt hơn,
- xử lý partial/rejected granular hơn.

### 10) Xử lý lỗi, trạng thái xấu, và áp lực storage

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

- Backend trả PARTIAL hoặc REJECTED
  - Row fail có thể tăng retry_count và vào quarantine theo policy.

- Backoff đang active
  - Sync worker không spam request; UI hiển thị thời gian chờ còn lại.

- DB vượt ngưỡng max-size
  - Row cũ nhất sẽ bị xử lý theo policy hiện tại.
  - Mặc định là `drop_oldest` để giải phóng dung lượng ngay.
  - Nếu cấu hình `quarantine_oldest`, hệ thống sẽ giữ dấu vết để điều tra thay vì xóa hẳn.

## 11) Quy tắc retry và quarantine

Đây là phần mới so với tài liệu cũ và cũng là phần rất quan trọng về vận hành.

### 11.1 Retry_count

`retry_count` được dùng để theo dõi số lần một row payload đã thất bại trong pipeline sync.

Ý nghĩa:
- phân biệt lỗi tạm thời và lỗi lặp lại,
- tạo điều kiện cho quarantine,
- giúp UI/debug biết row nào đang “lụi dần” vì retry.

### 11.2 Quarantine

Khi row vượt ngưỡng retry hoặc bị backend reject theo policy, row có thể bị quarantine.

Một row quarantined:
- không còn nằm trong queue sync bình thường,
- vẫn được giữ lại trong DB để truy vết,
- không làm nghẽn pipeline retry vô hạn.

### 11.3 Backoff

SyncManager áp dụng exponential backoff có jitter.

Tác dụng:
- tránh dội request khi mạng lỗi hoặc backend tạm thời không ổn định,
- giảm load không cần thiết,
- làm retry “lịch sự” hơn với backend.

### 11.4 Persisted backoff state

Nếu app bị tắt rồi mở lại, backoff state vẫn được khôi phục từ SQLite.

Điều này tránh trường hợp:
- app restart làm reset retry interval,
- backend bị spam ngay sau khi mở app lại,
- người dùng tưởng sync đang “ổn” trong khi thực tế hệ thống vừa vào cooldown.

### 11.5 Storage pressure policy

Khi SQLite vượt quá giới hạn dung lượng cấu hình, store sẽ chọn một trong hai cách xử lý:

- `drop_oldest`
  - Xóa các row chưa sync cũ nhất.
  - Đây là policy mặc định hiện tại.
  - Phù hợp khi ưu tiên ổn định app, tránh DB phình, và giữ dữ liệu mới nhất.

- `quarantine_oldest`
  - Không xóa hẳn row, mà chuyển row sang trạng thái quarantine.
  - Phù hợp khi cần trace / hậu kiểm nhiều hơn.
  - Đổi lại, nó không giải phóng dung lượng mạnh bằng `drop_oldest`.

Trong cấu hình hiện tại của luồng BLE, lựa chọn khuyến nghị là `drop_oldest`.

## 12) Quy ước payload nội bộ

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
- `metric_type` là trung tâm của contract nội bộ.
- `unit` phải hợp lệ theo metric.
- `secondary_values` chỉ giữ các key được cho phép.
- Key lạ sẽ bị lọc bỏ để tránh làm bẩn DB và backend.

Tuy nhiên, ở đầu ra sync v1, `BoraclePayload` không còn là shape cuối cùng. Nó là input cho mapper sang envelope chuẩn hóa.

## 13) Vai trò của GATT README

README chi tiết ở [domains/ble/adapters/gatt/README.vi.md](adapters/gatt/README.vi.md) là tài liệu kỹ thuật chuyên sâu cho:
- UUID
- service groups
- characteristic rules
- decoder rules
- capability tags
- cách thêm service mới

README BLE này chỉ cần tham chiếu đến nó khi cần đi sâu vào registry hoặc decoder.

Nói ngắn gọn:
- README BLE: mô tả luồng, runtime, storage, sync, và trạng thái vận hành.
- README GATT: mô tả registry, mapping, và decoder chi tiết.

## 14) Cách mở rộng module BLE

Khi muốn thêm một service hoặc flow mới, nên đi theo thứ tự sau:

1. Thêm UUID service/characteristic vào [adapters/gatt/shared.ts](adapters/gatt/shared.ts).
2. Nếu có metric mới, mở rộng `BoracleMetricType`.
3. Nếu có unit mới, mở rộng union unit trong `BoraclePayload`.
4. Viết decoder tương ứng trong [adapters/gatt/decoders.ts](adapters/gatt/decoders.ts).
5. Gắn rule vào file group đúng domain.
6. Nếu là vendor-specific, có thể compose ở [adapters/GattRegistry.ts](adapters/GattRegistry.ts).
7. Cập nhật capability tags nếu cần hiển thị trên UI.
8. Test với thiết bị BLE thật.

Nguyên tắc an toàn:
- Đừng decode đoán mò khi spec chưa chắc.
- Nếu frame chưa đủ rõ, nên trả raw/stub trước.
- Không đẩy logic UI vào adapter.
- Không trộn logic sync vào decoder.
- Không để storage/sync làm nghẽn realtime path.

## 15) Report kiểm thử hiện tại

Để biết flow BLE hiện tại có thực sự work hay chưa, không nên chỉ nhìn code path. Cần nhìn các lớp kiểm thử đang có.

### 15.1 Checklist E2E

Đã có checklist E2E cho ingest v1:
- [E2E_INGEST_V1_CHECKLIST.md](../../E2E_INGEST_V1_CHECKLIST.md)

Checklist này cover các case chính:
- ACCEPTED baseline,
- replay cùng idempotency key,
- batch quá lớn,
- request quá kích thước,
- timestamp không hợp lệ,
- token refresh simulation.

### 15.2 Payload mẫu

Đã có payload mẫu để test:
- valid BLE envelope,
- invalid future timestamp envelope.

### 15.3 Ý nghĩa thực chiến

Các asset này cho phép xác minh:
- FE đã map đúng contract chưa,
- BE có nhận đúng envelope chưa,
- replay có được xử lý ổn không,
- các guard rail như 413/422/400 có còn hoạt động không,
- token refresh có không làm đứt sync flow không.

## 16) Trạng thái hiện tại: đã work tới đâu

### 16.1 Đã ổn ở mức code path

- BLE runtime vẫn scan/connect/decode/persist như thiết kế.
- Sync path đã được chuyển sang ingest v1.
- Retry/quarantine/backoff đã có state và persistence.
- Auto sync đã có singleton runtime.
- UI đã phản ánh được trạng thái vận hành quan trọng.
- Storage pressure đã có cap theo MB và policy mặc định `drop_oldest`.

### 16.2 Vẫn cần xác minh live

Những thứ sau vẫn cần test trên môi trường thật để chốt:
- backend/gateway đang deploy đúng phiên bản ingest v1,
- access token và refresh token flow trên device thật,
- limit 413/422/partial semantics thực tế của backend hiện tại,
- BLE device thật có emit đủ metadata như kỳ vọng.
- Hành vi storage pressure trên máy thật khi offline lâu và DB vượt ngưỡng MB.

Nói ngắn gọn:
- flow đã “match về thiết kế và code path”,
- nhưng để nói “đã work thật 100%” thì vẫn cần live E2E.

## 17) Tóm tắt file map

| File | Vai trò |
| --- | --- |
| [core/BleManagerService.ts](core/BleManagerService.ts) | Wrapper BLE native, scan/connect/reconnect |
| [adapters/GattRegistry.ts](adapters/GattRegistry.ts) | Compose registry và export public API |
| [adapters/UniversalGattAdapter.ts](adapters/UniversalGattAdapter.ts) | Gắn device thật và emit payload đã decode |
| [hooks/useBleEdgeStream.ts](hooks/useBleEdgeStream.ts) | Điều phối toàn bộ runtime BLE |
| [shared/ingest/bleIngestMapper.ts](../../shared/ingest/bleIngestMapper.ts) | Map BLE payload sang ingest v1 envelope |
| [shared/storage/DataBuffer.ts](../../shared/storage/DataBuffer.ts) | Buffer RAM |
| [shared/storage/DatabaseMigration.ts](../../shared/storage/DatabaseMigration.ts) | Khởi tạo SQLite schema |
| [shared/storage/SqlitePayloadStore.ts](../../shared/storage/SqlitePayloadStore.ts) | Lưu payload, retry, quarantine, backoff state |
| [shared/storage/SyncManager.ts](../../shared/storage/SyncManager.ts) | Sync payload lên backend ingest v1 |
| [shared/storage/syncRuntime.ts](../../shared/storage/syncRuntime.ts) | Singleton runtime cho sync |
| [adapters/gatt/README.vi.md](adapters/gatt/README.vi.md) | Tài liệu registry GATT chi tiết |
| [../app/(tabs)/ble.tsx](../app/(tabs)/ble.tsx) | Màn hình BLE console trong app |

## 18) Tóm tắt ngắn

Nếu tóm gọn module BLE này trong một câu:

> BoracleApp quét BLE theo registry GATT, connect và attach adapter để decode payload về BoraclePayload, rồi map batch đó sang ingest v1 envelope để sync lên backend qua một runtime singleton có auth, idempotency, retry, quarantine, và backoff persist.

Ba nguyên tắc cần giữ khi sửa module này:
- Registry là nguồn chuẩn.
- Decoder chỉ decode.
- Storage và sync không được làm bẩn luồng realtime.
