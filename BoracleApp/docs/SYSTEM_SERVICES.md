# System Services Documentation

Document này mô tả 3 hệ thống services quan trọng:
1. **Offline Queue & Conflict Resolution** - Quản lý dữ liệu khi mất mạng
2. **Global Event Bus & Notification Engine** - Xử lý thông báo hệ thống
3. **Action Logger & Health Check** - Logging & Telemetry

---

## 1. Offline Queue & Conflict Resolution

### 1.1 OfflineQueueManager

**File:** `services/OfflineQueueManager.ts`

**Purpose:** Quản lý queue dữ liệu khi không thể sync ngay (mất mạng, server lỗi).

**Features:**
- Queue items với retry logic (Exponential Backoff)
- Persistence vào SQLite (survives app restart)
- Auto-retry khi network trở lại online
- Event listeners cho UI updates

**Interface:**

```typescript
interface OfflineQueueManager {
  // Add item to queue
  enqueue(options: {
    type: 'ble_reading' | 'healthconnect_record' | 'user_action';
    data: any;
    maxRetries?: number;
  }): Promise<string>;

  // Process all pending items
  processQueue(): Promise<void>;

  // Retry failed items
  retryFailed(): Promise<void>;

  // Clear failed items
  clearFailed(): void;

  // Get current state
  getState(): QueueState;
}
```

**QueueState:**

```typescript
interface QueueState {
  pendingCount: number;      // Items waiting to sync
  failedCount: number;       // Items that failed after max retries
  totalProcessed: number;    // Total items synced
  isOnline: boolean;         // Network status
  lastSyncTime: number;      // Last sync timestamp
}
```

**Usage Example:**

```typescript
import { offlineQueue } from '@/services/OfflineQueueManager';

// Add data to queue
const queueId = await offlineQueue.enqueue({
  type: 'ble_reading',
  data: {
    deviceId: 'XX:XX:XX:XX:XX:XX',
    heartRate: 72,
    timestamp: Date.now(),
  },
  maxRetries: 5,
});

// Listen to queue state changes
import { onQueueStateChanged } from '@/services/OfflineQueueManager';

const unsubscribe = onQueueStateChanged((state) => {
  if (state.failedCount > 0) {
    showWarning(`${state.failedCount} items failed to sync`);
  }
});

// Cleanup
unsubscribe();
```

---

### 1.2 ConflictResolutionService

**File:** `services/ConflictResolutionService.ts`

**Purpose:** Xử lý conflict khi dữ liệu local và server không đồng nhất.

**Conflict Policies:**

| Policy | Description | Use Case |
|--------|-------------|----------|
| `last_write_wins` | Dùng version có timestamp mới nhất | Default - most data |
| `server_wins` | Server luôn thắng | Master data from server |
| `client_wins` | Local luôn thắng | Offline-first data |
| `manual` | Cần human intervention | Critical conflicts |

**Interface:**

```typescript
interface ConflictResolutionService {
  // Set default policy
  setDefaultPolicy(policy: ConflictPolicy): void;

  // Record server version after successful sync
  recordServerVersion(recordId: string, serverVersion: ServerVersion): void;

  // Resolve conflicts before sync
  resolveForSync(localRecords: LocalRecord[]): Promise<ConflictResolutionResult[]>;

  // Manually resolve a conflict
  resolveManually(
    recordId: string,
    resolution: 'local' | 'server' | 'merged',
    mergedData?: any
  ): Promise<ConflictResolutionResult | null>;

  // Get pending conflicts
  getPendingConflicts(): ConflictRecord[];
}
```

**Usage Example:**

```typescript
import { conflictResolver, onConflictDetected } from '@/services/ConflictResolutionService';

// Set default policy
conflictResolver.setDefaultPolicy('last_write_wins');

// Listen to conflicts
const unsubscribe = onConflictDetected((conflict) => {
  // Show conflict resolution UI
  showConflictModal({
    recordId: conflict.id,
    localData: conflict.localVersion.data,
    serverData: conflict.serverVersion?.data,
    onResolve: (resolution) => {
      conflictResolver.resolveManually(conflict.id, resolution);
    },
  });
});

// Resolve before sync
const resolved = await conflictResolver.resolveForSync([
  {
    id: 'record_1',
    data: { heartRate: 72 },
    timestamp: Date.now(),
    version: 1,
  },
]);

// Check stats
const stats = conflictResolver.getStats();
console.log(`Pending conflicts: ${stats.pendingConflicts}`);
```

