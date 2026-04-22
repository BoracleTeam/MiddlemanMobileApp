import { useEffect } from 'react';
import { Platform } from 'react-native';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, usePathname, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { AppPreferencesProvider, useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { initHealthKitBackgroundObservers } from '@/domains/healthkit/core/HealthKitBackgroundTask';
import { initPushNotifications, cleanupPushNotifications } from '@/services/pushNotificationService';

// Initialize background observers here so headless JS can trigger them
if (Platform.OS === 'ios') {
  initHealthKitBackgroundObservers();
}

export const unstable_settings = {
  anchor: 'index',
};

export default function RootLayout() {
  return (
    <AppPreferencesProvider>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </AppPreferencesProvider>
  );
}

function RootNavigator() {
  const { resolvedColorScheme } = useAppPreferences();
  const { isLoading, isLoggedIn } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const segments = useSegments();

  useEffect(() => {
    void initPushNotifications();
    return () => cleanupPushNotifications();
  }, []);

  useEffect(() => {
    if (isLoading) {
      return;
    }

    const currentRoute = segments[0] ?? 'index';
    const isAuthRoute =
      currentRoute === 'signin' || currentRoute === 'signup' || currentRoute === 'verify-otp' || pathname === '/';
    const isPrivateRoute = currentRoute === '(tabs)' || pathname.startsWith('/profile-actions');

    if (!isLoggedIn && isPrivateRoute) {
      router.replace('/signin');
      return;
    }

    if (isLoggedIn && isAuthRoute) {
      router.replace('/(tabs)');
    }
  }, [isLoading, isLoggedIn, pathname, router, segments]);

  return (
    <ThemeProvider value={resolvedColorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="signin" options={{ headerShown: false }} />
        <Stack.Screen name="signup" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="profile-actions/account-settings"
          options={{
            headerShown: true,
            title: 'Account settings',
            headerBackTitle: '',
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen
          name="profile-actions/connected-devices"
          options={{
            headerShown: true,
            title: 'Connected devices',
            headerBackTitle: '',
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen
          name="profile-actions/sync-preferences"
          options={{
            headerShown: true,
            title: 'Sync preferences',
            headerBackTitle: '',
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen
          name="profile-actions/privacy-consent"
          options={{
            headerShown: true,
            title: 'Privacy and consent',
            headerBackTitle: '',
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen
          name="profile-actions/edit-profile"
          options={{
            headerShown: false,
            title: 'Edit profile',
            headerBackTitle: '',
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen
          name="profile-actions/change-phone"
          options={{
            headerShown: true,
            title: 'Change phone',
            headerBackTitle: '',
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
        <Stack.Screen name="verify-otp" options={{ headerShown: false }} />
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
