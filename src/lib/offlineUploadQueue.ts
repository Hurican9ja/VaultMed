import { del, get, set } from 'idb-keyval';
import { STORAGE_BUCKET } from './constants';
import {
  decryptBytesForUser,
  decryptJsonForUser,
  encryptBytesForUser,
  encryptJsonForUser,
  isWebCryptoAvailable,
} from './offlineCrypto';
import { sanitizeFilename } from './search';
import { generateUuid, inferCanonicalMimeType, removeStorageFiles } from './storage';
import { supabase } from './supabase';
import type { DocFile, DocType, DocVisibility, LabValue, MedicineTag, Readability } from './types';

const QUEUE_INDEX_PREFIX = 'vaultmed-upload-queue-v1:';
const QUEUE_BLOB_PREFIX = 'vaultmed-upload-queue-blob-v1:';
export const OFFLINE_QUEUE_CHANGE_EVENT = 'vaultmed-offline-queue-change';

export interface QueuedUploadFileMeta {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
}

export interface QueuedUploadRecord {
  id: string;
  queuedAt: string;
  member_id: string;
  doc_type: DocType;
  doc_date: string | null;
  patient_name_raw: string | null;
  doctor_name: string | null;
  clinic_name: string | null;
  location: string | null;
  condition_tags: string[];
  test_tags: string[];
  medicine_tags: MedicineTag[];
  readability: Readability;
  note: string | null;
  lab_values: LabValue[];
  follow_up_date: string | null;
  ai_summary: string | null;
  file_hashes: string[];
  space_id?: string | null;
  shared_with_emails?: string[] | null;
  visibility?: DocVisibility;
  files: QueuedUploadFileMeta[];
}

function queueIndexKey(userId: string): string {
  return `${QUEUE_INDEX_PREFIX}${userId}`;
}

function queueBlobKey(userId: string, itemId: string, fileId: string): string {
  return `${QUEUE_BLOB_PREFIX}${userId}:${itemId}:${fileId}`;
}

function notifyQueueChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OFFLINE_QUEUE_CHANGE_EVENT));
  }
}

export function isNetworkUploadFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!err || typeof err !== 'object') return false;
  const rec = err as { name?: unknown; message?: unknown; status?: unknown };
  const msg = String(rec.message ?? '').toLowerCase();
  return (
    rec.status === 0 ||
    rec.name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('offline')
  );
}

