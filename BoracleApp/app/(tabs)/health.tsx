import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';

type HealthDashboardComponent = React.ComponentType;

export default function HealthKitScreen() {
  const isExpoGo = Constants.appOwnership === 'expo';
  const { t } = useAppPreferences();
  const [Dashboard, setDashboard] = useState<HealthDashboardComponent | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    if (isExpoGo || Platform.OS !== 'ios') return;

    const load = async () => {
      try {
        const module = await import('@/domains/healthkit/screens/HealthKitDashboard');
        if (!cancelled) {
          setDashboard(() => module.default);
        }
      } catch {
        if (!cancelled) {
          setLoadError('load-error');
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
          <MaterialIcons name="science" size={30} color="#0f4c81" />
          <Text style={styles.title}>{t('health.expoGo.title')}</Text>
          <Text style={styles.text}>{t('health.expoGo.subtitle')}</Text>
          <View style={styles.badgeRow}>
            <Text style={styles.badge}>{t('health.expoGo.devBuild')}</Text>
            <Text style={styles.badge}>{Platform.OS === 'ios' ? 'iOS' : Platform.OS}</Text>
          </View>
          <Pressable style={styles.button} onPress={() => router.push('/(tabs)/ble')}>
            <MaterialIcons name="bluetooth" size={16} color="#fff" />
            <Text style={styles.buttonText}>{t('health.expoGo.openBle')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  if (Platform.OS !== 'ios') {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <View style={[styles.card, styles.panel]}>
          <MaterialIcons name="phone-iphone" size={30} color="#0f4c81" />
          <Text style={styles.title}>{t('health.iosOnly.title')}</Text>
          <Text style={styles.text}>{t('health.iosOnly.subtitle')}</Text>
          <Pressable style={styles.button} onPress={() => router.push('/(tabs)')}>
            <MaterialIcons name="home" size={16} color="#fff" />
            <Text style={styles.buttonText}>{t('health.quick.goHome')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  if (loadError) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <View style={[styles.card, styles.panel]}>
          <MaterialIcons name="error-outline" size={30} color="#ef4444" />
          <Text style={styles.title}>{t('health.error.title')}</Text>
          <Text style={styles.text}>{t('health.error.subtitle')}</Text>
          <Pressable style={styles.button} onPress={() => router.push('/(tabs)/ble')}>
            <MaterialIcons name="bluetooth" size={16} color="#fff" />
            <Text style={styles.buttonText}>{t('health.quick.goBle')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  if (!Dashboard) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <View style={[styles.card, styles.panel]}>
          <ActivityIndicator size="large" color="#0f4c81" />
          <Text style={styles.title}>{t('health.loading')}</Text>
        </View>
      </ScrollView>
    );
  }

  return <Dashboard />;
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 16,
    backgroundColor: '#eef3f9',
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#d8e2ee',
    backgroundColor: '#ffffff',
    padding: 16,
    gap: 10,
  },
  panel: {
    minHeight: 160,
    justifyContent: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#e0f2fe',
    color: '#0f4c81',
    fontSize: 12,
    fontWeight: '700',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
  },
  text: {
    fontSize: 13,
    lineHeight: 20,
    color: '#475569',
  },
  button: {
    marginTop: 6,
    minHeight: 42,
    borderRadius: 10,
    backgroundColor: '#0a7ea4',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  buttonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
});
