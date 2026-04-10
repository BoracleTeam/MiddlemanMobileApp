import {
  createRawStubDecoder,
  createStringStubDecoder,
  decodeAlertNotification,
  decodeUserDataAdvertising,
} from './decoders';
import { normalizeUuid, type ServiceRule, UUID } from './shared';

/**
 * Group 05: Profiles and Alerts.
 * Purpose: user context profiles and alert/event channels for medical and safety workflows.
 */
export const ProfilesAndAlertsServices: ServiceRule[] = [
  // User Data Service (0x181C): patient demographics and profile context.
  {
    serviceUUID: normalizeUuid(UUID.USER_DATA),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.FIRST_NAME), mode: 'read', decode: createStringStubDecoder('USER_DATA', 'first_name', 'Decode patient first name in production.') },
      { characteristicUUID: normalizeUuid(UUID.LAST_NAME), mode: 'read', decode: createStringStubDecoder('USER_DATA', 'last_name', 'Decode patient last name in production.') },
      { characteristicUUID: normalizeUuid(UUID.GENDER), mode: 'read', decode: createStringStubDecoder('USER_DATA', 'gender', 'Decode patient gender metadata in production.') },
      { characteristicUUID: normalizeUuid(UUID.AGE), mode: 'read', decode: createStringStubDecoder('USER_DATA', 'age', 'Decode patient age in production.') },
      { characteristicUUID: normalizeUuid(UUID.DATE_OF_BIRTH), mode: 'read', decode: createStringStubDecoder('USER_DATA', 'date_of_birth', 'Decode patient date of birth in production.') },
      { characteristicUUID: normalizeUuid(UUID.HEIGHT), mode: 'read', decode: createRawStubDecoder('USER_DATA', 'Decode user height and body profile in production.') },
      { characteristicUUID: normalizeUuid(UUID.USER_CONTROL_POINT), mode: 'read', decode: createRawStubDecoder('USER_DATA', 'Decode user control point commands in production.') },
    ],
  },
  // Alert Notification Service (0x1811): alarm and category notifications.
  {
    serviceUUID: normalizeUuid(UUID.ALERT_NOTIFICATION),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.NEW_ALERT), mode: 'notify', decode: decodeAlertNotification },
      { characteristicUUID: normalizeUuid(UUID.UNREAD_ALERT_STATUS), mode: 'notify', decode: decodeAlertNotification },
      { characteristicUUID: normalizeUuid(UUID.ALERT_CATEGORY), mode: 'read', decode: createRawStubDecoder('ALERT_NOTIFICATION', 'Decode supported alert categories in production.') },
      { characteristicUUID: normalizeUuid(UUID.ALERT_CONTROL_POINT), mode: 'read', decode: createRawStubDecoder('ALERT_NOTIFICATION', 'Decode alert control point commands in production.') },
    ],
  },
  // User Data Advertising Service (0x181F): profile metadata broadcast channel.
  {
    serviceUUID: normalizeUuid(UUID.USER_DATA_ADVERTISING),
    characteristics: [
      { characteristicUUID: normalizeUuid(UUID.USER_DATA_ADVERTISING_PROFILE), mode: 'read', decode: decodeUserDataAdvertising },
    ],
  },
];
