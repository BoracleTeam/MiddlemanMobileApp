import { useEffect } from 'react';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, usePathname, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { getCurrentUserProfile } from '@/shared/storage/UserProfileStore';
import { AppPreferencesProvider, useAppPreferences } from '@/shared/preferences/AppPreferencesContext';

export const unstable_settings = {
  anchor: 'index',
};

export default function RootLayout() {
  return (
    <AppPreferencesProvider>
      <RootNavigator />
    </AppPreferencesProvider>
  );
}

function RootNavigator() {
  const { resolvedColorScheme } = useAppPreferences();
  const router = useRouter();
  const pathname = usePathname();
  const segments = useSegments();

  useEffect(() => {
    let cancelled = false;

    const checkSession = async () => {
      const user = await getCurrentUserProfile();
      if (cancelled) return;

      const isTabsRoute = segments[0] === '(tabs)';
      const isAuthRoute = pathname === '/signin' || pathname === '/signup' || pathname === '/';

      if (!user && isTabsRoute) {
        router.replace('/signin');
        return;
      }

      if (user && isAuthRoute) {
        router.replace('/(tabs)');
      }
    };

    checkSession().catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [pathname, router, segments]);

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
            headerBackTitleVisible: false,
            headerBackTitle: '',
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen
          name="profile-actions/connected-devices"
          options={{
            headerShown: true,
            title: 'Connected devices',
            headerBackTitleVisible: false,
            headerBackTitle: '',
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen
          name="profile-actions/sync-preferences"
          options={{
            headerShown: true,
            title: 'Sync preferences',
            headerBackTitleVisible: false,
            headerBackTitle: '',
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen
          name="profile-actions/privacy-consent"
          options={{
            headerShown: true,
            title: 'Privacy and consent',
            headerBackTitleVisible: false,
            headerBackTitle: '',
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
