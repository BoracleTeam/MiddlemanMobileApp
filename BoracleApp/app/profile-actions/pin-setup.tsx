/**
 * =============================================================================
 * PIN SETUP SCREEN — BoracleApp
 * =============================================================================
 *
 * Purpose:
 *   - Create, view, or change a 4–6 digit PIN for quick app access.
 *   - The PIN is stored securely in iOS Keychain / Android EncryptedSharedPreferences
 *     via expo-secure-store.
 *
 * Flow:
 *   ┌─ NO PIN set ──────────────────────────────────────────────┐
 *   │  Setup → Confirm New PIN → Success                        │
 *   └───────────────────────────────────────────────────────────┘
 *
 *   ┌─ PIN already set ────────────────────────────────────────┐
 *   │  Verify Current PIN → Setup New → Confirm → Success      │
 *   │                                                              │
 *   │  • Wrong current PIN → show error, stay at verify step      │
 *   │  • New PIN mismatch → show alert, restart new PIN flow      │
 *   └───────────────────────────────────────────────────────────┘
 *
 * UX States:
 *   - If PIN is set: button in PermissionsPrivacySection says "Đổi mã PIN"
 *   - If PIN is not set: button says "Thiết lập mã PIN"
 *   - The screen header shows the current state (Create / Change / Remove)
 *
 * Security:
 *   - PIN is hashed before saving (simple hash + SecureStore encryption)
 *   - 5 failed attempts = lockout
 *   - Changing PIN requires verifying the current PIN first
 *
 * =============================================================================
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';

import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { useProfileTheme } from '@/components/profile/useProfileTheme';
import {
  isPinCodeSet,
  removePinCode,
  setPinCode,
  verifyPinCode,
} from '@/services/securityService';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Step 1 — PIN is NOT set yet: user enters a new PIN
 * Step 2 — PIN is NOT set: user re-enters the new PIN to confirm
 * Step 3 — PIN IS already set: user must enter current PIN to unlock change flow
 * Step 4 — PIN IS already set: user enters a new PIN (after verifying current)
 * Step 5 — PIN IS already set: user re-confirms the new PIN
 * Step 6 — Done: success screen
 * Step 7 — Change PIN → Remove PIN: user chooses to remove the existing PIN
 */
type PinStep =
  | 'create_new'        // Enter new PIN (no existing PIN)
  | 'confirm_new'       // Re-enter new PIN to confirm (no existing PIN)
  | 'verify_current'    // PIN exists — enter current PIN first
  | 'enter_new'          // PIN exists — enter new PIN (after current verified)
  | 'confirm_change'     // PIN exists — re-confirm new PIN
  | 'success'           // Done
  | 'choose';           // PIN exists — choose: Change or Remove

// Groups of steps that represent distinct flows; used to avoid literal comparison
// TypeScript narrows the union too aggressively when comparing against individual
// string literals in JSX conditional expressions.
const STEP_GROUPS = {
  CHANGE_FLOW: ['verify_current', 'enter_new', 'confirm_change'] as const,
  CREATE_FLOW: ['create_new', 'confirm_new'] as const,
  ALL_STEPS: ['create_new', 'confirm_new', 'verify_current', 'enter_new', 'confirm_change', 'success', 'choose'] as const,
};

// Type guard — narrows the PinStep union so TypeScript understands flow membership
function isChangeFlow(s: PinStep): s is 'verify_current' | 'enter_new' | 'confirm_change' {
  return (STEP_GROUPS.CHANGE_FLOW as readonly string[]).includes(s);
}
function isCreateFlow(s: PinStep): s is 'create_new' | 'confirm_new' {
  return (STEP_GROUPS.CREATE_FLOW as readonly string[]).includes(s);
}

