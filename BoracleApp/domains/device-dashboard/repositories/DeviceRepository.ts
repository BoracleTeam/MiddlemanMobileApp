import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import type { DiscoveredDevice } from '@/domains/ble/hooks/useBleEdgeStream';

import type {
  UnifiedDeviceSection,
  UnifiedDeviceSource,
} from '../models';
import type { RegisteredDevice } from '../services/DevicePersistenceService';
import {
  buildSections,
  deriveBatteryLevel,
  deriveBleMetricKinds,
  deriveSparkline,
  deriveMetricKindsFromPayloads,
} from '../usecases/deviceManagerUseCases';

type BleSnapshotInput = {
  connectedDeviceIds: string[];
  scanList: DiscoveredDevice[];
  payloadLog: BoraclePayload[];
};

type PlatformSnapshotInput = Pick<
  UnifiedDeviceSource,
  'id' | 'kind' | 'title' | 'subtitle' | 'description' | 'status' | 'actionLabel' | 'lastSyncAt' | 'disabled' | 'errorMessage' | 'supportNote' | 'longPressHint'
> & {
  metricTypes: string[];
  sparkline?: number[];
};

export interface DeviceRepository {
  getBleActiveSources(overridesByDeviceId?: Record<string, Partial<UnifiedDeviceSource>>): UnifiedDeviceSource[];
  getPlatformSources(items: PlatformSnapshotInput[]): UnifiedDeviceSource[];
  buildSections(activeSources: UnifiedDeviceSource[], availableSources: UnifiedDeviceSource[], language: string, myDevicesSources?: UnifiedDeviceSource[]): UnifiedDeviceSection[];
  buildMyDevicesSources(
    registeredDevices: RegisteredDevice[],
    connectedDeviceIds: string[],
    connectingDeviceIds: string[],
    scanList: DiscoveredDevice[],
    payloadLog: BoraclePayload[],
    language: string,
    healthConnectAuthorized?: boolean,
    healthKitAuthorized?: boolean,
  ): UnifiedDeviceSource[];
}

