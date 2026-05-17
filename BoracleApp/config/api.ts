export function getApiBaseUrl(): string {
  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();

  if (!baseUrl) {
    console.warn('[api] Missing EXPO_PUBLIC_API_BASE_URL, using fallback');
    return 'http://localhost:3000';
  }

  return baseUrl.replace(/\/$/, '');
}