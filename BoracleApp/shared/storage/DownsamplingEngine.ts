/**
 * DownsamplingEngine.ts
 * Stub version - no native dependencies
 */

export type DownsamplingEngine = {
  downsample: () => Promise<void>;
};

export type AnalyticsRow = {
  metric_key: string;
  period_type: 'HOUR' | 'DAY';
  period_start: number;
  avg_value: number | null;
  min_value: number | null;
  max_value: number | null;
  count: number;
  top_source: string | null;
  confidence_score: number | null;
  quality: string | null;
  source_breakdown: string | null;
  updated_at: number;
};

export async function getDownsamplingEngine(): Promise<DownsamplingEngine> {
  return {
    async downsample() {
      console.log('[DownsamplingEngine] Stub - no-op');
    },
  };
}
