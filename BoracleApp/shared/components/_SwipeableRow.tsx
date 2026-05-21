import React, { useCallback, useRef } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { getOrCreateSourceConfig } from '@/shared/constants/sourceColors';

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

function SwipeableRow({ point, lang, onDelete, onEdit, deletable = true, editable = false }: {
  point: any;
  lang: 'vi' | 'en';
  onDelete: (point: any) => void;
  onEdit?: (point: any) => void;
  deletable?: boolean;
  editable?: boolean;
}) {
  const isDark = useColorScheme() === 'dark';
  const srcInfo = getOrCreateSourceConfig(point.sourceKey);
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
      onMoveShouldSetPanResponder: (_evt, { dx, dy }) => Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy),
      onPanResponderGrant: () => {
        translateX.stopAnimation((val: number) => {
          startX.current = val;
          currentX.current = val;
        });
      },
      onPanResponderMove: (_evt, { dx }: { dx: number }) => {
        const min = deletable ? -SWIPE_MAX - 10 : 0;
        const max = editable ? SWIPE_MAX + 10 : 0;
        const clamped = Math.max(min, Math.min(max, startX.current + dx));
        translateX.setValue(clamped);
        currentX.current = clamped;
      },
      onPanResponderRelease: () => {
        const nextX =
          editable && currentX.current > SWIPE_MAX * 0.45
            ? SWIPE_MAX
            : deletable && currentX.current < -SWIPE_MAX * 0.45
              ? -SWIPE_MAX
              : 0;
        Animated.spring(translateX, {
          toValue: nextX,
          friction: 9,
          tension: 65,
          useNativeDriver: true,
        }).start(() => {
          currentX.current = nextX;
          startX.current = nextX;
        });
      },
    })
  ).current;

  // Show min-max range only when block has multiple readings and min≠max
  const isAggregated = point.count != null && point.count > 1;
  const hasRange = point.min != null && point.max != null && point.min !== point.max;
  const showRange = isAggregated && hasRange;

  const handleDelete = useCallback(() => {
    if (!deletable) return;
    Animated.timing(translateX, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start(() => {
      onDelete(point);
    });
  }, [translateX, point, onDelete, deletable]);

  const handleEdit = useCallback(() => {
    if (!editable || !onEdit) return;
    Animated.timing(translateX, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start(() => {
      onEdit(point);
    });
  }, [translateX, point, editable, onEdit]);

  return (
    <View style={styles.logRow}>
      {editable && (
        <Pressable
          style={[styles.logAction, styles.logEditActionBtn, { backgroundColor: '#0ea5e9' }]}
          onPress={handleEdit}
        >
          <MaterialIcons name="edit" size={18} color="#fff" />
          <Text style={styles.logActionText}>{lang === 'vi' ? 'Sửa' : 'Edit'}</Text>
        </Pressable>
      )}

      {deletable && (
        <Pressable
          style={[styles.logAction, styles.logDeleteBtn, { backgroundColor: '#ef4444' }]}
          onPress={handleDelete}
        >
          <MaterialIcons name="delete" size={18} color="#fff" />
          <Text style={styles.logActionText}>{lang === 'vi' ? 'Xóa' : 'Delete'}</Text>
        </Pressable>
      )}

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
                  {showRange
                    ? `${point.min?.toFixed(0)} – ${point.max?.toFixed(0)}`
                    : `${point.value}${point.unit ? ` ${point.unit}` : ''}`}
                </Text>
                {showRange && (
                  <Text style={[styles.logValAvg, { color: labelColor }]}>
                    {` (${lang === 'vi' ? 'TB' : 'Avg'} ${point.value?.toFixed(1)})`}
                  </Text>
                )}
                {point.note && (
                  <MaterialIcons name="note" size={13} color={subtleColor} style={{ marginLeft: 4 }} />
                )}
              </View>
              <View style={styles.logMetaRow}>
                <Text style={[styles.logAgo, { color: labelColor }]}>
                  {formatAgo(point.ts, lang)}
                </Text>
                {showRange && (
                  <Text style={[styles.logCountBadge, { color: labelColor }]}>
                    {` · ${point.count} ${lang === 'vi' ? 'đo' : 'readings'}`}
                  </Text>
                )}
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
  logDeleteBtn: {
    right: 0,
    backgroundColor: '#ef4444',
    borderTopRightRadius: 12,
    borderBottomRightRadius: 12,
  },
  logEditActionBtn: {
    left: 0,
    backgroundColor: '#0ea5e9',
    borderTopLeftRadius: 12,
    borderBottomLeftRadius: 12,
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
    flexWrap: 'wrap',
  },
  logVal: {
    fontSize: 15,
    fontWeight: '600',
  },
  logValAvg: {
    fontSize: 13,
    fontWeight: '400',
    marginLeft: 4,
  },
  logMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
    flexWrap: 'wrap',
    gap: 4,
  },
  logAgo: {
    fontSize: 12,
  },
  logCountBadge: {
    fontSize: 12,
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
