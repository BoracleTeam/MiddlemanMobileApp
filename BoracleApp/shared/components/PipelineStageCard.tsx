/**
 * PipelineStageCard — Animated data pipeline status card for Home screen.
 *
 * Visualizes the real-time stage of the data pipeline:
 *   COLLECTING → QUEUED → SYNCING → SYNCED
 *
 * Each stage shows:
 *   - Icon with pulse animation when active
 *   - Stage name + sub-label
 *   - Metrics (records count, latency when available)
 *   - Animated connector line between stages
 *
 * Animation:
 *   - Active stages pulse with opacity 0.5→1.0 loop
 *   - Completed stages show green checkmark
 *   - Error stages show red error icon
 *   - Connector lines animate from left to right as data flows
 */

import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {
  isPulsingStage,
  stageColor,
  stageIcon,
  stageLabel,
  usePipelineStatus,
} from '@/shared/hooks/usePipelineStatus';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';

// ─── Pipeline Stage Configuration ──────────────────────────────────────────────

const PIPELINE_STAGES = [
  {
    key: 'COLLECTING',
    labelKey: 'home.pipeline.stages.collecting',
    subKey: 'home.pipeline.stages.collectingSub',
    iconName: 'sensors',
  },
  {
    key: 'QUEUED',
    labelKey: 'home.pipeline.stages.queued',
    subKey: 'home.pipeline.stages.queuedSub',
    iconName: 'storage',
  },
  {
    key: 'SYNCING',
    labelKey: 'home.pipeline.stages.syncing',
    subKey: 'home.pipeline.stages.syncingSub',
    iconName: 'cloud-upload',
  },
  {
    key: 'SYNCED',
    labelKey: 'home.pipeline.stages.synced',
    subKey: 'home.pipeline.stages.syncedSub',
    iconName: 'cloud-done',
  },
] as const;

type StageKey = typeof PIPELINE_STAGES[number]['key'];

function stageIndex(stage: string): number {
  return PIPELINE_STAGES.findIndex(s => s.key === stage);
}

// ─── Sub-components ───────────────────────────────────────────────────────────

interface StageIconProps {
  stageKey: StageKey;
  currentStage: string;
  isCompleted: boolean;
  isCurrent: boolean;
  isError: boolean;
  color: string;
  size?: number;
}

function StageIcon({
  stageKey,
  currentStage,
  isCompleted,
  isCurrent,
  isError,
  color,
  size = 22,
}: StageIconProps) {
  const pulseAnim = useRef(new Animated.Value(0.5)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isCurrent && isPulsingStage(stageKey as any)) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 600,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 0.5,
            duration: 600,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      ).start();
    } else if (isCurrent && stageKey === 'SYNCING') {
      Animated.loop(
        Animated.timing(rotateAnim, {
          toValue: 1,
          duration: 1000,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      ).start();
    } else {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(1);
      rotateAnim.stopAnimation();
      rotateAnim.setValue(0);
    }

    return () => {
      pulseAnim.stopAnimation();
      rotateAnim.stopAnimation();
    };
  }, [isCurrent, stageKey, pulseAnim, rotateAnim]);

  const rotate = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const iconName = isError
    ? 'error'
    : isCompleted
    ? 'check-circle'
    : stageIcon(stageKey as any);

  const iconColor = isError
    ? '#f87171'
    : isCompleted
    ? '#4ade80'
    : color;

  const wrapperStyle: Animated.WithAnimatedValue<ViewStyle> = {
    opacity: isCurrent ? pulseAnim : 1,
    transform: stageKey === 'SYNCING' && isCurrent ? [{ rotate }] : [],
  };

  return (
    <Animated.View style={[styles.stageIconWrap, wrapperStyle]}>
      <MaterialIcons name={iconName as any} size={size} color={iconColor} />
    </Animated.View>
  );
}

interface ConnectorLineProps {
  isCompleted: boolean;
  isError: boolean;
  isCurrentLine: boolean;
}

