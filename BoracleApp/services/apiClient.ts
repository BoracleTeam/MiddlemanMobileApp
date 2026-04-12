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

let isRefreshing = false;
const refreshPromise: Promise<boolean> | null = null;

/**
 * Enhanced fetch với tự động token management
 */
export async function apiCall<T = any>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const { skipAuth = false, ...fetchOptions } = options;

  const url = `${getApiBaseUrl()}${endpoint}`;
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
    // Nếu đang refresh token, chờ kết quả
    if (isRefreshing && refreshPromise) {
      const success = await refreshPromise;
      if (!success) {
        // Refresh failed, logout
        throw new Error('Token expired. Please login again.');
      }
      // Retry request với token mới
      const newToken = await getAccessToken();
      if (newToken) {
        headers.set('Authorization', `Bearer ${newToken}`);
      }
      response = await fetch(url, {
        ...fetchOptions,
        headers,
      });
    } else {
      // Bắt đầu refresh token
      isRefreshing = true;
      const refreshToken = await getRefreshToken();

      if (!refreshToken) {
        // Không có refresh token, phải logout
        await clearAuthCredentials();
        throw new Error('Token expired. Please login again.');
      }

      try {
        const refreshResponse = await refreshAccessToken({
          refreshToken,
        });

        // Lưu tokens mới
        await updateAuthTokens(refreshResponse.token, refreshResponse.refreshToken);

        // Retry request ban đầu với token mới
        headers.set('Authorization', `Bearer ${refreshResponse.token}`);
        response = await fetch(url, {
          ...fetchOptions,
          headers,
        });
      } catch (error) {
        // Refresh failed, logout
        await clearAuthCredentials();
        throw new Error('Token refresh failed. Please login again.');
      } finally {
        isRefreshing = false;
      }
    }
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
