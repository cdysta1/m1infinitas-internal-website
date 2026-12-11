// Strongly-typed access to Vite env variables.
// Fails fast during app bootstrap when required values are missing.

const raw = import.meta.env;
const demoMode = import.meta.env.DEV && raw.VITE_DEMO_MODE === 'true';

function read(name: string, fallback?: string): string {
  const value = (raw as Record<string, string | undefined>)[name];
  if (value !== undefined && value !== '') return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required env variable: ${name}`);
}

function readOptional(name: string): string | undefined {
  const value = (raw as Record<string, string | undefined>)[name];
  return value && value !== '' ? value : undefined;
}

function resolveEndpoint(rawValue: string): string {
  const trimmed = rawValue.trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (typeof window !== 'undefined' && trimmed.startsWith('/')) {
    return `${window.location.origin}${trimmed}`;
  }
  return trimmed;
}

export const env = {
  appwrite: {
    endpoint: resolveEndpoint(read('VITE_APPWRITE_ENDPOINT', 'https://cloud.appwrite.io/v1')),
    projectId: read('VITE_APPWRITE_PROJECT_ID', demoMode ? 'demo' : undefined),
    databaseId: read('VITE_APPWRITE_DATABASE_ID', demoMode ? 'demo' : undefined),
    bucketId: read('VITE_APPWRITE_BUCKET_ID', demoMode ? 'demo' : undefined),
    collections: {
      members: read('VITE_APPWRITE_COLLECTION_MEMBERS', 'members'),
      profiles: read('VITE_APPWRITE_COLLECTION_PROFILES', 'profiles'),
      projects: read('VITE_APPWRITE_COLLECTION_PROJECTS', 'projects'),
      updates: read('VITE_APPWRITE_COLLECTION_UPDATES', 'updates'),
    },
  },
  inviteCode: readOptional('VITE_INVITE_CODE'),
  basePath: readOptional('VITE_BASE_PATH') ?? '/',
  mediaProxyPath: readOptional('VITE_MEDIA_PROXY_PATH')?.replace(/\/+$/, ''),
  vapidPublicKey: readOptional('VITE_VAPID_PUBLIC_KEY'),
  demoMode,
} as const;

export type Env = typeof env;
