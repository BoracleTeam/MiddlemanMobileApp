/**
 * LocalResolutionEngine.ts
 * Stub version - no native dependencies
 */

export type LocalResolutionEngine = {
  resolveMetricPoints: () => Promise<any[]>;
  getResolvedPointsForChart: () => Promise<any[]>;
};

export async function getLocalResolutionEngine(): Promise<LocalResolutionEngine> {
  return {
    async resolveMetricPoints() { return []; },
    async getResolvedPointsForChart() { return []; },
  };
}
