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
 * Enhanced fetch với tự động token management + timeout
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

  const method = fetchOptions.method ?? 'GET';
  const bodyStr = fetchOptions.body as string | undefined;
  console.log(`[apiCall] --> ${method} ${url}`, bodyStr ? JSON.parse(bodyStr) : '');

  // AbortController for timeout
  const controller = new AbortController();
  const timeoutMs = 1000; // 1 second timeout - fast fail
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch(url, {
      ...fetchOptions,
      headers,
      signal: controller.signal,
    });
  } catch (e: any) {
    clearTimeout(timeoutId);
    if (e.name === 'AbortError') {
      throw new Error('Network request timed out');
    }
    throw e;
  }
  clearTimeout(timeoutId);

  // Handle 401 - token expired
  if (response.status === 401 && !skipAuth) {
    const newToken = await refreshAccessTokenOnce();
    if (!newToken) {
      throw new Error('Token refresh failed. Please login again.');
    }

    headers.set('Authorization', `Bearer ${newToken}`);
    const retryController = new AbortController();
    const retryTimeoutId = setTimeout(() => retryController.abort(), timeoutMs);
    try {
      response = await fetch(url, {
        ...fetchOptions,
        headers,
        signal: retryController.signal,
      });
    } catch (e: any) {
      clearTimeout(retryTimeoutId);
      if (e.name === 'AbortError') {
        throw new Error('Network request timed out');
      }
      throw e;
    }
    clearTimeout(retryTimeoutId);

    if (response.status === 401) {
      await clearAuthCredentials();
      throw new Error('Session expired. Please login again.');
    }
  }

  let responseBody: unknown;
  try {
    responseBody = response.status === 204 ? null : await response.json();
  } catch {
    responseBody = null;
  }

  console.log(`[apiCall] <-- ${response.status} ${url}`, responseBody);

  if (!response.ok) {
    const message = parseErrorMessage(response.status, responseBody);
    console.warn(`[apiCall] HTTP ${response.status} on ${url}:`, message);
    throw new Error(message);
  }

  return responseBody as T;
}

function parseErrorMessage(status: number, data: unknown): string {
  // Handle 422 validation errors (common format)
  if (status === 422) {
    const d = data as Record<string, unknown> | null;
    // Try common validation error formats
    if (d?.errors && Array.isArray(d.errors)) {
      const errorMessages = d.errors.map((e: unknown) => {
        if (typeof e === 'string') return e;
        if (typeof e === 'object' && e !== null) return JSON.stringify(e);
        return String(e);
      }).join('; ');
      return `Validation failed: ${errorMessages}`;
    }
    if (typeof d?.message === 'string' && d.message) return d.message;
    if (typeof d?.error === 'string' && d.error) return d.error;
    if (d?.error && typeof d.error === 'object') return JSON.stringify(d.error);
    if (typeof d?.detail === 'string' && d.detail) return d.detail;
  }

  // Handle other errors
  const d = data as Record<string, unknown> | null;
  if (typeof d?.message === 'string' && d.message) return d.message;
  if (typeof d?.error === 'string' && d.error) return d.error;
  if (d?.error && typeof d.error === 'object') return JSON.stringify(d.error);
  if (typeof d?.detail === 'string' && d.detail) return d.detail;

  return `HTTP ${status}`;
}
