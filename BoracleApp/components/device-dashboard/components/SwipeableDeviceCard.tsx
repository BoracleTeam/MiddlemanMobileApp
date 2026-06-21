import React, { memo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { LiveMetricValue } from '@/shared/context/LiveMetricsContext';

const SCREEN_WIDTH = Dimensions.get('window').width;

/** Config for rendering each live metric chip in the device card.
 *  bloodPressureSystolic is a special combined entry — render checks both sys + dia. */
const LIVE_METRIC_CHIP_CONFIGS: Array<{
  key: keyof LiveMetricValue;
  icon: string;
  color: string;
  unit: string;
  decimals?: number;
  isCombined?: boolean;
}> = [
  { key: 'heartRate', icon: 'favorite', color: '#ef4444', unit: 'bpm' },
  { key: 'spO2', icon: 'air', color: '#3b82f6', unit: '%' },
  { key: 'temperature', icon: 'thermostat', color: '#8b5cf6', unit: '°C', decimals: 1 },
  { key: 'bloodPressureSystolic', icon: 'monitor-heart', color: '#f97316', unit: 'mmHg', isCombined: true },
];

export interface DeviceInfo {
  id: string;
  name: string;
  connectionState: 'connected' | 'connecting' | 'disconnected' | 'off';
  enabled: boolean;
  batteryPct?: number;
  lastSeenAt?: number;
  signalStrength?: number | null;
  lastSyncAt?: number | null;
  metricKinds?: string[];
  connectedAt?: number;
  /** Real-time metrics from BLE (live data) — uses shared type from LiveMetricsContext */
  liveMetrics?: LiveMetricValue;
}

export interface SwipeableDeviceCardProps {
  device: DeviceInfo;
  onPress: () => void;
  onDisconnect?: () => void;
  onReconnect?: () => void;
  onDelete: () => void;
  theme: {
    success: string;
    danger: string;
    accent: string;
    neutral: string;
    textPrimary: string;
    textSecondary: string;
    chipBg: string;
    cardBackground: string;
    cardBorder: string;
  };
  pendingState?: 'connecting' | 'disconnecting' | null;
  isReconnecting?: boolean;
  language?: string;
}

export const SwipeableDeviceCard = memo(SwipeableDeviceCardInner, areEqual);

// Custom comparison function for memo - only re-render when specific props change
function areEqual(
  prev: SwipeableDeviceCardProps,
  next: SwipeableDeviceCardProps
): boolean {
  if (prev.pendingState !== next.pendingState) return false;
  if (prev.isReconnecting !== next.isReconnecting) return false;
  if (prev.language !== next.language) return false;

  const prevDevice = prev.device;
  const nextDevice = next.device;
  if (prevDevice.connectionState !== nextDevice.connectionState) return false;
  if (prevDevice.enabled !== nextDevice.enabled) return false;
  if (prevDevice.batteryPct !== nextDevice.batteryPct) return false;
  if (prevDevice.signalStrength !== nextDevice.signalStrength) return false;
  if (prevDevice.lastSeenAt !== nextDevice.lastSeenAt) return false;
  if (prevDevice.connectedAt !== nextDevice.connectedAt) return false;
  if (prevDevice.lastSyncAt !== nextDevice.lastSyncAt) return false;

  // Shallow compare liveMetrics: re-render if any metric value changes
  const prevMetrics = prevDevice.liveMetrics;
  const nextMetrics = nextDevice.liveMetrics;
  if (prevMetrics === nextMetrics) return true;
  if (!prevMetrics || !nextMetrics) return false;

  for (const cfg of LIVE_METRIC_CHIP_CONFIGS) {
    if (prevMetrics[cfg.key] !== nextMetrics[cfg.key]) return false;
    if (cfg.isCombined && prevMetrics.bloodPressureDiastolic !== nextMetrics.bloodPressureDiastolic) return false;
  }

  // Theme comparison
  if (
    prev.theme.success !== next.theme.success ||
    prev.theme.danger !== next.theme.danger ||
    prev.theme.accent !== next.theme.accent
  ) return false;

  return true;
}

function SwipeableDeviceCardInner({
  device,
  onPress,
  onDisconnect,
  onReconnect,
  onDelete,
  theme,
  pendingState,
  isReconnecting,
  language = 'en',
}: SwipeableDeviceCardProps) {
  const translateX = useRef(new Animated.Value(0)).current;
  const containerMaxHeight = useRef(new Animated.Value(999)).current;
  const containerMarginBottom = useRef(new Animated.Value(10)).current;
  const [showDeletedOverlay, setShowDeletedOverlay] = useState(false);

  const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);

  const getStateConfig = () => {
    if (pendingState === 'connecting') {
      return { icon: 'bluetooth-searching', iconColor: '#3b82f6', bgColor: '#3b82f620', statusText: tr('Đang kết nối...', 'Connecting...'), statusColor: '#3b82f6' };
    }
    if (pendingState === 'disconnecting') {
      return { icon: 'bluetooth-searching', iconColor: theme.textSecondary, bgColor: theme.chipBg, statusText: tr('Đang ngắt...', 'Disconnecting...'), statusColor: theme.textSecondary };
    }

    switch (device.connectionState) {
      case 'connected':
        return { icon: 'bluetooth-connected', iconColor: theme.success, bgColor: theme.success + '20', statusText: tr('Đã kết nối', 'Connected'), statusColor: theme.success };
      case 'connecting':
        return { icon: 'bluetooth-searching', iconColor: '#3b82f6', bgColor: '#3b82f620', statusText: tr('Đang kết nối...', 'Connecting...'), statusColor: '#3b82f6' };
      case 'disconnected':
        return { icon: 'signal-cellular-alt', iconColor: '#f59e0b', bgColor: '#f59e0b20', statusText: tr('Ngoài tầm', 'Out of range'), statusColor: '#f59e0b' };
      case 'off':
        return { icon: 'power-settings-new', iconColor: theme.neutral, bgColor: theme.chipBg, statusText: tr('Đã tắt', 'Paused'), statusColor: theme.neutral };
    }
  };

  const stateConfig = getStateConfig();

  const formatLastSeen = (ts?: number) => {
    if (!ts) return '';
    const diff = Date.now() - ts;
    if (diff < 0 || diff > 7 * 24 * 60 * 60 * 1000) {
      return language === 'vi' ? 'Đã lâu' : 'A while ago';
    }
    const seconds = Math.floor(diff / 1000);
    if (seconds < 60) return language === 'vi' ? 'Vừa xong' : 'Just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return language === 'vi' ? `${minutes} phút trước` : `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return language === 'vi' ? `${hours} giờ trước` : `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return language === 'vi' ? `${days} ngày trước` : `${days}d ago`;
  };

  const getBatteryIcon = (level?: number) => {
    if (level === undefined) return null;
    if (level >= 90) return 'battery-full';
    if (level >= 60) return 'battery-5-bar';
    if (level >= 40) return 'battery-4-bar';
    if (level >= 20) return 'battery-2-bar';
    return 'battery-alert';
  };

  const getBatteryColor = (level?: number) => {
    if (level === undefined) return theme.textSecondary;
    if (level >= 50) return theme.success;
    if (level >= 20) return '#f59e0b';
    return theme.danger;
  };

  const handleSwipeLeft = () => {
    Animated.spring(translateX, { toValue: -70, useNativeDriver: true, tension: 100, friction: 10 }).start();
  };

  const handleSwipeRight = () => {
    Animated.spring(translateX, { toValue: 0, useNativeDriver: true, tension: 100, friction: 10 }).start();
  };

  const handleDeletePress = () => {
    setShowDeletedOverlay(true);
    setTimeout(() => {
      // Gọi delete ngay khi bắt đầu exit — không đợi animation xong.
      // Nếu fail, parent tự xử lý (toast/reload); animation là visual-only.
      onDelete();
      Animated.timing(translateX, { toValue: -SCREEN_WIDTH, duration: 260, useNativeDriver: true }).start();
      Animated.parallel([
        Animated.timing(containerMaxHeight, { toValue: 0, duration: 280, delay: 120, useNativeDriver: false }),
        Animated.timing(containerMarginBottom, { toValue: 0, duration: 280, delay: 120, useNativeDriver: false }),
      ]).start();
    }, 380);
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) => Math.abs(gestureState.dx) > 10,
      onPanResponderMove: (_, gestureState) => {
        if (gestureState.dx < 0) {
          translateX.setValue(Math.max(gestureState.dx, -70));
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx < -35) {
          handleSwipeLeft();
        } else {
          handleSwipeRight();
        }
      },
    })
  ).current;

  const renderLiveMetricChips = () => {
    if (!device.liveMetrics) return null;
    return (
      <View style={styles.liveMetricsRow}>
        {LIVE_METRIC_CHIP_CONFIGS.map(cfg => {
          if (cfg.isCombined) {
            // Blood pressure: show only when both systolic + diastolic are available
            const sys = device.liveMetrics!.bloodPressureSystolic;
            const dia = device.liveMetrics!.bloodPressureDiastolic;
            if (sys == null || dia == null) return null;
            return (
              <View key={cfg.key} style={[styles.liveMetricChip, { backgroundColor: cfg.color + '15' }]}>
                <MaterialIcons name={cfg.icon as any} size={12} color={cfg.color} />
                <Text style={[styles.liveMetricValue, { color: theme.textPrimary }]}>
                  {Math.round(sys)}/{Math.round(dia)}
                </Text>
                <Text style={[styles.liveMetricUnit, { color: theme.textSecondary }]}>{cfg.unit}</Text>
              </View>
            );
          }
          const value = device.liveMetrics![cfg.key];
          if (value == null) return null;
          return (
            <View key={cfg.key} style={[styles.liveMetricChip, { backgroundColor: cfg.color + '15' }]}>
              <MaterialIcons name={cfg.icon as any} size={12} color={cfg.color} />
              <Text style={[styles.liveMetricValue, { color: theme.textPrimary }]}>
                {cfg.decimals != null ? (value as number).toFixed(cfg.decimals) : value}
              </Text>
              <Text style={[styles.liveMetricUnit, { color: theme.textSecondary }]}>{cfg.unit}</Text>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <Animated.View style={{ maxHeight: containerMaxHeight, marginBottom: containerMarginBottom, overflow: 'hidden' }}>
    <View style={styles.container}>
      {showDeletedOverlay && (
        <View style={styles.deletedOverlay}>
          <MaterialIcons name="check-circle" size={20} color="#fff" />
          <Text style={styles.deletedText}>{tr('Đã xóa', 'Deleted')}</Text>
        </View>
      )}
      <Pressable style={[styles.deleteAction, { backgroundColor: theme.danger }]} onPress={handleDeletePress}>
        <MaterialIcons name="delete" size={20} color="#fff" />
        <Text style={styles.deleteText}>{tr('Xóa', 'Delete')}</Text>
      </Pressable>

      <Animated.View
        style={[styles.cardWrapper, { transform: [{ translateX }] }]}
        {...panResponder.panHandlers}
      >
        <Pressable
          style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}
          onPress={() => {
            if ((translateX as any)._value < -10) {
              handleSwipeRight();
            } else {
              onPress();
            }
          }}
        >
          <View style={styles.left}>
            <View style={[styles.iconContainer, { backgroundColor: stateConfig.bgColor }]}>
              <MaterialIcons name={stateConfig.icon as any} size={20} color={stateConfig.iconColor} />
            </View>
            <View style={styles.info}>
              <Text style={[styles.name, { color: theme.textPrimary }]} numberOfLines={1}>
                {device.name}
              </Text>
              <View style={styles.meta}>
                <View style={[styles.badge, { backgroundColor: stateConfig.bgColor }]}>
                  <Text style={[styles.badgeText, { color: stateConfig.statusColor }]}>
                    {stateConfig.statusText}
                  </Text>
                </View>
                {device.batteryPct !== undefined && (
                  <View style={styles.battery}>
                    <MaterialIcons name={getBatteryIcon(device.batteryPct) as any} size={14} color={getBatteryColor(device.batteryPct)} />
                    <Text style={[styles.batteryText, { color: theme.textSecondary }]}>{device.batteryPct}%</Text>
                  </View>
                )}
                {device.lastSeenAt && (
                  <Text style={[styles.lastSeen, { color: theme.textSecondary }]}>
                    {formatLastSeen(device.lastSeenAt)}
                  </Text>
                )}
              </View>
              {device.connectionState === 'connected' && renderLiveMetricChips()}
            </View>
          </View>

          <View style={styles.right}>
            {(pendingState === 'connecting' || pendingState === 'disconnecting') ? (
              <View style={[styles.loadingBtn, { backgroundColor: theme.chipBg }]}>
                <ActivityIndicator size="small" color={theme.textSecondary} />
              </View>
            ) : (
              <>
                {device.connectionState === 'connected' && onDisconnect && (
                  <Pressable
                    style={[styles.actionBtn, { backgroundColor: theme.danger + '15' }]}
                    onPress={onDisconnect}
                  >
                    <MaterialIcons name="link-off" size={16} color={theme.danger} />
                    <Text style={[styles.actionBtnText, { color: theme.danger }]}>{tr('Ngắt kết nối', 'Disconnect')}</Text>
                  </Pressable>
                )}
                {device.connectionState === 'connecting' && onDisconnect && (
                  <Pressable
                    style={[styles.actionBtn, { backgroundColor: theme.danger + '15' }]}
                    onPress={onDisconnect}
                  >
                    <MaterialIcons name="close" size={16} color={theme.danger} />
                    <Text style={[styles.actionBtnText, { color: theme.danger }]}>{tr('Hủy', 'Cancel')}</Text>
                  </Pressable>
                )}
                {(device.connectionState === 'disconnected' || device.connectionState === 'off') && onReconnect && (
                  <Pressable
                    style={[styles.actionBtn, { backgroundColor: isReconnecting ? theme.accent + '30' : theme.accent + '20' }]}
                    onPress={onReconnect}
                    disabled={isReconnecting}
                  >
                    {isReconnecting ? (
                      <>
                        <ActivityIndicator size="small" color={theme.accent} />
                        <Text style={[styles.actionBtnText, { color: theme.accent }]}>...</Text>
                      </>
                    ) : (
                      <>
                        <MaterialIcons name={device.connectionState === 'off' ? 'power-settings-new' : 'bluetooth-connected'} size={16} color={device.connectionState === 'off' ? theme.neutral : theme.accent} />
                        <Text style={[styles.actionBtnText, { color: device.connectionState === 'off' ? theme.neutral : theme.accent }]}>
                          {device.connectionState === 'off' ? tr('Bật lại', 'Wake Up') : tr('Kết nối lại', 'Reconnect')}
                        </Text>
                      </>
                    )}
                  </Pressable>
                )}
              </>
            )}
          </View>
        </Pressable>
      </Animated.View>
    </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
    minHeight: 72,
  },
  deletedOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#22c55e',
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    borderRadius: 14,
    zIndex: 10,
  },
  deletedText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  deleteAction: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 70,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 14,
    zIndex: 0,
  },
  deleteText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
  },
  cardWrapper: {
    position: 'relative',
    zIndex: 1,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    minHeight: 72,
    minWidth: 0,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  info: {
    flex: 1,
    marginLeft: 12,
    minWidth: 0,
  },
  name: {
    fontSize: 15,
    fontWeight: '600',
    flexShrink: 1,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 8,
    flexWrap: 'wrap',
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '600',
  },
  battery: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  batteryText: {
    fontSize: 11,
  },
  lastSeen: {
    fontSize: 10,
  },
  right: {
    marginLeft: 8,
    flexShrink: 0,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  actionBtnText: {
    fontSize: 11,
    fontWeight: '600',
  },
  loadingBtn: {
    width: 80,
    height: 32,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  liveMetricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  liveMetricChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 4,
  },
  liveMetricValue: {
    fontSize: 14,
    fontWeight: '700',
  },
  liveMetricUnit: {
    fontSize: 10,
    fontWeight: '500',
  },
});
