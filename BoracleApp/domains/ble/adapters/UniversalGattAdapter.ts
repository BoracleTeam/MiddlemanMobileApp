/**
 * UniversalGattAdapter.ts
 *
 * Adapter để decode BLE GATT data.
 * NOTE: Native layer (Android/iOS) giờ handle việc đọc và monitor GATT characteristics.
 * Adapter này chỉ còn cần cho việc decode payload.
 * 
 * Sử dụng NativeBleService thay vì react-native-ble-plx.
 */

import {
  GattRegistryByService,
  normalizeUuid,
  type BoraclePayload,
  type DecoderContext,
} from '@/domains/ble/adapters/GattRegistry';

/**
 * Decode a raw BLE value using the GattRegistry rules.
 * This is a pure-JS decode function that can be used without ble-plx.
 */
export function decodeBleValue(
  deviceId: string,
  deviceName: string | null,
  serviceUuid: string,
  characteristicUuid: string,
  rawValue: string // base64 encoded
): BoraclePayload | null {
  const ctx: DecoderContext = {
    deviceId,
    deviceName,
    serviceUuid,
    characteristicUuid,
    sensorType: characteristicUuid,
    vendorMetricKey: characteristicUuid,
  };

  const serviceRule = GattRegistryByService.get(normalizeUuid(serviceUuid));
  if (!serviceRule) return null;

  const charRule = serviceRule.characteristics.find(
    (it) => normalizeUuid(it.characteristicUUID) === normalizeUuid(characteristicUuid)
  );
  if (!charRule) return null;

  return charRule.decode(rawValue, ctx);
}

export class UniversalGattAdapter {
  // Stub - Native layer handles GATT now
  // Keep for compatibility but all methods are no-ops

  private subscriptionsByDevice = new Map<string, Array<{ remove: () => void }>>();

  /**
   * Attach to a device - STUB
   * Native layer handles GATT attachment now
   */
  async attachToDevice(
    device: { id: string; name?: string | null },
    _onPayload: (payload: BoraclePayload) => void,
    _onLog?: (line: string) => void
  ): Promise<void> {
    console.log('[UniversalGattAdapter] attachToDevice - Native handles GATT');
    // Native Foreground Service handles:
    // 1. Service discovery
    // 2. Characteristic reading
    // 3. Characteristic monitoring (notify/indicate)
    // 4. Data decoding
    // This JS adapter is no longer needed for GATT operations.
  }

  /**
   * Decode a raw BLE value - pure JS helper
   */
  decodeValue(
    deviceId: string,
    deviceName: string | null,
    serviceUuid: string,
    characteristicUuid: string,
    rawValue: string
  ): BoraclePayload | null {
    return decodeBleValue(deviceId, deviceName, serviceUuid, characteristicUuid, rawValue);
  }

  /**
   * Detach from a device - STUB
   */
  detachDevice(deviceId: string): void {
    console.log('[UniversalGattAdapter] detachDevice:', deviceId);
    const subscriptions = this.subscriptionsByDevice.get(deviceId);
    if (!subscriptions) return;
    for (const subscription of subscriptions) {
      subscription.remove();
    }
    this.subscriptionsByDevice.delete(deviceId);
  }

  /**
   * Detach from all devices - STUB
   */
  detachAll(): void {
    console.log('[UniversalGattAdapter] detachAll');
    for (const subscriptions of this.subscriptionsByDevice.values()) {
      for (const subscription of subscriptions) {
        subscription.remove();
      }
    }
    this.subscriptionsByDevice.clear();
  }
}
