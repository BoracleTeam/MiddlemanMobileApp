import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { NotificationType } from '../models';

interface FilterTabsProps {
  selectedType: NotificationType | 'All';
  onSelectType: (type: NotificationType | 'All') => void;
  lang: 'vi' | 'en';
  counts: Record<NotificationType | 'All', number>;
  isDark?: boolean;
}

const TABS: Array<{ key: NotificationType | 'All'; icon: string }> = [
  { key: 'All', icon: 'notifications' },
  { key: 'Health', icon: 'favorite' },
  { key: 'Device', icon: 'devices' },
  { key: 'System', icon: 'info' },
  { key: 'Reminder', icon: 'notifications-active' },
];

export function FilterTabs({ selectedType, onSelectType, lang, counts, isDark = false }: FilterTabsProps) {
  const containerBg = 'transparent';

  const getLabels = (key: NotificationType | 'All'): string => {
    const labels = {
      All: lang === 'vi' ? 'Tất cả' : 'All',
      Health: lang === 'vi' ? 'Sức khỏe' : 'Health',
      Device: lang === 'vi' ? 'Thiết bị' : 'Device',
      Reminder: lang === 'vi' ? 'Nhắc nhở' : 'Reminder',
      System: lang === 'vi' ? 'Hệ thống' : 'System',
    };
    return labels[key];
  };

  const getColors = (key: NotificationType | 'All') => {
    const colors = {
      All: { primary: '#6366f1', bg: '#eef2ff' },
      Health: { primary: '#ef4444', bg: '#fef2f2' },
      Device: { primary: '#3b82f6', bg: '#eff6ff' },
      Reminder: { primary: '#22c55e', bg: '#f0fdf4' },
      System: { primary: '#8b5cf6', bg: '#f5f3ff' },
    };
    return colors[key];
  };

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
      <View style={styles.container}>
        {TABS.map((tab) => {
          const isSelected = selectedType === tab.key;
          const colors = getColors(tab.key);
          const tabBg = isDark ? '#1a2d45' : '#f1f5f9';
          const tabBorder = isDark ? '#1a2d45' : '#e5e7eb';

          return (
            <Pressable
              key={tab.key}
              onPress={() => onSelectType(tab.key)}
              style={[
                styles.tab,
                {
                  backgroundColor: isSelected ? colors.bg : tabBg,
                  borderColor: isSelected ? colors.primary + '30' : tabBorder,
                  borderWidth: 1,
                },
              ]}
            >
              <MaterialIcons
                name={tab.icon as any}
                size={14}
                color={isSelected ? colors.primary : isDark ? '#6b7280' : '#9ca3af'}
              />
              <Text
                style={[
                  styles.tabText,
                  {
                    color: isSelected ? colors.primary : isDark ? '#9ca3af' : '#6b7280',
                    fontWeight: isSelected ? '600' : '500',
                  },
                ]}
              >
                {getLabels(tab.key)}
              </Text>
              <View
                style={[
                  styles.countBadge,
                  {
                    backgroundColor: isSelected ? colors.primary : isDark ? '#374151' : '#e5e7eb',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.countText,
                    { color: isSelected ? '#fff' : isDark ? '#9ca3af' : '#6b7280' },
                  ]}
                >
                  {counts[tab.key] || 0}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexDirection: 'row',
  },
  container: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    gap: 5,
    minWidth: 70,
  },
  tabText: {
    fontSize: 12,
  },
  countBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 5,
  },
  countText: {
    fontSize: 10,
    fontWeight: '600',
  },
});
