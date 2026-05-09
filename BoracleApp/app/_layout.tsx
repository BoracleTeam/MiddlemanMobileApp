import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from "@react-navigation/native";
import { Stack, usePathname, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { NativeModulesProxy } from "expo-modules-core";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useCallback, useEffect, useRef } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";

// ─── BACKGROUND SYNC ────────────────────────────────────────────────────────
// Unified background sync registered via:
// - Android: Headless JS Task (native WorkManager wakes app)
// - iOS: expo-background-fetch
import '@/domains/healthconnect/tasks/registerHeadlessTask';

// ─── NEW SERVICES IMPORTS ────────────────────────────────────────────────────────
import {
  notificationEngine,
  eventBus,
  EVENT_TYPES,
  healthCheckService,
  actionLogger,
  offlineQueue,
  setNetworkStatus,
  setSyncProcessor,
} from '@/services';
import { scheduleBackgroundSync, cancelBackgroundSync } from '@/domains/healthconnect/core/UnifiedSyncBridge';
import { conflictResolver, onConflictDetected } from '@/services/ConflictResolutionService';

// ─── EXISTING IMPORTS ──────────────────────────────────────────────────────────
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { DeviceManagerProvider } from "@/domains/device-dashboard/context/DeviceManagerProvider";
import { LiveMetricsProvider } from "@/shared/context/LiveMetricsContext";
import { SyncHubProvider } from "@/shared/context/SyncHubContext";
import {
  cancelSyncWork,
  scheduleSyncWork,
} from "@/domains/ble/core/BleServiceBridge";
import { startBleForegroundService } from "@/domains/ble/core/BleServiceBridge";
import { initHealthKitBackgroundObservers } from "@/domains/healthkit/core/HealthKitBackgroundTask";
import { HealthKitManagerService } from "@/domains/healthkit/core/HealthKitManagerService";
import {
  cleanupPushNotifications,
  initPushNotifications,
} from "@/services/pushNotificationService";
import {
  AppPreferencesProvider,
  useAppPreferences,
} from "@/shared/preferences/AppPreferencesContext";
import { initSyncRuntime } from "@/shared/storage/syncRuntime";
import { NotificationBannerOverlay } from "@/domains/notifications/components/NotificationBanner";
import { getBleOfflineMonitor } from "@/domains/ble/core/BleOfflineMonitor";
import { getIntroOnboardingCompleted, getOnboardingCompleted } from "@/shared/preferences/AppPreferencesStore";
import { apiCall } from "@/services/apiClient";

// ─── Load Debug Tools (dev mode only) ─────────────────────────────────────────
if (__DEV__) {
  import("@/services/debugTools").catch(() => {
    console.warn('[RootLayout] Debug tools not available');
  });
}

// ─── NETWORK STATUS (cần cài đặt @react-native-community/netinfo) ──────────────
import NetInfo from '@react-native-community/netinfo';

// ─── INITIALIZE SERVICES (Module-level) ────────────────────────────────────────

// 1. Initialize Notification Engine
const notificationEngineInitialized = notificationEngine.initialize().catch((e) => {
  console.warn('[RootLayout] NotificationEngine init failed:', e);
});

// 2. Setup Network Status Listener
function setupNetworkListener(): () => void {
  return NetInfo.addEventListener(state => {
    const isOnline = !!(state.isConnected && state.isInternetReachable !== false);
    setNetworkStatus(isOnline);
    console.log(`[RootLayout] Network status: ${isOnline ? 'ONLINE' : 'OFFLINE'}`);
  });
}

