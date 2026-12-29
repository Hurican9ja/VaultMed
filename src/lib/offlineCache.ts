import { del, get, set } from 'idb-keyval';
import {
  decryptBytesForUser,
  decryptJsonForUser,
  deleteUserCryptoKey,
  encryptBytesForUser,
  encryptJsonForUser,
  isEncryptedPayload,
  isWebCryptoAvailable,
} from './offlineCrypto';
import { clearOfflineUploadQueue } from './offlineUploadQueue';
import { getSignedFileUrl } from './storage';
import type { DocFile, DocumentRecord, MedicineRecord, Member, SearchDocumentRow } from './types';

const SNAPSHOT_KEY_PREFIX = 'vaultmed-offline-snapshot-v2:';
const LEGACY_SNAPSHOT_KEY = 'vaultmed-offline-snapshot-v1';
const PINNED_INDEX_PREFIX = 'vaultmed-pinned-index-v2:';
const LEGACY_PINNED_INDEX_KEY = 'vaultmed-pinned-index-v1';
const PINNED_CACHE_PREFIX = 'vaultmed-pinned-docs-v2:';
const LEGACY_PINNED_CACHE_NAME = 'vaultmed-pinned-docs-v1';
const ACTIVE_CACHE_OWNER_KEY = 'vaultmed_offline_owner_v1';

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
  encrypted: boolean;
}

function getActiveOwner(): string | null {
  try {
    return localStorage.getItem(ACTIVE_CACHE_OWNER_KEY);
  } catch {
    return null;
  }
}

