import { unpinDocumentOffline } from './offlineCache';
import { removeStorageFiles } from './storage';
import { supabase } from './supabase';
import type { DocumentRecord, MedicineRecord } from './types';

export const TRASH_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isMissingDeletedAtError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code ?? '');
  const msg = String(rec.message ?? '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || msg.includes('deleted_at');
}

export function getTrashDaysLeft(deletedAt: string, now = new Date()): number {
  const deletedMs = Date.parse(deletedAt);
  if (!Number.isFinite(deletedMs)) return TRASH_RETENTION_DAYS;
  const expiresMs = deletedMs + TRASH_RETENTION_DAYS * DAY_MS;
  const remainingMs = expiresMs - now.getTime();
  if (remainingMs <= 0) return 0;
  return Math.min(TRASH_RETENTION_DAYS, Math.ceil(remainingMs / DAY_MS));
}

export async function softDeleteDocument(docId: string): Promise<void> {
  const { error } = await supabase
    .from('documents')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', docId);
  if (error) throw error;
  await unpinDocumentOffline(docId);
}

export async function restoreDocument(docId: string): Promise<void> {
  const { error } = await supabase
    .from('documents')
    .update({ deleted_at: null })
    .eq('id', docId);
  if (error) throw error;
}

export async function permanentlyDeleteDocument(
  doc: Pick<DocumentRecord, 'id' | 'files'>,
): Promise<void> {
  const paths = (doc.files ?? []).map((f) => f.path);
  const { error } = await supabase.from('documents').delete().eq('id', doc.id);
  if (error) throw error;
  await Promise.all([removeStorageFiles(paths), unpinDocumentOffline(doc.id)]);
}

export async function softDeleteMedicine(medId: string): Promise<void> {
  const { error } = await supabase
    .from('medicines')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', medId);
  if (error) throw error;
}

export async function restoreMedicine(medId: string): Promise<void> {
  const { error } = await supabase
    .from('medicines')
    .update({ deleted_at: null })
    .eq('id', medId);
  if (error) throw error;
}

export async function permanentlyDeleteMedicine(
  med: Pick<MedicineRecord, 'id' | 'strip_photo_path'>,
): Promise<void> {
  const { error } = await supabase.from('medicines').delete().eq('id', med.id);
  if (error) throw error;
  if (med.strip_photo_path) {
    await removeStorageFiles([med.strip_photo_path]);
  }
}

export async function fetchAndPurgeExpiredTrash(): Promise<{
  documents: DocumentRecord[];
  medicines: MedicineRecord[];
  supported: boolean;
}> {
  const [docsRes, medsRes] = await Promise.all([
    supabase
      .from('documents')
      .select('*')
      .not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false }),
    supabase
      .from('medicines')
      .select('*')
      .not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false }),
  ]);

  if (docsRes.error && isMissingDeletedAtError(docsRes.error)) {
    return { documents: [], medicines: [], supported: false };
  }
  if (docsRes.error) throw docsRes.error;

  const docs = (docsRes.data ?? []) as DocumentRecord[];
  const meds =
    medsRes.error && !isMissingDeletedAtError(medsRes.error)
      ? []
      : medsRes.error
        ? []
        : ((medsRes.data ?? []) as MedicineRecord[]);

  const now = new Date();
  const activeDocs: DocumentRecord[] = [];
  const activeMeds: MedicineRecord[] = [];
  const purgeTasks: Promise<void>[] = [];

  for (const doc of docs) {
    if (doc.deleted_at && getTrashDaysLeft(doc.deleted_at, now) === 0) {
      purgeTasks.push(permanentlyDeleteDocument(doc).catch(() => {}));
    } else {
      activeDocs.push(doc);
    }
  }

  for (const med of meds) {
    if (med.deleted_at && getTrashDaysLeft(med.deleted_at, now) === 0) {
      purgeTasks.push(permanentlyDeleteMedicine(med).catch(() => {}));
    } else {
      activeMeds.push(med);
    }
  }

  if (purgeTasks.length > 0) {
    await Promise.all(purgeTasks);
  }

  return { documents: activeDocs, medicines: activeMeds, supported: true };
}