---

## 2. Global Event Bus & Notification Engine

### 2.1 GlobalEventBus

**File:** `services/GlobalEventBus.ts`

**Purpose:** Event bus toàn cục cho giao tiếp giữa các modules.

**Features:**
- Subscribe/emit pattern
- Category-based subscriptions
- Event history (100 events)
- Severity levels: info, warning, critical

**Event Types:**

```typescript
const EVENT_TYPES = {
  // Device events
  LOW_BATTERY: 'device:low_battery',
  CONNECTION_LOST: 'device:connection_lost',
  CONNECTION_RESTORED: 'device:connection_restored',

  // Health events
  ABNORMAL_HEART_RATE: 'health:abnormal_heart_rate',
  ABNORMAL_SPO2: 'health:abnormal_spo2',

  // Sync events
  SYNC_STARTED: 'sync:started',
  SYNC_COMPLETE: 'sync:complete',
  SYNC_FAILED: 'sync:failed',

  // System events
  HEALTH_CHECK_RESULT: 'system:health_check_result',
};
```

**Interface:**

```typescript
interface GlobalEventBus {
  // Subscribe to specific event
  subscribe(
    eventType: string,
    callback: (event: SystemEvent) => void
  ): () => void;

  // Subscribe to all events in category
  subscribeToCategory(
    category: EventCategory,
    callback: (event: SystemEvent) => void
  ): () => void;

  // Emit event
  emit(
    eventType: string,
    data: any,
    severity?: AlertSeverity,
    source?: 'native' | 'js'
  ): void;

  // Convenience methods
  emitLowBattery(deviceId: string, deviceName: string, level: number): void;
  emitAbnormalHeartRate(deviceId: string, hr: number, isHigh: boolean, threshold: number): void;
  emitConnectionLost(deviceId: string, reason: string): void;
  emitSyncComplete(count: number): void;
  emitSyncFailed(error: string, retryable: boolean, retryCount?: number): void;

  // History
  getHistory(limit?: number): SystemEvent[];
  getCriticalEvents(limit?: number): SystemEvent[];
}
```

**Usage Example:**

```typescript
import { eventBus, EVENT_TYPES } from '@/services/GlobalEventBus';

// Subscribe to specific event
const unsubBattery = eventBus.subscribe(EVENT_TYPES.LOW_BATTERY, (event) => {
  showLowBatteryAlert(event.data);
});

// Subscribe to category
const unsubHealth = eventBus.subscribeToCategory('health', (event) => {
  if (event.severity === 'critical') {
    showEmergencyModal(event);
  }
});

// Emit event
eventBus.emitAbnormalHeartRate('XX:XX', 180, true, 120);

// Cleanup
unsubBattery();
unsubHealth();
```

---

### 2.2 NotificationEngine

**File:** `services/NotificationEngine.ts`

**Purpose:** Quản lý Local Notifications và Alert Modals.

**Architecture:**
- **App Open (foreground)** → Emit to EventBus → Show Modal Alert
- **App Closed/Background** → Show Native Local Notification

**Notification Channels (Android):**

| Channel | Importance | Use Case |
|---------|------------|----------|
| `device_alerts` | HIGH | Battery, connection alerts |
| `health_alerts` | MAX | Critical health warnings |
| `sync_status` | DEFAULT | Sync progress |
| `system` | LOW | System notifications |

**Notification Templates:**

```typescript
const NOTIFICATION_TEMPLATES = {
  LOW_BATTERY: (deviceName: string, level: number) => ({ ... }),
  ABNORMAL_HEART_RATE: (heartRate: number, isHigh: boolean) => ({ ... }),
  CONNECTION_LOST: (deviceName: string) => ({ ... }),
  SYNC_COMPLETE: (count: number) => ({ ... }),
  SYNC_FAILED: (retryable: boolean) => ({ ... }),
  CRITICAL_ALERT: (message: string) => ({ ... }),
};
```

**Interface:**

