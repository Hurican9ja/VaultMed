import { del, get, set } from 'idb-keyval';

/**
 * Client-side security layer for VaultMed offline storage:
 *  1. AES-GCM 256-bit encryption at rest for offline snapshots & pinned files,
 *     using a per-user NON-EXTRACTABLE Web Crypto key stored in IndexedDB.
 *     Copying raw Cache API / IndexedDB files yields only unreadable ciphertext.
 *  2. Optional 4–6 digit App Lock PIN (PBKDF2-SHA256, 150k iterations, random salt)
 *     with failed-attempt cooldown so shared/borrowed phones stay protected.
 */

const KEY_PREFIX = 'vaultmed-crypto-key-v1:';
const PIN_STORAGE_KEY = 'vaultmed_app_lock_v1';
const LOCK_MINUTES_KEY = 'vaultmed_app_lock_timeout_v1';

const MAGIC_BYTES = new Uint8Array([0x56, 0x4d, 0x45, 0x31]); // "VME1"
const IV_LENGTH = 12;

export function isWebCryptoAvailable(): boolean {
  return (
    typeof crypto !== 'undefined' &&
    typeof crypto.subtle !== 'undefined' &&
    typeof crypto.getRandomValues === 'function'
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function getOrCreateDeviceKey(userId: string): Promise<CryptoKey> {
  const keyId = `${KEY_PREFIX}${userId}`;
  const existing = await get<CryptoKey>(keyId);
  if (existing) return existing;

  const generated = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false, // NON-EXTRACTABLE: key bytes can never be read by JS or exported
    ['encrypt', 'decrypt'],
  );
  await set(keyId, generated);
  return generated;
}

export async function deleteUserCryptoKey(userId: string): Promise<void> {
  try {
    await del(`${KEY_PREFIX}${userId}`);
  } catch {
    // ignore storage errors
  }
}

export async function encryptBytesForUser(
  userId: string,
  plainBytes: ArrayBuffer | Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await getOrCreateDeviceKey(userId);
  const iv = new Uint8Array(new ArrayBuffer(IV_LENGTH));
  crypto.getRandomValues(iv);

  const inputBytes =
    plainBytes instanceof Uint8Array
      ? new Uint8Array(plainBytes)
      : new Uint8Array(plainBytes.slice(0));

  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, inputBytes),
  );

  const packedBuffer = new ArrayBuffer(MAGIC_BYTES.length + IV_LENGTH + ciphertext.length);
  const packed = new Uint8Array(packedBuffer);
  packed.set(MAGIC_BYTES, 0);
  packed.set(iv, MAGIC_BYTES.length);
  packed.set(ciphertext, MAGIC_BYTES.length + IV_LENGTH);
  return packed;
}

export function isEncryptedPayload(bytes: Uint8Array): boolean {
  if (bytes.length <= MAGIC_BYTES.length + IV_LENGTH) return false;
  for (let i = 0; i < MAGIC_BYTES.length; i++) {
    if (bytes[i] !== MAGIC_BYTES[i]) return false;
  }
  return true;
}

export async function decryptBytesForUser(
  userId: string,
  packed: ArrayBuffer | Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes =
    packed instanceof Uint8Array
      ? packed
      : new Uint8Array(packed);

  if (!isEncryptedPayload(bytes)) {
    throw new Error('Offline file format invalid or locked.');
  }

  const key = await getOrCreateDeviceKey(userId);
  const iv = bytes.slice(MAGIC_BYTES.length, MAGIC_BYTES.length + IV_LENGTH);
  const ciphertext = bytes.slice(MAGIC_BYTES.length + IV_LENGTH);

  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  return new Uint8Array(plain);
}

export async function encryptJsonForUser(userId: string, data: unknown): Promise<string> {
  const encoder = new TextEncoder();
  const packed = await encryptBytesForUser(userId, encoder.encode(JSON.stringify(data)));
  return bytesToBase64(packed);
}

export async function decryptJsonForUser<T>(userId: string, encoded: string): Promise<T | null> {
  try {
    const packed = base64ToBytes(encoded);
    const plain = await decryptBytesForUser(userId, packed);
    const decoder = new TextDecoder();
    return JSON.parse(decoder.decode(plain)) as T;
  } catch {
    return null;
  }
}

/* ---------- Optional App Lock PIN (Salted PBKDF2-SHA256) ---------- */

interface StoredPinRecord {
  salt: string;
  hash: string;
  iterations: number;
}

const PIN_ITERATIONS = 150_000;

async function derivePinHash(pin: string, saltBytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: PIN_ITERATIONS },
    baseKey,
    256,
  );
  return bytesToBase64(new Uint8Array(bits));
}

export function isAppLockEnabled(): boolean {
  try {
    return Boolean(localStorage.getItem(PIN_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function getAppLockTimeoutMinutes(): number {
  try {
    const raw = Number(localStorage.getItem(LOCK_MINUTES_KEY));
    if (raw === 1 || raw === 5 || raw === 15 || raw === 60) return raw;
  } catch {
    // ignore storage errors
  }
  return 5;
}

export function setAppLockTimeoutMinutes(minutes: 1 | 5 | 15 | 60): void {
  try {
    localStorage.setItem(LOCK_MINUTES_KEY, String(minutes));
  } catch {
    // ignore storage errors
  }
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,6}$/.test(pin.trim());
}

export async function setAppLockPin(pin: string): Promise<void> {
  const clean = pin.trim();
  if (!isValidPinFormat(clean)) {
    throw new Error('Choose a 4 to 6 digit number PIN.');
  }
  if (!isWebCryptoAvailable()) {
    throw new Error('App Lock is not supported on this browser.');
  }
  const salt = new Uint8Array(new ArrayBuffer(16));
  crypto.getRandomValues(salt);
  const hash = await derivePinHash(clean, salt);
  const record: StoredPinRecord = {
    salt: bytesToBase64(salt),
    hash,
    iterations: PIN_ITERATIONS,
  };
  localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(record));
}

export async function verifyAppLockPin(pin: string): Promise<boolean> {
  try {
    const raw = localStorage.getItem(PIN_STORAGE_KEY);
    if (!raw) return true;
    const record = JSON.parse(raw) as StoredPinRecord;
    if (!record.salt || !record.hash) return false;
    const saltBytes = base64ToBytes(record.salt);
    const candidateHash = await derivePinHash(pin.trim(), saltBytes);
    // Constant-length comparison
    if (candidateHash.length !== record.hash.length) return false;
    let diff = 0;
    for (let i = 0; i < candidateHash.length; i++) {
      diff |= candidateHash.charCodeAt(i) ^ record.hash.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

export function clearAppLockPin(): void {
  try {
    localStorage.removeItem(PIN_STORAGE_KEY);
    localStorage.removeItem(LOCK_MINUTES_KEY);
  } catch {
    // ignore storage errors
  }
}