export function createDeviceRepository(bleSnapshot: BleSnapshotInput): DeviceRepository {
  return {
    getBleActiveSources(overridesByDeviceId) {
      return bleSnapshot.connectedDeviceIds.map((deviceId) => {
        const connectedDevice = bleSnapshot.scanList.find((device) => device.id === deviceId);
        const payloads = bleSnapshot.payloadLog.filter((payload) => payload.device_id === deviceId);
        const overrides = overridesByDeviceId?.[deviceId] ?? {};

        return {
          id: connectedDevice?.id ?? deviceId,
          kind: 'ble' as const,
          title: connectedDevice?.name || connectedDevice?.localName || 'BLE Sensor',
          subtitle: connectedDevice?.id ?? deviceId,
          description: overrides.description ?? '',
          status: overrides.status ?? 'active',
          actionLabel: overrides.actionLabel ?? 'Disconnect',
          metricKinds: deriveBleMetricKinds(connectedDevice?.serviceUUIDs ?? [], payloads),
          batteryLevel: deriveBatteryLevel(payloads),
          signalStrength: connectedDevice?.rssi ?? null,
          sparkline: deriveSparkline(payloads),
          lastSyncAt: overrides.lastSyncAt,
          errorMessage: overrides.errorMessage,
          supportNote: overrides.supportNote,
          longPressHint: overrides.longPressHint,
          connectionState: 'connected' as const,
        };
      });
    },
    getPlatformSources(items) {
      return items.map((item) => ({
        ...item,
        metricKinds: deriveMetricKindsFromPayloads(item.metricTypes),
      }));
    },
    buildSections(activeSources, availableSources, language, myDevicesSources) {
      return buildSections(activeSources, availableSources, language, myDevicesSources);
    },
    buildMyDevicesSources(registeredDevices, connectedDeviceIds, connectingDeviceIds, scanList, payloadLog, language, healthConnectAuthorized, healthKitAuthorized) {
      const vi = language === 'vi';

      return registeredDevices.map((device) => {
        // isBleConnected: check both Serial (id) and MAC (lastKnownBleId)
        const isBleConnected =
          connectedDeviceIds.includes(device.id) ||
          (device.lastKnownBleId != null && connectedDeviceIds.includes(device.lastKnownBleId));
        const isConnecting =
          connectingDeviceIds.includes(device.id) ||
          (device.lastKnownBleId != null && connectingDeviceIds.includes(device.lastKnownBleId));
        // HealthConnect/HealthKit are "connected" if authorized
        const isHealthConnected = device.sourceType === 'healthconnect' && healthConnectAuthorized
          || device.sourceType === 'healthkit' && healthKitAuthorized;
        const isConnected = isBleConnected || isHealthConnected;

        // bleId for connect/disconnect: prefer MAC if connected, else lastKnownBleId, else null
        const activeBleId = isBleConnected
          ? (connectedDeviceIds.includes(device.id) ? device.id : (device.lastKnownBleId ?? null))
          : device.lastKnownBleId;
        const scannedDevice = scanList.find((d) =>
          d.id === device.id ||
          (device.lastKnownBleId != null && d.id === device.lastKnownBleId)
        );
        const payloads = payloadLog.filter((p) =>
          p.device_id === device.id ||
          (device.lastKnownBleId != null && p.device_id === device.lastKnownBleId)
        );

        // Determine connection state
        let connectionState: UnifiedDeviceSource['connectionState'];
        let status: UnifiedDeviceSource['status'];
        const isHealthPlatform = device.sourceType === 'healthkit' || device.sourceType === 'healthconnect';
        // Treat undefined enabled as true (legacy devices, default to enabled)
        const isDeviceEnabled = device.enabled !== false;

        if (isConnecting) {
          connectionState = 'disconnected';
          status = 'connecting';
        } else if (isConnected) {
          connectionState = 'connected';
          status = 'active';
        } else if (isHealthPlatform && !isDeviceEnabled) {
          // Health platforms: if explicitly disabled, show as disabled (not "out of range")
          connectionState = 'disconnected';
          status = 'disabled';
        } else {
          connectionState = 'disconnected';
          status = 'available';
        }

        // Build metric kinds. Always derive from sourceType as the primary signal;
        // fall back to scanned serviceUUIDs and live payloads only when available.
        // This prevents metric icons from vanishing when disconnect clears payloadLog.
        let metricKinds: DeviceMetricKind[] = [];
        if (device.sourceType === 'healthkit') {
          metricKinds = ['heart', 'steps', 'sleep'];
        } else if (device.sourceType === 'healthconnect') {
          metricKinds = ['heart', 'steps', 'spo2'];
        } else {
          // BLE: derive from service UUIDs + live payloads
          metricKinds = deriveBleMetricKinds(scannedDevice?.serviceUUIDs ?? [], payloads);
        }

        return {
          id: device.id,
          bleId: activeBleId,
          kind: device.sourceType as UnifiedDeviceSource['kind'],
          title: device.name,
          subtitle: device.lastKnownBleId ?? device.id,
          description: isHealthPlatform
            ? (isDeviceEnabled
                ? (vi ? 'Đang đồng bộ dữ liệu sức khỏe theo nền tảng.' : 'Syncing health data from the platform.')
                : (vi ? 'Đã tạm dừng đồng bộ. Bật toggle để tiếp tục.' : 'Sync paused. Toggle on to resume.'))
            : (isConnecting
                ? (vi ? 'Đang tìm kiếm và kết nối thiết bị...' : 'Searching for and connecting to the device...')
                : isConnected
                  ? (vi ? 'Đang kết nối và stream dữ liệu theo thời gian thực.' : 'Connected and streaming live data.')
                  : (vi ? 'Thiết bị hiện không trong tầm hoặc đã tắt nguồn.' : 'Device is currently out of range or powered off.')),
          status,
          actionLabel: isHealthPlatform
            ? (vi ? 'Đồng bộ' : 'Sync')
            : (isConnecting
                ? (vi ? 'Đang kết nối...' : 'Connecting...')
                : isConnected
                  ? (vi ? 'Ngắt kết nối' : 'Disconnect')
                  : (vi ? 'Kết nối lại' : 'Reconnect')),
          metricKinds,
          batteryLevel: isHealthPlatform ? undefined : deriveBatteryLevel(payloads),
          signalStrength: isHealthPlatform ? undefined : (scannedDevice?.rssi ?? null),
          sparkline: isConnected && !isHealthPlatform ? deriveSparkline(payloads) : undefined,
          lastSyncAt: device.lastConnectedAt,
          lastSeenAt: device.lastConnectedAt,
          errorMessage: null,
          supportNote: isHealthPlatform
            ? (vi ? 'Nhấn "Đồng bộ" để lấy dữ liệu hiện tại.' : 'Press "Sync" to fetch current data.')
            : (isConnected
                ? (vi ? 'Nhấn giữ để refresh stream nếu cần.' : 'Long press to refresh the stream if needed.')
                : (vi ? 'Thử đưa thiết bị lại gần hoặc bật nguồn.' : 'Try moving the device closer or turning it on.')),
          longPressHint: isHealthPlatform
            ? undefined
            : (isConnected
                ? (vi ? 'Nhấn giữ để re-sync preview' : 'Long press to re-sync preview')
                : (vi ? 'Nhấn để thử kết nối lại' : 'Press to attempt reconnection')),
          connectionState,
          deviceType: device.sourceType === 'ble' ? 'ble'
            : device.sourceType === 'healthkit' || device.sourceType === 'healthconnect' ? 'health_platform'
            : 'wearable',
          enabled: device.enabled,
        };
      });
    },
  };
}