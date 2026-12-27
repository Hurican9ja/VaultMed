import { del, get, set } from 'idb-keyval';

export const SHARE_INBOX_KEY = 'medvault-share-inbox';

export interface StoredShareFile {
  name: string;
  type: string;
  lastModified: number;
  data: ArrayBuffer;
}

export interface StoredSharePayload {
  title: string;
  text: string;
  files: StoredShareFile[];
  receivedAt: number;
}

export interface ConsumedSharePayload {
  title: string;
  text: string;
  files: File[];
}

export async function consumeSharedPayload(): Promise<ConsumedSharePayload | null> {
  try {
    const payload = await get<StoredSharePayload>(SHARE_INBOX_KEY);
    if (!payload) return null;
    await del(SHARE_INBOX_KEY);
    const files = (payload.files ?? []).map(
      (item) =>
        new File([item.data], item.name || 'shared-file', {
          type: item.type || 'application/octet-stream',
          lastModified: item.lastModified || Date.now(),
        }),
    );
    return {
      title: payload.title ?? '',
      text: payload.text ?? '',
      files,
    };
  } catch {
    return null;
  }
}

export async function saveSharedPayload(payload: StoredSharePayload): Promise<void> {
  await set(SHARE_INBOX_KEY, payload);
}
