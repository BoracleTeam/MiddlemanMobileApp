# iOS Native Modules Specification

## Overview

Document này mô tả các native modules cần implement ở phía iOS để chạy đầy đủ tính năng BLE, Data Sync, và Health Connect.

---

## iOS Development Options (Without $99 Paid Account)

### Option 1: EAS Build (Recommended - FREE)

**EAS Build** là cách tốt nhất để build iOS mà không cần Mac hay tài khoản Apple Developer có phí.

```bash
# Install EAS CLI
npm install -g eas-cli

# Login with Expo
eas login

# Configure EAS (if not done)
eas build:configure
```

**Cấu hình `eas.json`** (đã có sẵn trong project):

```json
{
  "build": {
    "development": {
      "developmentClient": true,
      "distribution": "internal"
    }
  }
}
```

**Build development build:**

```bash
eas build --platform ios --profile development
```

**Ưu điểm:**
- ✅ Không cần Mac
- ✅ Không cần $99/year
- ✅ Build không expire
- ✅ Có thể share với team qua internal distribution

**Nhược điểm:**
- ⚠️ Cần Expo account (free)
- ⚠️ Build time chậm hơn local (5-15 phút)
- ⚠️ Cần internet để build

### Option 2: Local Mac + Free Apple ID

Nếu có Mac nhưng không có tài khoản $99:

```bash
# Enable "Personal Team" in Xcode
# Xcode → Settings → Accounts → Add Apple ID (free)
```

**Ưu điểm:**
- ✅ Build nhanh local
- ✅ Miễn phí

**Nhược điểm:**
- ⚠️ Build expire sau **7 ngày**
- ⚠️ Cần rebuild sau 7 ngày
- ⚠️ TestFlight không hoạt động
- ⚠️ Push Notifications khó setup

### Option 3: Paid Apple Developer ($99/year)

- Đầy đủ tính năng
- TestFlight
- Push Notifications
- Không expire

**Recommendation:** Dùng **Option 1 (EAS Build)** cho development, upgrade lên Option 3 khi release production.

---

## 1. SyncSchedulerModule (Data Sync WorkManager)

### Purpose
Sync data từ SQLite lên server sử dụng WorkManager (iOS: BGTaskScheduler).

### Android Implementation
- `DataSyncWorker.kt` - WorkManager Worker đọc SQLite, gửi lên server
- `SyncSchedulerModule.kt` - React Native bridge để schedule/cancel/trigger sync

### iOS Requirements
Implement `SyncSchedulerModule` native module:

```swift
// SyncSchedulerModule.swift
@objc(SyncSchedulerModule)
class SyncSchedulerModule: NSObject {
    
    @objc
    func schedulePeriodicSync(_ apiBaseUrl: String,
                             authToken: String,
                             userId: String,
                             resolver resolve: @escaping RCTPromiseResolveBlock,
                             rejecter reject: @escaping RCTPromiseRejectBlock)
    
    @objc
    func cancelPeriodicSync(_ resolve: @escaping RCTPromiseResolveBlock,
                           rejecter reject: @escaping RCTPromiseRejectBlock)
    
    @objc
    func getWorkManagerStatus(_ resolve: @escaping RCTPromiseResolveBlock,
                             rejecter reject: @escaping RCTPromiseRejectBlock)
    
    @objc
    func triggerImmediateSync(_ resolve: @escaping RCTPromiseResolveBlock,
                             rejecter reject: @escaping RCTPromiseRejectBlock)
    
    @objc
    func insertBlePayloads(_ payloadsJson: String,
                          resolver resolve: @escaping RCTPromiseResolveBlock,
                          rejecter reject: @escaping RCTPromiseRejectBlock)
}
```

### iOS Implementation Notes
- Use `BGTaskScheduler` cho periodic background sync
- Store credentials in `UserDefaults` (keychain for token)
- Use same SQLite database path as JS layer
- Implement `BGAppRefreshTask` và `BGProcessingTask` identifiers:
  - `com.boracle.datasync.refresh`
  - `com.boracle.datasync.processing`

---

## 2. HealthKitModule (iOS: Apple HealthKit Bridge)

### Purpose
Read health data from Apple HealthKit và sync vào SQLite.

**Lưu ý:** iOS sử dụng package `@kingstinct/react-native-healthkit` (đã có trong `package.json`). Package này đã handle tất cả native code HealthKit. Bạn KHÔNG cần implement custom native module cho HealthKit.

Chỉ cần:
1. Thêm Info.plist entries cho HealthKit
2. Build với proper provisioning
3. JS code đã có sẵn trong `domains/healthkit/`

### Android Implementation (Health Connect - riêng biệt)
- `HealthConnectSyncWorker.kt` - WorkManager Worker đọc HC data
- `HealthConnectModule.kt` - Check permissions, availability (Android only)
- `HealthConnectBridge.ts` - JS wrapper (Android only)