export async function listOfflineUploadQueue(userId: string | null | undefined): Promise<QueuedUploadRecord[]> {
  if (!userId || !isWebCryptoAvailable()) return [];
  try {
    const raw = await get<string>(queueIndexKey(userId));
    if (!raw || typeof raw !== 'string') return [];
    const parsed = await decryptJsonForUser<QueuedUploadRecord[]>(userId, raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveQueueIndex(userId: string, items: QueuedUploadRecord[]): Promise<void> {
  const encrypted = await encryptJsonForUser(userId, items);
  await set(queueIndexKey(userId), encrypted);
  notifyQueueChange();
}

export async function enqueueOfflineUpload(
  userId: string,
  metadata: Omit<QueuedUploadRecord, 'id' | 'queuedAt' | 'files'>,
  stagedFiles: Array<{
    file: File;
    originalFileName: string;
    mimeType: string;
    width?: number;
    height?: number;
  }>,
): Promise<QueuedUploadRecord> {
  if (!userId || !isWebCryptoAvailable()) {
    throw new Error('Offline queue requires a signed-in device with Web Crypto support.');
  }

  const itemId = generateUuid();
  const filesMeta: QueuedUploadFileMeta[] = [];

  for (const sf of stagedFiles) {
    const fileId = generateUuid();
    const plainBytes = await sf.file.arrayBuffer();
    const encryptedBytes = await encryptBytesForUser(userId, plainBytes);
    await set(queueBlobKey(userId, itemId, fileId), encryptedBytes);
    filesMeta.push({
      id: fileId,
      originalName: sf.originalFileName,
      mimeType: inferCanonicalMimeType(sf.file, sf.mimeType),
      sizeBytes: sf.file.size,
      width: sf.width,
      height: sf.height,
    });
  }

  const entry: QueuedUploadRecord = {
    ...metadata,
    id: itemId,
    queuedAt: new Date().toISOString(),
    files: filesMeta,
  };

  const existing = await listOfflineUploadQueue(userId);
  await saveQueueIndex(userId, [...existing, entry]);
  return entry;
}

export async function removeOfflineUpload(userId: string, itemId: string): Promise<void> {
  const existing = await listOfflineUploadQueue(userId);
  const target = existing.find((i) => i.id === itemId);
  if (target) {
    await Promise.allSettled(target.files.map((f) => del(queueBlobKey(userId, itemId, f.id))));
  }
  await saveQueueIndex(
    userId,
    existing.filter((i) => i.id !== itemId),
  );
}

export async function clearOfflineUploadQueue(userId: string): Promise<void> {
  const existing = await listOfflineUploadQueue(userId);
  for (const item of existing) {
    await Promise.allSettled(item.files.map((f) => del(queueBlobKey(userId, item.id, f.id))));
  }
  await del(queueIndexKey(userId)).catch(() => {});
  notifyQueueChange();
}

function isMissingColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code ?? '');
  const msg = String(rec.message ?? '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('lab_values') ||
    msg.includes('follow_up_date') ||
    msg.includes('ai_summary') ||
    msg.includes('file_hashes') ||
    msg.includes('space_id') ||
    msg.includes('shared_with_emails') ||
    msg.includes('visibility')
  );
}

export async function flushOfflineUploadQueue(
  userId: string,
): Promise<{ uploaded: number; failed: number; remaining: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const q = await listOfflineUploadQueue(userId);
    return { uploaded: 0, failed: 0, remaining: q.length };
  }

  const queue = await listOfflineUploadQueue(userId);
  if (queue.length === 0) return { uploaded: 0, failed: 0, remaining: 0 };

  let uploaded = 0;
  let failed = 0;

  for (const item of queue) {
    const uploadedPaths: string[] = [];
    try {
      const docFiles: DocFile[] = [];
      for (let i = 0; i < item.files.length; i += 1) {
        const meta = item.files[i]!;
        const encrypted = await get<Uint8Array>(queueBlobKey(userId, item.id, meta.id));
        if (!encrypted) throw new Error(`Missing queued file "${meta.originalName}".`);
        const plain = await decryptBytesForUser(userId, encrypted);
        const safeName = sanitizeFilename(meta.originalName);
        const pagePrefix = String(i + 1).padStart(2, '0');
        const shortId = Math.random().toString(36).slice(2, 8);
        const uploadPath = `${item.member_id}/${item.id}/${pagePrefix}_${shortId}_${safeName}`;
        const blob = new Blob([plain], { type: meta.mimeType });
        const { error: upErr } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(uploadPath, blob, {
            contentType: meta.mimeType,
            upsert: false,
          });
        if (upErr) throw upErr;
        uploadedPaths.push(uploadPath);
        docFiles.push({
          path: uploadPath,
          mime_type: meta.mimeType,
          original_name: meta.originalName,
          size_bytes: meta.sizeBytes,
          page_order: i,
          width: meta.width,
          height: meta.height,
        });
      }

      const basePayload = {
        id: item.id,
        member_id: item.member_id,
        doc_type: item.doc_type,
        doc_date: item.doc_date,
        patient_name_raw: item.patient_name_raw,
        doctor_name: item.doctor_name,
        clinic_name: item.clinic_name,
        location: item.location,
        condition_tags: item.condition_tags,
        test_tags: item.test_tags,
        medicine_tags: item.medicine_tags,
        readability: item.readability,
        note: item.note,
        files: docFiles,
      };
      const enrichedPayload = {
        ...basePayload,
        lab_values: item.lab_values,
        follow_up_date: item.follow_up_date,
        ai_summary: item.ai_summary,
        file_hashes: item.file_hashes,
        ...(item.space_id !== undefined ? { space_id: item.space_id } : {}),
        ...(item.shared_with_emails !== undefined
          ? { shared_with_emails: item.shared_with_emails }
          : {}),
        ...(item.visibility !== undefined ? { visibility: item.visibility } : {}),
      };

      let dbRes = await supabase.from('documents').insert(enrichedPayload);
      if (dbRes.error && isMissingColumnError(dbRes.error)) {
        dbRes = await supabase.from('documents').insert(basePayload);
      }
      if (dbRes.error) throw dbRes.error;

      await removeOfflineUpload(userId, item.id);
      uploaded += 1;
    } catch {
      if (uploadedPaths.length > 0) {
        await removeStorageFiles(uploadedPaths).catch(() => {});
      }
      failed += 1;
    }
  }

  const remaining = (await listOfflineUploadQueue(userId)).length;
  return { uploaded, failed, remaining };
}
