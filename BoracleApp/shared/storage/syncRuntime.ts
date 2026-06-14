/**
 * syncRuntime.ts
 * Sync runtime: SharedPayloadStore + SyncManager
 *
 * Flow:
 * 1. store.getUnsyncedHealthObservations() — lấy observations từ SQLite (dùng SqlitePayloadStore để đảm bảo consistency)
 * 2. getUnsyncedRawPackets() — lấy raw BLE packets (liên kết qua raw_ref)
 * 3. Join observations + raw packets trong JS
 * 4. Phân nhóm theo nguồn (BLE vs HEALTH_KIT) dựa trên deviceId prefix
 * 5. mapBleBatchToUnifiedIngestPayloadV1() hoặc mapHealthKitBatchToUnifiedIngestPayloadV1()
 * 6. POST lên /processing/ingest/v1 qua apiClient
 * 7. store.markHealthObservationsSynced() + markRawPacketsSynced()
 */

import { Platform } from 'react-native';
import { getBleModule, getBoracleDBModule } from '@/services/NativeModuleBridge';
import { sqlitePayloadStore, SqlitePayloadStore } from './SqlitePayloadStore';
import { mapBleBatchToUnifiedIngestPayloadV1 } from '../ingest/bleIngestMapper';
import { mapHealthKitBatchToUnifiedIngestPayloadV1 } from '../ingest/healthKitIngestMapper';
import type { BoraclePayload } from '@/domains/ble/adapters/GattRegistry';
import { apiCall } from '@/services/apiClient';

const SYNC_ENDPOINT = '/processing/ingest/v1';
const MAX_BATCH_SIZE = 500;

function getNativeModule(): any | undefined {
  if (Platform.OS === 'android') {
    return getBleModule();
  }
  return getBoracleDBModule();
}

function resolveDeviceIdPrefix(deviceId: string): 'BLE' | 'HEALTH_KIT' | 'HEALTH_CONNECT' | 'MANUAL' {
  const id = deviceId?.toLowerCase() ?? '';
  if (id.startsWith('healthkit:')) return 'HEALTH_KIT';
  if (id.startsWith('healthconnect:') || id.startsWith('hc:') || id.startsWith('virtual_')) return 'HEALTH_CONNECT';
  if (id.startsWith('manual:')) return 'MANUAL';
  return 'BLE';
}

async function fetchUnsyncedRawPackets(limit: number): Promise<any[]> {
  const mod = getNativeModule();
  if (!mod?.getUnsyncedRawPackets) return [];
  try {
    const result = await mod.getUnsyncedRawPackets(limit);
    return result ?? [];
  } catch (e) {
    console.warn('[SyncManager] fetchUnsyncedRawPackets failed:', e);
    return [];
  }
}

async function markRawPacketsSynced(rawPacketIds: string[]): Promise<void> {
  if (rawPacketIds.length === 0) return;
  const mod = getNativeModule();
  if (!mod?.markRawPacketsSynced) return;
  try {
    if (Platform.OS === 'android' && mod.markRawPacketsSynced) {
      await mod.markRawPacketsSynced(JSON.stringify(rawPacketIds));
    } else if (Platform.OS === 'ios' && mod.markRawPacketsSynced) {
      await mod.markRawPacketsSynced(rawPacketIds);
    }
  } catch (e) {
    console.warn('[SyncManager] markRawPacketsSynced failed:', e);
  }
}

export class SyncManagerImpl {
  private _isSyncing = false;

  constructor(
    private _store: SqlitePayloadStore,
    private _options?: { endpoint?: string }
  ) {}

  async start() {
    console.log('[SyncManager] Started');
  }

  async stop() {
    console.log('[SyncManager] Stoped');
  }

