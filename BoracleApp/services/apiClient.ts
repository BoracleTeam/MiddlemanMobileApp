import { getApiBaseUrl } from '../config/api';
import { getAccessToken, getRefreshToken, updateAuthTokens, clearAuthCredentials } from './tokenManager';
import { refreshAccessToken } from './authService';

/**
 * API Client với tự động handle:
 * 1. Thêm access token vào Authorization header
 * 2. Khi nhận 401 (token hết hạn): tự động refresh + retry request
 * 3. Khi refresh fail: logout user
 */

interface RequestOptions extends RequestInit {
  skipAuth?: boolean; // Bỏ qua authorization (dùng cho login/signup)
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessTokenOnce(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const refreshToken = await getRefreshToken();

      if (!refreshToken) {
        await clearAuthCredentials();
        return null;
      }

      try {
        const refreshResponse = await refreshAccessToken({ refreshToken });
        await updateAuthTokens(refreshResponse.token, refreshResponse.refreshToken);
        return refreshResponse.token;
      } catch (error) {
        await clearAuthCredentials();
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }

  return refreshPromise;
}

/**
 * Enhanced fetch với tự động token management
 */
export async function apiCall<T = any>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const { skipAuth = false, ...fetchOptions } = options;

  const url = /^https?:\/\//i.test(endpoint) ? endpoint : `${getApiBaseUrl()}${endpoint}`;
  const headers = new Headers(fetchOptions.headers || {});

  // Thêm access token nếu không skip
  if (!skipAuth) {
    const token = await getAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  headers.set('Content-Type', 'application/json');
  headers.set('Accept', 'application/json');

  let response = await fetch(url, {
    ...fetchOptions,
    headers,
  });

  // Handle 401 - token expired
  if (response.status === 401 && !skipAuth) {
    const newToken = await refreshAccessTokenOnce();
    if (!newToken) {
      throw new Error('Token refresh failed. Please login again.');
    }

    headers.set('Authorization', `Bearer ${newToken}`);
    response = await fetch(url, {
      ...fetchOptions,
      headers,
    });
  }

  if (!response.ok) {
    const message = await parseErrorMessage(response);
    throw new Error(message);
  }

  return response.json() as T;
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const data = await response.json();
    return data?.message || data?.error || `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}
