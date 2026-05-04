/**
 * Shared Source Color & Label Constants
 *
 * Centralizes all source color definitions across the app.
 * Following vitals_chart.md spec:
 * - Blue:   Apple Health / Google Health Connect (system health apps)
 * - Red:    BLE hardware (Polar H10, etc.)
 * - Cyan:   Health Connect
 * - Yellow: Manual entry
 * - Indigo: Derived (suy ra)
 */

export type SourceKey =
  | 'HEALTH_KIT'   // Apple Health / HealthKit
  | 'HEALTH_CONNECT'
  | 'BLE'          // BLE hardware
  | 'POLAR_H10'    // Polar H10
  | 'MANUAL_ENTRY' // Nhap tay
  | 'DERIVED'      // Suy ra
  | 'DEFAULT';    // Other

export interface SourceInfo {
  color: string;
  bgColor: string;
  labelVi: string;
  labelEn: string;
}

export const SOURCE_CONFIG: Record<string, SourceInfo> = {
  HEALTH_KIT: {
    color: '#3b82f6', // Blue (system health app — matches spec)
    bgColor: '#dbeafe',
    labelVi: 'Apple Health',
    labelEn: 'Apple Health',
  },
  // 'APPLE_HEALTH' is returned by the backend per-source endpoint instead of 'HEALTH_KIT'
  APPLE_HEALTH: {
    color: '#3b82f6',
    bgColor: '#dbeafe',
    labelVi: 'Apple Health',
    labelEn: 'Apple Health',
  },
  HEALTH_CONNECT: {
    color: '#06b6d4', // Cyan
    bgColor: '#cffafe',
    labelVi: 'Health Connect',
    labelEn: 'Health Connect',
  },
  BLE: {
    color: '#ef4444', // Red
    bgColor: '#fee2e2',
    labelVi: 'Thiết bị đeo',
    labelEn: 'Wearable',
  },
  // 'CONSUMER_WEARABLE' is returned by the backend per-source endpoint for BLE/wearable devices
  CONSUMER_WEARABLE: {
    color: '#ef4444',
    bgColor: '#fee2e2',
    labelVi: 'Thiết bị đeo',
    labelEn: 'Wearable',
  },
  POLAR_H10: {
    color: '#dc2626', // Dark Red
    bgColor: '#fee2e2',
    labelVi: 'Polar H10',
    labelEn: 'Polar H10',
  },
  MANUAL_ENTRY: {
    color: '#f59e0b', // Yellow/Amber
    bgColor: '#fef3c7',
    labelVi: 'Nhập tay',
    labelEn: 'Manual',
  },
  // 'MANUAL' is used by some backend/mock data instead of 'MANUAL_ENTRY'
  MANUAL: {
    color: '#f59e0b', // Yellow/Amber
    bgColor: '#fef3c7',
    labelVi: 'Nhập tay',
    labelEn: 'Manual',
  },
  DERIVED: {
    color: '#6366f1', // Indigo
    bgColor: '#e0e7ff',
    labelVi: 'Suy ra',
    labelEn: 'Derived',
  },
  DEFAULT: {
    color: '#94a3b8', // Gray
    bgColor: '#f1f5f9',
    labelVi: 'Khác',
    labelEn: 'Other',
  },
};

/** Resolves a raw payload → SourceKey. Uses device_id as the primary source identifier. */
export function resolveSourceKey(payload: {
  device_name?: string | null;
  device_id?: string | null;
}): SourceKey {
  // device_id is the authoritative source identifier (e.g. "BORACLE_BLE_NORDIC_...", "APPLE_HEALTHKIT")
  const id = (payload.device_id ?? '').toUpperCase();
  const name = (payload.device_name ?? '').toUpperCase();
  const combined = `${id} ${name}`;

  if (combined.includes('POLAR') || combined.includes('HR10')) return 'POLAR_H10';
  if (combined.includes('MANUAL')) return 'MANUAL_ENTRY';
  if (combined.includes('DERIVED')) return 'DERIVED';
  if (combined.includes('HEALTH_CONNECT')) return 'HEALTH_CONNECT';
  if (combined.includes('APPLE') || combined.includes('HEALTHKIT')) return 'HEALTH_KIT';
  if (combined.includes('BLE') || combined.includes('BORACLE')) return 'BLE';
  return 'DEFAULT';
}

/** Returns the color string for a raw source string — used in charts */
export function resolveChartSourceColor(source: string | null): string {
  if (!source) return SOURCE_CONFIG.DEFAULT.color;
  const upper = source.toUpperCase();
  if (upper.includes('APPLE') || upper.includes('HEALTHKIT') || upper.includes('HEALTH_KIT') || upper === 'APPLE_HEALTH') return SOURCE_CONFIG.HEALTH_KIT.color;
  if (upper.includes('HEALTHCONNECT') || upper.includes('HEALTH_CONNECT')) return SOURCE_CONFIG.HEALTH_CONNECT.color;
  if (upper.includes('POLAR') || upper.includes('HR10')) return SOURCE_CONFIG.POLAR_H10.color;
  if ((upper.includes('BLE') || upper.includes('WEARABLE') || upper === 'CONSUMER_WEARABLE') && !upper.includes('POLAR')) return SOURCE_CONFIG.BLE.color;
  if (upper.includes('MANUAL')) return SOURCE_CONFIG.MANUAL_ENTRY.color;
  if (upper.includes('DERIVED')) return SOURCE_CONFIG.DERIVED.color;
  return SOURCE_CONFIG.DEFAULT.color;
}
