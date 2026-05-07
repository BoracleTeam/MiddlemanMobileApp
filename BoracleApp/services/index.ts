/**
 * services/index.ts
 *
 * Central export cho tất cả system services.
 * Import từ đây thay vì import trực tiếp từ file.
 */

export {
  expoSqliteService,
  type PayloadRecord,
  type UnsyncedPayload,
  type BleReading,
} from './ExpoSqliteService';

export {
  offlineQueue,
  offlineQueueManager,
  onQueueStateChanged,
  setNetworkStatus,
  setSyncProcessor,
  type EnqueueOptions,
  type QueuedItem,
  type QueuedItemType,
  type QueuedItemStatus,
  type QueueState,
} from './OfflineQueueManager';

export {
  conflictResolver,
  onConflictDetected,
  type ConflictPolicy,
  type ConflictRecord,
  type ConflictResolutionResult,
  type ConflictStatus,
  type ServerVersion,
} from './ConflictResolutionService';

export {
  eventBus,
  EVENT_TYPES,
  type SystemEvent,
  type EventCategory,
  type AlertSeverity,
  type LowBatteryEvent,
  type AbnormalHeartRateEvent,
  type SyncCompleteEvent,
  type SyncFailedEvent,
  type ConnectionLostEvent,
} from './GlobalEventBus';

export {
  notificationEngine,
  NOTIFICATION_TEMPLATES,
  type NotificationPayload,
  type NotificationPriority,
  type NotificationChannel,
  type Notification,
  type NotificationAction,
} from './NotificationEngine';

export {
  actionLogger,
  type LogEntry,
  type LogLevel,
  type LogCategory,
  type LogFilter,
  type LogStats,
} from './ActionLogger';

export {
  healthCheckService,
  type HealthCheckResult,
  type HealthReport,
  type HealthStatus,
  type HealthCheckConfig,
  type HealthCheckType,
  type HealthCheckable,
} from './HealthCheckService';

export {
  bleRetryPolicy,
  classifyBleError,
  type RetryStrategy,
  type RetryOptions,
  type RetryResult,
  type BleErrorCategory,
  type BleErrorInfo,
} from './BleRetryPolicy';

export {
  backgroundSyncService,
  onSyncStateChanged,
  useSyncState,
  type SyncServiceStatus,
  type SyncState,
  type SyncStateEvent,
} from './BackgroundSyncService';
