# Boracle Middleman Mobile App (BPMA)

Ứng dụng trung gian thu thập dữ liệu sức khỏe từ người dùng cuối, sau đó đồng bộ dữ liệu thô theo lô (batch) lên Boracle Platform để backend xử lý.

## 1) Vai trò sản phẩm

**Boracle Middleman Mobile App (BPMA)** là điểm thu thập dữ liệu trung tâm giữa thiết bị/nguồn dữ liệu của người dùng và Boracle Platform.

Vai trò chính:
- Thu dữ liệu sinh học/sức khỏe từ nhiều nguồn khác nhau trên mobile.
- Chuẩn hóa dữ liệu về một payload thống nhất.
- Đệm dữ liệu cục bộ để tránh mất dữ liệu khi mạng không ổn định.
- Đồng bộ theo batch lên backend để xử lý và lưu trữ tập trung.

## 2) Phương thức thu thập dữ liệu

BPMA thu dữ liệu theo 2 cơ chế chính:

1. API/SDK tích hợp hệ điều hành
    - Android: Google Health Connect.
    - iOS: Apple HealthKit.

2. Kết nối trực tiếp với thiết bị
    - BLE (Bluetooth Low Energy) cho các thiết bị không có API chung.
    - Ví dụ: dây đeo ngực đo nhịp tim, cảm biến thể thao, thiết bị y tế chuyên dụng.

Sau khi thu thập, dữ liệu được lưu tạm cục bộ và đồng bộ lên Boracle Platform theo batch.

## 3) Mục tiêu kỹ thuật

- Thu được dữ liệu từ BLE + HealthKit + Health Connect trên cùng một app.
- Tách rõ pipeline ingest realtime và pipeline sync backend.
- Giảm mất mát dữ liệu khi thiết bị mất kết nối hoặc mạng yếu.
- Dễ mở rộng thêm service/metric mới mà không phá kiến trúc cũ.

## 4) Kiến trúc kỹ thuật (Tech Stack)

Framework và runtime:
- Expo SDK 54
- React Native 0.81
- React 19
- Expo Router (file-based routing)
- TypeScript

Data ingestion:
- `react-native-ble-plx` cho BLE.
- `@kingstinct/react-native-healthkit` cho Apple HealthKit.
- Health Connect hook phía Android đã có scaffold, đang ở trạng thái placeholder.

Data persistence và sync:
- `expo-sqlite` để lưu cục bộ.
- `SqlitePayloadStore` để batch insert/drain.
- `SyncManager` để đẩy batch payload lên backend.

Build và phân phối:
- Expo prebuild + native iOS/Android projects.
- EAS config (`eas.json`) cho development/preview/production.

## 5) Kiến trúc module trong repo

Các module chính:
- `domains/ble`
   - Quản lý scan/connect/listen BLE, decode payload, buffer, và persist.
- `domains/healthkit`
   - Đọc dữ liệu HealthKit (iOS) qua polling.
- `domains/healthconnect`
   - Scaffold cho Android Health Connect.
- `shared/storage`
   - DataBuffer, SQLite schema/migration/store, SyncManager.
- `app/(tabs)`
   - Màn hình BLE, Health, và các tab UI.

Tài liệu tham chiếu:
- BLE flow chi tiết: `domains/ble/README.vi.md`
- GATT registry/decoder chi tiết: `domains/ble/adapters/gatt/README.vi.md`

## 6. Luồng dữ liệu end-to-end

```mermaid
flowchart LR
   A[BLE Devices] --> D[BPMA Ingestion Layer]
   B[Apple HealthKit] --> D
   C[Google Health Connect] --> D

   D --> E[Normalize to BoraclePayload]
   E --> F[In-memory Buffer]
   E --> G[SQLite Local Store]
   G --> H[SyncManager Batch Upload]
   H --> I[Boracle Platform Backend]
```

### 6.1 BLE flow (đang hoạt động)

BLE hiện là pipeline đầy đủ nhất trong app:
- Scan theo service UUID từ GATT registry.
- Fallback broad scan nếu thiết bị không advertise đúng UUID.
- Connect + discover services/characteristics.
- Attach adapter để `read`/`notify` characteristic theo mapping rule.
- Decode về `BoraclePayload`.
- Đưa payload vào buffer RAM + UI queue + SQLite batch queue.
- Hỗ trợ auto reconnect khi disconnect.

Chi tiết xem: `domains/ble/README.vi.md`.



