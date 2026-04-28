/**
 * ConfirmModal - Confirmation dialog for dangerous actions.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import type { DashboardTheme } from "./DashboardTheme";

type ConfirmModalProps = {
  visible: boolean;
  ui: DashboardTheme;
  language: string;
  title: string;
  message: string;
  confirmText: string;
  confirmColor: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  iconColor: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmModal({
  visible,
  ui,
  language,
  title,
  message,
  confirmText,
  confirmColor,
  icon,
  iconColor,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View
        style={[
          styles.backdrop,
          { backgroundColor: ui.modalBg },
        ]}
      >
        <View
          style={[
            styles.card,
            {
              backgroundColor: ui.cardBackground,
              borderColor: ui.cardBorder,
            },
          ]}
        >
          {/* Warning Icon */}
          <View style={[styles.iconWrap, { backgroundColor: `${iconColor}15` }]}>
            <MaterialIcons name={icon} size={32} color={iconColor} />
          </View>

          {/* Title */}
          <Text style={[styles.title, { color: ui.textPrimary }]}>
            {title}
          </Text>

          {/* Message */}
          <Text style={[styles.message, { color: ui.textSecondary }]}>
            {message}
          </Text>

          {/* Buttons */}
          <View style={styles.buttons}>
            <Pressable
              onPress={onCancel}
              style={({ pressed }) => [
                styles.btnCancel,
                {
                  borderColor: ui.cardBorder,
                  backgroundColor: ui.chipBg,
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Text
                style={[
                  styles.btnCancelText,
                  { color: ui.textPrimary },
                ]}
              >
                {language === "vi" ? "Hủy" : "Cancel"}
              </Text>
            </Pressable>
            <Pressable
              onPress={onConfirm}
              style={({ pressed }) => [
                styles.btnDanger,
                { backgroundColor: confirmColor },
                pressed && { opacity: 0.8 },
              ]}
            >
              <MaterialIcons name={icon} size={18} color="#ffffff" />
              <Text style={styles.btnDangerText}>{confirmText}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: "800",
    textAlign: "center",
    marginBottom: 8,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    marginBottom: 20,
  },
  buttons: {
    flexDirection: "row",
    gap: 12,
    width: "100%",
  },
  btnCancel: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  btnCancelText: {
    fontSize: 14,
    fontWeight: "700",
  },
  btnDanger: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 14,
    borderRadius: 12,
  },
  btnDangerText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },
});
