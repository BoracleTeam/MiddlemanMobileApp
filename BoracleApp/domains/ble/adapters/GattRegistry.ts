import {
  BasicVitalsServices,
  ClinicalAndDeliveryServices,
  decodePolarPmdRaw,
  LoggingAndTelemedicineServices,
  normalizeUuid,
  ProfilesAndAlertsServices,
  SystemAndSecurityServices,
  SportsAndFitnessServices,
  UUID,
  type CharacteristicRule,
  type CharacteristicMode,
  type ServiceRule,
  isIndicateMode,
  isNotifyMode,
  isReadMode,
  getPollingInterval,
} from './gatt';

// Backward-compatible public exports for existing imports across the app.
export * from './gatt';

/**
 * Re-exports for backward compatibility.
 * These were previously exported from ./gatt barrel but some consumers
 * may import them directly from GattRegistry.
 */
export { UUID, normalizeUuid };
export type { CharacteristicRule, CharacteristicMode, ServiceRule };
export { isIndicateMode, isNotifyMode, isReadMode, getPollingInterval };

/**
 * UUIDs that REQUIRE indicate mode for guaranteed delivery.
 * These spot-check measurements are critical clinical data points.
 */
export const INDICATE_UUIDS = new Set<string>([
  // Spot-check vitals requiring confirmation
  normalizeUuid(UUID.WEIGHT_MEASUREMENT),           // 0x2A98 - Weight Scale
  normalizeUuid(UUID.BLOOD_PRESSURE_MEASUREMENT),   // 0x2A35 - Blood Pressure
  normalizeUuid(UUID.TEMPERATURE_MEASUREMENT),       // 0x2A1C - Health Thermometer
  normalizeUuid(UUID.PLX_SPOT_CHECK_MEASUREMENT),    // 0x2A5E - Pulse Oximeter Spot-Check
]);

/**
 * UUIDs that use notify mode for continuous streaming.
 * These characteristics send high-frequency data where
 * occasional loss is acceptable for better throughput.
 */
export const NOTIFY_UUIDS = new Set<string>([
  // Continuous heart rate monitoring
  normalizeUuid(UUID.HR_MEASUREMENT),               // 0x2A37 - Heart Rate
  // Continuous SpO2 monitoring
  normalizeUuid(UUID.PLX_CONTINUOUS_MEASUREMENT),     // 0x2A5F - Pulse Oximeter Continuous
  // Other continuous streams
  normalizeUuid(UUID.RESPIRATION_RATE_MEASUREMENT),  // 0xFFF1
  normalizeUuid(UUID.CGM_MEASUREMENT),              // 0x2AA7 - Continuous Glucose
  normalizeUuid(UUID.RSC_MEASUREMENT),               // 0x2A53 - Running Speed Cadence
  normalizeUuid(UUID.CSC_MEASUREMENT),               // 0x2A5B - Cycling Speed Cadence
  normalizeUuid(UUID.CYCLING_POWER_MEASUREMENT),     // 0x2A63
  normalizeUuid(UUID.LOCATION_AND_SPEED),            // 0x2A67
  normalizeUuid(UUID.NAVIGATION),                    // 0x2A68
  // Fitness machine telemetry
  normalizeUuid(UUID.TREADMILL_DATA),                // 0x2ACD
  normalizeUuid(UUID.CROSS_TRAINER_DATA),           // 0x2ACE
  normalizeUuid(UUID.STEP_CLIMBER_DATA),            // 0x2ACF
  normalizeUuid(UUID.STAIR_CLIMBER_DATA),           // 0x2AD0
  normalizeUuid(UUID.ROWER_DATA),                   // 0x2AD1
  normalizeUuid(UUID.INDOOR_BIKE_DATA),             // 0x2AD2
  normalizeUuid(UUID.TRAINING_STATUS),              // 0x2AD3
  normalizeUuid(UUID.FTMS_STATUS),                  // 0x2ADA
  // Alert notifications
  normalizeUuid(UUID.NEW_ALERT),                    // 0x2A46
  normalizeUuid(UUID.UNREAD_ALERT_STATUS),          // 0x2A45
  // HTTP proxy
  normalizeUuid(UUID.HTTP_PROXY_HEADERS),           // 0xFFFB
  normalizeUuid(UUID.HTTP_PROXY_BODY),              // 0xFFFC
  normalizeUuid(UUID.HTTP_PROXY_LEGACY_DATA),       // 0xFFFE
  // Logging
  normalizeUuid(UUID.TEMPERATURE_LOG_RECORD),       // 0xFFF7
  normalizeUuid(UUID.GENERIC_HEALTH_SENSOR_BUNDLE), // 0xFFF9
  // Polar proprietary
  normalizeUuid(UUID.POLAR_PMD_DATA),               // 0xfb005c82
]);

