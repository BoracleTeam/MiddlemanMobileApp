/**
 * BleOfflineMonitor
 * 
 * Module riêng để kiểm tra trạng thái kết nối Bluetooth/thiết bị
 * và tự động kích hoạt Local Notification khi mất kết nối
 * 
 * Hoạt động OFFLINE - không cần thông qua Backend
 */

import { Platform, AppState, AppStateStatus } from 'react-native';
import * as ExpoNotifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BleManagerService } from './BleManagerService';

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

/**
 * BLE Offline Monitor Service
 * 
 * Features:
 * - Kiểm tra trạng thái kết nối BLE định kỳ
 * - Phát hiện mất kết nối thiết bị
 * - Tự động gửi Local Notification khi mất kết nối (offline capable)
 * - Cooldown để tránh spam notifications
 */
export class BleOfflineMonitor {
  private static instance: BleOfflineMonitor;
  private bleManager: BleManagerService;
  private config: BleMonitorConfig;
  private checkInterval: ReturnType<typeof setInterval> | null = null;
  private appStateSubscription: ReturnType<typeof AppState.addEventListener> | null = null;
  private monitoredDevices: Map<string, DeviceConnectionState> = new Map();
  private isMonitoring = false;
  private isInitialized = false;

  private constructor(config: Partial<BleMonitorConfig> = {}) {
    this.bleManager = new BleManagerService();
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  static getInstance(config?: Partial<BleMonitorConfig>): BleOfflineMonitor {
    if (!BleOfflineMonitor.instance) {
      BleOfflineMonitor.instance = new BleOfflineMonitor(config);
    }
    return BleOfflineMonitor.instance;
  }

  /**
   * Initialize BLE offline monitor
   * Must be called before startMonitoring
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) return;
    this.isInitialized = true;

    // Setup Android notification channel
    if (Platform.OS === 'android') {
      await this.setupNotificationChannel();
    }

    // Restore saved connection state
    await this.restoreConnectionState();

    console.log('[BleOfflineMonitor] Initialized');
  }

  /**
   * Setup Android notification channel for BLE alerts
   */
  private async setupNotificationChannel(): Promise<void> {
    if (Platform.OS !== 'android') return;

    try {
      // Health alerts channel - High priority
      await ExpoNotifications.setNotificationChannelAsync(BLE_ALERT_CHANNEL_ID, {
        name: BLE_ALERT_CHANNEL_NAME,
        importance: ExpoNotifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 500, 200, 500],
        sound: 'default',
        enableVibration: true,
        lockscreenVisibility: ExpoNotifications.AndroidVisibility.PUBLIC,
        bypassDnd: true, // Bypass Do Not Disturb for critical alerts
      });
      console.log('[BleOfflineMonitor] Android notification channel created');
    } catch (error) {
      console.warn('[BleOfflineMonitor] Failed to setup notification channel:', error);
    }
  }