function ConnectorLine({ isCompleted, isError, isCurrentLine }: ConnectorLineProps) {
  const progressAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isCurrentLine) {
      Animated.timing(progressAnim, {
        toValue: 1,
        duration: 400,
        easing: Easing.out(Easing.ease),
        useNativeDriver: false,
      }).start();
    } else if (isCompleted) {
      progressAnim.setValue(1);
    } else {
      progressAnim.setValue(0);
    }
  }, [isCurrentLine, isCompleted, progressAnim]);

  const width = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const lineColor = isError
    ? '#f87171'
    : isCompleted
    ? '#4ade80'
    : isCurrentLine
    ? '#38bdf8'
    : '#4b5563';

  return (
    <View style={[styles.connectorLine, { backgroundColor: '#1f2937' }]}>
      <Animated.View
        style={[styles.connectorFill, { width, backgroundColor: lineColor }]}
      />
    </View>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

interface PipelineStageCardProps {
  onSyncPress?: () => void;
  onStagePress?: (stage: string) => void;
}

export function PipelineStageCard({ onSyncPress, onStagePress }: PipelineStageCardProps) {
  const { language, t } = useAppPreferences();
  const { stage, recordsCount, latencyMs, message, errorDetail, stageHistory, isActive } =
    usePipelineStatus();

  const currentIdx = stageIndex(stage);

  const completedStages = useMemo(() => {
    const done = new Set<StageKey>();
    PIPELINE_STAGES.forEach((s, i) => {
      if (i < currentIdx) done.add(s.key);
    });
    if (stage === 'SYNCED') done.add('SYNCED');
    return done;
  }, [currentIdx, stage]);

  const isError = stage === 'ERROR' || stage === 'OFFLINE';

  // ── Card styling based on stage ──────────────────────────────────────────
  const cardBg = useMemo(() => {
    if (isError) return '#2d1f1f';
    if (stage === 'SYNCED') return '#0f2d1a';
    if (isActive || stage === 'COLLECTING') return '#0d2035';
    if (recordsCount > 0) return '#1a1d27';
    return '#181c28';
  }, [isError, isActive, stage, recordsCount]);

  const borderColor = useMemo(() => {
    if (isError) return '#7f1d1d';
    if (stage === 'SYNCED') return '#166534';
    if (isActive) return '#1e4a6e';
    if (recordsCount > 0) return '#2d3347';
    return '#1f2937';
  }, [isError, isActive, stage, recordsCount]);

  const headerTitleColor = useMemo(() => {
    if (isError) return '#fca5a5';
    if (stage === 'SYNCED') return '#86efac';
    if (isActive) return '#7dd3fc';
    return '#d1d5db';
  }, [isError, isActive, stage]);

  const statusBadgeBg = useMemo(() => {
    const c = stageColor(stage as any);
    return c + '22';
  }, [stage]);

  const statusBadgeBorder = useMemo(() => {
    const c = stageColor(stage as any);
    return c + '55';
  }, [stage]);

  const statusBadgeText = stageColor(stage as any);

  // ── Stage label from i18n context ─────────────────────────────────────
  const stageLabel2 = useMemo(() => {
    if (isError) return t('home.pipeline.stages.error');
    if (stage === 'IDLE') return t('home.pipeline.noDataYet');
    if ((stage as string) === 'OFFLINE') return t('home.pipeline.offline');
    const key = `home.pipeline.stages.${stage.toLowerCase()}`;
    const translated = t(key as any);
    return translated === key ? stageLabel(stage as any) : translated;
  }, [stage, isError, t]);

  return (
    <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={[styles.title, { color: headerTitleColor }]}>
            Boracle Data Pipeline
          </Text>
          <Text style={[styles.subtitle, { color: '#6b7280' }]}>{stageLabel2}</Text>
        </View>

        {/* Status badge */}
        <View
          style={[
            styles.statusBadge,
            { backgroundColor: statusBadgeBg, borderColor: statusBadgeBorder },
          ]}>
          <MaterialIcons
            name={stageIcon(stage as any) as any}
            size={14}
            color={statusBadgeText}
          />
          <Text style={[styles.statusBadgeText, { color: statusBadgeText }]}>
            {stageLabel(stage as any)}
          </Text>
        </View>
      </View>

      {/* Stage flow */}
      <View style={styles.stagesContainer}>
        {PIPELINE_STAGES.map((s, idx) => {
          const isCompleted = completedStages.has(s.key);
          const isCurrent = stage === s.key;
          const sc = stageColor(s.key as any);

          return (
            <React.Fragment key={s.key}>
              {idx > 0 && (
                <ConnectorLine
                  isCompleted={isCompleted}
                  isError={isError}
                  isCurrentLine={isCurrent && idx === currentIdx}
                />
              )}
              <Pressable
                style={styles.stageItem}
                onPress={() => onStagePress?.(s.key)}
                disabled={!onStagePress}>
                <StageIcon
                  stageKey={s.key}
                  currentStage={stage}
                  isCompleted={isCompleted}
                  isCurrent={isCurrent}
                  isError={isError}
                  color={sc}
                />
                <Text
                  style={[
                    styles.stageLabel,
                    isCurrent && { color: sc },
                    isCompleted && !isCurrent && { color: '#4ade80' },
                  ]}>
                  {t(s.labelKey)}
                </Text>
                <Text style={styles.stageSub}>{t(s.subKey)}</Text>
              </Pressable>
            </React.Fragment>
          );
        })}
      </View>

      {/* Metrics row */}
      {(recordsCount > 0 || latencyMs > 0 || message) && (
        <View style={styles.metricsRow}>
          {recordsCount > 0 && (
            <View style={styles.metricItem}>
              <MaterialIcons name="layers" size={12} color="#6b7280" />
              <Text style={styles.metricValue}>{recordsCount}</Text>
              <Text style={styles.metricLabel}> {t('home.pipeline.records')}</Text>
            </View>
          )}
          {latencyMs > 0 && (
            <View style={styles.metricItem}>
              <MaterialIcons name="timer" size={12} color="#6b7280" />
              <Text style={styles.metricValue}>{latencyMs}</Text>
              <Text style={styles.metricLabel}>{t('home.pipeline.ms')}</Text>
            </View>
          )}
          {message && (
            <Text style={styles.messageText} numberOfLines={1}>
              {message}
            </Text>
          )}
        </View>
      )}

      {/* Error detail */}
      {isError && errorDetail && (
        <View style={styles.errorDetailRow}>
          <MaterialIcons name="warning" size={12} color="#f87171" />
          <Text style={styles.errorDetailText}>{errorDetail}</Text>
        </View>
      )}

      {/* Footer */}
      <View style={styles.footer}>
        {stageHistory.length > 0 && (
          <Text style={styles.historyText}>
            {stageHistory.slice(0, 3).map((h, i) => `${h.stage}${i < 2 ? ' → ' : ''}`).join('')}
            {' '}({Math.round((Date.now() - stageHistory[0].timestamp) / 1000)}s ago)
          </Text>
        )}

        <Pressable
          onPress={onSyncPress}
          disabled={stage === 'SYNCING' || stage === 'COLLECTING'}
          style={({ pressed }) => [
            styles.syncButton,
            pressed && styles.cardPressed,
            stage === 'SYNCING' && styles.syncButtonDisabled,
          ]}>
          <MaterialIcons
            name="sync"
            size={13}
            color={stage === 'SYNCING' ? '#6b7280' : '#38bdf8'}
          />
          <Text
            style={[
              styles.syncButtonText,
              stage === 'SYNCING' && styles.syncButtonTextDisabled,
            ]}>
            {stage === 'SYNCING' ? t('home.pipeline.syncing') : t('home.pipeline.syncNow')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 16,
    marginHorizontal: 16,
    marginVertical: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerLeft: {
    flex: 1,
    paddingRight: 8,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
    gap: 4,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  stagesContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  stageItem: {
    alignItems: 'center',
    flex: 1,
    minWidth: 52,
  },
  stageIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1f2937',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 5,
    borderWidth: 1,
    borderColor: '#374151',
  },
  stageLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#d1d5db',
    textAlign: 'center',
  },
  stageSub: {
    fontSize: 8,
    color: '#4b5563',
    textAlign: 'center',
    marginTop: 1,
  },
  connectorLine: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    marginHorizontal: 2,
    marginBottom: 20,
    overflow: 'hidden',
  },
  connectorFill: {
    height: '100%',
    borderRadius: 2,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 14,
    marginBottom: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#1f2937',
  },
  metricItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metricValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#e5e7eb',
  },
  metricLabel: {
    fontSize: 10,
    color: '#6b7280',
    marginLeft: 1,
  },
  messageText: {
    fontSize: 10,
    color: '#9ca3af',
    flex: 1,
  },
  errorDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
    padding: 8,
    backgroundColor: 'rgba(248,113,113,0.1)',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.2)',
  },
  errorDetailText: {
    fontSize: 10,
    color: '#f87171',
    flex: 1,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  historyText: {
    fontSize: 9,
    color: '#4b5563',
    flex: 1,
    marginRight: 8,
  },
  syncButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(56,189,248,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    gap: 4,
    borderWidth: 1,
    borderColor: 'rgba(56,189,248,0.25)',
  },
  syncButtonDisabled: {
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderColor: 'rgba(255,255,255,0.05)',
  },
  syncButtonText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#38bdf8',
  },
  syncButtonTextDisabled: {
    color: '#6b7280',
  },
  cardPressed: {
    opacity: 0.7,
  },
});
