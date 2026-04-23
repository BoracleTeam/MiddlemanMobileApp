/**
 * =============================================================================
 * SECURITY SERVICE — BoracleApp
 * =============================================================================
 *
 * Manages three security features at the app level:
 *   1. Biometric Authentication — fingerprint / Face ID / Face Unlock
 *      Uses expo-local-authentication to check hardware support and prompt
 *      the user with the native system dialog. Does NOT control the phone's
 *      global Bluetooth or other system settings.
 *
 *   2. App PIN Code — 4–6 digit PIN stored securely in the OS Keychain
 *      (via expo-secure-store). Acts as a second-factor quick-access code
 *      when biometric fails or is unavailable. Can be enabled/disabled by the
 *      user independently from biometric.
 *
 *   3. BLE Scan Toggle — app-level permission flag only.
 *      The toggle controls whether the Boracle app scans for BLE devices.
 *      It does NOT enable/disable the phone's Bluetooth radio. Users must
 *      toggle Bluetooth in their phone's system Settings.
 *
 * =============================================================================
 */

import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Key used in expo-secure-store to store the encrypted PIN hash */
const PIN_STORE_KEY = 'boracle.pin.code';
/** Number of failed PIN attempts before auto-lock */
const MAX_PIN_ATTEMPTS = 5;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type BiometricResult = {
  /** Whether biometric auth succeeded */
  success: boolean;
  /** Human-readable message for UI feedback */
  message: string;
  /** Set to 'success' | 'failed' | 'cancelled' | 'unavailable' | 'not_enrolled' */
  status: BiometricStatus;
};

export type BiometricStatus =
  | 'success'
  | 'failed'
  | 'cancelled'
  | 'unavailable'
  | 'not_enrolled';

export type BiometricHardwareSupport = {
  /** Whether the device has biometric hardware (fingerprint sensor / Face ID / etc.) */
  hasHardware: boolean;
  /** Whether the device has been enrolled with biometric credentials */
  isEnrolled: boolean;
  /** Which biometric types are available: 'fingerprint' | 'facial' | 'iris' | 'none' */
  supportedTypes: BiometricType[];
  /** Short reason why biometric is unavailable (only set when is usable === false) */
  reason?: string;
};

export type BiometricType = 'fingerprint' | 'facial' | 'iris' | 'none';

// ---------------------------------------------------------------------------
// Biometric Authentication
// ---------------------------------------------------------------------------

/**
 * Checks what biometric capabilities this device supports.
 *
 * Hardware = the sensor exists on the device.
 * Enrolled  = the user has set up at least one fingerprint / face in Settings.
 *
 * If isEnrolled is false, the user must set up biometric in their phone's
 * Settings app first before we can prompt them with the system dialog.
 */
export async function getBiometricHardwareSupport(): Promise<BiometricHardwareSupport> {
  try {
    const compatible = await LocalAuthentication.hasHardwareAsync();
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();

    const supportedTypes: BiometricType[] = [];
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
      supportedTypes.push('facial');
    }
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
      supportedTypes.push('fingerprint');
    }
    if (types.includes(LocalAuthentication.AuthenticationType.IRIS)) {
      supportedTypes.push('iris');
    }
    if (supportedTypes.length === 0) {
      supportedTypes.push('none');
    }

    let reason: string | undefined;
    if (!compatible) {
      reason = 'Thiết bị không hỗ trợ sinh trắc học.';
    } else if (!enrolled) {
      reason = 'Chưa thiết lập sinh trắc học trong Cài đặt thiết bị.';
    }

    return {
      hasHardware: compatible,
      isEnrolled: enrolled,
      supportedTypes,
      reason,
    };
  } catch {
    return {
      hasHardware: false,
      isEnrolled: false,
      supportedTypes: ['none'],
      reason: 'Không thể kiểm tra khả năng sinh trắc học.',
    };
  }
}

/**
 * Prompts the user with the native biometric authentication dialog.
 *
 * On iOS  this shows Face ID or Touch ID.
 * On Android this shows Fingerprint or Face Unlock.
 *
 * @param promptTitle   - (kept for backwards API compatibility; unused in expo-local-authentication v55+)
 * @param promptMessage - The message shown in the system dialog
 * @returns BiometricResult with success status and message
 */
