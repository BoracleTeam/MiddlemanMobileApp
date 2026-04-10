import { normalizeUuid, UUID } from './shared';

export type CapabilityTag = {
  id: string;
  label: string;
  group: string;
  description: string;
  serviceUUIDs: string[];
  signals: string[];
};

const capabilityTag = (tag: CapabilityTag) => tag;

export const CAPABILITY_TAGS: CapabilityTag[] = [
  capabilityTag({
    id: 'device_identity',
    label: 'Device Identity',
    group: 'System / Security',
    description: 'Device Information service for device model, manufacturer, and firmware inventory.',
    serviceUUIDs: [UUID.DEVICE_INFORMATION],
    signals: ['model_number', 'manufacturer_name', 'firmware_revision'],
  }),
  capabilityTag({
    id: 'battery_power',
    label: 'Battery Power',
    group: 'System / Security',
    description: 'Battery status and low-power visibility for runtime health and UX decisions.',
    serviceUUIDs: [UUID.BATTERY],
    signals: ['battery_level'],
  }),
  capabilityTag({
    id: 'bond_security',
    label: 'Bond Security',
    group: 'System / Security',
    description: 'Bond Management capability for secure pairing and bond feature discovery.',
    serviceUUIDs: [UUID.BOND_MANAGEMENT],
    signals: ['bond_management_feature'],
  }),
  capabilityTag({
    id: 'privacy_resolution',
    label: 'Privacy Resolution',
    group: 'System / Security',
    description: 'Central Address Resolution for BLE privacy and resolvable private address workflows.',
    serviceUUIDs: [UUID.CENTRAL_ADDRESS_RESOLUTION],
    signals: ['privacy_address_resolution'],
  }),
  capabilityTag({
    id: 'heart_rate_stream',
    label: 'Heart Rate Stream',
    group: 'Basic Vitals / Body Metrics',
    description: 'Real-time BPM and RR interval stream for HRV, zone, and recovery analytics.',
    serviceUUIDs: [UUID.HEART_RATE],
    signals: ['bpm', 'rr_interval_ms', 'energy_expended_kcal'],
  }),
  capabilityTag({
    id: 'temperature_stream',
    label: 'Temperature Stream',
    group: 'Basic Vitals / Body Metrics',
    description: 'Body temperature telemetry with Celsius/Fahrenheit support.',
    serviceUUIDs: [UUID.HEALTH_THERMOMETER],
    signals: ['temperature_celsius', 'temperature_fahrenheit', 'temperature_type'],
  }),
  capabilityTag({
    id: 'spo2_stream',
    label: 'SpO2 Stream',
    group: 'Basic Vitals / Body Metrics',
    description: 'Pulse oximeter measurements including oxygen saturation and pulse-related fields.',
    serviceUUIDs: [UUID.PULSE_OXIMETER],
    signals: ['spo2_percent', 'pulse_rate_bpm', 'spot_check', 'continuous'],
  }),
  capabilityTag({
    id: 'respiration_stream',
    label: 'Respiration Stream',
    group: 'Basic Vitals / Body Metrics',
    description: 'Breathing rate stream for respiratory monitoring and wellness trends.',
    serviceUUIDs: [UUID.RESPIRATION_RATE],
    signals: ['breaths_per_minute'],
  }),
  capabilityTag({
    id: 'weight_stream',
    label: 'Weight Stream',
    group: 'Basic Vitals / Body Metrics',
    description: 'Weight scale readings in metric or imperial units.',
    serviceUUIDs: [UUID.WEIGHT_SCALE],
    signals: ['weight_kg', 'weight_lbs'],
  }),
  capabilityTag({
    id: 'body_composition_stream',
    label: 'Body Composition Stream',
    group: 'Basic Vitals / Body Metrics',
    description: 'Body composition telemetry for fat, water, muscle, and related body metrics.',
    serviceUUIDs: [UUID.BODY_COMPOSITION],
    signals: ['body_fat_percent', 'body_water_percent', 'muscle_mass', 'raw_composition_frame'],
  }),
  capabilityTag({
    id: 'blood_pressure_stream',
    label: 'Blood Pressure Stream',
    group: 'Clinical / Drug Delivery',
    description: 'Clinical blood pressure telemetry with systolic, diastolic, and MAP data.',
    serviceUUIDs: [UUID.BLOOD_PRESSURE],
    signals: ['systolic_mmHg', 'diastolic_mmHg', 'map_mmHg'],
  }),
  capabilityTag({
    id: 'blood_glucose_stream',
    label: 'Blood Glucose Stream',
    group: 'Clinical / Drug Delivery',
    description: 'Finger-stick glucose data and measurement context.',
    serviceUUIDs: [UUID.BLOOD_GLUCOSE],
    signals: ['glucose_mg_dl', 'glucose_mmol_l', 'measurement_context'],
  }),
  capabilityTag({
    id: 'cgm_stream',
    label: 'CGM Stream',
    group: 'Clinical / Drug Delivery',
    description: 'Continuous glucose monitoring telemetry with trend, status, and session metadata.',
    serviceUUIDs: [UUID.CONTINUOUS_GLUCOSE_MONITORING],
    signals: ['cgm_glucose', 'trend', 'session_runtime', 'session_start_time'],
  }),
  capabilityTag({
    id: 'insulin_delivery_stream',
    label: 'Insulin Delivery',
    group: 'Clinical / Drug Delivery',
    description: 'Insulin pump telemetry for bolus, basal, and delivery status.',
    serviceUUIDs: [UUID.INSULIN_DELIVERY],
    signals: ['bolus', 'basal', 'delivery_status'],
  }),
  capabilityTag({
    id: 'medication_delivery_stream',
    label: 'Medication Delivery',
    group: 'Clinical / Drug Delivery',
    description: 'Medication or infusion delivery command and status telemetry.',
    serviceUUIDs: [UUID.MEDICATION_DELIVERY],
    signals: ['dose', 'infusion_status', 'delivery_timestamp'],
  }),
  capabilityTag({
    id: 'running_dynamics',
    label: 'Running Dynamics',
    group: 'Sports / Fitness Machines',
    description: 'Running speed, cadence, stride, and related telemetry.',
    serviceUUIDs: [UUID.RUNNING_SPEED_CADENCE],
    signals: ['running_speed', 'cadence', 'stride_metrics'],
  }),
  capabilityTag({
    id: 'cycling_cadence',
    label: 'Cycling Cadence',
    group: 'Sports / Fitness Machines',
    description: 'Outdoor cycling speed and cadence data.',
    serviceUUIDs: [UUID.CYCLING_SPEED_CADENCE],
    signals: ['wheel_revolutions', 'crank_revolutions', 'cadence_rpm'],
  }),
  capabilityTag({
    id: 'cycling_power',
    label: 'Cycling Power',
    group: 'Sports / Fitness Machines',
    description: 'Power meter telemetry including watts, vector, and control-point capability.',
    serviceUUIDs: [UUID.CYCLING_POWER],
    signals: ['watts', 'torque', 'pedal_balance', 'power_vector'],
  }),
  capabilityTag({
    id: 'location_navigation',
    label: 'Location & Navigation',
    group: 'Sports / Fitness Machines',
    description: 'Latitude, longitude, altitude, route, and navigation telemetry.',
    serviceUUIDs: [UUID.LOCATION_AND_NAVIGATION],
    signals: ['latitude', 'longitude', 'altitude', 'route_state'],
  }),
  capabilityTag({
    id: 'fitness_machine',
    label: 'Fitness Machine',
    group: 'Sports / Fitness Machines',
    description: 'FTMS-style treadmill, bike, rower, climber, and trainer telemetry.',
    serviceUUIDs: [UUID.FITNESS_MACHINE],
    signals: ['speed', 'incline', 'resistance', 'calories', 'workout_state'],
  }),
  capabilityTag({
    id: 'indoor_cycling_cadence',
    label: 'Indoor Cycling Cadence',
    group: 'Sports / Fitness Machines',
    description: 'Indoor cycling speed and cadence support.',
    serviceUUIDs: [UUID.INDOOR_CYCLING_SPEED_CADENCE],
    signals: ['indoor_cadence', 'indoor_speed'],
  }),
  capabilityTag({
    id: 'user_profile_context',
    label: 'User Profile Context',
    group: 'Profiles / Alerts',
    description: 'User data profile for age, gender, height, and related patient context.',
    serviceUUIDs: [UUID.USER_DATA],
    signals: ['first_name', 'last_name', 'gender', 'age', 'date_of_birth', 'height'],
  }),
  capabilityTag({
    id: 'alert_channel',
    label: 'Alert Channel',
    group: 'Profiles / Alerts',
    description: 'Alert notification channel for unread alerts, category, and safety messages.',
    serviceUUIDs: [UUID.ALERT_NOTIFICATION],
    signals: ['new_alert', 'unread_alert_status', 'alert_category'],
  }),
  capabilityTag({
    id: 'user_data_advertising',
    label: 'Profile Broadcast',
    group: 'Profiles / Alerts',
    description: 'Broadcast profile metadata through User Data Advertising.',
    serviceUUIDs: [UUID.USER_DATA_ADVERTISING],
    signals: ['advertised_profile_payload'],
  }),
  capabilityTag({
    id: 'temperature_logging',
    label: 'Temperature Logging',
    group: 'Logging / Telemedicine',
    description: 'Archived temperature records for delayed sync and long-term trend storage.',
    serviceUUIDs: [UUID.TEMPERATURE_LOGGER],
    signals: ['recorded_temperature', 'log_timestamp'],
  }),
  capabilityTag({
    id: 'multi_sensor_bundle',
    label: 'Multi-sensor Bundle',
    group: 'Logging / Telemedicine',
    description: 'Bundled observations across multiple sensors or channels.',
    serviceUUIDs: [UUID.GENERIC_HEALTH_SENSOR],
    signals: ['bundle_payload', 'bundle_status'],
  }),
  capabilityTag({
    id: 'http_proxy_transport',
    label: 'HTTP Proxy Transport',
    group: 'Logging / Telemedicine',
    description: 'High-volume BLE transport for headers, body chunks, and transfer status.',
    serviceUUIDs: [UUID.HTTP_PROXY],
    signals: ['headers', 'body_chunks', 'transfer_status'],
  }),
  capabilityTag({
    id: 'http_proxy_legacy',
    label: 'HTTP Proxy Legacy',
    group: 'Logging / Telemedicine',
    description: 'Legacy transport compatibility for older hardware streams.',
    serviceUUIDs: [UUID.HTTP_PROXY_LEGACY],
    signals: ['legacy_frames'],
  }),
  capabilityTag({
    id: 'polar_pmd_raw',
    label: 'Polar PMD Raw',
    group: 'Vendor / Polar',
    description: 'Polar proprietary PMD stream for raw ECG / ACC data.',
    serviceUUIDs: [UUID.POLAR_PMD_SERVICE],
    signals: ['pmd_frame_type', 'ecg_raw', 'acc_raw'],
  }),
];

