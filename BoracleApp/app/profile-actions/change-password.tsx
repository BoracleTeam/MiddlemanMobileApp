/**
 * =============================================================================
 * CHANGE PASSWORD SCREEN — BoracleApp
 * =============================================================================
 *
 * Purpose:
 *   Allows authenticated users to change their account password.
 *
 * Backend Integration:
 *   - Endpoint: PUT /users/me/password
 *   - Controller: UserController.changePassword()
 *   - Request body: { currentPassword, newPassword, confirmPassword }
 *   - Backend validates:
 *     1. Current password matches
 *     2. newPassword == confirmPassword
 *     3. newPassword meets minimum length (8 chars)
 *     4. User's authProvider == "LOCAL" (cannot change Google account password here)
 *   - On success: backend revokes current session and all refresh tokens
 *
 * UX Flow:
 *   1. User enters current password (to verify identity)
 *   2. User enters new password
 *   3. User confirms new password
 *   4. Real-time validation feedback (password strength, match indicator)
 *   5. Submit → API call → success/error feedback
 *   6. On success: redirect to profile
 *
 * Security:
 *   - Passwords are NEVER stored or logged — sent directly to API over HTTPS
 *   - Minimum 8 characters required
 *   - Real-time strength indicator (weak/medium/strong)
 *   - Match indicator for new password + confirm fields
 *
 * Navigation:
 *   - From PermissionsPrivacySection: "Đổi mật khẩu" button
 *   - After success: navigates back to profile
 *
 * =============================================================================
 */

import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';

import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { useProfileTheme } from '@/components/profile/useProfileTheme';
import { changePassword } from '@/services/userService';

// ---------------------------------------------------------------------------
// Password strength checker
// Checks: length >= 8, uppercase, lowercase, digit, special character
// ---------------------------------------------------------------------------

type PasswordStrength = 'empty' | 'weak' | 'medium' | 'strong';

function checkStrength(password: string): PasswordStrength {
  if (!password) return 'empty';
  const len = password.length;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);

  const score = [hasUpper, hasLower, hasDigit, hasSpecial, len >= 10].filter(Boolean).length;

  if (len < 8) return 'weak';
  if (score >= 4) return 'strong';
  if (score >= 3) return 'medium';
  return 'weak';
}

const strengthConfig: Record<
  PasswordStrength,
  { labelVi: string; labelEn: string; color: string; barColor: string }
> = {
  empty: { labelVi: '', labelEn: '', color: 'transparent', barColor: 'transparent' },
  weak: {
    labelVi: 'Yếu',
    labelEn: 'Weak',
    color: '#ef4444',
    barColor: '#ef4444',
  },
  medium: {
    labelVi: 'Trung bình',
    labelEn: 'Medium',
    color: '#f59e0b',
    barColor: '#f59e0b',
  },
  strong: {
    labelVi: 'Mạnh',
    labelEn: 'Strong',
    color: '#10b981',
    barColor: '#10b981',
  },
};

// ---------------------------------------------------------------------------
// Password Input Field Component
// Shows/hides password, strength indicator, and match indicator
// ---------------------------------------------------------------------------

type PasswordFieldProps = {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
  showMatch?: boolean;
  matchValue?: string;
  strength?: PasswordStrength;
  ui: ReturnType<typeof useProfileTheme>;
  language: 'vi' | 'en';
};

