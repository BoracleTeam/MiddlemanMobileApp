/**
 * DashboardHelpers - Shared helper functions and constants for the device dashboard.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";

import type {
  DeviceMetricKind,
  UnifiedDeviceSource,
} from "@/domains/device-dashboard/models";

/** Icon mapping for each metric kind */
export const METRIC_ICON: Record<
  DeviceMetricKind,
  keyof typeof MaterialIcons.glyphMap
> = {
  heart: "favorite",
  steps: "directions-walk",
  sleep: "hotel",
  spo2: "air",
  pressure: "monitor-heart",
  temperature: "device-thermostat",
  calories: "local-fire-department",
  battery: "battery-full",
};

/** Returns the display label for a metric kind */
export function metricLabel(metric: DeviceMetricKind, language: string): string {
  const vi: Record<DeviceMetricKind, string> = {
    heart: "Nhịp tim",
    steps: "Bước chân",
    sleep: "Giấc ngủ",
    spo2: "SpO2",
    pressure: "Huyết áp",
    temperature: "Nhiệt độ",
    calories: "Calo",
    battery: "Pin",
  };
  const en: Record<DeviceMetricKind, string> = {
    heart: "Heart",
    steps: "Steps",
    sleep: "Sleep",
    spo2: "SpO2",
    pressure: "Pressure",
    temperature: "Temp",
    calories: "Calories",
    battery: "Battery",
  };
  return language === "vi" ? vi[metric] : en[metric];
}

/** Returns the MaterialIcons name for a device */
export function getDeviceIcon(
  device: UnifiedDeviceSource,
): keyof typeof MaterialIcons.glyphMap {
  if (
    device.kind === "healthconnect" ||
    device.kind === "healthkit"
  )
    return "health-and-safety";
  if (device.kind === "ble") {
    const lower = `${device.title} ${device.subtitle}`.toLowerCase();
    if (
      lower.includes("chest") ||
      lower.includes("strap") ||
      lower.includes("polar")
    )
      return "monitor-heart";
    if (lower.includes("watch")) return "watch";
    return "watch";
  }
  return "devices-other";
}
