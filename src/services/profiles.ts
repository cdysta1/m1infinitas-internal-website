import { Permission, Query, Role } from 'appwrite';
import { COLLECTIONS, DATABASE_ID, databases } from '@/lib/appwrite';
import type { Profile } from '@/types/models';
import { env } from '@/lib/env';
import { demoCreateProfile, demoGetProfile, demoGetProfilesByIds, demoListProfiles, demoUpdateProfile } from '@/demo/store';

export interface ProfileInput {
  name: string;
  wechat: string;
  avatar_file_id?: string;
  member_bio?: string | null;
  member_tags?: string[] | null;
}

// Create the profile document; the document $id mirrors the auth user id
// so we can look up profiles directly by user id.
export async function createProfile(
  userId: string,
  data: ProfileInput,
): Promise<Profile> {
  if (env.demoMode) return demoCreateProfile(userId, data);
  return databases.createDocument<Profile>(
    DATABASE_ID,
    COLLECTIONS.profiles,
    userId,
    {
      name: data.name,
      wechat: data.wechat,
      avatar_file_id: data.avatar_file_id ?? '',
    },
    // Readable by all signed-in users, writable by its owner only.
    [
      Permission.read(Role.users()),
      Permission.update(Role.user(userId)),
      Permission.delete(Role.user(userId)),
    ],
  );
}

export async function getProfile(userId: string): Promise<Profile | null> {
  if (env.demoMode) return demoGetProfile(userId);
  try {
    return await databases.getDocument<Profile>(
      DATABASE_ID,
      COLLECTIONS.profiles,
      userId,
    );
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

// Batch-fetch profiles for a list of user ids in chunked IN queries (1 request per 50 ids
// instead of N parallel round-trips), falling back to individual fetches if needed.
export async function getProfilesByIds(
  userIds: string[],
): Promise<Map<string, Profile>> {
  if (env.demoMode) return demoGetProfilesByIds(userIds);
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  if (unique.length === 0) return new Map();

  const map = new Map<string, Profile>();
  try {
    for (let start = 0; start < unique.length; start += 50) {
      const chunk = unique.slice(start, start + 50);
      const res = await databases.listDocuments<Profile>(
        DATABASE_ID,
        COLLECTIONS.profiles,
        [Query.equal('$id', chunk), Query.limit(chunk.length)],
      );
      for (const doc of res.documents) {
        map.set(doc.$id, doc);
      }
    }
    return map;
  } catch {
    const results = await Promise.allSettled(
      unique.map((id) =>
        databases.getDocument<Profile>(DATABASE_ID, COLLECTIONS.profiles, id),
      ),
    );
    results.forEach((r, i) => {
      if (r.status === 'fulfilled' && r.value) {
        map.set(unique[i], r.value);
      }
    });
    return map;
  }
}

export async function listProfiles(limit = 100): Promise<Profile[]> {
  if (env.demoMode) return demoListProfiles(limit);
  const result = await databases.listDocuments<Profile>(
    DATABASE_ID,
    COLLECTIONS.profiles,
    [Query.limit(limit)],
  );
  return result.documents;
}

export async function updateProfile(
  userId: string,
  patch: Partial<ProfileInput>,
): Promise<Profile> {
  if (env.demoMode) return demoUpdateProfile(userId, patch);
  return databases.updateDocument<Profile>(
    DATABASE_ID,
    COLLECTIONS.profiles,
    userId,
    patch,
  );
}

function isNotFound(err: unknown): boolean {
  return (
    typeof err === 'object' && err !== null && (err as { code?: number }).code === 404
  );
}
