import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { requestForgotPasswordOtp, resetPasswordWithOtp } from '../services/authService';

type Step = 'email' | 'reset';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;

export default function ForgotPasswordScreen() {
  const params = useLocalSearchParams<{ email?: string }>();
  const initialEmail = typeof params.email === 'string' ? params.email : '';

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState(initialEmail);
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [otpExpiryMinutes, setOtpExpiryMinutes] = useState<number | null>(null);

  const normalizedEmail = useMemo(() => email.trim().toLowerCase(), [email]);

  const handleRequestOtp = async () => {
    setError(null);
    if (!EMAIL_RE.test(normalizedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    try {
      setIsSubmitting(true);
      const response = await requestForgotPasswordOtp({ email: normalizedEmail });
      setOtpExpiryMinutes(response.otpExpiresInMinutes);
      setStep('reset');
      Alert.alert('Check your email', response.message || 'OTP sent for password reset.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request reset OTP.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    setError(null);
    if (!/^[0-9]{6}$/.test(otpCode.trim())) {
      setError('OTP must be 6 digits.');
      return;
    }
    if (!PASSWORD_RE.test(newPassword)) {
      setError('Password must be 8+ chars, include upper, lower, number, and special char.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    try {
      setIsSubmitting(true);
      const response = await resetPasswordWithOtp({
        email: normalizedEmail,
        otpCode: otpCode.trim(),
        newPassword,
      });
      Alert.alert('Password reset', response.message || 'Password reset successful.', [
        {
          text: 'Sign in',
          onPress: () => router.replace({ pathname: '/signin', params: { email: normalizedEmail } }),
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrimary = step === 'email' ? handleRequestOtp : handleResetPassword;

  return (
    <KeyboardAvoidingView
      style={styles.keyboardView}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 10}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardType="default"
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={28} color="#00008B" />
        </TouchableOpacity>

        <View style={styles.header}>
          <View style={styles.iconWrap}>
            <Ionicons name="key-outline" size={34} color="#00008B" />
          </View>
          <Text style={styles.title}>Forgot Password?</Text>
          <Text style={styles.subtitle}>
            {step === 'email'
              ? 'Enter your account email and we will send a reset OTP.'
              : `Enter the OTP${otpExpiryMinutes ? ` sent within ${otpExpiryMinutes} minutes` : ''} and choose a new password.`}
          </Text>
        </View>

        <View style={styles.form}>
          <Text style={styles.label}>Email</Text>
          <View style={styles.inputContainer}>
            <Ionicons name="mail-outline" size={20} color="#999" style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="Enter your email"
              placeholderTextColor="#999"
              value={email}
              onChangeText={setEmail}
              editable={step === 'email' && !isSubmitting}
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </View>

          {step === 'reset' && (
            <>
              <Text style={styles.label}>OTP Code</Text>
              <View style={styles.inputContainer}>
                <Ionicons name="shield-checkmark-outline" size={20} color="#999" style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="6-digit OTP"
                  placeholderTextColor="#999"
                  value={otpCode}
                  onChangeText={(text) => setOtpCode(text.replace(/\D/g, '').slice(0, 6))}
                  keyboardType="number-pad"
                  maxLength={6}
                />
              </View>

              <Text style={styles.label}>New Password</Text>
              <View style={styles.inputContainer}>
                <Ionicons name="lock-closed-outline" size={20} color="#999" style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Enter new password"
                  placeholderTextColor="#999"
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                />
                <TouchableOpacity onPress={() => setShowPassword((v) => !v)} style={styles.eyeIcon}>
                  <Ionicons name={showPassword ? 'eye-outline' : 'eye-off-outline'} size={20} color="#999" />
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>Confirm Password</Text>
              <View style={styles.inputContainer}>
                <Ionicons name="lock-closed-outline" size={20} color="#999" style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Confirm new password"
                  placeholderTextColor="#999"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                />
              </View>
            </>
          )}

          {error && <Text style={styles.errorText}>{error}</Text>}

          <TouchableOpacity
            style={[styles.primaryButton, isSubmitting && styles.primaryButtonDisabled]}
            onPress={handlePrimary}
            disabled={isSubmitting}
            activeOpacity={0.85}
          >
            {isSubmitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>{step === 'email' ? 'SEND OTP' : 'RESET PASSWORD'}</Text>
            )}
          </TouchableOpacity>

          {step === 'reset' && (
            <TouchableOpacity style={styles.secondaryButton} onPress={handleRequestOtp} disabled={isSubmitting}>
              <Text style={styles.secondaryButtonText}>Resend OTP</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.signInButton}
            onPress={() => router.replace({ pathname: '/signin', params: { email: normalizedEmail } })}
          >
            <Text style={styles.signInText}>Back to Sign In</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardView: { flex: 1, backgroundColor: '#FFFFFF' },
  container: { flex: 1, backgroundColor: '#FFFFFF' },
  content: { paddingHorizontal: 30, paddingTop: 56, paddingBottom: 36 },
  backButton: { width: 40, height: 40, justifyContent: 'center', marginBottom: 22 },
  header: { alignItems: 'center', marginBottom: 34 },
  iconWrap: {
    width: 70,
    height: 70,
    borderRadius: 22,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  title: { fontSize: 28, fontWeight: '800', color: '#00008B', marginBottom: 8 },
  subtitle: { fontSize: 14, color: '#666', textAlign: 'center', lineHeight: 21 },
  form: { width: '100%' },
  label: { fontSize: 14, fontWeight: '600', color: '#333', marginBottom: 8, marginTop: 12 },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    borderRadius: 12,
    paddingHorizontal: 15,
    height: 50,
  },
  inputIcon: { marginRight: 10 },
  input: { flex: 1, fontSize: 14, color: '#333' },
  eyeIcon: { padding: 5 },
  errorText: { color: '#FF3B30', fontSize: 13, fontWeight: '500', marginTop: 12 },
  primaryButton: {
    backgroundColor: '#00008B',
    borderRadius: 12,
    height: 52,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 24,
  },
  primaryButtonDisabled: { opacity: 0.7 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  secondaryButton: { alignItems: 'center', paddingVertical: 14 },
  secondaryButtonText: { color: '#00008B', fontSize: 14, fontWeight: '700' },
  signInButton: { alignItems: 'center', marginTop: 12 },
  signInText: { color: '#333', fontSize: 14, fontWeight: '600' },
});
