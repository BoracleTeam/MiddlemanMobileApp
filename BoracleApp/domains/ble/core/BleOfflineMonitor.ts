/**
 * BleOfflineMonitor
 * 
 * Module kiểm tra trạng thái kết nối Bluetooth/thiết bị
 * và tự động kích hoạt Local Notification khi mất kết nối
 * 
 * Sử dụng NativeBleService thay vì BleManager của ble-plx
 */

import { Platform, AppState, AppStateStatus } from 'react-native';
import * as ExpoNotifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeBleService, onBleStateChanged, type BleDevice } from './NativeBleService';

// Android notification channels
const BLE_ALERT_CHANNEL_ID = 'boracle_ble_alerts';
const BLE_ALERT_CHANNEL_NAME = 'BLE Connection Alerts';

interface DeviceConnectionState {
  deviceId: string;
  deviceName: string;
  lastConnected: number;
  isConnected: boolean;
}

interface BleMonitorConfig {
  checkIntervalMs: number;
  enableOfflineAlerts: boolean;
  alertCooldownMs: number;
}

const DEFAULT_CONFIG: BleMonitorConfig = {
  checkIntervalMs: 30000, // 30 seconds
  enableOfflineAlerts: true,
  alertCooldownMs: 300000, // 5 minutes between alerts
};

const CONNECTION_STATE_KEY = 'BLE_MONITOR_CONNECTION_STATE';
const LAST_ALERT_KEY = 'BLE_MONITOR_LAST_ALERT';

export class BleOfflineMonitor {
  private static instance: BleOfflineMonitor;
  private config: BleMonitorConfig;
  private checkInterval: ReturnType<typeof setInterval> | null = null;
  private appStateSubscription: ReturnType<typeof AppState.addEventListener> | null = null;
  private monitoredDevices: Map<string, DeviceConnectionState> = new Map();
  private isMonitoring = false;
  private isInitialized = false;
  private unsubscribe: (() => void) | null = null;

  private constructor(config: Partial<BleMonitorConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  static getInstance(config?: Partial<BleMonitorConfig>): BleOfflineMonitor {
    if (!BleOfflineMonitor.instance) {
      BleOfflineMonitor.instance = new BleOfflineMonitor(config);
    }
    return BleOfflineMonitor.instance;
  }

  async initialize(): Promise<void> {
    if (this.isInitialized) return;
    this.isInitialized = true;

    if (Platform.OS === 'android') {
      await this.setupNotificationChannel();
    }

    await this.restoreConnectionState();

    // Subscribe to BLE state changes
    const unsubState = onBleStateChanged((devices: BleDevice[]) => {
      for (const device of devices) {
        const state = this.monitoredDevices.get(device.id);
        if (state) {
          const wasConnected = state.isConnected;
          const isNowConnected = (device as any).connectionState === 'CONNECTED' || device.status === 'stable';
          
          if (wasConnected !== isNowConnected) {
            this.updateDeviceConnection(device.id, isNowConnected);
          }
        }
      }
    });

    console.log('[BleOfflineMonitor] Initialized');
  }

  private async setupNotificationChannel(): Promise<void> {
    if (Platform.OS !== 'android') return;

    try {
      await ExpoNotifications.setNotificationChannelAsync(BLE_ALERT_CHANNEL_ID, {
        name: BLE_ALERT_CHANNEL_NAME,
        importance: ExpoNotifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 500, 200, 500],
        enableVibrate: true,
        lockscreenVisibility: ExpoNotifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd: true,
      });
      console.log('[BleOfflineMonitor] Android notification channel created');
    } catch (error) {
      console.warn('[BleOfflineMonitor] Failed to setup notification channel:', error);
    }
  }

