import * as SecureStore from 'expo-secure-store';

export interface StoredAuthCredentials {
  token: string;
  refreshToken: string;
  type: string;
  userId: string; // từ user.id
  email: string;
}

/**
 * Token Manager - Quản lý lưu, tải, xóa tokens một cách bảo mật
 * Lưu trữ sử dụng Secure Storage (iOS native Keychain, Android EncryptedSharedPreferences)
 */

const TOKEN_KEY = 'auth_token';
const REFRESH_TOKEN_KEY = 'refresh_token';
const TOKEN_TYPE_KEY = 'token_type';
const USER_ID_KEY = 'user_id';
const USER_EMAIL_KEY = 'user_email';
const REMEMBERED_EMAIL_KEY = 'remembered_email';

type AuthCredentialsListener = (credentials: StoredAuthCredentials | null) => void;
const authCredentialsListeners = new Set<AuthCredentialsListener>();

function emitAuthCredentialsChanged(credentials: StoredAuthCredentials | null) {
  authCredentialsListeners.forEach((listener) => {
    try {
      listener(credentials);
    } catch (error) {
      console.warn('Auth credentials listener failed:', error);
    }
  });
}

export function subscribeAuthCredentialsChanged(listener: AuthCredentialsListener): () => void {
  authCredentialsListeners.add(listener);
  return () => {
    authCredentialsListeners.delete(listener);
  };
}

/**
 * Lưu credentials sau khi đăng nhập/sign up thành công
 */
export async function saveAuthCredentials(credentials: StoredAuthCredentials): Promise<void> {
  try {
    await Promise.all([
      SecureStore.setItemAsync(TOKEN_KEY, credentials.token),
      SecureStore.setItemAsync(REFRESH_TOKEN_KEY, credentials.refreshToken),
      SecureStore.setItemAsync(TOKEN_TYPE_KEY, credentials.type),
      SecureStore.setItemAsync(USER_ID_KEY, String(credentials.userId)),
      SecureStore.setItemAsync(USER_EMAIL_KEY, credentials.email),
    ]);
    emitAuthCredentialsChanged(credentials);
  } catch (error) {
    console.error('Failed to save auth credentials:', error);
    throw new Error('Failed to save authentication credentials securely');
  }
}

/**
 * Lấy credentials đã lưu
 */
export async function getAuthCredentials(): Promise<StoredAuthCredentials | null> {
  try {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    const refreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
    const type = await SecureStore.getItemAsync(TOKEN_TYPE_KEY);
    const userId = await SecureStore.getItemAsync(USER_ID_KEY);
    const email = await SecureStore.getItemAsync(USER_EMAIL_KEY);

    if (!token || !refreshToken || !type) {
      return null;
    }

    return {
      token,
      refreshToken,
      type,
      userId: userId || '',
      email: email || '',
    };
  } catch (error) {
    console.error('Failed to retrieve auth credentials:', error);
    return null;
  }
}

/**
 * Lấy access token hiện tại
 */
export async function getAccessToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch (error) {
    console.error('Failed to retrieve access token:', error);
    return null;
  }
}

/**
 * Lấy refresh token
 */
export async function getRefreshToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  } catch (error) {
    console.error('Failed to retrieve refresh token:', error);
    return null;
  }
}

/**
 * Cập nhật access token (khi refresh thành công)
 * Giữ refresh token cũ
 */
export async function updateAccessToken(newToken: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(TOKEN_KEY, newToken);
    emitAuthCredentialsChanged(await getAuthCredentials());
  } catch (error) {
    console.error('Failed to update access token:', error);
    throw new Error('Failed to update authentication token');
  }
}

/**
 * Cập nhật cả access + refresh token
 */
export async function updateAuthTokens(accessToken: string, refreshToken: string): Promise<void> {
  try {
    await Promise.all([
      SecureStore.setItemAsync(TOKEN_KEY, accessToken),
      SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken),
    ]);
    emitAuthCredentialsChanged(await getAuthCredentials());
  } catch (error) {
    console.error('Failed to update auth tokens:', error);
    throw new Error('Failed to update authentication tokens');
  }
}

/**
 * Xóa tất cả stored credentials (khi logout)
 */
export async function clearAuthCredentials(): Promise<void> {
  try {
    await Promise.all([
      SecureStore.deleteItemAsync(TOKEN_KEY),
      SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
      SecureStore.deleteItemAsync(TOKEN_TYPE_KEY),
      SecureStore.deleteItemAsync(USER_ID_KEY),
      SecureStore.deleteItemAsync(USER_EMAIL_KEY),
    ]);
    emitAuthCredentialsChanged(null);
  } catch (error) {
    console.error('Failed to clear auth credentials:', error);
    throw new Error('Failed to clear authentication credentials');
  }
}

/**
 * Check xem user đã đăng nhập chưa (có token không)
 */
export async function isUserLoggedIn(): Promise<boolean> {
  const token = await getAccessToken();
  return !!token;
}

/**
 * Lưu email để hỗ trợ "Remember me" trên màn hình đăng nhập
 */
export async function saveRememberedEmail(email: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(REMEMBERED_EMAIL_KEY, email);
  } catch (error) {
    console.error('Failed to save remembered email:', error);
  }
}

/**
 * Lấy email đã nhớ trước đó
 */
export async function getRememberedEmail(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(REMEMBERED_EMAIL_KEY);
  } catch (error) {
    console.error('Failed to retrieve remembered email:', error);
    return null;
  }
}

/**
 * Xóa email đã nhớ
 */
export async function clearRememberedEmail(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(REMEMBERED_EMAIL_KEY);
  } catch (error) {
    console.error('Failed to clear remembered email:', error);
  }
}
