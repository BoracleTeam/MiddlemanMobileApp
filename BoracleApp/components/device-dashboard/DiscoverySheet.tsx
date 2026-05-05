/**
 * DiscoverySheet - Modal for scanning and pairing BLE devices.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useEffect, useRef } from "react";
import {
  Animated,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import type { DiscoveryDevice } from "@/domains/device-dashboard/models";
import { dashboardStyles as s } from "./DashboardStyles";
import type { DashboardTheme } from "./DashboardTheme";

type DiscoverySheetProps = {
  visible: boolean;
  devices: DiscoveryDevice[];
  scanning: boolean;
  pairingDeviceId: string | null;
  connectedDeviceIds: string[];
  connectingDeviceIds: string[];
  ui: DashboardTheme;
  language: string;
  onClose: () => void;
  onPair: (deviceId: string) => void;
  onScan: () => void;
};

export function DiscoverySheet({
  visible,
  devices,
  scanning,
  pairingDeviceId,
  connectedDeviceIds,
  connectingDeviceIds,
  ui,
  language,
  onClose,
  onPair,
  onScan,
}: DiscoverySheetProps) {
  const pulse = useRef(new Animated.Value(1)).current;
  const vi = language === "vi";

  useEffect(() => {
    if (!visible || !scanning) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1.3,
          duration: 600,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 600,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse, scanning, visible]);

  const renderDevice = (device: DiscoveryDevice) => {
    const isConnecting = connectingDeviceIds?.includes(device.id) ?? false;
    const isConnected = connectedDeviceIds?.includes(device.id) ?? false;
    const isBusy = !!pairingDeviceId || isConnected || isConnecting;
    return (
      <Pressable
        key={device.id}
        onPress={() => onPair(device.id)}
        disabled={isBusy}
        style={({ pressed }) => [
          s.discoveryRow,
          {
            borderColor: ui.divider,
            backgroundColor: isConnected
              ? `${ui.success}10`
              : isConnecting
                ? `${ui.accent}10`
                : ui.cardBackground,
          },
          pressed && !isBusy && { opacity: 0.8 },
        ]}
      >
        <View style={s.discoveryIcon}>
          <MaterialIcons
            name="watch"
            size={22}
            color={isConnected ? ui.success : ui.accent}
          />
        </View>
        <View style={s.discoveryInfo}>
          <Text
            style={[s.discoveryName, { color: ui.textPrimary }]}
          >
            {device.name}
          </Text>
          <Text
            style={[s.discoverySub, { color: ui.textSecondary }]}
          >
            {device.subtitle}
          </Text>
        </View>
        <View style={s.discoveryAction}>
          {pairingDeviceId === device.id || isConnecting ? (
            <Animated.View style={{ transform: [{ scale: pulse }] }}>
              <View
                style={[
                  s.scanDot,
                  { backgroundColor: ui.accent },
                ]}
              />
            </Animated.View>
          ) : isConnected ? (
            <MaterialIcons
              name="check-circle"
              size={22}
              color={ui.success}
            />
          ) : (
            <MaterialIcons
              name="add-circle-outline"
              size={22}
              color={ui.accent}
            />
          )}
        </View>
      </Pressable>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={[s.modalBackdrop, { backgroundColor: ui.modalBg }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          style={[
            s.sheet,
            { backgroundColor: ui.pageBackground },
          ]}
        >
          {/* Header */}
          <View style={s.sheetHeader}>
            <View style={s.sheetTitleRow}>
              <Text
                style={[s.sheetTitle, { color: ui.textPrimary }]}
              >
                {vi
                  ? "Thiết bị phát hiện được"
                  : "Discovered Devices"}
              </Text>
              <Pressable
                onPress={onClose}
                style={s.sheetClose}
              >
                <MaterialIcons
                  name="close"
                  size={24}
                  color={ui.textSecondary}
                />
              </Pressable>
            </View>
            <Pressable
              style={s.scanIndicator}
              onPress={scanning ? undefined : onScan}
              disabled={scanning}
            >
              <Animated.View style={{ transform: [{ scale: scanning ? pulse : 1 }] }}>
                <View
                  style={[
                    s.scanDot,
                    {
                      backgroundColor: scanning
                        ? ui.accent
                        : ui.neutral,
                    },
                  ]}
                />
              </Animated.View>
              <Text style={[s.scanText, { color: ui.textSecondary }]}>
                {scanning
                  ? vi
                    ? "Đang quét..."
                    : "Scanning..."
                  : vi
                    ? "Quét lại thiết bị"
                    : "Tap to retry scan"}
              </Text>
            </Pressable>
          </View>

          {/* Device List */}
          {devices.length === 0 ? (
            <View style={s.emptyDiscovery}>
              <MaterialIcons
                name="bluetooth-searching"
                size={48}
                color={ui.neutral}
              />
              <Text style={[s.emptyText, { color: ui.textSecondary }]}>
                {scanning
                  ? vi
                    ? "Đang tìm thiết bị..."
                    : "Searching for devices..."
                  : vi
                    ? "Nhấn nút quét để bắt đầu"
                    : "Tap scan to start"}
              </Text>
            </View>
          ) : (
            <FlatList
              data={devices}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => renderDevice(item)}
              style={s.discoveryList}
              showsVerticalScrollIndicator={false}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}
