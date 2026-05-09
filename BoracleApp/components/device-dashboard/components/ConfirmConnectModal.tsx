import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

export interface DiscoveredDevice {
  id: string;
  name: string;
  rssi?: number;
}

export interface ConfirmConnectModalProps {
  visible: boolean;
  device: DiscoveredDevice | null;
  onConfirm: () => void;
  onCancel: () => void;
  theme: {
    accent: string;
    divider: string;
    textPrimary: string;
    textSecondary: string;
    chipBg: string;
    cardBackground: string;
  };
  language?: string;
}

export function ConfirmConnectModal({
  visible,
  device,
  onConfirm,
  onCancel,
  theme,
  language = 'en',
}: ConfirmConnectModalProps) {
  const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.overlay} onPress={onCancel}>
        <Pressable style={[styles.container, { backgroundColor: theme.cardBackground }]} onPress={(e) => e.stopPropagation()}>
          <View style={[styles.iconContainer, { backgroundColor: theme.accent + '20' }]}>
            <MaterialIcons name="bluetooth-connected" size={40} color={theme.accent} />
          </View>
          <Text style={[styles.title, { color: theme.textPrimary }]}>
            {tr('Kết nối thiết bị', 'Connect Device')}
          </Text>
          {device && (
            <View style={[styles.deviceInfo, { backgroundColor: theme.chipBg }]}>
              <Text style={[styles.deviceName, { color: theme.textPrimary }]}>
                {device.name || device.id}
              </Text>
              {device.rssi !== undefined && (
                <Text style={[styles.rssi, { color: theme.textSecondary }]}>
                  RSSI: {device.rssi} dBm
                </Text>
              )}
            </View>
          )}
          <Text style={[styles.message, { color: theme.textSecondary }]}>
            {tr(
              'Thiết bị sẽ được thử kết nối. Vui lòng đảm bảo thiết bị đang ở chế độ pairing.',
              'The device will attempt to connect. Please ensure the device is in pairing mode.'
            )}
          </Text>
          <View style={styles.buttons}>
            <Pressable
              style={[styles.btn, styles.cancelBtn, { borderColor: theme.divider }]}
              onPress={onCancel}
            >
              <Text style={[styles.cancelText, { color: theme.textSecondary }]}>
                {tr('Hủy', 'Cancel')}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.btn, styles.confirmBtn, { backgroundColor: theme.accent }]}
              onPress={onConfirm}
            >
              <MaterialIcons name="link" size={18} color="#fff" />
              <Text style={[styles.confirmText, { color: '#fff' }]}>
                {tr('Kết nối', 'Connect')}
              </Text>
            </Pressable>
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
  deviceInfo: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    marginBottom: 12,
    alignItems: 'center',
  },
  deviceName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  rssi: {
    fontSize: 12,
  },
  message: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  buttons: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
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
    flexDirection: 'row',
    gap: 6,
  },
  confirmText: {
    fontSize: 16,
    fontWeight: '600',
  },
});
