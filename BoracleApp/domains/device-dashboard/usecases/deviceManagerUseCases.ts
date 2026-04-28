import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { CAPABILITY_TAGS } from '@/domains/ble/adapters/gatt/capabilities';
import { UUID } from '@/domains/ble/adapters/gatt/shared';

import type {
  DeviceMetricKind,
  PermissionGuide,
  UnifiedDeviceSection,
  UnifiedDeviceSource,
} from '../models';

const METRIC_KIND_BY_UUID: Array<{ uuid: string; metric: DeviceMetricKind }> = [
  { uuid: UUID.HEART_RATE, metric: 'heart' },
  { uuid: UUID.PULSE_OXIMETER, metric: 'spo2' },
  { uuid: UUID.BLOOD_PRESSURE, metric: 'pressure' },
  { uuid: UUID.WEIGHT_SCALE, metric: 'steps' },
  { uuid: UUID.FITNESS_MACHINE, metric: 'steps' },
  { uuid: UUID.RUNNING_SPEED_CADENCE, metric: 'steps' },
  { uuid: UUID.HEALTH_THERMOMETER, metric: 'temperature' },
  { uuid: UUID.BATTERY, metric: 'battery' },
];

const METRIC_KIND_BY_PAYLOAD: Record<string, DeviceMetricKind> = {
  HEART_RATE: 'heart',
  RESTING_HEART_RATE: 'heart',
  WALKING_HEART_RATE_AVERAGE: 'heart',
  STEP_COUNT: 'steps',
  STEPS: 'steps',
  DISTANCE: 'steps',
  DISTANCE_WALKING_RUNNING: 'steps',
  DISTANCE_CYCLING: 'steps',
  BLOOD_PRESSURE: 'pressure',
  BLOOD_PRESSURE_SYSTOLIC: 'pressure',
  BLOOD_PRESSURE_DIASTOLIC: 'pressure',
  SPO2: 'spo2',
  OXYGEN_SATURATION: 'spo2',
  SLEEP: 'sleep',
  SLEEP_ASLEEP: 'sleep',
  BATTERY: 'battery',
  ACTIVE_ENERGY_BURNED: 'calories',
  CALORIES: 'calories',
  TEMPERATURE: 'temperature',
};

export function buildSections(
  activeSources: UnifiedDeviceSource[],
  availableSources: UnifiedDeviceSource[],
  language: string,
  myDevicesSources?: UnifiedDeviceSource[]
): UnifiedDeviceSection[] {
  const sections: UnifiedDeviceSection[] = [];

  // My Devices section - always show first if there are registered devices
  if (myDevicesSources && myDevicesSources.length > 0) {
    sections.push({
      key: 'my-devices',
      title: language === 'vi' ? 'Thiết bị của tôi' : 'My Devices',
      subtitle:
        language === 'vi'
          ? 'Các thiết bị đã đăng ký và trạng thái kết nối hiện tại.'
          : 'Your registered devices and current connection status.',
      data: myDevicesSources,
    });
  }

  // Active Sources section - currently connected devices
  if (activeSources.length > 0) {
    sections.push({
      key: 'active',
      title: language === 'vi' ? 'Đang kết nối' : 'Active Connections',
      subtitle:
        language === 'vi'
          ? 'Thiết bị BLE đang kết nối và nền tảng sức khỏe đã bật.'
          : 'Connected BLE devices and enabled health platforms.',
      data: activeSources,
    });
  }

  // Available Integrations section
  if (availableSources.length > 0) {
    sections.push({
      key: 'available',
      title: language === 'vi' ? 'Thêm thiết bị mới' : 'Add New Device',
      subtitle:
        language === 'vi'
          ? 'Quét thiết bị BLE mới hoặc kết nối nền tảng sức khỏe.'
          : 'Scan for new BLE devices or connect health platforms.',
      data: availableSources,
    });
  }

  return sections;
}

export function deriveBleMetricKinds(serviceUUIDs: string[], payloads: BoraclePayload[]): DeviceMetricKind[] {
  const result = new Set<DeviceMetricKind>();
  for (const entry of METRIC_KIND_BY_UUID) {
    if (serviceUUIDs.some((uuid) => uuid.toLowerCase() === entry.uuid.toLowerCase())) {
      result.add(entry.metric);
    }
  }

  for (const payload of payloads) {
    const kind = METRIC_KIND_BY_PAYLOAD[String(payload.metric_type)];
    if (kind) {
      result.add(kind);
    }
  }

  if (result.size === 0) {
    const matchedTags = CAPABILITY_TAGS.filter((tag) =>
      tag.serviceUUIDs.some((uuid) => serviceUUIDs.some((serviceUuid) => serviceUuid.toLowerCase() === uuid.toLowerCase()))
    );
    for (const tag of matchedTags) {
      if (tag.id.includes('heart')) result.add('heart');
      if (tag.id.includes('pressure')) result.add('pressure');
      if (tag.id.includes('spo2')) result.add('spo2');
      if (tag.id.includes('fitness') || tag.id.includes('running') || tag.id.includes('cycling')) result.add('steps');
      if (tag.id.includes('battery')) result.add('battery');
    }
  }

  return Array.from(result).slice(0, 4);
}

