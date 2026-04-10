import { useEffect, useMemo, useRef, useState } from 'react';
import { useHealthkitAuthorization, getMostRecentQuantitySample, type QuantityTypeIdentifier } from '@kingstinct/react-native-healthkit';

export type HealthKitPoint = { ts: number; value: number; unit?: string };
type LatestMetric = HealthKitPoint;

const HEART_RATE: QuantityTypeIdentifier = 'HKQuantityTypeIdentifierHeartRate';
const HRV_SDNN: QuantityTypeIdentifier = 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN';
const STEPS: QuantityTypeIdentifier = 'HKQuantityTypeIdentifierStepCount';
const ACTIVE_ENERGY: QuantityTypeIdentifier = 'HKQuantityTypeIdentifierActiveEnergyBurned';
const DISTANCE: QuantityTypeIdentifier = 'HKQuantityTypeIdentifierDistanceWalkingRunning';
const FLIGHTS_CLIMBED: QuantityTypeIdentifier = 'HKQuantityTypeIdentifierFlightsClimbed';
const RESPIRATORY_RATE: QuantityTypeIdentifier = 'HKQuantityTypeIdentifierRespiratoryRate';
const OXYGEN_SATURATION: QuantityTypeIdentifier = 'HKQuantityTypeIdentifierOxygenSaturation';

const QUANTITY_TYPES: readonly QuantityTypeIdentifier[] = [
  HEART_RATE,
  HRV_SDNN,
  STEPS,
  ACTIVE_ENERGY,
  DISTANCE,
  FLIGHTS_CLIMBED,
  RESPIRATORY_RATE,
  OXYGEN_SATURATION,
];

export function useHealthKitStream({ pollEveryMs = 5000, chartWindowMs = 10 * 60 * 1000, maxPoints = 300 } = {}) {
  const toRead = useMemo(() => QUANTITY_TYPES as unknown as readonly any[], []);
  const [authorizationStatus, requestAuthorization] = useHealthkitAuthorization({ toRead });
  const [latestByType, setLatestByType] = useState<Record<string, LatestMetric>>({});
  const [chartPoints, setChartPoints] = useState<HealthKitPoint[]>([]);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      await requestAuthorization();
      if (cancelled) return;
      pollTimerRef.current && clearInterval(pollTimerRef.current);
      pollTimerRef.current = setInterval(async () => {
        try {
          const now = Date.now();
          const hrSample = await getMostRecentQuantitySample(HEART_RATE);
          if (hrSample) {
            const ts = hrSample.endDate?.getTime?.() ?? hrSample.startDate.getTime();
            const point: HealthKitPoint = { ts, value: hrSample.quantity, unit: hrSample.unit };
            setChartPoints((prev) => [...prev, point].filter((p) => now - p.ts <= chartWindowMs).slice(-maxPoints));
          }
          const newLatest: Record<string, LatestMetric> = {};
          for (const typeId of QUANTITY_TYPES) {
            const sample = await getMostRecentQuantitySample(typeId);
            if (!sample) continue;
            const ts = sample.endDate?.getTime?.() ?? sample.startDate.getTime();
            newLatest[typeId] = { ts, value: sample.quantity, unit: sample.unit };
          }
          setLatestByType((prev) => ({ ...prev, ...newLatest }));
          setLastUpdatedAt(now);
        } catch {
          // silent
        }
      }, pollEveryMs);
    };
    run().catch(() => {});
    return () => {
      cancelled = true;
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, [chartWindowMs, maxPoints, pollEveryMs, requestAuthorization]);

  return { authorizationStatus, latestByType, chartPoints, lastUpdatedAt, requesting: authorizationStatus === null };
}
