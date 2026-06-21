/**
 * usePostLoginPermissions.ts
 *
 * Hook kiểm tra và yêu cầu quyền trực tiếp từ hệ thống
 * sau khi user login thành công.
 *
 * Sử dụng:
 * ```typescript
 * const { requestAllMissingPermissions } = usePostLoginPermissions();
 *
 * // Sau khi login thành công:
 * await requestAllMissingPermissions();
 * ```
 */

import { useCallback } from 'react';
import { Platform, PermissionsAndroid } from 'react-native';

export type PermissionType = 'bluetooth' | 'notification' | 'nearby_devices';

export interface PermissionResult {
  type: PermissionType;
  granted: boolean;
  error?: string;
}

/**
 * Hook quản lý permissions sau login
 */
export function usePostLoginPermissions() {

  /**
   * Kiểm tra quyền Bluetooth
   */
  const checkBluetoothPermission = async (): Promise<boolean> => {
    try {
      if (Platform.OS === 'android') {
        if (Platform.Version >= 31) {
          const result = await PermissionsAndroid.check(
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT
          );
          console.log('[usePostLoginPermissions] BLUETOOTH_CONNECT check:', result);
          return result;
        } else {
          const result = await PermissionsAndroid.check(
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
          );
          console.log('[usePostLoginPermissions] ACCESS_FINE_LOCATION check:', result);
          return result;
        }
      }
      return true;
    } catch (error) {
      console.warn('[usePostLoginPermissions] Check Bluetooth failed:', error);
      return false;
    }
  };

  /**
   * Kiểm tra quyền Notification
   */
  const checkNotificationPermission = async (): Promise<boolean> => {
    try {
      if (Platform.OS === 'android' && Platform.Version >= 33) {
        return await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
        );
      }
      return true;
    } catch (error) {
      console.warn('[usePostLoginPermissions] Check Notification failed:', error);
      return false;
    }
  };

  /**
   * Kiểm tra tất cả permissions còn thiếu
   */
  const checkMissingPermissions = useCallback(async (): Promise<PermissionType[]> => {
    const missing: PermissionType[] = [];

    // Check Bluetooth
    const hasBluetooth = await checkBluetoothPermission();
    if (!hasBluetooth) {
      missing.push('bluetooth');
    }

    // Check Notification
    const hasNotification = await checkNotificationPermission();
    if (!hasNotification) {
      missing.push('notification');
    }

    return missing;
  }, []);

  /**
   * Yêu cầu quyền Bluetooth từ hệ thống
   */
  const requestBluetoothPermission = async (): Promise<boolean> => {
    try {
      if (Platform.OS === 'android') {
        if (Platform.Version >= 31) {
          const result = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
            {
              title: 'Quyền Bluetooth',
              message: 'Boracle cần quyền Bluetooth để kết nối với thiết bị sức khỏe của bạn.',
              buttonNeutral: 'Hỏi sau',
              buttonNegative: 'Từ chối',
              buttonPositive: 'Đồng ý',
            }
          );
          return result === PermissionsAndroid.RESULTS.GRANTED;
        } else {
          const result = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
            {
              title: 'Quyền vị trí',
              message: 'Boracle cần quyền vị trí để quét thiết bị Bluetooth gần đây.',
              buttonNeutral: 'Hỏi sau',
              buttonNegative: 'Từ chối',
              buttonPositive: 'Đồng ý',
            }
          );
          return result === PermissionsAndroid.RESULTS.GRANTED;
        }
      }
      return true;
    } catch (error) {
      console.warn('[usePostLoginPermissions] Request Bluetooth failed:', error);
      return false;
    }
  };

  /**
   * Yêu cầu quyền Notification từ hệ thống
   */
  const requestNotificationPermission = async (): Promise<boolean> => {
    try {
      if (Platform.OS === 'android' && Platform.Version >= 33) {
        const result = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
          {
            title: 'Quyền thông báo',
            message: 'Cho phép Boracle gửi thông báo khi có dữ liệu sức khỏe mới.',
            buttonNeutral: 'Hỏi sau',
            buttonNegative: 'Từ chối',
            buttonPositive: 'Đồng ý',
          }
        );
        return result === PermissionsAndroid.RESULTS.GRANTED;
      }
      return true;
    } catch (error) {
      console.warn('[usePostLoginPermissions] Request Notification failed:', error);
      return false;
    }
  };

  /**
   * Yêu cầu tất cả permissions còn thiếu
   * Gọi trực tiếp system permission dialog
   */
  const requestAllMissingPermissions = useCallback(async (): Promise<PermissionResult[]> => {
    const results: PermissionResult[] = [];

    // Yêu cầu Bluetooth
    const bluetoothGranted = await requestBluetoothPermission();
    results.push({
      type: 'bluetooth',
      granted: bluetoothGranted,
      error: bluetoothGranted ? undefined : 'Bluetooth permission denied',
    });

    // Yêu cầu Notification
    const notificationGranted = await requestNotificationPermission();
    results.push({
      type: 'notification',
      granted: notificationGranted,
      error: notificationGranted ? undefined : 'Notification permission denied',
    });

    return results;
  }, []);

  /**
   * Kiểm tra và yêu cầu permissions nếu cần
   * Chỉ yêu cầu nếu có permissions nào còn thiếu
   */
  const checkAndRequestIfNeeded = useCallback(async (): Promise<{
    hadMissing: boolean;
    results: PermissionResult[];
  }> => {
    const missing = await checkMissingPermissions();
    
    if (missing.length === 0) {
      return {
        hadMissing: false,
        results: [],
      };
    }

    console.log('[usePostLoginPermissions] Missing permissions:', missing);
    const results = await requestAllMissingPermissions();
    
    return {
      hadMissing: true,
      results,
    };
  }, [checkMissingPermissions, requestAllMissingPermissions]);

  return {
    checkMissingPermissions,
    requestBluetoothPermission,
    requestNotificationPermission,
    requestAllMissingPermissions,
    checkAndRequestIfNeeded,
    checkBluetoothPermission,
    checkNotificationPermission,
  };
}
