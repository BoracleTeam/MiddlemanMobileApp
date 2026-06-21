/**
 * HistoryLogCard - Component hiển thị nhật ký/lịch sử dữ liệu
 */

import React, { useState, useCallback } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View, StyleSheet } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { VitalsChartModule } from '@/shared/vitals/native/VitalsChartModule';
import type { ChartMode, HistoryRecord } from '@/shared/vitals/native/VitalsChartModule';
import { metricEventEmitter } from '@/shared/events/MetricEventEmitter';

interface MinuteDetail {
  ts: number;
  value: number;
}

interface HourGroup {
  min: number;
  max: number;
  avg: number;
  count: number;
  ts: number;
  minutes: MinuteDetail[];
}

interface HistoryLogCardProps {
  lang: 'vi' | 'en';
  range: '1d' | '1w' | '1m' | '1y';
  periodOffset: number;
  metricKey: string;
  rawHistoryDisplayData: Array<{
    ts: number;
    value: number;
    min?: number;
    max?: number;
    count?: number;
    source?: string;
  }>;
  chartDisplayPoints?: Array<{
    bucket: string;
    avg: number | null;
    min?: number | null;
    max?: number | null;
    count?: number;
    gap?: boolean;
  }> | null;
  historyData: Array<{ ts: number; value: number }>;
  unitVi: string;
  historyBg: string;
  historyLine: string;
  historyTextPrimary: string;
  historyTextSecondary: string;
  historyEmptyIcon: string;
  onRecordDeleted?: () => void;
}

