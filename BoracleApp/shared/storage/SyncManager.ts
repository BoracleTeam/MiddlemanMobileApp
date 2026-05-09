import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { apiCall } from '@/services/apiClient';
import { mapBleBatchToUnifiedIngestPayloadV1 } from '@/shared/ingest/bleIngestMapper';
import { mapHealthKitBatchToUnifiedIngestPayloadV1 } from '@/shared/ingest/healthKitIngestMapper';
import { mapHCBatchToUnifiedIngestPayloadV1 } from '@/shared/ingest/hcIngestMapper';
import { getAuthCredentials } from '@/services/tokenManager';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { Platform } from 'react-native';
import { updateNativeSyncCache } from '@/domains/ble/core/BleServiceBridge';
import { getDownsamplingScheduler } from '@/shared/storage/DownsamplingScheduler';

type SyncManagerOptions = {
  endpoint: string;
  store: SqlitePayloadStore;
  batchSize?: number;
  intervalMs?: number;
  initialBackoffMs?: number;
  maxBackoffMs?: number;
  maxRejectRetryCount?: number;
};

type IngestErrorItem = {
  code?: string;
  message?: string;
  observationId?: string;
};

type IngestResponse = {
  status?: string;
  acceptedCount?: number;
  rejectedCount?: number;
  errors?: IngestErrorItem[];
};

export class SyncManager {
  private static globalInFlightFlush: Promise<boolean> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private networkStateSub: (() => void) | null = null;
  private webOnlineListener: (() => void) | null = null;
  private lastKnownOnline: boolean | null = null;
  private inFlightFlush: Promise<boolean> | null = null;
  private backoffStateHydrated = false;
  private consecutiveFailures = 0;
  private nextAllowedSyncAt = 0;
  private currentUserId: string | null = null;
  private readonly endpoint: string;
  private readonly store: SqlitePayloadStore;
  private readonly batchSize: number;
  private readonly intervalMs: number;
  private readonly initialBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly maxRejectRetryCount: number;

  constructor(options: SyncManagerOptions) {
    this.endpoint = options.endpoint || '/processing/ingest/v1';
    this.store = options.store;
    this.batchSize = options.batchSize ?? 100;
    this.intervalMs = options.intervalMs ?? 60000;
    this.initialBackoffMs = options.initialBackoffMs ?? 5000;
    this.maxBackoffMs = options.maxBackoffMs ?? 5 * 60 * 1000;
    this.maxRejectRetryCount = options.maxRejectRetryCount ?? 5;
  }

  /**
   * Set the current user ID for sync operations.
   * When set, only data belonging to this user (or anonymous data) will be synced.
   */
  setCurrentUserId(userId: string | null): void {
    this.currentUserId = userId;
    console.info('[SyncManager] Current userId set to:', userId ?? 'anonymous');
  }

  getCurrentUserId(): string | null {
    return this.currentUserId;
  }

  start() {
    if (this.timer) return;
    this.subscribeNetworkChanges();
    this.timer = setInterval(() => {
      void this.flushOnce();
    }, this.intervalMs);
  }