## 7. Trạng thái hiện tại của hệ thống

Đang sẵn sàng:
- BLE ingest pipeline end-to-end.
- Local buffering và local SQLite persistence.
- Batch sync worker lên backend (có class `SyncManager`).
- HealthKit read flow trên iOS.

- Chuẩn hóa hợp nhất payload cho dữ liệu API-based (HealthKit/Health Connect) vào cùng pipeline sync nếu cần.

## 8) Cấu trúc project nhanh

```text
BoracleApp/
   app/
      (tabs)/
         ble.tsx
         health.tsx
   domains/
      ble/
         core/
         adapters/
         hooks/
      healthkit/
         hooks/
      healthconnect/
         hooks/
   shared/
      contracts/
      storage/
   ios/
   android/ 
```

## 9) Yêu cầu môi trường

Khuyến nghị:
- Node.js LTS 20+
- npm 10+
- Xcode mới (cho iOS)
- Android Studio mới (cho Android)
- JDK 17 (cho Android build)

Kiểm tra nhanh:

```bash
node -v
npm -v
java -version
```

## 10) Cài đặt và chạy nhanh

1. Cài dependency

```bash
npm install
```

2. Tạo file môi trường local

```bash
cp .env.example .env
```

Chỉnh `EXPO_PUBLIC_API_BASE_URL` về đúng backend của bạn trước khi chạy app.

Neu ban muon dong bo avatar profile len backend bang URL public, cau hinh them:

```bash
EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME=<your-cloud-name>
EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET=<unsigned-upload-preset>
```

3. Chạy Metro

```bash
npx expo start
```

4. Chạy native

```bash
# iOS
npx expo run:ios

# Android
npx expo run:android
```

Lưu ý: vì app dùng native modules (BLE, HealthKit), nên dev flow chuẩn là Development Build (`expo run:*` + `expo start --dev-client`).

## 11) iOS Development Options

### Option 1: EAS Build (Recommended - FREE, No Mac Required)

**Không cần Mac hay tài khoản $99!** Expo EAS Build cho phép build iOS từ cloud.

```bash
# Install EAS CLI
npm install -g eas-cli

# Login
eas login

# Build
eas build --platform ios --profile development
```

**Ưu điểm:**
- ✅ Không cần Mac
- ✅ Không cần $99/year
- ✅ Build không expire (như signed app thật)
- ✅ Share với team qua Enterprise/internal distribution

Xem: [docs/IOS_NATIVE_MODULES.md](docs/IOS_NATIVE_MODULES.md) → Section "iOS Development Options"

### Option 2: Local Mac + Free Apple ID

- Build local trên Mac
- Build expire sau **7 ngày** (cần rebuild)
- TestFlight không hoạt động

### Option 3: Paid Apple Developer ($99/year)

- Đầy đủ tính năng
- Không expire
- TestFlight, Push Notifications

**Recommendation:** Dùng **EAS Build** cho development, upgrade khi release.

### 11.1 Required Native Modules

| Module | Purpose | Status |
|--------|---------|--------|
| `SyncSchedulerModule` | Background sync SQLite → server (BGTaskScheduler) | ⚠️ TODO |
| `NativeBleService` | BLE foreground service + reconnect | ⚠️ TODO |
| `HealthKit` | Health data reading | ✅ Đã có `@kingstinct/react-native-healthkit` |

### 11.3 Free Apple ID Limitations

Với **free Apple ID** (không có $99/year):

| Feature | Free Apple ID | Paid $99 |
|---------|--------------|----------|
| Local Build | ✅ Có (expire 7 ngày) | ✅ Không expire |
| EAS Build | ✅ Có (không expire) | ✅ Không expire |
| TestFlight | ❌ Không | ✅ Có |
| Push Notifications | ⚠️ Khó setup | ✅ Dễ dàng |
| App Store | ❌ Không | ✅ Có |

**Giải pháp:** Dùng **EAS Build** - hoạt động với free Expo account, build không expire.

### 11.4 Quick Start (for iOS team)

1. Read: `docs/IOS_NATIVE_MODULES.md`
2. Create: `ios/LocalPods/<ModuleName>/` directories
3. Implement Swift code following the templates in the doc
4. Register in `AppDelegate.mm`
5. Add required Info.plist entries

### 11.5 iOS Local Development (Device)

Phần này giữ nguyên cho mục tiêu chạy thật trên iPhone/iPad.

### 11.6 Prerequisites

