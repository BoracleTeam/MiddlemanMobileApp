import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { Tabs } from "expo-router";
import React from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HapticTab } from "@/components/haptic-tab";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { Colors } from "@/constants/theme";
import { useAuth } from "@/contexts/AuthContext";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useAppPreferences } from "@/shared/preferences/AppPreferencesContext";
import {
  getSharedPayloadStore,
  getSharedSyncManagerAsync,
} from "@/shared/storage/syncRuntime";
import { getDownsamplingScheduler } from "@/shared/storage/DownsamplingScheduler";

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const { t } = useAppPreferences();
  const { isLoading: authLoading, isLoggedIn, user } = useAuth();
  const store = React.useMemo(() => getSharedPayloadStore(), []);
  const insets = useSafeAreaInsets();

  React.useEffect(() => {
    if (authLoading || !isLoggedIn || !user?.token) {
      return;
    }

    let isMounted = true;
    let syncManagerInstance: import('@/shared/storage/SyncManager').SyncManager | null = null;

    const startServices = async () => {
      try {
        await store.init();
        if (!isMounted) return;

        // Start SyncManager
        const manager = await getSharedSyncManagerAsync();
        syncManagerInstance = manager;
        if (!isMounted) return;

        // Kick one sync immediately so users do not wait for first interval tick.
        await manager.flushOnce();
        if (!isMounted) return;

        manager.start();

        // Start Downsampling Scheduler
        const scheduler = await getDownsamplingScheduler();
        await scheduler.start();
      } catch (error) {
        console.error("[TabLayout] Failed to start services:", error);
      }
    };

    void startServices();

    return () => {
      isMounted = false;
      syncManagerInstance?.stop();
      // Note: Don't stop the downsampling scheduler on unmount
      // It should keep running in the background
    };
  }, [authLoading, isLoggedIn, store, user?.token, user?.userId]);

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: Colors[colorScheme ?? "light"].tint,
        headerShown: false,
        tabBarButton: HapticTab,
        sceneStyle: { paddingTop: insets.top },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t("tab.home"),
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="house.fill" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="vitals"
        options={{
          title: t("tab.vitals"),
          tabBarIcon: ({ color }) => (
            <MaterialIcons name="monitor-heart" size={28} color={color} />
          ),
          // Temporarily disabled - vitals tab uses expo-sqlite
          href: null,
        }}
      />
      <Tabs.Screen
        name="devices"
        options={{
          title: t("tab.devices"),
          tabBarIcon: ({ color }) => (
            <MaterialIcons name="devices" size={28} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t("tab.profile"),
          tabBarIcon: ({ color }) => (
            <MaterialIcons name="person" size={28} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
