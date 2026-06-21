import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from "@react-navigation/native";
import { Stack, usePathname, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useCallback, useEffect, useRef } from "react";
import { AppState, Platform, Pressable, StyleSheet, View } from "react-native";
import canonicalSyncService from '@/services/CanonicalSyncService';
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";

// ─── SERVICES (stubs) ─────────────────────────────────────────────────────────
import { actionLogger } from '@/services';
import { setNetworkStatus } from '@/services/OfflineQueueManager';
import { initServerConfig } from '@/shared/config/ServerConfigStore';

// ─── CONTEXTS ─────────────────────────────────────────────────────────────────
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { DeviceManagerProvider } from "@/domains/device-dashboard/context/DeviceManagerProvider";
import { LiveMetricsProvider } from "@/shared/context/LiveMetricsContext";
import { SyncHubProvider } from "@/shared/context/SyncHubContext";
import {
  AppPreferencesProvider,
  useAppPreferences,
} from "@/shared/preferences/AppPreferencesContext";
import { NotificationBannerOverlay } from "@/domains/notifications/components/NotificationBanner";
import { getIntroOnboardingCompleted, getOnboardingCompleted } from "@/shared/preferences/AppPreferencesStore";
import { cleanupPushNotifications } from '@/services/pushNotificationService';

// ─── NETWORK STATUS ───────────────────────────────────────────────────────────
import NetInfo from '@react-native-community/netinfo';

// ─── STUB FUNCTIONS ───────────────────────────────────────────────────────────
const initSyncRuntime = async () => {};
const cancelSyncWork = async () => {};
const scheduleSyncWork = async (endpoint: string, token: string, userId: string) => {
  // Lưu credentials để WorkManager đọc được kể cả khi app bị kill
  if (Platform.OS === 'android') {
    try {
      const { setSyncCredentials } = await import('@/domains/healthconnect/core/UnifiedSyncBridge');
      await setSyncCredentials(userId, token);
    } catch (e) {
      console.warn('[Layout] Failed to save sync credentials:', e);
    }
  }
};
const cancelBackgroundSync = async () => {
  if (Platform.OS !== 'android') return;
  try {
    const { cancelBackgroundSync: cancel } = await import('@/domains/healthconnect/core/UnifiedSyncBridge');
    await cancel();
  } catch (e) {
    console.warn('[Layout] Failed to cancel background sync:', e);
  }
};
const scheduleBackgroundSync = async () => {
  if (Platform.OS !== 'android') return;
  try {
    const { scheduleBackgroundSync: schedule } = await import('@/domains/healthconnect/core/UnifiedSyncBridge');
    await schedule();
  } catch (e) {
    console.warn('[Layout] Failed to schedule background sync:', e);
  }
};
const startBleForegroundService = async () => {};
const getBleOfflineMonitor = () => ({ initialize: async () => {}, startMonitoring: () => {}, stopMonitoring: () => {} });
const healthCheckService = { start: (_opts: any) => {}, stop: () => {} };

// ─── TOAST PROVIDER WRAPPER ───────────────────────────────────────────────────
import { ToastProvider as TP, setGlobalToast, useToast } from "@/components/ui/ToastNotification";

function ToastInit() {
  const toast = useToast();
  useEffect(() => {
    setGlobalToast(toast);
  }, [toast]);
  return null;
}

export const unstable_settings = {
  anchor: "index",
};

export default function RootLayout() {
  return (
    <TP>
      <ToastInit />
      <AppPreferencesProvider>
        <LiveMetricsProvider>
          <SyncHubProvider>
            <AuthProvider>
              <DeviceManagerProvider>
                <RootNavigator />
              </DeviceManagerProvider>
            </AuthProvider>
          </SyncHubProvider>
        </LiveMetricsProvider>
      </AppPreferencesProvider>
    </TP>
  );
}

