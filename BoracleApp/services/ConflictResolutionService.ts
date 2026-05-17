/**
 * ConflictResolutionService.ts
 * Stub version - no backend conflict resolution
 */

export type ConflictPolicy = 'LOCAL_WINS' | 'SERVER_WINS' | 'ASK_USER' | 'LATEST_WINS';
export type ConflictStatus = 'pending' | 'resolved' | 'dismissed';
export type ServerVersion = { version: number; timestamp: number; data: any };

export interface ConflictRecord {
  id: string;
  metricKey: string;
  localData: any;
  localTimestamp: number;
  serverData: any;
  serverTimestamp: number;
  status: ConflictStatus;
  policy: ConflictPolicy;
  resolvedAt: number | null;
  resolvedData: any | null;
}

export interface ConflictResolutionResult {
  resolved: boolean;
  data: any;
  policy: ConflictPolicy;
}

class ConflictResolver {
  async detectConflict(_metricKey: string, _localData: any, _serverData: any): Promise<boolean> {
    return false;
  }

  async resolve(_conflictId: string, _policy: ConflictPolicy): Promise<ConflictResolutionResult> {
    return { resolved: true, data: null, policy: _policy };
  }

  async autoResolve(_metricKey: string, _localData: any, _serverData: any, _policy: ConflictPolicy): Promise<ConflictResolutionResult> {
    return { resolved: true, data: _localData, policy: _policy };
  }

  async getPending(): Promise<ConflictRecord[]> {
    return [];
  }

  async dismiss(_conflictId: string): Promise<void> {
    console.log('[ConflictResolver] dismiss stub:', _conflictId);
  }
}

export const conflictResolver = new ConflictResolver();
export const onConflictDetected = (_callback: (conflict: ConflictRecord) => void) => () => {};
