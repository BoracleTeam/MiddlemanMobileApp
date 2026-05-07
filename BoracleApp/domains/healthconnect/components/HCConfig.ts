/**
 * HCConfig — shared configuration for Health Connect dashboard.
 * Contains MCFG definitions, format helpers, and theme colors.
 */
import type { ComponentProps } from "react";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";

export type MCfg = {
  label: string;
  labelVi: string;
  icon: ComponentProps<typeof MaterialIcons>["name"];
  color: string;
  bg: string;
  desc: string;
  descVi: string;
};

export const HC_MCFG: Record<string, MCfg> = {
  HEART_RATE: { label: "Heart Rate", labelVi: "Nhịp tim", icon: "favorite", color: "#E53935", bg: "#FFEBEE", desc: "bpm, 30-250", descVi: "bpm, 30-250" },
  RESTING_HEART_RATE: { label: "Resting HR", labelVi: "Nhịp tim nghỉ", icon: "favorite-border", color: "#C62828", bg: "#FFEBEE", desc: "bpm", descVi: "bpm" },
  HEART_RATE_VARIABILITY: { label: "HRV", labelVi: "HRV", icon: "show-chart", color: "#6A1B9A", bg: "#F3E5F5", desc: "ms (RMSSD)", descVi: "ms (RMSSD)" },
  BLOOD_PRESSURE: { label: "Blood Pressure", labelVi: "Huyết áp", icon: "health-and-safety", color: "#D81B60", bg: "#FCE4EC", desc: "mmHg", descVi: "mmHg" },
  SPO2: { label: "SpO₂", labelVi: "SpO₂", icon: "air", color: "#0288D1", bg: "#E1F5FE", desc: "%, 0-100", descVi: "%, 0-100" },
  BODY_TEMPERATURE: { label: "Body Temp", labelVi: "Nhiệt độ", icon: "thermostat", color: "#F57C00", bg: "#FFF3E0", desc: "°C", descVi: "°C" },
  RESPIRATORY_RATE: { label: "Resp Rate", labelVi: "Nhịp thở", icon: "waves", color: "#00695C", bg: "#E0F2F1", desc: "br/min", descVi: "br/phút" },
  WEIGHT: { label: "Weight", labelVi: "Cân nặng", icon: "monitor-weight", color: "#5D4037", bg: "#EFEBE9", desc: "kg", descVi: "kg" },
  HEIGHT: { label: "Height", labelVi: "Chiều cao", icon: "height", color: "#1565C0", bg: "#E3F2FD", desc: "m", descVi: "m" },
  BODY_FAT_PERCENTAGE: { label: "Body Fat", labelVi: "Mỡ cơ thể", icon: "percent", color: "#AD1457", bg: "#FCE4EC", desc: "%", descVi: "%" },
  BODY_MASS_INDEX: { label: "BMI", labelVi: "BMI", icon: "straighten", color: "#00838F", bg: "#E0F7FA", desc: "index", descVi: "chỉ số" },
  LEAN_BODY_MASS: { label: "Lean Mass", labelVi: "Khối nạc", icon: "fitness-center", color: "#558B2F", bg: "#F1F8E9", desc: "kg", descVi: "kg" },
  BASAL_METABOLIC_RATE: { label: "BMR", labelVi: "BMR", icon: "local-fire-department", color: "#E65100", bg: "#FFF8E1", desc: "kcal/day", descVi: "kcal/ngày" },
  STEPS: { label: "Steps", labelVi: "Số bước", icon: "directions-walk", color: "#2E7D32", bg: "#E8F5E9", desc: "cumulative", descVi: "lũy kế" },
  DISTANCE: { label: "Distance", labelVi: "Quãng đường", icon: "route", color: "#6A1B9A", bg: "#F3E5F5", desc: "meters", descVi: "mét" },
  ACTIVE_CALORIES: { label: "Active Cal", labelVi: "Calo hoạt động", icon: "local-fire-department", color: "#E64A19", bg: "#FBE9E7", desc: "kcal", descVi: "kcal" },
  BASAL_CALORIES: { label: "Basal Cal", labelVi: "Calo nền", icon: "battery-charging-full", color: "#9C27B0", bg: "#F3E5F5", desc: "kcal", descVi: "kcal" },
  FLOORS_CLIMBED: { label: "Floors", labelVi: "Số tầng", icon: "stairs", color: "#00695C", bg: "#E0F2F1", desc: "floors", descVi: "tầng" },
  SLEEP: { label: "Sleep", labelVi: "Giấc ngủ", icon: "bedtime", color: "#303F9F", bg: "#E8EAF6", desc: "minutes", descVi: "phút" },
  HYDRATION: { label: "Hydration", labelVi: "Nước uống", icon: "water-drop", color: "#0288D1", bg: "#E1F5FE", desc: "mL", descVi: "mL" },
};

export function formatAgo(ts: number | null, lang: "vi" | "en") {
  if (!ts) return "-";
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return lang === "vi" ? `${s}s` : `${s}s`;
  if (s < 3600) return lang === "vi" ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 60)}m`;
  if (s < 86400) return lang === "vi" ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 3600)}h`;
  return lang === "vi" ? `${Math.floor(s / 86400)}d` : `${Math.floor(s / 86400)}d`;
}

export function formatClock(ts: number) {
  return new Date(ts).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function fmtVal(value: number, type: string): string {
  switch (type) {
    case "HEART_RATE":
    case "RESTING_HEART_RATE":
      return `${Math.round(value)} bpm`;
    case "HEART_RATE_VARIABILITY":
      return `${value.toFixed(1)} ms`;
    case "BLOOD_PRESSURE":
      return `${Math.round(value)} mmHg`;
    case "SPO2":
      return `${Math.round(value)}%`;
    case "BODY_TEMPERATURE":
      return `${value.toFixed(1)} °C`;
    case "RESPIRATORY_RATE":
      return `${Math.round(value)} br/min`;
    case "WEIGHT":
    case "LEAN_BODY_MASS":
      return `${value.toFixed(1)} kg`;
    case "HEIGHT":
      return `${value.toFixed(2)} m`;
    case "BODY_FAT_PERCENTAGE":
      return `${value.toFixed(1)}%`;
    case "BODY_MASS_INDEX":
      return value.toFixed(1);
    case "BASAL_METABOLIC_RATE":
      return `${Math.round(value)} kcal/d`;
    case "STEPS":
    case "FLOORS_CLIMBED":
      return Math.round(value).toLocaleString();
    case "DISTANCE":
      return `${(value / 1000).toFixed(2)} km`;
    case "ACTIVE_CALORIES":
    case "BASAL_CALORIES":
      return `${Math.round(value)} kcal`;
    case "SLEEP": {
      const h = Math.floor(value / 60);
      const m = Math.round(value % 60);
      return h > 0 ? `${h}h ${m}m` : `${m}m`;
    }
    case "HYDRATION":
      return `${Math.round(value)} mL`;
    default:
      return String(Math.round(value));
  }
}
