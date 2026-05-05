import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  LayoutAnimation,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  NOTIFICATION_COLORS,
  NotificationItem,
  NotificationType,
  parseTimestamp,
} from '../models';

const TYPE_ICONS: Record<NotificationType, string> = {
  Health: 'favorite',
  Device: 'devices',
  Reminder: 'notifications-active',
  System: 'info',
};

function formatTimestamp(isoString: string, lang: 'vi' | 'en'): string {
  const now = Date.now();
  const ts = parseTimestamp(isoString);
  const diff = now - ts;
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (mins < 1) return lang === 'vi' ? 'Vừa xong' : 'Just now';
  if (mins < 60) return lang === 'vi' ? `${mins} phút trước` : `${mins}m ago`;
  if (hours < 24) return lang === 'vi' ? `${hours} giờ trước` : `${hours}h ago`;
  if (days < 7) return lang === 'vi' ? `${days} ngày trước` : `${days}d ago`;
  if (days < 30) return lang === 'vi' ? `${Math.floor(days / 7)} tuần trước` : `${Math.floor(days / 7)}w ago`;
  return lang === 'vi' ? `${Math.floor(days / 30)} tháng trước` : `${Math.floor(days / 30)}mo ago`;
}

interface NotificationItemProps {
  notification: NotificationItem;
  onPress: (notification: NotificationItem) => void;
  onDelete: (id: number) => void;
  lang: 'vi' | 'en';
  isDark: boolean;
}

