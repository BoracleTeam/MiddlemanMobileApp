/**
 * Dynamic Source Color Generator
 * Colors are generated dynamically from source identifiers (device IDs).
 * Each unique source gets a consistent color based on hash of its identifier.
 */

// HSL-based color generation for better visual distinction
function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash);
}

// Generate a deterministic hue from source string (0-360)
function hueFromSource(source: string): number {
  const hash = hashString(source);
  const offset = hashString(source[0] ?? '') % 60;
  return (offset + (hash % 300)) % 360;
}

export interface SourceInfo {
  color: string;
  bgColor: string;
  labelVi: string;
  labelEn: string;
}

export interface ResolvedSourceInfo {
  color: string;
  bgColor: string;
  labelVi: string;
  labelEn: string;
  hue: number;
}

/** Generate a color from source identifier */
export function resolveSourceInfo(source: string | null | undefined): ResolvedSourceInfo {
  if (!source) {
    return {
      color: '#94a3b8',
      bgColor: '#f1f5f9',
      labelVi: 'Không xác định',
      labelEn: 'Unknown',
      hue: 200,
    };
  }

  const hue = hueFromSource(source);
  const saturation = 65 + (hashString(source + 'sat') % 25);
  const lightness = 45 + (hashString(source + 'light') % 15);

  const color = `hsl(${hue}, ${saturation}%, ${lightness}%)`;
  const bgColor = `hsl(${hue}, ${saturation}%, 92%)`;

  return {
    color,
    bgColor,
    labelVi: source,
    labelEn: source,
    hue,
  };
}

/** Returns just the color string */
export function resolveChartSourceColor(source: string | null): string {
  return resolveSourceInfo(source).color;
}

/** Legacy SOURCE_CONFIG for backwards compatibility - populated dynamically */
export const SOURCE_CONFIG: Record<string, SourceInfo> = {};

// Lazy-populate cache for resolveSourceDisplayConfig
const _sourceInfoCache: Record<string, ResolvedSourceInfo> = {};
export function getOrCreateSourceConfig(source: string | null): ResolvedSourceInfo {
  const key = source ?? 'NULL';
  if (!_sourceInfoCache[key]) {
    _sourceInfoCache[key] = resolveSourceInfo(source);
  }
  return _sourceInfoCache[key];
}

/** Resolves a raw payload → source string (device_id as-is) */
export function resolveSourceKey(payload: {
  device_id?: string | null;
}): string {
  return payload.device_id ?? 'DEFAULT';
}