  stop() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    // v12 addEventListener returns unsubscribe function directly
    if (typeof this.networkStateSub === 'function') {
      this.networkStateSub();
    }
    this.networkStateSub = null;
    if (this.webOnlineListener && typeof window !== 'undefined') {
      window.removeEventListener('online', this.webOnlineListener);
    }
    this.webOnlineListener = null;
    this.lastKnownOnline = null;
  }

  async flushOnce(options?: { ignoreBackoff?: boolean; userId?: string | null }): Promise<boolean> {
    if (this.inFlightFlush) return this.inFlightFlush;
    if (SyncManager.globalInFlightFlush) return SyncManager.globalInFlightFlush;

    const operation = this.flushInternal(options);
    this.inFlightFlush = operation;
    SyncManager.globalInFlightFlush = operation;
    try {
      return await operation;
    } finally {
      if (this.inFlightFlush === operation) this.inFlightFlush = null;
      if (SyncManager.globalInFlightFlush === operation) SyncManager.globalInFlightFlush = null;
    }
  }

  /**
   * Trigger sync for a specific user, including their existing unsynced data.
   * Called after login to sync any pending data that belonged to this user.
   *
   * @param userId - The user ID to sync data for
   * @returns Promise resolving to true if any data was synced
   */
  async syncForUser(userId: string): Promise<boolean> {
    console.info(`[SyncManager] Starting sync for user: ${userId}`);

    // First, assign any anonymous unsynced data to this user
    const updatedCount = await this.store.assignUserIdToUnsyncedData(userId);
    if (updatedCount > 0) {
      console.info(`[SyncManager] Assigned ${updatedCount} anonymous records to user ${userId}`);
    }

    // Then trigger a sync flush
    const synced = await this.flushOnce({
      ignoreBackoff: true,
      userId,
    });

    console.info(`[SyncManager] Sync for user ${userId} completed: ${synced}`);
    return synced;
  }

  /**
   * Check if there is unsynced data for the given user (including anonymous data).
   */
  async hasUnsyncedDataForUser(userId: string): Promise<boolean> {
    return this.store.hasUnsyncedDataForUser(userId);
  }

  private async flushInternal(options?: { ignoreBackoff?: boolean; userId?: string | null }): Promise<boolean> {
    await this.hydrateBackoffStateIfNeeded();

    const bypassBackoff = Boolean(options?.ignoreBackoff);
    if (!bypassBackoff && Date.now() < this.nextAllowedSyncAt) {
      this.logSyncEvent('BACKOFF_ACTIVE', { waitMs: this.nextAllowedSyncAt - Date.now(), consecutiveFailures: this.consecutiveFailures });
      return false;
    }

    const network = await this.getNetworkContext();
    if (!network.online) {
      await this.markFailure('OFFLINE', { networkType: network.networkType });
      return false;
    }

    // Determine which user ID to use for sync
    const syncUserId = options?.userId ?? this.currentUserId;

    // First: update native cache so background service has data to work with
    await this.updateNativeSyncCache();

    const batch = await this.store.drainForSync(this.batchSize, syncUserId ?? undefined);
    if (batch.length === 0) {
      this.logSyncEvent('NO_DATA', { batchSize: 0, userId: syncUserId ?? 'current' });
      return true;
    }

    // Update native cache with remaining data (after draining for this sync)
    await this.updateNativeSyncCache();

    const bleBatch = batch.filter(item =>
      !item.device_id.startsWith('healthkit:') &&
      !item.device_id.startsWith('healthconnect:') &&
      item.device_id !== 'MANUAL_ENTRY'
    );
    const hkBatch = batch.filter(item => item.device_id.startsWith('healthkit:'));
    const hcBatch = batch.filter(item => item.device_id.startsWith('healthconnect:'));
    const manualBatch = batch.filter(item => item.device_id === 'MANUAL_ENTRY');

    const groups = [];
    if (bleBatch.length > 0) groups.push({ source: 'BLE', data: bleBatch });
    if (hkBatch.length > 0) groups.push({ source: 'HEALTH_KIT', data: hkBatch });
    if (hcBatch.length > 0) groups.push({ source: 'HEALTH_CONNECT', data: hcBatch });
    if (manualBatch.length > 0) groups.push({ source: 'MANUAL', data: manualBatch });

    let anySuccess = false;

    for (const group of groups) {
      const dbIds = group.data.map((it) => it.db_id).filter((v): v is number => typeof v === 'number');

      try {
        if (group.source === 'HEALTH_KIT' || group.source === 'HEALTH_CONNECT') {
          // For HealthKit/HealthConnect, we need to get userId from credentials
          // (the userId in the payload is what was used during data collection)
          const credentials = await getAuthCredentials();
          const userId = credentials?.userId?.trim();
          if (!userId) {
            await this.store.markSyncedAndDelete(dbIds);
            this.logSyncEvent('SKIP_UNAUTHENTICATED', {
              source: group.source,
              droppedCount: dbIds.length,
            });
            continue;
          }

          // Process with userId from credentials
          const syncOptions = {
            syncMode: this.consecutiveFailures > 0 ? ('RETRY' as const) : ('BATCH' as const),
            networkType: network.networkType,
            retryCount: this.consecutiveFailures,
          };

          let mapped;
          try {
            mapped = group.source === 'HEALTH_CONNECT'
              ? await mapHCBatchToUnifiedIngestPayloadV1(group.data, syncOptions)
              : await mapHealthKitBatchToUnifiedIngestPayloadV1(group.data, syncOptions);
          } catch (mapperError) {
            const errorMessage = mapperError instanceof Error ? mapperError.message : String(mapperError);
            if (group.source === 'HEALTH_CONNECT' && errorMessage.includes('too old')) {
              await this.store.markSyncedAndDelete(dbIds);
              this.logSyncEvent('SKIP_OLD_HC_DATA', { source: group.source, droppedCount: dbIds.length });
              continue;
            }
            throw mapperError;
          }

          const response = await apiCall<IngestResponse>(this.endpoint, {
            method: 'POST',
            body: JSON.stringify(mapped),
          });

          if (response?.status === 'ACCEPTED' || response?.status === 'PARTIAL') {
            await this.store.markSyncedAndDelete(dbIds);
            anySuccess = true;
          } else {
            const result = await this.store.markRejectedAndMaybeQuarantine(dbIds, {
              errorCode: response?.errors?.[0]?.code,
              errorMessage: response?.errors?.[0]?.message,
              quarantineReason: response?.errors?.[0]?.code ?? 'unknown',
              maxRetryCount: this.maxRejectRetryCount,
            });
            if (result.quarantinedCount > 0) {
              await this.markSuccess('QUARANTINED', { count: result.quarantinedCount });
            }
          }
          continue;
        }

        if (group.source === 'MANUAL') {
          const locale = Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
          const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
          const platform = resolvePlatform();

          for (const item of group.data) {
            const itemDbId = typeof item.db_id === 'number' ? item.db_id : null;
            try {
              if (item.timestamp > Date.now() + 10 * 60 * 1000) {
                this.logSyncEvent('MANUAL_SYNC_SKIPPED_FUTURE', {
                  metric: item.metric_type,
                  capturedAt: formatLocalOffsetIso(item.timestamp),
                });
                continue;
              }

              const envelopeId = `manual-${item.timestamp}-${Math.random().toString(36).slice(2, 8)}`;
              const capturedAt = formatLocalOffsetIso(item.timestamp);
              const sentAt = formatLocalOffsetIso(Date.now());
              const idemKey = item.idempotency_key ?? `manual:${item.metric_type}:${item.timestamp}`;

              const observations = [{
                observationId: item.idempotency_key ?? `obs-${item.timestamp}`,
                metricKey: item.metric_type,
                valueType: 'NUMBER',
                value: typeof item.payload?.value === 'number' ? item.payload.value : 0,
                unit: mapManualUnit(item.unit),
                source: 'MANUAL',
                valueSource: 'MANUAL_ENTRY',
                measurementMethod: 'MANUAL_INPUT',
                dataQuality: 'HIGH',
                confidenceScore: 1.0,
                capturedAt,
                secondaryValues: item.payload?.secondary_values ?? {},
              }];

              const envelope = {
                schemaVersion: 1,
                envelopeId,
                idempotencyKey: idemKey,
                source: 'MANUAL',
                sourceVersion: '1.0',
                userId: syncUserId,
                device: {
                  deviceId: 'MANUAL_ENTRY',
                  deviceType: 'PHONE',
                  osName: platform,
                  deviceName: 'Manual Entry',
                  manufacturer: 'USER',
                  model: 'USER',
                },
                syncContext: {
                  appVersion: '1.0',
                  platform,
                  syncMode: this.consecutiveFailures > 0 ? 'RETRY' : 'BATCH',
                  timezone,
                  locale,
                  syncedAt: sentAt,
                  networkType: network.networkType,
                  retryCount: this.consecutiveFailures,
                },
                observations,
                capturedAt,
                sentAt,
              };

              console.info('[SyncManager] MANUAL_SYNC_PAYLOAD', {
                metric: item.metric_type,
                timestampMs: item.timestamp,
                capturedAt,
                sentAt,
                idempotencyKey: idemKey,
              });

              const response = await apiCall<IngestResponse>(this.endpoint, {
                method: 'POST',
                headers: { 'X-Idempotency-Key': idemKey },
                body: JSON.stringify(envelope),
              });

              if (response?.status === 'ACCEPTED' || response?.status === 'PARTIAL') {
                if (itemDbId != null) {
                  await this.store.markSyncedAndDelete([itemDbId]);
                }
                await this.markSuccess('MANUAL_SYNC_SUCCESS', { count: 1 });
                anySuccess = true;
                continue;
              }
              await this.markFailure('MANUAL_SYNC_FAILED', { source: 'MANUAL', metric: item.metric_type });
            } catch (e) {
              console.error('[SyncManager] MANUAL sync failed:', e);
              await this.markFailure('MANUAL_SYNC_FAILED', { source: 'MANUAL', metric: item.metric_type });
            }
          }
          continue;
        }

        const syncOptions = {
          syncMode: this.consecutiveFailures > 0 ? ('RETRY' as const) : ('BATCH' as const),
          networkType: network.networkType,
          retryCount: this.consecutiveFailures,
        };

        let mapped;
        try {
          mapped = group.source === 'BLE'
            ? await mapBleBatchToUnifiedIngestPayloadV1(group.data, syncOptions)
            : group.source === 'HEALTH_CONNECT'
              ? await mapHCBatchToUnifiedIngestPayloadV1(group.data, syncOptions)
              : await mapHealthKitBatchToUnifiedIngestPayloadV1(group.data, syncOptions);
        } catch (mapperError) {
          const errorMessage = mapperError instanceof Error ? mapperError.message : String(mapperError);

          // If HC data is too old, mark as synced and skip
          if (group.source === 'HEALTH_CONNECT' && errorMessage.includes('too old')) {
            await this.store.markSyncedAndDelete(dbIds);
            this.logSyncEvent('SKIP_OLD_HC_DATA', { source: group.source, droppedCount: dbIds.length });
            anySuccess = true;
            continue;
          }

          throw mapperError;
        }

        // Log raw batch data before mapping
        const nowMs = Date.now();
        console.info(`[SyncManager] Raw batch data (${group.source}):`, {
          count: group.data.length,
          nowMs,
          nowIso: new Date(nowMs).toISOString(),
          firstItem: group.data[0] ? {
            device_id: group.data[0].device_id,
            metric_type: group.data[0].metric_type,
            timestamp: group.data[0].timestamp,
            timestampDiffFromNow: nowMs - group.data[0].timestamp,
            isoTimestamp: new Date(group.data[0].timestamp).toISOString(),
            localTime: new Date(group.data[0].timestamp).toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }),
          } : null,
          lastItem: group.data[group.data.length - 1] ? {
            device_id: group.data[group.data.length - 1].device_id,
            metric_type: group.data[group.data.length - 1].metric_type,
            timestamp: group.data[group.data.length - 1].timestamp,
            timestampDiffFromNow: nowMs - group.data[group.data.length - 1].timestamp,
            isoTimestamp: new Date(group.data[group.data.length - 1].timestamp).toISOString(),
            localTime: new Date(group.data[group.data.length - 1].timestamp).toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }),
          } : null,
        });

        console.info(`[SyncManager] POSTing to ${this.endpoint}`, {
          source: group.source,
          envelopeId: mapped.envelope.envelopeId,
          observations: mapped.envelope.observations.length,
          sentAt: mapped.envelope.sentAt,
          envelopeCapturedAt: mapped.envelope.capturedAt,
          firstObsCapturedAt: mapped.envelope.observations[0]?.capturedAt,
          lastObsCapturedAt: mapped.envelope.observations[mapped.envelope.observations.length - 1]?.capturedAt,
          timeDiffMs: mapped.envelope.observations[0]?.capturedAt
            ? new Date(mapped.envelope.sentAt).getTime() - new Date(mapped.envelope.observations[0].capturedAt).getTime()
            : null,
        });

        const payloadJson = JSON.stringify(mapped.envelope);
        console.info(`[SyncManager] Full payload (${payloadJson.length} chars):`, payloadJson.slice(0, 2000));

        let response: IngestResponse;
        try {
          response = await apiCall<IngestResponse>(this.endpoint, {
            method: 'POST',
            headers: { 'X-Idempotency-Key': mapped.envelope.idempotencyKey },
            body: payloadJson,
          });
        } catch (e) {
          // Enhanced error logging for 422 validation errors
          const errorMessage = e instanceof Error ? e.message : String(e);
          console.error('[SyncManager] API call failed:', {
            source: group.source,
            endpoint: this.endpoint,
            error: errorMessage,
            envelopeId: mapped.envelope.envelopeId,
            observationsCount: mapped.envelope.observations.length,
            firstObservation: mapped.envelope.observations[0],
          });
          throw e;
        }

        if (response.status === 'ACCEPTED') {
          await this.store.markSyncedAndDelete(dbIds);
          await this.markSuccess('ACCEPTED', { batchSize: dbIds.length, deletedCount: dbIds.length, networkType: network.networkType, source: group.source });
          anySuccess = true;
          // Trigger downsampling after successful sync
          void getDownsamplingScheduler().triggerNow('post-sync');
          continue;
        }

        if (response.status === 'PARTIAL') {
          const rejectedObservationIds = new Set(
            (response.errors ?? []).map((e) => e.observationId).filter((id): id is string => typeof id === 'string' && id.length > 0)
          );

          if (rejectedObservationIds.size === 0) {
            if (response.acceptedCount === dbIds.length) {
              await this.store.markSyncedAndDelete(dbIds);
              await this.markSuccess('PARTIAL_ALL_ACCEPTED', { batchSize: dbIds.length, source: group.source });
              anySuccess = true;
              continue;
            }
            const quarantineResult = await this.store.markRejectedAndMaybeQuarantine(dbIds, {
              quarantineReason: 'PARTIAL_WITHOUT_OBSERVATION_IDS',
              maxRetryCount: this.maxRejectRetryCount,
              errorCode: response.errors?.[0]?.code,
            });
            await this.markFailure('PARTIAL_NO_OBSERVATION_IDS', { source: group.source, retriedCount: quarantineResult.retriedCount, quarantinedCount: quarantineResult.quarantinedCount });
            continue;
          }

          const acceptedDbIds = mapped.envelope.observations
            .filter(obs => !rejectedObservationIds.has(obs.observationId))
            .map(obs => mapped.observationDbIdByObservationId[obs.observationId])
            .filter((id): id is number => typeof id === 'number');
            
          const rejectedDbIds = mapped.envelope.observations
            .filter(obs => rejectedObservationIds.has(obs.observationId))
            .map(obs => mapped.observationDbIdByObservationId[obs.observationId])
            .filter((id): id is number => typeof id === 'number');

          if (acceptedDbIds.length > 0) await this.store.markSyncedAndDelete(Array.from(new Set(acceptedDbIds)));

          if (rejectedDbIds.length > 0) {
            await this.store.markRejectedAndMaybeQuarantine(Array.from(new Set(rejectedDbIds)), {
              quarantineReason: 'PARTIAL_REJECTED',
              maxRetryCount: this.maxRejectRetryCount,
              errorCode: response.errors?.[0]?.code,
            });
          }
          // Trigger downsampling after partial success
          void getDownsamplingScheduler().triggerNow('post-sync');
          anySuccess = true;
          continue;
        }

        if (response.status === 'REJECTED') {
          await this.store.markRejectedAndMaybeQuarantine(dbIds, {
            quarantineReason: 'REJECTED_BY_BACKEND',
            maxRetryCount: this.maxRejectRetryCount,
            errorCode: response.errors?.[0]?.code,
          });
          await this.markFailure('REJECTED', { source: group.source });
          continue;
        }

        await this.markFailure('UNEXPECTED_STATUS', { source: group.source, status: response.status ?? 'UNKNOWN' });
      } catch (e) {
        console.error('[SyncManager] flush group failed:', e, {
          source: group.source,
          batchSize: dbIds.length,
          networkType: network.networkType,
          endpoint: this.endpoint,
          errorMessage: e instanceof Error ? e.message : String(e),
        });
        const failureEvent = this.isLikelyNetworkError(e) ? 'NETWORK_FAILED' : 'REQUEST_FAILED';
        await this.markFailure(failureEvent, { source: group.source, batchSize: dbIds.length, networkType: network.networkType });
      }
    }

    return anySuccess;
  }

  private async getNetworkContext(): Promise<{ online: boolean; networkType: string }> {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && 'onLine' in navigator) return { online: Boolean(navigator.onLine), networkType: 'web' };
    try {
      const state = await NetInfo.fetch();
      return { online: Boolean(state.isConnected && state.isInternetReachable !== false), networkType: String(state.type ?? 'unknown').toLowerCase() };
    } catch { return { online: true, networkType: 'unknown' }; }
  }

  private isLikelyNetworkError(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    const msg = error.message.toLowerCase();
    return msg.includes('network request failed') || msg.includes('failed to fetch') || msg.includes('timeout');
  }

  private async markSuccess(event: string, context: Record<string, unknown>) {
    this.consecutiveFailures = 0;
    this.nextAllowedSyncAt = 0;
    await this.store.clearSyncBackoffState();
    this.logSyncEvent(event, { ...context, consecutiveFailures: this.consecutiveFailures });
  }

  private async markFailure(event: string, context: Record<string, unknown> = {}) {
    this.consecutiveFailures += 1;
    const baseBackoffMs = Math.min(this.initialBackoffMs * 2 ** (this.consecutiveFailures - 1), this.maxBackoffMs);
    const backoffMs = Math.min(Math.max(1000, Math.round(baseBackoffMs * (0.85 + Math.random() * 0.3))), this.maxBackoffMs);
    this.nextAllowedSyncAt = Date.now() + backoffMs;
    await this.store.saveSyncBackoffState({ consecutiveFailures: this.consecutiveFailures, nextAllowedSyncAt: this.nextAllowedSyncAt });
    this.logSyncEvent(event, { ...context, consecutiveFailures: this.consecutiveFailures, nextRetryInMs: backoffMs });
  }

  private async hydrateBackoffStateIfNeeded(): Promise<void> {
    if (this.backoffStateHydrated) return;
    this.backoffStateHydrated = true;
    const persisted = await this.store.loadSyncBackoffState();
    if (!persisted) return;
    this.consecutiveFailures = persisted.consecutiveFailures;
    this.nextAllowedSyncAt = persisted.nextAllowedSyncAt;
  }

  private logSyncEvent(event: string, context: Record<string, unknown>) {
    console.info('[SyncManager]', event, context);
  }

  private subscribeNetworkChanges() {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') return;
      this.lastKnownOnline = typeof navigator !== 'undefined' && 'onLine' in navigator ? Boolean(navigator.onLine) : null;
      if (!this.webOnlineListener) {
        this.webOnlineListener = () => this.handleNetworkTransition(true, 'web');
        window.addEventListener('online', this.webOnlineListener);
      }
      return;
    }
    if (this.networkStateSub) return;
    this.networkStateSub = NetInfo.addEventListener((state: NetInfoState) => {
      this.handleNetworkTransition(Boolean(state.isConnected && state.isInternetReachable !== false), String(state.type ?? 'unknown').toLowerCase());
    });
  }

  private handleNetworkTransition(online: boolean, networkType: string) {
    const wasOnline = this.lastKnownOnline;
    this.lastKnownOnline = online;
    if (wasOnline === false && online) {
      this.nextAllowedSyncAt = 0;
      void this.flushOnce({ ignoreBackoff: true });
    }
  }

  /**
   * Update native sync cache with unsynced payloads for background sync.
   * Native SyncService cannot access expo-sqlite directly, so JS provides data.
   */
  private async updateNativeSyncCache(): Promise<void> {
    try {
      const syncUserId = this.currentUserId ?? undefined;
      const unsyncedData = await this.store.getUnsyncedPayloads(1000, syncUserId);
      const payloadsJson = JSON.stringify(unsyncedData);
      updateNativeSyncCache(payloadsJson);
      console.log('[SyncManager] Updated native sync cache with', unsyncedData.length, 'payloads');
    } catch (err) {
      console.warn('[SyncManager] Failed to update native sync cache:', err);
    }
  }
}

