/**
 * Test page for BoracleUniversalChart
 * Run: npx expo start
 * Then navigate to /test-chart
 */

import { useColorScheme } from '@/hooks/use-color-scheme';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BoracleUniversalChart, {
  ChartDataItem,
  ChartType,
} from './BoracleUniversalChart';

// ============================================================
// SAMPLE DATA (from kientruc.md)
// ============================================================

const WEEK_DATA: ChartDataItem[] = [
  {
    day: 'Mon',
    label: 'T2',
    date: '2026-05-04',
    ranges: [
      { source: 'transform', min: 60, max: 60, avg: 60, color: '#FF5252', unit: 'bpm' },
    ],
    globalMin: 0,
    globalMax: 200,
  },
  {
    day: 'Tue',
    label: 'T3',
    date: '2026-05-05',
    ranges: [
      { source: 'transform', min: 65, max: 70, avg: 67.5, color: '#FF5252', unit: 'bpm' },
    ],
    globalMin: 0,
    globalMax: 200,
  },
  { day: 'Wed', label: 'T4', ranges: [], globalMin: 0, globalMax: 0 },
  { day: 'Thu', label: 'T5', ranges: [], globalMin: 0, globalMax: 0 },
  { day: 'Fri', label: 'T6', ranges: [], globalMin: 0, globalMax: 0 },
  { day: 'Sat', label: 'T7', ranges: [], globalMin: 0, globalMax: 0 },
  { day: 'Sun', label: 'CN', ranges: [], globalMin: 0, globalMax: 0 },
];

// ============================================================
// TEST PAGE
// ============================================================