export const HistoryLogCard: React.FC<HistoryLogCardProps> = ({
  lang,
  range,
  periodOffset,
  metricKey,
  rawHistoryDisplayData,
  chartDisplayPoints,
  historyData,
  unitVi,
  historyBg,
  historyLine,
  historyTextPrimary,
  historyTextSecondary,
  historyEmptyIcon,
  onRecordDeleted,
}) => {
  const [modalVisible, setModalVisible] = useState(false);
  const [modalData, setModalData] = useState<{ ts: number; records: HistoryRecord[] } | null>(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  // Map range sang ChartMode
  const rangeToMode = (r: string): ChartMode => {
    switch (r) {
      case '1d': return 'DAY';
      case '1w': return 'WEEK';
      case '1m': return 'MONTH';
      case '1y': return 'YEAR';
      default: return 'DAY';
    }
  };

  // Hook phải đặt trước mọi early return
  const openModal = useCallback(async (dataTs: number, currentRange: string) => {
    setModalVisible(true);
    setModalLoading(true);
    setModalData(null);

    try {
      const mode = rangeToMode(currentRange);
      const result = await VitalsChartModule.getHistoryDetail({
        metricKey,
        blockTimestamp: dataTs,
        mode,
      });
      setModalData({ ts: dataTs, records: result.records });
    } catch (error) {
      console.error('Failed to load detail:', error);
      setModalData({ ts: dataTs, records: [] });
    } finally {
      setModalLoading(false);
    }
  }, [metricKey]);

  const handleDeleteRecord = useCallback(async (record: HistoryRecord, slotTs: number) => {
    setDeletingId(record.observationId);
    try {
      await VitalsChartModule.deleteRecord({
        observationId: record.observationId,
        metricKey,
        capturedAt: record.capturedAt,
      });
      // Notify home tab và vitals screen refresh
      metricEventEmitter.emitNewPayloads({ metricType: metricKey, source: 'manual' });
      onRecordDeleted?.();
      // Reload modal data for the same slot
      const mode = rangeToMode(range);
      const result = await VitalsChartModule.getHistoryDetail({ metricKey, blockTimestamp: slotTs, mode });
      setModalData({ ts: slotTs, records: result.records });
    } catch (error) {
      console.error('Failed to delete record:', error);
    } finally {
      setDeletingId(null);
    }
  }, [metricKey, range, onRecordDeleted]);

  if (rawHistoryDisplayData.length === 0) {
    return (
      <View style={[styles.logCard, { backgroundColor: historyBg, borderColor: historyLine }]}>
        <View style={styles.logCardHeader}>
          <Text style={[styles.logCardTitle, { color: historyTextPrimary }]}>
            {lang === 'vi' ? 'Nhật ký' : 'History'}
          </Text>
        </View>
        <View style={styles.logEmpty}>
          <MaterialIcons name="inbox" size={28} color={historyEmptyIcon} />
          <Text style={[styles.logEmptyText, { color: historyTextSecondary }]}>
            {historyData.length === 0
              ? (lang === 'vi' ? 'Chưa có bản ghi nào' : 'No records yet')
              : (lang === 'vi' ? 'Không có bản ghi từ nguồn này' : 'No records from this source')}
          </Text>
        </View>
      </View>
    );
  }

  const selectedDate = new Date(new Date().getTime() + periodOffset * 86400000);
  const selectedDateICT = selectedDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

  const rawForSelectedDay = rawHistoryDisplayData.filter((pt) => {
    const ptICT = new Date(pt.ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    return ptICT === selectedDateICT;
  });

  // Group by 30-min slots (như chart)
  const slotGrouped = new Map<string, HourGroup>();

  rawForSelectedDay.forEach((pt) => {
    const d = new Date(pt.ts);
    // Xác định slot: 30-min boundaries (00-30, 30-00)
    const hours = d.getHours();
    const minutes = d.getMinutes();
    const slotHour = hours;
    const slotMin = minutes >= 30 ? 30 : 0;

    const slotKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(slotHour).padStart(2, '0')}:${String(slotMin).padStart(2, '0')}`;
    const ts = new Date(d.getFullYear(), d.getMonth(), d.getDate(), slotHour, slotMin).getTime();

    const existing = slotGrouped.get(slotKey);
    if (existing) {
      existing.min = Math.min(existing.min, pt.min ?? pt.value);
      existing.max = Math.max(existing.max, pt.max ?? pt.value);
      existing.avg = (existing.avg * existing.count + pt.value) / (existing.count + 1);
      existing.count += pt.count ?? 1;
      existing.minutes.push({ ts: pt.ts, value: pt.value });
    } else {
      slotGrouped.set(slotKey, {
        min: pt.min ?? pt.value,
        max: pt.max ?? pt.value,
        avg: pt.value,
        count: pt.count ?? 1,
        ts,
        minutes: [{ ts: pt.ts, value: pt.value }],
      });
    }
  });

  const sortedSlots = Array.from(slotGrouped.entries())
    .sort((a, b) => b[1].ts - a[1].ts)
    .slice(0, 40);

  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <View style={[styles.logCard, { backgroundColor: historyBg, borderColor: historyLine }]}>
      <View style={styles.logCardHeader}>
        <Text style={[styles.logCardTitle, { color: historyTextPrimary }]}>
          {lang === 'vi' ? 'Nhật ký' : 'History'}
        </Text>
      </View>

      {range === '1d' ? (
        <ScrollView nestedScrollEnabled>
          {sortedSlots.map(([slotKey, data]) => {
            // Parse slot time for display
            const match = slotKey.match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
            if (!match) return null;
            const slotHour = parseInt(match[4]);
            const slotMin = parseInt(match[5]);
            const nextHour = slotMin === 30 ? slotHour + 1 : slotHour;
            const nextMin = slotMin === 30 ? 0 : 30;
            const startLabel = `${pad(slotHour)}:${pad(slotMin)}`;
            const endLabel = `${pad(nextHour)}:${pad(nextMin)}`;
            const timeLabel = `${startLabel} – ${endLabel}`;

            return (
              <View key={slotKey} style={[styles.logItem, { borderBottomColor: historyLine }]}>
                <View style={styles.logItemLeft}>
                  <Text style={[styles.logItemTime, { color: historyTextPrimary }]}>{timeLabel}</Text>
                  {data.count > 1 && (
                    <Text style={[styles.logItemCount, { color: historyTextSecondary }]}>{data.count}x</Text>
                  )}
                </View>
                <View style={styles.logItemRight}>
                  <Text style={[styles.logItemValue, { color: historyTextPrimary }]}>
                    {data.avg.toFixed(1)} {unitVi}
                  </Text>
                  <Text style={[styles.logItemRange, { color: historyTextSecondary }]}>
                    {data.min.toFixed(0)} – {data.max.toFixed(0)}
                  </Text>
                </View>
                <Pressable
                  style={styles.moreBtn}
                  onPress={() => openModal(data.ts, range)}
                  hitSlop={8}
                >
                  <MaterialIcons name="more-vert" size={20} color={historyTextSecondary} />
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
      ) : (
        <PeriodGroupView
          chartDisplayPoints={chartDisplayPoints}
          range={range}
          lang={lang}
          unitVi={unitVi}
          historyLine={historyLine}
          historyTextPrimary={historyTextPrimary}
          historyTextSecondary={historyTextSecondary}
        />
      )}

      {/* Modal chi tiết */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <Pressable style={[StyleSheet.absoluteFillObject, { backgroundColor: 'rgba(0,0,0,0.6)' }]} onPress={() => setModalVisible(false)} />
          <View
            style={[styles.modalContainer, { backgroundColor: historyBg }]}
          >
            {/* Header */}
            <View style={[styles.modalHeader, { borderBottomColor: historyLine }]}>
              <View>
                <Text style={[styles.modalTitle, { color: historyTextPrimary }]}>
                  {modalData && (() => {
                    const d = new Date(modalData.ts);
                    const hours = d.getHours();
                    const mins = d.getMinutes();
                    // 30-min slot: 0 hoặc 30
                    const nextHours = mins >= 30 ? (hours + 1) % 24 : hours;
                    const nextMins = mins >= 30 ? 0 : 30;
                    return `${pad(hours)}:${pad(mins)} – ${pad(nextHours)}:${pad(nextMins)}`;
                  })()}
                </Text>
                <Text style={[styles.modalSubtitle, { color: historyTextSecondary }]}>
                  {modalLoading
                    ? (lang === 'vi' ? 'Đang tải...' : 'Loading...')
                    : `${modalData?.records.length ?? 0} ${lang === 'vi' ? 'bản ghi' : 'records'}`
                  }
                </Text>
              </View>
              <Pressable onPress={() => setModalVisible(false)} hitSlop={8}>
                <MaterialIcons name="close" size={24} color={historyTextSecondary} />
              </Pressable>
            </View>

            {/* Column headers */}
            <View style={[styles.modalTableHeader, { borderBottomColor: historyLine }]}>
              <Text style={[styles.modalColTime, { color: historyTextSecondary }]}>
                {lang === 'vi' ? 'Thời gian · Nguồn' : 'Time · Source'}
              </Text>
              <Text style={[styles.modalColValue, { color: historyTextSecondary }]}>
                {lang === 'vi' ? 'Giá trị' : 'Value'}
              </Text>
            </View>

            {/* Data rows */}
            <ScrollView style={styles.modalScroll} nestedScrollEnabled>
              {modalLoading ? (
                <View style={styles.modalLoading}>
                  <ActivityIndicator size="small" color={historyTextSecondary} />
                </View>
              ) : modalData?.records?.length === 0 ? (
                <View style={styles.modalLoading}>
                  <Text style={{ color: historyTextSecondary }}>
                    {lang === 'vi' ? 'Không có dữ liệu chi tiết' : 'No detailed data'}
                  </Text>
                </View>
              ) : (
                modalData?.records
                  ?.sort((a, b) => b.capturedAt - a.capturedAt)
                  .map((record, idx) => {
                    const d = new Date(record.capturedAt);
                    const valueNum = parseFloat(record.value);
                    const displayValue = isNaN(valueNum) ? (record.value ?? 'N/A') : valueNum.toFixed(1);
                    const sourceLabel = record.isManual
                      ? (lang === 'vi' ? 'Nhập tay' : 'Manual')
                      : (record.deviceName || record.deviceId);
                    const isDeletable = record.isManual || record.deviceType?.startsWith('BLE');
                    const isDeleting = deletingId === record.observationId;
                    const isConfirming = confirmingId === record.observationId;
                    return (
                      <View key={`modal-${idx}-${record.observationId}`}>
                        <View style={[styles.modalRow]}>
                          <View style={styles.modalColTimeWrapper}>
                            <Text style={[styles.modalColTime, { color: historyTextPrimary }]}>
                              {pad(d.getHours())}:{pad(d.getMinutes())}:{pad(d.getSeconds())}
                            </Text>
                            <Text style={[styles.modalColSource, { color: historyTextSecondary }]} numberOfLines={1}>
                              {sourceLabel}
                            </Text>
                          </View>
                          <Text style={[styles.modalColValue, { color: historyTextPrimary }]}>
                            {displayValue} {record.unit || unitVi}
                          </Text>
                          {isDeletable && (
                            isDeleting
                              ? <ActivityIndicator size="small" color="#ef4444" style={styles.modalDeleteBtn} />
                              : <Pressable
                                  style={styles.modalDeleteBtn}
                                  onPress={() => setConfirmingId(isConfirming ? null : record.observationId)}
                                  hitSlop={8}
                                >
                                  <MaterialIcons
                                    name="delete-outline"
                                    size={18}
                                    color={isConfirming ? '#ef4444' : historyTextSecondary}
                                  />
                                </Pressable>
                          )}
                        </View>

                        {isConfirming && (
                          <View style={[styles.confirmRow, { backgroundColor: '#ef444415', borderColor: '#ef4444' }]}>
                            <Text style={styles.confirmText}>
                              {lang === 'vi' ? 'Không thể hoàn tác.' : 'Cannot be undone.'}
                            </Text>
                            <View style={styles.confirmActions}>
                              <Pressable
                                style={[styles.confirmBtn, { borderColor: historyLine }]}
                                onPress={() => setConfirmingId(null)}
                              >
                                <Text style={[styles.confirmBtnText, { color: historyTextSecondary }]}>
                                  {lang === 'vi' ? 'Hủy' : 'Cancel'}
                                </Text>
                              </Pressable>
                              <Pressable
                                style={[styles.confirmBtn, styles.confirmBtnDanger]}
                                onPress={() => {
                                  setConfirmingId(null);
                                  handleDeleteRecord(record, modalData!.ts);
                                }}
                              >
                                <Text style={[styles.confirmBtnText, { color: '#fff' }]}>
                                  {lang === 'vi' ? 'Xóa' : 'Delete'}
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        )}
                      </View>
                    );
                  })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

// ─── Sub-components ────────────────────────────────────────────────────────────

interface PeriodGroupViewProps {
  chartDisplayPoints?: HistoryLogCardProps['chartDisplayPoints'];
  range: '1d' | '1w' | '1m' | '1y';
  lang: 'vi' | 'en';
  unitVi: string;
  historyLine: string;
  historyTextPrimary: string;
  historyTextSecondary: string;
}

const PeriodGroupView: React.FC<PeriodGroupViewProps> = ({
  chartDisplayPoints,
  range,
  lang,
  unitVi,
  historyLine,
  historyTextPrimary,
  historyTextSecondary,
}) => {
  const isYearly = range === '1y';
  const grouped = new Map<string, { min: number; max: number; avg: number; count: number; ts: number }>();
  const displayPts = chartDisplayPoints ?? [];

  displayPts.forEach((pt) => {
    if (pt.gap || pt.avg == null) return;
    const d = new Date(pt.bucket);
    let key: string;
    let ts: number;

    if (isYearly) {
      key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      ts = new Date(d.getFullYear(), d.getMonth(), 15).getTime();
    } else {
      key = d.toDateString();
      ts = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime();
    }

    const existing = grouped.get(key);
    if (existing) {
      existing.min = Math.min(existing.min, pt.min ?? pt.avg);
      existing.max = Math.max(existing.max, pt.max ?? pt.avg);
      existing.avg = (existing.avg * existing.count + pt.avg) / (existing.count + 1);
      existing.count += pt.count ?? 1;
    } else {
      grouped.set(key, {
        min: pt.min ?? pt.avg,
        max: pt.max ?? pt.avg,
        avg: pt.avg,
        count: pt.count ?? 1,
        ts,
      });
    }
  });

  const sorted = Array.from(grouped.entries())
    .sort((a, b) => b[1].ts - a[1].ts)
    .slice(0, isYearly ? 12 : range === '1m' ? 31 : 7);

  return (
    <ScrollView nestedScrollEnabled>
      {sorted.map(([key, data]) => {
        const d = new Date(data.ts);
        const dateLabel = isYearly
          ? d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { month: 'short', year: 'numeric' })
          : d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { weekday: 'short', day: 'numeric', month: 'short' });

        return (
          <View key={key} style={[styles.logItem, { borderBottomColor: historyLine }]}>
            <View style={styles.logItemLeft}>
              <Text style={[styles.logItemTime, { color: historyTextPrimary }]}>{dateLabel}</Text>
            </View>
            <View style={styles.logItemRight}>
              <Text style={[styles.logItemValue, { color: historyTextPrimary }]}>
                {data.avg.toFixed(1)} {unitVi}
              </Text>
              <Text style={[styles.logItemRange, { color: historyTextSecondary }]}>
                {data.min.toFixed(0)} – {data.max.toFixed(0)}
              </Text>
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  logCard: {
    marginHorizontal: 16,
    marginTop: 16,
    marginBottom: 24,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    shadowColor: '#0f172a',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    elevation: 2,
  },
  logCardHeader: { marginBottom: 12 },
  logCardTitle: { fontSize: 16, fontWeight: '800' },
  logCardCount: { fontSize: 11, fontWeight: '500', marginTop: 2 },
  logEmpty: { alignItems: 'center', paddingVertical: 20, gap: 6 },
  logEmptyText: { fontSize: 13, fontWeight: '600' },
  logItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  logItemLeft: { flex: 1 },
  logItemTime: { fontSize: 12, fontWeight: '600' },
  logItemCount: { fontSize: 10, marginTop: 1 },
  logItemRight: { alignItems: 'flex-end' },
  logItemValue: { fontSize: 15, fontWeight: '700' },
  logItemRange: { fontSize: 11, fontWeight: '500', marginTop: 2 },
  logItemSource: { fontSize: 10, marginTop: 2 },
  moreBtn: {
    marginLeft: 8,
    padding: 4,
  },
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    flexDirection: 'column',
    borderRadius: 16,
    width: '90%',
    maxHeight: '75%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: 16,
    borderBottomWidth: 1,
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalSubtitle: { fontSize: 12, marginTop: 4 },
  modalTableHeader: {
    flexDirection: 'row',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  modalColTimeWrapper: { flex: 1, flexDirection: 'column' },
  modalColTime: { fontSize: 12, fontWeight: '600' },
  modalColSource: { fontSize: 10, marginTop: 2, maxWidth: 160 },
  modalColValue: { flex: 1, fontSize: 12, fontWeight: '600', textAlign: 'right' },
  modalScroll: { maxHeight: 300 },
  modalLoading: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  modalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  modalDeleteBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  confirmText: {
    fontSize: 11,
    color: '#ef4444',
    fontWeight: '500',
    flex: 1,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 8,
  },
  confirmBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  confirmBtnDanger: {
    backgroundColor: '#ef4444',
    borderColor: '#ef4444',
  },
  confirmBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
});

export default HistoryLogCard;
