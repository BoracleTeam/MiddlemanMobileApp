import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

export type AlertModalType = 'warning' | 'error' | 'info' | 'success';

export interface AlertModalProps {
  visible: boolean;
  type?: AlertModalType;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
  theme: {
    accent: string;
    danger?: string;
    warning?: string;
    success?: string;
    divider: string;
    textPrimary: string;
    textSecondary: string;
    chipBg: string;
    cardBackground: string;
  };
  language?: string;
}

const iconMap: Record<AlertModalType, { name: string; color?: string }> = {
  warning: { name: 'warning', color: '#F59E0B' },
  error: { name: 'error-outline', color: '#EF4444' },
  info: { name: 'info-outline', color: '#3B82F6' },
  success: { name: 'check-circle-outline', color: '#10B981' },
};

export function AlertModal({
  visible,
  type = 'info',
  title,
  message,
  confirmText,
  cancelText,
  onConfirm,
  onCancel,
  theme,
  language = 'en',
}: AlertModalProps) {
  const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);
  const icon = iconMap[type];
  const iconColor = icon.color || theme.accent;
  const hasCancel = cancelText !== undefined || onCancel !== undefined;
  const hasConfirm = confirmText !== undefined || onConfirm !== undefined;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.overlay} onPress={onCancel}>
        <Pressable style={[styles.container, { backgroundColor: theme.cardBackground }]} onPress={(e) => e.stopPropagation()}>
          <View style={[styles.iconContainer, { backgroundColor: iconColor + '20' }]}>
            <MaterialIcons name={icon.name as any} size={40} color={iconColor} />
          </View>
          <Text style={[styles.title, { color: theme.textPrimary }]}>
            {title}
          </Text>
          <Text style={[styles.message, { color: theme.textSecondary }]}>
            {message}
          </Text>
          <View style={[styles.buttons, hasCancel && styles.buttonsRow]}>
            {hasCancel && (
              <Pressable
                style={[styles.btn, styles.cancelBtn, { borderColor: theme.divider }]}
                onPress={onCancel}
              >
                <Text style={[styles.cancelText, { color: theme.textSecondary }]}>
                  {cancelText || tr('Hủy', 'Cancel')}
                </Text>
              </Pressable>
            )}
            {hasConfirm && (
              <Pressable
                style={[
                  styles.btn,
                  styles.confirmBtn,
                  { backgroundColor: iconColor },
                  hasCancel && styles.confirmBtnSecondary,
                ]}
                onPress={onConfirm}
              >
                <Text style={[styles.confirmText, { color: '#fff' }]}>
                  {confirmText || tr('Đồng ý', 'OK')}
                </Text>
              </Pressable>
            )}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  container: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 12,
    textAlign: 'center',
  },
  message: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 20,
  },
  buttons: {
    width: '100%',
    justifyContent: 'center',
  },
  buttonsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  btn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtn: {
    borderWidth: 1,
  },
  cancelText: {
    fontSize: 16,
    fontWeight: '600',
  },
  confirmBtn: {
    // backgroundColor set dynamically
  },
  confirmBtnSecondary: {
    flex: 1,
  },
  confirmText: {
    fontSize: 16,
    fontWeight: '600',
  },
});