function PasswordField({
  label,
  placeholder,
  value,
  onChangeText,
  showMatch,
  matchValue,
  strength,
  ui,
  language,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);

  const strengthData = strength ? strengthConfig[strength] : null;
  const strengthPct =
    strength === 'weak' ? 33 : strength === 'medium' ? 66 : strength === 'strong' ? 100 : 0;

  const matches = showMatch && value.length > 0 && matchValue !== undefined;
  const isMatch = matches && value === matchValue;

  return (
    <View style={styles.fieldGroup}>
      <Text style={[styles.fieldLabel, { color: ui.textSecondary }]}>{label}</Text>

      <View style={[styles.passwordWrap, { borderColor: ui.divider, backgroundColor: ui.inputBackground }]}>
        <TextInput
          style={[styles.passwordInput, { color: ui.textPrimary }]}
          placeholder={placeholder}
          placeholderTextColor={ui.textMuted}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Pressable onPress={() => setVisible((v) => !v)} hitSlop={8}>
          <MaterialIcons
            name={visible ? 'visibility-off' : 'visibility'}
            size={20}
            color={ui.textMuted}
          />
        </Pressable>
      </View>

      {/* Password strength bar */}
      {strengthData && value.length > 0 && (
        <View style={styles.strengthRow}>
          <View style={[styles.strengthTrack, { backgroundColor: ui.chipBorder }]}>
            <View
              style={[
                styles.strengthFill,
                {
                  width: `${strengthPct}%`,
                  backgroundColor: strengthData.barColor,
                },
              ]}
            />
          </View>
          <Text style={[styles.strengthLabel, { color: strengthData.color }]}>
            {strengthData.labelVi} / {strengthData.labelEn}
          </Text>
        </View>
      )}

      {/* Match indicator */}
      {matches && (
        <View style={styles.matchRow}>
          <MaterialIcons
            name={isMatch ? 'check-circle' : 'cancel'}
            size={14}
            color={isMatch ? ui.successColor : ui.dangerColor}
          />
          <Text
            style={[
              styles.matchText,
              { color: isMatch ? ui.successColor : ui.dangerColor },
            ]}
          >
            {isMatch
              ? uiString('Mật khẩu khớp', 'Passwords match')
              : uiString('Mật khẩu không khớp', 'Passwords do not match')}
          </Text>
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Main Screen
// ---------------------------------------------------------------------------

export default function ChangePasswordScreen() {
  const { language } = useAppPreferences();
  const ui = useProfileTheme();
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Derived states for validation feedback
  const newStrength = checkStrength(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;
  const newPasswordMinLength = newPassword.length >= 8;
  const confirmFilled = confirmPassword.length > 0;

  /** Validation rules — shown as checklist */
  const validationRules = [
    {
      key: 'length',
      labelVi: 'Từ 8 ký tự trở lên',
      labelEn: 'At least 8 characters',
      pass: newPassword.length >= 8,
    },
    {
      key: 'upper',
      labelVi: 'Có chữ hoa (A-Z)',
      labelEn: 'Contains uppercase letter (A-Z)',
      pass: /[A-Z]/.test(newPassword),
    },
    {
      key: 'lower',
      labelVi: 'Có chữ thường (a-z)',
      labelEn: 'Contains lowercase letter (a-z)',
      pass: /[a-z]/.test(newPassword),
    },
    {
      key: 'digit',
      labelVi: 'Có chữ số (0-9)',
      labelEn: 'Contains digit (0-9)',
      pass: /\d/.test(newPassword),
    },
    {
      key: 'special',
      labelVi: 'Có ký tự đặc biệt (!@#$...)',
      labelEn: 'Contains special character (!@#$...)',
      pass: /[^A-Za-z0-9]/.test(newPassword),
    },
  ];

  // Check if all validation rules pass
  const allRulesPass = validationRules.every((r) => r.pass);

  // Check if the form is ready to submit
  const canSubmit =
    currentPassword.trim().length > 0 &&
    allRulesPass &&
    newPassword === confirmPassword &&
    !loading;

  // ------------------------------------------------------------------
  // Submit handler
  // ------------------------------------------------------------------

  const handleSubmit = useCallback(async () => {
    if (!canSubmit) return;

    // Additional client-side validation
    if (newPassword !== confirmPassword) {
      Alert.alert(uiString('Lỗi', 'Error'), uiString('Mật khẩu không khớp.', 'Passwords do not match.'));
      return;
    }

    setLoading(true);
    setSubmitted(true);

    try {
      await changePassword({
        currentPassword,
        newPassword,
        confirmPassword,
      });

      Alert.alert(
        uiString('Thành công', 'Success'),
        uiString(
          'Mật khẩu đã được thay đổi. Bạn sẽ được đăng xuất sau vài giây.',
          'Your password has been changed. You will be logged out in a few seconds.',
        ),
        [
          {
            text: 'OK',
            onPress: () => {
              // Navigate to sign-in — the backend has already invalidated all sessions
              router.replace('/signin');
            },
          },
        ],
      );
    } catch (err: any) {
      // Show error message from backend or generic fallback
      const message =
        err?.message ||
        uiString('Không thể đổi mật khẩu. Vui lòng thử lại.', 'Unable to change password. Please try again.');

      // Special case: wrong current password
      if (message.toLowerCase().includes('current') || message.toLowerCase().includes('incorrect')) {
        Alert.alert(uiString('Mật khẩu hiện tại không đúng', 'Incorrect current password'), message);
      } else {
        Alert.alert(uiString('Lỗi', 'Error'), message);
      }

      setLoading(false);
    }
  }, [canSubmit, currentPassword, newPassword, confirmPassword, uiString]);

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------

  return (
    <View style={[styles.screen, { backgroundColor: ui.pageBackground }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
          <MaterialIcons name="arrow-back-ios" size={20} color={ui.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: ui.textPrimary }]}>
          {uiString('Đổi mật khẩu', 'Change Password')}
        </Text>
        <View style={{ width: 36 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Info banner */}
          <View style={[styles.infoBanner, { backgroundColor: ui.primaryButton + '12', borderColor: ui.primaryButton + '30' }]}>
            <MaterialIcons name="lock" size={18} color={ui.primaryButton} />
            <Text style={[styles.infoBannerText, { color: ui.textSecondary }]}>
              {uiString(
                'Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, chữ số và ký tự đặc biệt.',
                'Password must be at least 8 characters and include uppercase, lowercase, digit, and special character.',
              )}
            </Text>
          </View>

          {/* Current Password */}
          <PasswordField
            label={uiString('Mật khẩu hiện tại', 'Current Password')}
            placeholder={uiString('Nhập mật khẩu hiện tại', 'Enter current password')}
            value={currentPassword}
            onChangeText={setCurrentPassword}
            ui={ui}
            language={language}
          />

          {/* New Password */}
          <PasswordField
            label={uiString('Mật khẩu mới', 'New Password')}
            placeholder={uiString('Nhập mật khẩu mới', 'Enter new password')}
            value={newPassword}
            onChangeText={setNewPassword}
            strength={newStrength}
            showMatch={confirmFilled}
            matchValue={confirmPassword}
            ui={ui}
            language={language}
          />

          {/* Confirm Password */}
          <PasswordField
            label={uiString('Xác nhận mật khẩu mới', 'Confirm New Password')}
            placeholder={uiString('Nhập lại mật khẩu mới', 'Re-enter new password')}
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            ui={ui}
            language={language}
          />

          {/* Validation Checklist */}
          {submitted && (
            <View style={[styles.checklist, { borderColor: ui.divider, backgroundColor: ui.inputBackground }]}>
              <Text style={[styles.checklistTitle, { color: ui.textSecondary }]}>
                {uiString('Yêu cầu mật khẩu', 'Password Requirements')}
              </Text>
              {validationRules.map((rule) => (
                <View key={rule.key} style={styles.checkItem}>
                  <MaterialIcons
                    name={rule.pass ? 'check-circle' : 'cancel'}
                    size={16}
                    color={rule.pass ? ui.successColor : ui.dangerColor}
                  />
                  <Text
                    style={[
                      styles.checkText,
                      { color: rule.pass ? ui.successColor : ui.textMuted },
                    ]}
                  >
                    {uiString(rule.labelVi, rule.labelEn)}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {/* Submit Button */}
          <Pressable
            onPress={handleSubmit}
            disabled={!canSubmit}
            style={({ pressed }) => [
              styles.submitButton,
              { backgroundColor: canSubmit ? ui.primaryButton : ui.textMuted },
              pressed && canSubmit && { opacity: 0.85 },
            ]}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <MaterialIcons name="lock-reset" size={18} color="#fff" />
                <Text style={styles.submitButtonText}>
                  {uiString('Đổi mật khẩu', 'Change Password')}
                </Text>
              </>
            )}
          </Pressable>

          {/* Note */}
          <Text style={[styles.noteText, { color: ui.textMuted }]}>
            {uiString(
              'Sau khi đổi mật khẩu thành công, bạn sẽ được đăng xuất khỏi tất cả các thiết bị khác để đảm bảo bảo mật.',
              'After changing your password, you will be logged out of all other devices for security.',
            )}
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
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
    paddingHorizontal: 16,
    paddingBottom: 40,
    gap: 20,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 19,
  },
  fieldGroup: {
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 4,
    gap: 8,
  },
  passwordInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    paddingVertical: 12,
  },
  strengthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  strengthTrack: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  strengthFill: {
    height: '100%',
    borderRadius: 2,
  },
  strengthLabel: {
    fontSize: 11,
    fontWeight: '700',
    minWidth: 70,
    textAlign: 'right',
  },
  matchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  matchText: {
    fontSize: 12,
    fontWeight: '600',
  },
  checklist: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  checklistTitle: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
  },
  checkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkText: {
    fontSize: 13,
    fontWeight: '500',
  },
  submitButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: 16,
    marginTop: 4,
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  noteText: {
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 18,
  },
});
