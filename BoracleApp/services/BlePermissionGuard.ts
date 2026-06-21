/**
 * BlePermissionGuard.ts
 *
 * Service kiểm tra trạng thái quyền (Bluetooth, Location, Nearby Devices)
 * và trạng thái phần cứng (Bluetooth đang bật hay tắt).
 *
 * Kiến trúc: "Native nắm quyền, JS chỉ hiển thị"
 *
 * Sử dụng:
 * ```typescript
 * import { blePermissionGuard } from '@/services/BlePermissionGuard';
 *
 * const result = await blePermissionGuard.checkAll();
 * if (!result.canUseBluetooth) {
 *   // Show permission dialog
 * }
 * ```
 */

import { Platform, PermissionsAndroid } from 'react-native';

export type PermissionStatus =
  | 'granted'
  | 'denied'
  | 'never_ask_again'
  | 'unavailable';

export interface PermissionResult {
  status: PermissionStatus;
  canRequest: boolean;
}

export interface BluetoothPermissionResult {
  hasBluetoothPermission: boolean;
  hasLocationPermission: boolean;
  isBluetoothEnabled: boolean;
  canUseBluetooth: boolean;
  missingPermissions: string[];
  status: BluetoothPermissionResultStatus;
}

export type BluetoothPermissionResultStatus =
  | 'ready'
  | 'bluetooth_disabled'
  | 'missing_permissions'
  | 'permanent_denied'
  | 'unavailable';

class BlePermissionGuard {
  // True after the first requestAllPermissions() call this session.
  // Needed to distinguish "never asked" (shouldShowRationale=false) from
  // "permanently denied" (shouldShowRationale=false after a prior denial).
  private _hasRequested = false;

  /**
   * Check all permissions và Bluetooth state.
   */
  async checkAll(): Promise<BluetoothPermissionResult> {
    if (Platform.OS === 'android') {
      return this.checkAndroidPermissions();
    }
    return this.checkIosPermissions();
  }

  /**
   * Check Android permissions.
   */
  private async checkAndroidPermissions(): Promise<BluetoothPermissionResult> {
    // Check actual Bluetooth state from native
    let isBluetoothEnabled = false;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { NativeBleService } = require('@/domains/ble/core/NativeBleService');
      const btState = await NativeBleService.getBluetoothState();
      isBluetoothEnabled = btState === 'enabled';
      console.log('[BlePermissionGuard] Bluetooth state:', btState, 'isEnabled:', isBluetoothEnabled);
    } catch (e) {
      console.warn('[BlePermissionGuard] getBluetoothState failed:', e);
    }

    const results = {
      hasBluetoothPermission: false,
      hasLocationPermission: false,
      isBluetoothEnabled,
      canUseBluetooth: false,
      missingPermissions: [] as string[],
      status: 'ready' as BluetoothPermissionResultStatus,
    };

    // Check Bluetooth permissions (Android 12+)
    if (Platform.Version >= 31) {
      results.hasBluetoothPermission = await this.checkPermission(
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT
      );
      results.hasLocationPermission = true; // Not required on Android 12+
    } else {
      // Android < 12
      results.hasLocationPermission = await this.checkPermission(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
      );
      results.hasBluetoothPermission = results.hasLocationPermission;
    }

    // Determine status based on Bluetooth state and permissions
    if (!isBluetoothEnabled) {
      results.status = 'bluetooth_disabled';
      results.canUseBluetooth = false;
    } else if (!results.hasBluetoothPermission) {
      const permission = Platform.Version >= 31
        ? PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT
        : PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
      results.missingPermissions.push(
        Platform.Version >= 31 ? 'BLUETOOTH_CONNECT' : 'ACCESS_FINE_LOCATION'
      );
      const showRationale = await this.shouldShowRequestPermissionRationale(permission);
      if (showRationale) {
        // User previously denied (not permanent) — can ask again
        results.status = 'missing_permissions';
      } else if (this._hasRequested) {
        // We've already asked this session and shouldShowRationale=false → permanent denial
        results.status = 'permanent_denied';
      } else {
        // Never asked yet (first time) — shouldShowRationale=false is expected here
        results.status = 'missing_permissions';
      }
      results.canUseBluetooth = false;
    } else {
      results.canUseBluetooth = true;
    }

