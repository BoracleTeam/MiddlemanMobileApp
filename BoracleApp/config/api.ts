export function getApiBaseUrl(): string {
  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();

  if (!baseUrl) {
    throw new Error(
      'Missing EXPO_PUBLIC_API_BASE_URL. Add it to .env before running the app.',
    );
  }

  return baseUrl.replace(/\/$/, '');
}