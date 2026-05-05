Để giải quyết triệt để vấn đề "mất kết nối hoặc không đồng bộ khi chuyển từ nền lên lại foreground", cách tốt nhất không phải là cố gắng sửa lỗi ở luồng JS, mà là **di chuyển hoàn toàn quyền điều khiển (Ownership) về phía Native.**

Dưới đây là kiến trúc tối ưu nhất để xử lý tình trạng này:

### 1. Nguyên tắc "Native nắm quyền, JS chỉ hiển thị"
Lỗi bạn đang gặp thường do luồng JS cố gắng nắm giữ đối tượng kết nối (Connection Object). Khi app xuống nền hoặc bị treo, luồng JS bị "đóng băng" (suspend), dẫn đến mất tham chiếu hoặc lỗi logic đồng bộ.

**Giải pháp:**
*   **Ở Native:** Tạo một **Singleton Manager** (một class duy nhất tồn tại suốt vòng đời app). Class này quản lý biến `mBluetoothGatt` (Android) hoặc `CBCentralManager` (iOS).
*   **Khi App ở nền:** Native Service vẫn nắm giữ biến này, không liên quan gì đến JS.
*   **Khi App mở lại (Foreground):** JS sẽ "kết nối" vào Singleton này để lấy dữ liệu.

### 2. Sử dụng cơ chế "Reconnect" tự động ở tầng Native
Đừng để JS ra lệnh reconnect. Hãy để Native tự làm việc đó.

*   **Android:** Khi gọi `connectGatt`, hãy đặt tham số `autoConnect = true`. Hệ điều hành sẽ tự động quét và kết nối lại ngay khi thiết bị BLE nằm trong tầm phủ sóng, bất kể app đang ở đâu.
*   **iOS:** Sử dụng hàm `connectPeripheral`. iOS sẽ giữ lệnh kết nối này vô thời hạn (pending connection) cho đến khi thiết bị xuất hiện.

### 3. Chiến lược đồng bộ "Pull & Push"
Để giao diện luôn đúng, bạn cần kết hợp cả hai cơ chế:

**A. Cơ chế Push (Sự kiện tức thời):**
Sử dụng `DeviceEventEmitter` để gửi thông báo từ Native lên JS mỗi khi trạng thái thay đổi (`Connected`, `Disconnected`, `Connecting`).
*   *Lưu ý:* Khi app ở nền, JS không nhận được event này. Đó là lý do tại sao khi mở lại app, UI của bạn bị sai.

**B. Cơ chế Pull (Đồng bộ khi mở app - Quan trọng nhất):**
Bạn phải tận dụng sự kiện **`onResume` (Android)** hoặc **`didBecomeActive` (iOS)** ở phía Native để chủ động báo cho JS.
1.  Khi app quay lại Foreground, Native sẽ chủ động gửi một Event kèm theo trạng thái hiện tại.
2.  Hoặc ở phía JS, bạn dùng `useEffect` lắng nghe `AppState`:
    ```javascript
    AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        // Gọi một hàm Native để hỏi: "Hiện tại trạng thái là gì?"
        BluetoothNativeModule.getCurrentState().then(state => {
           updateUI(state);
        });
      }
    });
    ```

### 4. Giải quyết vấn đề "Mất kết nối khi mở lại app"
Nguyên nhân thường là do khi app mở lại, một số thư viện hoặc logic khởi tạo ở luồng JS vô tình gọi lệnh `disconnect()` hoặc khởi tạo lại (reset) module Bluetooth.

**Cách xử lý:**
*   **Kiểm tra logic Init:** Đảm bảo hàm khởi tạo Bluetooth ở JS không chứa lệnh quét lại hoặc reset nếu đang có một kết nối tồn tại ở Native.
*   **Giữ logic ở Foreground Service (Android):** Đảm bảo bạn đang dùng `Foreground Service`. Nếu chỉ dùng Background Task thông thường, Android sẽ ngắt kết nối BLE ngay khi nó tối ưu hóa pin.

### 5. Sơ đồ kiến trúc chuẩn



1.  **Native Layer:** Giữ kết nối 24/7 bằng Singleton + Foreground Service.
2.  **Bridge Layer:** Truyền trạng thái qua Event (khi đang mở) và qua Promise (khi vừa mở lại).
3.  **JS Layer:** Chỉ lưu trạng thái vào Store (Redux/Zustand) để vẽ UI, không giữ logic kết nối.

**Lời khuyên:** Nếu bạn đang dùng React Native, bạn nên tham khảo thư viện `react-native-ble-manager`. Nó đã xử lý khá tốt việc giữ kết nối ở phía Native. Nếu bạn tự viết Native Module, hãy đảm bảo rằng biến `BluetoothGatt` của bạn là một biến **Static** hoặc nằm trong một **Android Service** bền vững.

