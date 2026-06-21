/**
 * ManualEntrySheet - Nhập chỉ số sức khỏe thủ công
 * Tách riêng từ VitalsScreen để dễ quản lý
 */
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getOrCreateSourceConfig } from '@/shared/constants/sourceColors';
import { useColorScheme } from '@/hooks/use-color-scheme';

// ─── Types ────────────────────────────────────────────────────────────────────

type MetricKey =
  | 'HEART_RATE' | 'RESTING_HEART_RATE' | 'WALKING_HEART_RATE_AVERAGE'
  | 'BLOOD_PRESSURE' | 'BLOOD_PRESSURE_SYSTOLIC' | 'BLOOD_PRESSURE_DIASTOLIC'
  | 'SPO2' | 'TEMPERATURE'
  | 'STEP_COUNT' | 'ACTIVE_ENERGY_BURNED' | 'WEIGHT' | 'HEIGHT'
  | 'RESPIRATION_RATE' | 'HEART_RATE_VARIABILITY_SDNN' | 'BLOOD_GLUCOSE' | 'BODY_FAT_PERCENTAGE'
  | 'BODY_MASS_INDEX' | 'LEAN_BODY_MASS'
  | 'DISTANCE_WALKING_RUNNING' | 'DISTANCE_CYCLING' | 'FLIGHTS_CLIMBED'
  | 'BASAL_ENERGY_BURNED' | 'EXERCISE_TIME' | 'CYCLING_POWER';

export type MetricConfig = {
  key: MetricKey;
  labelVi: string;
  labelEn: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  accent: string;
  accentLight: string;
  unitVi: string;
  unitEn: string;
  sectionKey: string;
  hasSecondary?: boolean;
  primaryLabelVi?: string;  // Label cho input primary (VD: "Tâm thu" cho huyết áp)
  primaryLabelEn?: string;    // Label tiếng Anh cho input primary
  secondaryLabelVi?: string;  // Label cho input secondary (VD: "Tâm trương")
  secondaryLabelEn?: string;    // Label tiếng Anh cho input secondary
  secondaryPlaceholder?: string; // Placeholder cho input secondary (VD: "80")
  range?: [number, number];
  hero?: boolean;
};

export type SeriesPoint = {
  ts: number;
  value: number;
  label: string;
  source: string;
  sourceKey: string;
  unit: string;
  secondary?: string | number;
  note?: string;
  dbId?: number | string;
  idempotencyKey?: string;
  min?: number;
  max?: number;
  count?: number;
  topSource?: string;
  isRangeBar?: boolean;
};

export interface ManualEntrySheetProps {
  visible: boolean;
  config: MetricConfig;
  onClose: () => void;
  onSave: (value: number, secondary: number | null, timestamp: number, note: string) => void;
  lang: 'vi' | 'en';
  editPoint?: SeriesPoint | null;
}

// ─── Helper Functions ─────────────────────────────────────────────────────────

function editSecondaryInputValue(point: SeriesPoint | null | undefined): string {
  if (!point?.secondary) return '';
  if (typeof point.secondary === 'number') return String(point.secondary);
  const parts = point.secondary.split('/');
  const candidate = parts.length > 1 ? parts[1] : point.secondary;
  const parsed = parseFloat(candidate);
  return Number.isFinite(parsed) ? String(parsed) : '';
}

// ─── Component ───────────────────────────────────────────────────────────────

