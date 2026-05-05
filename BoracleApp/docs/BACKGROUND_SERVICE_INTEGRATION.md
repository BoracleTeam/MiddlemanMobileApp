# Background Service Integration Guide

Hướng dẫn tích hợp và test Background Service cho Android.

## 📁 Files đã tạo

### Native Android (cần copy vào Android project)

```
android/app/src/main/java/com/sangquangnqs/BoracleApp/
├── BleServiceModule.kt      # React Native bridge module
├── BleServicePackage.kt     # React Package để register module
└── BleService.kt            # Foreground Service cho BLE monitoring
```

### TypeScript/React Native

```
shared/background/
├── BackgroundTaskManager.ts  # Unified background task API
└── BackgroundPermissions.ts   # Permission checking utilities

__tests__/
└── BackgroundServiceTest.tsx # Test screen
```

## 🚀 Integration Steps

### Bước 1: Copy Native Files

Đã tạo 3 file Kotlin trong:
```
android/app/src/main/java/com/sangquangnqs/BoracleApp/
├── BleServiceModule.kt
├── BleServicePackage.kt
└── BleService.kt
```

### Bước 2: Register Package trong MainApplication.kt

File đã được update. Kiểm tra:

```kotlin
// MainApplication.kt
override fun getPackages(): List<ReactPackage> =
    PackageList(this).packages.apply {
      add(BleServicePackage())  // ← Đã thêm
    }
```

### Bước 3: Thêm Test Screen vào App

Thêm route cho test screen:

```typescript
// Trong app của bạn (app/_layout.tsx hoặc router)
// Tùy theo cấu trúc routing của bạn

import { BackgroundServiceTest } from '@/__tests__/BackgroundServiceTest';

// Thêm route hoặc debug button để mở test screen
```

### Bước 4: Build lại Android

```bash
cd android
./gradlew clean
./gradlew assembleDebug
```

Hoặc qua Expo:
```bash
npx expo run:android --variant=debug
```

## 🧪 Testing

### Cách 1: Test Screen

1. Mở app → Điều hướng đến `/test/background-service`
2. Click **"Check Permissions"** để xem trạng thái
3. Click **"Start Service"** để start BLE foreground service
4. Check notification bar → thấy "Boracle Active"
5. Logcat filter: `BleService`

### Cách 2: Console/Logcat

```bash
# Filter logs
adb logcat | grep -E "BleService|BleServiceModule"

# Hoặc
adb logcat -s BleService:D BleServiceModule:D
```

### Cách 3: Kiểm tra Notification

1. Start service
2. Mở notification drawer
3. Thấy "Boracle Active" notification
4. Device count update khi kết nối thành công

## 📱 Test Cases

### ✅ Happy Path

- [ ] Start service → Notification xuất hiện
- [ ] Stop service → Notification biến mất
- [ ] Background sync → Data được upload
- [ ] Permission checks → Đúng trạng thái

### ⚠️ Edge Cases

- [ ] Start khi Bluetooth OFF → Error message
- [ ] Start khi không có device → "Waiting for devices"
- [ ] App killed → Service tiếp tục chạy (START_STICKY)
- [ ] Device out of range → Auto reconnect sau 5s

### 🔋 Battery Optimization

Test trên các máy có strict battery optimization:

- [ ] Xiaomi (MIUI)
- [ ] Samsung (One UI)
- [ ] Huawei/Honor
- [ ] OPPO/Realme

Hướng dẫn user tắt battery optimization cho app.

## 📋 Troubleshooting

### "Native Module Not Found"

```bash
# Build lại native code
cd android
./gradlew clean
./gradlew assembleDebug
```

### "Service Not Starting"

1. Kiểm tra AndroidManifest có khai báo service:
```xml
<!-- android/app/src/main/AndroidManifest.xml -->
<service
    android:name=".BleService"
    android:foregroundServiceType="connectedDevice"
    android:exported="false" />
```

2. Kiểm tra quyền:
```xml
<uses-permission android:name="android.permission.BLUETOOTH" />
<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
<uses-permission android:name="android.permission.BLUETOOTH_SCAN" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE" />
```

### "Bluetooth Always OFF"

Kiểm tra runtime permissions:
```typescript
const perms = await checkBackgroundPermissions();
console.log(perms);
```

## 📊 Expected Behavior

### Start Service
```
JS: BleServiceModule.startServiceWithDevices([...], [...])
↓ Native: BleServiceModule.startServiceWithDevices()
↓ Native: startForegroundService()
↓ Native: BleService.onCreate() → onStartCommand()
↓ Notification: "Boracle Active - Monitoring X devices"
```

### Device Found
```
BLE: Scan found AA:BB:CC:DD:EE:01
↓ BleService: connectToDevice()
↓ BLE: GATT connection established
↓ Notification: "Monitoring 1 device"
```

### Background Sync (iOS)
```
iOS: BGTaskScheduler fires (~15-30 min interval)
↓ backgroundSyncTask.execute()
↓ SyncManager.flushOnce()
↓ Upload pending data to backend
```

## 🔗 Related Documentation

- `docs/ANDROID_NATIVE_MODULES.md` - Full native code documentation
- `docs/ANDROID_SYNC_SCHEDULER.md` - WorkManager sync documentation
- `docs/BLE_ARCHITECTURE.md` - BLE architecture overview
