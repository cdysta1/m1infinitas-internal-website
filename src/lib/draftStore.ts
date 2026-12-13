import type { ProjectStatus } from '@/lib/constants';
import type { ProjectMediaKind } from '@/lib/projectMedia';

const DB_NAME = 'm1-hub-drafts-v1';
const STORE_NAME = 'drafts';
const MAX_SINGLE_FILE_BYTES = 40 * 1024 * 1024; // 40 MB guard for iOS Safari / low-end IndexedDB quota
const MAX_TOTAL_FILES_BYTES = 60 * 1024 * 1024; // 60 MB cap per draft
const FALLBACK_PREFIX = 'm1:draft-text-v1:';

export interface StoredDraftFile {
  name: string;
  type: string;
  lastModified: number;
  blob: Blob;
}

export interface CreateProjectDraft {
  key: string;
  kind: 'create';
  updatedAt: number;
  title: string;
  summary: string;
  anonymous: boolean;
  files: StoredDraftFile[];
  omittedMediaCount?: number;
}

export interface EditProjectDraft {
  key: string;
  kind: 'edit';
  projectId: string;
  updatedAt: number;
  title: string;
  summary: string;
  status: ProjectStatus;
  disclose: boolean;
  existingMedia: { id: string; kind: ProjectMediaKind }[];
  newFiles: StoredDraftFile[];
  omittedMediaCount?: number;
}

export type ProjectDraft = CreateProjectDraft | EditProjectDraft;

export function createDraftKey(userId: string): string {
  return `create:${userId}`;
}

export function editDraftKey(userId: string, projectId: string): string {
  return `edit:${userId}:${projectId}`;
}

export function prepareDraftFiles(files: File[]): {
  stored: StoredDraftFile[];
  omittedCount: number;
} {
  const stored: StoredDraftFile[] = [];
  let totalBytes = 0;
  let omittedCount = 0;

  for (const file of files) {
    if (file.size > MAX_SINGLE_FILE_BYTES || totalBytes + file.size > MAX_TOTAL_FILES_BYTES) {
      omittedCount += 1;
      continue;
    }
    totalBytes += file.size;
    stored.push({
      name: file.name,
      type: file.type,
      lastModified: file.lastModified || Date.now(),
      blob: file,
    });
  }

  return { stored, omittedCount };
}

export function hydrateDraftFiles(stored: StoredDraftFile[] | undefined): File[] {
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((entry) => {
    if (!entry || !(entry.blob instanceof Blob)) return [];
    try {
      return [
        new File([entry.blob], entry.name || 'media', {
          type: entry.type || entry.blob.type || '',
          lastModified: entry.lastModified || Date.now(),
        }),
      ];
    } catch {
      return [];
    }
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDraftDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(request.error ?? new Error('Failed to open draft IndexedDB'));
      };
    });
  }
  return dbPromise;
}

function writeTextFallback(draft: ProjectDraft): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const textOnly =
      draft.kind === 'create'
        ? { ...draft, files: [], omittedMediaCount: (draft.omittedMediaCount ?? 0) + draft.files.length }
        : { ...draft, newFiles: [], omittedMediaCount: (draft.omittedMediaCount ?? 0) + draft.newFiles.length };
    localStorage.setItem(FALLBACK_PREFIX + draft.key, JSON.stringify(textOnly));
  } catch {
    // Ignore private-mode / quota failures.
  }
}

function readTextFallback<T extends ProjectDraft>(key: string): T | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(FALLBACK_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    return parsed && parsed.key === key ? parsed : null;
  } catch {
    return null;
  }
}

function removeTextFallback(key: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(FALLBACK_PREFIX + key);
  } catch {
    // Ignore storage failures.
  }
}

export async function readProjectDraft<T extends ProjectDraft>(key: string): Promise<T | null> {
  try {
    const db = await openDraftDb();
    const record = await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Draft read failed'));
    });
    if (record) return record;
  } catch {
    // Fall through to text fallback if IndexedDB is blocked.
  }
  return readTextFallback<T>(key);
}

export async function writeProjectDraft(draft: ProjectDraft): Promise<boolean> {
  // Always keep a lightweight text fallback synced so even sudden tab termination retains text.
  writeTextFallback(draft);
  try {
    const db = await openDraftDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(draft);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Draft write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Draft write aborted'));
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteProjectDraft(key: string): Promise<void> {
  removeTextFallback(key);
  try {
    const db = await openDraftDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Draft delete failed'));
    });
  } catch {
    // Ignore IndexedDB errors on cleanup.
  }
}