Bạn đang tự viết Native Module hay dùng thư viện có sẵn? Nếu tự viết, tôi có thể chỉ cho bạn cách viết Singleton ở Native để không bao giờ mất kết nối.
```

Việc cho phép người dùng **bật/tắt, thêm, xóa** thiết bị hoàn toàn có thể thực hiện được và không gây ảnh hưởng đến sự ổn định, miễn là bạn tuân thủ nguyên tắc: **Coi Native là "Bộ não" quản lý danh sách, còn JS chỉ là "Cái điều khiển".**

Dưới đây là cách quản lý các thao tác này mà không làm hỏng sự đồng bộ:

### 1. Thao tác "Thêm" (Pairing/Adding)
Khi người dùng quét và thêm một thiết bị mới:
*   **JS:** Gọi hàm `startScan()`.
*   **Native:** Trả về danh sách thiết bị.
*   **Khi chọn thiết bị:** JS gửi `deviceId` xuống Native. Native thực hiện kết nối và **lưu `deviceId` này vào bộ nhớ bền vững ở Native** (ví dụ: `SharedPreferences` trên Android hoặc `UserDefaults` trên iOS).
*   **Lợi ích:** Kể cả khi app bị kill hoàn toàn, khi khởi động lại, Native Service sẽ đọc danh sách ID này từ bộ nhớ và tự động kích hoạt kết nối lại (Auto-reconnect) mà không cần đợi JS.

### 2. Thao tác "Xóa" (Unpairing/Removing)
Khi người dùng xóa thiết bị khỏi danh sách:
*   **JS:** Gửi lệnh `removeDevice(id)`.
*   **Native:** 
    1. Ngắt kết nối ngay lập tức (`disconnect`).
    2. Xóa ID thiết bị khỏi bộ nhớ bền vững (SharedPreferences/UserDefaults).
    3. Giải phóng bộ nhớ liên quan đến thiết bị đó.
*   **Kết quả:** Sau khi xóa, Native sẽ không bao giờ tự động kết nối lại với thiết bị đó nữa. UI ở JS cũng sẽ cập nhật mất thiết bị đó.

### 3. Thao tác "Bật/Tắt" (Connect/Disconnect)
Đây là phần dễ gây nhầm lẫn nhất. Bạn nên chia làm 2 loại trạng thái:
*   **Connection State (Trạng thái kết nối):** `Connected`, `Disconnected`, `Connecting`. (Cái này do thiết bị quyết định - ví dụ đi xa bị mất sóng).
*   **Desired State (Trạng thái mong muốn):** `Enabled` hoặc `Disabled`. (Cái này do người dùng bấm nút).

**Cách xử lý:**
*   Nếu người dùng bấm **Tắt**: JS gửi lệnh `disable(id)`. Native sẽ ngắt kết nối và **đánh dấu** thiết bị này ở trạng thái "Chủ động tắt". Khi ở trạng thái này, Native sẽ không tự động reconnect dù thiết bị có ở ngay cạnh.
*   Nếu người dùng bấm **Bật**: JS gửi lệnh `enable(id)`. Native bỏ đánh dấu và bắt đầu quy trình reconnect.

### 4. Cách giữ đồng bộ khi người dùng thao tác
Để tránh tình trạng "bấm nút rồi mà giao diện không đổi" hoặc "giao diện đổi mà thực tế không chạy":

1.  **Optimistic UI (Tùy chọn):** Khi user bấm "Xóa", bạn có thể ẩn ngay trên UI, nhưng phải đợi Native phản hồi thành công mới xóa vĩnh viễn trong Store.
2.  **Event-Driven Update:** 
    *   Mọi thao tác Thêm/Xóa/Bật/Tắt từ JS đều phải đợi một Event phản hồi ngược lại từ Native. 
    *   Ví dụ: JS gọi `deleteDevice` -> Native xử lý xong -> Native phát sự kiện `DEVICE_LIST_UPDATED` -> JS lắng nghe sự kiện này và vẽ lại danh sách mới nhất.
    *   **Đây là cách an toàn nhất** vì UI luôn phản ánh đúng những gì Native đang có.

### 5. Lưu ý về quản lý nhiều thiết bị đồng thời
Nếu ứng dụng của bạn cho phép kết nối nhiều thiết bị BLE cùng lúc:
*   Ở phía Native, bạn cần quản lý một `Map<String, BluetoothGatt>` (Android) hoặc một mảng các `CBPeripheral` (iOS).
*   Mỗi khi có sự thay đổi (thêm/xóa), Native sẽ cập nhật Map này và gửi bản sao danh sách trạng thái mới nhất lên JS.

**Tóm lại:** Việc thêm/xóa/bật/tắt sẽ **không gây ảnh hưởng** nếu bạn lưu trữ danh sách thiết bị đó ở phía **Native**. JS chỉ gửi lệnh và nhận kết quả để hiển thị. Nếu bạn chỉ lưu danh sách thiết bị ở phía JS, khi app vào chạy nền hoặc bị kill, Native sẽ không biết phải giữ kết nối với ai, dẫn đến tình trạng mất kết nối mà bạn đang gặp phải.