```typescript
interface NotificationEngine {
  // Initialize (call on app start)
  initialize(): Promise<void>;

  // Show notification
  show(payload: NotificationPayload): Promise<string>;

  // Show using template
  showTemplate(
    template: keyof typeof NOTIFICATION_TEMPLATES,
    ...args: any[]
  ): Promise<string>;

  // Cancel
  cancel(notificationId: string): Promise<void>;
  cancelAll(): Promise<void>;

  // Badge (iOS)
  setBadge(count: number): Promise<void>;
  getBadge(): Promise<number>;

  // Event handlers
  onNotificationTap(callback: (notification: Notification) => void): () => void;
  onNotificationAction(callback: NotificationActionCallback): () => void;
}
```

**Usage Example:**

```typescript
import { notificationEngine } from '@/services/NotificationEngine';

// Initialize
await notificationEngine.initialize();

// Show notification
await notificationEngine.show({
  title: 'Low Battery',
  body: 'Device battery is below 10%',
  type: EVENT_TYPES.LOW_BATTERY,
  data: { deviceId: 'XX:XX' },
  priority: 'high',
});

// Or use template
await notificationEngine.showTemplate('LOW_BATTERY', 'Fitbit', 8);

// Handle tap
notificationEngine.onNotificationTap((notification) => {
  navigateToDevice(notification.data.deviceId);
});

// Handle actions
notificationEngine.onNotificationAction((notification, action) => {
  if (action.id === 'dismiss') {
    // User dismissed
  } else if (action.id === 'snooze') {
    // Snooze for 15 minutes
  }
});
```

---

## 3. Action Logger & Health Check

### 3.1 ActionLogger

**File:** `services/ActionLogger.ts`

**Purpose:** Hộp đen ghi lại mọi hành động của user và hệ thống.

**Log Categories:**

| Category | Description | Examples |
|----------|-------------|----------|
| `user_action` | User interactions | button_tap, device_connect, navigate |
| `system` | System events | service_start, sync_triggered |
| `performance` | Performance metrics | ble_read_time, api_latency |
| `error` | Errors and failures | connection_failed, sync_error |
| `network` | Network requests | api_request, response |

**Log Levels:**

- `debug` - Detailed debug info
- `info` - General info
- `warn` - Warnings
- `error` - Errors
- `critical` - Critical failures

**Interface:**

```typescript
interface ActionLogger {
  // Log methods
  logUserAction(action: string, data?: Record<string, any>): void;
  logSystemAction(action: string, data?: Record<string, any>): void;
  logPerformance(action: string, durationMs: number, data?: Record<string, any>): void;
  logError(action: string, error: Error | string, data?: Record<string, any>): void;
  logWarning(action: string, message: string, data?: Record<string, any>): void;
  logNetwork(action: string, request: any, response?: any, durationMs?: number): void;

  // Queries
  getRecentLogs(count?: number, filter?: LogFilter): LogEntry[];
  getLogsByCategory(category: LogCategory, limit?: number): LogEntry[];
  getErrorLogs(limit?: number): LogEntry[];
  getPerformanceLogs(limit?: number): LogEntry[];
  search(query: string, limit?: number): LogEntry[];

  // Stats
  getStats(): LogStats;

  // Management
  clearOldLogs(olderThanMs?: number): number;
  clearAll(): void;
  setEnabled(enabled: boolean): void;
  exportLogs(filter?: LogFilter): string;

  // Session
  getSessionId(): string;
  startNewSession(): void;

  // Subscribe
  onLog(callback: (entry: LogEntry) => void): () => void;
}
```

**Usage Example:**

```typescript
import { actionLogger } from '@/services/ActionLogger';

// Log user action
actionLogger.logUserAction('device:connect', {
  deviceId: 'XX:XX',
  deviceName: 'Fitbit',
});

// Log performance
const start = Date.now();
await fetchData();
actionLogger.logPerformance('ble:read', Date.now() - start);

// Log error
try {
  await connect();
} catch (error) {
  actionLogger.logError('ble:connect', error, { deviceId: 'XX:XX' });
}

// Query logs
const recentErrors = actionLogger.getErrorLogs(10);
const perfLogs = actionLogger.getPerformanceLogs(50);

// Search
const results = actionLogger.search('connection');

// Export for debugging
const logs = actionLogger.exportLogs({ level: 'error' });

// Stats
const stats = actionLogger.getStats();
console.log(`Total logs: ${stats.totalLogs}`);
console.log(`Errors in 24h: ${stats.recentErrors}`);
```

---

### 3.2 HealthCheckService