export function NotificationItemComponent({
  notification,
  onPress,
  onDelete,
  lang,
  isDark,
}: NotificationItemProps) {
  // Normalize type to ensure it's a valid NotificationType
  const normalizedType = (notification.type === 'Health' || notification.type === 'Device' || 
    notification.type === 'Reminder' || notification.type === 'System') 
    ? notification.type 
    : 'System';
  const colors = NOTIFICATION_COLORS[normalizedType];
  const iconName = TYPE_ICONS[normalizedType];

  const [isPressed, setIsPressed] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [fullLineCount, setFullLineCount] = useState(0);
  const [isMeasuring, setIsMeasuring] = useState(true);

  // Reset measuring state when notification changes
  useEffect(() => {
    setIsMeasuring(true);
    setFullLineCount(0);
    setIsExpanded(false);
  }, [notification.id]);

  const SWIPE_MAX = 80;
  const THRESHOLD = 25;
  const LINE_HEIGHT = 18;
  const ONE_LINE_HEIGHT = LINE_HEIGHT;
  const translateX = useRef(new Animated.Value(0)).current;
  const startX = useRef(0);
  const currentX = useRef(0);
  const isVerticalGesture = useRef(false);
  const itemPressed = useRef(false);

  const bgColor = isDark ? '#1e1e2e' : '#ffffff';
  const borderColor = isDark ? '#1a2d45' : '#e5e7eb';
  const titleColor = isDark ? '#f1f5f9' : '#1e293b';
  const descColor = isDark ? '#94a3b8' : '#64748b';
  const timeColor = isDark ? '#6b7280' : '#94a3b8';
  const chipBg = isDark ? '#1a2d45' : '#f1f5f9';

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, gestureState) => {
        return Math.abs(gestureState.dx) > 5 && Math.abs(gestureState.dx) > Math.abs(gestureState.dy);
      },
      onPanResponderGrant: () => {
        isVerticalGesture.current = false;
        translateX.stopAnimation((val: number) => {
          startX.current = val;
          currentX.current = val;
        });
        translateX.setOffset(startX.current);
        translateX.setValue(0);
      },
      onPanResponderMove: (_evt, { dx, dy }) => {
        if (!isVerticalGesture.current) {
          if (Math.abs(dy) > Math.abs(dx) * 1.5) {
            isVerticalGesture.current = true;
            translateX.flattenOffset();
            translateX.setValue(0);
            currentX.current = 0;
            return;
          }
        }

        if (isVerticalGesture.current) return;

        const clamped = Math.max(-SWIPE_MAX - 10, Math.min(SWIPE_MAX + 10, dx));
        translateX.setValue(clamped);
        currentX.current = clamped;
      },
      onPanResponderRelease: () => {
        if (isVerticalGesture.current) {
          isVerticalGesture.current = false;
          return;
        }
        translateX.flattenOffset();
        if (currentX.current < -THRESHOLD) {
          Animated.spring(translateX, {
            toValue: -SWIPE_MAX,
            friction: 9,
            tension: 65,
            useNativeDriver: true,
          }).start();
        } else {
          Animated.spring(translateX, {
            toValue: 0,
            friction: 9,
            tension: 65,
            useNativeDriver: true,
          }).start();
          currentX.current = 0;
        }
      },
      onPanResponderTerminate: () => {
        translateX.flattenOffset();
        Animated.spring(translateX, {
          toValue: 0,
          friction: 9,
          tension: 65,
          useNativeDriver: true,
        }).start();
        currentX.current = 0;
        isVerticalGesture.current = false;
      },
    })
  ).current;

  const handleDelete = useCallback(() => {
    Animated.timing(translateX, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start(() => {
      onDelete(notification.id);
    });
  }, [translateX, onDelete, notification.id]);

  const handleExpand = useCallback((e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setIsExpanded(!isExpanded);
  }, [isExpanded]);

  const handleItemPress = useCallback(() => {
    if (itemPressed.current) return;
    itemPressed.current = true;
    setTimeout(() => { itemPressed.current = false; }, 300);
    onPress(notification);
  }, [onPress, notification]);

  const handleTextLayout = useCallback((e: { nativeEvent: { lines: { text: string }[] } }) => {
    if (isMeasuring) {
      const lines = e.nativeEvent.lines;
      //console.log('DEBUG lineCount:', lines.length, 'text:', notification.description.substring(0, 30));
      setFullLineCount(lines.length);
      setIsMeasuring(false);
    }
  }, [isMeasuring, notification.description]);

  return (
    <View style={styles.container}>
      <View style={styles.deleteActionContainer}>
        <Pressable
          style={[styles.deleteAction, { backgroundColor: '#dc2626' }]}
          onPress={handleDelete}
        >
          <MaterialIcons name="delete" size={20} color="#fff" />
          <Text style={styles.deleteText}>{lang === 'vi' ? 'Xóa' : 'Delete'}</Text>
        </Pressable>
      </View>

      <Animated.View
        style={[
          styles.content,
          { backgroundColor: bgColor, borderColor },
          { transform: [{ translateX }] },
        ]}
        {...panResponder.panHandlers}
      >
        <Pressable
          onPress={handleItemPress}
          onPressIn={() => setIsPressed(true)}
          onPressOut={() => setIsPressed(false)}
          style={[
            styles.pressable,
            { opacity: isPressed ? 0.85 : 1 },
          ]}
        >
          <View style={[styles.iconContainer, { backgroundColor: colors.bg }]}>
            <MaterialIcons name={iconName as any} size={22} color={colors.icon} />
          </View>

          <View style={styles.textContainer}>
            <View style={styles.titleRow}>
              <Text
                style={[styles.title, { color: titleColor }]}
                numberOfLines={1}
              >
                {notification.title}
              </Text>
              {!notification.isRead && (
                <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
              )}
            </View>

            <Text
              style={[styles.description, { color: descColor }]}
              numberOfLines={isMeasuring ? undefined : isExpanded ? undefined : 2}
              onTextLayout={handleTextLayout}
            >
              {notification.description}
            </Text>

            <View style={styles.footerRow}>
              <Text style={[styles.timestamp, { color: timeColor }]}>
                {formatTimestamp(notification.timestamp, lang)}
              </Text>
              {!isMeasuring && fullLineCount > 2 && (
                <Pressable
                  onPress={handleExpand}
                  onPressIn={(e) => e.stopPropagation()}
                  hitSlop={8}
                  style={[styles.expandButton, { backgroundColor: chipBg }]}
                >
                  <Text style={[styles.expandText, { color: colors.primary }]}>
                    {isExpanded
                      ? (lang === 'vi' ? 'Thu gọn' : 'Show less')
                      : (lang === 'vi' ? 'Xem thêm' : 'Read more')}
                  </Text>
                  <MaterialIcons
                    name={isExpanded ? 'expand-less' : 'expand-more'}
                    size={16}
                    color={colors.primary}
                  />
                </Pressable>
              )}
            </View>
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 16,
    marginBottom: 10,
  },
  deleteActionContainer: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 80,
    zIndex: -1,
  },
  deleteAction: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
  },
  deleteText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 4,
  },
  content: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  pressable: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  iconContainer: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  textContainer: {
    flex: 1,
    overflow: 'visible',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    flex: 1,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginLeft: 8,
  },
  description: {
    fontSize: 13,
    lineHeight: 18,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  timestamp: {
    fontSize: 11,
  },
  expandButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 2,
  },
  expandText: {
    fontSize: 12,
    fontWeight: '500',
  },
});
