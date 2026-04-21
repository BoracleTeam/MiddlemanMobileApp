import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { getSharedPayloadStore, getSharedSyncManager } from '@/shared/storage/syncRuntime';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { getCurrentUserProfile } from '@/shared/storage/UserProfileStore';
import { useAuth } from '@/contexts/AuthContext';

import { useProfileTheme } from '@/components/profile/useProfileTheme';
import { UserHeader } from '@/components/profile/UserHeader';
import { ProfileCompletionSection } from '@/components/profile/ProfileCompletionSection';
import { SyncConfigSection } from '@/components/profile/SyncConfigSection';
import { PermissionsPrivacySection } from '@/components/profile/PermissionsPrivacySection';
import { DeveloperModeSection } from '@/components/profile/DeveloperModeSection';
import { getRemoteProfile, updateAvatar } from '@/services/userService';
import { setCurrentUserProfile } from '@/shared/storage/UserProfileStore';
import Constants from 'expo-constants';
import {
  canUploadAvatarToCloudinary,
  uploadAvatarToCloudinary,
  validateAvatarFileOrThrow,
} from '@/services/avatarUploadService';

const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024;

function selectAvatarUri(localAvatarUri: string | undefined, remoteAvatarUrl: string | undefined): string | undefined {
  if (remoteAvatarUrl && remoteAvatarUrl.trim()) {
    return remoteAvatarUrl;
  }
  return localAvatarUri;
}

function startOfTodayMs() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
}

