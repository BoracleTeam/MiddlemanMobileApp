import React, { useEffect, useRef, useState } from "react";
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
} from "react-native";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import * as Application from "expo-application";
import { registerUser, signInWithGoogle, type GooglePlatform } from "../services/authService";
import { setPendingSignupData } from "../shared/storage/UserProfileStore";
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import {
  deriveNameFromEmail,
  getCurrentUserProfile,
  getRegisteredUserProfile,
  setCurrentUserProfile,
  setRegisteredUserProfile,
  type AppUserProfile,
} from "../shared/storage/UserProfileStore";
import { saveAuthCredentials } from "../services/tokenManager";
import { useAuth } from "../contexts/AuthContext";
import { scheduleBackgroundSync } from "../domains/healthconnect/core/UnifiedSyncBridge";

export default function SignUpScreen() {
  const { setUser } = useAuth();
  const params = useLocalSearchParams<{
    email?: string | string[];
  }>();
  const prefilledEmail = Array.isArray(params.email)
    ? params.email[0] || ""
    : params.email || "";

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState(prefilledEmail);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<{
    fullName?: string;
    email?: string;
    phoneNumber?: string;
    password?: string;
    confirmPassword?: string;
    terms?: string;
  }>({});

  // Checkbox states
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [shareForResearch, setShareForResearch] = useState(false);

  const emailInputRef = useRef<TextInput>(null);
  const phoneInputRef = useRef<TextInput>(null);
  const passwordInputRef = useRef<TextInput>(null);
  const confirmPasswordInputRef = useRef<TextInput>(null);

  // Google Sign-In state
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);

  // Google Auth config from env/app.json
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
  const effectiveWebClientId = webGoogleClientId;
  const isGoogleConfiguredForPlatform =
    Platform.OS === "ios"
      ? Boolean(iosGoogleClientId)
      : Platform.OS === "android"
        ? Boolean(androidGoogleClientId)
        : Boolean(webGoogleClientId);

  // Initialize Google Sign-In
  useEffect(() => {
    GoogleSignin.configure({
      iosClientId: iosGoogleClientId,
      webClientId: effectiveWebClientId,
      scopes: ['openid', 'profile', 'email'],
    });
  }, []);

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

  useEffect(() => {
    if (prefilledEmail) {
      setEmail(prefilledEmail);
    }
    setFullName("");
    setPhoneNumber("");
    setPassword("");
    setConfirmPassword("");
    setAcceptTerms(false);
    setAcceptPrivacy(false);
    setShareForResearch(false);
    if (prefilledEmail) {
      setErrors({});
    }
  }, [prefilledEmail]);

  const validateEmail = (value: string) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(value);
  };

  const validatePhone = (value: string) => {
    const phoneRegex = /^[0-9]{10,11}$/;
    return phoneRegex.test(value.replace(/[\s-]/g, ""));
  };

  const validatePassword = (value: string) => {
    const passwordRegex =
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;
    return passwordRegex.test(value);
  };

  const handleSignUp = async () => {
    const newErrors: typeof errors = {};

    if (!fullName.trim()) {
      newErrors.fullName = "Full name is required";
    } else if (fullName.trim().length < 2) {
      newErrors.fullName = "Name must be at least 2 characters";
    }

    if (!email.trim()) {
      newErrors.email = "Email is required";
    } else if (!validateEmail(email)) {
      newErrors.email = "Please enter a valid email address";
    }

    if (!phoneNumber.trim()) {
      newErrors.phoneNumber = "Phone number is required";
    } else if (!validatePhone(phoneNumber)) {
      newErrors.phoneNumber =
        "Please enter a valid phone number (10-11 digits)";
    }

    if (!password) {
      newErrors.password = "Password is required";
    } else if (!validatePassword(password)) {
      newErrors.password =
        "Password must be 8+ chars, include upper, lower, number, and special char";
    }

    if (!confirmPassword) {
      newErrors.confirmPassword = "Please confirm your password";
    } else if (password !== confirmPassword) {
      newErrors.confirmPassword = "Passwords do not match";
    }

    // Validate checkboxes
    if (!acceptTerms) {
      newErrors.terms = "You must accept the Terms of Service";
    }
    if (!acceptPrivacy) {
      newErrors.terms = "You must accept the Privacy Policy";
    }

    setErrors(newErrors);

    if (Object.keys(newErrors).length === 0) {
      try {
        setIsSubmitting(true);
        
        // Save pending signup data before calling API
        const pendingData = {
          fullName: fullName.trim(),
          email: email.trim(),
          phoneNumber: phoneNumber.trim(),
          password,
          createdAt: Date.now(),
        };
        await setPendingSignupData(pendingData);
        
        await registerUser({
          fullName: fullName.trim(),
          email: email.trim(),
          phoneNumber: phoneNumber.trim(),
          password,
        });

        Alert.alert(
          "Success",
          "OTP sent to your email. Please verify to continue.",
          [
            {
              text: "Continue",
              onPress: () =>
                router.push({
                  pathname: "/verify-otp",
                  params: { email: email.trim() },
                }),
            },
          ],
        );
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Sign Up failed. Please try again.";
        Alert.alert("Error", message);
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleSocialSignIn = (provider: string) => {
    if (provider === "Google") {
      void handleGoogleSignUp();
      return;
    }
    Alert.alert(
      `${provider} Sign-Up`,
      `${provider} sign-up will be connected later.`,
    );
  };

  const handleGoogleSignUp = async () => {
    console.log('[Google Auth] handleGoogleSignUp called');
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

      const configureOptions: Parameters<typeof GoogleSignin.configure>[0] = {
        iosClientId: Platform.OS === 'ios' ? iosGoogleClientId : undefined,
        webClientId: effectiveWebClientId,
        offlineAccess: false,
      };
      await GoogleSignin.configure(configureOptions);
      console.log('[Google Auth] GoogleSignin.configure() called, platform:', Platform.OS);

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
        Alert.alert('Google Sign-In Failed', 'Missing idToken from Google.');
        return;
      }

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

      // Update AuthContext
      setUser({
        token: response.token,
        refreshToken: response.refreshToken || '',
        type: response.type,
        userId: String(response.user.id),
        email: response.user.email,
      });

      // Start background sync after successful signup - Native WorkManager
      try {
        console.log('[SignUp] Starting background sync after Google signup...');
        await scheduleBackgroundSync();
        console.log('[SignUp] Background sync started successfully');
      } catch (syncError) {
        console.warn('[SignUp] Failed to start background sync:', syncError);
      }

      const existingRegistered = await getRegisteredUserProfile();
      const existingCurrent = await getCurrentUserProfile();
      const baseProfile: AppUserProfile = existingRegistered ?? existingCurrent ?? {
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
        updatedAt: Date.now(),
      };
      await setRegisteredUserProfile(updatedProfile);
      await setCurrentUserProfile(updatedProfile);

      console.log('[SignUp] Google signup profile saved:', JSON.stringify(updatedProfile, null, 2));

      Alert.alert('Success', 'Signed up with Google successfully!', [
        {
          text: 'OK',
          onPress: () => router.replace('/(tabs)'),
        },
      ]);
    } catch (error: unknown) {
      console.log('[Google Auth] signIn error:', error);
      const knownError = error as { code?: string };
      if (knownError.code === 'SIGN_IN_CANCELLED') {
        setIsGoogleSubmitting(false);
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Google Sign-In failed. Please try again.';
      Alert.alert('Google Sign-Up Failed', message);
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.keyboardAvoid}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={0}
    >
      <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.replace("/signin")}
          activeOpacity={0.7}
        >
          <Ionicons name="chevron-back" size={28} color="#00008B" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>CREATE ACCOUNT</Text>
        <View style={styles.backButton} />
      </View>

      <View style={styles.logoContainer}>
        <View style={styles.logoBox}>
          <Image
            source={require("@/assets/images/logo.png")}
            style={styles.logo}
            contentFit="contain"
          />
        </View>
        <Text style={styles.welcomeText}>LET{"'"}S START!</Text>
      </View>

      <View style={styles.form}>
        <Text style={styles.label}>Full Name</Text>
        <View
          style={[styles.inputContainer, errors.fullName && styles.inputError]}
        >
          <Ionicons
            name="person-outline"
            size={20}
            color="#999"
            style={styles.inputIcon}
          />
          <TextInput
            style={styles.input}
            placeholder="Enter your name"
            placeholderTextColor="#999"
            value={fullName}
            onChangeText={(text) => {
              setFullName(text);
              if (errors.fullName)
                setErrors({ ...errors, fullName: undefined });
            }}
            returnKeyType="next"
            onSubmitEditing={() => emailInputRef.current?.focus()}
            blurOnSubmit={false}
          />
        </View>
        {errors.fullName && (
          <Text style={styles.errorText}>{errors.fullName}</Text>
        )}

        <Text style={styles.label}>Email</Text>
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
            ref={emailInputRef}
            style={styles.input}
            placeholder="Enter your email"
            placeholderTextColor="#999"
            value={email}
            onChangeText={(text) => {
              setEmail(text);
              if (errors.email) setErrors({ ...errors, email: undefined });
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            returnKeyType="next"
            onSubmitEditing={() => phoneInputRef.current?.focus()}
            blurOnSubmit={false}
          />
        </View>
        {errors.email && <Text style={styles.errorText}>{errors.email}</Text>}

        <Text style={styles.label}>Phone Number</Text>
        <View
          style={[
            styles.inputContainer,
            errors.phoneNumber && styles.inputError,
          ]}
        >
          <Ionicons
            name="call-outline"
            size={20}
            color="#999"
            style={styles.inputIcon}
          />
          <TextInput
            ref={phoneInputRef}
            style={styles.input}
            placeholder="Enter your phone number"
            placeholderTextColor="#999"
            value={phoneNumber}
            onChangeText={(text) => {
              setPhoneNumber(text);
              if (errors.phoneNumber)
                setErrors({ ...errors, phoneNumber: undefined });
            }}
            keyboardType="phone-pad"
            returnKeyType="next"
            onSubmitEditing={() => passwordInputRef.current?.focus()}
            blurOnSubmit={false}
          />
        </View>
        {errors.phoneNumber && (
          <Text style={styles.errorText}>{errors.phoneNumber}</Text>
        )}

        <Text style={styles.label}>Password</Text>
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
            placeholder="Min 8 chars, upper/lower/number/special"
            placeholderTextColor="#999"
            value={password}
            onChangeText={(text) => {
              setPassword(text);
              if (errors.password)
                setErrors({ ...errors, password: undefined });
            }}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            returnKeyType="next"
            onSubmitEditing={() => confirmPasswordInputRef.current?.focus()}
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

        <Text style={styles.label}>Confirm Password</Text>
        <View
          style={[
            styles.inputContainer,
            errors.confirmPassword && styles.inputError,
          ]}
        >
          <Ionicons
            name="lock-closed-outline"
            size={20}
            color="#999"
            style={styles.inputIcon}
          />
          <TextInput
            ref={confirmPasswordInputRef}
            style={styles.input}
            placeholder="Confirm your password"
            placeholderTextColor="#999"
            value={confirmPassword}
            onChangeText={(text) => {
              setConfirmPassword(text);
              if (errors.confirmPassword)
                setErrors({ ...errors, confirmPassword: undefined });
            }}
            secureTextEntry={!showConfirmPassword}
            autoCapitalize="none"
            returnKeyType="done"
            onSubmitEditing={handleSignUp}
            blurOnSubmit={false}
          />
          <TouchableOpacity
            onPress={() => setShowConfirmPassword(!showConfirmPassword)}
            style={styles.eyeIcon}
          >
            <Ionicons
              name={showConfirmPassword ? "eye-outline" : "eye-off-outline"}
              size={20}
              color="#999"
            />
          </TouchableOpacity>
        </View>
        {errors.confirmPassword && (
          <Text style={styles.errorText}>{errors.confirmPassword}</Text>
        )}

        {errors.terms && (
          <Text style={styles.errorText}>{errors.terms}</Text>
        )}

        {/* Terms Checkboxes */}
        <View style={styles.checkboxContainer}>
          {/* Terms of Service */}
          <View style={styles.checkboxRow}>
            <TouchableOpacity onPress={() => { setAcceptTerms(!acceptTerms); setErrors({ ...errors, terms: undefined }); }} style={styles.checkboxTouchable}>
              <View style={[styles.checkbox, acceptTerms && styles.checkboxChecked]}>
                {acceptTerms && <Ionicons name="checkmark" size={14} color="#fff" />}
              </View>
            </TouchableOpacity>
            <Text style={styles.checkboxText}>
              I agree to the{' '}
            </Text>
            <TouchableOpacity onPress={() => router.push('/profile-actions/legal-policies' as any)}>
              <Text style={styles.checkboxLink}>Terms of Service</Text>
            </TouchableOpacity>
          </View>

          {/* Privacy Policy */}
          <View style={styles.checkboxRow}>
            <TouchableOpacity onPress={() => { setAcceptPrivacy(!acceptPrivacy); setErrors({ ...errors, terms: undefined }); }} style={styles.checkboxTouchable}>
              <View style={[styles.checkbox, acceptPrivacy && styles.checkboxChecked]}>
                {acceptPrivacy && <Ionicons name="checkmark" size={14} color="#fff" />}
              </View>
            </TouchableOpacity>
            <Text style={styles.checkboxText}>
              I agree to the{' '}
            </Text>
            <TouchableOpacity onPress={() => router.push('/profile-actions/legal-policies' as any)}>
              <Text style={styles.checkboxLink}>Privacy Policy</Text>
            </TouchableOpacity>
          </View>

          {/* Share for Research - Optional */}
          <View style={styles.checkboxRow}>
            <TouchableOpacity onPress={() => setShareForResearch(!shareForResearch)} style={styles.checkboxTouchable}>
              <View style={[styles.checkbox, shareForResearch && styles.checkboxChecked]}>
                {shareForResearch && <Ionicons name="checkmark" size={14} color="#fff" />}
              </View>
            </TouchableOpacity>
            <Text style={styles.checkboxText}>
              I agree to{' '}
            </Text>
            <TouchableOpacity onPress={() => router.push('/profile-actions/legal-policies' as any)}>
              <Text style={styles.checkboxLink}>share anonymized data for medical research</Text>
            </TouchableOpacity>
            <Text style={styles.checkboxText}> (Optional)</Text>
          </View>
        </View>

        <TouchableOpacity
          style={[
            styles.signUpButton,
            isSubmitting && styles.signUpButtonDisabled,
          ]}
          onPress={handleSignUp}
          activeOpacity={0.8}
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.signUpButtonText}>SIGN UP</Text>
          )}
        </TouchableOpacity>

        <Text style={styles.orText}>or sign up with</Text>

        <View style={styles.socialContainer}>
          <TouchableOpacity
            style={[
              styles.socialButton,
              isGoogleSubmitting && styles.socialButtonDisabled,
            ]}
            onPress={() => handleSocialSignIn("Google")}
            disabled={isGoogleSubmitting || !isGoogleConfiguredForPlatform}
          >
            {isGoogleSubmitting ? (
              <ActivityIndicator size="small" color="#DB4437" />
            ) : (
              <Ionicons name="logo-google" size={28} color="#DB4437" />
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.signInContainer}>
          <Text style={styles.signInText}>Already have an account? </Text>
          <TouchableOpacity onPress={() => router.push("/signin")}>
            <Text style={styles.signInLink}>Sign In</Text>
          </TouchableOpacity>
        </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardAvoid: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 24,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 50,
    paddingBottom: 20,
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: "center",
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 18,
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
    fontSize: 22,
    fontWeight: "700",
    color: "#00008B",
    letterSpacing: 1,
  },
  form: {
    paddingBottom: 30,
  },
  label: {
    fontSize: 14,
    fontWeight: "600",
    color: "#333",
    marginBottom: 8,
    marginTop: 5,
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
  checkboxContainer: {
    marginTop: 15,
    marginBottom: 20,
    gap: 12,
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    flexWrap: "wrap",
  },
  checkboxTouchable: {
    padding: 2,
    marginRight: 4,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#999",
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxChecked: {
    backgroundColor: "#0066CC",
    borderColor: "#0066CC",
  },
  checkboxText: {
    fontSize: 13,
    color: "#555",
    lineHeight: 22,
  },
  checkboxLink: {
    color: "#0066CC",
    fontWeight: "600",
    textDecorationLine: "underline",
  },
  signUpButton: {
    backgroundColor: "#0066CC",
    paddingVertical: 16,
    borderRadius: 25,
    alignItems: "center",
    marginBottom: 20,
    shadowColor: "#0066CC",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  signUpButtonDisabled: {
    opacity: 0.7,
  },
  signUpButtonText: {
    fontSize: 16,
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: 1,
  },
  orText: {
    textAlign: "center",
    fontSize: 14,
    color: "#999",
    marginBottom: 20,
  },
  socialContainer: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 20,
    marginBottom: 25,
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
  signInContainer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 20,
  },
  signInText: {
    fontSize: 14,
    color: "#666",
  },
  signInLink: {
    fontSize: 14,
    color: "#00008B",
    fontWeight: "700",
  },
});
