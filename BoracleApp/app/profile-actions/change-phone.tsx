import React, { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { MaterialIcons } from '@expo/vector-icons';
import { getApp } from '@react-native-firebase/app';
import { FirebaseAuthTypes, getAuth, signInWithPhoneNumber, signOut } from '@react-native-firebase/auth';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { useProfileTheme } from '@/components/profile/useProfileTheme';
import { changePhoneNumber } from '@/services/userService';
import { getCurrentUserProfile, setCurrentUserProfile } from '@/shared/storage/UserProfileStore';

function normalizePhoneToE164(rawInput: string) {
  const input = rawInput.trim();

  if (!input) {
    return '';
  }

  if (input.startsWith('+')) {
    const digits = input.slice(1).replace(/\D/g, '');
    return digits ? `+${digits}` : '';
  }

  const digitsOnly = input.replace(/\D/g, '');
  if (!digitsOnly) {
    return '';
  }

  if (digitsOnly.startsWith('0')) {
    return `+84${digitsOnly.slice(1)}`;
  }

  if (digitsOnly.startsWith('84')) {
    return `+${digitsOnly}`;
  }

  return `+${digitsOnly}`;
}

export default function ChangePhoneScreen() {
  const router = useRouter();
  const ui = useProfileTheme();
  const { language } = useAppPreferences();
  const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPhoneNumber, setNewPhoneNumber] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmation, setConfirmation] = useState<FirebaseAuthTypes.ConfirmationResult | null>(null);
  const [firebaseIdToken, setFirebaseIdToken] = useState<string | null>(null);
  const [verifiedPhoneNumber, setVerifiedPhoneNumber] = useState<string | null>(null);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [saving, setSaving] = useState(false);
  const authInstance = getAuth(getApp());

  const otpVerified = Boolean(firebaseIdToken && verifiedPhoneNumber);

  const normalizedPhone = normalizePhoneToE164(newPhoneNumber);

  const firebaseConfigHint = useMemo(() => {
    try {
      const app = getApp();
      const options: any = app?.options ?? {};
      const projectId = options.projectId || options.project_id;
      const appId = options.appId || options.app_id;
      const apiKey = options.apiKey || options.api_key;
      const missing = [!projectId && 'projectId', !appId && 'appId', !apiKey && 'apiKey'].filter(Boolean);

      if (missing.length > 0) {
        return tr(
          `Firebase chưa được cấu hình đúng (${missing.join(', ')}). Hãy đảm bảo có file GoogleService-Info.plist (iOS) và google-services.json (Android) trong root BoracleApp/ khi build dev client.`,
          `Firebase looks misconfigured (${missing.join(', ')}). Ensure GoogleService-Info.plist (iOS) and google-services.json (Android) exist in BoracleApp/ when building the dev client.`
        );
      }
      return '';
    } catch {
      return tr(
        'Không tìm thấy Firebase app default. Kiểm tra lại cấu hình @react-native-firebase/app.',
        'Firebase default app not found. Check @react-native-firebase/app configuration.'
      );
    }
  }, [tr]);

  function formatFirebaseAuthError(err: any) {
    const code = err?.code ? String(err.code) : '';
    const message = err?.message ? String(err.message) : '';
    const nativeMessage =
      err?.nativeErrorMessage ? String(err.nativeErrorMessage) : err?.userInfo?.NSLocalizedDescription || '';
    const debug = [code && `code=${code}`, nativeMessage && `native=${nativeMessage}`].filter(Boolean).join(' | ');
    return { code, message, nativeMessage: nativeMessage ? String(nativeMessage) : '', debug };
  }

  const validatePhone = () => {
    if (!/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) {
      Alert.alert(
        tr('Số điện thoại không hợp lệ', 'Invalid phone number'),
        tr(
          'Số điện thoại cần ở định dạng quốc tế E.164, ví dụ +84901234567.',
          'Phone number must be in E.164 format, for example +84901234567.'
        )
      );
      return false;
    }

    return true;
  };

  const handleSendOtp = async () => {
    if (Platform.OS === 'web') {
      Alert.alert(
        tr('Không hỗ trợ trên Web', 'Not supported on web'),
        tr(
          'Luồng OTP SMS đổi số hiện chạy bằng Firebase native. Hãy dùng iOS/Android dev client.',
          'This phone OTP flow uses native Firebase. Use iOS/Android dev client.'
        )
      );
      return;
    }

    if ((Constants as any).appOwnership === 'expo') {
      Alert.alert(
        tr('Không hỗ trợ trong Expo Go', 'Not supported in Expo Go'),
        tr(
          'Firebase Phone Auth cần native module. Hãy chạy development build trên máy thật.',
          'Firebase Phone Auth requires native modules. Run a development build on a real device.'
        )
      );
      return;
    }

    if ((Constants as any).isDevice === false) {
      Alert.alert(
        tr('Cần máy thật', 'Real device required'),
        tr(
          'SMS OTP Firebase thường không ổn định trên simulator/emulator. Hãy test bằng máy thật.',
          'Firebase SMS OTP is often unreliable on simulators/emulators. Test on a real device.'
        )
      );
      return;
    }

    if (!validatePhone()) {
      return;
    }

    if (firebaseConfigHint) {
      Alert.alert(tr('Thiếu cấu hình Firebase', 'Missing Firebase config'), firebaseConfigHint);
      return;
    }

    setSendingOtp(true);
    try {
      await signOut(authInstance).catch(() => undefined);
      const result = await signInWithPhoneNumber(authInstance, normalizedPhone);
      setConfirmation(result);
      setFirebaseIdToken(null);
      setVerifiedPhoneNumber(null);
      setOtpCode('');
      Alert.alert(
        tr('Đã gửi OTP', 'OTP sent'),
        tr('Vui lòng kiểm tra SMS và nhập mã OTP.', 'Please check your SMS and enter the OTP code.')
      );
    } catch (err: any) {
      const info = formatFirebaseAuthError(err);
      console.log('Send OTP error:', err);

      const platformHint =
        info.code === 'auth/internal-error'
          ? tr(
              [
                'Lỗi Firebase `auth/internal-error` thường do cấu hình Phone Auth (không phải do SĐT).',
                Platform.OS === 'ios'
                  ? '- iOS: cần cấu hình APNs cho Firebase Auth (upload APNs key/cert) và test trên máy thật.'
                  : '- Android: cần cấu hình SHA-1/SHA-256 cho app, và bật Play Integrity/DeviceCheck tuỳ dự án.',
                '- Đảm bảo Firebase Console đã bật Sign-in provider: Phone.',
                '- Nếu bạn đang chạy bằng Expo Go / simulator thì SMS OTP sẽ không hoạt động với RNFirebase; hãy dùng development build (dev client) trên máy thật.',
              ].join('\n'),
              [
                'Firebase `auth/internal-error` is usually a Phone Auth configuration issue (not the phone number).',
                Platform.OS === 'ios'
                  ? '- iOS: configure APNs for Firebase Auth (upload APNs key/cert) and test on a real device.'
                  : '- Android: configure SHA-1/SHA-256 for the app and enable Play Integrity/DeviceCheck as needed.',
                '- Make sure Firebase Console has Phone sign-in provider enabled.',
                '- If you are using Expo Go / a simulator, SMS OTP will not work with RNFirebase; use a development build (dev client) on a real device.',
              ].join('\n')
            )
          : '';

      const detail = info.debug ? `\n\n${info.debug}` : '';
      Alert.alert(
        tr('Không gửi được OTP', 'Failed to send OTP'),
        `${info.message || 'Unable to send OTP.'}${platformHint ? `\n\n${platformHint}` : ''}${detail}`
      );
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!confirmation) {
      Alert.alert(
        tr('Chưa gửi OTP', 'OTP not sent'),
        tr('Bạn cần gửi OTP trước khi xác thực.', 'You need to send OTP before verification.')
      );
      return;
    }

    if (!otpCode.trim()) {
      Alert.alert(tr('Thiếu OTP', 'Missing OTP'), tr('Vui lòng nhập mã OTP.', 'Please enter OTP code.'));
      return;
    }

    setVerifyingOtp(true);
    try {
      const credential = await confirmation.confirm(otpCode.trim());
      const user = credential?.user;

      if (!user) {
        throw new Error('Firebase authentication returned empty user credential.');
      }

      const token = await user.getIdToken(true);

      setFirebaseIdToken(token);
      setVerifiedPhoneNumber(normalizedPhone);

      await signOut(authInstance).catch(() => undefined);

      Alert.alert(
        tr('Xác thực thành công', 'Verification successful'),
        tr('Số điện thoại đã được xác thực, bạn có thể đổi số ngay bây giờ.', 'Phone number is verified, you can now confirm the change.')
      );
    } catch (err: any) {
      Alert.alert(tr('OTP không hợp lệ', 'Invalid OTP'), err?.message || 'Unable to verify OTP.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleSubmit = async () => {
    if (!currentPassword.trim()) {
      Alert.alert(tr('Thiếu mật khẩu', 'Missing password'), tr('Vui lòng nhập mật khẩu hiện tại.', 'Please enter your current password.'));
      return;
    }

    if (!validatePhone()) {
      return;
    }

    if (!otpVerified || !firebaseIdToken || verifiedPhoneNumber !== normalizedPhone) {
      Alert.alert(
        tr('Chưa xác thực OTP', 'OTP not verified'),
        tr('Vui lòng gửi và xác thực OTP cho đúng số điện thoại mới trước khi đổi.', 'Please send and verify OTP for the exact new phone number before changing.')
      );
      return;
    }

    setSaving(true);
    try {
      const updated = await changePhoneNumber({
        currentPassword,
        newPhoneNumber: normalizedPhone,
        firebaseIdToken,
      });

      const local = await getCurrentUserProfile();
      if (local) {
        await setCurrentUserProfile({
          ...local,
          phoneNumber: updated.phoneNumber,
        });
      }

      Alert.alert(tr('Thành công', 'Success'), tr('Đổi số điện thoại thành công.', 'Phone number updated successfully.'), [
        { text: 'OK', onPress: () => router.back() },
      ]);
    } catch (err: any) {
      Alert.alert(tr('Lỗi', 'Error'), err?.message || 'Failed to change phone number.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
    >
      <ScrollView style={[styles.screen, { backgroundColor: ui.pageBackground }]} keyboardShouldPersistTaps="handled">
        <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}> 
        <View style={styles.titleRow}>
          <MaterialIcons name="phone" size={20} color={ui.primaryButton} />
          <Text style={[styles.title, { color: ui.textPrimary }]}>{tr('Đổi số điện thoại', 'Change phone number')}</Text>
        </View>

        <Text style={[styles.hint, { color: ui.textSecondary }]}>
          {tr(
            'Bạn cần xác thực OTP SMS bằng Firebase cho số mới, sau đó nhập mật khẩu hiện tại để hoàn tất đổi số.',
            'You must verify Firebase SMS OTP for the new phone number, then enter your current password to complete the change.'
          )}
        </Text>

        <View style={styles.inputWrap}>
          <Text style={[styles.inputLabel, { color: ui.textSecondary }]}>{tr('Số điện thoại mới', 'New phone number')}</Text>
          <TextInput
            style={[styles.inputField, { backgroundColor: ui.inputBackground, borderColor: ui.divider, color: ui.textPrimary }]}
            placeholder={tr('Ví dụ: +84901234567 hoặc 0901234567', 'Example: +84901234567 or 0901234567')}
            placeholderTextColor={ui.textMuted}
            value={newPhoneNumber}
            onChangeText={(value: string) => {
              setNewPhoneNumber(value);
              setFirebaseIdToken(null);
              setVerifiedPhoneNumber(null);
            }}
            keyboardType="phone-pad"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <Pressable
          onPress={handleSendOtp}
          disabled={sendingOtp || saving}
          style={[styles.secondaryBtn, { borderColor: ui.primaryButton, opacity: sendingOtp || saving ? 0.6 : 1 }]}
        >
          <Text style={[styles.secondaryText, { color: ui.primaryButton }]}>
            {sendingOtp ? tr('Đang gửi OTP...', 'Sending OTP...') : tr('Gửi OTP SMS', 'Send OTP SMS')}
          </Text>
        </Pressable>

        <View style={styles.inputWrap}>
          <Text style={[styles.inputLabel, { color: ui.textSecondary }]}>{tr('Mã OTP', 'OTP code')}</Text>
          <TextInput
            style={[styles.inputField, { backgroundColor: ui.inputBackground, borderColor: ui.divider, color: ui.textPrimary }]}
            placeholder={tr('Nhập mã OTP', 'Enter OTP code')}
            placeholderTextColor={ui.textMuted}
            value={otpCode}
            onChangeText={setOtpCode}
            keyboardType="number-pad"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <Pressable
          onPress={handleVerifyOtp}
          disabled={verifyingOtp || saving || !confirmation}
          style={[styles.secondaryBtn, { borderColor: ui.primaryButton, opacity: verifyingOtp || saving || !confirmation ? 0.6 : 1 }]}
        >
          <Text style={[styles.secondaryText, { color: ui.primaryButton }]}>
            {verifyingOtp ? tr('Đang xác thực OTP...', 'Verifying OTP...') : tr('Xác thực OTP', 'Verify OTP')}
          </Text>
        </Pressable>

        <Text style={[styles.otpStatus, { color: otpVerified ? '#008A2E' : ui.textSecondary }]}> 
          {otpVerified
            ? tr('OTP đã xác thực cho số hiện tại.', 'OTP verified for current phone number.')
            : tr('Bạn chưa xác thực OTP.', 'OTP is not verified yet.')}
        </Text>

        <View style={styles.inputWrap}>
          <Text style={[styles.inputLabel, { color: ui.textSecondary }]}>{tr('Mật khẩu hiện tại', 'Current password')}</Text>
          <TextInput
            style={[styles.inputField, { backgroundColor: ui.inputBackground, borderColor: ui.divider, color: ui.textPrimary }]}
            placeholder={tr('Nhập mật khẩu', 'Enter password')}
            placeholderTextColor={ui.textMuted}
            value={currentPassword}
            onChangeText={setCurrentPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <Pressable onPress={handleSubmit} disabled={saving} style={[styles.submitBtn, { backgroundColor: saving ? ui.divider : ui.primaryButton }]}> 
          <Text style={styles.submitText}>{saving ? tr('Đang xử lý...', 'Processing...') : tr('Xác nhận đổi số', 'Confirm change')}</Text>
        </Pressable>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    padding: 16,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  hint: {
    fontSize: 13,
    lineHeight: 18,
  },
  inputWrap: {
    gap: 6,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  inputField: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '500',
  },
  submitBtn: {
    marginTop: 4,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryText: {
    fontSize: 14,
    fontWeight: '700',
  },
  otpStatus: {
    fontSize: 12,
    fontWeight: '600',
  },
  submitText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
});
