import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import type { DiscoveredDevice } from '@/domains/ble/hooks/useBleEdgeStream';

import type {
  UnifiedDeviceSection,
  UnifiedDeviceSource,
} from '../models';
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
  buildSections(activeSources: UnifiedDeviceSource[], availableSources: UnifiedDeviceSource[], language: string): UnifiedDeviceSection[];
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
        };
      });
    },
    getPlatformSources(items) {
      return items.map((item) => ({
        ...item,
        metricKinds: deriveMetricKindsFromPayloads(item.metricTypes),
      }));
    },
    buildSections(activeSources, availableSources, language) {
      return buildSections(activeSources, availableSources, language);
    },
  };
}