export type DeviceMetricKind =
  | 'heart'
  | 'steps'
  | 'sleep'
  | 'spo2'
  | 'pressure'
  | 'temperature'
  | 'calories'
  | 'battery';

export type UnifiedSourceKind =
  | 'ble'
  | 'healthkit'
  | 'healthconnect'
  | 'garmin'
  | 'strava';

export type UnifiedSourceStatus = 'active' | 'available' | 'connecting' | 'syncing' | 'disabled' | 'error';

export type UnifiedDeviceSource = {
  id: string;
  bleId?: string | null; // BLE address (MAC/UUID) used for BLE connect/disconnect; null if disconnected
  kind: UnifiedSourceKind;
  title: string;
  subtitle: string;
  description: string;
  status: UnifiedSourceStatus;
  actionLabel: string;
  metricKinds: DeviceMetricKind[];
  disabled?: boolean;
  batteryLevel?: number | null;
  signalStrength?: number | null;
  lastSyncAt?: number | null;
  sparkline?: number[];
  errorMessage?: string | null;
  supportNote?: string | null;
  longPressHint?: string | null;
  // My Devices specific fields
  lastSeenAt?: number | null;      // Timestamp when device was last seen (for disconnected devices)
  connectionState?: 'connected' | 'disconnected' | 'connecting' | 'syncing';
  deviceType?: 'ble' | 'wearable' | 'health_platform';
  enabled?: boolean;                // Whether sync is enabled (true) or paused (false)
};

export type UnifiedDeviceSection = {
  key: 'active' | 'available' | 'my-devices';
  title: string;
  subtitle: string;
  data: UnifiedDeviceSource[];
};

export type DiscoveryDevice = {
  id: string;
  name: string;
  subtitle: string;
  metricKinds: DeviceMetricKind[];
  signalStrength?: number | null;
  isConnected?: boolean;
};

export type PermissionGuide = {
  sourceKind: Extract<UnifiedSourceKind, 'healthkit' | 'healthconnect'>;
  title: string;
  body: string;
  settingsLabel: string;
};