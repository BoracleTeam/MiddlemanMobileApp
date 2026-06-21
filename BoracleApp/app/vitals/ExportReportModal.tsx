/**
 * ExportReportModal
 * Modal cho xuất báo cáo PDF - chọn thời gian
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useColorScheme } from 'react-native';

import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { ReportExportService, type ExportPeriod } from '@/shared/services/ReportExportService';

type Props = {
  visible: boolean;
  onClose: () => void;
  metricKey: string;
  metricLabel: string;
  accentColor: string;
};

const PERIOD_OPTIONS: { period: ExportPeriod; labelVi: string; labelEn: string }[] = [
  { period: '7d', labelVi: '7 ngày', labelEn: '7 days' },
  { period: '14d', labelVi: '2 tuần', labelEn: '2 weeks' },
  { period: '30d', labelVi: '30 ngày', labelEn: '30 days' },
];

export function ExportReportModal({ visible, onClose, metricKey, metricLabel, accentColor }: Props) {
  const isDark = useColorScheme() === 'dark';
  const { language } = useAppPreferences();
  const lang: 'vi' | 'en' = language === 'vi' ? 'vi' : 'en';

  const [selectedPeriod, setSelectedPeriod] = useState<ExportPeriod>('7d');
  const [isExporting, setIsExporting] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);

  const slideY = useRef(new Animated.Value(500)).current;
  const backdrop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setSelectedPeriod('7d');
      setShowSuccess(false);
      Animated.parallel([
        Animated.spring(slideY, { toValue: 0, friction: 9, tension: 65, useNativeDriver: true }),
        Animated.timing(backdrop, { toValue: 1, duration: 250, useNativeDriver: true }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(slideY, { toValue: 500, duration: 220, useNativeDriver: true }),
        Animated.timing(backdrop, { toValue: 0, duration: 220, useNativeDriver: true }),
      ]).start();
    }
  }, [visible, slideY, backdrop]);

  const handleExport = async () => {
    setIsExporting(true);

    try {
      await ReportExportService.exportPDF(metricKey, selectedPeriod, metricLabel, lang);
      setShowSuccess(true);
      setTimeout(() => onClose(), 1500);
    } catch (e) {
      console.error('[ExportReportModal] Export failed:', e);
    } finally {
      setIsExporting(false);
    }
  };

  if (!visible) return null;

  return (
    <Modal transparent visible={visible} animationType="none" statusBarTranslucent>
      <View style={[styles.sheetWrap, { backgroundColor: isDark ? 'rgba(0,0,0,0.6)' : 'rgba(0,0,0,0.35)' }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        {showSuccess && (
          <View style={styles.successOverlay}>
            <View style={[styles.successBox, { backgroundColor: isDark ? '#0f172a' : '#ffffff' }]}>
              <View style={[styles.successIcon, { backgroundColor: '#22c55e20' }]}>
                <MaterialIcons name="check" size={32} color="#22c55e" />
              </View>
              <Text style={[styles.successText, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>
                {lang === 'vi' ? 'Đã xuất thành công!' : 'Export successful!'}
              </Text>
            </View>
          </View>
        )}

        <Animated.View
          style={[
            styles.sheet,
            {
              backgroundColor: isDark ? '#0f172a' : '#ffffff',
              transform: [{ translateY: slideY }],
            },
          ]}
        >
          <View style={styles.sheetHandle} />

          <View style={styles.sheetHeader}>
            <View style={[styles.sheetIconWrap, { backgroundColor: `${accentColor}18` }]}>
              <MaterialIcons name="picture-as-pdf" size={20} color={accentColor} />
            </View>
            <View style={styles.sheetHeaderText}>
              <Text style={[styles.sheetTitle, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>
                {lang === 'vi' ? 'Xuất báo cáo PDF' : 'Export PDF Report'}
              </Text>
              <Text style={[styles.sheetSubtitle, { color: isDark ? '#64748b' : '#64748b' }]}>
                {metricLabel}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.sheetClose} hitSlop={8}>
              <MaterialIcons name="close" size={20} color={isDark ? '#475569' : '#94a3af'} />
            </Pressable>
          </View>

          {/* Period Options */}
          <Text style={[styles.sectionLabel, { color: isDark ? '#94a3b8' : '#64748b' }]}>
            {lang === 'vi' ? 'Khoảng thời gian' : 'Time Period'}
          </Text>
          <View style={styles.optionsContainer}>
            {PERIOD_OPTIONS.map((option) => {
              const isSelected = selectedPeriod === option.period;
              return (
                <Pressable
                  key={option.period}
                  style={[
                    styles.optionRow,
                    {
                      backgroundColor: isSelected ? `${accentColor}10` : 'transparent',
                      borderColor: isSelected ? accentColor : (isDark ? '#334155' : '#e2e8f0'),
                    },
                  ]}
                  onPress={() => setSelectedPeriod(option.period)}
                >
                  <View
                    style={[
                      styles.radioOuter,
                      { borderColor: isSelected ? accentColor : (isDark ? '#475569' : '#cbd5e1') },
                    ]}
                  >
                    {isSelected && <View style={[styles.radioInner, { backgroundColor: accentColor }]} />}
                  </View>
                  <Text
                    style={[
                      styles.optionLabel,
                      { color: isSelected ? accentColor : (isDark ? '#f1f5f9' : '#0f172a') },
                    ]}
                  >
                    {lang === 'vi' ? option.labelVi : option.labelEn}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={[styles.actionContainer, { paddingBottom: 20 }]}>
            <Pressable
              style={[
                styles.exportBtn,
                { backgroundColor: accentColor },
                isExporting && styles.exportBtnDisabled,
              ]}
              onPress={handleExport}
              disabled={isExporting}
            >
              {isExporting ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <>
                  <MaterialIcons name="share" size={20} color="#fff" />
                  <Text style={styles.exportBtnText}>
                    {lang === 'vi' ? 'Xuất & Chia sẻ PDF' : 'Export & Share PDF'}
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetWrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 0,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#cbd5e1',
    alignSelf: 'center',
    marginTop: 12,
    marginBottom: 4,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  sheetIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetHeaderText: {
    flex: 1,
    marginLeft: 12,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  sheetSubtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  sheetClose: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '500',
    marginTop: 8,
    marginBottom: 8,
    paddingHorizontal: 20,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  optionsContainer: {
    paddingHorizontal: 20,
    gap: 8,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    gap: 12,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  optionLabel: {
    fontSize: 16,
    fontWeight: '500',
  },
  actionContainer: {
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  exportBtnDisabled: {
    opacity: 0.7,
  },
  exportBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  successOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  successBox: {
    alignItems: 'center',
    padding: 32,
    borderRadius: 16,
    gap: 12,
  },
  successIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successText: {
    fontSize: 18,
    fontWeight: '600',
  },
});

export default ExportReportModal;
