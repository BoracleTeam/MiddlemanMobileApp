import React, { useCallback, useRef } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { SOURCE_CONFIG } from '@/shared/constants/sourceColors';

function formatAgo(ts: number, lang: 'vi' | 'en'): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (mins < 1) return lang === 'vi' ? 'Vừa xong' : 'Just now';
  if (mins < 60) return lang === 'vi' ? `${mins} phút trước` : `${mins}m ago`;
  if (hours < 24) return lang === 'vi' ? `${hours} giờ trước` : `${hours}h ago`;
  if (days < 30) return lang === 'vi' ? `${days} ngày trước` : `${days}d ago`;
  return lang === 'vi' ? `${Math.floor(days / 30)} tháng trước` : `${Math.floor(days / 30)}mo ago`;
}

function formatTime(ts: number, lang: 'vi' | 'en'): string {
  const d = new Date(ts);
  return d.toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(ts: number, lang: 'vi' | 'en'): string {
  const d = new Date(ts);
  return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short', day: 'numeric' });
}

function SwipeableRow({ point, lang, onDelete, onEdit, editable = true, deletable = true }: {
  point: any;
  lang: 'vi' | 'en';
  onDelete: (dbId: number) => void;
  onEdit?: (point: any) => void;
  editable?: boolean;
  deletable?: boolean;
}) {
  const isDark = useColorScheme() === 'dark';
  const srcInfo = SOURCE_CONFIG[point.sourceKey] ?? SOURCE_CONFIG.DEFAULT;
  const dbId = point.dbId;

  const SWIPE_MAX = 90;

  const translateX = useRef(new Animated.Value(0)).current;
  const startX = useRef(0);
  const currentX = useRef(0);

  const rowBg = isDark ? '#172033' : '#ffffff';
  const borderColor = isDark ? '#27344a' : '#e5e7eb';
  const valueColor = isDark ? '#f8fafc' : '#0f172a';
  const labelColor = isDark ? '#a5b4c7' : '#64748b';
  const subtleColor = isDark ? '#475569' : '#cbd5e1';

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        translateX.stopAnimation((val: number) => {
          startX.current = val;
          currentX.current = val;
        });
        translateX.setOffset(startX.current);
        translateX.setValue(0);
      },
      onPanResponderMove: (_evt, { dx }: { dx: number }) => {
        // dx > 0: swipe right, reveal delete (left action)
        // dx < 0: swipe left, reveal edit (right action)
        const clamped = Math.max(-SWIPE_MAX - 10, Math.min(SWIPE_MAX + 10, dx));
        translateX.setValue(clamped);
        currentX.current = clamped;
      },
      onPanResponderRelease: (_evt, { dx }: { dx: number }) => {
        translateX.flattenOffset();
        // Snap back — don't auto-trigger actions, let user tap the revealed button
        Animated.spring(translateX, {
          toValue: 0,
          friction: 9,
          tension: 65,
          useNativeDriver: true,
        }).start();
        currentX.current = 0;
      },
    })
  ).current;

  const handleDelete = useCallback(() => {
    if (!deletable || dbId == null) return;
    Animated.timing(translateX, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start(() => {
      if (dbId != null) onDelete(dbId);
    });
  }, [translateX, dbId, onDelete, deletable]);

  const handleEdit = useCallback(() => {
    if (!editable || !onEdit) return;
    Animated.timing(translateX, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start(() => {
      onEdit(point);
    });
  }, [translateX, point, onEdit, editable]);

  return (
    <View style={styles.logRow}>
      {/* Buttons are absolutely positioned behind the swipeable content */}

      {/* Edit — swipe RIGHT to reveal (button pinned to left edge) */}
      {editable && (
        <Pressable
          style={[styles.logAction, styles.logEditBtn, { backgroundColor: '#3b82f6' }]}
          onPress={handleEdit}
        >
          <MaterialIcons name="edit" size={18} color="#fff" />
          <Text style={styles.logActionText}>{lang === 'vi' ? 'Sửa' : 'Edit'}</Text>
        </Pressable>
      )}

      {/* Delete — swipe LEFT to reveal (button pinned to right edge) */}
      {deletable && (
        <Pressable
          style={[styles.logAction, styles.logDeleteBtn, { backgroundColor: '#ef4444' }]}
          onPress={handleDelete}
        >
          <MaterialIcons name="delete" size={18} color="#fff" />
          <Text style={styles.logActionText}>{lang === 'vi' ? 'Xóa' : 'Delete'}</Text>
        </Pressable>
      )}

      {/* Swipeable content — on top, covers the action buttons */}
      <Animated.View
        style={[styles.logContent, { backgroundColor: rowBg, borderColor }, { transform: [{ translateX }] }]}
        {...panResponder.panHandlers}
      >
        <View style={styles.logInner}>
          <View style={styles.logLeft}>
            <View style={[styles.logSourceBar, { backgroundColor: srcInfo.color }]} />
            <View style={{ flex: 1 }}>
              <View style={styles.logValueRow}>
                <Text style={[styles.logVal, { color: valueColor }]}>
                  {point.value}{point.unit ? ` ${point.unit}` : ''}
                </Text>
                {point.note && (
                  <MaterialIcons name="note" size={13} color={subtleColor} style={{ marginLeft: 4 }} />
                )}
              </View>
              <View style={styles.logMetaRow}>
                <Text style={[styles.logAgo, { color: labelColor }]}>
                  {formatAgo(point.ts, lang)}
                </Text>
                <View style={[styles.srcBadge, { backgroundColor: srcInfo.bgColor }]}>
                  <View style={[styles.srcDot, { backgroundColor: srcInfo.color }]} />
                  <Text style={[styles.srcBadgeText, { color: srcInfo.color }]} numberOfLines={1}>
                    {lang === 'vi' ? srcInfo.labelVi : srcInfo.labelEn}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          <View style={styles.logRight}>
            <Text style={[styles.logAbsoluteTime, { color: labelColor }]}>
              {formatTime(point.ts, lang)}
            </Text>
            <Text style={[styles.logDate, { color: subtleColor }]}>
              {formatDate(point.ts, lang)}
            </Text>
          </View>

          <MaterialIcons name="unfold-more" size={16} color={subtleColor} style={{ marginLeft: 6 }} />
        </View>
      </Animated.View>
    </View>
  );
}

export { SwipeableRow };
export default SwipeableRow;

const styles = StyleSheet.create({
  logRow: {
    height: 68,
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 12,
    marginBottom: 8,
  },
  logAction: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 90,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
  },
  logEditBtn: {
    left: 0,
    backgroundColor: '#3b82f6',
    borderTopLeftRadius: 12,
    borderBottomLeftRadius: 12,
  },
  logDeleteBtn: {
    right: 0,
    backgroundColor: '#ef4444',
    borderTopRightRadius: 12,
    borderBottomRightRadius: 12,
  },
  logActionText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 3,
  },
  logContent: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: '#fff',
  },
  logInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  logLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  logSourceBar: {
    width: 3,
    height: 36,
    borderRadius: 2,
    marginRight: 10,
  },
  logValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logVal: {
    fontSize: 15,
    fontWeight: '600',
  },
  logMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
  },
  logAgo: {
    fontSize: 12,
    marginRight: 8,
  },
  srcBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  srcDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    marginRight: 4,
  },
  srcBadgeText: {
    fontSize: 10,
    fontWeight: '500',
  },
  logRight: {
    alignItems: 'flex-end',
    marginLeft: 10,
  },
  logAbsoluteTime: {
    fontSize: 12,
    fontWeight: '500',
  },
  logDate: {
    fontSize: 11,
    marginTop: 2,
  },
});
