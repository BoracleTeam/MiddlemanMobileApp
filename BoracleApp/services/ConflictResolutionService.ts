/**
 * ConflictResolutionService.ts
 *
 * Xử lý conflict khi dữ liệu local và server không đồng nhất.
 *
 * Scenarios:
 * 1. User sửa dữ liệu trên app khi offline → sync lên server
 * 2. Server có dữ liệu mới hơn (từ nguồn khác)
 * 3. Cùng 1 record được sửa ở cả 2 nơi
 *
 * Policy: Last Write Wins (LWW) với timestamp
 *
 * Usage:
 * ```typescript
 * import { conflictResolver } from '@/services/ConflictResolutionService';
 *
 * // Resolve conflicts before sync
 * const resolved = await conflictResolver.resolveForSync(pendingRecords);
 *
 * // Conflict occurred after sync
 * conflictResolver.recordServerVersion('record_id', serverTimestamp);
 * ```
 */

import { Platform } from 'react-native';

// ─── Types ────────────────────────────────────────────────────────────────────

export type ConflictPolicy = 'last_write_wins' | 'server_wins' | 'client_wins' | 'manual';
export type ConflictStatus = 'none' | 'resolved' | 'conflict' | 'pending_review';

export interface ConflictRecord {
  id: string;
  localVersion: {
    data: any;
    timestamp: number;
    version: number;
  };
  serverVersion?: {
    data: any;
    timestamp: number;
    version: number;
  };
  status: ConflictStatus;
  policy: ConflictPolicy;
  resolvedAt?: number;
  resolvedData?: any;
}

export interface ConflictResolutionResult {
  resolved: ConflictRecord;
  action: 'used_local' | 'used_server' | 'merged' | 'pending_review';
}

export interface ServerVersion {
  recordId: string;
  timestamp: number;
  version: number;
  data: any;
}

// ─── Event Listeners ─────────────────────────────────────────────────────────

type ConflictCallback = (conflict: ConflictRecord) => void;
const conflictListeners = new Set<ConflictCallback>();

// ─── Conflict Resolver ────────────────────────────────────────────────────────

class ConflictResolutionService {
  private conflicts: Map<string, ConflictRecord> = new Map();
  private serverVersions: Map<string, ServerVersion> = new Map();
  private defaultPolicy: ConflictPolicy = 'last_write_wins';

  /**
   * Set default conflict resolution policy
   */
  setDefaultPolicy(policy: ConflictPolicy): void {
    this.defaultPolicy = policy;
    console.log(`[ConflictResolver] Default policy set to: ${policy}`);
  }

  /**
   * Record a server version for a record (call after successful sync)
   */
  recordServerVersion(recordId: string, serverVersion: ServerVersion): void {
    this.serverVersions.set(recordId, serverVersion);
    console.log(`[ConflictResolver] Recorded server version for ${recordId}: v${serverVersion.version}`);
  }

  /**
   * Check if there's a conflict for a record
   */
  hasConflict(recordId: string): boolean {
    const conflict = this.conflicts.get(recordId);
    return conflict?.status === 'conflict';
  }

  /**
   * Get conflict for a record
   */
  getConflict(recordId: string): ConflictRecord | undefined {
    return this.conflicts.get(recordId);
  }

  /**
   * Get all pending conflicts
   */
  getPendingConflicts(): ConflictRecord[] {
    return Array.from(this.conflicts.values()).filter(c => c.status === 'conflict');
  }

  /**
   * Resolve conflicts for a batch of records before sync
   */
  async resolveForSync(
    localRecords: Array<{
      id: string;
      data: any;
      timestamp: number;
      version: number;
    }>
  ): Promise<ConflictResolutionResult[]> {
    const results: ConflictResolutionResult[] = [];

    for (const local of localRecords) {
      const result = await this.resolveSingle(local);
      results.push(result);
    }

    console.log(`[ConflictResolver] Resolved ${results.length} records for sync`);
    return results;
  }

  /**
   * Resolve a single record conflict
   */
  async resolveSingle(local: {
    id: string;
    data: any;
    timestamp: number;
    version: number;
  }): Promise<ConflictResolutionResult> {
    const server = this.serverVersions.get(local.id);

    // No server version → use local (first time sync)
    if (!server) {
      console.log(`[ConflictResolver] No server version for ${local.id}, using local`);
      return {
        resolved: {
          id: local.id,
          localVersion: { data: local.data, timestamp: local.timestamp, version: local.version },
          status: 'resolved',
          policy: this.defaultPolicy,
          resolvedAt: Date.now(),
          resolvedData: local.data,
        },
        action: 'used_local',
      };
    }

    // Check if conflict exists
    const isConflict = this._isConflict(local, server);

    if (!isConflict) {
      // No conflict, use the newer version (LWW)
      const winner = local.timestamp >= server.timestamp ? local : server;
      const action = winner === local ? 'used_local' : 'used_server';

      console.log(`[ConflictResolver] No conflict for ${local.id}, using ${action}`);

      return {
        resolved: {
          id: local.id,
          localVersion: { data: local.data, timestamp: local.timestamp, version: local.version },
          serverVersion: { data: server.data, timestamp: server.timestamp, version: server.version },
          status: 'resolved',
          policy: this.defaultPolicy,
          resolvedAt: Date.now(),
          resolvedData: winner.data,
        },
        action,
      };
    }

    // Conflict detected!
    console.log(`[ConflictResolver] CONFLICT detected for ${local.id}`);

    const conflictRecord: ConflictRecord = {
      id: local.id,
      localVersion: { data: local.data, timestamp: local.timestamp, version: local.version },
      serverVersion: { data: server.data, timestamp: server.timestamp, version: server.version },
      status: 'conflict',
      policy: this.defaultPolicy,
    };

    this.conflicts.set(local.id, conflictRecord);

    // Notify listeners
    conflictListeners.forEach(cb => cb(conflictRecord));

    // Auto-resolve based on policy
    return this._autoResolve(conflictRecord);
  }