export function ManualEntrySheet({
  visible,
  config,
  onClose,
  onSave,
  lang,
  editPoint,
}: ManualEntrySheetProps) {
  const isDark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const [v, setV] = useState('');
  const [v2, setV2] = useState('');
  const [note, setNote] = useState('');
  const [ts, setTs] = useState(() => {
    const now = new Date();
    now.setSeconds(0, 0);
    return now.getTime();
  });
  const [warning, setWarning] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<'v1' | 'v2' | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const slideY = useRef(new Animated.Value(500)).current;
  const backdrop = useRef(new Animated.Value(0)).current;

  // Refs for input focus
  const inputV1Ref = useRef<TextInput>(null);
  const inputV2Ref = useRef<TextInput>(null);

  // Reset form whenever sheet opens; pre-fill when editing
  useEffect(() => {
    if (visible) {
      const now = new Date();
      now.setSeconds(0, 0);
      if (editPoint) {
        setV(String(editPoint.value));
        setV2(editSecondaryInputValue(editPoint));
        setNote(editPoint.note ?? '');
        setTs(editPoint.ts);
      } else {
        setV('');
        setV2('');
        setNote('');
        setTs(now.getTime());
      }
      setWarning(null);
      setSaving(false);
      setSaved(false);
      setShowConfirm(false);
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
  }, [visible, slideY, backdrop, editPoint]);

  const pickDate = (date: Date) => {
    const current = new Date(ts);
    const newDate = new Date(date);
    newDate.setHours(current.getHours(), current.getMinutes(), 0, 0);
    setTs(newDate.getTime());
    setShowDatePicker(false);
  };

  const pickTime = (date: Date) => {
    const current = new Date(ts);
    const newDate = new Date(ts);
    newDate.setHours(date.getHours(), date.getMinutes(), 0, 0);
    setTs(newDate.getTime());
    setShowTimePicker(false);
  };

  const validate = (): boolean => {
    const num = parseFloat(v);
    if (ts > Date.now() + 60 * 1000) {
      setWarning(lang === 'vi' ? 'Thời điểm đo không được ở tương lai' : 'Measurement time cannot be in the future');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return false;
    }
    if (isNaN(num) || v.trim() === '') {
      const label = config.primaryLabelVi ?? (lang === 'vi' ? 'Giá trị 1' : 'Value 1');
      setWarning(lang === 'vi' ? `Vui lòng nhập ${label.toLowerCase()}` : `Please enter ${label.toLowerCase()}`);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setErrorField('v1');
      setTimeout(() => inputV1Ref.current?.focus(), 100);
      return false;
    }
    if (config.range && (num < config.range[0] || num > config.range[1])) {
      setWarning(
        lang === 'vi'
          ? `Giá trị nên từ ${config.range[0]}–${config.range[1]} ${lang === 'vi' ? config.unitVi : config.unitEn}`
          : `Value should be between ${config.range[0]}–${config.range[1]} ${config.unitEn}`
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setErrorField('v1');
      setTimeout(() => inputV1Ref.current?.focus(), 100);
      return false;
    }
    if (config.hasSecondary) {
      const num2 = parseFloat(v2);
      const label2 = config.secondaryLabelVi ?? (lang === 'vi' ? 'giá trị 2' : 'second value');
      if (isNaN(num2) || v2.trim() === '') {
        setWarning(lang === 'vi' ? `Vui lòng nhập ${label2}` : `Please enter the ${label2}`);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        setErrorField('v2');
        setTimeout(() => inputV2Ref.current?.focus(), 100);
        return false;
      }
    }
    setWarning(null);
    setErrorField(null);
    return true;
  };

  const handleSave = async () => {
    if (!validate()) return;
    setShowConfirm(true);
  };

  const confirmSave = async () => {
    setShowConfirm(false);
    setSaving(true);
    try {
      const num = parseFloat(v);
      const num2 = v2 ? parseFloat(v2) : null;
      await onSave(num, num2, ts, note);
      setSaved(true);
      setTimeout(() => {
        setSaved(false);
        onClose();
      }, 1200);
    } finally {
      setSaving(false);
    }
  };

  const displayDate = (() => {
    const d = new Date(ts);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (d.toDateString() === today.toDateString()) {
      return lang === 'vi' ? 'Hôm nay' : 'Today';
    }
    if (d.toDateString() === yesterday.toDateString()) {
      return lang === 'vi' ? 'Hôm qua' : 'Yesterday';
    }
    return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  })();

  const displayTime = (() => {
    return new Date(ts).toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  })();

  // Colors for dark/light mode
  const colors = {
    backdrop: isDark ? 'rgba(0,0,0,0.6)' : 'rgba(0,0,0,0.35)',
    sheetBg: isDark ? '#0f172a' : '#ffffff',
    handle: '#cbd5e1',
    title: isDark ? '#f1f5f9' : '#0f172a',
    subtitle: '#64748b',
    closeIcon: isDark ? '#475569' : '#94a3af',
    sectionLabel: isDark ? '#475569' : '#94a3af',
    inputBorder: isDark ? '#1e293b' : '#e2e8f0',
    inputText: isDark ? '#f1f5f9' : '#0f172a',
    inputBg: isDark ? '#1e293b' : '#f8fafc',
    placeholder: isDark ? '#475569' : '#cbd5e1',
    unitBadge: isDark ? '#1e293b' : '#f1f5f9',
    unitBadgeText: isDark ? '#94a3b8' : '#64748b',
    slashBg: isDark ? '#1e293b' : '#e2e8f0',
    slashText: isDark ? '#475569' : '#cbd5e1',
    pickerBtnBg: isDark ? '#1e293b' : '#f8fafc',
    pickerBtnBorder: isDark ? '#27344a' : '#e2e8f0',
    pickerText: isDark ? '#f1f5f9' : '#0f172a',
    quickTimeBtnBg: isDark ? '#1e293b' : '#f1f5f9',
    quickTimeBtnBorder: isDark ? '#27344a' : '#e2e8f0',
    quickTimeText: isDark ? '#cbd5e1' : '#475569',
    warningBg: isDark ? '#78350f33' : '#fffbeb',
    warningText: isDark ? '#fbbf24' : '#d97706',
    actionsBorder: isDark ? '#1e293b' : '#e2e8f0',
    cancelBtnBorder: isDark ? '#1e293b' : '#e2e8f0',
    cancelText: isDark ? '#94a3b8' : '#64748b',
    modalBg: isDark ? '#1e293b' : '#fff',
    modalBorder: isDark ? '#27344a' : '#e2e8f0',
    confirmModalBg: isDark ? '#1e293b' : '#ffffff',
    confirmBtnCancelBorder: isDark ? '#334155' : '#e2e8f0',
    confirmBodyText: isDark ? '#94a3b8' : '#64748b',
  };

  if (!visible) return null;

  return (
    <Modal transparent visible={visible} animationType="none" statusBarTranslucent>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.sheetWrap, { backgroundColor: colors.backdrop }]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <Animated.View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.sheetBg,
              transform: [{ translateY: slideY }],
            },
          ]}
        >
          {/* Pull handle */}
          <View style={[styles.sheetHandle, { backgroundColor: colors.handle }]} />

          {/* Header */}
          <View style={styles.sheetHeader}>
            <View style={[styles.sheetIconWrap, { backgroundColor: `${config.accent}18` }]}>
              <MaterialIcons name={config.icon} size={20} color={config.accent} />
            </View>
            <View style={styles.sheetHeaderText}>
              <Text style={[styles.sheetTitle, { color: colors.title }]}>
                {editPoint
                  ? (lang === 'vi' ? 'Sửa chỉ số' : 'Edit Measurement')
                  : (lang === 'vi' ? 'Ghi nhận chỉ số' : 'Record Measurement')}
              </Text>
              <Text style={[styles.sheetSubtitle, { color: colors.subtitle }]}>
                {lang === 'vi' ? config.labelVi : config.labelEn}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.sheetClose} hitSlop={8}>
              <MaterialIcons name="close" size={20} color={colors.closeIcon} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheetScrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Warning banner */}
            {warning && (
              <View style={[styles.warningBox, { backgroundColor: colors.warningBg }]}>
                <MaterialIcons name="info-outline" size={16} color={colors.warningText} />
                <Text style={[styles.warningText, { color: colors.warningText }]}>{warning}</Text>
              </View>
            )}

            {/* ── Giá trị ── */}
            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionLabel, { color: colors.sectionLabel }]}>
                {lang === 'vi' ? 'Giá trị đo được' : 'Measured Value'}
              </Text>

              <View style={styles.valueInputsRow}>
                {config.hasSecondary ? (
                  <>
                    <View style={styles.valueInputWrap}>
                      <Text style={[styles.inputSubLabel, { color: colors.subtitle }]}>
                        {config.primaryLabelVi ?? (lang === 'vi' ? 'Giá trị 1' : 'Value 1')}
                      </Text>
                      <TextInput
                        ref={inputV1Ref}
                        style={[
                          styles.valueInput,
                          {
                            borderColor: errorField === 'v1' ? '#ef4444' : colors.inputBorder,
                            color: colors.inputText,
                            backgroundColor: colors.inputBg,
                          },
                        ]}
                        keyboardType="numeric"
                        value={v}
                        onChangeText={(text) => { setV(text); setWarning(null); setErrorField(null); }}
                        placeholder={config.range ? String(config.range[0]) : '0'}
                        placeholderTextColor={colors.placeholder}
                        autoFocus={true}
                      />
                    </View>
                    <View style={[styles.valueInputWrap, { flex: 0, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 12 }]}>
                      <Text style={[styles.slashSep, { color: colors.slashText, fontSize: 24, fontWeight: '700' }]}>/</Text>
                    </View>
                    <View style={styles.valueInputWrap}>
                      <Text style={[styles.inputSubLabel, { color: colors.subtitle }]}>
                        {config.secondaryLabelVi ?? (lang === 'vi' ? 'Giá trị 2' : 'Value 2')}
                      </Text>
                      <TextInput
                        ref={inputV2Ref}
                        style={[
                          styles.valueInput,
                          {
                            borderColor: errorField === 'v2' ? '#ef4444' : colors.inputBorder,
                            color: colors.inputText,
                            backgroundColor: colors.inputBg,
                          },
                        ]}
                        keyboardType="numeric"
                        value={v2}
                        onChangeText={(text) => { setV2(text); setWarning(null); setErrorField(null); }}
                        placeholder={config.secondaryPlaceholder ?? (config.range ? String(config.range[0]) : '0')}
                        placeholderTextColor={colors.placeholder}
                      />
                    </View>
                  </>
                ) : (
                  <View style={styles.valueRow}>
                    <TextInput
                      style={[
                        styles.valueInput,
                        styles.valueInputLarge,
                        {
                          borderColor: warning ? '#ef4444' : colors.inputBorder,
                          color: colors.inputText,
                          backgroundColor: colors.inputBg,
                        },
                      ]}
                      keyboardType="numeric"
                      value={v}
                      onChangeText={(text) => { setV(text); setWarning(null); }}
                      placeholder={config.range ? `${config.range[0]}` : '0'}
                      placeholderTextColor={colors.placeholder}
                      autoFocus
                    />
                    <Text style={[styles.unitBadge, styles.unitBadgeLarge, { backgroundColor: `${config.accent}18`, color: config.accent }]}>
                      {lang === 'vi' ? config.unitVi : config.unitEn}
                    </Text>
                  </View>
                )}
              </View>

              {/* Unit badge for blood pressure */}
              {config.hasSecondary && (
                <View style={styles.bpUnitWrap}>
                  <Text style={[styles.bpUnitText, { color: colors.subtitle }]}>mmHg</Text>
                </View>
              )}
            </View>

            {/* ── Thời điểm đo (trong ngày) ── */}
            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionLabel, { color: colors.sectionLabel }]}>
                {lang === 'vi' ? 'Thời điểm đo' : 'When was this measured?'}
              </Text>

              <View style={styles.dateTimeRow}>
                {/* Date picker */}
                <Pressable
                  style={[styles.pickerBtn, { backgroundColor: colors.pickerBtnBg, borderColor: colors.pickerBtnBorder }]}
                  onPress={() => setShowDatePicker(true)}
                >
                  <MaterialIcons name="event" size={18} color={config.accent} />
                  <Text style={[styles.pickerBtnText, { color: colors.pickerText }]}>
                    {displayDate}
                  </Text>
                  <MaterialIcons name="keyboard-arrow-down" size={16} color={colors.closeIcon} />
                </Pressable>

                {/* Time picker */}
                <Pressable
                  style={[styles.pickerBtn, styles.pickerBtnTime, { backgroundColor: colors.pickerBtnBg, borderColor: colors.pickerBtnBorder }]}
                  onPress={() => setShowTimePicker(true)}
                >
                  <MaterialIcons name="schedule" size={18} color={config.accent} />
                  <Text style={[styles.pickerBtnText, { color: colors.pickerText }]}>
                    {displayTime}
                  </Text>
                  <MaterialIcons name="keyboard-arrow-down" size={16} color={colors.closeIcon} />
                </Pressable>
              </View>

              {/* Quick time adjustments */}
              <View style={styles.quickTimeRow}>
                {[
                  { label: '-15', suffix: lang === 'vi' ? 'phút' : 'min', delta: -15 },
                  { label: '-1', suffix: lang === 'vi' ? 'giờ' : 'hour', delta: -60 },
                  { label: '+15', suffix: lang === 'vi' ? 'phút' : 'min', delta: 15 },
                  { label: '+1', suffix: lang === 'vi' ? 'giờ' : 'hour', delta: 60 },
                ].map((item) => (
                  <Pressable
                    key={`${item.label}${item.suffix}`}
                    style={[styles.quickTimeBtn, { backgroundColor: colors.quickTimeBtnBg, borderColor: colors.quickTimeBtnBorder }]}
                    onPress={() => setTs((prev) => prev + item.delta * 60 * 1000)}
                  >
                    <Text style={[styles.quickTimeText, { color: colors.quickTimeText }]}>
                      {item.label} {item.suffix}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {/* ── Ghi chú ── */}
            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionLabel, { color: colors.sectionLabel }]}>
                {lang === 'vi' ? 'Ghi chú (tùy chọn)' : 'Note (optional)'}
              </Text>
              <TextInput
                style={[
                  styles.noteInput,
                  {
                    borderColor: colors.inputBorder,
                    color: colors.inputText,
                    backgroundColor: colors.inputBg,
                  },
                ]}
                value={note}
                onChangeText={setNote}
                placeholder={lang === 'vi' ? 'VD: Sau khi tập thể dục, lúc ăn sáng...' : 'e.g. After a walk, during breakfast...'}
                placeholderTextColor={colors.placeholder}
                multiline
                textAlignVertical="top"
              />
            </View>

            {/* Source indicator */}
            <View style={styles.sheetSourceRow}>
              <View style={[styles.srcDotSm, { backgroundColor: getOrCreateSourceConfig('MANUAL_ENTRY').color }]} />
              <Text style={[styles.sheetSourceText, { color: colors.subtitle }]}>
                {lang === 'vi' ? 'Nguồn: Nhập tay' : 'Source: Manual Entry'}
              </Text>
            </View>
          </ScrollView>

          {/* Actions */}
          <View
            style={[
              styles.sheetActions,
              {
                borderTopColor: colors.actionsBorder,
                paddingBottom: Math.max(insets.bottom + 28, 44),
              },
            ]}
          >
            <Pressable
              style={[styles.btnCancel, { borderColor: colors.cancelBtnBorder }]}
              onPress={onClose}
            >
              <Text style={[styles.btnCancelText, { color: colors.cancelText }]}>
                {lang === 'vi' ? 'Hủy' : 'Cancel'}
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.btnSave,
                { backgroundColor: saving ? `${config.accent}80` : config.accent },
              ]}
              onPress={handleSave}
              disabled={saving || saved}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : saved ? (
                <>
                  <MaterialIcons name="check" size={18} color="#fff" />
                  <Text style={styles.btnSaveText}>{lang === 'vi' ? 'Đã lưu' : 'Saved'}</Text>
                </>
              ) : (
                <>
                  <MaterialIcons name="check" size={18} color="#fff" />
                  <Text style={styles.btnSaveText}>{lang === 'vi' ? 'Lưu' : 'Save'}</Text>
                </>
              )}
            </Pressable>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>

      {/* Date Picker Modal */}
        {showDatePicker && (
          <Modal transparent visible animationType="fade">
            <Pressable
              style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center' }}
              onPress={() => setShowDatePicker(false)}
            >
              <View style={[styles.pickerModal, { backgroundColor: colors.modalBg }]}>
                <View style={[styles.pickerModalHeader, { borderBottomColor: colors.modalBorder }]}>
                  <Text style={[styles.pickerModalTitle, { color: colors.title }]}>
                    {lang === 'vi' ? 'Chọn ngày' : 'Select date'}
                  </Text>
                  <Pressable onPress={() => setShowDatePicker(false)}>
                    <MaterialIcons name="close" size={20} color={colors.subtitle} />
                  </Pressable>
                </View>
                <DateTimePicker
                  value={new Date(ts)}
                  mode="date"
                  display="spinner"
                  onChange={(event: unknown, date: Date | undefined) => { if (date) pickDate(date); }}
                  maximumDate={new Date()}
                  minimumDate={(() => {
                    const d = new Date();
                    d.setDate(d.getDate() - 365);
                    return d;
                  })()}
                  themeVariant={isDark ? 'dark' : 'light'}
                  style={{ height: 200 }}
                />
              </View>
            </Pressable>
          </Modal>
        )}

        {/* Time Picker Modal */}
        {showTimePicker && (
          <Modal transparent visible animationType="fade">
            <Pressable
              style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center' }}
              onPress={() => setShowTimePicker(false)}
            >
              <View style={[styles.pickerModal, { backgroundColor: colors.modalBg }]}>
                <View style={[styles.pickerModalHeader, { borderBottomColor: colors.modalBorder }]}>
                  <Text style={[styles.pickerModalTitle, { color: colors.title }]}>
                    {lang === 'vi' ? 'Chọn giờ' : 'Select time'}
                  </Text>
                  <Pressable onPress={() => setShowTimePicker(false)}>
                    <MaterialIcons name="close" size={20} color={colors.subtitle} />
                  </Pressable>
                </View>
                <DateTimePicker
                  value={new Date(ts)}
                  mode="time"
                  display="spinner"
                  onChange={(event: unknown, date: Date | undefined) => { if (date) pickTime(date); }}
                  minuteInterval={1}
                  themeVariant={isDark ? 'dark' : 'light'}
                  style={{ height: 200 }}
                />
              </View>
            </Pressable>
          </Modal>
        )}

        {/* Save Confirmation Modal */}
        {showConfirm && (
          <Modal transparent visible animationType="fade">
            <Pressable
              style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center' }}
              onPress={() => setShowConfirm(false)}
            >
              <View style={[styles.confirmModal, { backgroundColor: colors.confirmModalBg }]}>
                <View style={[styles.confirmModalIcon, { backgroundColor: `${config.accent}18` }]}>
                  <MaterialIcons name="edit-note" size={28} color={config.accent} />
                </View>
                <Text style={[styles.confirmModalTitle, { color: colors.title }]}>
                  {lang === 'vi' ? 'Xác nhận lưu?' : 'Confirm save?'}
                </Text>
                <Text style={[styles.confirmModalBody, { color: colors.confirmBodyText }]}>
                  {lang === 'vi'
                    ? `Lưu ${v}${config.unitVi} ${v2 ? `/${v2}${config.unitVi} ` : ''}lúc ${displayDate}, ${displayTime}?`
                    : `Save ${v}${config.unitEn}${v2 ? `/${v2}${config.unitEn} ` : ''}at ${displayDate}, ${displayTime}?`}
                </Text>
                <View style={styles.confirmModalActions}>
                  <Pressable
                    style={[styles.confirmBtnCancel, { borderColor: colors.confirmBtnCancelBorder }]}
                    onPress={() => setShowConfirm(false)}
                  >
                    <Text style={[styles.confirmBtnCancelText, { color: colors.cancelText }]}>
                      {lang === 'vi' ? 'Hủy' : 'Cancel'}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[styles.confirmBtnSave, { backgroundColor: config.accent }]}
                    onPress={confirmSave}
                  >
                    <Text style={styles.confirmBtnSaveText}>{lang === 'vi' ? 'Lưu' : 'Save'}</Text>
                  </Pressable>
                </View>
              </View>
            </Pressable>
          </Modal>
        )}
    </Modal>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    maxHeight: '92%',
    paddingHorizontal: 20,
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 24, elevation: 20,
  },
  sheetHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#cbd5e1', alignSelf: 'center', marginBottom: 12, marginTop: 4 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  sheetHeaderText: { flex: 1 },
  sheetIconWrap: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
  sheetSubtitle: { fontSize: 13, fontWeight: '500', marginTop: 2 },
  sheetClose: { padding: 4 },
  sheetScroll: { maxHeight: 500 },
  sheetScrollContent: { paddingBottom: 8 },
  sheetSourceRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  sheetSourceText: { fontSize: 11, fontWeight: '600' },
  sheetActions: {
    flexDirection: 'row', gap: 10, marginTop: 16,
    borderTopWidth: 1, paddingTop: 16,
    paddingHorizontal: 4,
  },
  btnCancel: {
    flex: 1, borderWidth: 1.5, borderRadius: 14,
    paddingVertical: 14, alignItems: 'center',
  },
  btnCancelText: { fontSize: 15, fontWeight: '700' },
  btnSave: {
    flex: 2, flexDirection: 'row', borderRadius: 14,
    paddingVertical: 14, alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  btnSaveText: { fontSize: 15, fontWeight: '800', color: '#fff' },

  // Sheet sections
  sectionBlock: { marginBottom: 20 },
  sectionLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 10 },

  // Value inputs
  valueInputsRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  valueInputWrap: { flex: 1 },
  inputSubLabel: { fontSize: 10, fontWeight: '600', marginBottom: 4, marginLeft: 2 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  valueInput: {
    flex: 1, borderWidth: 1.5, borderRadius: 14,
    paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, fontWeight: '700',
  },
  valueInputLarge: {
    fontSize: 28, fontWeight: '800',
    paddingHorizontal: 18, paddingVertical: 14,
  },
  slashSep: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  slashText: { fontSize: 16, fontWeight: '700' },
  unitBadge: {
    borderRadius: 10, backgroundColor: '#f1f5f9',
    paddingHorizontal: 12, paddingVertical: 8,
    fontSize: 13, fontWeight: '700', color: '#64748b',
  },
  unitBadgeLarge: { fontSize: 15, fontWeight: '800', paddingHorizontal: 14, paddingVertical: 10 },
  bpUnitWrap: { alignItems: 'center', marginTop: 8 },
  bpUnitText: { fontSize: 13, fontWeight: '600' },

  // Date / Time pickers
  dateTimeRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  pickerBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1.5, borderRadius: 14,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  pickerBtnTime: { flex: 0.7 },
  pickerBtnText: { flex: 1, fontSize: 15, fontWeight: '600' },
  quickTimeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  quickTimeBtn: {
    borderRadius: 999, borderWidth: 1,
    paddingHorizontal: 12, paddingVertical: 6,
  },
  quickTimeText: { fontSize: 11, fontWeight: '700' },

  // Note
  noteInput: {
    borderWidth: 1.5, borderRadius: 14,
    paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 15, fontWeight: '500',
    minHeight: 72,
  },

  // Warning
  warningBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
    marginBottom: 16,
  },
  warningText: { fontSize: 13, fontWeight: '600', flex: 1 },

  // Source dot
  srcDotSm: { width: 7, height: 7, borderRadius: 3.5 },

  // Picker modal
  pickerModal: {
    borderRadius: 20, width: '88%', overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 20, elevation: 20,
  },
  pickerModalHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 14,
    borderBottomWidth: 1,
  },
  pickerModalTitle: { fontSize: 16, fontWeight: '700' },

  // Confirm modal
  confirmModal: {
    borderRadius: 20, width: '85%', padding: 24,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 20, elevation: 20,
    alignItems: 'center',
  },
  confirmModalIcon: {
    width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    marginBottom: 12,
  },
  confirmModalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 8 },
  confirmModalBody: { fontSize: 14, fontWeight: '500', textAlign: 'center', marginBottom: 20, lineHeight: 20 },
  confirmModalActions: { flexDirection: 'row', gap: 10, width: '100%' },
  confirmBtnCancel: {
    flex: 1, borderWidth: 1.5, borderRadius: 14, paddingVertical: 13, alignItems: 'center',
  },
  confirmBtnCancelText: { fontSize: 15, fontWeight: '700' },
  confirmBtnSave: {
    flex: 1, borderRadius: 14, paddingVertical: 13, alignItems: 'center',
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 8, elevation: 4,
  },
  confirmBtnSaveText: { fontSize: 15, fontWeight: '800', color: '#fff' },
});

export default ManualEntrySheet;
