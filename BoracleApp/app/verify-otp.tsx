import React, { useState, useEffect, useRef } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { verifyOtp, resendOtp } from '../services/authService';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { saveAuthCredentials } from '../services/tokenManager';
import { useAuth } from '../contexts/AuthContext';
import {
  getPendingSignupData,
  setCurrentUserProfile,
  setRegisteredUserProfile,
  clearPendingSignupData,
  hashPassword,
} from '../shared/storage/UserProfileStore';

const OTP_LENGTH = 6;
const RESEND_TIMEOUT_SECONDS = 60;

export default function VerifyOtpScreen() {
  const { t } = useAppPreferences();
  const { setUser } = useAuth();
  const params = useLocalSearchParams<{
    email?: string | string[];
    fullName?: string | string[];
    phoneNumber?: string | string[];
    password?: string | string[];
    confirmPassword?: string | string[];
  }>();
  const email = Array.isArray(params.email) ? params.email[0] || '' : params.email || '';
  const fullName = Array.isArray(params.fullName) ? params.fullName[0] || '' : params.fullName || '';
  const phoneNumber = Array.isArray(params.phoneNumber) ? params.phoneNumber[0] || '' : params.phoneNumber || '';
  const password = Array.isArray(params.password) ? params.password[0] || '' : params.password || '';
  const confirmPassword = Array.isArray(params.confirmPassword) ? params.confirmPassword[0] || '' : params.confirmPassword || '';
  const [otpCode, setOtpCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [canResend, setCanResend] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(RESEND_TIMEOUT_SECONDS);
  const [error, setError] = useState<string>('');
  const otpInputRef = useRef<TextInput>(null);

  // Timer for resend OTP
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;

    if (!canResend && resendCountdown > 0) {
      interval = setInterval(() => {
        setResendCountdown((prev) => {
          if (prev <= 1) {
            setCanResend(true);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [resendCountdown, canResend]);

  const handleOtpChange = (text: string) => {
    // Only allow numbers and max OTP_LENGTH characters
    const filtered = text.replace(/[^0-9]/g, '').slice(0, OTP_LENGTH);
    setOtpCode(filtered);
    setError('');

    // Auto-submit when OTP is complete
    if (filtered.length === OTP_LENGTH) {
      handleVerifyOtp(filtered);
    }
  };

  const handleVerifyOtp = async (code: string = otpCode) => {
    if (code.length !== OTP_LENGTH) {
      setError(t('auth.verifyOtp.error.invalidOtp'));
      return;
    }

    try {
      setIsSubmitting(true);
      setError('');
      const response = await verifyOtp({
        email: email,
        otpCode: code,
      });

      const credentials = {
        token: response.token,
        refreshToken: response.refreshToken || '',
        type: response.type,
        userId: String(response.user.id),
        email: response.user.email,
      };

      // Save credentials securely (access token + refresh token)
      await saveAuthCredentials(credentials);

      // Load pending signup data to build full profile
      const pendingData = await getPendingSignupData();
      const pwHash = hashPassword(pendingData?.password || '');

      // Build full profile from response + pending signup data
      const profile = {
        fullName: response.user.fullName || pendingData?.fullName || email.split('@')[0],
        email: response.user.email || email,
        phoneNumber: response.user.phoneNumber || pendingData?.phoneNumber,
        birthDate: response.user.birthDate,
        gender: response.user.gender,
        height: response.user.height,
        weight: response.user.weight,
        goal: response.user.goal,
        avatarUri: response.user.avatarUrl,
        role: 'Middleman Mobile Operator',
        passwordHash: pwHash,
        updatedAt: Date.now(),
      };

      // Save profile to both storage keys
      await setRegisteredUserProfile(profile);
      await setCurrentUserProfile(profile);

      // Clear pending signup data
      await clearPendingSignupData();

      console.log('[VerifyOtp] Profile saved after OTP verification:', JSON.stringify(profile, null, 2));

      // Update auth context — this triggers RootNavigator to redirect to /setup
      setUser(credentials);

      // Navigate directly to setup (no Alert). RootNavigator's useEffect
      // detects isLoggedIn=true + onboardingDone=false and sends the user here.
      router.replace('/setup');
    } catch (err) {
      const message = err instanceof Error ? err.message : t('auth.verifyOtp.error.verifyFailed');
      setError(message);
      Alert.alert(t('auth.verifyOtp.alert.verifyFailedTitle'), message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (!canResend || isResending) return;

    try {
      setIsResending(true);
      setError('');
      const response = await resendOtp(email);

      Alert.alert(t('auth.verifyOtp.success.resendTitle'), `${response.message}\n${t('auth.verifyOtp.success.resendExpiry').replace('{n}', String(response.otpExpiresInMinutes))}`);

      // Reset countdown
      setCanResend(false);
      setResendCountdown(RESEND_TIMEOUT_SECONDS);
      setOtpCode('');
    } catch (err) {
      const message = err instanceof Error ? err.message : t('auth.verifyOtp.error.resendFailed');
      setError(message);
      Alert.alert(t('auth.verifyOtp.alert.resendFailedTitle'), message);
    } finally {
      setIsResending(false);
    }
  };

  const handleEditEmail = () => {
    router.replace({
      pathname: '/signup',
      params: {
        email,
      },
    });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
    <KeyboardAvoidingView
      style={styles.keyboardAvoid}
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 24}
    >
      <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={28} color="#00008B" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('auth.verifyOtp.headerTitle')}</Text>
        <View style={styles.backButton} />
      </View>

      <View style={styles.logoContainer}>
        <View style={styles.logoBox}>
          <View style={styles.logoClip}>
            <Image source={require('@/assets/images/logo.png')} style={styles.logo} contentFit="cover" />
          </View>
        </View>
        <Text style={styles.welcomeText}>{t('auth.verifyOtp.welcome')}</Text>
      </View>

      <View style={styles.content}>
        <Text style={styles.description}>{t('auth.verifyOtp.description')}</Text>
        <Text style={styles.emailText}>{email}</Text>

        <View style={styles.otpSection}>
          <Text style={styles.label}>{t('auth.verifyOtp.otpLabel')}</Text>
          <TextInput
            ref={otpInputRef}
            style={[styles.otpInput, error && styles.otpInputError]}
            placeholder="000000"
            placeholderTextColor="#ccc"
            value={otpCode}
            onChangeText={handleOtpChange}
            keyboardType="numeric"
            maxLength={OTP_LENGTH}
            editable={!isSubmitting}
            selectTextOnFocus
            testID="otp-input"
          />
          {error && <Text style={styles.errorText}>{error}</Text>}
        </View>

        <TouchableOpacity
          style={[styles.button, { opacity: isSubmitting ? 0.6 : 1 }]}
          onPress={() => handleVerifyOtp()}
          disabled={isSubmitting || otpCode.length !== OTP_LENGTH}
          activeOpacity={0.8}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Text style={styles.buttonText}>{t('auth.verifyOtp.button')}</Text>
          )}
        </TouchableOpacity>

        <View style={styles.resendSection}>
          <Text style={styles.resendLabel}>{t('auth.verifyOtp.didntReceive')}</Text>
          {canResend ? (
            <TouchableOpacity onPress={handleResendOtp} disabled={isResending} activeOpacity={0.7}>
              <Text style={styles.resendButtonText}>
                {isResending ? t('auth.verifyOtp.sending') : t('auth.verifyOtp.resendButton')}
              </Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.resendDisabledText}>
              {t('auth.verifyOtp.resendCountdown').replace('{n}', String(resendCountdown))}
            </Text>
          )}
        </View>

        <TouchableOpacity onPress={handleEditEmail} activeOpacity={0.7}>
          <Text style={styles.editEmailText}>{t('auth.verifyOtp.editEmail')}</Text>
        </TouchableOpacity>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#fff',
  },
  keyboardAvoid: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#00008B',
    letterSpacing: 0.5,
  },
  logoContainer: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  logoBox: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: '#f4f7ff',
    borderWidth: 1,
    borderColor: '#dfe6ff',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#2f4fb8',
    shadowOffset: {
      width: 0,
      height: 6,
    },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 4,
  },
  logoClip: {
    width: 76,
    height: 76,
    borderRadius: 38,
    overflow: 'hidden',
  },
  logo: {
    width: '100%',
    height: '100%',
  },
  welcomeText: {
    fontSize: 20,
    fontWeight: '700',
    color: '#333',
    marginBottom: 8,
  },
  content: {
    paddingHorizontal: 24,
    paddingBottom: 40,
  },
  description: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
    marginBottom: 8,
  },
  emailText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#00008B',
    marginBottom: 24,
  },
  otpSection: {
    marginBottom: 32,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 12,
  },
  otpInput: {
    borderWidth: 2,
    borderColor: '#e0e0e0',
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 18,
    fontSize: 32,
    fontWeight: '700',
    letterSpacing: 12,
    textAlign: 'center',
    color: '#00008B',
    backgroundColor: '#f9f9f9',
  },
  otpInputError: {
    borderColor: '#e74c3c',
    backgroundColor: '#ffebee',
  },
  errorText: {
    color: '#e74c3c',
    fontSize: 12,
    marginTop: 8,
    fontWeight: '500',
  },
  button: {
    backgroundColor: '#00008B',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 20,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  resendSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  resendLabel: {
    fontSize: 13,
    color: '#666',
    marginRight: 6,
  },
  resendButtonText: {
    fontSize: 13,
    color: '#00008B',
    fontWeight: '700',
  },
  resendDisabledText: {
    fontSize: 13,
    color: '#999',
    fontWeight: '500',
  },
  editEmailText: {
    fontSize: 13,
    color: '#00008B',
    textDecorationLine: 'underline',
    textAlign: 'center',
  },
});
