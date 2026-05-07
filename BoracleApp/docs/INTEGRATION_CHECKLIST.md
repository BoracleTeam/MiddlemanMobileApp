# Integration Checklist

Document này tổng hợp tất cả những gì cần làm để tích hợp 3 hệ thống mới vào app.

---

## 1. Dependencies cần cài đặt

```bash
# 1. Network status (đã có thể đã có trong package.json)
npm install @react-native-community/netinfo

# 2. Local Notifications (tùy chọn - cho advanced notifications)
npm install @notifee/react-native

# 3. Nếu dùng Expo, thử:
npx expo install @react-native-community/netinfo
```

---

## 2. Files đã được tạo

| File | Mô tả | Trạng thái |
|------|--------|------------|
| `services/OfflineQueueManager.ts` | Retry + Exponential Backoff | ✅ Created |
| `services/ConflictResolutionService.ts` | Conflict resolution policies | ✅ Created |
| `services/GlobalEventBus.ts` | Pub/sub event bus | ✅ Created |
| `services/NotificationEngine.ts` | Local Notifications + Modal | ✅ Created |
| `services/ActionLogger.ts` | Action logging | ✅ Created |
| `services/HealthCheckService.ts` | Health monitoring | ✅ Created |
| `services/index.ts` | Central export | ✅ Created |
| `docs/SYSTEM_SERVICES.md` | Documentation | ✅ Created |

---

## 3. Files đã được sửa

| File | Thay đổi | Trạng thái |
|------|-----------|------------|
| `app/_layout.tsx` | Thêm imports và initialization | ✅ Updated |
| `docs/COMMUNICATION_CONTRACT.md` | Thêm system events + new tables | ✅ Updated |
| `docs/ANDROID_NATIVE_MODULES.md` | Thêm retry/conflict notes | ✅ Updated |

---

## 4. TODO: Chưa hoàn tất

### 4.1 OfflineQueueManager - Cần tích hợp với SQLite

```typescript
// File: services/OfflineQueueManager.ts
// Tìm và uncomment phần storage integration

async function loadFromStorage(): Promise<QueuedItem[]> {
  // TODO: Tích hợp với SqliteModule hoặc AsyncStorage
  // const stored = await AsyncStorage.getItem(STORAGE_KEY);
  // return stored ? JSON.parse(stored) : [];
  return [];
}

async function saveToStorage(items: QueuedItem[]): Promise<void> {
  // TODO: Tích hợp với SqliteModule hoặc AsyncStorage
  // await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}
```

### 4.2 OfflineQueueManager - Cần implement setSyncProcessor

```typescript
// File: app/_layout.tsx (đã thêm nhưng chưa implement thật)
// Thay thế mock bằng implementation thật:

setSyncProcessor({
  async process(item) {
    try {
      // Gọi API sync
      const response = await apiClient.post('/processing/ingest/v1', {
        type: item.type,
        data: item.data,
        timestamp: item.timestamp,
      });
      return response.ok;
    } catch (error) {
      throw error; // Để retry policy xử lý
    }
  }
});
```

### 4.3 NotificationEngine - Cần Native Module

```typescript
// File: services/NotificationEngine.ts
// Cần implement interface với native module thật

// Tìm đoạn:
// const { NotificationModule } = NativeModules;
// this.notificationModule = NotificationModule as NotificationModuleNative;

// Cần tạo native module cho:
interface NotificationModuleNative {
  createChannel(channelId: string, name: string, importance: number): Promise<void>;
  display(notification: NotificationPayload): Promise<string>;
  cancel(notificationId: string): Promise<void>;
  cancelAll(): Promise<void>;
  setBadge(count: number): Promise<void>;
  getBadge(): Promise<number>;
  requestPermissions(): Promise<boolean>;
}
```

### 4.4 ActionLogger - Cần tích hợp Storage

```typescript
// File: services/ActionLogger.ts
// Tìm và uncomment phần storage:

private async _loadFromStorage(): Promise<void> {
  // TODO: Replace with actual storage (AsyncStorage/Sqlite)
  // const stored = await AsyncStorage.getItem(LOG_STORAGE_KEY);
  // if (stored) {
  //   try {
  //     this.logs = JSON.parse(stored);
  //   } catch (e) {
  //     console.error('[ActionLogger] Failed to load logs:', e);
  //   }
  // }
}

private async _saveToStorage(): Promise<void> {
  // TODO: Replace with actual storage (AsyncStorage/Sqlite)
  // const toSave = this.logs.slice(-MAX_LOCAL_LOGS);
  // await AsyncStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(toSave));
}
```

### 4.5 HealthCheckService - Cần implement health checks thật

```typescript
// File: services/HealthCheckService.ts
// Các mock functions cần implement thật:

async function checkNativeBridge(): Promise<...> {
  // TODO: Call actual native method
  // const { SomeModule } = NativeModules;
  // const result = await SomeModule.ping();
  // return { healthy: result === 'pong', latencyMs: Date.now() - start };
}

async function checkBleService(): Promise<...> {
  // TODO: Call BleServiceModule.isServiceRunning()
}

async function checkHealthConnect(): Promise<...> {
  // TODO: Check HealthConnectModule.getCurrentState()
}
```

### 4.6 Database Schema - Cần tạo tables

