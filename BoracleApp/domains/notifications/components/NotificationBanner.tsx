/**
 * NotificationBanner
 * 
 * Custom in-app notification banner hiển thị từ phía trên màn hình
 * Sử dụng khi app đang ở foreground - chặn notification mặc định của hệ thống
 */

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { NotificationType } from '../models';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const BANNER_HEIGHT = 80;
const BANNER_DURATION = 4000; // Auto dismiss after 4 seconds

export interface NotificationBannerProps {
  type: NotificationType;
  title: string;
  body: string;
  icon: string;
  iconColor: string;
  backgroundColor: string;
  onPress?: () => void;
  onDismiss?: () => void;
}

export interface ShowBannerOptions {
  type: NotificationType;
  title: string;
  body?: string;
  icon: string;
  iconColor: string;
  backgroundColor: string;
  onPress?: () => void;
}

interface ActiveBanner {
  id: string;
  options: ShowBannerOptions;
  dismissCallback: () => void;
}

/** Global banner queue and state */
let bannerQueue: ActiveBanner[] = [];
let isShowing = false;
const listeners = new Set<(banner: ShowBannerOptions | null) => void>();

/**
 * Subscribe to banner events
 */
export function subscribeToBanner(callback: (banner: ShowBannerOptions | null) => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

/**
 * Show a notification banner
 */
export function showCustomBanner(options: ShowBannerOptions): void {
  const banner: ActiveBanner = {
    id: `banner-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    options,
    dismissCallback: () => dismissBanner(banner.id),
  };

  bannerQueue.push(banner);
  notifyListeners();

  if (!isShowing) {
    showNextBanner();
  }
}

function notifyListeners(): void {
  const currentBanner = bannerQueue[0];
  listeners.forEach(callback => callback(currentBanner?.options || null));
}

async function showNextBanner(): Promise<void> {
  if (bannerQueue.length === 0) {
    isShowing = false;
    notifyListeners();
    return;
  }

  isShowing = true;
  const banner = bannerQueue[0];

  // Wait for display duration
  await new Promise(resolve => setTimeout(resolve, BANNER_DURATION));
  
  // Dismiss and show next
  dismissCurrentBanner();
}

function dismissBanner(id: string): void {
  const index = bannerQueue.findIndex(b => b.id === id);
  if (index > 0) {
    // Not the current banner, just remove from queue
    bannerQueue.splice(index, 1);
    notifyListeners();
  } else if (index === 0) {
    // Current banner, dismiss it
    dismissCurrentBanner();
  }
}

function dismissCurrentBanner(): void {
  if (bannerQueue.length > 0) {
    const banner = bannerQueue.shift()!;
    banner.dismissCallback();
  }
  
  // Show next banner after a brief delay
  setTimeout(() => {
    if (bannerQueue.length > 0) {
      showNextBanner();
    } else {
      isShowing = false;
      notifyListeners();
    }
  }, 300); // 300ms gap between banners
}

/**
 * Banner Item Component
 */
export function NotificationBannerItem({
  options,
  onPress,
  onDismiss,
}: {
  options: ShowBannerOptions;
  onPress?: () => void;
  onDismiss?: () => void;
}) {
  const translateY = useRef(new Animated.Value(-BANNER_HEIGHT)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const router = useRouter();

  useEffect(() => {
    // Slide in animation
    Animated.parallel([
      Animated.spring(translateY, {
        toValue: 0,
        useNativeDriver: true,
        tension: 100,
        friction: 10,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();
  }, [translateY, opacity]);

  const handlePress = () => {
    console.log('[NotificationBanner] handlePress called, onPress:', !!onPress);
    
    // Slide out animation
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -BANNER_HEIGHT,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      console.log('[NotificationBanner] Animation completed');
      onDismiss?.();
      if (onPress) {
        console.log('[NotificationBanner] Calling onPress');
        onPress();
      } else {
        console.log('[NotificationBanner] No onPress, navigating to /notifications');
        router.push('/notifications');
      }
    });
  };

  return (
    <Animated.View
      style={[
        styles.container,
        {
          backgroundColor: options.backgroundColor,
          transform: [{ translateY }],
          opacity,
        },
      ]}
    >
      <Pressable style={styles.content} onPress={handlePress}>
        <View style={styles.iconContainer}>
          <Ionicons
            name={options.icon as any}
            size={28}
            color={options.iconColor}
          />
        </View>
        <View style={styles.textContainer}>
          <Text style={[styles.title, { color: options.iconColor }]} numberOfLines={1}>
            {options.title}
          </Text>
          {options.body && (
            <Text style={styles.body} numberOfLines={2}>
              {options.body}
            </Text>
          )}
        </View>
        <Pressable style={styles.closeButton} onPress={(e) => {
          e.stopPropagation();
          handlePress();
        }}>
          <Ionicons name="close" size={20} color="#666" />
        </Pressable>
      </Pressable>
    </Animated.View>
  );
}

/**
 * Banner Overlay Container - place this at root of your app
 */
export function NotificationBannerOverlay() {
  const [currentBanner, setCurrentBanner] = useState<ShowBannerOptions | null>(null);

  useEffect(() => {
    return subscribeToBanner((banner) => {
      setCurrentBanner(banner);
    });
  }, []);

  if (!currentBanner) return null;

  return (
    <View style={styles.overlay} pointerEvents="box-none">
      <NotificationBannerItem
        options={currentBanner}
        onPress={currentBanner.onPress}
      />
    </View>
  );
}

/**
 * Hook to show banners programmatically
 */
export function useNotificationBanner() {
  const showBanner = (options: ShowBannerOptions) => {
    showCustomBanner(options);
  };

  const showHealthAlert = (title: string, body?: string, params?: Record<string, unknown>) => {
    showBanner({
      type: 'Health',
      title,
      body,
      icon: 'heart',
      iconColor: '#ef4444',
      backgroundColor: '#fef2f2',
    });
  };

  const showDeviceAlert = (title: string, body?: string) => {
    showBanner({
      type: 'Device',
      title,
      body,
      icon: 'bluetooth',
      iconColor: '#3b82f6',
      backgroundColor: '#eff6ff',
    });
  };

  const showReminder = (title: string, body?: string) => {
    showBanner({
      type: 'Reminder',
      title,
      body,
      icon: 'notifications',
      iconColor: '#22c55e',
      backgroundColor: '#f0fdf4',
    });
  };

  return {
    showBanner,
    showHealthAlert,
    showDeviceAlert,
    showReminder,
  };
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    paddingTop: 50, // Safe area
  },
  container: {
    marginHorizontal: 12,
    marginVertical: 8,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 8,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: BANNER_HEIGHT - 16,
  },
  iconContainer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  textContainer: {
    flex: 1,
    marginRight: 8,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  body: {
    fontSize: 13,
    color: '#555',
    lineHeight: 18,
  },
  closeButton: {
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.05)',
  },
});