export function deriveMetricKindsFromPayloads(metricTypes: string[]): DeviceMetricKind[] {
  const result = new Set<DeviceMetricKind>();
  for (const metricType of metricTypes) {
    const kind = METRIC_KIND_BY_PAYLOAD[metricType];
    if (kind) {
      result.add(kind);
    }
  }
  return Array.from(result).slice(0, 4);
}

export function deriveBatteryLevel(payloads: BoraclePayload[]): number | null {
  const batteryPayload = payloads.find((payload) => String(payload.metric_type) === 'BATTERY');
  if (!batteryPayload) return null;
  const rawValue = batteryPayload.payload?.value;
  const numericValue = typeof rawValue === 'number' ? rawValue : Number(rawValue);
  return Number.isFinite(numericValue) ? Math.round(numericValue) : null;
}

export function deriveSparkline(payloads: BoraclePayload[]): number[] {
  return payloads
    .filter((payload) => typeof payload.payload?.value === 'number' && String(payload.metric_type) !== 'BATTERY')
    .slice(0, 20)
    .reverse()
    .map((payload) => Number(payload.payload?.value))
    .filter((value) => Number.isFinite(value));
}

export function mapBleErrorMessage(rawError: string | null | undefined, language: string): string | null {
  if (!rawError) return null;
  const normalized = rawError.toLowerCase();
  if (normalized.includes('pin') || normalized.includes('passkey') || normalized.includes('pairing')) {
    return language === 'vi' ? 'Sai ma PIN hoac thiet bi tu choi ghep doi.' : 'Incorrect PIN or the device rejected the pairing handshake.';
  }
  if (normalized.includes('range') || normalized.includes('timeout') || normalized.includes('133')) {
    return language === 'vi' ? 'Thiet bi qua xa hoac ket noi bi timeout. Hay dua thiet bi lai gan hon.' : 'The device is too far away or the connection timed out. Move it closer and retry.';
  }
  if (normalized.includes('bluetooth') || normalized.includes('powered off') || normalized.includes('turn on')) {
    return language === 'vi' ? 'Bluetooth chua bat. Hay bat Bluetooth va quyen he thong truoc khi ket noi.' : 'Bluetooth is off. Turn Bluetooth and the required system permissions back on before pairing.';
  }
  return rawError;
}

export function buildPermissionGuide(
  sourceKind: 'healthkit' | 'healthconnect',
  language: string
): PermissionGuide {
  if (sourceKind === 'healthkit') {
    return {
      sourceKind,
      title: language === 'vi' ? 'Apple Health da bi tu choi quyen' : 'Apple Health access was denied',
      body:
        language === 'vi'
          ? 'Ung dung khong the tu xin lai quyen neu ban da tu choi truoc do. Hay vao Settings > Privacy > Health > Boracle de bat lai quyen thu cong.'
          : 'The app cannot re-request access after a prior denial. Open Settings > Privacy > Health > Boracle and enable the permissions manually.',
      settingsLabel: language === 'vi' ? 'Mo Settings > Privacy' : 'Open Settings > Privacy',
    };
  }

  return {
    sourceKind,
    title: language === 'vi' ? 'Health Connect chua duoc cap quyen' : 'Health Connect permissions are disabled',
    body:
      language === 'vi'
        ? 'Neu dialog quyen da bi bo qua hoac tu choi, hay vao Settings > Privacy > Health Connect de cap lai quyen cho Boracle roi quay tro lai app.'
        : 'If the permission dialog was dismissed or denied, open Settings > Privacy > Health Connect and restore Boracle access, then come back to the app.',
    settingsLabel: language === 'vi' ? 'Mo Settings > Privacy' : 'Open Settings > Privacy',
  };
}

export function formatAgo(timestamp: number | null | undefined, language: string): string {
  if (!timestamp) return language === 'vi' ? 'Chua dong bo' : 'Not synced yet';
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return language === 'vi' ? `${seconds}s truoc` : `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return language === 'vi' ? `${minutes}p truoc` : `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return language === 'vi' ? `${hours}h truoc` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return language === 'vi' ? `${days} ngay truoc` : `${days}d ago`;
}

export function getBleSignalLabel(rssi: number | null | undefined, language: string): string {
  if (rssi == null) {
    return language === 'vi' ? 'Khong ro' : 'Unknown';
  }
  if (rssi >= -60) {
    return language === 'vi' ? 'Manh' : 'Strong';
  }
  if (rssi >= -75) {
    return language === 'vi' ? 'On dinh' : 'Stable';
  }
  return language === 'vi' ? 'Yeu' : 'Weak';
}