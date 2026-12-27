import { del, get, set } from 'idb-keyval';
import { getSignedFileUrl } from './storage';
import type { DocFile, DocumentRecord, MedicineRecord, Member, SearchDocumentRow } from './types';

const SNAPSHOT_KEY = 'vaultmed-offline-snapshot-v1';
const PINNED_INDEX_KEY = 'vaultmed-pinned-index-v1';
const PINNED_CACHE_NAME = 'vaultmed-pinned-docs-v1';

export interface OfflineSnapshot {
  members: Member[];
  medicines: MedicineRecord[];
  documents: SearchDocumentRow[];
  updatedAt: string;
}

export interface PinnedDocMeta {
  docId: string;
  title: string;
  filePaths: string[];
  totalBytes: number;
  pinnedAt: string;
}

export async function saveOfflineSnapshot(snapshot: OfflineSnapshot): Promise<void> {
  try {
    await set(SNAPSHOT_KEY, snapshot);
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function loadOfflineSnapshot(): Promise<OfflineSnapshot | null> {
  try {
    return (await get<OfflineSnapshot>(SNAPSHOT_KEY)) ?? null;
  } catch {
    return null;
  }
}

async function getPinnedIndex(): Promise<Record<string, PinnedDocMeta>> {
  try {
    return (await get<Record<string, PinnedDocMeta>>(PINNED_INDEX_KEY)) ?? {};
  } catch {
    return {};
  }
}

export async function listPinnedDocs(): Promise<PinnedDocMeta[]> {
  const index = await getPinnedIndex();
  return Object.values(index).sort((a, b) => b.pinnedAt.localeCompare(a.pinnedAt));
}

export async function isDocumentPinned(docId: string): Promise<boolean> {
  const index = await getPinnedIndex();
  return Boolean(index[docId]);
}

function cacheKeyForPath(storagePath: string): string {
  return `https://vaultmed.offline.local/${encodeURIComponent(storagePath)}`;
}

export async function pinDocumentOffline(doc: DocumentRecord): Promise<PinnedDocMeta> {
  if (typeof caches === 'undefined') {
    throw new Error('Offline file caching is not supported in this browser.');
  }

  const cache = await caches.open(PINNED_CACHE_NAME);
  const files: DocFile[] = doc.files ?? [];
  const savedPaths: string[] = [];
  let totalBytes = 0;

  for (const file of files) {
    const signedUrl = await getSignedFileUrl(file.path);
    const res = await fetch(signedUrl);
    if (!res.ok) {
      throw new Error(`Could not cache "${file.original_name}" (${res.status}).`);
    }
    const blob = await res.blob();
    const response = new Response(blob, {
      headers: { 'Content-Type': file.mime_type || blob.type || 'application/octet-stream' },
    });
    await cache.put(cacheKeyForPath(file.path), response);
    savedPaths.push(file.path);
    totalBytes += blob.size;
  }

  const meta: PinnedDocMeta = {
    docId: doc.id,
    title: doc.clinic_name || doc.doctor_name || doc.doc_type,
    filePaths: savedPaths,
    totalBytes,
    pinnedAt: new Date().toISOString(),
  };

  const index = await getPinnedIndex();
  index[doc.id] = meta;
  await set(PINNED_INDEX_KEY, index);
  return meta;
}

export async function unpinDocumentOffline(docId: string): Promise<void> {
  const index = await getPinnedIndex();
  const entry = index[docId];
  if (!entry) return;

  if (typeof caches !== 'undefined') {
    const cache = await caches.open(PINNED_CACHE_NAME);
    await Promise.all(entry.filePaths.map((p) => cache.delete(cacheKeyForPath(p))));
  }

  delete index[docId];
  await set(PINNED_INDEX_KEY, index);
}

export async function getOfflineFileBlobUrl(storagePath: string): Promise<string | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(PINNED_CACHE_NAME);
    const match = await cache.match(cacheKeyForPath(storagePath));
    if (!match) return null;
    const blob = await match.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function clearOfflineCache(): Promise<void> {
  await Promise.all([del(SNAPSHOT_KEY), del(PINNED_INDEX_KEY)]);
  if (typeof caches !== 'undefined') {
    await caches.delete(PINNED_CACHE_NAME);
  }
}
