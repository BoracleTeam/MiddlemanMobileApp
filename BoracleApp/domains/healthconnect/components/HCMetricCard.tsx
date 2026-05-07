/**
 * HCMetricCard — individual health metric tile.
 * Part of HealthConnectDashboard.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";

type MetricCardProps = {
  label: string;
  labelVi: string;
  icon: React.ComponentProps<typeof MaterialIcons>["name"];
  color: string;
  bg: string;
  value: string;
  time: string;
  language: "vi" | "en";
};

export function HCMetricCard({
  label,
  labelVi,
  icon,
  color,
  bg,
  value,
  time,
  language,
}: MetricCardProps) {
  return (
    <View style={[s.tile, { borderColor: `${color}30` }]}>
      <View style={[s.iconWrap, { backgroundColor: bg }]}>
        <MaterialIcons name={icon} size={18} color={color} />
      </View>
      <Text style={[s.label, { color: color }]}>
        {language === "vi" ? labelVi : label}
      </Text>
      <Text style={[s.value, { color }]}>{value}</Text>
      <Text style={s.time}>{time}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  tile: {
    width: "47%",
    borderRadius: 14,
    padding: 13,
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    backgroundColor: "#ffffff",
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 2,
  },
  label: {
    fontSize: 10,
    fontWeight: "600",
    textAlign: "center",
  },
  value: {
    fontSize: 17,
    fontWeight: "800",
    textAlign: "center",
  },
  time: {
    fontSize: 9,
    color: "#94a3b8",
  },
});