### iOS Requirements
Nếu muốn tạo custom HealthKit native module (optional):

```swift
// HealthKitModule.swift
@objc(HealthKitModule)
class HealthKitModule: NSObject {

    @objc
    func isAvailable(_ resolve: @escaping RCTPromiseResolveBlock,
                     rejecter reject: @escaping RCTPromiseRejectBlock)

    @objc
    func checkPermissions(_ resolve: @escaping RCTPromiseResolveBlock,
                          rejecter reject: @escaping RCTPromiseRejectBlock)

    @objc
    func requestPermissions(_ permissions: [String],
                           resolver resolve: @escaping RCTPromiseResolveBlock,
                           rejecter reject: @escaping RCTPromiseRejectBlock)

    @objc
    func triggerImmediateRead(_ resolve: @escaping RCTPromiseResolveBlock,
                              rejecter reject: @escaping RCTPromiseRejectBlock)
}
```

### HealthKit Data Types to Read
| Android (Health Connect) | iOS (HealthKit) |
|------------------------|-----------------|
| HeartRateRecord | HKQuantityType.heartRate |
| StepsRecord | HKQuantityType.stepCount |
| BloodPressureRecord | HKCorrelationType.bloodPressure |
| OxygenSaturationRecord | HKQuantityType.oxygenSaturation |
| BodyTemperatureRecord | HKQuantityType.bodyTemperature |

### iOS Implementation Notes (nếu cần custom module)
- Use `HKHealthStore` for health data
- Request authorization for: `HKQuantityType`, `HKCorrelationType`
- Background delivery: Use `HKObserverQuery` with `enableBackgroundDelivery`
- Schedule `BGProcessingTask` for periodic HealthKit reads

---

## 3. NativeBleService (BLE Service)

### Purpose
Maintain BLE connection in background, auto-reconnect, read characteristics.

### Android Implementation
- `BleForegroundService.kt` - Foreground Service for BLE
- `BleServiceModule.kt` - React Native bridge
- `BleServiceBridge.ts` - JS wrapper

### iOS Requirements
Implement `NativeBleService` native module:

```swift
// NativeBleService.swift
@objc(NativeBleService)
class NativeBleService: RCTEventEmitter {
    
    // Device Management
    @objc(addDevice:deviceName:resolver:rejecter:)
    func addDevice(_ deviceId: String, deviceName: String,
                   resolver resolve: @escaping RCTPromiseResolveBlock,
                   rejecter reject: @escaping RCTPromiseRejectBlock)
    
    @objc(removeDevice:resolver:rejecter:)
    func removeDevice(_ deviceId: String,
                      resolver resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock)
    
    @objc(getDevices:rejecter:)
    func getDevices(_ resolve: @escaping RCTPromiseResolveBlock,
                    rejecter reject: @escaping RCTPromiseRejectBlock)
    
    @objc(enableDevice:enabled:resolver:rejecter:)
    func enableDevice(_ deviceId: String, enabled: Bool,
                       resolver resolve: @escaping RCTPromiseResolveBlock,
                       rejecter reject: @escaping RCTPromiseRejectBlock)
    
    @objc(isRunning:rejecter:)
    func isRunning(_ resolve: @escaping RCTPromiseResolveBlock,
                   rejecter reject: @escaping RCTPromiseRejectBlock)
    
    // BLE Scanning
    @objc func startDiscovery()
    @objc func stopDiscovery()
    
    // Background Mode
    @objc func startBackgroundMode()
    @objc func stopBackgroundMode()
    
    // Events to emit
    @objc override func supportedEvents() -> [String] {
        return [
            "onBleDeviceStateChanged",
            "onBleDataReceived",
            "onBleDeviceDiscovered",
            "onBleDiscoveryComplete",
            "onBleScanStopped",
            "onBleConnectionFailed"
        ]
    }
}
```

### iOS Implementation Notes
- Use `CoreBluetooth` (`CBCentralManager`)
- Background mode: `bluetooth-central` in `UIBackgroundModes`
- For background scanning: Use `CBCentralManagerOptionShowPowerLevelKey`
- Implement `CBPeripheralManager` for peripheral mode (if needed)
- Handle `State Restoration` for background BLE

### BLE Characteristics to Read (for health devices)
| Characteristic UUID | Description |
|--------------------|-------------|
| Heart Rate: `180D` | Heart Rate Measurement |
| Battery: `180F` | Battery Level |
| SpO2: `1822` | Pulse Oximeter |
| Temperature: `181A` | Temperature Measurement |
| Blood Pressure: `1810` | Blood Pressure |

---

## 4. Module Registration