    return results;
  }

  /**
   * Check iOS permissions.
   */
  private async checkIosPermissions(): Promise<BluetoothPermissionResult> {
    // iOS handles Bluetooth permissions differently
    return {
      hasBluetoothPermission: true, // Will be checked by Core Bluetooth
      hasLocationPermission: true,
      isBluetoothEnabled: true,
      canUseBluetooth: true,
      missingPermissions: [],
      status: 'ready',
    };
  }

  /**
   * Check a single permission.
   */
  async checkPermission(permission: string): Promise<boolean> {
    try {
      const result = await PermissionsAndroid.check(permission);
      return result;
    } catch (error) {
      console.warn('[BlePermissionGuard] Check permission failed:', error);
      return false;
    }
  }

  /**
   * Check if should show rationale.
   */
  async shouldShowRequestPermissionRationale(
    permission: string
  ): Promise<boolean> {
    try {
      if (typeof PermissionsAndroid.shouldShowRequestPermissionRationale !== 'function') {
        return false;
      }
      const result = await PermissionsAndroid.shouldShowRequestPermissionRationale(
        permission
      );
      return result;
    } catch (error) {
      console.warn('[BlePermissionGuard] shouldShowRequestPermissionRationale failed:', error);
      return false;
    }
  }

  /**
   * Request a single permission.
   */
  async requestPermission(permission: string): Promise<PermissionResult> {
    try {
      const result = await PermissionsAndroid.request(permission, {
        title: 'Bluetooth Permission',
        message: 'This app needs Bluetooth permission to connect to health devices.',
        buttonNeutral: 'Ask Me Later',
        buttonNegative: 'Cancel',
        buttonPositive: 'OK',
      });

      return this.mapPermissionResult(result);
    } catch (error) {
      console.warn('[BlePermissionGuard] Request permission failed:', error);
      return { status: 'denied', canRequest: false };
    }
  }

  /**
   * Request all required permissions.
   */
  async requestAllPermissions(): Promise<{
    granted: boolean;
    results: PermissionResult[];
  }> {
    if (Platform.OS !== 'android') {
      return { granted: true, results: [] };
    }

    const permissions: string[] =
      Platform.Version >= 31
        ? [
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          ]
        : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];

    try {
      this._hasRequested = true;
      const results = await PermissionsAndroid.requestMultiple(permissions);
      const mappedResults = Object.values(results).map(r =>
        this.mapPermissionResult(r)
      );
      const allGranted = mappedResults.every(r => r.status === 'granted');

      return { granted: allGranted, results: mappedResults };
    } catch (error) {
      console.warn('[BlePermissionGuard] Request all permissions failed:', error);
      return { granted: false, results: [] };
    }
  }

  /**
   * Map permission result string to PermissionStatus.
   */
  private mapPermissionResult(result: string): PermissionResult {
    switch (result) {
      case PermissionsAndroid.RESULTS.GRANTED:
        return { status: 'granted', canRequest: false };
      case PermissionsAndroid.RESULTS.DENIED:
        return { status: 'denied', canRequest: true };
      case PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN:
        return { status: 'never_ask_again', canRequest: false };
      default:
        return { status: 'unavailable', canRequest: false };
    }
  }

  /**
   * Get permission status text for display.
   */
  getPermissionStatusText(result: PermissionResult): string {
    switch (result.status) {
      case 'granted':
        return 'Granted';
      case 'denied':
        return 'Denied - Tap to request';
      case 'never_ask_again':
        return 'Denied - Open Settings to enable';
      case 'unavailable':
        return 'Not available on this device';
    }
  }

  /**
   * Get Bluetooth status text for display.
   */
  getBluetoothStatusText(result: BluetoothPermissionResult): string {
    switch (result.status) {
      case 'ready':
        return 'Ready to use';
      case 'bluetooth_disabled':
        return 'Please enable Bluetooth';
      case 'missing_permissions':
        return 'Tap to grant permissions';
      case 'permanent_denied':
        return 'Open Settings to enable';
      case 'unavailable':
        return 'Bluetooth not available';
    }
  }
}

export const blePermissionGuard = new BlePermissionGuard();