/**
 * Helper to check if a UUID requires indicate mode.
 * @param uuid - The characteristic UUID to check
 * @returns true if indicate mode is required
 */
export function requiresIndicate(uuid: string): boolean {
  return INDICATE_UUIDS.has(normalizeUuid(uuid));
}

/**
 * Helper to check if a UUID uses notify mode.
 * @param uuid - The characteristic UUID to check
 * @returns true if notify mode is used
 */
export function usesNotify(uuid: string): boolean {
  return NOTIFY_UUIDS.has(normalizeUuid(uuid));
}

// Optional vendor-specific services are composed at the gateway layer.
const OptionalVendorServices: ServiceRule[] = [
  {
    serviceUUID: normalizeUuid(UUID.POLAR_PMD_SERVICE),
    characteristics: [
      {
        characteristicUUID: normalizeUuid(UUID.POLAR_PMD_DATA),
        mode: 'notify',
        decode: decodePolarPmdRaw,
      },
    ],
  },
];

/**
 * Final registry composed from 6 architectural groups + optional vendor extensions.
 *
 * Architecture Groups:
 * 1. System and Security - Device info, battery, bonding
 * 2. Basic Vitals - Heart rate, temperature, SpO2, weight
 * 3. Clinical - Blood pressure, glucose, insulin delivery
 * 4. Sports and Fitness - Running, cycling, fitness machines
 * 5. Profiles and Alerts - User data, notifications
 * 6. Logging and Telemedicine - Long-term transfer, HTTP proxy
 *
 * Note: Polar PMD service is optional and vendor-specific.
 */
export const GattRegistry: ServiceRule[] = [
  ...SystemAndSecurityServices,
  ...BasicVitalsServices,
  ...ClinicalAndDeliveryServices,
  ...SportsAndFitnessServices,
  ...ProfilesAndAlertsServices,
  ...LoggingAndTelemedicineServices,
  ...OptionalVendorServices,
];

/**
 * Lookup map by service UUID for efficient characteristic matching.
 */
export const GattRegistryByService = new Map(GattRegistry.map((r) => [r.serviceUUID, r]));

/**
 * Discovery filters for BLE scanning - all service UUIDs in the registry.
 */
export const GattDiscoveryServiceUUIDs = Array.from(new Set(GattRegistry.map((r) => r.serviceUUID)));

/**
 * Finds a characteristic rule by service UUID and characteristic UUID.
 *
 * @param serviceUuid - The service UUID
 * @param characteristicUuid - The characteristic UUID
 * @returns The matching CharacteristicRule or undefined
 */
export function findCharacteristicRule(
  serviceUuid: string,
  characteristicUuid: string
): CharacteristicRule | undefined {
  const serviceRule = GattRegistryByService.get(normalizeUuid(serviceUuid));
  if (!serviceRule) return undefined;

  return serviceRule.characteristics.find(
    (c) => normalizeUuid(c.characteristicUUID) === normalizeUuid(characteristicUuid)
  );
}

/**
 * Gets all characteristics that require indicate mode for a given service.
 *
 * @param serviceUuid - The service UUID
 * @returns Array of characteristic rules using indicate mode
 */
export function getIndicateCharacteristics(serviceUuid: string): CharacteristicRule[] {
  const serviceRule = GattRegistryByService.get(normalizeUuid(serviceUuid));
  if (!serviceRule) return [];

  return serviceRule.characteristics.filter(isIndicateMode);
}

/**
 * Gets all characteristics that use notify mode for a given service.
 *
 * @param serviceUuid - The service UUID
 * @returns Array of characteristic rules using notify mode
 */
export function getNotifyCharacteristics(serviceUuid: string): CharacteristicRule[] {
  const serviceRule = GattRegistryByService.get(normalizeUuid(serviceUuid));
  if (!serviceRule) return [];

  return serviceRule.characteristics.filter(isNotifyMode);
}

/**
 * Gets all characteristics that use read mode for a given service.
 *
 * @param serviceUuid - The service UUID
 * @returns Array of characteristic rules using read mode
 */
export function getReadCharacteristics(serviceUuid: string): CharacteristicRule[] {
  const serviceRule = GattRegistryByService.get(normalizeUuid(serviceUuid));
  if (!serviceRule) return [];

  return serviceRule.characteristics.filter(isReadMode);
}
