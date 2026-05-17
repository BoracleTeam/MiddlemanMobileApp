import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { EmptyState } from './EmptyState';

export interface DiscoveredDevice {
  id: string;
  name: string;
  rssi?: number;
  serviceUUIDs?: string[];
}

// Non-BLE IDs to filter out from discovery results
const NON_BLE_DEVICE_IDS = [
  'healthconnect:android',
  'HEALTH_CONNECT',
  'HEALTH_KIT',
  'MANUAL_ENTRY',
  'manual',
  'healthconnect',
  'healthkit',
];

// Health Device Service UUIDs (standard BLE Health Device Profile)
const HEALTH_SERVICE_UUIDS = [
  '180d',    // Heart Rate
  '1822',    // SpO2
  '1810',    // Blood Pressure
  '1809',    // Temperature
  '181a',    // Environmental Sensing
  '181d',    // Weight Scale
  '1808',    // Glucose
];

function isNonBleDevice(device: DiscoveredDevice): boolean {
  const id = device.id.toLowerCase();
  const name = device.name?.toLowerCase() || '';
  return NON_BLE_DEVICE_IDS.some(
    pattern => id.includes(pattern.toLowerCase()) || name.includes(pattern.toLowerCase())
  );
}

// Check if device has health-related services
function hasHealthServices(device: DiscoveredDevice): boolean {
  const uuids = device.serviceUUIDs || [];
  if (uuids.length === 0) return true; // Show devices without UUID data
  return uuids.some(uuid => {
    const lower = uuid.toLowerCase();
    return HEALTH_SERVICE_UUIDS.some(huuid => lower.includes(huuid));
  });
}

export interface ScanModalProps {
  visible: boolean;
  onClose: () => void;
  discoveredDevices: DiscoveredDevice[];
  onDevicePress: (id: string, device: DiscoveredDevice) => void;
  onScanToggle: () => void; // Start scanning
  onStopScan: () => void; // Stop scanning
  isScanning: boolean;
  isLoading?: boolean;
  modalDidStartScan?: boolean;
  theme: {
    pageBackground: string;
    divider: string;
    textPrimary: string;
    textSecondary: string;
    accent: string;
    cardBackground: string;
    cardBorder: string;
    danger: string;
    chipBg: string;
    modalBg?: string;
  };
  language?: string;
}

const SCAN_DURATION_SECONDS = 5;

