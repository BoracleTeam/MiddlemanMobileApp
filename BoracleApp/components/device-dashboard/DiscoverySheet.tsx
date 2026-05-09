/**
 * DiscoverySheet - Bottom sheet for scanning and pairing BLE devices.
 * Auto-scans for 5 seconds when opened, then stops.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useCallback, useEffect, useRef, useState } from "react";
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
  onStopScan: () => void; // Callback to stop scanning
};

const SCAN_DURATION_SECONDS = 5;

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
  onStopScan,
}: DiscoverySheetProps) {
  const pulse = useRef(new Animated.Value(1)).current;
  const [countdown, setCountdown] = useState(SCAN_DURATION_SECONDS);
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const vi = language === "vi";

  // Start auto-scan when sheet opens
  const startAutoScan = useCallback(() => {
    setCountdown(SCAN_DURATION_SECONDS);
    onScan();

    // Clear any existing interval
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
    }

    // Start countdown
    countdownIntervalRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          // Stop scanning when countdown reaches 0
          if (countdownIntervalRef.current) {
            clearInterval(countdownIntervalRef.current);
            countdownIntervalRef.current = null;
          }
          // Call the stop scan callback
          onStopScan();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, [onScan, onStopScan]);

  // Stop countdown when scanning stops or sheet closes
  const stopCountdown = useCallback(() => {
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (visible && !scanning) {
      // Auto-start scan when sheet opens
      startAutoScan();
    }
    return () => stopCountdown();
  }, [visible, scanning, startAutoScan, stopCountdown]);

  // Pulse animation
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

  // Handle manual scan (tap countdown)
  const handleScanMore = () => {
    startAutoScan();
  };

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
                  ? "Thiết bị Bluetooth"
                  : "Bluetooth Devices"}
              </Text>
              <Pressable
                onPress={onClose}
                style={s.sheetClose}
              >
                <MaterialIcons
                  name="keyboard-arrow-down"
                  size={28}
                  color={ui.textSecondary}
                />
              </Pressable>
            </View>

            {/* Scanning Status with Countdown */}
            <Pressable
              style={[s.scanStatusContainer, { backgroundColor: scanning ? `${ui.accent}15` : `${ui.neutral}10` }]}
              onPress={scanning ? undefined : handleScanMore}
            >
              <View style={s.scanStatusLeft}>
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
                <View style={s.scanStatusText}>
                  <Text style={[s.scanStatusTitle, { color: ui.textPrimary }]}>
                    {scanning
                      ? vi
                        ? "Đang dò thiết bị..."
                        : "Scanning..."
                      : countdown > 0 && devices.length === 0
                        ? vi
                          ? "Dò tiếp"
                          : "Scan more"
                        : vi
                          ? "Hoàn tất"
                          : "Done"}
                  </Text>
                  <Text style={[s.scanStatusSub, { color: ui.textSecondary }]}>
                    {scanning
                      ? vi
                        ? `Đang tìm... ${countdown}s`
                        : `Searching... ${countdown}s`
                      : devices.length > 0
                        ? vi
                          ? `${devices.length} thiết bị tìm thấy`
                          : `${devices.length} devices found`
                        : vi
                          ? "Nhấn để dò thêm"
                          : "Tap to scan more"}
                  </Text>
                </View>
              </View>
              <View style={s.scanCountdown}>
                {scanning ? (
                  <Text style={[s.countdownText, { color: ui.accent }]}>
                    {countdown}
                  </Text>
                ) : (
                  <MaterialIcons
                    name="refresh"
                    size={24}
                    color={ui.accent}
                  />
                )}
              </View>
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
