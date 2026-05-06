import { getApiBaseUrl } from '../config/api';
import { deriveUserIdFromJwt, getAccessToken, getRefreshToken, updateAuthTokens, clearAuthCredentials } from './tokenManager';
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
        const nextRefreshToken = refreshResponse.refreshToken || refreshToken;
        await updateAuthTokens(refreshResponse.token, nextRefreshToken);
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
    let token = await getAccessToken();
    if (token && !deriveUserIdFromJwt(token)) {
      const refreshedToken = await refreshAccessTokenOnce();
      token = refreshedToken || token;
    }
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

    if (response.status === 401) {
      await clearAuthCredentials();
      throw new Error('Session expired. Please login again.');
    }
  }

  if (!response.ok) {
    const message = await parseErrorMessage(response);
    console.warn(`[apiCall] HTTP ${response.status} on ${url}:`, message);
    throw new Error(message);
  }

  return response.json() as T;
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const data = await response.json();

    if (data?.errors && Array.isArray(data.errors)) {
      const errorMessages = data.errors
        .map((e: any) => {
          if (!e || typeof e !== 'object') return String(e);
          const message = e.message || e.error || e.code || JSON.stringify(e);
          const field = e.field ? ` (${e.field})` : '';
          const metric = e.metricKey ? ` [${e.metricKey}]` : '';
          return `${message}${field}${metric}`;
        })
        .join('; ');
      if (errorMessages) return `Request failed: ${errorMessages}`;
    }

    // Handle 422 validation errors (common format)
    if (response.status === 422) {
      if (data?.message) return data.message;
      if (data?.error) return typeof data.error === 'string' ? data.error : JSON.stringify(data.error);
      if (data?.detail) return typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
    }

    // Handle other errors
    if (typeof data?.message === 'string' && data.message) return data.message;
    if (typeof data?.error === 'string' && data.error) return data.error;
    if (data?.error && typeof data.error === 'object') return JSON.stringify(data.error);
    if (typeof data?.detail === 'string' && data.detail) return data.detail;

    return `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}
