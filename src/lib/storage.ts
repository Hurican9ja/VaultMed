import { SIGNED_URL_TTL_SECONDS, STORAGE_BUCKET } from './constants';
import { sanitizeFilename } from './search';
import { supabase } from './supabase';
import type { DocFile, StagedUploadFile } from './types';

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();

const ALLOWED_BUCKET_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function shortId(): string {
  return Math.random().toString(36).slice(2, 8);
}

/**
 * Generates an RFC4122 v4 UUID safely across HTTPS, localhost, and older WebViews.
 */
export function generateUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function normalizeMime(raw?: string): string {
  const lower = (raw ?? '').trim().toLowerCase();
  return lower === 'image/jpg' ? 'image/jpeg' : lower;
}

/**
 * Normalizes/infers MIME type matching Supabase Storage `allowed_mime_types`.
 */
export function inferCanonicalMimeType(
  file: Pick<File, 'name' | 'type'>,
  fallbackMime?: string,
): string {
  const direct = normalizeMime(file.type);
  if (ALLOWED_BUCKET_MIMES.has(direct)) return direct;

  const fallback = normalizeMime(fallbackMime);
  if (ALLOWED_BUCKET_MIMES.has(fallback)) return fallback;

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';

  return fallback || direct || 'application/octet-stream';
}

/**
 * Extracts a readable message from Error instances, Supabase PostgrestError objects, or strings.
 */
export function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  if (typeof err === 'string' && err.trim()) {
    return err.trim();
  }
  if (err && typeof err === 'object') {
    const rec = err as { message?: unknown; details?: unknown; hint?: unknown };
    const msg = typeof rec.message === 'string' ? rec.message.trim() : '';
    const details = typeof rec.details === 'string' ? rec.details.trim() : '';
    if (msg) {
      if (details && details.length <= 160 && details !== msg && !msg.includes(details)) {
        return `${msg} (${details})`;
      }
      return msg;
    }
  }
  return fallback;
}

function inferExtension(file: File): string {
  const fromName = file.name.split('.').pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (file.type === 'application/pdf') return 'pdf';
  if (file.type === 'image/webp') return 'webp';
  if (file.type === 'image/png') return 'png';
  return 'jpg';
}

export async function getSignedFileUrl(path: string, downloadName?: string): Promise<string> {
  const cacheKey = downloadName ? `${path}::dl::${downloadName}` : path;
  const cached = signedUrlCache.get(cacheKey);
  // Refresh 60s before expiry
  if (cached && cached.expiresAt - 60_000 > Date.now()) {
    return cached.url;
  }

  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(
      path,
      SIGNED_URL_TTL_SECONDS,
      downloadName ? { download: sanitizeFilename(downloadName) } : undefined,
    );

  if (error || !data?.signedUrl) {
    throw error ?? new Error('Could not create signed URL for file');
  }

  signedUrlCache.set(cacheKey, {
    url: data.signedUrl,
    expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000,
  });

  return data.signedUrl;
}

export function clearSignedUrlCache(): void {
  signedUrlCache.clear();
}

/**
 * Computes a SHA-256 hex fingerprint for duplicate detection. Returns null if unavailable.
 */
export async function computeFileSha256(file: File): Promise<string | null> {
  try {
    if (typeof globalThis.crypto?.subtle?.digest !== 'function') return null;
    const buffer = await file.arrayBuffer();
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

export async function uploadStagedFiles(
  memberId: string,
  documentId: string,
  items: StagedUploadFile[],
  onProgress?: (completed: number, total: number) => void,
  concurrency = 3,
): Promise<{ docFiles: DocFile[]; newlyUploadedPaths: string[] }> {
  const results: Array<DocFile | undefined> = new Array(items.length);
  const newlyUploadedPaths: string[] = [];
  let completed = 0;
  let nextIndex = 0;
  let failedError: unknown = null;

  const worker = async () => {
    while (nextIndex < items.length && !failedError) {
      const i = nextIndex++;
      const item = items[i]!;
      try {
        if (item.existingDocFile) {
          results[i] = { ...item.existingDocFile, page_order: i };
        } else {
          const ext = inferExtension(item.file);
          const contentType = inferCanonicalMimeType(item.file, item.mimeType);
          const storagePath = `${memberId}/${documentId}/${String(i + 1).padStart(2, '0')}_${shortId()}.${ext}`;
          const { error } = await supabase.storage
            .from(STORAGE_BUCKET)
            .upload(storagePath, item.file, {
              contentType,
              upsert: false,
            });
          if (error) throw error;

          newlyUploadedPaths.push(storagePath);
          results[i] = {
            path: storagePath,
            mime_type: contentType,
            original_name: sanitizeFilename(item.originalFileName),
            size_bytes: item.file.size,
            page_order: i,
            ...(item.width ? { width: item.width } : {}),
            ...(item.height ? { height: item.height } : {}),
          };
        }
        completed += 1;
        onProgress?.(completed, items.length);
      } catch (err) {
        failedError = err;
        break;
      }
    }
  };

  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (failedError) {
    await removeStorageFiles(newlyUploadedPaths);
    throw failedError;
  }

  return {
    docFiles: results.filter((f): f is DocFile => Boolean(f)),
    newlyUploadedPaths,
  };
}

export async function removeStorageFiles(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  for (const p of paths) {
    signedUrlCache.delete(p);
  }
  await supabase.storage.from(STORAGE_BUCKET).remove(paths);
}
