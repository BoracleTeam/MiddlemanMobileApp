import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';

type DashboardComponent = React.ComponentType;

export default function HealthConnectScreen() {
  const { t } = useAppPreferences();
  const isExpoGo = Constants.appOwnership === 'expo';
  const [Dashboard, setDashboard] = useState<DashboardComponent | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    if (isExpoGo || Platform.OS !== 'android') return;

    const load = async () => {
      try {
        const module = await import('@/domains/healthconnect/screens/HealthConnectDashboard');
        if (!cancelled) {
          setDashboard(() => module.default);
        }
      } catch (error) {
        if (!cancelled) {
          console.error('[healthconnect.tsx] Load failed:', error);
          setLoadError('dashboard-load-error');
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [isExpoGo]);

  if (isExpoGo) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <View style={[styles.card, styles.panel]}>
          <MaterialIcons name="info" size={30} color="#0a7ea4" />
          <Text style={styles.title}>Expo Go Not Supported</Text>
          <Text style={styles.text}>
            Health Connect requires a development build. Use `npx expo run:android` to test this feature.
          </Text>
          <View style={styles.badgeRow}>
            <Text style={styles.badge}>Dev Build Required</Text>
            <Text style={styles.badge}>Android Only</Text>
          </View>
        </View>
      </ScrollView>
    );
  }

  if (Platform.OS !== 'android') {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <View style={[styles.card, styles.panel]}>
          <MaterialIcons name="phone-android" size={30} color="#0a7ea4" />
          <Text style={styles.title}>Android Only</Text>
          <Text style={styles.text}>Health Connect is available exclusively on Android 13+.</Text>
        </View>
      </ScrollView>
    );
  }

  if (loadError) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <View style={[styles.card, styles.panel]}>
          <MaterialIcons name="error" size={30} color="#d32f2f" />
          <Text style={styles.title}>Load Error</Text>
          <Text style={styles.text}>
            Unable to load Health Connect dashboard. Please ensure you have a development build.
          </Text>
        </View>
      </ScrollView>
    );
  }

  if (!Dashboard) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#0a7ea4" />
      </View>
    );
  }

  return <Dashboard />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
  },
  panel: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    marginTop: 12,
    color: '#000',
  },
  text: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  badge: {
    backgroundColor: '#e3f2fd',
    color: '#0a7ea4',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    fontSize: 12,
    fontWeight: '600',
  },
});