  /**
   * Save connection state to AsyncStorage
   */
  private async saveConnectionState(): Promise<void> {
    try {
      const state = Array.from(this.monitoredDevices.entries());
      await AsyncStorage.setItem(CONNECTION_STATE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn('[BleOfflineMonitor] Failed to save connection state:', error);
    }
  }

  /**
   * Restore connection state from AsyncStorage
   */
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

  /**
   * Check last alert timestamp for cooldown
   */
  private async getLastAlertTime(): Promise<number> {
    try {
      const saved = await AsyncStorage.getItem(LAST_ALERT_KEY);
      return saved ? parseInt(saved, 10) : 0;
    } catch {
      return 0;
    }
  }

  /**
   * Save last alert timestamp
   */
  private async saveLastAlertTime(): Promise<void> {
    try {
      await AsyncStorage.setItem(LAST_ALERT_KEY, Date.now().toString());
    } catch (error) {
      console.warn('[BleOfflineMonitor] Failed to save last alert time:', error);
    }
  }

  /**
   * Register a device to monitor
   */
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

  /**
   * Update device connection status
   */
  updateDeviceConnection(deviceId: string, isConnected: boolean): void {
    const device = this.monitoredDevices.get(deviceId);
    if (!device) return;

    const wasConnected = device.isConnected;
    device.isConnected = isConnected;
    device.lastConnected = Date.now();

    // Save state
    this.saveConnectionState();

    // If device just disconnected, trigger alert
    if (wasConnected && !isConnected) {
      console.log(`[BleOfflineMonitor] Device disconnected: ${device.deviceName}`);
      this.onDeviceDisconnected(deviceId);
    }

    // If device reconnected, clear pending alerts
    if (!wasConnected && isConnected) {
      console.log(`[BleOfflineMonitor] Device reconnected: ${device.deviceName}`);
      this.onDeviceReconnected(deviceId);
    }
  }

  /**
   * Unregister a device from monitoring
   */
  unregisterDevice(deviceId: string): void {
    this.monitoredDevices.delete(deviceId);
    this.saveConnectionState();
    console.log(`[BleOfflineMonitor] Unregistered device: ${deviceId}`);
  }

  /**
   * Handle device disconnection - send local notification
   */
  private async onDeviceDisconnected(deviceId: string): Promise<void> {
    if (!this.config.enableOfflineAlerts) return;

    const device = this.monitoredDevices.get(deviceId);
    if (!device) return;

    // Check cooldown
    const lastAlert = await this.getLastAlertTime();
    const now = Date.now();
    if (now - lastAlert < this.config.alertCooldownMs) {
      console.log('[BleOfflineMonitor] Skipping alert - cooldown active');
      return;
    }

    // Send local notification
    await this.sendDisconnectionAlert(device);
    await this.saveLastAlertTime();
  }

  /**
   * Send local notification for device disconnection
   */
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
        trigger: null, // Immediate
      });
      console.log('[BleOfflineMonitor] Disconnection alert sent');
    } catch (error) {
      console.warn('[BleOfflineMonitor] Failed to send disconnection alert:', error);
    }
  }

  /**
   * Handle device reconnection - optionally clear notifications
   */
  private onDeviceReconnected(deviceId: string): void {
    // Optionally clear any pending disconnection notifications
    // This requires notification ID tracking which is complex
    // For now, just log it
    console.log(`[BleOfflineMonitor] Device reconnected: ${deviceId}`);
  }

  /**
   * Start monitoring BLE connection
   */
  startMonitoring(): void {
    if (this.isMonitoring) return;
    this.isMonitoring = true;

    console.log('[BleOfflineMonitor] Starting monitoring');

    // Subscribe to app state changes
    this.appStateSubscription = AppState.addEventListener('change', this.handleAppStateChange);

    // Start periodic check
    this.checkInterval = setInterval(() => {
      this.performConnectionCheck();
    }, this.config.checkIntervalMs);

    // Perform initial check
    this.performConnectionCheck();
  }

  /**
   * Stop monitoring BLE connection
   */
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

  /**
   * Handle app state changes - check connection when app comes to foreground
   */
  private handleAppStateChange = (nextAppState: AppStateStatus): void => {
    if (nextAppState === 'active') {
      console.log('[BleOfflineMonitor] App came to foreground - checking connections');
      this.performConnectionCheck();
    }
  };

  /**
   * Perform BLE connection check
   */
  private async performConnectionCheck(): Promise<void> {
    // Check if BLE is enabled
    const bleState = await this.bleManager.getState();
    
    if (bleState !== 'PoweredOn') {
      console.log(`[BleOfflineMonitor] BLE state: ${bleState}`);
      
      // Notify all monitored devices as disconnected
      for (const [deviceId, device] of this.monitoredDevices) {
        if (device.isConnected) {
          this.updateDeviceConnection(deviceId, false);
        }
      }
    }
  }

  /**
   * Get current monitored devices
   */
  getMonitoredDevices(): DeviceConnectionState[] {
    return Array.from(this.monitoredDevices.values());
  }

  /**
   * Check if a device is currently being monitored
   */
  isDeviceMonitored(deviceId: string): boolean {
    return this.monitoredDevices.has(deviceId);
  }

  /**
   * Update configuration
   */
  updateConfig(config: Partial<BleMonitorConfig>): void {
    this.config = { ...this.config, ...config };
    console.log('[BleOfflineMonitor] Config updated:', this.config);
  }

  /**
   * Cleanup and destroy monitor
   */
  destroy(): void {
    this.stopMonitoring();
    this.monitoredDevices.clear();
    this.bleManager.destroy();
    BleOfflineMonitor.instance = undefined as any;
    console.log('[BleOfflineMonitor] Destroyed');
  }
}

// Singleton getter
export function getBleOfflineMonitor(config?: Partial<BleMonitorConfig>): BleOfflineMonitor {
  return BleOfflineMonitor.getInstance(config);
}

/**
 * Hook to use BLE offline monitor in components
 */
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