export function ScanModal({
  visible,
  onClose,
  discoveredDevices,
  onDevicePress,
  onScanToggle,
  onStopScan,
  isScanning,
  isLoading,
  modalDidStartScan,
  theme,
  language = 'en',
}: ScanModalProps) {
  const [showAllDevices, setShowAllDevices] = useState(false);
  const [localScanning, setLocalScanning] = useState(false);
  const [countdown, setCountdown] = useState(5);
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const hasStartedRef = useRef(false);

  const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);

  const displayedDevices = showAllDevices
    ? discoveredDevices
    : discoveredDevices.filter(d => {
        // Filter out non-BLE devices (Health Connect, Health Kit, Manual)
        if (isNonBleDevice(d)) return false;
        // Filter to only health-related devices
        if (!hasHealthServices(d)) return false;
        return true;
      });

  // Start scanning
  const startScanning = () => {
    if (localScanning) return;
    setCountdown(5);
    setLocalScanning(true);
    onScanToggle();
  };

  // Stop scanning
  const stopScanning = () => {
    setLocalScanning(false);
    onStopScan();
  };

  // Countdown timer
  useEffect(() => {
    if (!localScanning) {
      if (countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
      return;
    }

    if (countdown <= 0) {
      stopScanning();
      return;
    }

    countdownIntervalRef.current = setInterval(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => {
      if (countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
    };
  }, [localScanning, countdown]);

  // Auto-start when modal opens (only once)
  useEffect(() => {
    if (visible && !hasStartedRef.current) {
      hasStartedRef.current = true;
      const timer = setTimeout(() => {
        startScanning();
      }, 300);
      return () => clearTimeout(timer);
    }
    if (!visible) {
      hasStartedRef.current = false;
      setLocalScanning(false);
      setCountdown(5);
    }
  }, [visible]);

  // Pulse animation
  useEffect(() => {
    if (!localScanning) {
      pulseAnim.setValue(1);
      return;
    }
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.3,
          duration: 600,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 600,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [localScanning, pulseAnim]);

  // Handle scan more button
  const handleScanMore = () => {
    startScanning();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={[styles.backdrop, { backgroundColor: theme.modalBg || 'rgba(0,0,0,0.5)' }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: theme.pageBackground }]}>
          {/* Drag Handle */}
          <View style={styles.dragHandle}>
            <View style={[styles.dragHandleBar, { backgroundColor: theme.divider }]} />
          </View>

          {/* Header */}
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.textPrimary }]}>
              {tr('Thiết bị Bluetooth', 'Bluetooth Devices')}
            </Text>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <MaterialIcons name="keyboard-arrow-down" size={28} color={theme.textSecondary} />
            </Pressable>
          </View>

          {/* Scanning Status */}
          <View
            style={[
              styles.scanStatus,
              {
                backgroundColor: localScanning
                  ? `${theme.accent}15`
                  : `${theme.textSecondary}10`,
              },
            ]}
          >
            <Pressable
              style={styles.scanStatusLeft}
              onPress={localScanning ? undefined : handleScanMore}
            >
              {localScanning ? (
                <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
                  <View
                    style={[
                      styles.scanDot,
                      { backgroundColor: theme.accent },
                    ]}
                  />
                </Animated.View>
              ) : (
                <View
                  style={[
                    styles.scanDot,
                    { backgroundColor: theme.textSecondary },
                  ]}
                />
              )}
              <View>
                <Text style={[styles.scanStatusTitle, { color: theme.textPrimary }]}>
                  {localScanning
                    ? tr('Đang dò...', 'Scanning...')
                    : displayedDevices.length > 0
                      ? tr('Hoàn tất', 'Complete')
                      : tr('Dò thiết bị', 'Scan Devices')}
                </Text>
                <Text style={[styles.scanStatusSub, { color: theme.textSecondary }]}>
                  {localScanning
                    ? tr('Đang tìm thiết bị Bluetooth', 'Searching for Bluetooth devices')
                    : displayedDevices.length > 0
                      ? tr(`${displayedDevices.length} thiết bị tìm thấy`, `${displayedDevices.length} devices found`)
                      : tr('Nhấn để dò thêm', 'Tap to scan more')}
                </Text>
              </View>
            </Pressable>
            <View style={[styles.countdownBadge, { backgroundColor: localScanning ? `${theme.accent}15` : `${theme.textSecondary}10` }]}>
              {localScanning ? (
                <ActivityIndicator size="small" color={theme.accent} />
              ) : (
                <MaterialIcons name="refresh" size={20} color={theme.textSecondary} />
              )}
            </View>
          </View>

          {/* Toggle Show All */}
          <Pressable
            style={[
              styles.toggleBtn,
              {
                backgroundColor: showAllDevices ? theme.accent : 'transparent',
                borderColor: theme.divider,
              },
            ]}
            onPress={() => setShowAllDevices(!showAllDevices)}
          >
            <MaterialIcons
              name={showAllDevices ? 'visibility' : 'visibility-off'}
              size={16}
              color={showAllDevices ? '#fff' : theme.textSecondary}
            />
            <Text
              style={[
                styles.toggleBtnText,
                { color: showAllDevices ? '#fff' : theme.textSecondary },
              ]}
            >
              {tr('Hiện tất cả', 'Show All')}
            </Text>
          </Pressable>

          {/* Device List */}
          {displayedDevices.length === 0 ? (
            <View style={styles.emptyContainer}>
              <EmptyState
                icon="bluetooth-searching"
                title={localScanning ? tr('Đang tìm...', 'Searching...') : tr('Không tìm thấy', 'No Devices Found')}
                subtitle={localScanning ? tr('Đang quét thiết bị Bluetooth', 'Scanning for Bluetooth devices') : tr('Nhấn để dò thêm', 'Tap to scan more')}
                theme={theme}
              />
            </View>
          ) : (
            <FlatList
              data={displayedDevices}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <Pressable
                  style={[styles.deviceItem, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}
                  onPress={() => onDevicePress(item.id, item)}
                >
                  <View style={[styles.deviceIcon, { backgroundColor: `${theme.accent}20` }]}>
                    <MaterialIcons name="watch" size={20} color={theme.accent} />
                  </View>
                  <View style={styles.deviceInfo}>
                    <View style={styles.deviceNameContainer}>
                      <Text style={[styles.deviceName, { color: theme.textPrimary }]} numberOfLines={1}>
                        {item.name || item.id}
                      </Text>
                    </View>
                    {item.rssi !== undefined && (
                      <Text style={[styles.rssi, { color: theme.textSecondary }]}>
                        {item.rssi} dBm
                      </Text>
                    )}
                  </View>
                  <MaterialIcons name="add-circle" size={28} color={theme.accent} />
                </Pressable>
              )}
              style={styles.list}
              showsVerticalScrollIndicator={false}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    flex: 1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 40,
    maxHeight: '55%',
  },
  dragHandle: {
    alignItems: 'center',
    marginBottom: 12,
  },
  dragHandleBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
  },
  closeBtn: {
    padding: 4,
  },
  scanStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 14,
    marginBottom: 12,
  },
  scanStatusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  scanDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  scanStatusTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  scanStatusSub: {
    fontSize: 12,
    marginTop: 2,
  },
  countdownBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownText: {
    fontSize: 18,
    fontWeight: '800',
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 16,
  },
  toggleBtnText: {
    fontSize: 13,
    fontWeight: '500',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  list: {
    flex: 1,
    minHeight: 150,
  },
  deviceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    marginBottom: 10,
    borderWidth: 1,
  },
  deviceIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deviceInfo: {
    flex: 1,
    marginLeft: 12,
    marginRight: 8,
  },
  deviceName: {
    fontSize: 14,
    fontWeight: '600',
    maxWidth: '100%',
  },
  deviceNameContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
  },
  rssi: {
    fontSize: 11,
    marginTop: 2,
  },
});
