import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import {
  getCurrentUserProfile,
  setCurrentUserProfile,
  setRegisteredUserProfile,
  type AppUserProfile,
} from '@/shared/storage/UserProfileStore';
import { changePassword } from '@/services/userService';

export default function AccountSettingsScreen() {
  const { t } = useAppPreferences();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const ui = useMemo(
    () => ({
      pageBackground: isDark ? '#0b1220' : '#eef3f9',
      cardBackground: isDark ? '#111827' : '#ffffff',
      cardBorder: isDark ? '#253247' : '#d8e2ee',
      textPrimary: isDark ? '#e5e7eb' : '#0f172a',
      textSecondary: isDark ? '#94a3b8' : '#475569',
      textMuted: isDark ? '#64748b' : '#64748b',
      inputBackground: isDark ? '#0f172a' : '#f8fafc',
      inputBorder: isDark ? '#334155' : '#d1d5db',
    }),
    [isDark]
  );

  const [profile, setProfile] = useState<AppUserProfile | null>(null);
  const [draftFullName, setDraftFullName] = useState('');
  const [draftEmail, setDraftEmail] = useState('');
  const [draftPhone, setDraftPhone] = useState('');
  const [draftAvatarUri, setDraftAvatarUri] = useState('');
  const [draftGender, setDraftGender] = useState<'male' | 'female' | 'other' | ''>('');
  const [draftDateOfBirth, setDraftDateOfBirth] = useState('');
  const [selectedDate, setSelectedDate] = useState<Date>(new Date(2000, 0, 1));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const current = await getCurrentUserProfile();
      if (cancelled) return;
      setProfile(current);
      setDraftFullName(current?.fullName ?? '');
      setDraftEmail(current?.email ?? '');
      setDraftPhone(current?.phoneNumber ?? '');
      setDraftAvatarUri(current?.avatarUri ?? '');
      setDraftGender(current?.gender ?? '');
      setDraftDateOfBirth(current?.dateOfBirth ?? '');
      if (current?.dateOfBirth) {
        const parsed = new Date(current.dateOfBirth);
        if (!Number.isNaN(parsed.getTime())) {
          setSelectedDate(parsed);
        }
      }
    };
    load().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSave = useCallback(async () => {
    const fullName = draftFullName.trim();
    const email = draftEmail.trim().toLowerCase();
    const phoneNumber = draftPhone.trim();
    const avatarUri = draftAvatarUri.trim();
    const dateOfBirth = draftDateOfBirth.trim();

    if (!fullName) {
      Alert.alert('Validation', 'Full name is required.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      Alert.alert('Validation', 'Please enter a valid email address.');
      return;
    }

    try {
      const nextProfile: AppUserProfile = {
        fullName,
        email,
        phoneNumber: phoneNumber || undefined,
        avatarUri: avatarUri || undefined,
        gender: draftGender || undefined,
        dateOfBirth: dateOfBirth || undefined,
        passwordHash: profile?.passwordHash,
        role: profile?.role ?? 'Middleman Mobile Operator',
        lastSignInAt: profile?.lastSignInAt,
      };

      await setCurrentUserProfile(nextProfile);
      await setRegisteredUserProfile(nextProfile);
      setProfile(nextProfile);
      Alert.alert('Saved', 'Profile has been updated.');
    } catch {
      Alert.alert('Save Error', 'Unable to save your profile. Please try again.');
    }
  }, [
    draftAvatarUri,
    draftDateOfBirth,
    draftEmail,
    draftFullName,
    draftGender,
    draftPhone,
    profile?.lastSignInAt,
    profile?.passwordHash,
    profile?.role,
  ]);

  const handleChangePassword = useCallback(async () => {
    if (!currentPassword || !newPassword || !confirmNewPassword) {
      Alert.alert('Validation', 'Please fill all password fields.');
      return;
    }

    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;
    if (!passwordRegex.test(newPassword)) {
      Alert.alert('Validation', 'New password must be 8+ chars, include upper, lower, number, and special char.');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      Alert.alert('Validation', 'Confirm password does not match.');
      return;
    }

    try {
      await changePassword({
        currentPassword,
        newPassword,
        confirmPassword: confirmNewPassword,
      });
    } catch (error: any) {
      Alert.alert('Change Password', error?.message || 'Unable to change password. Please try again.');
      return;
    }

    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    Alert.alert('Saved', 'Password has been changed successfully.');
  }, [confirmNewPassword, currentPassword, newPassword]);

  const formatDate = useCallback((date: Date) => {
    const year = date.getFullYear();
    const month = `${date.getMonth() + 1}`.padStart(2, '0');
    const day = `${date.getDate()}`.padStart(2, '0');
    return `${year}-${month}-${day}`;
  }, []);

  const optimizeAvatar = useCallback(async (uri: string) => {
    const optimized = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 512 } }],
      {
        compress: 0.82,
        format: ImageManipulator.SaveFormat.JPEG,
      }
    );

    return optimized.uri;
  }, []);

  const handleDateChange = useCallback(
    (event: DateTimePickerEvent, date?: Date) => {
      if (event.type === 'dismissed' || !date) {
        if (Platform.OS === 'android') {
          setShowDatePicker(false);
        }
        return;
      }
      setSelectedDate(date);
      setDraftDateOfBirth(formatDate(date));
      setShowDatePicker(false);
    },
    [formatDate]
  );

  const pickAvatarFromLibrary = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission', 'Please allow photo library access to select an avatar.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]?.uri) {
      try {
        const optimizedUri = await optimizeAvatar(result.assets[0].uri);
        setDraftAvatarUri(optimizedUri);
      } catch {
        setDraftAvatarUri(result.assets[0].uri);
      }
    }
  }, [optimizeAvatar]);

  const takeAvatarPhoto = useCallback(async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission', 'Please allow camera access to take an avatar photo.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]?.uri) {
      try {
        const optimizedUri = await optimizeAvatar(result.assets[0].uri);
        setDraftAvatarUri(optimizedUri);
      } catch {
        setDraftAvatarUri(result.assets[0].uri);
      }
    }
  }, [optimizeAvatar]);

  const handleOptimizeCurrentAvatar = useCallback(async () => {
    if (!draftAvatarUri) {
      Alert.alert('Avatar', 'Please select an image first.');
      return;
    }

    try {
      const optimizedUri = await optimizeAvatar(draftAvatarUri);
      setDraftAvatarUri(optimizedUri);
      Alert.alert('Optimized', 'Avatar has been resized to reduce file size.');
    } catch {
      Alert.alert('Optimization Error', 'Unable to optimize the current avatar.');
    }
  }, [draftAvatarUri, optimizeAvatar]);

  const handleSelectAvatar = useCallback(() => {
    Alert.alert('Avatar', 'Choose avatar source', [
      { text: 'Photo library', onPress: () => void pickAvatarFromLibrary() },
      { text: 'Take photo', onPress: () => void takeAvatarPhoto() },
      ...(draftAvatarUri ? [{ text: 'Remove current photo', style: 'destructive' as const, onPress: () => setDraftAvatarUri('') }] : []),
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [draftAvatarUri, pickAvatarFromLibrary, takeAvatarPhoto]);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
    >
      <ScrollView style={{ flex: 1, backgroundColor: ui.pageBackground }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <Text style={[styles.title, { color: ui.textPrimary }]}>{t('profile.title.profileInfo')}</Text>

        <Text style={[styles.label, { color: ui.textSecondary }]}>Full name</Text>
        <TextInput
          style={[styles.input, { backgroundColor: ui.inputBackground, borderColor: ui.inputBorder, color: ui.textPrimary }]}
          placeholder="Your full name"
          placeholderTextColor={ui.textMuted}
          value={draftFullName}
          onChangeText={setDraftFullName}
        />

        <Text style={[styles.label, { color: ui.textSecondary }]}>Email</Text>
        <TextInput
          style={[styles.input, { backgroundColor: ui.inputBackground, borderColor: ui.inputBorder, color: ui.textPrimary }]}
          placeholder="you@example.com"
          placeholderTextColor={ui.textMuted}
          autoCapitalize="none"
          keyboardType="email-address"
          value={draftEmail}
          onChangeText={setDraftEmail}
        />

        <Text style={[styles.label, { color: ui.textSecondary }]}>Phone number</Text>
        <TextInput
          style={[styles.input, { backgroundColor: ui.inputBackground, borderColor: ui.inputBorder, color: ui.textPrimary }]}
          placeholder="Optional"
          placeholderTextColor={ui.textMuted}
          keyboardType="phone-pad"
          value={draftPhone}
          onChangeText={setDraftPhone}
        />

        <Text style={[styles.label, { color: ui.textSecondary }]}>Avatar</Text>
        <View style={styles.avatarSection}>
          {draftAvatarUri ? (
            <Image source={{ uri: draftAvatarUri }} style={styles.avatarPreview} contentFit="cover" />
          ) : (
            <View style={[styles.avatarPlaceholder, { borderColor: ui.inputBorder, backgroundColor: ui.inputBackground }]}> 
              <MaterialIcons name="person" size={30} color={ui.textMuted} />
            </View>
          )}
          <Pressable
            onPress={handleSelectAvatar}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed, { borderColor: ui.inputBorder }]}>
            <MaterialIcons name="upload" size={16} color={ui.textPrimary} />
            <Text style={[styles.secondaryButtonText, { color: ui.textPrimary }]}>Upload image</Text>
          </Pressable>
          <Pressable
            onPress={handleOptimizeCurrentAvatar}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed, { borderColor: ui.inputBorder }]}>
            <MaterialIcons name="compress" size={16} color={ui.textPrimary} />
            <Text style={[styles.secondaryButtonText, { color: ui.textPrimary }]}>Resize image</Text>
          </Pressable>
          <Text style={[styles.helperText, { color: ui.textSecondary }]}>Crop when choosing an image, then it will be resized to 512px wide before saving.</Text>
        </View>

        <Text style={[styles.label, { color: ui.textSecondary }]}>Gender</Text>
        <View style={styles.genderRow}>
          {(['male', 'female', 'other'] as const).map((value) => {
            const active = draftGender === value;
            return (
              <Pressable
                key={value}
                onPress={() => setDraftGender(value)}
                style={[
                  styles.genderChip,
                  {
                    borderColor: active ? '#0a7ea4' : ui.inputBorder,
                    backgroundColor: active ? '#0a7ea4' : ui.inputBackground,
                  },
                ]}>
                <Text style={[styles.genderChipText, { color: active ? '#fff' : ui.textPrimary }]}>{value}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.label, { color: ui.textSecondary }]}>Date of birth</Text>
        <Pressable
          onPress={() => setShowDatePicker(true)}
          style={({ pressed }) => [
            styles.dateButton,
            { borderColor: ui.inputBorder, backgroundColor: ui.inputBackground },
            pressed && styles.pressed,
          ]}>
          <MaterialIcons name="calendar-month" size={18} color={ui.textPrimary} />
          <Text style={[styles.dateButtonText, { color: ui.textPrimary }]}>
            {draftDateOfBirth || 'Select date of birth'}
          </Text>
        </Pressable>

        {showDatePicker ? (
          <DateTimePicker
            value={selectedDate}
            mode="date"
            display={Platform.OS === 'ios' ? 'inline' : 'default'}
            onChange={handleDateChange}
            maximumDate={new Date()}
          />
        ) : null}

        <Pressable style={({ pressed }) => [styles.saveButton, pressed && styles.pressed]} onPress={handleSave}>
          <MaterialIcons name="save" size={16} color="#fff" />
          <Text style={styles.saveText}>{t('common.save')}</Text>
        </Pressable>
      </View>

      <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        <Text style={[styles.title, { color: ui.textPrimary }]}>Change Password</Text>

        <Text style={[styles.label, { color: ui.textSecondary }]}>Current password</Text>
        <TextInput
          style={[styles.input, { backgroundColor: ui.inputBackground, borderColor: ui.inputBorder, color: ui.textPrimary }]}
          placeholder="Enter current password"
          placeholderTextColor={ui.textMuted}
          secureTextEntry
          value={currentPassword}
          onChangeText={setCurrentPassword}
          autoCapitalize="none"
        />

        <Text style={[styles.label, { color: ui.textSecondary }]}>New password</Text>
        <TextInput
          style={[styles.input, { backgroundColor: ui.inputBackground, borderColor: ui.inputBorder, color: ui.textPrimary }]}
          placeholder="At least 8 chars + upper/lower/number/special"
          placeholderTextColor={ui.textMuted}
          secureTextEntry
          value={newPassword}
          onChangeText={setNewPassword}
          autoCapitalize="none"
        />

        <Text style={[styles.label, { color: ui.textSecondary }]}>Confirm new password</Text>
        <TextInput
          style={[styles.input, { backgroundColor: ui.inputBackground, borderColor: ui.inputBorder, color: ui.textPrimary }]}
          placeholder="Retype new password"
          placeholderTextColor={ui.textMuted}
          secureTextEntry
          value={confirmNewPassword}
          onChangeText={setConfirmNewPassword}
          autoCapitalize="none"
        />

        <Pressable style={({ pressed }) => [styles.saveButton, pressed && styles.pressed]} onPress={handleChangePassword}>
          <MaterialIcons name="lock-reset" size={16} color="#fff" />
          <Text style={styles.saveText}>Update password</Text>
        </Pressable>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
  },
  card: {
    marginBottom: 12,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 10,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    height: 42,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  avatarSection: {
    marginBottom: 10,
    gap: 8,
  },
  avatarPreview: {
    width: 90,
    height: 90,
    borderRadius: 45,
  },
  avatarPlaceholder: {
    width: 90,
    height: 90,
    borderRadius: 45,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButton: {
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  secondaryButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  helperText: {
    fontSize: 11,
    lineHeight: 16,
  },
  genderRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  genderChip: {
    minHeight: 36,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  genderChipText: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  dateButton: {
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  dateButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  saveButton: {
    marginTop: 4,
    minHeight: 42,
    borderRadius: 10,
    backgroundColor: '#0a7ea4',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  saveText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.88,
  },
});
