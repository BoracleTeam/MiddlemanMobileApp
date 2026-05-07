import React, { createContext, useContext, useEffect, useState } from 'react';
import Constants from 'expo-constants';
import {
  getAuthCredentials,
  isUserLoggedIn,
  clearAuthCredentials,
  subscribeAuthCredentialsChanged,
  StoredAuthCredentials,
} from '../services/tokenManager';
import { clearCurrentUserProfile } from '@/shared/storage/UserProfileStore';
import { logoutCurrentSession } from '@/services/userService';
import { registerCachedTokenWithBackend, deregisterTokenFromBackend } from '@/services/pushNotificationService';
import { DevicePersistenceService } from '@/domains/device-dashboard/services/DevicePersistenceService';
import { getSharedPayloadStore, getSharedSyncManagerAsync } from '@/shared/storage/syncRuntime';
import { scheduleBackgroundSync, cancelBackgroundSync } from '@/domains/healthconnect/core/UnifiedSyncBridge';
import { usePostLoginPermissions } from '@/hooks/usePostLoginPermissions';

interface AuthContextType {
  isLoading: boolean;
  isLoggedIn: boolean;
  user: StoredAuthCredentials | null;
  logout: () => Promise<void>;
  // Để login được gọi từ app khi verify OTP success
  setUser: (user: StoredAuthCredentials | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Auth Provider - Wrapper component cho entire app
 * Quản lý login state globally
 *
 * Usage:
 * <AuthProvider>
 *   <App />
 * </AuthProvider>
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [user, setUser] = useState<StoredAuthCredentials | null>(null);
  
  // Hook để request permissions
  const { checkAndRequestIfNeeded } = usePostLoginPermissions();
  
  // Track login state để detect login event
  const [hasRequestedPermissions, setHasRequestedPermissions] = useState(false);

  // Kiểm tra login state khi app startup
  useEffect(() => {
    async function initializeAuth() {
      try {
        const loggedIn = await isUserLoggedIn();
        setIsLoggedIn(loggedIn);

        if (loggedIn) {
          const credentials = await getAuthCredentials();
          if (credentials) {
            setUser(credentials);
            // Set user context for data isolation
            const store = getSharedPayloadStore();
            store.setCurrentUserId(credentials.userId);
            const syncManager = await getSharedSyncManagerAsync();
            syncManager.setCurrentUserId(credentials.userId);

            // Start background sync (for when app is killed) - Native WorkManager
            await scheduleBackgroundSync();
          }
        }
      } catch (error) {
        console.error('Failed to initialize auth:', error);
        setIsLoggedIn(false);
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    }

    initializeAuth();
  }, []);

  useEffect(() => {
    return subscribeAuthCredentialsChanged((credentials) => {
      setUser(credentials);
      setIsLoggedIn(credentials !== null);
    });
  }, []);

  const handleLogout = async () => {
    try {
      try {
        await logoutCurrentSession();
      } catch (error) {
        // Continue local logout even if server-side logout fails.
        console.warn('Backend logout failed, continuing local logout.', error);
      }

      // Try to deregister FCM token from backend before clearing local credentials
      try {
        await deregisterTokenFromBackend();
      } catch (err) {
        console.warn('Failed to deregister FCM token during logout', err);
      }

      // Stop background sync when logging out - Native WorkManager
      try {
        await cancelBackgroundSync();
      } catch (err) {
        console.warn('Failed to stop background sync during logout', err);
      }

      // NOTE: We intentionally do NOT clear health platforms here.
      // Health platforms persist across logout/login cycles.
      // The user should be able to see their Health Connect/Kit setup
      // when they log back in.
      //
      // If you need to truly clear on logout (e.g., shared device scenario),
      // uncomment the following:
      // try {
      //   await DevicePersistenceService.getInstance().clearAllHealthPlatforms();
      // } catch (err) {
      //   console.warn('Failed to clear health platforms during logout', err);
      // }

      // NOTE: We intentionally do NOT clear payload data here.
      // Data persists in SQLite with user_id tags.
      // When the same user logs back in, sync will resume automatically.

      // Clear user context (but NOT the data)
      const store = getSharedPayloadStore();
      store.setCurrentUserId(null);
      const syncManager = await getSharedSyncManagerAsync();
      syncManager.setCurrentUserId(null);

      await clearCurrentUserProfile();
      await clearAuthCredentials();
      setIsLoggedIn(false);
      setUser(null);
      setHasRequestedPermissions(false); // Reset để khi login lại sẽ hỏi lại permissions
    } catch (error) {
      console.error('Failed to logout:', error);
      throw error;
    }
  };

  const handleSetUser = (newUser: StoredAuthCredentials | null) => {
    setUser(newUser);
    setIsLoggedIn(newUser !== null);

    // If user just logged in, set user context and trigger sync
    if (newUser) {
      const store = getSharedPayloadStore();
      store.setCurrentUserId(newUser.userId);

      // Trigger sync for this user (will pick up any unsynced data)
      void handleUserLoginSync(newUser.userId);
    }
  };

  // Yêu cầu quyền sau khi login thành công
  useEffect(() => {
    if (!isLoggedIn || isLoading) return;
    if (hasRequestedPermissions) return; // Chỉ request một lần sau mỗi login

    const requestPermissionsAfterLogin = async () => {
      // Đợi một chút để app settle
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      console.log('[AuthContext] User logged in, checking permissions...');
      const result = await checkAndRequestIfNeeded();
      
      if (result.hadMissing) {
        console.log('[AuthContext] Permissions requested, results:', result.results);
      }
      
      setHasRequestedPermissions(true);
    };

    requestPermissionsAfterLogin();
  }, [isLoggedIn, isLoading, hasRequestedPermissions, checkAndRequestIfNeeded]);

  /**
   * Handle post-login sync for the user.
   * This runs asynchronously after login to sync any pending data.
   */
  async function handleUserLoginSync(userId: string): Promise<void> {
    try {
      // Register FCM token
      void registerCachedTokenWithBackend();

      const store = getSharedPayloadStore();
      const syncManager = await getSharedSyncManagerAsync();

      // Set user context on sync manager
      syncManager.setCurrentUserId(userId);

      // Start background sync (for when app is killed) - Native WorkManager
      await scheduleBackgroundSync();

      // Check if there's unsynced data for this user
      const hasUnsynced = await store.hasUnsyncedDataForUser(userId);
      if (hasUnsynced) {
        console.info(`[AuthContext] User ${userId} has unsynced data, triggering sync...`);
        // Trigger immediate sync for this user
        await syncManager.syncForUser(userId);
      } else {
        console.info(`[AuthContext] User ${userId} has no pending data to sync`);
      }
    } catch (error) {
      console.warn('[AuthContext] Post-login sync failed:', error);
      // Non-fatal - sync will continue in background
    }
  }

  return (
    <AuthContext.Provider
      value={{
        isLoading,
        isLoggedIn,
        user,
        logout: handleLogout,
        setUser: handleSetUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

/**
 * Hook để dùng auth state ở bất kỳ component nào
 *
 * Usage:
 * const { isLoggedIn, user, logout } = useAuth()
 *
 * if (isLoggedIn) {
 *   console.log(`Welcome ${user?.email}`)
 * }
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
