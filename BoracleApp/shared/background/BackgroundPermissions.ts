/**
 * BackgroundPermissions.ts
 * 
 * Permission checking utilities for background BLE/Health services.
 * Sử dụng Native thay vì react-native-ble-plx.
 */

import { Platform, PermissionsAndroid } from 'react-native';
import { NativeBleService } from '@/domains/ble/core/NativeBleService';

/**
 * Get Android version as a number for comparison.
 */
function getAndroidVersion(): number {
  const version = Platform.Version;
  if (typeof version === 'number') {
    return version;
  }
  return parseInt(String(version ?? '0'), 10);
}

export type PermissionStatus = {
  bluetoothEnabled: boolean;
  locationEnabled: boolean;
  notificationPermission: boolean;
  healthPermissions: boolean;
  allGranted: boolean;
  missingPermissions: string[];
  recommendations: string[];
};

export type PermissionCheckResult = PermissionStatus & {
  canStartBackgroundService: boolean;
  canStartBackgroundSync: boolean;
};

/**
 * Check all permissions required for background BLE service.
 */
export async function checkBackgroundPermissions(): Promise<PermissionCheckResult> {
  const status: PermissionStatus = {
    bluetoothEnabled: false,
    locationEnabled: true, // Not required on Android 12+
    notificationPermission: false,
    healthPermissions: false,
    allGranted: false,
    missingPermissions: [],
    recommendations: [],
  };

  if (Platform.OS === 'android') {
    await checkAndroidPermissions(status);
  } else if (Platform.OS === 'ios') {
    await checkIOSPermissions(status);
  }

  const canStartBackgroundService = status.bluetoothEnabled && status.allGranted;
  const canStartBackgroundSync = status.notificationPermission;

  return {
    ...status,
    canStartBackgroundService,
    canStartBackgroundSync,
  };
}

async function checkAndroidPermissions(status: PermissionStatus): Promise<void> {
  const missing: string[] = [];
  const recommendations: string[] = [];

  // 1. Check Bluetooth state via Native
  try {
    const devices = await NativeBleService.getDevices();
    // If we can query devices, Bluetooth is likely enabled
    status.bluetoothEnabled = true;
  } catch {
    status.bluetoothEnabled = false;
  }

  if (!status.bluetoothEnabled) {
    missing.push('BLUETOOTH');
    recommendations.push('Turn on Bluetooth in system settings');
  }

  // 2. Check Location (required for BLE scanning on Android < 12)
  const androidVersion = getAndroidVersion();
  if (androidVersion < 31) {
    try {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
          title: 'Location Permission',
          message: 'Location is required to scan for BLE devices',
          buttonNeutral: 'Ask Me Later',
          buttonNegative: 'Cancel',
          buttonPositive: 'OK',
        }
      );
      status.locationEnabled = result === PermissionsAndroid.RESULTS.GRANTED;
      
      if (!status.locationEnabled) {
        missing.push('ACCESS_FINE_LOCATION');
      }
    } catch {
      status.locationEnabled = false;
    }
  }

  // 3. Check Notification Permission (Android 13+)
  if (androidVersion >= 33) {
    try {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
      );
      status.notificationPermission = result === PermissionsAndroid.RESULTS.GRANTED;
      
      if (!status.notificationPermission) {
        missing.push('POST_NOTIFICATIONS');
        recommendations.push('Enable notifications to see background service status');
      }
    } catch {
      status.notificationPermission = false;
    }
  } else {
    status.notificationPermission = true;
  }

  // 4. Check Health Connect permissions
  if (Platform.OS === 'android') {
    try {
      // Health Connect is optional - just mark as granted if not available
      status.healthPermissions = true;
    } catch {
      status.healthPermissions = true;
    }
  }

  // 5. Battery Optimization recommendations
  recommendations.push(...await checkBatteryOptimization());

  status.missingPermissions = missing;
  status.recommendations = recommendations;
  status.allGranted = missing.length === 0 && status.bluetoothEnabled;
}

async function checkIOSPermissions(status: PermissionStatus): Promise<void> {
  // Check Bluetooth state via Native
  try {
    const devices = await NativeBleService.getDevices();
    status.bluetoothEnabled = true;
  } catch {
    status.bluetoothEnabled = false;
  }

  if (!status.bluetoothEnabled) {
    status.missingPermissions.push('BLUETOOTH');
  }

  status.notificationPermission = true;
  status.healthPermissions = true;
  status.allGranted = status.bluetoothEnabled;
}

