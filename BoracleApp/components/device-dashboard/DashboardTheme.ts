/**
 * DashboardTheme - Type definition and theme factory for the device dashboard.
 */
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useMemo } from "react";

export type DashboardTheme = {
  pageBackground: string;
  sectionHeader: string;
  sectionSub: string;
  cardBackground: string;
  cardBorder: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  success: string;
  danger: string;
  warning: string;
  neutral: string;
  shadow: string;
  chipBg: string;
  divider: string;
  modalBg: string;
  greyedOut: string;
};

/** Creates the theme based on color scheme */
export function useDashboardTheme(): DashboardTheme {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  return useMemo(
    () => ({
      pageBackground: isDark ? "#0f172a" : "#f0f4f8",
      sectionHeader: isDark ? "#f1f5f9" : "#1e293b",
      sectionSub: isDark ? "#94a3b8" : "#64748b",
      cardBackground: isDark ? "#1e293b" : "#ffffff",
      cardBorder: isDark ? "#334155" : "#e2e8f0",
      textPrimary: isDark ? "#f1f5f9" : "#0f172a",
      textSecondary: isDark ? "#94a3b8" : "#64748b",
      accent: "#0ea5e9",
      success: "#22c55e",
      danger: "#ef4444",
      warning: "#f59e0b",
      neutral: "#64748b",
      shadow: isDark ? "#000000" : "#0a1929",
      chipBg: isDark ? "#334155" : "#f1f5f9",
      divider: isDark ? "#334155" : "#e2e8f0",
      modalBg: "rgba(0, 0, 0, 0.6)",
      greyedOut: isDark ? "#1e293b" : "#f1f5f9",
    }),
    [isDark],
  );
}