  /**
   * Flushes unsynced observations from SQLite → API.
   * Uses SqlitePayloadStore for both fetch and mark-synced to guarantee
   * consistency with the insert path (HealthKit/BLE hooks → store).
   */
  async flushOnce(options?: { force?: boolean; retryCount?: number }): Promise<boolean> {
    if (this._isSyncing) {
      console.info('[SyncManager] flushOnce already in progress, skipping');
      return false;
    }
    this._isSyncing = true;

    const observationIds: string[] = [];
    const rawPacketIds: string[] = [];

    try {
      // FIX #4: Use SqlitePayloadStore instead of raw native module call
      // This guarantees the same query is used as the insert path.
      const observations = await this._store.getUnsyncedHealthObservations(MAX_BATCH_SIZE);
      const rawPackets = await fetchUnsyncedRawPackets(MAX_BATCH_SIZE);

      if (observations.length === 0) {
        return true;
      }

      const rawPacketsById = new Map<string, { payload: string; encoding: string }>();
      for (const pkt of rawPackets) {
        rawPacketsById.set(pkt.rawPacketId, {
          payload: pkt.payload ?? '',
          encoding: pkt.encoding ?? 'base64',
        });
      }

      const enriched: Array<BoraclePayload & { db_id?: number }> = observations.map((obs: any) => {
        const rawPacket = rawPacketsById.get(obs.rawRef ?? '');
        return {
          device_id: obs.deviceId ?? '',
          device_name: obs.deviceName ?? obs.deviceId ?? 'Unknown',
          metric_type: obs.metricKey ?? obs.metricType ?? 'UNKNOWN',
          payload: {
            value: parseFloat(obs.value),
            secondary_values: obs.secondaryValues ?? {},
          },
          unit: obs.unit ?? 'bpm',
          timestamp: obs.timestamp ?? obs.capturedAt,
          db_id: obs.dbId ?? obs.observationId,
          raw_base64: rawPacket?.encoding === 'base64' ? rawPacket.payload : undefined,
        } as BoraclePayload & { db_id?: number };
      });

      const groups = new Map<string, typeof enriched>();
      for (const item of enriched) {
        const source = resolveDeviceIdPrefix(item.device_id);
        if (!groups.has(source)) {
          groups.set(source, []);
        }
        groups.get(source)!.push(item);
      }

      const syncOptions = {
        syncMode: 'BATCH' as const,
        networkType: 'unknown',
        retryCount: options?.retryCount ?? 0,
      };

      for (const [source, batch] of groups) {
        try {
          if (source === 'HEALTH_KIT') {
            const mapped = await mapHealthKitBatchToUnifiedIngestPayloadV1(batch, syncOptions);
            const uploaded = await uploadIngestEnvelope(mapped.envelope);
            if (uploaded) {
              collectUploadedIds(mapped.envelope, observationIds, rawPacketIds);
            }
          } else if (source === 'BLE') {
            const mapped = await mapBleBatchToUnifiedIngestPayloadV1(batch, syncOptions);
            const uploaded = await uploadIngestEnvelope(mapped.envelope);
            if (uploaded) {
              collectUploadedIds(mapped.envelope, observationIds, rawPacketIds);
            }
          } else {
            const mapped = await mapBleBatchToUnifiedIngestPayloadV1(batch, syncOptions);
            const uploaded = await uploadIngestEnvelope(mapped.envelope);
            if (uploaded) {
              collectUploadedIds(mapped.envelope, observationIds, rawPacketIds);
            }
          }
        } catch (e) {
          console.warn(`[SyncManager] Sync batch [${source}] failed:`, e);
        }
      }

      // FIX #4: Use SqlitePayloadStore instead of raw native module call
      if (observationIds.length > 0) {
        await this._store.markHealthObservationsSynced(observationIds);
      }
      await markRawPacketsSynced(rawPacketIds);

      return true;
    } catch (e) {
      console.error('[SyncManager] flushOnce failed:', e);
      return false;
    } finally {
      this._isSyncing = false;
    }
  }

  async getStatus() {
    const count = await this._store.getUnsyncedCount();
    return { isRunning: this._isSyncing, pendingCount: count };
  }
}

function collectUploadedIds(
  envelope: any,
  outObservationIds: string[],
  outRawPacketIds: string[]
): void {
  outObservationIds.push(
    ...(envelope.observations ?? []).map((obs: any) => obs.observationId).filter(Boolean)
  );

  const packets = envelope.rawPayload?.payload?.packets ?? [];
  for (const pkt of packets) {
    if (pkt.rawRef) outRawPacketIds.push(pkt.rawRef);
  }
}

async function uploadIngestEnvelope(envelope: any): Promise<boolean> {
  const response = await apiCall<{
    success?: boolean;
    status?: 'ACCEPTED' | 'PARTIAL' | 'REJECTED' | string;
    envelopeId?: string;
    ingestId?: string;
    acceptedCount?: number;
    rejectedCount?: number;
    errors?: unknown[];
  }>(
    SYNC_ENDPOINT,
    {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': envelope.idempotencyKey,
      },
      body: JSON.stringify(envelope),
    }
  );

  const accepted =
    response?.success === true ||
    response?.status === 'ACCEPTED' ||
    response?.status === 'PARTIAL';

  if (!accepted) {
    throw new Error(`Backend rejected envelope: ${JSON.stringify(response)}`);
  }

  console.log(
    `[SyncManager] Uploaded envelope ${envelope.envelopeId} status=${response.status ?? 'OK'} accepted=${response.acceptedCount ?? 'n/a'}`
  );
  return true;
}

export async function uploadHealthKitPayloadsDirect(
  payloads: BoraclePayload[],
  options?: { retryCount?: number; networkType?: string }
): Promise<boolean> {
  if (payloads.length === 0) return true;

  const mapped = await mapHealthKitBatchToUnifiedIngestPayloadV1(
    payloads,
    {
      syncMode: 'BATCH',
      networkType: options?.networkType ?? 'unknown',
      retryCount: options?.retryCount ?? 0,
    }
  );

  return uploadIngestEnvelope(mapped.envelope);
}

let sharedStore: SqlitePayloadStore | null = null;
let sharedSyncManager: SyncManagerImpl | null = null;

export function getSharedPayloadStore(): SqlitePayloadStore {
  if (!sharedStore) {
    sharedStore = sqlitePayloadStore as unknown as SqlitePayloadStore;
  }
  return sharedStore;
}

export async function getSharedSyncManagerAsync(): Promise<SyncManagerImpl> {
  if (!sharedSyncManager) {
    sharedSyncManager = new SyncManagerImpl(getSharedPayloadStore(), {
      endpoint: SYNC_ENDPOINT,
    });
  }
  return sharedSyncManager;
}

export function resetSyncRuntime() {
  sharedSyncManager = null;
}
