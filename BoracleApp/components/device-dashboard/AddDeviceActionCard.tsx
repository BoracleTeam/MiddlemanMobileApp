/**
 * AddDeviceActionCard - Card for adding new devices (connect Health Connect, HealthKit, or BLE scan).
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { dashboardStyles as s } from "./DashboardStyles";
import type { DashboardTheme } from "./DashboardTheme";

type AddDeviceActionCardProps = {
  ui: DashboardTheme;
  language: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  iconColor?: string;
  title: string;
  description: string;
  buttonText: string;
  buttonIcon?: keyof typeof MaterialIcons.glyphMap;
  isLoading?: boolean;
  onPress: () => void;
  disabled?: boolean;
};

export function AddDeviceActionCard({
  ui,
  language,
  icon,
  iconColor,
  title,
  description,
  buttonText,
  buttonIcon,
  isLoading,
  onPress,
  disabled,
}: AddDeviceActionCardProps) {
  return (
    <View
      style={[
        s.addCard,
        {
          backgroundColor: ui.cardBackground,
          borderColor: ui.cardBorder,
        },
      ]}
    >
      <View
        style={[
          s.addCardIcon,
          {
            backgroundColor: `${iconColor || ui.accent}15`,
          },
        ]}
      >
        <MaterialIcons
          name={icon}
          size={24}
          color={iconColor || ui.accent}
        />
      </View>
      <View style={s.addCardContent}>
        <Text style={[s.addCardTitle, { color: ui.textPrimary }]}>
          {title}
        </Text>
        <Text style={[s.addCardDesc, { color: ui.textSecondary }]}>
          {description}
        </Text>
      </View>
      <Pressable
        onPress={onPress}
        disabled={disabled || isLoading}
        style={({ pressed }) => [
          s.addCardButton,
          { backgroundColor: ui.accent },
          (disabled || isLoading) && { opacity: 0.6 },
          pressed && { opacity: 0.8 },
        ]}
      >
        {isLoading ? (
          <ActivityIndicator size="small" color="#ffffff" />
        ) : (
          <>
            {buttonIcon && (
              <MaterialIcons name={buttonIcon} size={16} color="#ffffff" />
            )}
            <Text style={s.addCardButtonText}>{buttonText}</Text>
          </>
        )}
      </Pressable>
    </View>
  );
}