export async function authenticateWithBiometric(
  promptTitle: string = 'Xác thực sinh trắc học',
  promptMessage: string = 'Dùng vân tay hoặc Face ID để mở Boracle',
): Promise<BiometricResult> {
  try {
    // 1. Check hardware + enrollment before prompting
    const support = await getBiometricHardwareSupport();
    if (!support.hasHardware) {
      return {
        success: false,
        message: 'Thiết bị không hỗ trợ sinh trắc học.',
        status: 'unavailable',
      };
    }
    if (!support.isEnrolled) {
      return {
        success: false,
        message: support.reason ?? 'Chưa thiết lập sinh trắc học trong Cài đặt.',
        status: 'not_enrolled',
      };
    }

    // 2. Attempt authentication via native system dialog
    // cancelLabel: the button text on iOS for cancelling
    // disableDeviceFallback: if true, only biometric (no passcode fallback)
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: promptMessage || 'Xác thực sinh trắc học',
      cancelLabel: 'Huỷ',
      disableDeviceFallback: false,
      fallbackLabel: 'Dùng mã PIN',
    });

    // 3. Map result to our BiometricResult type
    if (result.success) {
      return { success: true, message: 'Xác thực thành công.', status: 'success' };
    }

    // Map iOS error codes (result.error) to user-friendly messages
    // Cast to string because result.error is typed narrowly but the actual
    // runtime value may be any of the LocalAuthenticationError literals
    switch (result.error as string) {
      case 'user_cancel':
      case 'system_cancel':
      case 'app_cancel':
        return { success: false, message: 'Đã huỷ xác thực.', status: 'cancelled' };
      case 'biometry_not_available':
        return { success: false, message: 'Sinh trắc học không khả dụng.', status: 'unavailable' };
      case 'biometry_not_enrolled':
        return { success: false, message: 'Chưa thiết lập sinh trắc học.', status: 'not_enrolled' };
      case 'biometry_lockout':
        return {
          success: false,
          message: 'Sinh trắc học bị khoá. Thử lại sau hoặc dùng mã PIN.',
          status: 'failed',
        };
      default:
        return {
          success: false,
          message: 'Xác thực thất bại. Vui lòng thử lại.',
          status: 'failed',
        };
    }
  } catch (err) {
    return {
      success: false,
      message: 'Lỗi xác thực sinh trắc học. Vui lòng thử lại.',
      status: 'failed',
    };
  }
}

// ---------------------------------------------------------------------------
// PIN Code Management
// ---------------------------------------------------------------------------

// Simple hash for PIN — not cryptographic, just enough to obscure the plain PIN.
// expo-secure-store already encrypts at rest; this hash prevents accidental
// plaintext leakage if the secure store is ever read in memory.
function hashPin(pin: string): string {
  let hash = 5381;
  for (let i = 0; i < pin.length; i++) {
    hash = ((hash << 5) + hash) ^ pin.charCodeAt(i);
  }
  return `h${(hash >>> 0).toString(16)}`;
}

/** Stores the number of consecutive failed PIN attempts in SecureStore */
const ATTEMPTS_STORE_KEY = 'boracle.pin.attempts';

/**
 * Saves a new PIN to the secure store.
 * Validates: PIN must be 4–6 digits, all numeric.
 *
 * @param pin - The plain-text PIN (will be hashed before storage)
 * @throws Error if PIN format is invalid
 */
export async function setPinCode(pin: string): Promise<void> {
  // Validate PIN format: 4–6 digits only
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error('Mã PIN phải gồm 4 đến 6 chữ số.');
  }
  // Clear failed attempts on successful PIN setup
  await SecureStore.setItemAsync(ATTEMPTS_STORE_KEY, '0');
  await SecureStore.setItemAsync(PIN_STORE_KEY, hashPin(pin));
}

/**
 * Verifies a submitted PIN against the stored hash.
 * Tracks failed attempts in SecureStore; locks after MAX_PIN_ATTEMPTS.
 *
 * @param pin - The plain-text PIN entered by the user
 * @returns true if PIN matches, false otherwise (or throws if locked)
 */
export async function verifyPinCode(pin: string): Promise<boolean> {
  const attemptsStr = await SecureStore.getItemAsync(ATTEMPTS_STORE_KEY);
  const attempts = parseInt(attemptsStr ?? '0', 10);

  // If locked out, refuse to check PIN
  if (attempts >= MAX_PIN_ATTEMPTS) {
    throw new Error(
      `Đã nhập sai PIN ${MAX_PIN_ATTEMPTS} lần. Tài khoản tạm khoá. Vui lòng thử lại sau hoặc dùng sinh trắc học.`,
    );
  }

  const storedHash = await SecureStore.getItemAsync(PIN_STORE_KEY);
  if (!storedHash) {
    // No PIN set yet — treat as mismatch
    return false;
  }

  const inputHash = hashPin(pin);
  const matched = storedHash === inputHash;

  if (matched) {
    // Reset counter on successful verification
    await SecureStore.setItemAsync(ATTEMPTS_STORE_KEY, '0');
    return true;
  }

  // Increment failed attempts counter
  await SecureStore.setItemAsync(ATTEMPTS_STORE_KEY, String(attempts + 1));
  const remaining = MAX_PIN_ATTEMPTS - attempts - 1;
  if (remaining > 0) {
    throw new Error(`Mã PIN không đúng. Còn ${remaining} lần thử.`);
  }
  // Last attempt just failed — next will be locked
  throw new Error(
    `Mã PIN không đúng. Tài khoản sẽ bị khoá sau ${MAX_PIN_ATTEMPTS} lần nhập sai.`,
  );
}

