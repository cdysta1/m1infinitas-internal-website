import { ID, Permission, Role } from 'appwrite';
import { BUCKET_ID, storage } from '@/lib/appwrite';
import { compressImage } from '@/lib/media';
import { env } from '@/lib/env';

export interface UploadResult {
  fileId: string;
  fileName: string;
  mimeType: string;
  size: number;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

const ALLOWED_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4', 'mov']);

function resolveExtension(original: File): string {
  const fromMime = MIME_TO_EXT[original.type.toLowerCase()];
  const dotIdx = original.name.lastIndexOf('.');
  const rawName = dotIdx > 0 ? original.name.slice(dotIdx + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) : '';
  const fromName = rawName === 'jpeg' ? 'jpg' : rawName;
  if (fromName && ALLOWED_EXTS.has(fromName)) {
    if (!fromMime || fromName === fromMime) {
      return fromName;
    }
  }
  return fromMime || fromName || 'bin';
}

// Build a stable, sortable path prefix: {userId}/{yyyymmdd}/
// Appwrite ignores slashes in fileId (must be a plain string), but embedding
// the date+user in the filename helps manual cleanup later.
function buildFileName(userId: string, original: File): string {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate(),
  ).padStart(2, '0')}`;
  const ext = resolveExtension(original);
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'anon';
  return `${safeUser}_${stamp}_${ID.unique()}.${ext}`;
}

// Compress + upload a single file, returning the created Appwrite file id.
// Media is publicly readable (Role.any) on purpose: it is rendered via raw
// cross-origin <img> tags, which cannot attach the Appwrite session JWT header.
// If we required read("users"), those image requests would 401 whenever the
// browser does not send the third-party session cookie. Owner keeps write/delete.
export async function uploadMedia(
  file: File,
  userId: string,
  onProgress?: (progress: number) => void,
): Promise<UploadResult> {
  const compressed = await compressImage(file);
  const name = buildFileName(userId, compressed);
  if (env.demoMode) {
    const fileId = await fileToDataUrl(compressed);
    onProgress?.(100);
    return {
      fileId,
      fileName: name,
      mimeType: compressed.type,
      size: compressed.size,
    };
  }
  // Re-wrap so Appwrite stores the file under our prefixed name instead of the original.
  const payload = new File([compressed], name, { type: compressed.type });
  const created = await storage.createFile(
    BUCKET_ID,
    ID.unique(),
    payload,
    [
      Permission.read(Role.any()),
      Permission.update(Role.user(userId)),
      Permission.delete(Role.user(userId)),
    ],
    (event: { progress?: number }) => {
      if (onProgress && typeof event?.progress === 'number') {
        onProgress(event.progress);
      }
    },
  );
  return {
    fileId: created.$id,
    fileName: created.name,
    mimeType: created.mimeType,
    size: created.sizeOriginal,
  };
}

// Sequential-with-concurrency upload of multiple files.
// Returns results in the same order as input.
export async function uploadMany(
  files: File[],
  userId: string,
  concurrency = 3,
): Promise<UploadResult[]> {
  const results: UploadResult[] = new Array(files.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= files.length) return;
      results[idx] = await uploadMedia(files[idx], userId);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, files.length) }, worker);
  await Promise.all(workers);
  return results;
}

export async function deleteMedia(fileId: string): Promise<void> {
  if (env.demoMode) return;
  try {
    await storage.deleteFile(BUCKET_ID, fileId);
  } catch (err) {
    console.warn('[storage] delete failed', err);
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('无法读取演示图片'));
    reader.readAsDataURL(file);
  });
}
