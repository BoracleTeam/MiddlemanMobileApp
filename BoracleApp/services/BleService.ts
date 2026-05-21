/**
 * BleService.ts
 * Stub version - no native module dependencies
 */

export interface HealthObservationRecord {
  id: string;
  deviceId: string;
  metricKey: string;
  value: number;
  unit: string;
  timestamp: number;
  createdAt: number;
  synced: boolean;
}

export interface NativePayloadRecord {
  id: string;
  device_id: string;
  device_name: string | null;
  metric_type: string;
  payload_json: string;
  unit: string | null;
  timestamp: number;
  user_id: string | null;
  retry_count: number;
}

export interface BoraclePayload {
  device_id: string;
  device_name?: string | null;
  metric_type: string;
  payload: object;
  unit?: string;
  timestamp: number;
  user_id?: string;
}

export interface ResolvedPointRecord {
  id: number;
  metric_key: string;
  value: number;
  source: string;
  note: string | null;
  confidence_score: number;
  quality: string | null;
  resolution_reason: string | null;
  timestamp: number;
  bucket: number;
  resolution_rank: number;
  source_ids: string;
  updated_at: number;
  created_at: number | null;
}

export interface AnalyticsRow {
  metric_key: string;
  period_type: 'HOUR' | 'DAY';
  period_start: number;
  avg_value: number | null;
  min_value: number | null;
  max_value: number | null;
  count: number;
  top_source: string | null;
  confidence_score: number | null;
  quality: string | null;
  source_breakdown: string | null;
  updated_at: number;
}

export interface DownsampleStateRecord {
  metric_key: string;
  period_type: 'HOUR' | 'DAY';
  last_processed_ts: number;
  processed_count: number;
  status: 'idle' | 'running' | 'error';
  updated_at: number;
}

export interface DeviceRecord {
  device_id: string;
  device_type: string;
  manufacturer: string | null;
  name: string | null;
  mode: DeviceMode;
  is_enabled: boolean;
  is_deleted: boolean;
  last_connected: number | null;
  last_seen: number | null;
  total_readings: number;
  created_at: number;
}

export type DeviceMode = 'BLE' | 'HEALTH_CONNECT' | 'HEALTH_KIT' | 'MANUAL';

export const VIRTUAL_DEVICE_IDS = {
  HEALTH_CONNECT: 'healthconnect:android',
  HEALTH_KIT: 'HEALTH_KIT',
  MANUAL: 'MANUAL_ENTRY',
};

export type VirtualDeviceType = 'HEALTH_CONNECT' | 'HEALTH_KIT' | 'MANUAL';

export interface RegisteredDeviceRecord {
  id: string;
  last_known_ble_id: string | null;
  serial_number: string | null;
  name: string;
  source_type: string;
  registered_at: number;
  last_connected_at: number | null;
  server_id: string | null;
  synced_at: number | null;
  enabled: number;
}

export interface HealthPlatformRecord {
  id: string;
  name: string;
  source_type: string;
  enabled: number;
  last_sync_at: number | null;
  registered_at: number;
  user_id: string;
}

export interface UserProfileRecord {
  scope: string;
  full_name: string;
  email: string;
  phone_number: string | null;
  avatar_uri: string | null;
  gender: string | null;
  date_of_birth: string | null;
  height: number | null;
  weight: number | null;
  goal: string | null;
  password_hash: string | null;
  role: string;
  last_sign_in_at: number | null;
  updated_at: number;
}

export interface OfflineQueueItem {
  id: string;
  type: string;
  data: string;
  timestamp: number;
  retry_count: number;
  max_retries: number;
  status: string;
  last_error: string | null;
  created_at: string;
}

export interface SyncConflict {
  id: string;
  local_data: string | null;
  local_timestamp: number | null;
  local_version: number | null;
  server_data: string | null;
  server_timestamp: number | null;
  server_version: number | null;
  status: string;
  policy: string | null;
  resolved_at: number | null;
  resolved_data: string | null;
}

export interface ActionLog {
  id: string;
  timestamp: number;
  level: string;
  category: string;
  action: string;
  data: string | null;
  duration_ms: number | null;
  error_message: string | null;
  session_id: string | null;
}

export interface TableStats {
  table: string;
  row_count: number;
  oldest_ts: number | null;
  newest_ts: number | null;
}

// BleService stub
const BleServiceProto = {
  async init() {},
  isAvailable() { return false; },
  async getObservationsForChart() { return []; },
  async getLatestObservation() { return null; },
  async getUnsyncedCount() { return 0; },
  async getTotalCount() { return 0; },
  async getUnsyncedPayloads() { return []; },
  async markSynced() { return 0; },
  async getPayloadsInRange() { return []; },
  async getResolvedPointsForChart() { return []; },
  async getLastResolvedTimestamp() { return null; },
  async upsertResolvedPoint() { return false; },
  async findPreviousStablePoint() { return null; },
  async getAnalyticsRows() { return []; },
  async upsertAnalyticsRow() { return false; },
  async deleteOldResolvedPoints() { return 0; },
  async deleteOldHourlyAnalytics() { return 0; },
  async getDownsampleState() { return null; },
  async upsertDownsampleState() { return false; },
  async getAllDevices() { return []; },
  async getDevicesByMode() { return []; },
  async getDeviceById() { return null; },
  async upsertDevice() { return false; },
  async deleteDevice() { return false; },
  async setDeviceEnabled() { return false; },
  async updateDeviceLastConnected() { return false; },
  async getEnabledDevices() { return []; },
  async getRegisteredDevices() { return []; },
  async upsertRegisteredDevice() { return false; },
  async deleteRegisteredDevice() { return false; },
  async getHealthPlatforms() { return []; },
  async upsertHealthPlatform() { return false; },
  async deleteHealthPlatform() { return false; },
  async setHealthPlatformEnabled() { return false; },
  async updateHealthPlatformSync() { return false; },
  async getUserProfile() { return null; },
  async upsertUserProfile() { return false; },
  async deleteUserProfile() { return false; },
  async saveOfflineQueueItem() { return false; },
  async getPendingOfflineQueueItems() { return []; },
  async updateOfflineQueueItemStatus() { return false; },
  async deleteOfflineQueueItem() { return false; },
  async clearCompletedOfflineQueueItems() { return 0; },
  async getOfflineQueueCounts() { return { pending: 0, failed: 0, completed: 0 }; },
  async saveSyncConflict() { return false; },
  async getPendingSyncConflicts() { return []; },
  async resolveSyncConflict() { return false; },
  async clearOldSyncConflicts() { return 0; },
  async saveActionLog() { return false; },
  async getRecentActionLogs() { return []; },
  async getErrorLogs() { return []; },
  async clearOldActionLogs() { return 0; },
  async getActionLogCountsByLevel() { return {}; },
  async getTableStats() { return []; },
  async batchInsert() { return 0; },
  async insertBlePayloads() { return 0; },
  async cleanupSynced() { return 0; },
  async deleteByDeviceId() { return 0; },
  async databaseExists() { return true; },
  async executeSql() { return []; },
};

function createBleService() {
  return Object.assign({}, BleServiceProto);
}

export const bleService = createBleService();
export default bleService;
