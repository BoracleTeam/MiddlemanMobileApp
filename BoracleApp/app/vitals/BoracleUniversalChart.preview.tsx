/**
 * Demo / Preview of BoracleUniversalChart
 * Run: npx expo start --preview
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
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
      { source: 'transform', min: 60, max: 145, avg: 85, color: '#FF5252', unit: 'bpm' },
      { source: 'polarH10', min: 58, max: 150, avg: 82, color: '#448AFF', unit: 'bpm' },
      { source: 'healthconnect', min: 62, max: 140, avg: 88, color: '#4CAF50', unit: 'bpm' },
    ],
    globalMin: 58,
    globalMax: 150,
  },
  {
    day: 'Tue',
    label: 'T3',
    date: '2026-05-05',
    ranges: [
      { source: 'transform', min: 65, max: 130, avg: 80, color: '#FF5252', unit: 'bpm' },
      { source: 'polarH10', min: 64, max: 135, avg: 79, color: '#448AFF', unit: 'bpm' },
    ],
    globalMin: 64,
    globalMax: 135,
  },
  { day: 'Wed', label: 'T4', ranges: [], globalMin: 0, globalMax: 0 },
  { day: 'Thu', label: 'T5', ranges: [], globalMin: 0, globalMax: 0 },
  { day: 'Fri', label: 'T6', ranges: [], globalMin: 0, globalMax: 0 },
  { day: 'Sat', label: 'T7', ranges: [], globalMin: 0, globalMax: 0 },
  { day: 'Sun', label: 'CN', ranges: [], globalMin: 0, globalMax: 0 },
];

// ============================================================
// METRIC CONFIGS
// ============================================================

const METRICS = {
  heart_rate: {
    label: 'Heart Rate',
    unit: 'bpm',
    accent: '#FF5252',
    sampleData: WEEK_DATA,
  },
  temperature: {
    label: 'Body Temperature',
    unit: '°C',
    accent: '#FF9800',
    sampleData: [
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
    ],
  },
  spo2: {
    label: 'SpO2',
    unit: '%',
    accent: '#448AFF',
    sampleData: [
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
    ],
  },
};

// ============================================================
// PREVIEW COMPONENT
// ============================================================

export default function BoracleChartPreview() {
  const isDark = useColorScheme() === 'dark';
  const bgColor = isDark ? '#0f172a' : '#f8fafc';
  const cardBg = isDark ? '#1e293b' : '#ffffff';
  const textColor = isDark ? '#f1f5f9' : '#0f172a';

  const [selectedKey, setSelectedKey] = useState<keyof typeof METRICS>('heart_rate');
  const [selectedItem, setSelectedItem] = useState<ChartDataItem | null>(null);

  const metric = METRICS[selectedKey];

  return (
    <ScrollView style={[styles.container, { backgroundColor: bgColor }]}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={[styles.title, { color: textColor }]}>
          BoracleUniversalChart
        </Text>
        <Text style={[styles.subtitle, { color: isDark ? '#94a3b8' : '#64748b' }]}>
          Multi-source Range Chart Component
        </Text>
      </View>

      {/* Metric selector */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.selectorRow}
      >
        {Object.entries(METRICS).map(([key, m]) => (
          <View
            key={key}
            style={[
              styles.selectorChip,
              {
                backgroundColor: selectedKey === key ? m.accent : cardBg,
                borderColor: m.accent,
              },
            ]}
          >
            <Text
              onPress={() => {
                setSelectedKey(key as keyof typeof METRICS);
                setSelectedItem(null);
              }}
              style={[
                styles.selectorText,
                { color: selectedKey === key ? '#fff' : m.accent },
              ]}
            >
              {m.label}
            </Text>
          </View>
        ))}
      </ScrollView>

      {/* Type selector */}
      <View style={styles.typeRow}>
        {(['week', 'month', 'year'] as ChartType[]).map((t) => (
          <Text
            key={t}
            onPress={() => {}}
            style={[styles.typeBtn, { color: metric.accent }]}
          >
            {t.toUpperCase()}
          </Text>
        ))}
      </View>

      {/* Chart card */}
      <View style={[styles.chartCard, { backgroundColor: cardBg }]}>
        <View style={styles.chartHeader}>
          <Text style={[styles.chartTitle, { color: textColor }]}>
            {metric.label}
          </Text>
          <Text style={[styles.chartUnit, { color: isDark ? '#94a3b8' : '#64748b' }]}>
            {metric.unit}
          </Text>
        </View>

        <BoracleUniversalChart
          data={metric.sampleData as ChartDataItem[]}
          type="week"
          unit={metric.unit}
          chartHeight={180}
          accentColor={metric.accent}
          selectedItem={selectedItem}
          onSelectItem={(item) => setSelectedItem(item)}
        />
      </View>

      {/* Debug: selected item */}
      {selectedItem && (
        <View style={[styles.debugCard, { backgroundColor: cardBg }]}>
          <Text style={[styles.debugLabel, { color: textColor }]}>
            Selected:
          </Text>
          <Text style={[styles.debugValue, { color: metric.accent }]}>
            {JSON.stringify(selectedItem, null, 2)}
          </Text>
        </View>
      )}

      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

// ============================================================
// STYLES
// ============================================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    padding: 20,
    paddingTop: 60,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 14,
    marginTop: 4,
  },
  selectorRow: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 8,
    flexDirection: 'row',
  },
  selectorChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1.5,
    marginRight: 8,
  },
  selectorText: {
    fontSize: 13,
    fontWeight: '600',
  },
  typeRow: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    gap: 16,
    marginBottom: 16,
  },
  typeBtn: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
  },
  chartCard: {
    marginHorizontal: 16,
    borderRadius: 16,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  chartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  chartTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  chartUnit: {
    fontSize: 12,
    fontWeight: '500',
  },
  debugCard: {
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 12,
    padding: 12,
  },
  debugLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  debugValue: {
    fontSize: 10,
    fontFamily: 'monospace',
  },
});
