import type { Characteristic, Device, Subscription } from 'react-native-ble-plx';
import {
  GattRegistryByService,
  normalizeUuid,
  type BoraclePayload,
  type DecoderContext,
} from '@/domains/ble/adapters/GattRegistry';

export class UniversalGattAdapter {
  private subscriptions: Subscription[] = [];

  private isBenignNotifyError(error: unknown): boolean {
    const message = String(error).toLowerCase();
    return message.includes('operation was cancelled') || message.includes('cancelled') || message.includes('disconnected');
  }

  async attachToDevice(
    device: Device,
    onPayload: (payload: BoraclePayload) => void,
    onLog?: (line: string) => void
  ) {
    const services = await device.services();

    for (const svc of services) {
      const rule = GattRegistryByService.get(normalizeUuid(svc.uuid));
      if (!rule) continue;
      const chars = await device.characteristicsForService(svc.uuid);
      const byUUID = new Map(chars.map((c) => [normalizeUuid(c.uuid), c]));
      for (const charRule of rule.characteristics) {
        const c = byUUID.get(normalizeUuid(charRule.characteristicUUID));
        if (!c) continue;
        const ctx: DecoderContext = {
          deviceId: device.id,
          deviceName: device.name ?? device.localName ?? null,
          serviceUuid: svc.uuid,
          characteristicUuid: c.uuid,
          sensorType: c.uuid,
          vendorMetricKey: charRule.characteristicUUID,
        };
        if (charRule.mode === 'read') {
          await this.safeReadAndDecode(device, svc.uuid, c, ctx, onPayload, onLog);
        } else {
          this.safeMonitorAndDecode(device, svc.uuid, c, ctx, onPayload, onLog);
        }
      }
    }
  }

  private async safeReadAndDecode(
    device: Device,
    serviceUUID: string,
    c: Characteristic,
    ctx: DecoderContext,
    onPayload: (payload: BoraclePayload) => void,
    onLog?: (line: string) => void
  ) {
    try {
      const serviceRule = GattRegistryByService.get(normalizeUuid(serviceUUID));
      const charRule = serviceRule?.characteristics.find((it) => normalizeUuid(it.characteristicUUID) === normalizeUuid(c.uuid));
      if (!charRule) return;
      const read = await device.readCharacteristicForService(serviceUUID, c.uuid);
      if (!read.value) return;
      const payload = charRule.decode(read.value, ctx);
      if (payload) onPayload(payload);
    } catch (e) {
      onLog?.(`read-failed ${serviceUUID}/${c.uuid}: ${String(e)}`);
    }
  }

  private safeMonitorAndDecode(
    device: Device,
    serviceUUID: string,
    c: Characteristic,
    ctx: DecoderContext,
    onPayload: (payload: BoraclePayload) => void,
    onLog?: (line: string) => void
  ) {
    const serviceRule = GattRegistryByService.get(normalizeUuid(serviceUUID));
    const charRule = serviceRule?.characteristics.find((it) => normalizeUuid(it.characteristicUUID) === normalizeUuid(c.uuid));
    if (!charRule) return;
    const sub = device.monitorCharacteristicForService(serviceUUID, c.uuid, (error, characteristic) => {
      if (error) {
        if (this.isBenignNotifyError(error)) return;
        onLog?.(`notify-failed ${serviceUUID}/${c.uuid}: ${String(error)}`);
        return;
      }
      const value = characteristic?.value;
      if (!value) return;
      const payload = charRule.decode(value, ctx);
      if (payload) onPayload(payload);
    });
    this.subscriptions.push(sub);
  }

  detachAll() {
    for (const s of this.subscriptions) s.remove();
    this.subscriptions = [];
  }
}
