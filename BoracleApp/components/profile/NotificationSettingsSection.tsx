import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

import { useProfileTheme } from './useProfileTheme';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getNotificationPreferences,
  setNotificationPreferences,
  type NotificationPreferences,
} from '@/shared/preferences/NotificationPreferencesStore';

type NotificationSettingsSectionProps = {
  language: 'vi' | 'en';
};

type ToggleKey = keyof Pick<
  NotificationPreferences,
  'enabled' | 'healthAlerts' | 'criticalAlerts' | 'goalAlerts' | 'syncAlerts' | 'deviceAlerts' | 'quietHoursEnabled'
>;

type QuietPreset = {
  icon: keyof typeof MaterialIcons.glyphMap;
  title: string;
  subtitle: string;
  start: number;
  end: number;
};

function formatHour(hour: number) {
  return `${String(hour).padStart(2, '0')}:00`;
}

export function NotificationSettingsSection({ language }: NotificationSettingsSectionProps) {
  const ui = useProfileTheme();
  const tr = useCallback((vi: string, en: string) => language === 'vi' ? vi : en, [language]);
  const [prefs, setPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    getNotificationPreferences()
      .then((value) => {
        if (!alive) return;
        setPrefs(value);
        setLoaded(true);
      })
      .catch(() => {
        if (!alive) return;
        setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const persist = useCallback((next: NotificationPreferences) => {
    setPrefs(next);
    void setNotificationPreferences(next);
  }, []);

  const setToggle = useCallback((key: ToggleKey, value: boolean) => {
    persist({ ...prefs, [key]: value });
  }, [persist, prefs]);

  const setQuietPreset = useCallback((start: number, end: number) => {
    persist({ ...prefs, quietHoursEnabled: true, quietStartHour: start, quietEndHour: end });
  }, [persist, prefs]);

  const adjustHour = useCallback((key: 'quietStartHour' | 'quietEndHour', delta: number) => {
    const nextHour = (prefs[key] + delta + 24) % 24;
    persist({ ...prefs, quietHoursEnabled: true, [key]: nextHour });
  }, [persist, prefs]);

  const quietLabel = useMemo(
    () => `${formatHour(prefs.quietStartHour)} - ${formatHour(prefs.quietEndHour)}`,
    [prefs.quietEndHour, prefs.quietStartHour],
  );

  const quietPresets = useMemo<QuietPreset[]>(() => [
    {
      icon: 'hotel',
      title: tr('Ngủ đêm', 'Sleep'),
      subtitle: '22:00 - 07:00',
      start: 22,
      end: 7,
    },
    {
      icon: 'nightlight',
      title: tr('Ngủ sớm', 'Early rest'),
      subtitle: '21:00 - 06:00',
      start: 21,
      end: 6,
    },
    {
      icon: 'dark-mode',
      title: tr('Cú đêm', 'Late night'),
      subtitle: '00:00 - 08:00',
      start: 0,
      end: 8,
    },
    {
      icon: 'self-improvement',
      title: tr('Nghỉ trưa', 'Midday rest'),
      subtitle: '12:00 - 14:00',
      start: 12,
      end: 14,
    },
    {
      icon: 'do-not-disturb-on',
      title: tr('Tập trung', 'Focus'),
      subtitle: '09:00 - 12:00',
      start: 9,
      end: 12,
    },
    {
      icon: 'weekend',
      title: tr('Buổi tối', 'Evening'),
      subtitle: '20:00 - 23:00',
      start: 20,
      end: 23,
    },
  ], [tr]);

  const activeQuietPreset = useMemo(
    () => quietPresets.find((preset) => preset.start === prefs.quietStartHour && preset.end === prefs.quietEndHour),
    [prefs.quietEndHour, prefs.quietStartHour, quietPresets],
  );

  const Row = ({
    icon,
    title,
    subtitle,
    value,
    onValueChange,
    disabled,
  }: {
    icon: keyof typeof MaterialIcons.glyphMap;
    title: string;
    subtitle: string;
    value: boolean;
    onValueChange: (value: boolean) => void;
    disabled?: boolean;
  }) => (
    <View style={[styles.row, disabled && styles.disabledRow]}>
      <View style={[styles.rowIcon, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}>
        <MaterialIcons name={icon} size={18} color={disabled ? ui.textMuted : ui.primaryButton} />
      </View>
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: disabled ? ui.textMuted : ui.textPrimary }]}>{title}</Text>
        <Text style={[styles.rowSubtitle, { color: ui.textSecondary }]}>{subtitle}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: ui.switchOffTrack, true: '#bae6fd' }}
        thumbColor={value ? ui.primaryButton : ui.switchOffThumb}
      />
    </View>
  );

  return (
    <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      <View style={styles.headerRow}>
        <View>
          <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>
            {tr('Cài đặt thông báo', 'Notification Settings')}
          </Text>
          <Text style={[styles.sectionSubtitle, { color: ui.textSecondary }]}>
            {tr('Điều chỉnh cảnh báo sức khoẻ, mục tiêu và chế độ im lặng.', 'Tune health alerts, goal updates, and quiet hours.')}
          </Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: prefs.enabled ? '#dcfce7' : ui.inputBackground }]}>
          <MaterialIcons name={prefs.enabled ? 'notifications-active' : 'notifications-off'} size={14} color={prefs.enabled ? '#16a34a' : ui.textMuted} />
          <Text style={[styles.statusText, { color: prefs.enabled ? '#16a34a' : ui.textMuted }]}>
            {prefs.enabled ? tr('Bật', 'On') : tr('Tắt', 'Off')}
          </Text>
        </View>
      </View>

      <View style={[styles.masterRow, { backgroundColor: ui.inputBackground, borderColor: ui.chipBorder }]}>
        <View style={styles.masterText}>
          <Text style={[styles.masterTitle, { color: ui.textPrimary }]}>{tr('Cho phép thông báo Boracle', 'Allow Boracle notifications')}</Text>
          <Text style={[styles.masterSubtitle, { color: ui.textSecondary }]}>
            {tr('Tắt mục này sẽ ẩn toàn bộ cảnh báo trong app.', 'Turning this off hides all in-app alert categories.')}
          </Text>
        </View>
        <Switch
          value={prefs.enabled}
          onValueChange={(value) => setToggle('enabled', value)}
          disabled={!loaded}
          trackColor={{ false: ui.switchOffTrack, true: '#bae6fd' }}
          thumbColor={prefs.enabled ? ui.primaryButton : ui.switchOffThumb}
        />
      </View>

      <View style={[styles.divider, { backgroundColor: ui.divider }]} />

      <Row
        icon="monitor-heart"
        title={tr('Cảnh báo sức khoẻ', 'Health alerts')}
        subtitle={tr('Nhịp tim, SpO2, nhiệt độ bất thường.', 'Abnormal heart rate, SpO2, and temperature.')}
        value={prefs.healthAlerts}
        onValueChange={(value) => setToggle('healthAlerts', value)}
      />
      <Row
        icon="priority-high"
        title={tr('Luôn cho cảnh báo nghiêm trọng', 'Always allow critical alerts')}
        subtitle={tr('Cảnh báo đỏ vẫn hiện khi đang trong giờ im lặng.', 'Critical warnings still show during quiet hours.')}
        value={prefs.criticalAlerts}
        onValueChange={(value) => setToggle('criticalAlerts', value)}
        disabled={!prefs.healthAlerts}
      />
      <Row
        icon="emoji-events"
        title={tr('Mục tiêu hằng ngày', 'Daily goal updates')}
        subtitle={tr('Thông báo khi đạt bước chân hoặc năng lượng.', 'Show alerts when steps or calories goals are met.')}
        value={prefs.goalAlerts}
        onValueChange={(value) => setToggle('goalAlerts', value)}
      />
      <Row
        icon="sync"
        title={tr('Đồng bộ dữ liệu', 'Sync notifications')}
        subtitle={tr('Trạng thái upload, lỗi đồng bộ, hàng chờ offline.', 'Upload status, sync errors, and offline queue updates.')}
        value={prefs.syncAlerts}
        onValueChange={(value) => setToggle('syncAlerts', value)}
      />
      <Row
        icon="devices"
        title={tr('Thiết bị & nguồn dữ liệu', 'Devices and sources')}
        subtitle={tr('Thiết bị mất kết nối hoặc nguồn mới xuất hiện.', 'Disconnected devices or newly detected sources.')}
        value={prefs.deviceAlerts}
        onValueChange={(value) => setToggle('deviceAlerts', value)}
      />

      <View style={[styles.divider, { backgroundColor: ui.divider }]} />

      <Row
        icon="bedtime"
        title={tr('Giờ im lặng', 'Quiet hours')}
        subtitle={tr('Ẩn thông báo không khẩn cấp trong khoảng giờ đã chọn.', 'Hide non-critical alerts during the selected hours.')}
        value={prefs.quietHoursEnabled}
        onValueChange={(value) => setToggle('quietHoursEnabled', value)}
      />

      {prefs.quietHoursEnabled && (
        <View style={[styles.quietPanel, { backgroundColor: ui.inputBackground, borderColor: ui.chipBorder }]}>
          <View style={styles.quietHeader}>
            <View>
              <Text style={[styles.quietTitle, { color: ui.textPrimary }]}>{tr('Chế độ giờ im lặng', 'Quiet mode')}</Text>
              <Text style={[styles.quietSubtitle, { color: ui.textSecondary }]}>
                {activeQuietPreset?.title ?? tr('Tuỳ chỉnh', 'Custom')} · {quietLabel}
              </Text>
            </View>
            <View style={[styles.quietBadge, { backgroundColor: ui.chipActiveBackground, borderColor: ui.chipActiveBorder }]}>
              <MaterialIcons name="schedule" size={14} color={ui.primaryButton} />
              <Text style={[styles.quietValue, { color: ui.primaryButton }]}>{quietLabel}</Text>
            </View>
          </View>

          <View style={styles.presetGrid}>
            {quietPresets.map((preset) => {
              const active = preset.start === prefs.quietStartHour && preset.end === prefs.quietEndHour;
              return (
                <Pressable
                  key={`${preset.start}-${preset.end}`}
                  onPress={() => setQuietPreset(preset.start, preset.end)}
                  style={[
                    styles.presetCard,
                    {
                      borderColor: active ? ui.chipActiveBorder : ui.chipBorder,
                      backgroundColor: active ? ui.chipActiveBackground : ui.chipBackground,
                    },
                  ]}
                >
                  <View style={[styles.presetIcon, { backgroundColor: active ? ui.primaryButton : ui.inputBackground }]}>
                    <MaterialIcons name={preset.icon} size={17} color={active ? '#fff' : ui.textSecondary} />
                  </View>
                  <View style={styles.presetTextBlock}>
                    <Text style={[styles.presetTitle, { color: active ? ui.primaryButton : ui.textPrimary }]} numberOfLines={1}>
                      {preset.title}
                    </Text>
                    <Text style={[styles.presetTime, { color: ui.textSecondary }]}>{preset.subtitle}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          <View style={[styles.customPanel, { borderColor: ui.chipBorder, backgroundColor: ui.cardBackground }]}>
            <View style={styles.customHeader}>
              <MaterialIcons name="tune" size={16} color={ui.textSecondary} />
              <Text style={[styles.customTitle, { color: ui.textPrimary }]}>{tr('Chỉnh thủ công', 'Manual tuning')}</Text>
            </View>
            <View style={styles.hourBlock}>
              <Text style={[styles.hourLabel, { color: ui.textSecondary }]}>{tr('Bắt đầu', 'Start')}</Text>
              <View style={styles.stepper}>
                <Pressable onPress={() => adjustHour('quietStartHour', -1)} style={[styles.stepBtn, { backgroundColor: ui.chipBackground }]}>
                  <MaterialIcons name="remove" size={18} color={ui.textPrimary} />
                </Pressable>
                <Text style={[styles.hourValue, { color: ui.textPrimary }]}>{formatHour(prefs.quietStartHour)}</Text>
                <Pressable onPress={() => adjustHour('quietStartHour', 1)} style={[styles.stepBtn, { backgroundColor: ui.chipBackground }]}>
                  <MaterialIcons name="add" size={18} color={ui.textPrimary} />
                </Pressable>
              </View>
            </View>
            <View style={styles.hourBlock}>
              <Text style={[styles.hourLabel, { color: ui.textSecondary }]}>{tr('Kết thúc', 'End')}</Text>
              <View style={styles.stepper}>
                <Pressable onPress={() => adjustHour('quietEndHour', -1)} style={[styles.stepBtn, { backgroundColor: ui.chipBackground }]}>
                  <MaterialIcons name="remove" size={18} color={ui.textPrimary} />
                </Pressable>
                <Text style={[styles.hourValue, { color: ui.textPrimary }]}>{formatHour(prefs.quietEndHour)}</Text>
                <Pressable onPress={() => adjustHour('quietEndHour', 1)} style={[styles.stepBtn, { backgroundColor: ui.chipBackground }]}>
                  <MaterialIcons name="add" size={18} color={ui.textPrimary} />
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    borderRadius: 24,
    borderWidth: 1.5,
    gap: 14,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 14,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' },
  sectionTitle: { fontSize: 18, fontWeight: '800', letterSpacing: 0.3 },
  sectionSubtitle: { fontSize: 12, fontWeight: '600', marginTop: 4, lineHeight: 17, maxWidth: 250 },
  statusBadge: { minHeight: 28, borderRadius: 999, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5 },
  statusText: { fontSize: 11, fontWeight: '900' },
  masterRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, borderWidth: 1, padding: 14, gap: 12 },
  masterText: { flex: 1 },
  masterTitle: { fontSize: 14, fontWeight: '800' },
  masterSubtitle: { fontSize: 12, fontWeight: '600', marginTop: 3, lineHeight: 16 },
  divider: { height: 1, width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58 },
  disabledRow: { opacity: 0.85 },
  rowIcon: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 14, fontWeight: '800' },
  rowSubtitle: { fontSize: 12, fontWeight: '600', lineHeight: 16, marginTop: 2 },
  quietPanel: { borderRadius: 16, borderWidth: 1, padding: 12, gap: 12 },
  quietHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  quietTitle: { fontSize: 13, fontWeight: '800' },
  quietSubtitle: { fontSize: 12, fontWeight: '700', marginTop: 3 },
  quietBadge: { minHeight: 30, borderRadius: 999, borderWidth: 1, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5 },
  quietValue: { fontSize: 13, fontWeight: '900' },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetCard: { width: '48.6%', minHeight: 70, borderRadius: 14, borderWidth: 1, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 9 },
  presetIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  presetTextBlock: { flex: 1, minWidth: 0 },
  presetTitle: { fontSize: 12, fontWeight: '900' },
  presetTime: { fontSize: 11, fontWeight: '800', marginTop: 3 },
  customPanel: { borderRadius: 14, borderWidth: 1, padding: 12, gap: 10 },
  customHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  customTitle: { fontSize: 13, fontWeight: '900' },
  hourBlock: { gap: 6 },
  hourLabel: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  hourValue: { minWidth: 58, textAlign: 'center', fontSize: 14, fontWeight: '900' },
});