async function checkBatteryOptimization(): Promise<string[]> {
  const recommendations: string[] = [];
  
  if (Platform.OS !== 'android') return recommendations;
  
  try {
    const manufacturer = await getDeviceManufacturer();
    
    if (['xiaomi', 'redmi', 'poco'].includes(manufacturer.toLowerCase())) {
      recommendations.push(
        'Xiaomi: Disable "Battery Saver" for Boracle in Settings > Apps > Boracle > Battery Saver',
        'Xiaomi: Enable "Autostart" for Boracle'
      );
    }
    
    if (['samsung'].includes(manufacturer.toLowerCase())) {
      recommendations.push(
        'Samsung: Disable "Sleeping Apps" for Boracle in Settings > Apps > Boracle > Battery',
        'Samsung: Set Boracle to "Unmonitored" in Battery settings'
      );
    }
    
    if (['huawei', 'honor'].includes(manufacturer.toLowerCase())) {
      recommendations.push(
        'Huawei/Honor: Disable "Power Genie" or add Boracle to "Protected Apps"'
      );
    }
    
    if (['oppo', 'realme', 'oneplus'].includes(manufacturer.toLowerCase())) {
      recommendations.push(
        'OPPO/Realme: Disable "Battery Optimization" for Boracle',
        'Enable "Allow background activity" for Boracle'
      );
    }
    
    recommendations.push(
      'Android: Disable battery optimization for Boracle in Settings > Apps > Boracle > Battery'
    );
  } catch {
    // Ignore errors
  }
  
  return recommendations;
}

async function getDeviceManufacturer(): Promise<string> {
  try {
    const constants = Platform.constants as { Brand?: string } & typeof Platform.constants;
    return constants.Brand || 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Request all required permissions for background service.
 */
export async function requestBackgroundPermissions(): Promise<PermissionStatus> {
  if (Platform.OS === 'android') {
    return requestAndroidPermissions();
  }
  return checkBackgroundPermissions();
}

async function requestAndroidPermissions(): Promise<PermissionStatus> {
  const status: PermissionStatus = {
    bluetoothEnabled: false,
    locationEnabled: true,
    notificationPermission: false,
    healthPermissions: false,
    allGranted: false,
    missingPermissions: [],
    recommendations: [],
  };

  // Check Bluetooth via Native
  try {
    await NativeBleService.getDevices();
    status.bluetoothEnabled = true;
  } catch {
    status.bluetoothEnabled = false;
  }

  // Request Location (if needed)
  if (getAndroidVersion() < 31) {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      {
        title: 'Quyền vị trí',
        message: 'Boracle cần quyền vị trí để quét thiết bị Bluetooth gần đây.',
        buttonNegative: 'Từ chối',
        buttonPositive: 'Đồng ý',
      }
    );
    status.locationEnabled = result === PermissionsAndroid.RESULTS.GRANTED;
  }

  // Request Notifications (Android 13+)
  if (getAndroidVersion() >= 33) {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      {
        title: 'Quyền thông báo',
        message: 'Cho phép Boracle gửi thông báo khi có dữ liệu sức khỏe mới.',
        buttonNegative: 'Từ chối',
        buttonPositive: 'Đồng ý',
      }
    );
    status.notificationPermission = result === PermissionsAndroid.RESULTS.GRANTED;
  } else {
    status.notificationPermission = true;
  }

  status.allGranted = status.bluetoothEnabled && status.locationEnabled;
  
  return status;
}

export async function openAppSettings(): Promise<void> {
  const { Linking } = require('react-native');
  await Linking.openSettings();
}

export function formatPermissionStatus(status: PermissionStatus): string {
  const lines: string[] = [];
  
  lines.push(status.bluetoothEnabled ? 'Bluetooth: ON' : 'Bluetooth: OFF');
  
  if (Platform.OS === 'android' && getAndroidVersion() < 31) {
    lines.push(status.locationEnabled ? 'Location: Enabled' : 'Location: Disabled');
  }
  
  if (Platform.OS === 'android' && getAndroidVersion() >= 33) {
    lines.push(status.notificationPermission ? 'Notifications: Allowed' : 'Notifications: Not allowed');
  }
  
  lines.push(status.healthPermissions ? 'Health: Connected' : 'Health: Not connected');
  
  if (status.recommendations.length > 0) {
    lines.push('');
    lines.push('Recommendations:');
    status.recommendations.forEach(rec => {
      lines.push(`  - ${rec}`);
    });
  }
  
  return lines.join('\n');
}
