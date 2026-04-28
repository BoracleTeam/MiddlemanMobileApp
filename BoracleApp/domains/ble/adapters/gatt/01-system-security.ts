import {
  decodeBatteryLevel,
  decodeBondManagementFeature,
  decodeDeviceFirmwareRevision,
  decodeDeviceManufacturer,
  decodeDeviceModel,
  decodeDeviceSerialNumber,
} from './decoders';
import { normalizeUuid, type ServiceRule, UUID } from './shared';

/**
 * Group 01: System, Security, and Device Management.
 * Purpose: provide hardware identity, power status, pairing security, and privacy resolution.
 */
export const SystemAndSecurityServices: ServiceRule[] = [
  // Device Information Service (0x180A): model/manufacturer/firmware identity.
  {
    serviceUUID: normalizeUuid(UUID.DEVICE_INFORMATION),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.MODEL_NUMBER), mode: 'read', decode: decodeDeviceModel },
      { characteristicUUID: normalizeUuid(UUID.MANUFACTURER_NAME), mode: 'read', decode: decodeDeviceManufacturer },
      { characteristicUUID: normalizeUuid(UUID.FIRMWARE_REVISION), mode: 'read', decode: decodeDeviceFirmwareRevision },
      { characteristicUUID: normalizeUuid(UUID.SERIAL_NUMBER), mode: 'read', decode: decodeDeviceSerialNumber },
    ],
  },
  // Battery Service (0x180F): low-power and battery life UX signal.
  {
    serviceUUID: normalizeUuid(UUID.BATTERY),
    characteristics: [{ characteristicUUID: normalizeUuid(UUID.BATTERY_LEVEL), mode: 'read', decode: decodeBatteryLevel }],
  },
  // Bond Management Service (0x181E): secure pairing capability discovery.
  {
    serviceUUID: normalizeUuid(UUID.BOND_MANAGEMENT),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.BOND_MANAGEMENT_FEATURE),
        mode: 'read',
        decode: decodeBondManagementFeature,
      },
    ],
  },
  // Central Address Resolution (0x1843): privacy-oriented address handling.
  {
    serviceUUID: normalizeUuid(UUID.CENTRAL_ADDRESS_RESOLUTION),
    characteristics: [],
  },
];
