import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from "@react-navigation/native";
import { Stack, usePathname, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { NativeModulesProxy } from "expo-modules-core";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useCallback, useEffect } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";

import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { DeviceManagerProvider } from "@/domains/device-dashboard/context/DeviceManagerProvider";
import { LiveMetricsProvider } from "@/shared/context/LiveMetricsContext";
import { SyncHubProvider } from "@/shared/context/SyncHubContext";
import {
  cancelSyncWork,
  scheduleSyncWork,
} from "@/domains/ble/core/BleServiceBridge";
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

  // Initialize sync runtime (SQLite database) on app start
  useEffect(() => {
    void initSyncRuntime().catch((e) => {
      console.warn('[RootLayout] Failed to init sync runtime:', e);
    });
  }, []);

  // Android: save sync credentials + schedule WorkManager job when auth state changes.
  // iOS: background fetch is registered at module level above; just keep credentials fresh.
  useEffect(() => {
    if (!user) {
      // Logged out: cancel Android background sync
      if (Platform.OS === "android") void cancelSyncWork();
      if (Platform.OS === "ios") void safeUnregisterBackgroundSyncTask();
      return;
    }
    const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? "";
    if (!apiBaseUrl || !user.token) return;
    if (Platform.OS === "android") {
      void scheduleSyncWork(apiBaseUrl, user.token, user.userId);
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

    return () => {
      cleanupPushNotifications();
      bleMonitor.stopMonitoring();
    };
  }, []);

  useEffect(() => {
    if (isLoading) {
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

      // First app launch on this device -> show the intro carousel before auth.
      if (!isLoggedIn && !introOnboardingDone && isAuthRoute && !isIntroRoute) {
        replaceRoute("/onboarding");
        return;
      }

      // Brand-new user (just signed up) → go to setup to collect profile data
      if (isLoggedIn && isAuthRoute && !onboardingDone) {
        replaceRoute("/setup");
        return;
      }

      const isPrivateRoute =
        currentRoute === "(tabs)" ||
        pathname.startsWith("/profile-actions") ||
        currentRoute === "setup";

      // Not logged in but trying to access private route → go to signin
      if (!isLoggedIn && isPrivateRoute) {
        replaceRoute("/signin");
        return;
      }

      // Logged in, auth route, setup already done → go to app
      if (isLoggedIn && isAuthRoute && onboardingDone) {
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
