export type BoraclePayloadValidationIssue = {
  level: 'warning' | 'error';
  field: 'device_id' | 'device_name' | 'metric_type' | 'payload.value' | 'payload.secondary_values' | 'unit' | 'timestamp';
  message: string;
};

// Core payload fields are the stable envelope around every metric record.
// They should stay small, predictable, and easy to validate before DB insert or backend ingest.
export const BORACLE_CORE_PAYLOAD_FIELDS = [
  'device_id',
  'device_name',
  'metric_type',
  'payload.value',
  'payload.secondary_values',
  'unit',
  'timestamp',
] as const;

export const BORACLE_COMMON_STUB_KEYS = [
  'note',
  'byte_length',
  'raw_hex',
  'service_uuid',
  'characteristic_uuid',
  'sensor_type',
  'vendor_metric_key',
] as const;
