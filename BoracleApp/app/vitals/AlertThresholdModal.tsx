/**
 * AlertThresholdModal - Cấu hình ngưỡng cảnh báo cho metric
 */

import { useEffect, useRef, useState } from 'react';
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
import { updateBaseline } from './native/MetricConfigService';

interface AlertThresholdModalProps {
  visible: boolean;
  onClose: () => void;
  onSave?: () => void;
  metricKey: string;
  metricLabel: string;
  accentColor: string;
  currentBaselineMin?: number;
  currentBaselineMax?: number;
  lang?: 'vi' | 'en';
}

export const AlertThresholdModal: React.FC<AlertThresholdModalProps> = ({
  visible,
  onClose,
  onSave,
  metricKey,
  metricLabel,
  accentColor,
  currentBaselineMin,
  currentBaselineMax,
  lang = 'vi',
}) => {
  const isDark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const [minValue, setMinValue] = useState(currentBaselineMin?.toString() ?? '');
  const [maxValue, setMaxValue] = useState(currentBaselineMax?.toString() ?? '');
  const maxInputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (visible) {
      setMinValue(currentBaselineMin?.toString() ?? '');
      setMaxValue(currentBaselineMax?.toString() ?? '');
    }
  }, [visible, currentBaselineMin, currentBaselineMax]);

  const handleSave = async () => {
    const minNum = parseFloat(minValue);
    const maxNum = parseFloat(maxValue);
    console.log('[AlertThreshold] Save:', { metricKey, minValue: minNum, maxValue: maxNum });

    // Save to native database
    try {
      await updateBaseline(
        metricKey,
        isNaN(minNum) ? null : minNum,
        isNaN(maxNum) ? null : maxNum
      );
      console.log('[AlertThreshold] Saved to native DB:', metricKey, minNum, maxNum);
    } catch (error) {
      console.error('[AlertThreshold] Failed to save to native DB:', error);
    }

    Keyboard.dismiss();
    onClose();

    // Notify parent to refresh config
    if (onSave) {
      onSave();
    }
  };

  const colors = {
    overlay: 'rgba(0,0,0,0.6)',
    modalBg: isDark ? '#0f1b2d' : '#f8fafc',
    title: isDark ? '#e8edf3' : '#0f172a',
    subtitle: accentColor,
    description: isDark ? '#94a3b8' : '#64748b',
    inputLabel: isDark ? '#5a7a99' : '#94a3b8',
    inputBg: isDark ? '#162032' : '#f1f5f9',
    inputText: isDark ? '#e8edf3' : '#0f172a',
    placeholder: isDark ? '#5a7a99' : '#94a3b8',
    closeIcon: isDark ? '#5a7a99' : '#94a3b8',
    handle: isDark ? '#334155' : '#e2e8f0',
    cancelBtnBorder: isDark ? '#1e3a5f' : '#e2e8f0',
    cancelText: isDark ? '#94a3b8' : '#64748b',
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
        <View style={[styles.modal, { backgroundColor: colors.modalBg, paddingBottom: Math.max(insets.bottom, 24) }]}>
          <View style={[styles.handle, { backgroundColor: colors.handle }]} />

          <View style={styles.header}>
            <View style={[styles.iconWrap, { backgroundColor: accentColor }]}>
              <MaterialIcons name="notifications-active" size={24} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.title }]}>
                {lang === 'vi' ? 'Cấu hình cảnh báo' : 'Alert Configuration'}
              </Text>
              <Text style={[styles.subtitle, { color: colors.subtitle }]}>{metricLabel}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8}>
              <MaterialIcons name="close" size={24} color={colors.closeIcon} />
            </Pressable>
          </View>

          <Text style={[styles.description, { color: colors.description }]}>
            {lang === 'vi'
              ? 'Đặt ngưỡng bình thường để nhận cảnh báo khi giá trị nằm ngoài phạm vi này.'
              : 'Set normal thresholds to receive alerts when values fall outside this range.'}
          </Text>

          <View style={styles.inputRow}>
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.inputLabel }]}>
                {lang === 'vi' ? 'Tối thiểu' : 'Minimum'}
              </Text>
              <View style={[styles.inputWrap, { backgroundColor: colors.inputBg }]}>
                <TextInput
                  style={[styles.input, { color: colors.inputText }]}
                  value={minValue}
                  onChangeText={setMinValue}
                  keyboardType="numeric"
                  placeholder="Min"
                  placeholderTextColor={colors.placeholder}
                  returnKeyType="next"
                  onSubmitEditing={() => maxInputRef.current?.focus()}
                />
              </View>
            </View>

            <MaterialIcons name="remove" size={20} color={colors.inputLabel} style={{ marginTop: 36 }} />

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.inputLabel }]}>
                {lang === 'vi' ? 'Tối đa' : 'Maximum'}
              </Text>
              <View style={[styles.inputWrap, { backgroundColor: colors.inputBg }]}>
                <TextInput
                  ref={maxInputRef}
                  style={[styles.input, { color: colors.inputText }]}
                  value={maxValue}
                  onChangeText={setMaxValue}
                  keyboardType="numeric"
                  placeholder="Max"
                  placeholderTextColor={colors.placeholder}
                  returnKeyType="done"
                  onSubmitEditing={handleSave}
                />
              </View>
            </View>
          </View>

          <View style={styles.actions}>
            <Pressable style={[styles.cancelBtn, { borderColor: colors.cancelBtnBorder }]} onPress={onClose}>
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
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    marginBottom: 24,
  },
  inputGroup: {
    flex: 1,
    alignItems: 'center',
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },
  inputWrap: {
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    width: '100%',
  },
  input: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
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

export default AlertThresholdModal;
