/**
 * GoalModal - Đặt mục tiêu cho metric nhóm hoạt động
 */

import { useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { updateDailyGoal } from '@/shared/vitals/native/MetricConfigService';

interface GoalModalProps {
  visible: boolean;
  onClose: () => void;
  onSave?: () => void;
  metricKey: string;
  metricLabel: string;
  accentColor: string;
  unit: string;
  currentGoal?: number;
  presets?: number[];
  lang?: 'vi' | 'en';
}

export const GoalModal: React.FC<GoalModalProps> = ({
  visible,
  onClose,
  onSave,
  metricKey,
  metricLabel,
  accentColor,
  unit,
  currentGoal,
  presets,
  lang = 'vi',
}) => {
  const isDark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const [goalValue, setGoalValue] = useState(currentGoal?.toString() ?? '');

  useEffect(() => {
    if (visible) {
      setGoalValue(currentGoal?.toString() ?? '');
    }
  }, [visible, currentGoal]);

  const handleSave = async () => {
    const goalNum = parseFloat(goalValue);

    try {
      await updateDailyGoal(metricKey, isNaN(goalNum) ? null : goalNum);
    } catch (error) {
      console.error('[Goal] Failed to save to native DB:', error);
    }

    Keyboard.dismiss();
    onClose();
    onSave?.();
  };

  const colors = {
    overlay:        'rgba(0,0,0,0.6)',
    modalBg:        isDark ? '#0f1b2d' : '#f8fafc',
    title:          isDark ? '#e8edf3' : '#0f172a',
    subtitle:       accentColor,
    description:    isDark ? '#94a3b8' : '#64748b',
    inputBg:        isDark ? '#162032' : '#f1f5f9',
    inputText:      isDark ? '#e8edf3' : '#0f172a',
    placeholder:    isDark ? '#5a7a99' : '#94a3b8',
    closeIcon:      isDark ? '#5a7a99' : '#94a3b8',
    handle:         isDark ? '#334155' : '#e2e8f0',
    presetBtnBg:    isDark ? '#162032' : '#f1f5f9',
    cancelBorder:   isDark ? '#1e3a5f' : '#e2e8f0',
    cancelText:     isDark ? '#94a3b8' : '#64748b',
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.container, { backgroundColor: colors.overlay }]}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View
          style={[
            styles.modal,
            { backgroundColor: colors.modalBg, paddingBottom: Math.max(insets.bottom, 24) },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.handle }]} />

          <View style={styles.header}>
            <View style={[styles.iconWrap, { backgroundColor: accentColor }]}>
              <MaterialIcons name="flag" size={24} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.title }]}>
                {lang === 'vi' ? 'Đặt mục tiêu' : 'Set Goal'}
              </Text>
              <Text style={[styles.subtitle, { color: colors.subtitle }]}>{metricLabel}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8}>
              <MaterialIcons name="close" size={24} color={colors.closeIcon} />
            </Pressable>
          </View>

          <Text style={[styles.description, { color: colors.description }]}>
            {lang === 'vi'
              ? 'Đặt mục tiêu hàng ngày để theo dõi tiến độ và nhận thông báo khi đạt được.'
              : 'Set a daily goal to track progress and receive notifications when achieved.'}
          </Text>

          <View style={[styles.inputWrap, { backgroundColor: colors.inputBg }]}>
            <TextInput
              style={[styles.input, { color: colors.inputText }]}
              value={goalValue}
              onChangeText={setGoalValue}
              keyboardType="number-pad"
              placeholder="0"
              placeholderTextColor={colors.placeholder}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleSave}
            />
            <Text style={[styles.unitText, { color: accentColor }]}>{unit}</Text>
          </View>

          {presets && presets.length > 0 && (
            <View style={styles.presets}>
              {presets.map((preset) => (
                <Pressable
                  key={preset}
                  style={[
                    styles.presetBtn,
                    { borderColor: accentColor, backgroundColor: colors.presetBtnBg },
                  ]}
                  onPress={() => setGoalValue(String(preset))}
                >
                  <Text style={[styles.presetText, { color: accentColor }]}>{preset}</Text>
                </Pressable>
              ))}
            </View>
          )}

          <View style={styles.actions}>
            <Pressable
              style={[styles.cancelBtn, { borderColor: colors.cancelBorder }]}
              onPress={onClose}
            >
              <Text style={[styles.cancelBtnText, { color: colors.cancelText }]}>
                {lang === 'vi' ? 'Hủy' : 'Cancel'}
              </Text>
            </Pressable>
            <Pressable style={[styles.saveBtn, { backgroundColor: accentColor }]} onPress={handleSave}>
              <Text style={styles.saveBtnText}>{lang === 'vi' ? 'Lưu' : 'Save'}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  modal: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  description: {
    fontSize: 13,
    marginBottom: 20,
    lineHeight: 18,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    paddingHorizontal: 24,
    paddingVertical: 20,
    marginBottom: 16,
    gap: 12,
  },
  input: {
    fontSize: 40,
    fontWeight: '700',
    textAlign: 'center',
    minWidth: 120,
  },
  unitText: {
    fontSize: 18,
    fontWeight: '600',
  },
  presets: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 24,
  },
  presetBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  presetText: {
    fontSize: 14,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  saveBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  saveBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#fff',
  },
});

export default GoalModal;