/**
 * Checks whether a PIN has been set on this device.
 * Returns false if the user has never set a PIN.
 */
export async function isPinCodeSet(): Promise<boolean> {
  const stored = await SecureStore.getItemAsync(PIN_STORE_KEY);
  return !!stored;
}

/**
 * Removes the stored PIN (used when the user chooses to disable PIN lock).
 */
export async function removePinCode(): Promise<void> {
  await SecureStore.deleteItemAsync(PIN_STORE_KEY);
  await SecureStore.deleteItemAsync(ATTEMPTS_STORE_KEY);
}

/**
 * Returns how many failed attempts remain before lockout.
 * Returns MAX_PIN_ATTEMPTS if no PIN is set.
 */
export async function getRemainingPinAttempts(): Promise<number> {
  const attemptsStr = await SecureStore.getItemAsync(ATTEMPTS_STORE_KEY);
  const attempts = parseInt(attemptsStr ?? '0', 10);
  return Math.max(0, MAX_PIN_ATTEMPTS - attempts);
}

/**
 * Resets the failed-attempts counter (used after successful biometric auth
 * when the user forgot their PIN but verified via biometric).
 */
export async function resetPinAttempts(): Promise<void> {
  await SecureStore.setItemAsync(ATTEMPTS_STORE_KEY, '0');
}

// ---------------------------------------------------------------------------
// BLE App-Scan Toggle
// ---------------------------------------------------------------------------
// The BLE toggle is handled via AppPreferencesStore (AsyncStorage).
// This function is a convenience wrapper for BLE-specific logic.
// It does NOT control the phone's Bluetooth radio.

const BLE_ENABLED_KEY = 'boracle.pref.ble.enabled';
const BIOMETRIC_LOGIN_ENABLED_KEY = 'boracle.biometric.login.enabled';
const BIOMETRIC_LOGIN_CREDENTIALS_KEY = 'boracle.biometric.login.credentials';

export async function setBleAppEnabled(enabled: boolean): Promise<void> {
  // expo-secure-store is more appropriate here since BLE preference is a
  // security-relevant setting that should survive app reinstalls.
  await SecureStore.setItemAsync(BLE_ENABLED_KEY, String(enabled));
}

export async function isBleAppEnabled(): Promise<boolean> {
  const val = await SecureStore.getItemAsync(BLE_ENABLED_KEY);
  // Default: BLE scanning is allowed (true)
  return val !== 'false';
}

// ---------------------------------------------------------------------------
// Biometric Quick Login (Sign-In Screen)
// ---------------------------------------------------------------------------

export type BiometricLoginCredentials = {
  email: string;
  password: string;
};

export async function isBiometricLoginEnabled(): Promise<boolean> {
  const val = await SecureStore.getItemAsync(BIOMETRIC_LOGIN_ENABLED_KEY);
  return val === 'true';
}

export async function setBiometricLoginEnabled(enabled: boolean): Promise<void> {
  await SecureStore.setItemAsync(BIOMETRIC_LOGIN_ENABLED_KEY, String(enabled));
  if (!enabled) {
    await SecureStore.deleteItemAsync(BIOMETRIC_LOGIN_CREDENTIALS_KEY);
  }
}

export async function saveBiometricLoginCredentials(
  email: string,
  password: string
): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !password) return;
  const payload: BiometricLoginCredentials = { email: normalizedEmail, password };
  await SecureStore.setItemAsync(BIOMETRIC_LOGIN_CREDENTIALS_KEY, JSON.stringify(payload));
}

export async function getBiometricLoginCredentials(): Promise<BiometricLoginCredentials | null> {
  const raw = await SecureStore.getItemAsync(BIOMETRIC_LOGIN_CREDENTIALS_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<BiometricLoginCredentials>;
    if (!parsed.email || !parsed.password) return null;
    return { email: parsed.email, password: parsed.password };
  } catch {
    return null;
  }
}

export async function clearBiometricLoginCredentials(): Promise<void> {
  await SecureStore.deleteItemAsync(BIOMETRIC_LOGIN_CREDENTIALS_KEY);
}