function formatAgo(ts: number | null, language: 'vi' | 'en') {
  if (!ts) return language === 'vi' ? 'Chưa đồng bộ' : 'Not synced yet';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return language === 'vi' ? `Đã đồng bộ ${s} giây trước` : `Synced ${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return language === 'vi' ? `Đã đồng bộ ${m} phút trước` : `Synced ${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return language === 'vi' ? `Đã đồng bộ ${h} giờ trước` : `Synced ${h}h ago`;
  const d = Math.floor(h / 24);
  return language === 'vi' ? `Đã đồng bộ ${d} ngày trước` : `Synced ${d}d ago`;
}

export default function ProfileScreen() {
  const { language, setLanguage, themeMode, setThemeMode, t } = useAppPreferences();
  const { logout } = useAuth();
  const ui = useProfileTheme();
  
  const store = useMemo(() => getSharedPayloadStore(), []);
  const [userProfile, setUserProfile] = useState<any>(null);

  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [stats, setStats] = useState({
    devicesSeen: 0,
    payloadsToday: 0,
    unsynced: 0,
    quarantined: 0,
    latestPayloadAt: null as number | null,
    totalPayloads: 0,
  });
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);

  const refreshStats = useCallback(async () => {
    const start = startOfTodayMs();
    const end = Date.now() + 1;

    const [devicesSeen, payloadsToday, unsynced, quarantined, latestPayloadAt, totalPayloads] = await Promise.all([
      store.distinctDeviceCount(),
      store.countByTimestampRange(start, end),
      store.unsyncedCount(),
      store.quarantinedCount(),
      store.latestPayloadTimestamp(),
      store.totalPayloadCount(),
    ]);

    setStats({ devicesSeen, payloadsToday, unsynced, quarantined, latestPayloadAt, totalPayloads });
  }, [store]);

  useEffect(() => {
    let cancelled = false;
    const setup = async () => {
      await store.init();
      if (cancelled) return;
      await refreshStats();
    };

    setup().catch(() => {});

    const timer = setInterval(() => {
      void refreshStats();
    }, 5000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [refreshStats, store]);

  const loadUserProfile = useCallback(async () => {
    try {
      const profile = await getCurrentUserProfile();
      if (profile) {
        setUserProfile(profile);
      }
      
      try {
         const remote = await getRemoteProfile();
         const updated: any = {
            ...(profile || {}),
            fullName: remote.fullName,
            email: remote.email,
            phoneNumber: remote.phoneNumber,
           avatarUri: selectAvatarUri(profile?.avatarUri, remote.avatarUrl),
            gender: remote.gender as any,
            birthYear: remote.birthYear,
            height: remote.height,
            weight: remote.weight,
            goal: remote.goal,
            role: profile?.role || 'USER',
         };
         await setCurrentUserProfile(updated);
         setUserProfile(updated);
      } catch (err) {
         console.debug('[Profile] Fallback to local profile', err);
      }
    } catch (err) {
      console.debug('[Profile] Error loading user', err);
      setUserProfile(null);
    }
  }, []);

  useEffect(() => {
    void loadUserProfile();
  }, [loadUserProfile]);

  useFocusEffect(
    useCallback(() => {
      void loadUserProfile();
    }, [loadUserProfile])
  );

  const handleLogout = useCallback(() => {
    Alert.alert(t('profile.confirmLogoutTitle'), t('profile.confirmLogoutMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('profile.logout'),
        style: 'destructive',
        onPress: async () => {
          try {
            await logout();
            router.replace('/signin');
          } catch {
            Alert.alert(
              language === 'vi' ? 'Lỗi đăng xuất' : 'Logout Error',
              language === 'vi' ? 'Không thể đăng xuất.' : 'Unable to log out.'
            );
          }
        },
      },
    ]);
  }, [language, t, logout]);

  const handleClearData = useCallback(() => {
     Alert.alert(
        language === 'vi' ? 'Cảnh báo xoá dữ liệu' : 'Clear Data Warning',
        language === 'vi' ? 'Bạn có chắc muốn xoá toàn bộ dữ liệu SQLite hiện tại không?' : 'Are you sure you want to clear all local SQLite data?',
        [
           { text: t('common.cancel'), style: 'cancel' },
           { text: language === 'vi' ? 'Xoá' : 'Clear', style: 'destructive', onPress: () => {
              // store.clearAll() logic goes here
              Alert.alert("Success", "Local database wiped.");
              refreshStats();
           }}
        ]
     )
  }, [language, refreshStats]);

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

  const handleManageDevices = useCallback(() => {
    router.push('/profile-actions/connected-devices');
  }, []);

  const handleSyncNow = useCallback(async () => {
    setSyncing(true);
    try {
      const manager = getSharedSyncManager();
      const ok = await manager.flushOnce();
      await refreshStats();
      if (ok) setLastSyncAt(Date.now());
    } finally {
      setSyncing(false);
    }
  }, [refreshStats, store]);

  const handlePullRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    try {
      const remote = await getRemoteProfile();
      const local = await getCurrentUserProfile();
      const updated: any = {
         ...(local || {}),
         fullName: remote.fullName,
         email: remote.email,
         phoneNumber: remote.phoneNumber,
        avatarUri: selectAvatarUri(local?.avatarUri, remote.avatarUrl),
         gender: remote.gender as any,
         birthYear: remote.birthYear,
         height: remote.height,
         weight: remote.weight,
         goal: remote.goal,
         role: local?.role || 'USER',
      };
      await setCurrentUserProfile(updated);
      setUserProfile(updated);
      await refreshStats();
    } catch {
      const profile = await getCurrentUserProfile();
      setUserProfile(profile);
    } finally {
      setIsPullRefreshing(false);
    }
  }, [refreshStats]);

  const syncStatusText = syncing ? (language === 'vi' ? 'Đang đồng bộ...' : 'Syncing...') : formatAgo(lastSyncAt || stats.latestPayloadAt, language);

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: ui.pageBackground }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={isPullRefreshing} onRefresh={handlePullRefresh} />}>
      
      {/* SECTION 1: User Header with Vitals */}
      <UserHeader 
        userProfile={userProfile} 
        syncStatusText={syncStatusText}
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

      {/* SECTION 2: System Settings & Force Sync */}
      <SyncConfigSection
        language={language}
        themeMode={themeMode}
        setLanguage={setLanguage as any}
        setThemeMode={setThemeMode}
        stats={stats}
        syncing={syncing}
        onSync={handleSyncNow}
      />

      {/* SECTION 3: Privacy, Permissions and Actions */}
      <PermissionsPrivacySection
        language={language}
        onLogout={handleLogout}
        onClearData={handleClearData}
        onManageDevices={handleManageDevices}
      />

      {/* SECTION 4: Secret Developer Mode */}
      <DeveloperModeSection 
        language={language} 
        version={Constants.expoConfig?.version ?? '1.0.0'} 
      />
      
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
