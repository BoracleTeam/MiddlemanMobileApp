import { NativeModules } from 'react-native';

import { DatabaseMigration } from './DatabaseMigration';
import { QUERIES, USER_PROFILES_TABLE } from './DatabaseSchema';

const { NativeSqliteModule } = NativeModules;

export type AppUserProfile = {
  fullName: string;
  email: string;
  phoneNumber?: string;
  avatarUri?: string;
  gender?: 'male' | 'female' | 'other';
  dateOfBirth?: string; // ISO date string "yyyy-MM-dd" — matches backend birthDate field
  birthDate?: string; // alias for dateOfBirth (API response uses birthDate)
  height?: number;
  weight?: number;
  goal?: string;
  passwordHash?: string;
  role: string;
  lastSignInAt?: number;
};

type UserProfileScope = 'current' | 'registered';

let migration: DatabaseMigration | null = null;
let isInitialized = false;
let initPromise: Promise<void> | null = null;

async function ensureInitialized(): Promise<void> {
  if (isInitialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (!migration) migration = new DatabaseMigration();
    await migration.init();
    isInitialized = true;
  })();

  return initPromise;
}

export function deriveNameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? '';
  const normalized = local.replace(/[._-]+/g, ' ').trim();
  if (!normalized) return 'Boracle User';
  return normalized
    .split(' ')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

async function upsertProfile(scope: UserProfileScope, profile: AppUserProfile): Promise<void> {
  await ensureInitialized();

  const dateOfBirth = profile.dateOfBirth ?? profile.birthDate ?? null;

  try {
    const params = [
      scope,
      profile.fullName,
      profile.email,
      profile.phoneNumber ?? null,
      profile.avatarUri ?? null,
      profile.gender ?? null,
      dateOfBirth,
      profile.height ?? null,
      profile.weight ?? null,
      profile.goal ?? null,
      profile.passwordHash ?? null,
      profile.role,
      profile.lastSignInAt ?? null,
      Date.now(),
    ];
    await NativeSqliteModule.runAsync(QUERIES.UPSERT_USER_PROFILE, params);
  } catch (e) {
    console.error('[UserProfileStore] upsertProfile failed:', e);
    throw e;
  }
}

async function getProfile(scope: UserProfileScope): Promise<AppUserProfile | null> {
  await ensureInitialized();

  try {
    const result = await NativeSqliteModule.getFirstAsync<{
      full_name: string;
      email: string;
      phone_number: string | null;
      avatar_uri: string | null;
      gender: 'male' | 'female' | 'other' | null;
      date_of_birth: string | null;
      height: number | null;
      weight: number | null;
      goal: string | null;
      password_hash: string | null;
      role: string;
      last_sign_in_at: number | null;
    }>(QUERIES.SELECT_USER_PROFILE_BY_SCOPE, [scope]);

    if (!result) return null;

    return {
      fullName: result.full_name,
      email: result.email,
      phoneNumber: result.phone_number ?? undefined,
      avatarUri: result.avatar_uri ?? undefined,
      gender: result.gender ?? undefined,
      dateOfBirth: result.date_of_birth ?? undefined,
      birthDate: result.date_of_birth ?? undefined, // alias for API compatibility
      height: result.height ?? undefined,
      weight: result.weight ?? undefined,
      goal: result.goal ?? undefined,
      passwordHash: result.password_hash ?? undefined,
      role: result.role,
      lastSignInAt: result.last_sign_in_at ?? undefined,
    };
  } catch (e) {
    console.error('[UserProfileStore] getProfile failed:', e);
    return null;
  }
}

async function deleteProfile(scope: UserProfileScope): Promise<void> {
  await ensureInitialized();

  try {
    await NativeSqliteModule.runAsync(QUERIES.DELETE_USER_PROFILE_BY_SCOPE, [scope]);
  } catch (e) {
    console.error('[UserProfileStore] deleteProfile failed:', e);
  }
}

export async function setCurrentUserProfile(profile: AppUserProfile): Promise<void> {
  await upsertProfile('current', profile);
}

export async function getCurrentUserProfile(): Promise<AppUserProfile | null> {
  return getProfile('current');
}

export async function clearCurrentUserProfile(): Promise<void> {
  await deleteProfile('current');
}

export async function setRegisteredUserProfile(profile: AppUserProfile): Promise<void> {
  await upsertProfile('registered', profile);
}

export async function getRegisteredUserProfile(): Promise<AppUserProfile | null> {
  return getProfile('registered');
}

export function hashPassword(plainText: string): string {
  let hash = 2166136261;
  for (let i = 0; i < plainText.length; i += 1) {
    hash ^= plainText.charCodeAt(i);
    hash +=
      (hash << 1) +
      (hash << 4) +
      (hash << 7) +
      (hash << 8) +
      (hash << 24);
  }
  return `h${(hash >>> 0).toString(16)}`;
}

export async function verifyRegisteredUserPassword(email: string, plainPassword: string): Promise<boolean> {
  const registered = await getRegisteredUserProfile();
  if (!registered) return false;
  if (registered.email.toLowerCase() !== email.trim().toLowerCase()) return false;
  if (!registered.passwordHash) return false;
  return registered.passwordHash === hashPassword(plainPassword);
}

export async function changeCurrentUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ success: boolean; reason?: 'no-user' | 'invalid-current' }> {
  const current = await getCurrentUserProfile();
  const registered = await getRegisteredUserProfile();

  if (!current || !registered) {
    return { success: false, reason: 'no-user' };
  }

  const currentHash = hashPassword(currentPassword);
  if (!registered.passwordHash || registered.passwordHash !== currentHash) {
    return { success: false, reason: 'invalid-current' };
  }

  const nextHash = hashPassword(newPassword);
  await setRegisteredUserProfile({ ...registered, passwordHash: nextHash });
  await setCurrentUserProfile({ ...current, passwordHash: nextHash });

  return { success: true };
}
