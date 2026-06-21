import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { ServerUrlSetting } from "@/components/settings/ServerUrlSetting";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import * as Application from "expo-application";
import * as WebBrowser from "expo-web-browser";
// import * as Google from "expo-auth-session/providers/google";
import { signIn, signInWithGoogle, GooglePlatform, refreshAccessToken } from "../services/authService";
import {
  clearRememberedEmail,
  getAuthCredentials,
  getRefreshToken,
  getRememberedEmail,
  saveAuthCredentials,
  saveRememberedEmail,
  updateAuthTokens,
} from "../services/tokenManager";
import {
  authenticateWithBiometric,
  getBiometricHardwareSupport,
  isBiometricLoginEnabled,
} from "../services/securityService";
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { useAuth } from "../contexts/AuthContext";
import {
  deriveNameFromEmail,
  getCurrentUserProfile,
  getRegisteredUserProfile,
  hashPassword,
  setCurrentUserProfile,
  setRegisteredUserProfile,
  type AppUserProfile,
} from "../shared/storage/UserProfileStore";
import { getOnboardingCompleted } from "../shared/preferences/AppPreferencesStore";
import { scheduleBackgroundSync } from "../domains/healthconnect/core/UnifiedSyncBridge";
import { useAppPreferences } from "@/shared/preferences/AppPreferencesContext";
import { registerFCMTokenAfterLogin } from "../domains/notifications/notificationService";