### iOS - AppDelegate.mm

**Lưu ý:** HealthKit KHÔNG cần đăng ký native module (dùng `@kingstinct/react-native-healthkit`).

Chỉ cần đăng ký SyncSchedulerModule và NativeBleService:

```objc
#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>

// In AppDelegate.mm, @implementation section:
RCT_EXTERN_MODULE(SyncSchedulerModule)
RCT_EXTERN_MODULE(NativeBleService)
// HealthKit KHÔNG cần đăng ký - dùng @kingstinct/react-native-healthkit
```

### Or use TurboModules (recommended for New Architecture)

---

## 5. Info.plist Requirements

```xml
<!-- Background Modes -->
<key>UIBackgroundModes</key>
<array>
    <string>fetch</string>
    <string>processing</string>
    <string>bluetooth-central</string>
    <string>bluetooth-peripheral</string>
</array>

<!-- HealthKit -->
<key>NSHealthShareUsageDescription</key>
<string>Boracle needs access to read your health data to sync with your connected devices.</string>
<key>NSHealthUpdateUsageDescription</key>
<string>Boracle needs access to write health data from your devices.</string>

<!-- Bluetooth -->
<key>NSBluetoothAlwaysUsageDescription</key>
<string>Boracle needs Bluetooth to connect to your health monitoring devices.</string>
<key>NSBluetoothPeripheralUsageDescription</key>
<string>Boracle needs Bluetooth to connect to your health monitoring devices.</string>
```

---

## 5.2 Xcode Capabilities (Required for ALL accounts including Free)

Mở Xcode và thêm capabilities cho project:

```
ios/BoracleApp.xcworkspace
```

1. Chọn **BoracleApp** project
2. Tab **Signing & Capabilities**
3. Click **+ Capability**
4. Thêm:

| Capability | Purpose | Required? |
|------------|---------|-----------|
| **HealthKit** | Đọc dữ liệu sức khỏe từ Apple Health | ✅ Bắt buộc |
| **Background Modes** | Background fetch, processing | ✅ Bắt buộc |
| **Bluetooth Always** | BLE background connection | ✅ Bắt buộc |

**Với free Apple ID:**
- ✅ Có thể enable tất cả capabilities
- ⚠️ Build sẽ expire sau **7 ngày**
- ⚠️ Cần rebuild để tiếp tục test

**Với EAS Build:**
- ✅ Build không expire
- ⚠️ Cần configure `app.json` hoặc `eas.json` đúng

---

## 6. Package.json Dependencies (iOS)

```json
{
  "@kingstinct/react-native-healthkit": "^13.3.1",  // HealthKit - đã có sẵn!
  "expo-background-fetch": "~14.0.9",                // Background fetch - đã có sẵn!
  "expo-task-manager": "~14.0.9"                     // Task manager - đã có sẵn!
}
```

**Lưu ý:** `@kingstinct/react-native-healthkit` đã có trong `package.json`. Không cần thêm gì.

---

## 7. File Structure (Recommended)

```
ios/
├── LocalPods/
│   ├── SyncSchedulerModule/
│   │   ├── SyncSchedulerModule.podspec
│   │   ├── SyncSchedulerModule.swift
│   │   └── SyncSchedulerModule.m (ObjC bridge)
│   └── NativeBleService/
│       ├── NativeBleService.podspec
│       ├── NativeBleService.swift
│       └── NativeBleService.m
│
│ Note: HealthKit sử dụng @kingstinct/react-native-healthkit - KHÔNG cần LocalPods
```

---

## 8. Testing Checklist

- [ ] SyncSchedulerModule: Schedule periodic sync works
- [ ] SyncSchedulerModule: Immediate sync triggers
- [ ] HealthKit: Permissions request works (dùng @kingstinct/react-native-healthkit)
- [ ] HealthKit: Read heart rate from HealthKit
- [ ] NativeBleService: Connect to BLE device
- [ ] NativeBleService: Background mode maintains connection
- [ ] All modules emit correct events to JS
- [ ] App builds successfully

---

## 9. Android JS Bridge References

JS wrappers đã được implement sẵn (chỉ cần native modules hoạt động):

- `domains/ble/core/NativeBleService.ts`
- `domains/ble/core/BleServiceBridge.ts`
- `domains/healthconnect/core/HealthConnectBridge.ts`
- `domains/healthconnect/core/HealthConnectWorkManagerBridge.ts`
- `services/BackgroundSyncService.ts`
- `shared/background/BackgroundTaskManager.ts`

---

## 10. Questions?

Contact Android team for:
- SQLite database schema: `SqliteAccessor.kt`
- Server API format: `DataSyncWorker.kt` → `buildJsonPayload()`
- Health Connect data mapping: `HealthConnectSyncWorker.kt`
