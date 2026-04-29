import React, { useCallback } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import type { RelativePathString } from 'expo-router';

import { NotificationItemComponent, FilterTabs } from '../components';
import { useNotifications } from '../hooks/useNotifications';
import { NotificationItem, NotificationType } from '../models';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { Colors } from '@/constants/theme';

export function NotificationScreen() {
  const router = useRouter();
  const { language, resolvedColorScheme } = useAppPreferences();
  const lang = language as 'vi' | 'en';

  const isDark = resolvedColorScheme === 'dark';

  const theme = isDark ? Colors.dark : Colors.light;

  const {
    notifications,
    selectedType,
    setSelectedType,
    counts,
    markAsRead,
    deleteNotification,
    markAllAsRead,
    unreadCount,
    isLoading,
    isRefreshing,
    isLoadingMore,
    hasMore,
    error,
    refresh,
    loadMore,
  } = useNotifications();

  const bgColor = theme.background;
  const headerBgColor = isDark ? '#0b1220' : '#ffffff';
  const titleColor = isDark ? '#f1f5f9' : '#0f172a';
  const subtitleColor = isDark ? '#94a3b8' : '#64748b';
  const chipBg = isDark ? '#1a2d45' : '#f1f5f9';
  const borderColor = isDark ? '#1a2d45' : '#e5e7eb';
  const errorColor = '#ef4444';

  const handleGoBack = useCallback(() => {
    router.back();
  }, [router]);

  const handleNotificationPress = useCallback(
    (notification: NotificationItem) => {
      // Chỉ gọi markAsRead nếu notification chưa được đọc
      if (!notification.isRead) {
        markAsRead(notification.id);
      }

      if (notification.type === 'Device' && notification.deviceId) {
        Alert.alert(
          lang === 'vi' ? 'Thiết bị' : 'Device',
          lang === 'vi'
            ? 'Bạn có muốn đi đến Device Manager?'
            : 'Do you want to go to Device Manager?',
          [
            { text: lang === 'vi' ? 'Hủy' : 'Cancel', style: 'cancel' },
            {
              text: lang === 'vi' ? 'Đi' : 'Go',
              onPress: () => router.push('/(tabs)/devices'),
            },
          ]
        );
        return;
      }

      // Navigate dựa trên metadata hoặc type
      const screen = notification.metadata?.screen || (notification.actionData as any)?.screen || notification.type;
      const params = notification.metadata?.params || (notification.actionData as any)?.params;

      // Parse params nếu là string JSON
      let parsedParams: Record<string, string> | undefined;
      if (params) {
        if (typeof params === 'string') {
          try {
            parsedParams = JSON.parse(params);
          } catch {
            parsedParams = undefined;
          }
        } else {
          parsedParams = params as Record<string, string>;
        }
      }

      const routeMap: Record<string, string> = {
        'Vitals': '/(tabs)/vitals',
        'VitalsDetail': '/vitals/[metricKey]',
        'Devices': '/(tabs)/devices',
        'Profile': '/(tabs)/profile',
        'Health': '/(tabs)/vitals',
        'System': '/(tabs)',
        'Reminder': '/notifications',
        'Notifications': '/notifications',
      };

      const route = routeMap[screen];
      if (route) {
        if (route.includes('[') && parsedParams) {
          router.push({ pathname: route as RelativePathString, params: parsedParams });
        } else {
          router.push(route as RelativePathString);
        }
      }
    },
    [markAsRead, lang, router]
  );

  const handleDelete = useCallback(
    (id: number) => {
      deleteNotification(id);
    },
    [deleteNotification]
  );

  const handleMarkAllRead = useCallback(() => {
    if (unreadCount === 0) return;
    markAllAsRead();
  }, [markAllAsRead, unreadCount]);

  const renderItem = useCallback(
    ({ item }: { item: NotificationItem }) => (
      <NotificationItemComponent
        notification={item}
        onPress={handleNotificationPress}
        onDelete={handleDelete}
        lang={lang}
        isDark={isDark}
      />
    ),
    [handleNotificationPress, handleDelete, lang, isDark]
  );

  const keyExtractor = useCallback((item: NotificationItem) => item.id.toString(), []);

  const renderFooter = useCallback(() => {
    if (!isLoadingMore) return null;
    return (
      <View style={styles.footerLoader}>
        <ActivityIndicator size="small" color={theme.tint} />
      </View>
    );
  }, [isLoadingMore, theme.tint]);

  const renderEmptyList = () => {
    if (isLoading) return null;
    return (
      <View style={styles.emptyContainer}>
        <MaterialIcons
          name="notifications-off"
          size={64}
          color={isDark ? '#374151' : '#e5e7eb'}
        />
        <Text style={[styles.emptyTitle, { color: subtitleColor }]}>
          {lang === 'vi' ? 'Không có thông báo' : 'No notifications'}
        </Text>
        <Text style={[styles.emptySubtitle, { color: subtitleColor }]}>
          {lang === 'vi'
            ? 'Danh sách thông báo của bạn đang trống'
            : 'Your notification list is empty'}
        </Text>
      </View>
    );
  };

  const renderError = () => {
    if (!error) return null;
    return (
      <View style={styles.errorContainer}>
        <MaterialIcons name="error-outline" size={24} color={errorColor} />
        <Text style={[styles.errorText, { color: errorColor }]}>{error}</Text>
        <Pressable
          style={[styles.retryButton, { backgroundColor: chipBg }]}
          onPress={refresh}
        >
          <Text style={[styles.retryText, { color: titleColor }]}>
            {lang === 'vi' ? 'Thử lại' : 'Retry'}
          </Text>
        </Pressable>
      </View>
    );
  };

  const renderHeader = () => (
    <View>
      {error && renderError()}
      <View style={styles.filterContainer}>
        <FilterTabs
          selectedType={selectedType}
          onSelectType={(type) => setSelectedType(type as NotificationType | 'All')}
          lang={lang}
          counts={counts}
          isDark={isDark}
        />
      </View>
    </View>
  );

  const handleEndReached = useCallback(() => {
    if (hasMore && !isLoadingMore) {
      loadMore();
    }
  }, [hasMore, isLoadingMore, loadMore]);

  if (isLoading && notifications.length === 0) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: bgColor }]} edges={['top']}>
        <View style={[styles.header, { backgroundColor: headerBgColor, borderBottomColor: borderColor }]}>
          <Pressable
            onPress={handleGoBack}
            style={[styles.backButton, { backgroundColor: chipBg }]}
            hitSlop={8}
          >
            <MaterialIcons name="arrow-back-ios" size={20} color={titleColor} />
          </Pressable>

          <View style={styles.headerTitleRow}>
            <Text style={[styles.headerTitle, { color: titleColor }]}>
              {lang === 'vi' ? 'Thông báo' : 'Notifications'}
            </Text>
          </View>

          <View style={styles.placeholder} />
        </View>

        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={theme.tint} />
          <Text style={[styles.loadingText, { color: subtitleColor }]}>
            {lang === 'vi' ? 'Đang tải...' : 'Loading...'}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bgColor }]} edges={['top']}>
      <View style={[styles.header, { backgroundColor: headerBgColor, borderBottomColor: borderColor }]}>
        <Pressable
          onPress={handleGoBack}
          style={[styles.backButton, { backgroundColor: chipBg }]}
          hitSlop={8}
        >
          <MaterialIcons name="arrow-back-ios" size={20} color={titleColor} />
        </Pressable>

        <View style={styles.headerTitleRow}>
          <Text style={[styles.headerTitle, { color: titleColor }]}>
            {lang === 'vi' ? 'Thông báo' : 'Notifications'}
          </Text>
          {unreadCount > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadText}>{unreadCount}</Text>
            </View>
          )}
        </View>

        <Pressable
          onPress={handleMarkAllRead}
          style={styles.markAllBtn}
          disabled={unreadCount === 0}
        >
          <Text style={[styles.markAllText, { color: unreadCount > 0 ? theme.tint : subtitleColor }]}>
            {lang === 'vi' ? 'Đọc hết' : 'Read all'}
          </Text>
        </Pressable>
      </View>

      <FlatList
        data={notifications}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={renderHeader}
        ListEmptyComponent={renderEmptyList}
        ListFooterComponent={renderFooter}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 20 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={refresh}
            tintColor={theme.tint}
            colors={['#3b82f6']}
          />
        }
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.3}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  headerTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  unreadBadge: {
    backgroundColor: '#ef4444',
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
    paddingHorizontal: 6,
  },
  unreadText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  markAllBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  markAllText: {
    fontSize: 14,
    fontWeight: '500',
  },
  placeholder: {
    width: 60,
  },
  filterContainer: {
    paddingTop: 12,
    paddingBottom: 8,
  },
  listContent: {
    flexGrow: 1,
    paddingBottom: 20,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 100,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 16,
  },
  emptySubtitle: {
    fontSize: 14,
    marginTop: 8,
    textAlign: 'center',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 14,
    marginTop: 12,
  },
  footerLoader: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
  },
  retryButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  retryText: {
    fontSize: 13,
    fontWeight: '500',
  },
});

export default NotificationScreen;