export default function SignInScreen() {
  const { t } = useAppPreferences();
  const { setUser } = useAuth();
  const params = useLocalSearchParams<{ email?: string }>();
  const appExtra = (Constants.expoConfig?.extra ?? {}) as {
    googleAuth?: {
      androidClientId?: string;
      iosClientId?: string;
      webClientId?: string;
    };
  };

  const androidGoogleClientId =
    process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ||
    appExtra.googleAuth?.androidClientId ||
    "";
  const iosGoogleClientId =
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ||
    appExtra.googleAuth?.iosClientId ||
    "";
  const webGoogleClientId =
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || appExtra.googleAuth?.webClientId || '';
  const missingClientIdPlaceholder = "MISSING_GOOGLE_CLIENT_ID";

  // Use Web Client ID for webClientId on all platforms (including Android)
  const effectiveWebClientId = webGoogleClientId;
  const isGoogleConfiguredForPlatform =
    Platform.OS === "ios"
      ? Boolean(iosGoogleClientId)
      : Platform.OS === "android"
        ? Boolean(androidGoogleClientId)
        : Boolean(webGoogleClientId);

  const [showServerModal, setShowServerModal] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const [isBiometricSubmitting, setIsBiometricSubmitting] = useState(false);
  const [biometricEnabledForLogin, setBiometricEnabledForLogin] =
    useState(false);
  const [biometricLabel, setBiometricLabel] = useState("Biometric");
  const [errors, setErrors] = useState<{
    email?: string;
    password?: string;
  }>({});

  const passwordInputRef = useRef<TextInput>(null);

  // Initialize Google Sign-In — reads androidClientId from google-services.json automatically
  GoogleSignin.configure({
    iosClientId: iosGoogleClientId,
    webClientId: effectiveWebClientId,
    scopes: ['openid', 'profile', 'email'],
  });

  const getDeviceId = async () => {
    try {
      if (Platform.OS === "android") {
        return Application.getAndroidId() || "";
      }

      if (Platform.OS === "ios") {
        return (await Application.getIosIdForVendorAsync()) || "";
      }

      return "";
    } catch {
      return "";
    }
  };

  React.useEffect(() => {
    if (typeof params.email === "string" && params.email.trim()) {
      setEmail(params.email);
    }
  }, [params.email]);

  React.useEffect(() => {
    async function hydrateRememberedEmail() {
      if (typeof params.email === "string" && params.email.trim()) {
        return;
      }

      const rememberedEmail = await getRememberedEmail();
      if (rememberedEmail) {
        setEmail(rememberedEmail);
      }
    }

    hydrateRememberedEmail();
  }, [params.email]);

  React.useEffect(() => {
    async function hydrateBiometricQuickLoginState() {
      const [support, biometricEnabled] = await Promise.all([
        getBiometricHardwareSupport(),
        isBiometricLoginEnabled(),
      ]);

      if (support.supportedTypes.includes("facial")) {
        setBiometricLabel("Face ID / Touch ID");
      } else if (support.supportedTypes.includes("fingerprint")) {
        setBiometricLabel("Fingerprint");
      } else {
        setBiometricLabel("Biometric");
      }

      // Show fingerprint button if biometric is enabled AND device supports it
      // Note: We don't require saved credentials here - those are checked on click
      const canUseBiometric =
        biometricEnabled &&
        support.hasHardware &&
        support.isEnrolled;

      setBiometricEnabledForLogin(canUseBiometric);

      // Only auto-fill email from stored auth credentials if no email param provided
      if (!email) {
        const storedCreds = await getAuthCredentials();
        if (storedCreds?.email) {
          setEmail(storedCreds.email);
        }
      }
    }

    hydrateBiometricQuickLoginState().catch(() => {
      setBiometricEnabledForLogin(false);
    });
  }, []);

  const validateEmail = (value: string) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(value);
  };

  const validatePassword = (value: string) => {
    const passwordRegex =
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;
    return passwordRegex.test(value);
  };

  const handleSignIn = async () => {
    const newErrors: typeof errors = {};

    if (!email.trim()) {
      newErrors.email = t('auth.error.emailRequired');
    } else if (!validateEmail(email.trim())) {
      newErrors.email = t('auth.error.emailInvalid');
    }

    if (!password) {
      newErrors.password = t('auth.error.passwordRequired');
    }

    setErrors(newErrors);

    if (Object.keys(newErrors).length > 0) {
      return;
    }

    try {
      setIsSubmitting(true);
      const response = await signIn({
        email: email.trim(),
        password,
      });

      await saveAuthCredentials({
        token: response.token,
        refreshToken: response.refreshToken || "",
        type: response.type,
        userId: String(response.user.id),
        email: response.user.email,
      });

      // Persist password hash locally so Change Password flow can verify it
      const pwHash = hashPassword(password);
      const existingRegistered = await getRegisteredUserProfile();
      const existingCurrent = await getCurrentUserProfile();

      // Build full profile from backend response + local overrides
      const baseProfile: AppUserProfile = existingRegistered ??
        existingCurrent ?? {
          fullName: response.user.fullName || deriveNameFromEmail(response.user.email),
          email: response.user.email,
          phoneNumber: response.user.phoneNumber || undefined,
          role: 'Middleman Mobile Operator',
          updatedAt: Date.now(),
        };
      const updatedProfile: AppUserProfile = {
        ...baseProfile,
        fullName: response.user.fullName || baseProfile.fullName || deriveNameFromEmail(response.user.email),
        email: response.user.email,
        phoneNumber: response.user.phoneNumber || baseProfile.phoneNumber,
        birthDate: response.user.birthDate || baseProfile.birthDate,
        gender: (response.user.gender as 'male' | 'female' | 'other') || baseProfile.gender,
        height: response.user.height || baseProfile.height,
        weight: response.user.weight || baseProfile.weight,
        goal: response.user.goal || baseProfile.goal,
        avatarUri: response.user.avatarUrl || baseProfile.avatarUri,
        passwordHash: pwHash,
        updatedAt: Date.now(),
      };
      await setRegisteredUserProfile(updatedProfile);
      await setCurrentUserProfile(updatedProfile);

      console.log('[SignIn] Profile saved:', JSON.stringify(updatedProfile, null, 2));

      const userId = String(response.user.id);
      setUser({
        token: response.token,
        refreshToken: response.refreshToken || "",
        type: response.type,
        userId,
        email: response.user.email,
      });

      // Start background sync after successful login - Native WorkManager
      try {
        console.log('[SignIn] Starting background sync after login...');
        await scheduleBackgroundSync();
        console.log('[SignIn] Background sync started successfully');
      } catch (syncError) {
        console.warn('[SignIn] Failed to start background sync:', syncError);
      }

      // Register FCM token with backend after successful login
      try {
        console.log('[SignIn] Registering FCM token with backend...');
        await registerFCMTokenAfterLogin();
        console.log('[SignIn] FCM token registered successfully');
      } catch (fcmError) {
        console.warn('[SignIn] Failed to register FCM token:', fcmError);
      }

      const onboardingDone = await getOnboardingCompleted(userId);
      const redirectTo = onboardingDone ? "/(tabs)" : "/setup";

      router.replace(redirectTo);
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : t('auth.error.loginFailed');
      const isBadCredentials = rawMessage.trim().toLowerCase() === 'bad credentials';
      const message = isBadCredentials ? t('auth.error.loginFailed') : rawMessage;
      setErrors((prev) => ({ ...prev, [isBadCredentials ? 'password' : 'email']: message }));
      Alert.alert(t('auth.signin.title'), message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSocialSignIn = (provider: string) => {
    if (provider === "Google") {
      void handleGoogleSignIn();
      return;
    }
    if (provider === "Biometric") {
      void handleBiometricSignIn();
      return;
    }
    Alert.alert(
      `${provider} Sign-In`,
      `${provider} login will be connected later.`,
    );
  };

  const handleBiometricSignIn = async () => {
    if (isSubmitting || isGoogleSubmitting || isBiometricSubmitting) return;

    try {
      setIsBiometricSubmitting(true);

      const enabled = await isBiometricLoginEnabled();
      if (!enabled) {
        Alert.alert(
          t('auth.signin.title'),
          t('auth.error.loginFailed'),
        );
        return;
      }

      const storedRefreshToken = await getRefreshToken();
      if (!storedRefreshToken) {
        Alert.alert(
          t('auth.signin.title'),
          t('auth.error.loginFailed'),
        );
        return;
      }

      const biometricResult = await authenticateWithBiometric(
        t('auth.signin.button'),
        t('auth.signin.subtitle'),
      );
      if (!biometricResult.success) {
        if (biometricResult.status !== "cancelled") {
          Alert.alert(t('auth.signin.title'), biometricResult.message);
        }
        return;
      }

      // Use refresh token to get new access token — works for all auth methods
      const refreshResponse = await refreshAccessToken({ refreshToken: storedRefreshToken });
      const newRefreshToken = refreshResponse.refreshToken || storedRefreshToken;
      await updateAuthTokens(refreshResponse.token, newRefreshToken);

      // Restore session from stored credentials + existing profile
      const storedCreds = await getAuthCredentials();
      const userId = storedCreds?.userId ?? '';
      setUser({
        token: refreshResponse.token,
        refreshToken: newRefreshToken,
        type: refreshResponse.type,
        userId,
        email: storedCreds?.email ?? '',
      });

      try {
        await scheduleBackgroundSync();
      } catch (syncError) {
        console.warn('[SignIn] Failed to start background sync:', syncError);
      }

      try {
        await registerFCMTokenAfterLogin();
      } catch (fcmError) {
        console.warn('[SignIn] Failed to register FCM token:', fcmError);
      }

      const onboardingDone = await getOnboardingCompleted(userId);
      const redirectTo = onboardingDone ? "/(tabs)" : "/setup";
      router.replace(redirectTo);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : t('auth.error.loginFailed');
      Alert.alert(t('auth.signin.title'), message);
    } finally {
      setIsBiometricSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    console.log('[Google Auth] handleGoogleSignIn called');
    if (!isGoogleConfiguredForPlatform) {
      const missingKey =
        Platform.OS === "ios"
          ? "EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID"
          : Platform.OS === "android"
            ? "EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID"
            : "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID";
      Alert.alert(
        "Google Sign-In Not Configured",
        `Missing ${missingKey}. Please set this env var and restart Expo.`,
      );
      return;
    }

    try {
      setIsGoogleSubmitting(true);

      // Configure Google Sign-In for native mobile (Android/iOS)
      const configureOptions: Parameters<typeof GoogleSignin.configure>[0] = {
        iosClientId: Platform.OS === 'ios' ? iosGoogleClientId : undefined,
        webClientId: effectiveWebClientId,
        offlineAccess: false,
      };
      await GoogleSignin.configure(configureOptions);
      console.log('[Google Auth] GoogleSignin.configure() called, platform:', Platform.OS);

      // Sign out first to force account picker to show
      await GoogleSignin.signOut();
      console.log('[Google Auth] calling GoogleSignin.signIn()...');
      const signInResponse = await GoogleSignin.signIn();
      console.log('[Google Auth] signIn() response type:', signInResponse.type);
      if (signInResponse.type !== 'success') {
        setIsGoogleSubmitting(false);
        return;
      }

      console.log('[Google Auth] Getting tokens...');
      const tokens = await GoogleSignin.getTokens();
      const idToken = tokens.idToken;
      console.log('[Google Auth] idToken:', idToken ? 'present' : 'MISSING');
      if (!idToken) {
        setIsGoogleSubmitting(false);
        Alert.alert(t('auth.error.googleFailed'), t('auth.error.loginFailed'));
        return;
      }

      // Send correct platform to backend for proper client ID verification
      const platform: GooglePlatform =
        Platform.OS === 'ios' ? 'IOS' : Platform.OS === 'android' ? 'ANDROID' : 'WEB';
      const deviceId = await getDeviceId();

      const payload = {
        idToken,
        platform,
        deviceId,
        deviceName: Constants.deviceName || '',
        deviceType: Platform.OS.toUpperCase(),
      };
      console.log('[Google Auth] Sending to backend:', {
        ...payload,
        idToken: idToken ? '[present]' : '[missing]',
      });

      const response = await signInWithGoogle(payload);

      await saveAuthCredentials({
        token: response.token,
        refreshToken: response.refreshToken || '',
        type: response.type,
        userId: String(response.user.id),
        email: response.user.email,
      });

      // Save user profile after successful Google sign-in
      const existingRegisteredGoogle = await getRegisteredUserProfile();
      const existingCurrentGoogle = await getCurrentUserProfile();
      const baseProfileGoogle: AppUserProfile = existingRegisteredGoogle ?? existingCurrentGoogle ?? {
        fullName: response.user.fullName || deriveNameFromEmail(response.user.email),
        email: response.user.email,
        phoneNumber: response.user.phoneNumber || undefined,
        role: 'Middleman Mobile Operator',
        updatedAt: Date.now(),
      };
      const updatedProfileGoogle: AppUserProfile = {
        ...baseProfileGoogle,
        fullName: response.user.fullName || baseProfileGoogle.fullName || deriveNameFromEmail(response.user.email),
        email: response.user.email,
        phoneNumber: response.user.phoneNumber || baseProfileGoogle.phoneNumber,
        birthDate: response.user.birthDate || baseProfileGoogle.birthDate,
        gender: (response.user.gender as 'male' | 'female' | 'other') || baseProfileGoogle.gender,
        height: response.user.height || baseProfileGoogle.height,
        weight: response.user.weight || baseProfileGoogle.weight,
        goal: response.user.goal || baseProfileGoogle.goal,
        avatarUri: response.user.avatarUrl || baseProfileGoogle.avatarUri,
        updatedAt: Date.now(),
      };
      await setRegisteredUserProfile(updatedProfileGoogle);
      await setCurrentUserProfile(updatedProfileGoogle);

      console.log('[SignIn] Google login profile saved:', JSON.stringify(updatedProfileGoogle, null, 2));

      const userId = String(response.user.id);
      setUser({
        token: response.token,
        refreshToken: response.refreshToken || '',
        type: response.type,
        userId,
        email: response.user.email,
      });

      // Start background sync after successful login - Native WorkManager
      try {
        console.log('[SignIn] Starting background sync after login...');
        await scheduleBackgroundSync();
        console.log('[SignIn] Background sync started successfully');
      } catch (syncError) {
        console.warn('[SignIn] Failed to start background sync:', syncError);
      }

      // Register FCM token with backend after successful Google login
      try {
        console.log('[SignIn] Registering FCM token with backend...');
        await registerFCMTokenAfterLogin();
        console.log('[SignIn] FCM token registered successfully');
      } catch (fcmError) {
        console.warn('[SignIn] Failed to register FCM token:', fcmError);
      }

      const onboardingDone = await getOnboardingCompleted(userId);
      const redirectTo = onboardingDone ? "/(tabs)" : "/setup";

      router.replace(redirectTo);
    } catch (error: unknown) {
      console.log('[Google Auth] signIn error:', error);
      const knownError = error as { code?: string };
      if (knownError.code === 'SIGN_IN_CANCELLED') {
        // User cancelled — not an error, just reset state
        setIsGoogleSubmitting(false);
        return;
      }
      const message =
        error instanceof Error ? error.message : t('auth.error.googleFailed');
      Alert.alert(t('auth.error.googleFailed'), message);
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.keyboardAvoid}
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 24}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.container}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{t('auth.signin.title')}</Text>
          </View>

          <View style={styles.logoContainer}>
            <View style={styles.logoBox}>
              <Image
                source={require("@/assets/images/logo.png")}
                style={styles.logo}
                contentFit="contain"
              />
            </View>
            <Text style={styles.welcomeText}>{t('auth.signin.welcome')}</Text>
          </View>

          <Text style={styles.subtitle}>{t('auth.signin.subtitle')}</Text>

          <View style={styles.form}>
            <Text style={styles.label}>{t('auth.signin.emailLabel')}</Text>
            <View
              style={[styles.inputContainer, errors.email && styles.inputError]}
            >
              <Ionicons
                name="mail-outline"
                size={20}
                color="#999"
                style={styles.inputIcon}
              />
              <TextInput
                style={styles.input}
                placeholder={t('auth.signin.emailPlaceholder')}
                placeholderTextColor="#999"
                value={email}
                onChangeText={(text) => {
                  setEmail(text);
                  if (errors.email) setErrors({ ...errors, email: undefined });
                }}
                keyboardType="email-address"
                autoCapitalize="none"
                returnKeyType="next"
                onSubmitEditing={() => passwordInputRef.current?.focus()}
                blurOnSubmit={false}
              />
            </View>
            {errors.email && <Text style={styles.errorText}>{errors.email}</Text>}

            <Text style={styles.label}>{t('auth.signin.passwordLabel')}</Text>
            <View
              style={[styles.inputContainer, errors.password && styles.inputError]}
            >
              <Ionicons
                name="lock-closed-outline"
                size={20}
                color="#999"
                style={styles.inputIcon}
              />
              <TextInput
                ref={passwordInputRef}
                style={styles.input}
                placeholder={t('auth.signin.passwordPlaceholder')}
                placeholderTextColor="#999"
                value={password}
                onChangeText={(text) => {
                  setPassword(text);
                  if (errors.password)
                    setErrors({ ...errors, password: undefined });
                }}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                returnKeyType="done"
                onSubmitEditing={handleSignIn}
                blurOnSubmit={false}
              />
              <TouchableOpacity
                onPress={() => setShowPassword(!showPassword)}
                style={styles.eyeIcon}
              >
                <Ionicons
                  name={showPassword ? "eye-outline" : "eye-off-outline"}
                  size={20}
                  color="#999"
                />
              </TouchableOpacity>
            </View>
            {errors.password && (
              <Text style={styles.errorText}>{errors.password}</Text>
            )}

            <TouchableOpacity
              style={styles.forgotPassword}
              onPress={() => router.push("/forgot-password")}
            >
              <Text style={styles.forgotPasswordText}>{t('auth.signin.forgotPassword')}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.rememberMeRow}
              onPress={() => setRememberMe((prev) => !prev)}
              activeOpacity={0.8}
            >
              <Ionicons
                name={rememberMe ? "checkbox" : "square-outline"}
                size={20}
                color={rememberMe ? "#00008B" : "#999"}
              />
              <Text style={styles.rememberMeText}>{t('auth.signin.rememberMe')}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.signInButton,
                isSubmitting && styles.signInButtonDisabled,
              ]}
              onPress={handleSignIn}
              activeOpacity={0.8}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.signInButtonText}>{t('auth.signin.button')}</Text>
              )}
            </TouchableOpacity>

            <View style={styles.dividerContainer}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>{t('auth.or')}</Text>
              <View style={styles.dividerLine} />
            </View>

            <View style={styles.socialContainer}>
              <TouchableOpacity
                style={[
                  styles.socialButton,
                  isGoogleSubmitting && styles.socialButtonDisabled,
                ]}
                onPress={() => handleSocialSignIn("Google")}
                disabled={
                  isGoogleSubmitting ||
                  isSubmitting ||
                  !isGoogleConfiguredForPlatform
                }
              >
                <Ionicons name="logo-google" size={28} color="#DB4437" />
              </TouchableOpacity>
              {biometricEnabledForLogin && (
                <TouchableOpacity
                  style={[
                    styles.socialButton,
                    isBiometricSubmitting && styles.socialButtonDisabled,
                  ]}
                  onPress={() => handleSocialSignIn("Biometric")}
                  disabled={
                    isBiometricSubmitting || isSubmitting || isGoogleSubmitting
                  }
                >
                  {isBiometricSubmitting ? (
                    <ActivityIndicator size="small" color="#00008B" />
                  ) : (
                    <Ionicons
                      name={
                        biometricLabel.includes("Face")
                          ? "scan-outline"
                          : "finger-print-outline"
                      }
                      size={28}
                      color="#00008B"
                    />
                  )}
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.signUpContainer}>
              <Text style={styles.signUpText}>{t('auth.signin.noAccount')} </Text>
              <TouchableOpacity onPress={() => router.push("/signup")}>
                <Text style={styles.signUpLink}>{t('auth.signin.signUp')}</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.serverConfigBtn}
              onPress={() => setShowServerModal(true)}
            >
              <Ionicons name="settings-outline" size={13} color="#bbb" />
              <Text style={styles.serverConfigText}>{t('auth.serverConfig')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      <Modal
        visible={showServerModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowServerModal(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{t('auth.serverConfigTitle')}</Text>
            <TouchableOpacity onPress={() => setShowServerModal(false)}>
              <Ionicons name="close" size={24} color="#333" />
            </TouchableOpacity>
          </View>
          <ServerUrlSetting onSaved={() => setShowServerModal(false)} />
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardAvoid: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  serverConfigBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 12,
    marginTop: 4,
  },
  serverConfigText: {
    fontSize: 12,
    color: '#bbb',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: '#fff',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#111',
  },
  scrollContent: {
    flexGrow: 1,
  },
  container: {
    flex: 1,
    paddingHorizontal: 24,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 50,
    paddingBottom: 20,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: "#00008B",
  },
  logoContainer: {
    alignItems: "center",
    marginTop: 10,
    marginBottom: 20,
  },
  logoBox: {
    width: 100,
    height: 100,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: "#00008B",
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 15,
  },
  logo: {
    width: 70,
    height: 70,
  },
  welcomeText: {
    fontSize: 24,
    fontWeight: "700",
    color: "#00008B",
    letterSpacing: 1,
  },
  subtitle: {
    fontSize: 14,
    color: "#666",
    textAlign: "center",
    marginBottom: 30,
    paddingHorizontal: 20,
  },
  form: {
    flex: 1,
  },
  label: {
    fontSize: 14,
    fontWeight: "600",
    color: "#333",
    marginBottom: 8,
  },
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F5F5F5",
    borderRadius: 12,
    paddingHorizontal: 15,
    marginBottom: 5,
    height: 50,
  },
  inputError: {
    borderWidth: 1,
    borderColor: "#FF3B30",
  },
  errorText: {
    fontSize: 12,
    color: "#FF3B30",
    marginBottom: 10,
    marginLeft: 5,
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    fontSize: 14,
    color: "#333",
  },
  eyeIcon: {
    padding: 5,
  },
  forgotPassword: {
    alignSelf: "flex-end",
    marginBottom: 24,
    marginTop: 8,
  },
  forgotPasswordText: {
    fontSize: 13,
    color: "#333",
    fontWeight: "500",
  },
  rememberMeRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 18,
  },
  rememberMeText: {
    marginLeft: 8,
    fontSize: 14,
    color: "#333",
    fontWeight: "500",
  },
  signInButton: {
    backgroundColor: "#0066CC",
    paddingVertical: 16,
    borderRadius: 25,
    alignItems: "center",
    marginBottom: 25,
    shadowColor: "#0066CC",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  signInButtonDisabled: {
    backgroundColor: "#999999",
    shadowOpacity: 0,
    elevation: 0,
  },
  signInButtonText: {
    fontSize: 16,
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: 1,
  },
  dividerContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 25,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: "#DDD",
  },
  dividerText: {
    marginHorizontal: 15,
    fontSize: 14,
    color: "#999",
    fontWeight: "500",
  },
  socialContainer: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 20,
    marginBottom: 30,
  },
  socialButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 2,
    borderColor: "#DDD",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
  },
  socialButtonDisabled: {
    opacity: 0.6,
  },
  signUpContainer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 30,
  },
  signUpText: {
    fontSize: 14,
    color: "#666",
  },
  signUpLink: {
    fontSize: 14,
    color: "#00008B",
    fontWeight: "700",
  },
});
