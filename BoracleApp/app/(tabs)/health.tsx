import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';

export default function HealthKitScreen() {
  const isExpoGo = Constants.appOwnership === 'expo';

  if (isExpoGo) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <MaterialIcons name="info" size={28} color="#0a7ea4" />
          <Text style={styles.title}>Health Metrics (Dev Client Required)</Text>
          <Text style={styles.text}>
            Expo Go khong ho tro NitroModules, nen HealthKit native module chua the chay o day.
          </Text>
          <Text style={styles.text}>
            Ban hay chay bang Development Build (EAS / expo prebuild) de su dung day du HealthKit.
          </Text>
          <Pressable style={styles.button} onPress={() => router.push('/(tabs)/ble')}>
            <MaterialIcons name="bluetooth" size={16} color="#fff" />
            <Text style={styles.buttonText}>Di den BLE</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <MaterialIcons name="healing" size={28} color="#0a7ea4" />
        <Text style={styles.title}>HealthKit Ready</Text>
        <Text style={styles.text}>
          Moi truong hien tai ho tro native module. Ban co the bo sung luong HealthKit chi tiet o man nay.
        </Text>
      </View>
    </ScrollView>
  );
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
