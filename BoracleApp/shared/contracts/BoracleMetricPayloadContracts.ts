import type { BoracleMetricType, BoraclePayload } from '@/domains/ble/adapters/gatt/shared';
import { BORACLE_COMMON_STUB_KEYS } from './BoraclePayloadCoreContracts';

export type MetricPayloadContract = {
  valueType: 'number' | 'string';
  allowedUnits: readonly BoraclePayload['unit'][];
  allowedSecondaryKeys: readonly string[];
};

// Metric contracts are grouped by metric_type, not by device brand.
// This makes the payload shape predictable for both the mobile app and the backend.
export const BORACLE_PAYLOAD_CONTRACTS: Record<BoracleMetricType, MetricPayloadContract> = {
  ADDRESS_RESOLUTION: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [] },
  DEVICE_INFO: { valueType: 'string', allowedUnits: ['string'], allowedSecondaryKeys: ['field'] },
  BATTERY: { valueType: 'number', allowedUnits: ['%'], allowedSecondaryKeys: [] },
  BOND_MANAGEMENT: { valueType: 'number', allowedUnits: ['raw'], allowedSecondaryKeys: ['feature_mask', ...BORACLE_COMMON_STUB_KEYS] },
  HEART_RATE: {
    valueType: 'number',
    allowedUnits: ['bpm'],
    allowedSecondaryKeys: [
      'flags',
      'flags_bits',
      'hr_format',
      'energy_expended_kcal',
      'rr_intervals_ms',
      'rr_sample_count',
      'raw_hex',
      'backend_derivation_hints',
    ],
  },
  BLOOD_PRESSURE: { valueType: 'number', allowedUnits: ['mmHg'], allowedSecondaryKeys: ['flags', 'systolic_mmHg', 'diastolic_mmHg', 'map_mmHg', ...BORACLE_COMMON_STUB_KEYS] },
  TEMPERATURE: { valueType: 'number', allowedUnits: ['Celsius', 'Fahrenheit'], allowedSecondaryKeys: ['flags', ...BORACLE_COMMON_STUB_KEYS] },
  SPO2: { valueType: 'number', allowedUnits: ['%'], allowedSecondaryKeys: ['flags', 'pulse_rate_bpm', ...BORACLE_COMMON_STUB_KEYS] },
  RESPIRATION_RATE: { valueType: 'number', allowedUnits: ['br/min'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  WEIGHT: { valueType: 'number', allowedUnits: ['kg', 'lbs'], allowedSecondaryKeys: ['flags', ...BORACLE_COMMON_STUB_KEYS] },
  BODY_COMPOSITION: {
    valueType: 'string',
    allowedUnits: ['raw'],
    allowedSecondaryKeys: ['body_fat_percent_hint', 'body_water_percent_hint', 'muscle_mass_hint', ...BORACLE_COMMON_STUB_KEYS],
  },
  BLOOD_GLUCOSE: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  CONTINUOUS_GLUCOSE_MONITORING: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  INSULIN_DELIVERY: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  MEDICATION_DELIVERY: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  RUNNING_SPEED_CADENCE: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  CYCLING_SPEED_CADENCE: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  CYCLING_POWER: { valueType: 'number', allowedUnits: ['W'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  LOCATION_AND_NAVIGATION: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  FITNESS_MACHINE: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  INDOOR_CYCLING_SPEED_CADENCE: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  USER_DATA: { valueType: 'string', allowedUnits: ['string', 'raw'], allowedSecondaryKeys: ['field', ...BORACLE_COMMON_STUB_KEYS] },
  ALERT_NOTIFICATION: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  USER_DATA_ADVERTISING: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  TEMPERATURE_LOGGER: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  GENERIC_HEALTH_SENSOR: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  HTTP_PROXY: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  HTTP_PROXY_LEGACY: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: [...BORACLE_COMMON_STUB_KEYS] },
  POLAR_PMD_RAW: { valueType: 'string', allowedUnits: ['raw'], allowedSecondaryKeys: ['frame_type', ...BORACLE_COMMON_STUB_KEYS] },
};