  private async saveConnectionState(): Promise<void> {
    try {
      const state = Array.from(this.monitoredDevices.entries());
      await AsyncStorage.setItem(CONNECTION_STATE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn('[BleOfflineMonitor] Failed to save connection state:', error);
    }
  }

  private async restoreConnectionState(): Promise<void> {
    try {
      const saved = await AsyncStorage.getItem(CONNECTION_STATE_KEY);
      if (saved) {
        const state = JSON.parse(saved) as [string, DeviceConnectionState][];
        this.monitoredDevices = new Map(state);
      }
    } catch (error) {
      console.warn('[BleOfflineMonitor] Failed to restore connection state:', error);
    }
  }

  private async getLastAlertTime(): Promise<number> {
    try {
      const saved = await AsyncStorage.getItem(LAST_ALERT_KEY);
      return saved ? parseInt(saved, 10) : 0;
    } catch {
      return 0;
    }
  }

  private async saveLastAlertTime(): Promise<void> {
    try {
      await AsyncStorage.setItem(LAST_ALERT_KEY, Date.now().toString());
    } catch (error) {
      console.warn('[BleOfflineMonitor] Failed to save last alert time:', error);
    }
  }

  registerDevice(deviceId: string, deviceName: string): void {
    const existing = this.monitoredDevices.get(deviceId);
    this.monitoredDevices.set(deviceId, {
      deviceId,
      deviceName: deviceName || 'Unknown Device',
      lastConnected: existing?.lastConnected || Date.now(),
      isConnected: existing?.isConnected || false,
    });
    this.saveConnectionState();
    console.log(`[BleOfflineMonitor] Registered device: ${deviceName} (${deviceId})`);
  }

  updateDeviceConnection(deviceId: string, isConnected: boolean): void {
    const device = this.monitoredDevices.get(deviceId);
    if (!device) return;

    const wasConnected = device.isConnected;
    device.isConnected = isConnected;
    device.lastConnected = Date.now();

    this.saveConnectionState();

    if (wasConnected && !isConnected) {
      console.log(`[BleOfflineMonitor] Device disconnected: ${device.deviceName}`);
      void this.onDeviceDisconnected(deviceId);
    }

    if (!wasConnected && isConnected) {
      console.log(`[BleOfflineMonitor] Device reconnected: ${device.deviceName}`);
      this.onDeviceReconnected(deviceId);
    }
  }

  unregisterDevice(deviceId: string): void {
    this.monitoredDevices.delete(deviceId);
    this.saveConnectionState();
    console.log(`[BleOfflineMonitor] Unregistered device: ${deviceId}`);
  }

  private async onDeviceDisconnected(deviceId: string): Promise<void> {
    if (!this.config.enableOfflineAlerts) return;

    const device = this.monitoredDevices.get(deviceId);
    if (!device) return;

    const lastAlert = await this.getLastAlertTime();
    const now = Date.now();
    if (now - lastAlert < this.config.alertCooldownMs) {
      console.log('[BleOfflineMonitor] Skipping alert - cooldown active');
      return;
    }

    await this.sendDisconnectionAlert(device);
    await this.saveLastAlertTime();
  }

  private async sendDisconnectionAlert(device: DeviceConnectionState): Promise<void> {
    try {
      await ExpoNotifications.scheduleNotificationAsync({
        content: {
          title: 'Device Disconnected',
          body: `Lost connection to ${device.deviceName}. Tap to reconnect.`,
          data: {
            type: 'DEVICE_DISCONNECTION',
            deviceId: device.deviceId,
            deviceName: device.deviceName,
            screen: 'Devices',
            params: JSON.stringify({ deviceId: device.deviceId }),
          },
          sound: true,
          priority: ExpoNotifications.AndroidNotificationPriority.HIGH,
          ...(Platform.OS === 'android' && {
            channelId: BLE_ALERT_CHANNEL_ID,
            autoDismiss: false,
            sticky: true,
          }),
        },
        trigger: null,
      });
      console.log('[BleOfflineMonitor] Disconnection alert sent');
    } catch (error) {
      console.warn('[BleOfflineMonitor] Failed to send disconnection alert:', error);
    }
  }

  private onDeviceReconnected(deviceId: string): void {
    console.log(`[BleOfflineMonitor] Device reconnected: ${deviceId}`);
  }

  startMonitoring(): void {
    if (this.isMonitoring) return;
    this.isMonitoring = true;

    console.log('[BleOfflineMonitor] Starting monitoring');

    this.appStateSubscription = AppState.addEventListener('change', this.handleAppStateChange);

    this.checkInterval = setInterval(() => {
      this.performConnectionCheck();
    }, this.config.checkIntervalMs);

    void this.performConnectionCheck();
  }

  stopMonitoring(): void {
    if (!this.isMonitoring) return;
    this.isMonitoring = false;

    console.log('[BleOfflineMonitor] Stopping monitoring');

    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }

    if (this.appStateSubscription) {
      this.appStateSubscription.remove();
      this.appStateSubscription = null;
    }
  }

  private handleAppStateChange = (nextAppState: AppStateStatus): void => {
    if (nextAppState === 'active') {
      console.log('[BleOfflineMonitor] App came to foreground - checking connections');
      void this.performConnectionCheck();
    }
  };

  private async performConnectionCheck(): Promise<void> {
    try {
      const devices = await NativeBleService.getDevices();
      const hasConnectedDevice = devices.some(d => (d as any).connectionState === 'CONNECTED' || d.status === 'stable');

      if (!hasConnectedDevice) {
        console.log('[BleOfflineMonitor] No connected devices');
        
        for (const [deviceId, device] of this.monitoredDevices) {
          if (device.isConnected) {
            this.updateDeviceConnection(deviceId, false);
          }
        }
      }
    } catch (error) {
      console.warn('[BleOfflineMonitor] Connection check failed:', error);
    }
  }

  getMonitoredDevices(): DeviceConnectionState[] {
    return Array.from(this.monitoredDevices.values());
  }

  isDeviceMonitored(deviceId: string): boolean {
    return this.monitoredDevices.has(deviceId);
  }

  updateConfig(config: Partial<BleMonitorConfig>): void {
    this.config = { ...this.config, ...config };
    console.log('[BleOfflineMonitor] Config updated:', this.config);
  }

  destroy(): void {
    this.stopMonitoring();
    this.monitoredDevices.clear();
    
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    
    BleOfflineMonitor.instance = undefined as any;
    console.log('[BleOfflineMonitor] Destroyed');
  }
}

export function getBleOfflineMonitor(config?: Partial<BleMonitorConfig>): BleOfflineMonitor {
  return BleOfflineMonitor.getInstance(config);
}

export function useBleOfflineMonitor() {
  const monitor = getBleOfflineMonitor();

  return {
    registerDevice: (deviceId: string, deviceName: string) => 
      monitor.registerDevice(deviceId, deviceName),
    unregisterDevice: (deviceId: string) => 
      monitor.unregisterDevice(deviceId),
    updateConnection: (deviceId: string, isConnected: boolean) => 
      monitor.updateDeviceConnection(deviceId, isConnected),
    getMonitoredDevices: () => monitor.getMonitoredDevices(),
    isDeviceMonitored: (deviceId: string) => 
      monitor.isDeviceMonitored(deviceId),
    startMonitoring: () => monitor.startMonitoring(),
    stopMonitoring: () => monitor.stopMonitoring(),
  };
}