function RootNavigator() {
  const { resolvedColorScheme } = useAppPreferences();
  const { isLoading, isLoggedIn, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const segments = useSegments();
  const hasRoutedRef = useRef(false);
  const wasOnlineRef = useRef<boolean | null>(null);

  const replaceRoute = useCallback((href: string) => {
    router.replace(href as Parameters<typeof router.replace>[0]);
  }, [router]);

  useEffect(() => {
    void initServerConfig();
    void initSyncRuntime();
  }, []);

  useEffect(() => {
    if (!user) {
      if (Platform.OS === "android") {
        void cancelSyncWork();
        void cancelBackgroundSync();
      }
      return;
    }
    if (Platform.OS === "android") {
      void scheduleSyncWork('', user.token, user.userId);
      void scheduleBackgroundSync();
      void startBleForegroundService();
    }
  }, [user?.token, user?.userId]);

  useEffect(() => {
    if (!user || Platform.OS !== 'android') return;

    // Cold start: AppState is already 'active', no change event fires
    import('@/domains/healthconnect/native/HCSyncBridge').then(({ HCSyncBridge }) => {
      HCSyncBridge.readAndStore(false).catch(() => {});
    });
    canonicalSyncService.reconcile();

    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      import('@/domains/healthconnect/native/HCSyncBridge').then(({ HCSyncBridge }) => {
        HCSyncBridge.readAndStore(false).catch(() => {});
      });
      canonicalSyncService.reconcile();
    });

    return () => subscription.remove();
  }, [user?.userId]);

  useEffect(() => {

    const bleMonitor = getBleOfflineMonitor();
    void bleMonitor.initialize();
    bleMonitor.startMonitoring();

    healthCheckService.start({ intervalMs: 5 * 60 * 1000 });

    const unsubscribeNetwork = NetInfo.addEventListener(state => {
      const isOnline = !!(state.isConnected && state.isInternetReachable !== false);
      setNetworkStatus(isOnline);
      // Trigger reconcile only when transitioning from offline → online
      if (isOnline && wasOnlineRef.current === false) {
        canonicalSyncService.reconcile();
      }
      wasOnlineRef.current = isOnline;
    });

    actionLogger.logSystemAction('app:started', {
      platform: Platform.OS,
      version: '1.0.0',
    });

    return () => {
      cleanupPushNotifications();
      bleMonitor.stopMonitoring();
      healthCheckService.stop();
      unsubscribeNetwork();
    };
  }, []);

  useEffect(() => {
    if (!isLoggedIn) hasRoutedRef.current = false;
  }, [isLoggedIn]);

  useEffect(() => {
    if (isLoading) return;
    if (hasRoutedRef.current) return;

    let cancelled = false;

    const checkAndRoute = async () => {
      const [onboardingDone, introOnboardingDone] = await Promise.all([
        getOnboardingCompleted(user?.userId ?? ''),
        getIntroOnboardingCompleted(),
      ]);
      if (cancelled) return;

      const currentRoute = String(segments[0] ?? "index");
      const isIntroRoute = currentRoute === "onboarding";
      const isAuthRoute =
        currentRoute === "signin" ||
        currentRoute === "signup" ||
        currentRoute === "forgot-password" ||
        currentRoute === "verify-otp" ||
        isIntroRoute ||
        currentRoute === "setup" ||
        pathname === "/";

      const isPrivateRoute =
        currentRoute === "(tabs)" ||
        pathname.startsWith("/profile-actions") ||
        currentRoute === "setup";

      if (!isLoggedIn && !introOnboardingDone && isAuthRoute && !isIntroRoute) {
        hasRoutedRef.current = true;
        replaceRoute("/onboarding");
        return;
      }

      if (isLoggedIn && !onboardingDone) {
        hasRoutedRef.current = true;
        replaceRoute("/setup");
        return;
      }

      if (!isLoggedIn && isPrivateRoute) {
        hasRoutedRef.current = true;
        replaceRoute("/signin");
        return;
      }

      if (isLoggedIn && isAuthRoute && onboardingDone) {
        hasRoutedRef.current = true;
        replaceRoute("/(tabs)");
      }
    };

    checkAndRoute();
    return () => { cancelled = true; };
  }, [isLoading, isLoggedIn, pathname, replaceRoute, segments, user?.userId]);

  return (
    <GestureHandlerRootView style={styles.container}>
      <ThemeProvider
        value={resolvedColorScheme === "dark" ? DarkTheme : DefaultTheme}
      >
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="signin" options={{ headerShown: false }} />
          <Stack.Screen name="signup" options={{ headerShown: false }} />
          <Stack.Screen name="forgot-password" options={{ headerShown: false }} />
          <Stack.Screen name="onboarding" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="profile-actions/account-settings" options={{ headerShown: true, title: "Account settings" }} />
          <Stack.Screen name="profile-actions/connected-devices" options={{ headerShown: true, title: "Connected devices" }} />
          <Stack.Screen name="profile-actions/sync-preferences" options={{ headerShown: true, title: "Sync preferences" }} />
          <Stack.Screen name="profile-actions/privacy-consent" options={{ headerShown: true, title: "Privacy and consent" }} />
          <Stack.Screen name="profile-actions/edit-profile" options={{ headerShown: false }} />
          <Stack.Screen name="profile-actions/change-phone" options={{ headerShown: true, title: "Change phone" }} />
          <Stack.Screen name="profile-actions/notification-settings" options={{ headerShown: true, title: "Notifications" }} />
          <Stack.Screen name="modal" options={{ presentation: "modal", title: "Modal" }} />
          <Stack.Screen name="verify-otp" options={{ headerShown: false }} />
          <Stack.Screen name="setup" options={{ headerShown: false }} />
          <Stack.Screen name="vitals/test-chart" options={{ headerShown: false }} />
          <Stack.Screen name="vitals/[metricKey]" options={{ headerShown: false }} />
          <Stack.Screen name="notifications" options={{ headerShown: false }} />
        </Stack>
        <NotificationBannerOverlay />
        <StatusBar style="auto" />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