function resolvePlatform(): 'ANDROID' | 'IOS' | 'WEB' {
  if (Platform.OS === 'ios') return 'IOS';
  if (Platform.OS === 'android') return 'ANDROID';
  return 'WEB';
}

function mapManualUnit(unit: unknown): string {
  const raw = String(unit ?? '').trim();
  const normalized = raw.toLowerCase();
  const canonical: Record<string, string> = {
    bpm: 'BPM',
    'nhịp/phút': 'BPM',
    'nhip/phut': 'BPM',
    '%': 'PERCENT',
    percent: 'PERCENT',
    mmhg: 'MMHG',
    kg: 'KG',
    lbs: 'LBS',
    celsius: 'CELSIUS',
    fahrenheit: 'FAHRENHEIT',
    'br/min': 'BR_PER_MIN',
    'steps': 'STEPS',
    'bước': 'STEPS',
    'buoc': 'STEPS',
    kcal: 'KCAL',
    m: 'METER',
    meter: 'METER',
    km: 'KM',
    ms: 'MS',
    'mg/dl': 'MG_DL',
    'mmol/l': 'MMOL_L',
    w: 'WATT',
    watt: 'WATT',
  };

  return canonical[raw] ?? canonical[normalized] ?? 'UNKNOWN';
}

function formatLocalOffsetIso(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number, size = 2) => String(Math.abs(value)).padStart(size, '0');
  const offsetMinutes = -date.getTimezoneOffset();
  const offsetSign = offsetMinutes >= 0 ? '+' : '-';
  const offsetHours = Math.floor(Math.abs(offsetMinutes) / 60);
  const offsetRemainder = Math.abs(offsetMinutes) % 60;

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    + `.${pad(date.getMilliseconds(), 3)}${offsetSign}${pad(offsetHours)}:${pad(offsetRemainder)}`;
}
