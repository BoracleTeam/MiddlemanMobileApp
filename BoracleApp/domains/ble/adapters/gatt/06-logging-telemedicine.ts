import {
  createRawStubDecoder,
  decodeGenericHealthSensorBundle,
  decodeHttpProxyLegacyTransfer,
  decodeHttpProxyTransfer,
  decodeTemperatureLoggerRecord,
} from './decoders';
import { normalizeUuid, type ServiceRule, UUID } from './shared';

/**
 * Group 06: Logging, Telemedicine, and Long-Term Transfer.
 * Purpose: delayed sync, batch upload, and transport-level telemetry for remote care.
 */
export const LoggingAndTelemedicineServices: ServiceRule[] = [
  // Temperature Logger Service (0x1823): archived temperature records and control.
  {
    serviceUUID: normalizeUuid(UUID.TEMPERATURE_LOGGER),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.TEMPERATURE_LOG_RECORD), mode: 'notify', decode: decodeTemperatureLoggerRecord },
      { characteristicUUID: normalizeUuid(UUID.TEMPERATURE_LOG_CONTROL_POINT), mode: 'read', decode: createRawStubDecoder('TEMPERATURE_LOGGER', 'Decode temperature logger control commands in production.') },
    ],
  },
  // Generic Health Sensor Service (0x1840): multi-sensor bundled observations.
  {
    serviceUUID: normalizeUuid(UUID.GENERIC_HEALTH_SENSOR),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.GENERIC_HEALTH_SENSOR_BUNDLE), mode: 'notify', decode: decodeGenericHealthSensorBundle },
      { characteristicUUID: normalizeUuid(UUID.GENERIC_HEALTH_SENSOR_STATUS), mode: 'read', decode: createRawStubDecoder('GENERIC_HEALTH_SENSOR', 'Decode generic health sensor status in production.') },
    ],
  },
  // HTTP Proxy Service (0x1824): high-volume transfer channel over BLE.
  {
    serviceUUID: normalizeUuid(UUID.HTTP_PROXY),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.HTTP_PROXY_HEADERS), mode: 'notify', decode: decodeHttpProxyTransfer },
      { characteristicUUID: normalizeUuid(UUID.HTTP_PROXY_BODY), mode: 'notify', decode: decodeHttpProxyTransfer },
      { characteristicUUID: normalizeUuid(UUID.HTTP_PROXY_STATUS), mode: 'read', decode: createRawStubDecoder('HTTP_PROXY', 'Decode HTTP proxy transfer status in production.') },
    ],
  },
  // HTTP Proxy Legacy Service (0x1829): compatibility transport for older hardware.
  {
    serviceUUID: normalizeUuid(UUID.HTTP_PROXY_LEGACY),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.HTTP_PROXY_LEGACY_DATA), mode: 'notify', decode: decodeHttpProxyLegacyTransfer },
    ],
  },
];