```sql
-- Chạy trong SqliteModule để tạo tables mới:

-- Offline Queue table
CREATE TABLE IF NOT EXISTS offline_queue (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  timestamp REAL NOT NULL,
  retry_count INTEGER DEFAULT 0,
  max_retries INTEGER DEFAULT 5,
  status TEXT DEFAULT 'pending',
  last_error TEXT,
  created_at TEXT NOT NULL
);

-- Sync Conflicts table
CREATE TABLE IF NOT EXISTS sync_conflicts (
  id TEXT PRIMARY KEY,
  local_data TEXT,
  local_timestamp REAL,
  local_version INTEGER,
  server_data TEXT,
  server_timestamp REAL,
  server_version INTEGER,
  status TEXT DEFAULT 'none',
  policy TEXT,
  resolved_at REAL,
  resolved_data TEXT
);

-- Action Logs table
CREATE TABLE IF NOT EXISTS action_logs (
  id TEXT PRIMARY KEY,
  timestamp REAL NOT NULL,
  level TEXT NOT NULL,
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  data TEXT,
  duration_ms INTEGER,
  error_message TEXT,
  session_id TEXT
);
```

---

## 5. Cách sử dụng trong code

### 5.1 Log User Actions

```typescript
import { actionLogger } from '@/services';

// Trong component
const handleConnect = async (deviceId: string) => {
  actionLogger.logUserAction('device:connect_pressed', { deviceId });

  try {
    await connectDevice(deviceId);
    actionLogger.logUserAction('device:connected', { deviceId });
  } catch (error) {
    actionLogger.logError('device:connect_failed', error, { deviceId });
  }
};
```

### 5.2 Sử dụng Offline Queue

```typescript
import { offlineQueue, onQueueStateChanged } from '@/services';

// Thêm data vào queue
await offlineQueue.enqueue({
  type: 'ble_reading',
  data: { deviceId, heartRate, timestamp },
});

// Lắng nghe queue state
const unsubscribe = onQueueStateChanged((state) => {
  if (state.pendingCount > 0) {
    showSyncIndicator(state.pendingCount);
  }
});
```

### 5.3 Emit Events

```typescript
import { eventBus, EVENT_TYPES } from '@/services';

// Phát hiện nhịp tim bất thường
if (heartRate > 120 || heartRate < 50) {
  eventBus.emitAbnormalHeartRate(deviceId, heartRate, heartRate > 120, 120);
}

// Pin yếu
if (batteryLevel < 10) {
  eventBus.emitLowBattery(deviceId, deviceName, batteryLevel);
}
```

### 5.4 Conflict Resolution

```typescript
import { conflictResolver } from '@/services';

// Trước khi sync
const resolved = await conflictResolver.resolveForSync(unsyncedRecords);

// Sau khi sync thành công
conflictResolver.recordServerVersion(recordId, {
  recordId,
  timestamp: Date.now(),
  version: newVersion,
  data: serverData,
});

// Xử lý conflict thủ công
if (conflictResolver.hasConflict(recordId)) {
  const conflict = conflictResolver.getConflict(recordId);
  // Show UI cho user chọn
}
```

### 5.5 Manual Health Check

```typescript
import { healthCheckService } from '@/services';

// Check ngay lập tức
const report = await healthCheckService.checkNow();
console.log(report.overallStatus);

// Kiểm tra service cụ thể
if (!healthCheckService.isHealthy('ble_service')) {
  // Restart BLE service
}
```

---

## 6. Cleanup khi Logout

```typescript
// Trong AuthContext hoặc logout handler

async function handleLogout() {
  // 1. Stop health check
  healthCheckService.stop();

  // 2. Clear logs (optional)
  actionLogger.clearOldLogs();

  // 3. Cancel pending syncs
  await offlineQueue.clearFailed();

  // 4. Clear conflicts
  conflictResolver.clearResolved();

  // 5. Start new session for next login
  actionLogger.startNewSession();

  // 6. Restart health check after re-login
  // (sẽ được gọi trong _layout khi có user)
}
```

---

## 7. Debug Tools

```typescript
// Trong dev mode, expose qua console

if (__DEV__) {
  (window as any).debugServices = {
    eventBus,
    offlineQueue,
    conflictResolver,
    actionLogger,
    healthCheckService,

    // Quick commands
    async checkHealth() {
      return await healthCheckService.checkNow();
    },

    async getQueueState() {
      return offlineQueue.getState();
    },

    async getLogs(count = 50) {
      return actionLogger.getRecentLogs(count);
    },

    async getErrors() {
      return actionLogger.getErrorLogs();
    },

    async retryQueue() {
      return await offlineQueue.retryFailed();
    },

    async exportLogs() {
      return actionLogger.exportLogs();
    },
  };

  console.log('[DEV] Debug services available at window.debugServices');
}
```

---

## 8. Checklist hoàn tất

- [x] Cài đặt `@react-native-community/netinfo`
- [x] Tích hợp OfflineQueueManager với SQLite
- [x] Implement setSyncProcessor thật trong _layout.tsx
- [x] Implement NotificationEngine với Expo Notifications
- [x] Tích hợp ActionLogger với SQLite storage
- [x] Implement HealthCheckService với real native checks
- [x] Tạo database tables mới (offline_queue, sync_conflicts, action_logs)
- [x] Thêm debug tools cho dev mode
- [x] Thêm cleanup khi logout (notificationEngine.cleanup())
- [x] Tạo SystemServicesStore cho SQLite persistence
- [ ] Test các flows: offline → online, conflict resolution, notifications