  /**
   * Manually resolve a conflict
   */
  async resolveManually(
    recordId: string,
    resolution: 'local' | 'server' | 'merged',
    mergedData?: any
  ): Promise<ConflictResolutionResult | null> {
    const conflict = this.conflicts.get(recordId);
    if (!conflict || conflict.status !== 'conflict') {
      console.warn(`[ConflictResolver] No conflict found for ${recordId}`);
      return null;
    }

    let resolvedData: any;
    let action: ConflictResolutionResult['action'];

    switch (resolution) {
      case 'local':
        resolvedData = conflict.localVersion.data;
        action = 'used_local';
        break;
      case 'server':
        resolvedData = conflict.serverVersion!.data;
        action = 'used_server';
        break;
      case 'merged':
        resolvedData = mergedData ?? this._mergeData(conflict);
        action = 'merged';
        break;
    }

    conflict.status = 'resolved';
    conflict.resolvedAt = Date.now();
    conflict.resolvedData = resolvedData;

    // Update server version to prevent future conflicts
    this.serverVersions.set(recordId, {
      recordId,
      timestamp: Date.now(),
      version: Math.max(conflict.localVersion.version, conflict.serverVersion!.version) + 1,
      data: resolvedData,
    });

    console.log(`[ConflictResolver] Manually resolved conflict for ${recordId}: ${action}`);

    return { resolved: conflict, action };
  }

  /**
   * Check if two versions are in conflict
   */
  private _isConflict(
    local: { timestamp: number; version: number },
    server: ServerVersion
  ): boolean {
    // Conflict if:
    // 1. Server has newer version (version number increased)
    // 2. AND server timestamp is different from local timestamp
    // 3. AND local has changes since last sync
    return (
      server.version > local.version &&
      server.timestamp !== local.timestamp &&
      local.version > 0
    );
  }

  /**
   * Auto-resolve conflict based on policy
   */
  private async _autoResolve(conflict: ConflictRecord): Promise<ConflictResolutionResult> {
    let action: ConflictResolutionResult['action'];
    let resolvedData: any;

    switch (this.defaultPolicy) {
      case 'last_write_wins':
        // Compare timestamps
        if (conflict.localVersion.timestamp >= conflict.serverVersion!.timestamp) {
          resolvedData = conflict.localVersion.data;
          action = 'used_local';
        } else {
          resolvedData = conflict.serverVersion!.data;
          action = 'used_server';
        }
        break;

      case 'server_wins':
        resolvedData = conflict.serverVersion!.data;
        action = 'used_server';
        break;

      case 'client_wins':
        resolvedData = conflict.localVersion.data;
        action = 'used_local';
        break;

      case 'manual':
      default:
        // Keep as conflict for manual resolution
        return {
          resolved: conflict,
          action: 'pending_review',
        };
    }

    conflict.status = 'resolved';
    conflict.resolvedAt = Date.now();
    conflict.resolvedData = resolvedData;

    // Update server version
    this.serverVersions.set(conflict.id, {
      recordId: conflict.id,
      timestamp: Date.now(),
      version: Math.max(conflict.localVersion.version, conflict.serverVersion!.version) + 1,
      data: resolvedData,
    });

    console.log(`[ConflictResolver] Auto-resolved conflict for ${conflict.id}: ${action}`);

    return { resolved: conflict, action };
  }

  /**
   * Merge data from both versions (simple field-level merge)
   */
  private _mergeData(conflict: ConflictRecord): any {
    const local = conflict.localVersion.data;
    const server = conflict.serverVersion!.data;

    // Deep merge - server wins for conflicts
    return { ...server, ...local };
  }

  /**
   * Clear old resolved conflicts
   */
  clearResolved(olderThanMs: number = 24 * 60 * 60 * 1000): number {
    const cutoff = Date.now() - olderThanMs;
    let cleared = 0;

    for (const [id, conflict] of this.conflicts) {
      if (conflict.status === 'resolved' && conflict.resolvedAt && conflict.resolvedAt < cutoff) {
        this.conflicts.delete(id);
        cleared++;
      }
    }

    console.log(`[ConflictResolver] Cleared ${cleared} old resolved conflicts`);
    return cleared;
  }

  /**
   * Get statistics
   */
  getStats(): {
    totalConflicts: number;
    pendingConflicts: number;
    resolvedConflicts: number;
    serverVersionsTracked: number;
  } {
    const conflicts = Array.from(this.conflicts.values());
    return {
      totalConflicts: conflicts.length,
      pendingConflicts: conflicts.filter(c => c.status === 'conflict').length,
      resolvedConflicts: conflicts.filter(c => c.status === 'resolved').length,
      serverVersionsTracked: this.serverVersions.size,
    };
  }
}

// ─── Export Singleton ─────────────────────────────────────────────────────────

export const conflictResolver = new ConflictResolutionService();

export default conflictResolver;

// ─── Event Subscriptions ─────────────────────────────────────────────────────

/**
 * Subscribe to conflict events
 */
export function onConflictDetected(callback: ConflictCallback): () => void {
  conflictListeners.add(callback);
  return () => conflictListeners.delete(callback);
}
