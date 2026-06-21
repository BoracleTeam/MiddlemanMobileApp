/**
 * AuthContext.tsx
 * Simplified - no native dependencies
 */
import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  getAuthCredentials,
  isUserLoggedIn,
  clearAuthCredentials,
  clearAuthCredentialsPreservingRefreshToken,
  StoredAuthCredentials,
} from '../services/tokenManager';
import { deregisterFCMTokenOnLogout } from '../domains/notifications/notificationService';
import { isBiometricLoginEnabled } from '../services/securityService';

interface AuthContextType {
  isLoading: boolean;
  isLoggedIn: boolean;
  user: StoredAuthCredentials | null;
  logout: () => Promise<void>;
  setUser: (user: StoredAuthCredentials | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [user, setUser] = useState<StoredAuthCredentials | null>(null);

  useEffect(() => {
    const init = async () => {
      const loggedIn = await isUserLoggedIn();
      if (loggedIn) {
        const creds = await getAuthCredentials();
        setUser(creds);
        setIsLoggedIn(true);
      }
      setIsLoading(false);
    };
    init();
  }, []);

  const handleSetUser = (newUser: StoredAuthCredentials | null) => {
    setUser(newUser);
    setIsLoggedIn(!!newUser);
  };

  const handleLogout = async () => {
    try {
      await deregisterFCMTokenOnLogout();
    } catch (error) {
      console.warn('[AuthContext] Failed to deregister FCM token:', error);
    }
    // Nếu biometric đang bật, giữ lại refresh token để user có thể dùng biometric đăng nhập lại
    const biometricEnabled = await isBiometricLoginEnabled();
    if (biometricEnabled) {
      await clearAuthCredentialsPreservingRefreshToken();
    } else {
      await clearAuthCredentials();
    }
    setUser(null);
    setIsLoggedIn(false);
  };

  return (
    <AuthContext.Provider value={{
      isLoading,
      isLoggedIn,
      user,
      logout: handleLogout,
      setUser: handleSetUser,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
