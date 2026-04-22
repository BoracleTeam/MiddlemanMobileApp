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
};

export type UnifiedDeviceSection = {
  key: 'active' | 'available';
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