const PRIMARY_CAPABILITY_PRIORITY: string[] = [
  'heart_rate_stream',
  'blood_pressure_stream',
  'spo2_stream',
  'temperature_stream',
  'respiration_stream',
  'weight_stream',
  'body_composition_stream',
  'blood_glucose_stream',
  'cgm_stream',
  'insulin_delivery_stream',
  'medication_delivery_stream',
  'cycling_power',
  'cycling_cadence',
  'running_dynamics',
  'fitness_machine',
  'indoor_cycling_cadence',
  'location_navigation',
  'temperature_logging',
  'multi_sensor_bundle',
  'http_proxy_transport',
  'http_proxy_legacy',
  'alert_channel',
  'user_profile_context',
  'user_data_advertising',
  'polar_pmd_raw',
  'bond_security',
  'privacy_resolution',
  'battery_power',
  'device_identity',
];

const PRIMARY_CAPABILITY_BY_ID = new Map(CAPABILITY_TAGS.map((tag) => [tag.id, tag]));

export function getCapabilityTagsForServiceUUIDs(serviceUUIDs: string[]): CapabilityTag[] {
  const normalized = new Set(serviceUUIDs.map((uuid) => normalizeUuid(uuid)));
  return CAPABILITY_TAGS.filter((tag) => tag.serviceUUIDs.some((uuid) => normalized.has(normalizeUuid(uuid))));
}

export function getCapabilityTagsForDevice(device: { serviceUUIDs: string[] }): CapabilityTag[] {
  return getCapabilityTagsForServiceUUIDs(device.serviceUUIDs ?? []);
}

export function getPrimaryCapabilityTagForServiceUUIDs(serviceUUIDs: string[]): CapabilityTag | null {
  const tags = getCapabilityTagsForServiceUUIDs(serviceUUIDs);
  if (tags.length === 0) return null;

  const tagIds = new Set(tags.map((tag) => tag.id));
  for (const id of PRIMARY_CAPABILITY_PRIORITY) {
    if (!tagIds.has(id)) continue;
    return PRIMARY_CAPABILITY_BY_ID.get(id) ?? null;
  }

  return tags[0] ?? null;
}

export function getPrimaryCapabilityTagForDevice(device: { serviceUUIDs: string[] }): CapabilityTag | null {
  return getPrimaryCapabilityTagForServiceUUIDs(device.serviceUUIDs ?? []);
}
