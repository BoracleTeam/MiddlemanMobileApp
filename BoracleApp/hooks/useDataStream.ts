/**
 * useDataStream.ts
 *
 * Custom hook cho BLE data stream management.
 * Thực hiện:
 * - Throttle (tiết kiệm render) - không render quá 1 lần/giây
 * - Format dữ liệu thô từ Native thành dạng số liệu sức khỏe có thể vẽ biểu đồ được
 *
 * Sử dụng:
 * ```typescript
 * function HeartRateChart({ deviceId }: { deviceId: string }) {
 *   const { currentHeartRate, heartRateHistory } = useDataStream(deviceId, 'heart_rate');
 *
 *   return (
 *     <View>
 *       <Text>Current: {currentHeartRate} BPM</Text>
 *       <LineChart data={heartRateHistory} />
 *     </View>
 *   );
 * }
 * ```
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useBleStore, selectDevice } from '@/stores/bleStore';

export type MetricType = 'heart_rate' | 'spo2' | 'battery';

interface DataPoint {
  value: number;
  timestamp: number;
}

interface FormattedData {
  current: number;
  min: number;
  max: number;
  avg: number;
  history: DataPoint[];
  unit: string;
  lastUpdated: number;
}

interface UseDataStreamOptions {
  /** Throttle interval in ms (default: 1000ms) */
  throttleMs?: number;
  /** Max data points to keep in history (default: 60) */
  maxHistorySize?: number;
  /** Time window for min/max/avg calculation in ms (default: 5 minutes) */
  timeWindowMs?: number;
}

interface UseDataStreamResult {
  // Current value
  current: number;
  // Stats
  min: number;
  max: number;
  avg: number;
  // History for charts
  history: DataPoint[];
  // Unit label
  unit: string;
  // Last update timestamp
  lastUpdated: number;
  // Is receiving data
  isReceiving: boolean;
  // Manual refresh
  refresh: () => void;
}

// Format raw data based on metric type
function formatMetric(type: MetricType, value: number): { value: number; unit: string } {
  switch (type) {
    case 'heart_rate':
      return { value: Math.round(value), unit: 'BPM' };
    case 'spo2':
      return { value: Math.round(value), unit: '%' };
    case 'battery':
      return { value: Math.round(value), unit: '%' };
    default:
      return { value: Math.round(value * 10) / 10, unit: '' };
  }
}

export function useDataStream(
  deviceId: string,
  metricType: MetricType,
  options: UseDataStreamOptions = {}
): UseDataStreamResult {
  const {
    throttleMs = 1000,
    maxHistorySize = 60,
    timeWindowMs = 5 * 60 * 1000, // 5 minutes
  } = options;

  const device = useBleStore(selectDevice(deviceId));

  const [current, setCurrent] = useState(0);
  const [history, setHistory] = useState<DataPoint[]>([]);
  const [stats, setStats] = useState({ min: 0, max: 0, avg: 0 });
  const [lastUpdated, setLastUpdated] = useState(0);
  const [isReceiving, setIsReceiving] = useState(false);

  // Throttle ref
  const lastUpdateRef = useRef(0);
  const pendingUpdateRef = useRef<number | null>(null);

  // History ref for batch updates
  const historyRef = useRef<DataPoint[]>([]);

  // Get raw value based on metric type
  const getRawValue = useCallback((): number => {
    if (!device) return 0;

    switch (metricType) {
      case 'heart_rate':
        return device.lastHeartRate;
      case 'spo2':
        return device.lastSpo2;
      case 'battery':
        return device.lastBattery;
      default:
        return 0;
    }
  }, [device, metricType]);

  // Update function with throttle
  const updateData = useCallback(() => {
    const now = Date.now();
    const rawValue = getRawValue();

    if (rawValue === 0) {
      setIsReceiving(false);
      return;
    }

    const { value, unit } = formatMetric(metricType, rawValue);
    const timestamp = device?.lastSeen ?? now;

    // Throttle: skip if updated within throttleMs
    if (now - lastUpdateRef.current < throttleMs) {
      // Schedule update for later
      if (!pendingUpdateRef.current) {
        pendingUpdateRef.current = setTimeout(() => {
          pendingUpdateRef.current = null;
          updateData();
        }, throttleMs - (now - lastUpdateRef.current));
      }
      return;
    }

    lastUpdateRef.current = now;
    setIsReceiving(true);

    // Update current value
    setCurrent(value);
    setLastUpdated(timestamp);

    // Add to history
    const newPoint: DataPoint = { value, timestamp };
    historyRef.current = [...historyRef.current, newPoint].slice(-maxHistorySize);

    // Calculate stats from window
    const windowStart = now - timeWindowMs;
    const windowedHistory = historyRef.current.filter(p => p.timestamp > windowStart);

    if (windowedHistory.length > 0) {
      const values = windowedHistory.map(p => p.value);
      const min = Math.min(...values);
      const max = Math.max(...values);
      const avg = values.reduce((a, b) => a + b, 0) / values.length;

      setStats({ min, max, avg: Math.round(avg) });
    }

    setHistory([...historyRef.current]);
  }, [device, metricType, getRawValue, throttleMs, maxHistorySize, timeWindowMs]);

  // Subscribe to device updates
  useEffect(() => {
    updateData();
  }, [device?.lastHeartRate, device?.lastSpo2, device?.lastBattery]);

  // Cleanup
  useEffect(() => {
    return () => {
      if (pendingUpdateRef.current) {
        clearTimeout(pendingUpdateRef.current);
      }
    };
  }, []);

  // Manual refresh
  const refresh = useCallback(() => {
    lastUpdateRef.current = 0;
    updateData();
  }, [updateData]);

  // Get unit
  const { unit } = formatMetric(metricType, current);

  return {
    current,
    min: stats.min || 0,
    max: stats.max || 0,
    avg: stats.avg || 0,
    history,
    unit,
    lastUpdated,
    isReceiving,
    refresh,
  };
}

// ─── Hook for getting multiple metrics at once ────────────────────────────────

interface UseDeviceMetricsResult {
  heartRate: { current: number; history: DataPoint[]; unit: string };
  spo2: { current: number; history: DataPoint[]; unit: string };
  battery: { current: number; unit: string };
  isReceiving: boolean;
  lastSeen: number;
}

export function useDeviceMetrics(
  deviceId: string,
  options: UseDataStreamOptions = {}
): UseDeviceMetricsResult {
  const heartRateData = useDataStream(deviceId, 'heart_rate', options);
  const spo2Data = useDataStream(deviceId, 'spo2', options);
  const device = useBleStore(selectDevice(deviceId));

  return {
    heartRate: {
      current: heartRateData.current,
      history: heartRateData.history,
      unit: heartRateData.unit,
    },
    spo2: {
      current: spo2Data.current,
      history: spo2Data.history,
      unit: spo2Data.unit,
    },
    battery: {
      current: device?.lastBattery ?? 0,
      unit: '%',
    },
    isReceiving: heartRateData.isReceiving || spo2Data.isReceiving,
    lastSeen: device?.lastSeen ?? 0,
  };
}
