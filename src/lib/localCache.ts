import type { Models } from 'appwrite';
import { env } from '@/lib/env';
import type { Profile, Project } from '@/types/models';

const CACHE_PREFIX = 'm1:swr:v1:';
const SESSION_KEY = `${CACHE_PREFIX}session`;
const LAST_EMAIL_KEY = 'm1:auth:last-email';
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 30 * DEFAULT_TTL_MS;

interface CacheEnvelope<T> {
  savedAt: number;
  data: T;
}

function readEnvelope<T>(key: string, maxAgeMs = DEFAULT_TTL_MS): T | null {
  if (env.demoMode || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CacheEnvelope<T>>;
    if (typeof parsed.savedAt !== 'number' || parsed.data === undefined) return null;
    if (Date.now() - parsed.savedAt > maxAgeMs) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writeEnvelope<T>(key: string, data: T): void {
  if (env.demoMode || typeof localStorage === 'undefined') return;
  try {
    const payload: CacheEnvelope<T> = { savedAt: Date.now(), data };
    localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function removeCachedKey(key: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage failures.
  }
}

export function readLastLoginEmail(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    return localStorage.getItem(LAST_EMAIL_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function writeLastLoginEmail(email: string): void {
  if (typeof localStorage === 'undefined') return;
  const trimmed = email.trim();
  if (!trimmed) return;
  try {
    localStorage.setItem(LAST_EMAIL_KEY, trimmed);
  } catch {
    // Ignore storage failures.
  }
}

export function readCachedSession(): Models.User<Models.Preferences> | null {
  const cached = readEnvelope<Models.User<Models.Preferences>>(SESSION_KEY, SESSION_TTL_MS);
  if (!cached || typeof cached.$id !== 'string' || !cached.$id) return null;
  return cached;
}

export function writeCachedSession(user: Models.User<Models.Preferences> | null): void {
  if (!user) {
    removeCachedKey(SESSION_KEY);
    return;
  }
  // Persist only non-sensitive display/preference fields needed for instant hydration.
  const snapshot = {
    $id: user.$id,
    $createdAt: user.$createdAt,
    $updatedAt: user.$updatedAt,
    name: user.name,
    email: user.email,
    status: user.status,
    labels: Array.isArray(user.labels) ? user.labels : [],
    prefs: user.prefs ?? {},
  } as Models.User<Models.Preferences>;
  writeEnvelope(SESSION_KEY, snapshot);
}

export function patchCachedSessionPrefs(patch: Record<string, unknown>): void {
  const current = readCachedSession();
  if (!current) return;
  writeCachedSession({
    ...current,
    prefs: { ...(current.prefs ?? {}), ...patch },
  });
}

export function readCachedProfile(userId: string): Profile | null {
  const cached = readEnvelope<Profile>(`${CACHE_PREFIX}profile:${userId}`, SESSION_TTL_MS);
  return cached && cached.$id === userId && typeof cached.name === 'string' ? cached : null;
}

export function writeCachedProfile(userId: string, profile: Profile | null): void {
  const key = `${CACHE_PREFIX}profile:${userId}`;
  if (!profile) removeCachedKey(key);
  else writeEnvelope(key, profile);
}

export interface SerializedFeedPage {
  projects: Project[];
  owners: [string, Profile][];
  cursor?: string;
  total: number;
}

export function readCachedFeed(userId: string, filter: string): SerializedFeedPage | null {
  return readEnvelope<SerializedFeedPage>(`${CACHE_PREFIX}feed:${userId}:${filter}`);
}

export function writeCachedFeed(userId: string, filter: string, page: SerializedFeedPage): void {
  writeEnvelope(`${CACHE_PREFIX}feed:${userId}:${filter}`, page);
}

export function readCachedJson<T>(scope: string, maxAgeMs = DEFAULT_TTL_MS): T | null {
  return readEnvelope<T>(`${CACHE_PREFIX}${scope}`, maxAgeMs);
}

export function writeCachedJson<T>(scope: string, data: T): void {
  writeEnvelope(`${CACHE_PREFIX}${scope}`, data);
}

export function clearAllSwrCaches(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(CACHE_PREFIX) || k.startsWith('m1:profile:v1:'))) {
        keys.push(k);
      }
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage failures.
  }
}
