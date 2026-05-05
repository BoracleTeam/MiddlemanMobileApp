# Android Build Notes - BoracleApp

## Các lỗi thường gặp và cách fix

### 1. minSdkVersion conflict với Health Connect

**Lỗi:**
```
Manifest merger failed : uses-sdk:minSdkVersion 24 cannot be smaller than version 26 
declared in library [androidx.health.connect:connect-client:1.1.0-alpha11]
```

**Nguyên nhân:**
- Expo mặc định set `minSdkVersion: 24` trong `expo-build-properties`
- Health Connect SDK yêu cầu `minSdkVersion >= 26`

**Cách fix (4 cách):**

#### Cách 1: Hardcode trong `android/app/build.gradle` (Đã áp dụng)
```groovy
// android/app/build.gradle
android {
    defaultConfig {
        minSdkVersion 26  // Hardcode thay vì dùng rootProject.ext.minSdkVersion
        targetSdkVersion rootProject.ext.targetSdkVersion
    }
}
```

#### Cách 2: Set trong `app.json` (Chưa hoạt động với Expo 54+)
```json
{
  "expo": {
    "android": {
      "minSdkVersion": 26
    }
  }
}
```

#### Cách 3: Thêm tools:overrideLibrary trong AndroidManifest.xml
```xml
<!-- android/app/src/main/AndroidManifest.xml -->
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools"
    tools:overrideLibrary="androidx.health.connect.client">
```

#### Cách 4: Thêm dependency version override trong `android/build.gradle`
```groovy
// android/build.gradle
subprojects {
    afterEvaluate { project ->
        if (project.hasProperty('android')) {
            project.android {
                if (namespace == 'com.sangquangnqs.BoracleApp') {
                    defaultConfig {
                        minSdkVersion 26
                    }
                }
            }
        }
    }
}
```

### 2. Foreground Service permissions

**Lỗi:**
```
Manifest merger failed: Forbidden permission android.permission.FOREGROUND_SERVICE
```

**Cách fix:**
```xml
<!-- android/app/src/main/AndroidManifest.xml -->
<uses-permission android:name="android.permission.FOREGROUND_SERVICE"/>
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_HEALTH"/>
```

### 3. Health Connect SDK import errors

**Lỗi:**
```
Unresolved reference 'HealthConnectClient'
Unresolved reference 'permission'
```

**Cách fix:**
```groovy
// android/app/build.gradle - dependencies
dependencies {
    implementation("androidx.health.connect:connect-client:1.1.0-alpha11")
}
```

### 4. Native modules bị xóa sau khi chạy expo prebuild

**Vấn đề:**
- Khi chạy `npx expo prebuild --platform android --clean`, thư mục android bị regenerate
- Các native modules tự tạo (BleService, SyncService) sẽ bị xóa

**Cách fix:**
1. Tạo thư mục `plugins/` ở root project
2. Tạo custom Expo plugin để copy files sau prebuild

Hoặc:
1. Tạo file `android/app/src/main/java/com/sangquangnqs/BoracleApp/` sau prebuild
2. Register modules trong `MainApplication.kt`
3. Thêm service declarations trong `AndroidManifest.xml`
4. Thêm dependencies trong `build.gradle`

### 5. Gradle daemon out of memory

**Lỗi:**
```
The Daemon will expire after the build after running out of JVM Metaspace.
```

**Cách fix:**
```properties
# android/gradle.properties
org.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1024m
```

### 6. Cleartext HTTP Traffic bị chặn (Android 9+)

**Lỗi:**
```
Network request failed
CLEARTEXT communication to 192.168.x.x not permitted
```

**Nguyên nhân:** Android 9+ chặn mặc định HTTP cleartext traffic.

**Cách fix:** Thêm `android:usesCleartextTraffic="true"` vào AndroidManifest.xml
```xml
<application
    android:name=".MainApplication"
    android:usesCleartextTraffic="true"
    ...>
```

**Lưu ý:** Chỉ dùng cho dev/testing. Prod nên dùng HTTPS.

---

## Checklist trước khi build

- [ ] Backup các native modules (BleService, SyncService, etc.)
- [ ] Chạy `npx expo prebuild --platform android --clean`
- [ ] Copy lại các native modules
- [ ] Kiểm tra `minSdkVersion: 26` trong `app/build.gradle`
- [ ] Thêm `tools:overrideLibrary` vào AndroidManifest.xml (cả main, debug, debugOptimized)
- [ ] Thêm Health Connect dependency nếu cần
- [ ] Register modules trong `MainApplication.kt`
- [ ] Add service declarations trong `AndroidManifest.xml`
- [ ] Build: `./gradlew assembleDebug` hoặc `assembleRelease`

---

## Thứ tự build khuyến nghị

```bash
# 1. Clean build directories
cd android
Remove-Item -Recurse -Force build, .gradle, app/build

# 2. Build debug
.\gradlew.bat assembleDebug

# 3. Build release (nếu cần)
.\gradlew.bat assembleRelease

# 4. Install
adb install -r app\build\outputs\apk\debug\app-debug.apk
# hoặc
adb install -r app\build\outputs\apk\release\app-release.apk
```
