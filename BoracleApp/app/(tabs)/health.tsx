import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { CartesianChart, Line } from 'victory-native';

import { useHealthKitStream } from '@/domains/healthkit/hooks/useHealthKitStream';

function formatAgo(ts: number | null) {
  if (!ts) return '-';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  return `${s}s ago`;
}

function fmtValue(value: number | undefined) {
  if (value === undefined || Number.isNaN(value)) return '-';
  return String(Math.round(value * 10) / 10);
}

export default function HealthKitScreen() {
  const { authorizationStatus, latestByType, chartPoints, lastUpdatedAt } = useHealthKitStream({
    pollEveryMs: 5000,
    chartWindowMs: 10 * 60 * 1000,
    maxPoints: 240,
  });

  const yDomain: [number, number] =
    chartPoints.length > 0
      ? [Math.max(30, Math.min(...chartPoints.map((p) => p.value)) - 5), 220]
      : [40, 200];

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>HealthKit (iPhone)</Text>

      <Text>Status: {authorizationStatus === null ? 'requesting...' : authorizationStatus}</Text>
      <Text>Last update: {formatAgo(lastUpdatedAt)}</Text>

      <Text style={styles.sectionTitle}>Heart Rate (chart)</Text>
      <CartesianChart
        data={chartPoints.map((p) => ({ x: p.ts, y: p.value }))}
        xKey="x"
        yKeys={['y']}
        domain={{ y: yDomain }}>
        {({ points }) => <Line points={points.y} color="#0a7ea4" strokeWidth={2} />}
      </CartesianChart>

      <Text style={styles.sectionTitle}>Latest metrics (sample)</Text>
      <View style={styles.metrics}>
        {(
          [
            ['HeartRate', 'HKQuantityTypeIdentifierHeartRate'],
            ['HRV SDNN', 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN'],
            ['Steps', 'HKQuantityTypeIdentifierStepCount'],
            ['ActiveEnergy', 'HKQuantityTypeIdentifierActiveEnergyBurned'],
            ['Distance', 'HKQuantityTypeIdentifierDistanceWalkingRunning'],
            ['Flights', 'HKQuantityTypeIdentifierFlightsClimbed'],
            ['RespRate', 'HKQuantityTypeIdentifierRespiratoryRate'],
            ['OxygenSat', 'HKQuantityTypeIdentifierOxygenSaturation'],
          ] as const
        ).map(([label, typeId]) => {
          const m = latestByType[typeId];
          return (
            <View key={typeId} style={styles.metricRow}>
              <Text style={styles.metricLabel}>{label}</Text>
              <Text style={styles.metricValue}>
                {fmtValue(m?.value)} {m?.unit ?? ''}
              </Text>
            </View>
          );
        })}
      </View>
      <Text style={styles.tip}>Lưu ý: một số loại HealthKit có thể trả về rỗng nếu Apple Health chưa có dữ liệu hoặc bạn chưa bật quyền tương ứng.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    flexGrow: 1,
    gap: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 8,
  },
  metrics: {
    gap: 8,
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#ccc',
  },
  metricLabel: {
    fontWeight: '600',
    flex: 1,
  },
  metricValue: {
    textAlign: 'right',
    flex: 1,
  },
  tip: {
    marginTop: 8,
    fontSize: 13,
    color: '#666',
  },
});

