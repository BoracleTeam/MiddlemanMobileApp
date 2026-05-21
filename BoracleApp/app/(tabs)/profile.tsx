import React, { useCallback, useEffect, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { getCurrentUserProfile, setCurrentUserProfile } from '@/shared/storage/UserProfileStore';
import { useProfileTheme } from '@/components/profile/useProfileTheme';
import { UserHeader } from '@/components/profile/UserHeader';
import { ProfileCompletionSection } from '@/components/profile/ProfileCompletionSection';
import { SyncConfigSection } from '@/components/profile/SyncConfigSection';
import { PermissionsPrivacySection } from '@/components/profile/PermissionsPrivacySection';
import { DeveloperModeSection } from '@/components/profile/DeveloperModeSection';
import Constants from 'expo-constants';
import { useAuth } from '@/contexts/AuthContext';
import {
  canUploadAvatarToCloudinary,
  uploadAvatarToCloudinary,
  validateAvatarFileOrThrow,
} from '@/services/avatarUploadService';
import { updateAvatar } from '@/services/userService';

const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024;

export default function ProfileScreen() {
  const { language, setLanguage, themeMode, setThemeMode } = useAppPreferences();
  const { isLoading: authLoading, user } = useAuth();
  const ui = useProfileTheme();

  const [userProfile, setUserProfile] = useState<any>(null);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);

  const loadUserProfile = useCallback(async () => {
    try {
      const profile = await getCurrentUserProfile();
      console.log('[Profile] loadUserProfile result:', profile);
      setUserProfile(profile);
    } catch (err) {
      console.debug('[Profile] Error loading user', err);
      setUserProfile(null);
    }
  }, []);

  useEffect(() => {
    if (!authLoading) {
      void loadUserProfile();
    }
  }, [authLoading, loadUserProfile]);

  useFocusEffect(
    useCallback(() => {
      void loadUserProfile();
    }, [loadUserProfile])
  );

  const handleEditProfile = useCallback(() => {
    router.push('/profile-actions/edit-profile');
  }, [router]);

  const optimizeAvatar = useCallback(async (uri: string) => {
    const optimized = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 512 } }],
      { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG }
    );
    return optimized.uri;
  }, []);

  const saveAvatarLocally = useCallback(async (avatarUri: string) => {
    const local = await getCurrentUserProfile();
    if (!local) return;
    const updated = { ...local, avatarUri };
    await setCurrentUserProfile(updated);
    setUserProfile(updated);
  }, []);

  const persistAvatar = useCallback(async (localUri: string) => {
    await saveAvatarLocally(localUri);

    if (!canUploadAvatarToCloudinary()) {
      Alert.alert(
        language === 'vi' ? 'Đã cập nhật cục bộ' : 'Updated locally',
        language === 'vi'
          ? 'Avatar đã được cập nhật trên máy. Thêm cấu hình Cloudinary để đồng bộ avatar lên backend.'
          : 'Avatar was updated on this device. Add Cloudinary config to sync avatar to backend.'
      );
      return;
    }

    const uploaded = await uploadAvatarToCloudinary(localUri, {
      maxSizeBytes: MAX_AVATAR_SIZE_BYTES,
    });
    const res = await updateAvatar({ avatarUrl: uploaded.secureUrl });
    const finalAvatarUri = res.avatarUrl || uploaded.secureUrl;
    await saveAvatarLocally(finalAvatarUri);
  }, [language, saveAvatarLocally]);

  const applyPickedAvatar = useCallback(async (rawUri: string) => {
    try {
      const optimizedUri = await optimizeAvatar(rawUri);
      await validateAvatarFileOrThrow(optimizedUri, MAX_AVATAR_SIZE_BYTES);
      await persistAvatar(optimizedUri);
      Alert.alert(language === 'vi' ? 'Thành công' : 'Success', language === 'vi' ? 'Đã cập nhật avatar.' : 'Avatar updated.');
    } catch {
      try {
        await validateAvatarFileOrThrow(rawUri, MAX_AVATAR_SIZE_BYTES);
        await persistAvatar(rawUri);
        Alert.alert(language === 'vi' ? 'Thành công' : 'Success', language === 'vi' ? 'Đã cập nhật avatar.' : 'Avatar updated.');
      } catch (err: any) {
        Alert.alert(
          language === 'vi' ? 'Avatar không hợp lệ' : 'Invalid Avatar',
          err?.message || (language === 'vi' ? 'Không thể cập nhật avatar.' : 'Unable to update avatar.')
        );
      }
    }
  }, [language, optimizeAvatar, persistAvatar]);

  const pickAvatarFromLibrary = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        language === 'vi' ? 'Quyền truy cập bị từ chối' : 'Permission Denied',
        language === 'vi'
          ? 'Vui lòng cấp quyền thư viện ảnh để đổi avatar.'
          : 'Please allow photo library access to change avatar.'
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]?.uri) {
      await applyPickedAvatar(result.assets[0].uri);
    }
  }, [applyPickedAvatar, language]);

  const takeAvatarPhoto = useCallback(async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        language === 'vi' ? 'Quyền truy cập bị từ chối' : 'Permission Denied',
        language === 'vi' ? 'Vui lòng cấp quyền camera để chụp avatar.' : 'Please allow camera access to take an avatar photo.'
      );
      return;
    }

    const result = await ImagePicker.launchCameraAsync({ allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    if (!result.canceled && result.assets[0]?.uri) {
      await applyPickedAvatar(result.assets[0].uri);
    }
  }, [applyPickedAvatar, language]);

  const handleEditAvatar = useCallback(() => {
    Alert.alert(language === 'vi' ? 'Đổi Avatar' : 'Change Avatar', language === 'vi' ? 'Chọn nguồn ảnh' : 'Choose image source', [
      { text: language === 'vi' ? 'Thư viện ảnh' : 'Photo Library', onPress: () => void pickAvatarFromLibrary() },
      { text: language === 'vi' ? 'Chụp ảnh' : 'Take Photo', onPress: () => void takeAvatarPhoto() },
      {
        text: language === 'vi' ? 'Vào chỉnh sửa hồ sơ' : 'Open edit profile',
        onPress: handleEditProfile,
      },
      { text: language === 'vi' ? 'Hủy' : 'Cancel', style: 'cancel' },
    ]);
  }, [handleEditProfile, language, pickAvatarFromLibrary, takeAvatarPhoto]);

  const handleOpenMissingProfileItem = useCallback((fieldKey: string) => {
    router.push({
      pathname: '/profile-actions/edit-profile',
      params: { focus: fieldKey },
    } as any);
  }, []);

  const handlePullRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    try {
      const profile = await getCurrentUserProfile();
      setUserProfile(profile);
    } finally {
      setIsPullRefreshing(false);
    }
  }, []);

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: ui.pageBackground }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={isPullRefreshing} onRefresh={handlePullRefresh} />}>
      
      {/* SECTION 1: User Header with Vitals */}
      <UserHeader 
        userProfile={userProfile} 
        language={language}
        onEditProfile={handleEditProfile}
        onEditAvatar={handleEditAvatar}
      />

      <ProfileCompletionSection
        userProfile={userProfile}
        language={language}
        onCompleteProfile={handleEditProfile}
        onSelectMissingItem={handleOpenMissingProfileItem}
      />

      {/* SECTION 2: Theme & Language */}
      <SyncConfigSection
        language={language}
        themeMode={themeMode}
        setLanguage={setLanguage as any}
        setThemeMode={setThemeMode}
      />

      {/* SECTION 3: Security & Account */}
      <PermissionsPrivacySection />

      {/* SECTION 4: Developer Mode (secret panel) */}
      <DeveloperModeSection language={language} version={Constants.expoConfig?.version ?? '1.0.0'} />
      
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
});
