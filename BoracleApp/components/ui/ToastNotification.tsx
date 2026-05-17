/**
 * Beautiful Toast Notification System
 * 
 * Usage:
 *   import { toast, ToastProvider } from '@/components/ui/ToastNotification';
 *   
 *   // In your component:
 *   toast.success('Lưu thành công!');
 *   toast.error('Có lỗi xảy ra');
 *   toast.warning('Cảnh báo');
 *   toast.info('Thông tin');
 */

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Animated,
  Dimensions,
  Pressable,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useProfileTheme } from '@/components/profile/useProfileTheme';

// ============================================
// TYPES
// ============================================

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastConfig {
  type: ToastType;
  message: string;
  duration?: number;
}

interface ToastContextType {
  show: (config: ToastConfig) => void;
  success: (message: string, duration?: number) => void;
  error: (message: string, duration?: number) => void;
  warning: (message: string, duration?: number) => void;
  info: (message: string, duration?: number) => void;
}

interface ToastItem extends ToastConfig {
  id: string;
}

// ============================================
// CONTEXT
// ============================================

const ToastContext = createContext<ToastContextType | null>(null);

export function useToast(): ToastContextType {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return context;
}

// ============================================
// TOAST ICON MAPPING
// ============================================

const getToastIcon = (type: ToastType) => {
  switch (type) {
    case 'success':
      return { name: 'check-circle' as const, color: '#10b981' };
    case 'error':
      return { name: 'error' as const, color: '#ef4444' };
    case 'warning':
      return { name: 'warning' as const, color: '#f59e0b' };
    case 'info':
      return { name: 'info' as const, color: '#0ea5e9' };
  }
};

const getToastGradient = (type: ToastType, isDark: boolean) => {
  switch (type) {
    case 'success':
      return isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.1)';
    case 'error':
      return isDark ? 'rgba(239, 68, 68, 0.15)' : 'rgba(239, 68, 68, 0.1)';
    case 'warning':
      return isDark ? 'rgba(245, 158, 11, 0.15)' : 'rgba(245, 158, 11, 0.1)';
    case 'info':
      return isDark ? 'rgba(14, 165, 233, 0.15)' : 'rgba(14, 165, 233, 0.1)';
  }
};

// ============================================
// TOAST ITEM COMPONENT
// ============================================

function ToastItemComponent({
  item,
  onDismiss,
  ui,
}: {
  item: ToastItem;
  onDismiss: (id: string) => void;
  ui: ReturnType<typeof useProfileTheme>;
}) {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(-100)).current;
  const duration = item.duration ?? 3000;

  useEffect(() => {
    // Entrance animation
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true,
      }),
      Animated.spring(slideAnim, {
        toValue: 0,
        damping: 20,
        stiffness: 200,
        useNativeDriver: true,
      }),
    ]).start();

    // Auto dismiss
    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(slideAnim, {
          toValue: -100,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start(() => onDismiss(item.id));
    }, duration);

    return () => clearTimeout(timer);
  }, [item.id, duration, fadeAnim, slideAnim, onDismiss]);

  const iconConfig = getToastIcon(item.type);
  const bgColor = getToastGradient(item.type, ui.isDark);

  return (
    <Animated.View
      style={[
        styles.toastItem,
        {
          backgroundColor: ui.cardBackground,
          borderColor: ui.cardBorder,
          opacity: fadeAnim,
          transform: [{ translateY: slideAnim }],
        },
      ]}
    >
      <View style={[styles.toastIconWrap, { backgroundColor: bgColor }]}>
        <MaterialIcons name={iconConfig.name} size={24} color={iconConfig.color} />
      </View>
      <Text style={[styles.toastMessage, { color: ui.textPrimary }]} numberOfLines={3}>
        {item.message}
      </Text>
      <Pressable onPress={() => onDismiss(item.id)} style={styles.toastClose}>
        <MaterialIcons name="close" size={18} color={ui.textMuted} />
      </Pressable>
    </Animated.View>
  );
}

// ============================================
// TOAST CONTAINER (INSIDE APP)
// ============================================

function ToastContainer({
  toasts,
  onDismiss,
  ui,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  ui: ReturnType<typeof useProfileTheme>;
}) {
  if (toasts.length === 0) return null;

  return (
    <View style={styles.container} pointerEvents="box-none">
      {toasts.map((toast) => (
        <ToastItemComponent
          key={toast.id}
          item={toast}
          onDismiss={onDismiss}
          ui={ui}
        />
      ))}
    </View>
  );
}

// ============================================
// PROVIDER COMPONENT
// ============================================

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const ui = useProfileTheme();
  const counterRef = useRef(0);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((config: ToastConfig) => {
    const id = `toast-${++counterRef.current}-${Date.now()}`;
    setToasts((prev) => [...prev, { ...config, id }]);
  }, []);

  const success = useCallback((message: string, duration?: number) => {
    show({ type: 'success', message, duration });
  }, [show]);

  const error = useCallback((message: string, duration?: number) => {
    show({ type: 'error', message, duration, duration: duration ?? 4000 });
  }, [show]);

  const warning = useCallback((message: string, duration?: number) => {
    show({ type: 'warning', message, duration, duration: duration ?? 4000 });
  }, [show]);

  const info = useCallback((message: string, duration?: number) => {
    show({ type: 'info', message, duration });
  }, [show]);

  const toastContext: ToastContextType = {
    show,
    success,
    error,
    warning,
    info,
  };

  return (
    <ToastContext.Provider value={toastContext}>
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismiss} ui={ui} />
    </ToastContext.Provider>
  );
}

// ============================================
// STANDALONE toast OBJECT (for global usage)
// ============================================

let globalToastContext: ToastContextType | null = null;

export function setGlobalToast(context: ToastContextType) {
  globalToastContext = context;
}

export const toast: ToastContextType = {
  show: (config) => globalToastContext?.show(config),
  success: (message, duration) => globalToastContext?.success(message, duration),
  error: (message, duration) => globalToastContext?.error(message, duration),
  warning: (message, duration) => globalToastContext?.warning(message, duration),
  info: (message, duration) => globalToastContext?.info(message, duration),
};

// ============================================
// STYLES
// ============================================

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 60,
    left: 16,
    right: 16,
    zIndex: 9999,
    gap: 10,
  },
  toastItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
    maxWidth: SCREEN_WIDTH - 32,
  },
  toastIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  toastMessage: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
  toastClose: {
    padding: 4,
    marginLeft: 8,
  },
});