const PIN_MIN = 4;
const PIN_MAX = 6;

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export default function PinSetupScreen() {
  const { language } = useAppPreferences();
  const ui = useProfileTheme();
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);

  // ------------------------------------------------------------------
  // State
  // ------------------------------------------------------------------

  /** Whether we have checked if a PIN is already set (loaded on mount) */
  const [pinStatusLoaded, setPinStatusLoaded] = useState(false);
  /** True if a PIN has already been set on this device */
  const [hasExistingPin, setHasExistingPin] = useState(false);

  /** The digit string the user is currently typing */
  const [pin, setPin] = useState('');
  /** The first PIN entered (used for confirm-new and enter-new steps) */
  const [pinFirst, setPinFirst] = useState('');
  /** The current PIN the user is trying to change away from */
  const [currentPinVerified, setCurrentPinVerified] = useState(false);

  /** Current step in the state machine */
  const [step, setStep] = useState<PinStep>('create_new');
  /** Loading overlay during async operations */
  const [loading, setLoading] = useState(false);
  /** Error message shown below the dots */
  const [error, setError] = useState('');

  // ------------------------------------------------------------------
  // On mount: check if PIN already exists
  // ------------------------------------------------------------------
  useEffect(() => {
    const checkStatus = async () => {
      const hasPin = await isPinCodeSet();
      setHasExistingPin(hasPin);
      // If PIN exists, first show the choose screen; otherwise go to create
      setStep(hasPin ? 'choose' : 'create_new');
      setPinStatusLoaded(true);
    };
    checkStatus();
  }, []);

  // ------------------------------------------------------------------
  // Pin entry handlers
  // ------------------------------------------------------------------

  /**
   * Appends a digit to the PIN being entered.
   * Auto-submits when the user has entered PIN_MAX digits.
   */
  const handleDigit = useCallback(
    (digit: string) => {
      if (pin.length >= PIN_MAX) return;
      const next = pin + digit;
      setPin(next);
      setError('');
      // Auto-advance when user fills all max slots
      if (next.length === PIN_MAX) {
        setTimeout(() => handlePinSubmit(next), 80);
      }
    },
    [pin]
  );

  /** Removes the last entered digit */
  const handleBackspace = useCallback(() => {
    setPin((prev) => prev.slice(0, -1));
    setError('');
  }, []);

  /** Clears the entire PIN being entered */
  const handleClear = useCallback(() => {
    setPin('');
    setError('');
  }, []);

  // ------------------------------------------------------------------
  // Core state machine
  // ------------------------------------------------------------------

  /**
   * handlePinSubmit — the state machine for PIN entry.
   * Transitions between steps based on the current step and user input.
   */
  const handlePinSubmit = useCallback(
    async (enteredPin: string) => {
      setPin(''); // clear input immediately

      // ── Step: create_new (no existing PIN — user enters a new PIN) ──
      if (step === 'create_new') {
        if (enteredPin.length < PIN_MIN) {
          setError(uiString('Mã PIN phải từ 4 đến 6 chữ số.', 'PIN must be 4 to 6 digits.'));
          return;
        }
        setPinFirst(enteredPin);
        setStep('confirm_new');
        return;
      }

      // ── Step: confirm_new (no existing PIN — confirm the new PIN) ──
      if (step === 'confirm_new') {
        if (enteredPin !== pinFirst) {
          Alert.alert(
            uiString('Mã PIN không khớp', 'PINs do not match'),
            uiString('Vui lòng nhập lại mã PIN mới.', 'Please re-enter your new PIN.'),
            [
              {
                text: 'OK',
                onPress: () => {
                  setPinFirst('');
                  setPin('');
                  setStep('create_new');
                },
              },
            ]
          );
          return;
        }

        setLoading(true);
        try {
          await setPinCode(enteredPin);
          setHasExistingPin(true);
          setStep('success');
        } catch (err: any) {
          Alert.alert(uiString('Lỗi', 'Error'), err?.message ?? uiString('Không thể lưu PIN.', 'Unable to save PIN.'));
          setStep('create_new');
          setPinFirst('');
          setPin('');
        } finally {
          setLoading(false);
        }
        return;
      }

      // ── Step: verify_current (PIN exists — verify current PIN first) ──
      if (step === 'verify_current') {
        try {
          const ok = await verifyPinCode(enteredPin);
          if (ok) {
            setCurrentPinVerified(true);
            setStep('enter_new');
          }
        } catch (err: any) {
          // verifyPinCode throws on mismatch or lockout
          setError(err?.message ?? uiString('Mã PIN không đúng.', 'Incorrect PIN.'));
        }
        return;
      }

      // ── Step: enter_new (current verified — enter new PIN) ──
      if (step === 'enter_new') {
        if (enteredPin.length < PIN_MIN) {
          setError(uiString('Mã PIN phải từ 4 đến 6 chữ số.', 'PIN must be 4 to 6 digits.'));
          return;
        }
        setPinFirst(enteredPin);
        setStep('confirm_change');
        return;
      }

      // ── Step: confirm_change (current verified — confirm new PIN) ──
      if (step === 'confirm_change') {
        if (enteredPin !== pinFirst) {
          Alert.alert(
            uiString('Mã PIN không khớp', 'PINs do not match'),
            uiString('Vui lòng nhập lại mã PIN mới.', 'Please re-enter your new PIN.'),
            [
              {
                text: 'OK',
                onPress: () => {
                  setPinFirst('');
                  setPin('');
                  setStep('enter_new');
                },
              },
            ]
          );
          return;
        }

        setLoading(true);
        try {
          await setPinCode(enteredPin);
          setStep('success');
        } catch (err: any) {
          Alert.alert(uiString('Lỗi', 'Error'), err?.message ?? uiString('Không thể lưu PIN.', 'Unable to save PIN.'));
          setStep('enter_new');
          setPinFirst('');
        } finally {
          setLoading(false);
        }
      }
    },
    [step, pinFirst, currentPinVerified, uiString]
  );

  // ------------------------------------------------------------------
  // Remove PIN handler
  // ------------------------------------------------------------------

  const handleRemovePin = useCallback(() => {
    Alert.alert(
      uiString('Xóa mã PIN', 'Remove PIN'),
      uiString(
        'Bạn có chắc muốn xóa mã PIN? Bạn sẽ không thể dùng PIN để đăng nhập.',
        'Are you sure you want to remove your PIN? You will not be able to use PIN to log in.',
      ),
      [
        { text: uiString('Hủy', 'Cancel'), style: 'cancel' },
        {
          text: uiString('Xóa', 'Remove'),
          style: 'destructive',
          onPress: async () => {
            try {
              await removePinCode();
              setHasExistingPin(false);
              setStep('create_new');
              Alert.alert(
                uiString('Đã xóa', 'PIN Removed'),
                uiString('Mã PIN đã được xóa khỏi thiết bị.', 'Your PIN has been removed from this device.'),
              );
            } catch {
              // removePinCode doesn't throw in normal circumstances
            }
          },
        },
      ]
    );
  }, [uiString]);

  // ------------------------------------------------------------------
  // Step metadata for UI text
  // ------------------------------------------------------------------

  const stepMeta = {
    create_new: {
      title: uiString('Tạo mã PIN', 'Create PIN'),
      subtitle: uiString(
        'Nhập mã PIN gồm 4–6 chữ số để bảo vệ tài khoản.',
        'Enter a 4–6 digit PIN to protect your account.',
      ),
    },
    confirm_new: {
      title: uiString('Xác nhận mã PIN', 'Confirm PIN'),
      subtitle: uiString('Nhập lại mã PIN để xác nhận.', 'Re-enter your PIN to confirm.'),
    },
    verify_current: {
      title: uiString('Nhập mã PIN hiện tại', 'Enter Current PIN'),
      subtitle: uiString('Xác minh mã PIN hiện tại để tiếp tục thay đổi.', 'Verify your current PIN to continue.'),
    },
    enter_new: {
      title: uiString('Mã PIN mới', 'New PIN'),
      subtitle: uiString('Nhập mã PIN mới gồm 4–6 chữ số.', 'Enter your new 4–6 digit PIN.'),
    },
    confirm_change: {
      title: uiString('Xác nhận mã PIN mới', 'Confirm New PIN'),
      subtitle: uiString('Nhập lại mã PIN mới để xác nhận.', 'Re-enter your new PIN to confirm.'),
    },
    success: {
      title: uiString('Thiết lập thành công', 'PIN Created'),
      subtitle: uiString('Mã PIN của bạn đã được bảo mật.', 'Your PIN has been secured.'),
    },
    choose: {
      title: uiString('Mã PIN', 'PIN Code'),
      subtitle: uiString(
        'Mã PIN giúp bảo vệ tài khoản của bạn. Bạn có thể thay đổi hoặc xóa bất kỳ lúc nào.',
        'A PIN helps protect your account. You can change or remove it at any time.',
      ),
    },
  };

  const meta = stepMeta[step] ?? stepMeta.create_new;

  // ------------------------------------------------------------------
  // Dot indicators
  // ------------------------------------------------------------------
  const renderDots = () => (
    <View style={styles.dotsRow}>
      {Array.from({ length: PIN_MAX }).map((_, idx) => (
        <View
          key={idx}
          style={[
            styles.dot,
            {
              backgroundColor: idx < pin.length ? '#0ea5e9' : 'transparent',
              borderColor: error ? '#ef4444' : '#0ea5e9',
            },
          ]}
        />
      ))}
    </View>
  );

  // ------------------------------------------------------------------
  // Numeric PIN pad
  // ------------------------------------------------------------------
  const renderPinPad = () => {
    const rows = [
      ['1', '2', '3'],
      ['4', '5', '6'],
      ['7', '8', '9'],
      ['clear', '0', 'backspace'],
    ];

    return (
      <View style={styles.padContainer}>
        {rows.map((row, rowIdx) => (
          <View key={rowIdx} style={styles.padRow}>
            {row.map((key) => {
              if (key === 'clear') {
                return (
                  <Pressable
                    key={key}
                    style={[styles.padBtn, styles.padBtnAction]}
                    onPress={handleClear}
                    disabled={loading}
                  >
                    <MaterialIcons name="close" size={22} color={ui.textMuted} />
                  </Pressable>
                );
              }
              if (key === 'backspace') {
                return (
                  <Pressable
                    key={key}
                    style={[styles.padBtn, styles.padBtnAction]}
                    onPress={handleBackspace}
                    disabled={loading || step === 'success'}
                  >
                    <MaterialIcons name="backspace" size={22} color={ui.textMuted} />
                  </Pressable>
                );
              }
              return (
                <Pressable
                  key={key}
                  style={({ pressed }) => [
                    styles.padBtn,
                    styles.padBtnDigit,
                    { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
                    pressed && { opacity: 0.7 },
                    loading && { opacity: 0.5 },
                  ]}
                  onPress={() => handleDigit(key)}
                  disabled={loading || step === 'success'}
                >
                  <Text style={[styles.padDigitText, { color: ui.textPrimary }]}>{key}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    );
  };

  // ------------------------------------------------------------------
  // Choose screen (shown when PIN already exists)
  // ------------------------------------------------------------------
  if (step === 'choose') {
    return (
      <View style={[styles.screen, { backgroundColor: ui.pageBackground }]}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
            <MaterialIcons name="arrow-back-ios" size={20} color={ui.textPrimary} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: ui.textPrimary }]}>
            {uiString('Thiết lập mã PIN', 'PIN Setup')}
          </Text>
          <View style={{ width: 36 }} />
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {/* PIN status badge */}
          <View style={[styles.statusBadge, { backgroundColor: ui.successColor + '18', borderColor: ui.successColor + '40' }]}>
            <MaterialIcons name="lock" size={22} color={ui.successColor} />
            <View style={styles.statusBadgeText}>
              <Text style={[styles.statusBadgeTitle, { color: ui.successColor }]}>
                {uiString('Mã PIN đang bật', 'PIN is active')}
              </Text>
              <Text style={[styles.statusBadgeSub, { color: ui.textSecondary }]}>
                {uiString('Thiết bị này được bảo vệ bằng mã PIN.', 'This device is protected with a PIN.')}
              </Text>
            </View>
          </View>

          {/* Title */}
          <Text style={[styles.title, { color: ui.textPrimary }]}>{meta.title}</Text>
          <Text style={[styles.subtitle, { color: ui.textSecondary }]}>{meta.subtitle}</Text>

          {/* Action cards */}
          <View style={styles.actionCardList}>
            {/* Change PIN */}
            <Pressable
              onPress={() => {
                setCurrentPinVerified(false);
                setPinFirst('');
                setPin('');
                setStep('verify_current');
              }}
              style={({ pressed }) => [
                styles.actionCard,
                { backgroundColor: ui.cardBackground, borderColor: ui.primaryButton + '50' },
                pressed && { opacity: 0.8 },
              ]}
            >
              <View style={[styles.actionCardIcon, { backgroundColor: ui.primaryButton + '18' }]}>
                <MaterialIcons name="lock-reset" size={24} color={ui.primaryButton} />
              </View>
              <View style={styles.actionCardContent}>
                <Text style={[styles.actionCardTitle, { color: ui.textPrimary }]}>
                  {uiString('Đổi mã PIN', 'Change PIN')}
                </Text>
                <Text style={[styles.actionCardDesc, { color: ui.textSecondary }]}>
                  {uiString('Thay đổi mã PIN hiện tại sang mã mới', 'Replace your current PIN with a new one')}
                </Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color={ui.textMuted} />
            </Pressable>

            {/* Remove PIN */}
            <Pressable
              onPress={handleRemovePin}
              style={({ pressed }) => [
                styles.actionCard,
                { backgroundColor: ui.dangerColor + '08', borderColor: ui.dangerColor + '30' },
                pressed && { opacity: 0.8 },
              ]}
            >
              <View style={[styles.actionCardIcon, { backgroundColor: ui.dangerColor + '15' }]}>
                <MaterialIcons name="lock-open" size={24} color={ui.dangerColor} />
              </View>
              <View style={styles.actionCardContent}>
                <Text style={[styles.actionCardTitle, { color: ui.dangerColor }]}>
                  {uiString('Xóa mã PIN', 'Remove PIN')}
                </Text>
                <Text style={[styles.actionCardDesc, { color: ui.textSecondary }]}>
                  {uiString('Tắt tính năng bảo vệ bằng mã PIN', 'Turn off PIN protection for this device')}
                </Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color={ui.textMuted} />
            </Pressable>
          </View>
        </ScrollView>
      </View>
    );
  }

  // ------------------------------------------------------------------
  // Success screen
  // ------------------------------------------------------------------
  if (step === 'success') {
    return (
      <View style={[styles.screen, { backgroundColor: ui.pageBackground }]}>
        <View style={styles.successContainer}>
          <View style={[styles.successIconWrap, { backgroundColor: ui.successColor + '20' }]}>
            <MaterialIcons name="check-circle" size={64} color={ui.successColor} />
          </View>
          <Text style={[styles.successTitle, { color: ui.textPrimary }]}>{meta.title}</Text>
          <Text style={[styles.successSubtitle, { color: ui.textSecondary }]}>{meta.subtitle}</Text>
        </View>
        <Pressable
          style={[styles.doneButton, { backgroundColor: ui.primaryButton }]}
          onPress={() => router.back()}
        >
          <Text style={styles.doneButtonText}>{uiString('Xong', 'Done')}</Text>
        </Pressable>
      </View>
    );
  }

  // ------------------------------------------------------------------
  // PIN entry screen (create / confirm / verify / change)
  // ------------------------------------------------------------------
  if (!pinStatusLoaded) {
    return (
      <View style={[styles.screen, { backgroundColor: ui.pageBackground }]}>
        <View style={styles.successContainer}>
          <ActivityIndicator size="large" color={ui.primaryButton} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: ui.pageBackground }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            // Go back to choose screen if PIN exists, otherwise just go back
            if (hasExistingPin) {
              setStep('choose');
              setPin('');
              setError('');
            } else {
              router.back();
            }
          }}
          style={styles.backBtn}
          hitSlop={12}
        >
          <MaterialIcons name="arrow-back-ios" size={20} color={ui.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: ui.textPrimary }]}>
          {uiString('Mã PIN', 'PIN Code')}
        </Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.title, { color: ui.textPrimary }]}>{meta.title}</Text>
        <Text style={[styles.subtitle, { color: ui.textSecondary }]}>{meta.subtitle}</Text>

        {/* Step indicator (e.g. "Bước 1/2") */}
        {isChangeFlow(step) ? (
          <View style={styles.stepIndicator}>
            <View style={[styles.stepDot, { backgroundColor: currentPinVerified ? ui.successColor : ui.primaryButton }]} />
            <Text style={[styles.stepText, { color: ui.textMuted }]}>
              {step === 'verify_current' ? uiString('Bước 1/3', 'Step 1/3') :
                step === 'enter_new' ? uiString('Bước 2/3', 'Step 2/3') :
                uiString('Bước 3/3', 'Step 3/3')}
            </Text>
          </View>
        ) : isCreateFlow(step) ? (
          <View style={styles.stepIndicator}>
            <View style={[styles.stepDot, { backgroundColor: ui.primaryButton }]} />
            <Text style={[styles.stepText, { color: ui.textMuted }]}>
              {step === 'create_new' ? uiString('Bước 1/2', 'Step 1/2') : uiString('Bước 2/2', 'Step 2/2')}
            </Text>
          </View>
        ) : null}

        {renderDots()}

        {error ? (
          <Text style={[styles.errorText, { color: ui.dangerColor }]}>{error}</Text>
        ) : null}

        {loading ? (
          <ActivityIndicator size="small" color={ui.primaryButton} style={styles.loader} />
        ) : null}
      </ScrollView>

      {renderPinPad()}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 60,
    paddingBottom: 16,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  content: {
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingTop: 32,
    paddingBottom: 20,
    gap: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: 0.2,
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 20,
  },
  stepIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  stepText: {
    fontSize: 12,
    fontWeight: '600',
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 8,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  loader: { marginTop: 8 },
  padContainer: {
    paddingHorizontal: 32,
    paddingBottom: 48,
  },
  padRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 12,
  },
  padBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  padBtnDigit: { borderWidth: 1.5 },
  padBtnAction: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  padDigitText: { fontSize: 26, fontWeight: '700' },
  // Choose screen
  statusBadge: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  statusBadgeText: { flex: 1, gap: 4 },
  statusBadgeTitle: { fontSize: 15, fontWeight: '800' },
  statusBadgeSub: { fontSize: 12, fontWeight: '500', lineHeight: 17 },
  actionCardList: {
    width: '100%',
    gap: 12,
    marginTop: 8,
  },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  actionCardIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionCardContent: { flex: 1, gap: 4 },
  actionCardTitle: { fontSize: 15, fontWeight: '800' },
  actionCardDesc: { fontSize: 12, fontWeight: '500', lineHeight: 17 },
  // Success
  successContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 16,
  },
  successIconWrap: {
    width: 120,
    height: 120,
    borderRadius: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: { fontSize: 24, fontWeight: '800', textAlign: 'center' },
  successSubtitle: {
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 20,
  },
  doneButton: {
    marginHorizontal: 32,
    marginBottom: 32,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
  },
  doneButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
});
