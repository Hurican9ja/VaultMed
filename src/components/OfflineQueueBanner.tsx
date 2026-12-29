import { useCallback, useEffect, useState } from 'react';
import { CloudUpload, Loader2, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import {
  clearOfflineUploadQueue,
  flushOfflineUploadQueue,
  listOfflineUploadQueue,
  OFFLINE_QUEUE_CHANGE_EVENT,
  type QueuedUploadRecord,
} from '../lib/offlineUploadQueue';
import { useToast } from './ToastProvider';

/**
 * Displays any reports encrypted & queued locally while offline, and
 * automatically uploads them when internet connectivity returns.
 */
export function OfflineQueueBanner() {
  const { user } = useAuth();
  const { isOffline, invalidateDocuments } = useVaultCache();
  const toast = useToast();
  const userId = user?.id ?? null;

  const [items, setItems] = useState<QueuedUploadRecord[]>([]);
  const [syncing, setSyncing] = useState(false);

  const reload = useCallback(async () => {
    if (!userId) {
      setItems([]);
      return;
    }
    const list = await listOfflineUploadQueue(userId);
    setItems(list);
  }, [userId]);

  const handleSync = useCallback(
    async (silent = false) => {
      if (!userId || syncing || isOffline) return;
      setSyncing(true);
      try {
        const res = await flushOfflineUploadQueue(userId);
        await reload();
        if (res.uploaded > 0) {
          invalidateDocuments();
          toast({
            message: `Uploaded ${res.uploaded} queued ${res.uploaded === 1 ? 'report' : 'reports'}!`,
            tone: 'success',
          });
        } else if (!silent && res.failed > 0) {
          toast({
            message: 'Could not upload queued report right now. Will retry when connected.',
            tone: 'error',
          });
        }
      } finally {
        setSyncing(false);
      }
    },
    [userId, syncing, isOffline, reload, invalidateDocuments, toast],
  );

  useEffect(() => {
    void reload();
    const onChange = () => void reload();
    window.addEventListener(OFFLINE_QUEUE_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(OFFLINE_QUEUE_CHANGE_EVENT, onChange);
  }, [reload]);

  // Auto-flush when internet comes back
  useEffect(() => {
    if (!isOffline && items.length > 0 && !syncing) {
      void handleSync(true);
    }
  }, [isOffline, items.length, syncing, handleSync]);

  if (items.length === 0) return null;

  return (
    <div className="print:hidden bg-teal-50 border-b border-teal-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-teal-900">
      <div className="flex items-center gap-2 font-medium min-w-0">
        {syncing ? (
          <Loader2 className="w-4 h-4 animate-spin text-teal-700 shrink-0" aria-hidden="true" />
        ) : (
          <CloudUpload className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
        )}
        <span>
          {syncing
            ? `Uploading ${items.length} queued ${items.length === 1 ? 'report' : 'reports'}…`
            : `${items.length} ${items.length === 1 ? 'report' : 'reports'} saved encrypted on this device — waiting for internet to upload.`}
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {!isOffline && !syncing && (
          <button
            type="button"
            onClick={() => void handleSync(false)}
            className="min-h-10 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
          >
            Upload Now
          </button>
        )}
        {!syncing && userId && (
          <button
            type="button"
            onClick={() => {
              void clearOfflineUploadQueue(userId).then(reload);
            }}
            className="min-w-10 min-h-10 rounded-lg border border-teal-200 bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 flex items-center justify-center cursor-pointer"
            aria-label="Discard queued offline reports"
            title="Discard queued reports"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