export default function TestChartPage() {
  const isDark = useColorScheme() === 'dark';
  const bgColor = isDark ? '#0f172a' : '#f8fafc';
  const cardBg = isDark ? '#1e293b' : '#ffffff';
  const textColor = isDark ? '#f1f5f9' : '#0f172a';

  const [selectedItem, setSelectedItem] = useState<ChartDataItem | null>(null);
  const [chartType, setChartType] = useState<ChartType>('week');

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bgColor }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={[styles.title, { color: textColor }]}>
            Chart Test
          </Text>
          <Text style={[styles.subtitle, { color: isDark ? '#94a3b8' : '#64748b' }]}>
            Tap any column to see tooltip
          </Text>
        </View>

        {/* Type selector */}
        <View style={styles.typeRow}>
          {(['week', 'month', 'year'] as ChartType[]).map((t) => (
            <Text
              key={t}
              onPress={() => setChartType(t)}
              style={[
                styles.typeBtn,
                {
                  color: chartType === t ? '#FF5252' : (isDark ? '#94a3b8' : '#64748b'),
                  fontWeight: chartType === t ? '700' : '500',
                  textDecorationLine: chartType === t ? 'underline' : 'none',
                },
              ]}
            >
              {t.toUpperCase()}
            </Text>
          ))}
        </View>

        {/* Full-width Heart Rate Chart */}
        <View style={[styles.card, { backgroundColor: cardBg, marginTop: 16 }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: textColor }]}>Heart Rate</Text>
            <Text style={[styles.cardUnit, { color: '#FF5252' }]}>bpm</Text>
          </View>

          <BoracleUniversalChart
            data={WEEK_DATA}
            type={chartType}
            unit="bpm"
            chartHeight={180}
            accentColor="#FF5252"
            forcedYMin={0}
            forcedYMax={200}
            selectedItem={selectedItem}
            onSelectItem={(item) => {
              setSelectedItem(item);
              console.log('Selected:', JSON.stringify(item, null, 2));
            }}
          />
        </View>

        {/* Full-width Temperature Chart */}
        <View style={[styles.card, { backgroundColor: cardBg, marginTop: 16 }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: textColor }]}>Temperature</Text>
            <Text style={[styles.cardUnit, { color: '#FF9800' }]}>°C</Text>
          </View>

          <BoracleUniversalChart
            data={[
              {
                label: 'T2',
                ranges: [
                  { source: 'transform', min: 36.2, max: 37.5, avg: 36.8, color: '#FF9800' },
                  { source: 'polarH10', min: 36.1, max: 37.2, avg: 36.6, color: '#448AFF' },
                ],
                globalMin: 36.1,
                globalMax: 37.5,
              },
              {
                label: 'T3',
                ranges: [
                  { source: 'transform', min: 36.4, max: 37.8, avg: 37.0, color: '#FF9800' },
                  { source: 'polarH10', min: 36.3, max: 37.6, avg: 36.9, color: '#448AFF' },
                  { source: 'healthconnect', min: 36.5, max: 37.4, avg: 36.95, color: '#4CAF50' },
                ],
                globalMin: 36.3,
                globalMax: 37.8,
              },
              { label: 'T4', ranges: [], globalMin: 0, globalMax: 0 },
              { label: 'T5', ranges: [], globalMin: 0, globalMax: 0 },
              { label: 'T6', ranges: [], globalMin: 0, globalMax: 0 },
              { label: 'T7', ranges: [], globalMin: 0, globalMax: 0 },
              { label: 'CN', ranges: [], globalMin: 0, globalMax: 0 },
            ]}
            type={chartType}
            unit="°C"
            chartHeight={160}
            accentColor="#FF9800"
            forcedYMin={35}
            forcedYMax={42}
            onSelectItem={(item) => console.log('Temp selected:', item?.label)}
          />
        </View>

        {/* Full-width SpO2 Chart */}
        <View style={[styles.card, { backgroundColor: cardBg, marginTop: 16 }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: textColor }]}>SpO2</Text>
            <Text style={[styles.cardUnit, { color: '#448AFF' }]}>%</Text>
          </View>

          <BoracleUniversalChart
            data={[
              {
                label: 'T2',
                ranges: [
                  { source: 'transform', min: 94, max: 99, avg: 97, color: '#448AFF' },
                  { source: 'polarH10', min: 93, max: 99, avg: 96, color: '#9C27B0' },
                ],
                globalMin: 93,
                globalMax: 99,
              },
              {
                label: 'T3',
                ranges: [
                  { source: 'transform', min: 95, max: 99, avg: 98, color: '#448AFF' },
                ],
                globalMin: 95,
                globalMax: 99,
              },
              { label: 'T4', ranges: [], globalMin: 0, globalMax: 0 },
              { label: 'T5', ranges: [], globalMin: 0, globalMax: 0 },
              { label: 'T6', ranges: [], globalMin: 0, globalMax: 0 },
              { label: 'T7', ranges: [], globalMin: 0, globalMax: 0 },
              { label: 'CN', ranges: [], globalMin: 0, globalMax: 0 },
            ]}
            type={chartType}
            unit="%"
            chartHeight={140}
            accentColor="#448AFF"
            forcedYMin={90}
            forcedYMax={100}
            onSelectItem={(item) => console.log('SpO2 selected:', item?.label)}
          />
        </View>

        {/* Debug output */}
        {selectedItem && (
          <View style={[styles.debugCard, { backgroundColor: cardBg, marginTop: 16 }]}>
            <Text style={[styles.debugTitle, { color: textColor }]}>
              Selected: {selectedItem.label}
            </Text>
            <Text style={[styles.debugJson, { color: isDark ? '#94a3b8' : '#64748b' }]}>
              {JSON.stringify(selectedItem, null, 2)}
            </Text>
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ============================================================
// STYLES
// ============================================================

const styles = StyleSheet.create({
  threeCol: {
    flexDirection: 'row',
    gap: 10,
  },
  cardSmall: {
    flex: 1,
    borderRadius: 12,
    padding: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  container: {
    flex: 1,
  },
  scroll: {
    paddingBottom: 20,
  },
  header: {
    padding: 20,
    paddingTop: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 14,
    marginTop: 4,
  },
  typeRow: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    gap: 20,
    marginBottom: 16,
  },
  typeBtn: {
    fontSize: 14,
    letterSpacing: 1,
  },
  card: {
    marginHorizontal: 16,
    borderRadius: 16,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  cardUnit: {
    fontSize: 12,
    fontWeight: '600',
  },
  debugCard: {
    marginHorizontal: 16,
    borderRadius: 12,
    padding: 12,
  },
  debugTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
  },
  debugJson: {
    fontSize: 10,
    fontFamily: 'monospace',
  },
});
