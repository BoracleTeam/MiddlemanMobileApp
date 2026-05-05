import React, { createContext, useContext, useEffect, useState } from 'react';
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

      await clearCurrentUserProfile();
      await clearAuthCredentials();
      setIsLoggedIn(false);
      setUser(null);
    } catch (error) {
      console.error('Failed to logout:', error);
      throw error;
    }
  };

  const handleSetUser = (newUser: StoredAuthCredentials | null) => {
    setUser(newUser);
    setIsLoggedIn(newUser !== null);

    // If user just logged in, attempt to register any cached FCM token.
    if (newUser) {
      void registerCachedTokenWithBackend();
    }
  };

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
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