// 3. Setup Sync Processor cho OfflineQueue
setSyncProcessor({
  async process(item) {
    try {
      // Get sync endpoint
      const syncEndpoint = process.env.EXPO_PUBLIC_SYNC_ENDPOINT || '/processing/ingest/v1';

      // Build payload based on item type
      const payload = {
        source: item.type === 'ble_reading' ? 'ble' : 'health_connect',
        data: [item.data],
        synced_at: new Date().toISOString(),
      };

      // Call sync API
      const response = await apiCall(syncEndpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      return response?.success !== false;
    } catch (error: any) {
      console.warn('[SyncProcessor] Sync failed:', error.message);
      throw error; // Re-throw to trigger retry
    }
  }
});

// 4. Setup Event Bus Listeners
eventBus.subscribe(EVENT_TYPES.LOW_BATTERY, (event) => {
  actionLogger.logSystemAction('low_battery_detected', event.data);
  notificationEngine.showTemplate('LOW_BATTERY', event.data.deviceName, event.data.batteryLevel);
});

eventBus.subscribe(EVENT_TYPES.ABNORMAL_HEART_RATE, (event) => {
  actionLogger.logSystemAction('abnormal_heart_rate', event.data);
  notificationEngine.showTemplate('ABNORMAL_HEART_RATE', event.data.heartRate, event.data.isHigh);
});

eventBus.subscribe(EVENT_TYPES.CONNECTION_LOST, (event) => {
  actionLogger.logSystemAction('connection_lost', event.data);
  notificationEngine.showTemplate('CONNECTION_LOST', event.data.deviceName || 'Device');
});

eventBus.subscribe(EVENT_TYPES.SYNC_COMPLETE, (event) => {
  actionLogger.logSystemAction('sync_complete', event.data);
  notificationEngine.showTemplate('SYNC_COMPLETE', event.data.recordsSynced);
});

eventBus.subscribe(EVENT_TYPES.SYNC_FAILED, (event) => {
  actionLogger.logSystemAction('sync_failed', event.data);
  notificationEngine.showTemplate('SYNC_FAILED', event.data.retryable);
});

eventBus.subscribe(EVENT_TYPES.CRITICAL_ALERT, (event) => {
  actionLogger.logCritical('critical_alert', event.data);
  notificationEngine.showTemplate('CRITICAL_ALERT', event.data.message);
});

// 5. Setup Conflict Detection
onConflictDetected((conflict) => {
  actionLogger.logSystemAction('conflict_detected', {
    recordId: conflict.id,
    localVersion: conflict.localVersion.version,
    serverVersion: conflict.serverVersion?.version,
  });
});

// Initialize background observers here so headless JS can trigger them
const healthKitManager = new HealthKitManagerService();
if (Platform.OS === "ios") {
  initHealthKitBackgroundObservers();
  // Register background delivery with HealthKit so iOS wakes the app when new data arrives.
  // Call async function in fire-and-forget style; it will resolve or reject silently.
  void healthKitManager.setupBackgroundDelivery().catch(() => {/* Background delivery setup may fail in simulator */});
}

async function safeRegisterBackgroundSyncTask() {
  if (Platform.OS !== "ios") return;
  if (!NativeModulesProxy.ExpoTaskManager) return;
  try {
    const taskModule = await import("@/shared/tasks/backgroundSyncTask");
    await taskModule.registerBackgroundSyncTask();
  } catch (error) {
    console.warn("[RootLayout] Background sync task unavailable:", error);
  }
}

async function safeUnregisterBackgroundSyncTask() {
  if (Platform.OS !== "ios") return;
  if (!NativeModulesProxy.ExpoTaskManager) return;
  try {
    const taskModule = await import("@/shared/tasks/backgroundSyncTask");
    await taskModule.unregisterBackgroundSyncTask();
  } catch (error) {
    console.warn("[RootLayout] Background sync unregister unavailable:", error);
  }
}

export const unstable_settings = {
  anchor: "index",
};

export default function RootLayout() {
  return (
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
  );
}

function RootNavigator() {
  const { resolvedColorScheme } = useAppPreferences();
  const { isLoading, isLoggedIn, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const segments = useSegments();
  const replaceRoute = useCallback((href: string) => {
    router.replace(href as Parameters<typeof router.replace>[0]);
  }, [router]);

  const hasRoutedRef = useRef(false);

  // Initialize sync runtime (SQLite database) on app start
  useEffect(() => {
    void initSyncRuntime().catch((e) => {
      console.warn('[RootLayout] Failed to init sync runtime:', e);
    });
  }, []);

  // Android: save sync credentials + schedule WorkManager job + Health Connect background sync
  // iOS: background fetch is registered at module level above; just keep credentials fresh.
  useEffect(() => {
    if (!user) {
      // Logged out: cancel Android background sync
      if (Platform.OS === "android") {
        void cancelSyncWork();
        void cancelBackgroundSync();
      }
      if (Platform.OS === "ios") void safeUnregisterBackgroundSyncTask();
      return;
    }
    const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? "";
    if (!apiBaseUrl || !user.token) return;
    if (Platform.OS === "android") {
      void scheduleSyncWork(apiBaseUrl, user.token, user.userId);
      // Register Health Connect background sync - Native WorkManager
      void scheduleBackgroundSync();
      // Start BLE Foreground Service immediately when user logs in
      void startBleForegroundService().catch((e) => console.warn('[RootLayout] BLE Foreground Service start failed:', e));
    } else if (Platform.OS === "ios") {
      void safeRegisterBackgroundSyncTask();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.token, user?.userId]);

  // Combined effect: loads onboarding flag and handles routing redirects.
  // Reads onboarding status from AsyncStorage, then decides where to send the
  // user based on isLoggedIn and which route they're currently on.
  useEffect(() => {
    void initPushNotifications();

    // Initialize BLE offline monitor
    const bleMonitor = getBleOfflineMonitor();
    void bleMonitor.initialize();
    bleMonitor.startMonitoring();

    // Start Health Check Service (ping native every 5 minutes)
    healthCheckService.start({
      intervalMs: 5 * 60 * 1000, // 5 minutes
      timeoutMs: 30000,
      autoHeal: true,
      onUnhealthy: (report) => {
        actionLogger.logWarning('health_check:unhealthy', 'Some services are unhealthy', {
          failed: report.failedChecks,
        });
        eventBus.emit(EVENT_TYPES.HEALTH_CHECK_RESULT, {
          status: 'unhealthy',
          failedChecks: report.failedChecks,
        });
      },
      onRecovery: (report) => {
        actionLogger.logSystemAction('health_check:recovery', {
          previouslyFailed: report.failedChecks,
        });
        eventBus.emit(EVENT_TYPES.HEALTH_CHECK_RESULT, {
          status: 'healthy',
        });
      },
    });

    // Start Network Listener
    const unsubscribeNetwork = setupNetworkListener();

    // Log app started
    actionLogger.logSystemAction('app:started', {
      platform: Platform.OS,
      version: '1.0.0', // TODO: Get from app config
    });

    // Process any pending offline queue items
    offlineQueue.processQueue();

    return () => {
      cleanupPushNotifications();
      bleMonitor.stopMonitoring();
      healthCheckService.stop();
      unsubscribeNetwork();
      notificationEngine.cleanup();
    };
  }, []);

  useEffect(() => {
    if (!isLoggedIn) {
      hasRoutedRef.current = false;
    }
  }, [isLoggedIn]);

  useEffect(() => {
    if (isLoading) {
      return;
    }

    if (hasRoutedRef.current) {
      return;
    }

    // Load onboarding status fresh each time (not cached in state to avoid stale data)
    const checkAndRoute = async () => {
      const [onboardingDone, introOnboardingDone] = await Promise.all([
        getOnboardingCompleted(),
        getIntroOnboardingCompleted(),
      ]);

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

      // First app launch on this device -> show the intro carousel before auth.
      if (!isLoggedIn && !introOnboardingDone && isAuthRoute && !isIntroRoute) {
        hasRoutedRef.current = true;
        replaceRoute("/onboarding");
        return;
      }

      // Brand-new user (just signed up) → go to setup to collect profile data
      if (isLoggedIn && !onboardingDone) {
        hasRoutedRef.current = true;
        replaceRoute("/setup");
        return;
      }

      // Not logged in but trying to access private route → go to signin
      if (!isLoggedIn && isPrivateRoute) {
        hasRoutedRef.current = true;
        replaceRoute("/signin");
        return;
      }

      // Logged in, auth route, setup already done → go to app
      if (isLoggedIn && isAuthRoute && onboardingDone) {
        hasRoutedRef.current = true;
        replaceRoute("/(tabs)");
      }
    };

    checkAndRoute();
  }, [isLoading, isLoggedIn, pathname, replaceRoute, segments]);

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
          <Stack.Screen
            name="profile-actions/account-settings"
            options={{
              headerShown: true,
              title: "Account settings",
              headerBackTitle: "",
              headerBackButtonDisplayMode: "minimal",
            }}
          />
          <Stack.Screen
            name="profile-actions/connected-devices"
            options={{
              headerShown: true,
              title: "Connected devices",
              headerBackTitle: "",
              headerBackButtonDisplayMode: "minimal",
            }}
          />
          <Stack.Screen
            name="profile-actions/sync-preferences"
            options={{
              headerShown: true,
              title: "Sync preferences",
              headerBackTitle: "",
              headerBackButtonDisplayMode: "minimal",
            }}
          />
          <Stack.Screen
            name="profile-actions/privacy-consent"
            options={{
              headerShown: true,
              title: "Privacy and consent",
              headerBackTitle: "",
              headerBackButtonDisplayMode: "minimal",
            }}
          />
          <Stack.Screen
            name="profile-actions/edit-profile"
            options={{
              headerShown: false,
              title: "Edit profile",
              headerBackTitle: "",
              headerBackButtonDisplayMode: "minimal",
            }}
          />
          <Stack.Screen
            name="profile-actions/change-phone"
            options={{
              headerShown: true,
              title: "Change phone",
              headerBackTitle: "",
              headerBackButtonDisplayMode: "minimal",
            }}
          />
          <Stack.Screen
            name="profile-actions/notification-settings"
            options={{
              headerShown: true,
              title: "Notifications",
              headerBackVisible: false,
              headerLeft: () => (
                <Pressable
                  onPress={() => router.replace("/(tabs)/profile")}
                  hitSlop={12}
                  style={{ paddingRight: 12, paddingVertical: 6 }}
                >
                  <MaterialIcons name="chevron-left" size={28} color={resolvedColorScheme === "dark" ? "#f8fafc" : "#0f172a"} />
                </Pressable>
              ),
              headerBackTitle: "",
              headerBackButtonDisplayMode: "minimal",
            }}
          />
          <Stack.Screen
            name="modal"
            options={{ presentation: "modal", title: "Modal" }}
          />
          <Stack.Screen name="verify-otp" options={{ headerShown: false }} />
          <Stack.Screen name="setup" options={{ headerShown: false }} />
          <Stack.Screen name="vitals/[metricKey]" options={{ headerShown: false }} />
          <Stack.Screen name="vitals/test-chart" options={{ headerShown: false }} />
          <Stack.Screen name="notifications" options={{ headerShown: false }} />
        </Stack>
        {/* Custom notification banner overlay - hiển thị notifications khi app đang foreground */}
        <NotificationBannerOverlay />
        <StatusBar style="auto" />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
