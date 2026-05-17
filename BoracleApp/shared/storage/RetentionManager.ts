/**
 * RetentionManager.ts
 * Stub version - no native dependencies
 */

export interface RetentionPolicy {
  table: string;
  retentionDays: number;
  reason: string;
}

export async function getRetentionManager() {
  return {
    applyRetentionPolicies: async (): Promise<number> => 0,
    getStats: async () => ({}),
    getPolicies: () => [],
  };
}
