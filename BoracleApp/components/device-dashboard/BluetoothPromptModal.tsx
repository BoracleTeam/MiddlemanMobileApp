/**
 * BluetoothPromptModal - Alert when Bluetooth is off or lacks permissions.
 * Mimics nRF Connect behavior: direct permission requests without navigating to Settings.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { Linking, Modal, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, View } from "react-native";

import type { DashboardTheme } from "./DashboardTheme";

export type BluetoothPromptReason = "poweredOff" | "unauthorized" | "unknown";

type BluetoothPromptModalProps = {
  visible: boolean;
  reason: BluetoothPromptReason;
  language: string;
  ui: DashboardTheme;
  onClose: () => void;
  onOpenSettings: () => void;
  onPermissionGranted?: () => void;
};

export function BluetoothPromptModal({
  visible,
  reason,
  language,
  ui,
  onClose,
  onOpenSettings,
  onPermissionGranted,
}: BluetoothPromptModalProps) {
  const vi = language === "vi";

  /**
   * Request Bluetooth permissions directly (mimics nRF Connect behavior).
   * Shows system permission dialog without navigating to Settings.
   */
  const requestBluetoothPermissions = async () => {
    if (Platform.OS !== 'android') {
      onClose();
      return;
    }

    try {
      // Request BLUETOOTH_SCAN and BLUETOOTH_CONNECT permissions
      const results = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ]);

      const allGranted = Object.values(results).every(
        result => result === PermissionsAndroid.RESULTS.GRANTED
      );

      if (allGranted) {
        onClose();
        onPermissionGranted?.();
        console.log('[BluetoothPromptModal] All Bluetooth permissions granted');
      } else {
        // Some permissions denied - show rationale or open settings
        const deniedPermissions = Object.entries(results)
          .filter(([, result]) => result === PermissionsAndroid.RESULTS.DENIED)
          .map(([perm]) => perm);

        if (deniedPermissions.length > 0) {
          console.log('[BluetoothPromptModal] Some permissions denied:', deniedPermissions);
          // Show rationale or open settings for the user to manually enable
          onClose();
          // Optionally open settings if user denied
          onOpenSettings();
        }
      }
    } catch (error) {
      console.error('[BluetoothPromptModal] Permission request error:', error);
      onClose();
      onOpenSettings();
    }
  };

  /**
   * Request location permission (required for BLE scanning on older Android versions).
   */
  const requestLocationPermission = async () => {
    if (Platform.OS !== 'android') return;

    try {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
          title: vi ? 'Quyền Vị trí' : 'Location Permission',
          message: vi
            ? 'Cần quyền vị trí để quét thiết bị Bluetooth LE'
            : 'Location permission is required to scan for BLE devices',
          buttonNeutral: vi ? 'Hỏi sau' : 'Ask Me Later',
          buttonNegative: vi ? 'Từ chối' : 'Deny',
          buttonPositive: vi ? 'Đồng ý' : 'Allow',
        }
      );

      if (result === PermissionsAndroid.RESULTS.GRANTED) {
        console.log('[BluetoothPromptModal] Location permission granted');
      }
    } catch (error) {
      console.error('[BluetoothPromptModal] Location permission error:', error);
    }
  };

  /**
   * Open Android Bluetooth settings directly.
   */
  const openBluetoothSettings = async () => {
    try {
      // Try to open Bluetooth settings directly
      await Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS');
    } catch {
      // Fallback to general app settings
      onOpenSettings();
    }
  };

  const getContent = () => {
    switch (reason) {
      case "poweredOff":
        return {
          icon: "bluetooth-disabled",
          title: vi ? "Bluetooth đang tắt" : "Bluetooth is Off",
          body: vi
            ? "Bật Bluetooth để quét và kết nối thiết bị đeo tay."
            : "Turn on Bluetooth to scan and connect wearable devices.",
          primaryBtn: vi ? "Bật Bluetooth" : "Turn On Bluetooth",
          secondaryBtn: vi ? "Cấp quyền" : "Grant Permission",
        };
      case "unauthorized":
        return {
          icon: "lock",
          title: vi ? "Cần quyền Bluetooth" : "Bluetooth Permission Required",
          body: vi
            ? "App cần quyền Bluetooth để kết nối thiết bị. Nhấn 'Cấp quyền' để cho phép ngay."
            : "This app needs Bluetooth permission to connect devices. Tap 'Grant Permission' to allow.",
          primaryBtn: vi ? "Cấp quyền" : "Grant Permission",
          secondaryBtn: vi ? "Mở Cài đặt" : "Open Settings",
        };
      case "unknown":
      default:
        return {
          icon: "bluetooth-searching",
          title: vi ? "Bluetooth không khả dụng" : "Bluetooth Unavailable",
          body: vi
            ? "Không thể kiểm tra trạng thái Bluetooth. Vui lòng đảm bảo Bluetooth hoạt động bình thường."
            : "Unable to check Bluetooth status. Please ensure Bluetooth is working properly.",
          primaryBtn: vi ? "Thử lại" : "Try Again",
          secondaryBtn: null,
        };
    }
  };

  const content = getContent();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={[styles.backdrop, { backgroundColor: ui.modalBg }]}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: ui.cardBackground,
              borderColor: ui.cardBorder,
            },
          ]}
        >
          <View
            style={[
              styles.iconContainer,
              { backgroundColor: `${ui.accent}15` },
            ]}
          >
            <MaterialIcons name={content.icon as any} size={40} color={ui.accent} />
          </View>

          <Text style={[styles.title, { color: ui.textPrimary }]}>
            {content.title}
          </Text>

          <Text style={[styles.body, { color: ui.textSecondary }]}>
            {content.body}
          </Text>

          <View style={styles.actions}>
            <Pressable
              style={[styles.btnSecondary, { borderColor: ui.cardBorder }]}
              onPress={() => {
                onClose();
                if (reason === "poweredOff") {
                  openBluetoothSettings();
                } else if (reason === "unauthorized") {
                  onOpenSettings();
                }
              }}
            >
              <Text style={[styles.btnSecondaryText, { color: ui.textPrimary }]}>
                {content.secondaryBtn ?? (vi ? "Hủy" : "Cancel")}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.btnPrimary, { backgroundColor: ui.accent }]}
              onPress={() => {
                onClose();
                if (reason === "poweredOff") {
                  // Try to open Bluetooth settings directly
                  openBluetoothSettings();
                } else if (reason === "unauthorized") {
                  // Request permissions directly (nRF Connect style)
                  requestBluetoothPermissions();
                  requestLocationPermission();
                }
              }}
            >
              <Text style={styles.btnPrimaryText}>{content.primaryBtn}</Text>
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
    backgroundColor: "rgba(0, 0, 0, 0.5)",
  },
  card: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 24,
    margin: 20,
    alignItems: "center",
    width: "85%",
    maxWidth: 340,
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: "800",
    textAlign: "center",
    marginBottom: 8,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    marginBottom: 20,
  },
  actions: {
    flexDirection: "row",
    gap: 12,
    width: "100%",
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
