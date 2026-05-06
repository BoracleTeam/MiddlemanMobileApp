import { SqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { apiCall } from '@/services/apiClient';
import { mapBleBatchToUnifiedIngestPayloadV1 } from '@/shared/ingest/bleIngestMapper';
import { mapHealthKitBatchToUnifiedIngestPayloadV1 } from '@/shared/ingest/healthKitIngestMapper';
import { mapHCBatchToUnifiedIngestPayloadV1 } from '@/shared/ingest/hcIngestMapper';
import { getAuthCredentials } from '@/services/tokenManager';
import * as Network from 'expo-network';
import { Platform } from 'react-native';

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
  private networkStateSub: { remove: () => void } | null = null;
  private webOnlineListener: (() => void) | null = null;
  private lastKnownOnline: boolean | null = null;
  private inFlightFlush: Promise<boolean> | null = null;
  private backoffStateHydrated = false;
  private consecutiveFailures = 0;
  private nextAllowedSyncAt = 0;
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
    this.networkStateSub?.remove();
    this.networkStateSub = null;
    if (this.webOnlineListener && typeof window !== 'undefined') {
      window.removeEventListener('online', this.webOnlineListener);
    }
    this.webOnlineListener = null;
    this.lastKnownOnline = null;
  }

  async flushOnce(options?: { ignoreBackoff?: boolean }): Promise<boolean> {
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

  private async flushInternal(options?: { ignoreBackoff?: boolean }): Promise<boolean> {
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

    const credentials = await getAuthCredentials();
    const userId = credentials?.userId?.trim();
    if (!userId) {
      this.logSyncEvent('SKIP_UNAUTHENTICATED', { networkType: network.networkType });
      return true;
    }

    const batch = await this.store.drainForSync(this.batchSize);
    if (batch.length === 0) {
      this.logSyncEvent('NO_DATA', { batchSize: 0 });
      return true;
    }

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
                userId,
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

        console.info(`[SyncManager] POSTing to ${this.endpoint}`, {
          source: group.source,
          envelopeId: mapped.envelope.envelopeId,
          observations: mapped.envelope.observations.length,
          sentAt: mapped.envelope.sentAt,
          envelopeCapturedAt: mapped.envelope.capturedAt,
          firstObsCapturedAt: mapped.envelope.observations[0]?.capturedAt,
          timeDiffMs: mapped.envelope.observations[0]?.capturedAt
            ? new Date(mapped.envelope.sentAt).getTime() - new Date(mapped.envelope.observations[0].capturedAt).getTime()
            : null,
        });

        const payloadJson = JSON.stringify(mapped.envelope);
        console.info(`[SyncManager] Full payload (${payloadJson.length} chars):`, payloadJson.slice(0, 1000));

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
      const state = await Network.getNetworkStateAsync();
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
    this.networkStateSub = Network.addNetworkStateListener((state) => {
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