export function setOfflineCacheOwner(userId: string | null): void {
  try {
    if (userId) {
      localStorage.setItem(ACTIVE_CACHE_OWNER_KEY, userId);
    } else {
      localStorage.removeItem(ACTIVE_CACHE_OWNER_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function snapshotKey(userId: string): string {
  return `${SNAPSHOT_KEY_PREFIX}${userId}`;
}

function pinnedIndexKey(userId: string): string {
  return `${PINNED_INDEX_PREFIX}${userId}`;
}

function pinnedCacheName(userId: string): string {
  return `${PINNED_CACHE_PREFIX}${userId}`;
}

function cacheKeyForPath(storagePath: string): string {
  return `https://vaultmed.offline.local/${encodeURIComponent(storagePath)}`;
}

/**
 * Cleanly migrates away from any legacy plaintext v1 offline cache so
 * unencrypted medical records never linger on disk.
 */
export async function purgeLegacyPlaintextCache(): Promise<void> {
  await Promise.allSettled([del(LEGACY_SNAPSHOT_KEY), del(LEGACY_PINNED_INDEX_KEY)]);
  if (typeof caches !== 'undefined') {
    await caches.delete(LEGACY_PINNED_CACHE_NAME).catch(() => {});
  }
}

export async function saveOfflineSnapshot(
  userId: string,
  snapshot: OfflineSnapshot,
): Promise<void> {
  if (!userId || !isWebCryptoAvailable()) return;
  try {
    const encrypted = await encryptJsonForUser(userId, snapshot);
    await set(snapshotKey(userId), encrypted);
    setOfflineCacheOwner(userId);
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function loadOfflineSnapshot(userId: string): Promise<OfflineSnapshot | null> {
  if (!userId || !isWebCryptoAvailable()) return null;
  try {
    const raw = await get<string>(snapshotKey(userId));
    if (!raw || typeof raw !== 'string') return null;
    return await decryptJsonForUser<OfflineSnapshot>(userId, raw);
  } catch {
    return null;
  }
}

async function getPinnedIndex(userId: string): Promise<Record<string, PinnedDocMeta>> {
  if (!userId) return {};
  try {
    const raw = await get<string>(pinnedIndexKey(userId));
    if (!raw || typeof raw !== 'string') return {};
    const parsed = await decryptJsonForUser<Record<string, PinnedDocMeta>>(userId, raw);
    return parsed ?? {};
  } catch {
    return {};
  }
}

async function savePinnedIndex(userId: string, index: Record<string, PinnedDocMeta>): Promise<void> {
  if (!userId || !isWebCryptoAvailable()) return;
  const encrypted = await encryptJsonForUser(userId, index);
  await set(pinnedIndexKey(userId), encrypted);
}

export async function listPinnedDocs(userId?: string | null): Promise<PinnedDocMeta[]> {
  const owner = userId ?? getActiveOwner();
  if (!owner) return [];
  const index = await getPinnedIndex(owner);
  return Object.values(index).sort((a, b) => b.pinnedAt.localeCompare(a.pinnedAt));
}

export async function isDocumentPinned(docId: string, userId?: string | null): Promise<boolean> {
  const owner = userId ?? getActiveOwner();
  if (!owner) return false;
  const index = await getPinnedIndex(owner);
  return Boolean(index[docId]);
}

export async function pinDocumentOffline(
  doc: DocumentRecord,
  userId?: string | null,
): Promise<PinnedDocMeta> {
  const owner = userId ?? getActiveOwner();
  if (!owner) {
    throw new Error('Sign in once online before saving offline copies.');
  }
  if (typeof caches === 'undefined') {
    throw new Error('Offline file caching is not supported in this browser.');
  }
  if (!isWebCryptoAvailable()) {
    throw new Error('Secure offline encryption is not supported in this browser.');
  }

  const cache = await caches.open(pinnedCacheName(owner));
  const files: DocFile[] = doc.files ?? [];
  const savedPaths: string[] = [];
  let totalBytes = 0;

  for (const file of files) {
    const signedUrl = await getSignedFileUrl(file.path);
    const res = await fetch(signedUrl);
    if (!res.ok) {
      throw new Error(`Could not save "${file.original_name}" (${res.status}).`);
    }
    const plainBuffer = await res.arrayBuffer();
    const encryptedBytes = await encryptBytesForUser(owner, plainBuffer);
    // Store strictly as unreadable encrypted octet-stream with original MIME in metadata only
    const response = new Response(encryptedBytes, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-VaultMed-Mime': file.mime_type || 'application/octet-stream',
      },
    });
    await cache.put(cacheKeyForPath(file.path), response);
    savedPaths.push(file.path);
    totalBytes += plainBuffer.byteLength;
  }

  const meta: PinnedDocMeta = {
    docId: doc.id,
    title: doc.clinic_name || doc.doctor_name || doc.doc_type,
    filePaths: savedPaths,
    totalBytes,
    pinnedAt: new Date().toISOString(),
    encrypted: true,
  };

  const index = await getPinnedIndex(owner);
  index[doc.id] = meta;
  await savePinnedIndex(owner, index);
  setOfflineCacheOwner(owner);
  return meta;
}

export async function unpinDocumentOffline(
  docId: string,
  userId?: string | null,
): Promise<void> {
  const owner = userId ?? getActiveOwner();
  if (!owner) return;
  const index = await getPinnedIndex(owner);
  const entry = index[docId];
  if (!entry) return;

  if (typeof caches !== 'undefined') {
    const cache = await caches.open(pinnedCacheName(owner));
    await Promise.all(entry.filePaths.map((p) => cache.delete(cacheKeyForPath(p))));
  }

  delete index[docId];
  await savePinnedIndex(owner, index);
}

export async function getOfflineFileBlobUrl(
  storagePath: string,
  userId?: string | null,
): Promise<string | null> {
  const owner = userId ?? getActiveOwner();
  if (!owner || typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(pinnedCacheName(owner));
    const match = await cache.match(cacheKeyForPath(storagePath));
    if (!match) return null;
    const rawBuffer = await match.arrayBuffer();
    const rawBytes = new Uint8Array(rawBuffer);
    if (!isEncryptedPayload(rawBytes)) return null;
    const plainBytes = await decryptBytesForUser(owner, rawBytes);
    const originalMime = match.headers.get('X-VaultMed-Mime') || 'application/octet-stream';
    const blob = new Blob([plainBytes], { type: originalMime });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

/**
 * Permanently wipes encrypted offline records, pinned files, AND the
 * non-extractable decryption key for a user (used on Sign Out, access
 * revocation, user switch, or manual clear).
 */
export async function clearOfflineCache(userId?: string | null): Promise<void> {
  const targets = new Set<string>();
  const activeOwner = getActiveOwner();
  if (userId) targets.add(userId);
  if (activeOwner) targets.add(activeOwner);

  await purgeLegacyPlaintextCache();

  for (const id of targets) {
    await Promise.allSettled([
      del(snapshotKey(id)),
      del(pinnedIndexKey(id)),
      clearOfflineUploadQueue(id),
      deleteUserCryptoKey(id),
    ]);
    if (typeof caches !== 'undefined') {
      await caches.delete(pinnedCacheName(id)).catch(() => {});
    }
  }

  // Also remove any leftover VaultMed pinned caches belonging to other accounts
  if (!userId && typeof caches !== 'undefined') {
    const keys = await caches.keys().catch(() => []);
    await Promise.allSettled(
      keys
        .filter((k) => k.startsWith(PINNED_CACHE_PREFIX))
        .map((k) => caches.delete(k)),
    );
  }

  setOfflineCacheOwner(null);
}