**File:** `services/HealthCheckService.ts`

**Purpose:** Giám sát trạng thái các services và auto-heal khi cần.

**Health Check Types:**

| Type | Description |
|------|-------------|
| `native_bridge` | Native modules responding |
| `ble_service` | BLE Foreground Service running |
| `healthconnect_sync` | Health Connect sync healthy |
| `data_sync` | Data sync worker scheduled |
| `network` | Network connectivity |
| `sqlite` | SQLite database accessible |

**Health Status:**

- `healthy` - All checks passed
- `degraded` - Some checks slow but passing
- `unhealthy` - Critical checks failed

**Interface:**

```typescript
interface HealthCheckService {
  // Start periodic checks
  start(config?: {
    intervalMs?: number;         // Default: 5 minutes
    timeoutMs?: number;          // Default: 30 seconds
    enabledChecks?: HealthCheckType[];
    onUnhealthy?: (report: HealthReport) => void;
    onRecovery?: (report: HealthReport) => void;
    autoHeal?: boolean;         // Default: true
  }): void;

  // Stop checks
  stop(): void;

  // Run check immediately
  checkNow(): Promise<HealthReport>;

  // Get last report
  getLastReport(): HealthReport | null;

  // Check specific service
  isHealthy(service: HealthCheckType): boolean;

  // Custom checks
  registerCheck(type: HealthCheckType, checkable: HealthCheckable): void;
  unregisterCheck(type: HealthCheckType): void;
}
```

**Usage Example:**

```typescript
import { healthCheckService } from '@/services/HealthCheckService';

// Start periodic health check
healthCheckService.start({
  intervalMs: 5 * 60 * 1000, // 5 minutes
  onUnhealthy: (report) => {
    console.log('Unhealthy services:', report.failedChecks);
    showAlert({
      title: 'Service Issue',
      message: `${report.failedChecks.length} service(s) not responding`,
    });
  },
  onRecovery: (report) => {
    console.log('Services recovered!');
    showToast('All services are healthy');
  },
});

// Manual check
const report = await healthCheckService.checkNow();
console.log(`Status: ${report.overallStatus}`);
console.log(`Failed: ${report.failedChecks}`);

// Check specific service
if (!healthCheckService.isHealthy('ble_service')) {
  // Restart BLE service
}

// Stop when logout
healthCheckService.stop();
```

---

## 4. Integration Flow

### 4.1 App Startup

```typescript
// App.tsx or useAppStarted hook
async function initializeApp() {
  // 1. Initialize Notification Engine
  await notificationEngine.initialize();

  // 2. Start Health Check
  healthCheckService.start({
    intervalMs: 5 * 60 * 1000,
    onUnhealthy: handleUnhealthy,
    onRecovery: handleRecovery,
  });

  // 3. Initialize BLE store (syncs with native)
  await useBleStore.getState().initialize();

  // 4. Initialize Health Connect store
  await useHealthConnectStore.getState().initialize();

  // 5. Schedule background sync
  await backgroundSyncService.scheduleSync();

  // 6. Setup Event Bus listeners
  setupEventBusListeners();

  // 7. Setup Network status listener
  setupNetworkListener();
}

function setupEventBusListeners() {
  // Low battery → show notification
  eventBus.subscribe(EVENT_TYPES.LOW_BATTERY, (event) => {
    notificationEngine.showTemplate('LOW_BATTERY', event.data.deviceName, event.data.batteryLevel);
  });

  // Abnormal heart rate → critical alert
  eventBus.subscribe(EVENT_TYPES.ABNORMAL_HEART_RATE, (event) => {
    notificationEngine.showTemplate('ABNORMAL_HEART_RATE', event.data.heartRate, event.data.isHigh);
  });
}

function setupNetworkListener() {
  // Use @react-native-community/netinfo
  NetInfo.addEventListener(state => {
    const isOnline = state.isConnected && state.isInternetReachable !== false;
    setNetworkStatus(isOnline);
  });
}
```

### 4.2 Sync Flow with Conflict Resolution

