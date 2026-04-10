import {
  BasicVitalsServices,
  ClinicalAndDeliveryServices,
  decodePolarPmdRaw,
  LoggingAndTelemedicineServices,
  normalizeUuid,
  ProfilesAndAlertsServices,
  type ServiceRule,
  SportsAndFitnessServices,
  SystemAndSecurityServices,
  UUID,
} from './gatt';

// Backward-compatible public exports for existing imports across the app.
export * from './gatt';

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

// Final registry composed from 6 architectural groups + optional vendor extensions.
export const GattRegistry: ServiceRule[] = [
  ...SystemAndSecurityServices,
  ...BasicVitalsServices,
  ...ClinicalAndDeliveryServices,
  ...SportsAndFitnessServices,
  ...ProfilesAndAlertsServices,
  ...LoggingAndTelemedicineServices,
  ...OptionalVendorServices,
];

export const GattRegistryByService = new Map(GattRegistry.map((r) => [r.serviceUUID, r]));

// Discovery filters follow the full registry so scan can match any mapped service UUID.
export const GattDiscoveryServiceUUIDs = Array.from(new Set(GattRegistry.map((r) => r.serviceUUID)));