- Xcode installed with iOS SDK
- Apple ID (free or paid)
- Physical iOS device (iPhone/iPad)
- USB cable to connect device to Mac

### 11.7 Setup steps

1. Install dependencies

```bash
npm install
```

2. Generate native iOS project

```bash
npx expo prebuild --platform ios --clean
```

3. Configure signing on device (first time only)

- Open Xcode workspace:

```bash
open ios/BoracleApp.xcworkspace
```

- Navigate to **BoracleApp target** -> **Signing & Capabilities**:
   - Enable **Automatically manage signing**
   - Select your **Personal Team**
   - If needed, change Bundle Identifier to unique value for your account

- On iOS device:
   - **Settings** -> **General** -> **VPN & Device Management**
   - Trust developer profile
   - Enable Developer Mode if prompted

4. Build and run on device

```bash
npx expo run:ios --device
```

5. Start Metro for dev client

```bash
npx expo start --dev-client --lan
```

## 10) Firebase Phone Auth

Tính năng `app/profile-actions/change-phone.tsx` dùng **Firebase Phone Auth (native)** qua `@react-native-firebase/auth`.

- **Yêu cầu bắt buộc trong workspace khi build** (2 file này đang bị ignore trong `.gitignore`):
  - `BoracleApp/GoogleService-Info.plist` (iOS)
  - `BoracleApp/google-services.json` (Android)
- **Yêu cầu trên Firebase Console**:
  - Bật **Authentication → Sign-in method → Phone**
  - **iOS**: cấu hình **APNs** (upload APNs key/cert) để Phone Auth hoạt động ổn định trên máy thật
  - **Android**: thêm **SHA-1/SHA-256** của keystore/app signing vào project Firebase, và cấu hình các tuỳ chọn integrity/attestation theo yêu cầu của Firebase
- **Lưu ý dev**:
  - Expo Go / simulator thường không chạy được SMS OTP với RNFirebase; hãy test bằng **development build (dev client) trên máy thật** (`expo run:ios --device` hoặc EAS development build).

### 11.8 iOS troubleshooting

Invalid code signature:
- Trust developer profile on device.
- Enable Developer Mode.
- Rebuild:

```bash
npx expo prebuild --platform ios --clean
npx expo run:ios --device
```

No profiles found:
- Check Automatic signing is enabled.
- Check Team selected correctly.

App no longer available:
- Free Apple ID build may expire after 7 days.
- Rebuild and reinstall.

Metro connection issue:
- Keep Mac and iPhone on same Wi-Fi.
- Prefer `--lan` for local reliability.

Disk space issue:

```bash
rm -rf ~/Library/Developer/Xcode/DerivedData
```

## 12) Android Local Development

### 12.1 Prerequisites

- Android Studio installed
- Android SDK + Platform Tools
- Android Emulator (optional)
- At least one physical Android device for BLE validation (recommended)

### 12.2 First-time setup

1. Install dependencies

```bash
npm install
```

2. Generate native Android project (nếu chưa có thư mục `android/`)

```bash
npx expo prebuild --platform android
```

3. Start emulator or connect physical device with USB debugging enabled.

4. Build and install app

```bash
npx expo run:android
```

5. Start Metro for dev client

```bash
npx expo start --dev-client --lan
```

**Disk Space Issue During Build**
- Clear Xcode build cache:
  ```bash
  rm -rf ~/Library/Developer/Xcode/DerivedData
  ```
- Free up at least 5GB before rebuilding

## Get a fresh project

When you're ready, run:

```bash
npm run start       # expo start
npm run ios         # expo run:ios
npm run android     # expo run:android
npm run web         # expo start --web
npm run lint        # expo lint
npm run reset-project
```

## 16) EAS build profiles

`eas.json` có 3 profile:
- `development`: development client, distribution internal
- `preview`: internal distribution
- `production`: auto increment version

Ví dụ build:

```bash
eas build --platform ios --profile development
eas build --platform android --profile development
```

## 17) Hướng mở rộng đề xuất

1. Hoàn thiện `useHealthConnectStream()` để ingest thật trên Android.
2. Gom HealthKit/Health Connect payload về cùng contract với BLE nếu backend cần schema thống nhất.
3. Bật SyncManager theo lifecycle app để tự động upload batch định kỳ.
4. Bổ sung monitoring và retry policy chi tiết cho sync layer.

## 18) License nội bộ

Tài liệu này phục vụ team phát triển Boracle BPMA.