```typescript
async function syncData() {
  // 1. Get unsynced records from SQLite
  const unsynced = await SqliteModule.getUnsyncedBleReadings(100);

  // 2. Resolve conflicts
  const resolved = await conflictResolver.resolveForSync(unsynced);

  // 3. Build payload with resolved data
  const payload = buildPayload(resolved.map(r => r.resolved.resolvedData));

  // 4. Try to upload
  try {
    await apiClient.post('/processing/ingest/v1', payload);

    // 5. Mark as synced
    await SqliteModule.markBleReadingsSynced(resolved.map(r => r.resolved.id));

    // 6. Record server versions
    resolved.forEach(r => {
      conflictResolver.recordServerVersion(r.resolved.id, {
        recordId: r.resolved.id,
        timestamp: Date.now(),
        version: r.resolved.localVersion.version + 1,
        data: r.resolved.resolvedData,
      });
    });

    // 7. Emit success
    eventBus.emitSyncComplete(resolved.length);

  } catch (error) {
    // 8. Queue for retry if network error
    if (isNetworkError(error)) {
      for (const record of resolved) {
        await offlineQueue.enqueue({
          type: 'ble_reading',
          data: record.resolved.resolvedData,
        });
      }
    }

    // 9. Emit failure
    eventBus.emitSyncFailed(error.message, isRetryableError(error));
  }
}
```

### 4.3 Error Logging Flow

```typescript
// Middleware or HOC for all actions
function withLogging(action: string, fn: () => Promise<any>) {
  return async (...args) => {
    const start = Date.now();
    actionLogger.logUserAction(action, { args });

    try {
      const result = await fn(...args);
      actionLogger.logPerformance(action, Date.now() - start);
      return result;
    } catch (error) {
      actionLogger.logError(action, error);
      throw error;
    }
  };
}

// Usage
const connectDevice = withLogging('device:connect', async (deviceId: string) => {
  await NativeBleService.enableDevice(deviceId);
});

// Usage in component
await connectDevice('XX:XX:XX:XX:XX:XX');
```

---

## 5. File Structure

```
services/
├── OfflineQueueManager.ts        # Offline queue với retry logic
├── ConflictResolutionService.ts   # Conflict resolution policies
├── GlobalEventBus.ts             # Global event bus
├── NotificationEngine.ts         # Local notifications + modal alerts
├── ActionLogger.ts               # Action logging & telemetry
├── HealthCheckService.ts         # Health monitoring & auto-heal
├── BleRetryPolicy.ts             # Retry policy (existing)
└── BackgroundSyncService.ts      # Background sync (existing)
```

---

## 6. Debug Tools

Trong development mode, bạn có thể truy cập các debug tools qua `window.debugServices` hoặc `debugServices`.

### Debug Commands

```javascript
// Trong console của dev tools (React Native Debugger, Chrome DevTools)

// Kiểm tra health của tất cả services
debugServices.checkHealth()

// Xem trạng thái offline queue
debugServices.getQueueState()

// Xem recent logs
debugServices.getRecentLogs(50)

// Xem errors
debugServices.getErrors()

// Xem conflicts
debugServices.getConflicts()

// Retry failed queue items
debugServices.retryQueue()

// Clear failed queue
debugServices.clearFailedQueue()

// Export logs
debugServices.exportLogs()

// Emit event thủ công (để test)
debugServices.emitEvent('device:low_battery', {
  deviceId: 'XX:XX',
  deviceName: 'Test Device',
  batteryLevel: 5
})

// Xem event history
debugServices.getEventHistory(50)

// Xem tổng hợp stats
debugServices.stats()
```

### Exposed Services

```javascript
debugServices.eventBus      // GlobalEventBus
debugServices.offlineQueue  // OfflineQueueManager
debugServices.conflictResolver  // ConflictResolutionService
debugServices.actionLogger // ActionLogger
debugServices.healthCheckService // HealthCheckService
debugServices.notificationEngine // NotificationEngine
```

---

## 7. Dependencies

```json
{
  "@react-native-community/netinfo": "Required for network status detection"
}
```

---

## 8. TODO Checklist

- [x] Integrate `OfflineQueueManager` với SQLite
- [x] Integrate `NotificationEngine` với Expo Notifications
- [x] Setup `ActionLogger` với SQLite storage
- [x] Implement `HealthCheckService` với real checks
- [x] Setup debug tools cho dev mode
- [x] Implement `setSyncProcessor` trong _layout.tsx
- [x] Thêm SystemServicesStore cho SQLite persistence
- [ ] Setup crash reporting integration (optional)
- [ ] Add unit tests cho các services (optional)
