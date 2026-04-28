/**
 * PermissionModal - Guide for permission issues.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import type { PermissionGuide } from "@/domains/device-dashboard/models";
import type { DashboardTheme } from "./DashboardTheme";

type PermissionModalProps = {
  guide: PermissionGuide | null;
  language: string;
  ui: DashboardTheme;
  onClose: () => void;
  onOpenSettings: (sourceKind: PermissionGuide["sourceKind"]) => void;
};

export function PermissionModal({
  guide,
  language,
  ui,
  onClose,
  onOpenSettings,
}: PermissionModalProps) {
  return (
    <Modal
      visible={!!guide}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.backdrop,
          {
            backgroundColor: ui.modalBg,
            justifyContent: "center",
          },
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
          <MaterialIcons name="privacy-tip" size={32} color={ui.accent} />
          <Text style={[styles.title, { color: ui.textPrimary }]}>
            {guide?.title}
          </Text>
          <Text style={[styles.body, { color: ui.textSecondary }]}>
            {guide?.body}
          </Text>
          <View style={styles.actions}>
            <Pressable
              style={[styles.btnSecondary, { borderColor: ui.cardBorder }]}
              onPress={onClose}
            >
              <Text
                style={[
                  styles.btnSecondaryText,
                  { color: ui.textPrimary },
                ]}
              >
                {language === "vi" ? "Đóng" : "Close"}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.btnPrimary, { backgroundColor: ui.accent }]}
              onPress={() => {
                onClose();
                if (guide?.sourceKind) onOpenSettings(guide.sourceKind);
              }}
            >
              <Text style={styles.btnPrimaryText}>
                {guide?.settingsLabel}
              </Text>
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
  },
  card: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 24,
    margin: 20,
    alignItems: "center",
  },
  title: {
    fontSize: 18,
    fontWeight: "800",
    marginTop: 12,
    textAlign: "center",
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 10,
    textAlign: "center",
  },
  actions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 20,
  },
  btnSecondary: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  btnSecondaryText: {
    fontSize: 14,
    fontWeight: "700",
  },
  btnPrimary: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  btnPrimaryText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },
});
