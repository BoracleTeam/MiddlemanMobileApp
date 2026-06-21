import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';

const STORAGE_KEY = 'boracle.server.url';

let _cachedUrl: string | null = null;

function getEnvUrl(): string {
  const url = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  if (!url) return 'http://localhost:3000';
  return url.replace(/\/$/, '');
}

async function syncToNative(url: string): Promise<void> {
  try {
    const mod = NativeModules.BackgroundSyncModule;
    if (mod?.setSyncServerUrl) {
      const syncPath = process.env.EXPO_PUBLIC_SYNC_ENDPOINT?.trim() ?? '/processing/ingest/v1';
      const fullUrl = url.replace(/\/$/, '') + syncPath;
      await mod.setSyncServerUrl(fullUrl);
    }
  } catch {}
}

/**
 * Call once at app startup (before any API calls).
 * Reads persisted URL from AsyncStorage; falls back to env var.
 * Also pushes the active URL to native SharedPreferences so
 * BackgroundSyncWorker can read it even when JS is not running.
 */
export async function initServerConfig(): Promise<void> {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    _cachedUrl = stored ?? getEnvUrl();
  } catch {
    _cachedUrl = getEnvUrl();
  }
  await syncToNative(_cachedUrl);
}

/** Synchronous — safe to call in non-async contexts after init. */
export function getServerUrl(): string {
  return _cachedUrl ?? getEnvUrl();
}

/** Persist a new URL; updates in-memory cache + AsyncStorage + native. */
export async function setServerUrl(url: string): Promise<void> {
  const clean = url.trim().replace(/\/$/, '');
  _cachedUrl = clean;
  await AsyncStorage.setItem(STORAGE_KEY, clean);
  await syncToNative(clean);
}

/** Revert to the build-time env URL. */
export async function resetServerUrl(): Promise<void> {
  _cachedUrl = getEnvUrl();
  await AsyncStorage.removeItem(STORAGE_KEY);
  await syncToNative(_cachedUrl);
}

export function getDefaultEnvUrl(): string {
  return getEnvUrl();
}
