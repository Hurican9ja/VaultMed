import { useState, type FormEvent } from 'react';
import { Lock, LockOpen, ShieldCheck, Trash2 } from 'lucide-react';
import { useConfirm } from './ConfirmDialog';
import { useToast } from './ToastProvider';
import {
  clearAppLockPin,
  getAppLockTimeoutMinutes,
  isAppLockEnabled,
  isValidPinFormat,
  isWebCryptoAvailable,
  setAppLockPin,
  setAppLockTimeoutMinutes,
} from '../lib/offlineCrypto';
import { unpinDocumentOffline, type PinnedDocMeta } from '../lib/offlineCache';
import { formatBytes } from '../lib/search';

export function SecurityOfflineCard({
  userId,
  pinnedDocs,
  onPinnedChanged,
  onClearAllOffline,
}: {
  userId: string | null;
  pinnedDocs: PinnedDocMeta[];
  onPinnedChanged: () => void;
  onClearAllOffline: () => void;
}) {
  const confirm = useConfirm();
  const toast = useToast();
  const cryptoOk = isWebCryptoAvailable();

  const [pinEnabled, setPinEnabled] = useState<boolean>(() => isAppLockEnabled());
  const [timeoutMin, setTimeoutMin] = useState<number>(() => getAppLockTimeoutMinutes());
  const [pinDraft, setPinDraft] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const handleSetPin = async (e: FormEvent) => {
    e.preventDefault();
    setPinError(null);
    if (!isValidPinFormat(pinDraft)) {
      setPinError('Choose a 4 to 6 digit number PIN.');
      return;
    }
    if (pinDraft !== pinConfirm) {
      setPinError('Both PIN entries must match.');
      return;
    }
    setSavingPin(true);
    try {
      await setAppLockPin(pinDraft);
      setPinEnabled(true);
      setPinDraft('');
      setPinConfirm('');
      toast({ message: 'App Lock PIN turned on for this device!', tone: 'success' });
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Could not enable App Lock.');
    } finally {
      setSavingPin(false);
    }
  };

  const handleRemovePin = async () => {
    const ok = await confirm({
      title: 'Turn off App Lock PIN?',
      message: 'Anyone holding this unlocked phone or computer will be able to open VaultMed.',
      confirmLabel: 'Turn Off',
      destructive: true,
    });
    if (!ok) return;
    clearAppLockPin();
    setPinEnabled(false);
    toast({ message: 'App Lock PIN turned off.', tone: 'info' });
  };

  const handleRemoveSinglePinned = async (doc: PinnedDocMeta) => {
    await unpinDocumentOffline(doc.docId, userId);
    onPinnedChanged();
    toast({ message: `Removed offline copy of "${doc.title}".`, tone: 'info' });
  };

  return (
    <div className="space-y-4">
      {/* Offline Encryption Protection Status */}
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3 text-xs text-emerald-900 leading-relaxed">
        <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-emerald-700" aria-hidden="true" />
        <div className="space-y-1">
          <div className="font-semibold text-sm">Offline Encryption is Always ON</div>
          <p>
            Every offline report, PDF, and photo saved on this device is locked with{' '}
            <strong>AES-256 encryption</strong> using a private device key that cannot be copied or
            read outside VaultMed. Signing out (or losing access) wipes all offline copies
            automatically.
          </p>
        </div>
      </section>

      {/* Optional App Lock PIN */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              {pinEnabled ? (
                <Lock className="w-4 h-4" aria-hidden="true" />
              ) : (
                <LockOpen className="w-4 h-4" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">App Lock PIN (This Device)</h2>
              <p className="text-xs text-slate-500">
                Extra lock for shared phones or tablets — works offline too.
              </p>
            </div>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
              pinEnabled
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-slate-100 border-slate-200 text-slate-600'
            }`}
          >
            {pinEnabled ? 'PIN On' : 'PIN Off'}
          </span>
        </div>

        {!cryptoOk ? (
          <p className="text-xs text-slate-500">
            This browser does not support Web Crypto for App Lock.
          </p>
        ) : pinEnabled ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">Auto-lock after leaving app</span>
              <select
                value={timeoutMin}
                onChange={(e) => {
                  const val = Number(e.target.value) as 1 | 5 | 15 | 60;
                  setAppLockTimeoutMinutes(val);
                  setTimeoutMin(val);
                  toast({ message: `Auto-lock set to ${val} min.`, tone: 'success' });
                }}
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium"
              >
                <option value={1}>1 minute</option>
                <option value={5}>5 minutes</option>
                <option value={15}>15 minutes</option>
                <option value={60}>1 hour</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => void handleRemovePin()}
              className="min-h-11 px-4 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer"
            >
              Turn Off App Lock PIN
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSetPin(e)} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-700">New PIN (4–6 digits)</span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinDraft}
                  onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="1234"
                  className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm tabular-nums tracking-widest"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-700">Type PIN again</span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinConfirm}
                  onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="1234"
                  className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm tabular-nums tracking-widest"
                />
              </label>
            </div>
            {pinError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                {pinError}
              </div>
            )}
            <button
              type="submit"
              disabled={savingPin || pinDraft.length < 4}
              className="min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              Turn On App Lock PIN
            </button>
          </form>
        )}
      </section>

      {/* Individual Offline-Saved Files Manager */}
      {pinnedDocs.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Encrypted Offline Reports ({pinnedDocs.length})
              </h3>
              <p className="text-xs text-slate-500 tabular-nums">
                {formatBytes(pinnedDocs.reduce((acc, p) => acc + p.totalBytes, 0))} saved on this
                device
              </p>
            </div>
            <button
              type="button"
              onClick={onClearAllOffline}
              className="min-h-10 px-3 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-medium cursor-pointer"
            >
              Clear All
            </button>
          </div>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
            {pinnedDocs.map((doc) => (
              <div
                key={doc.docId}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">{doc.title}</div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {formatBytes(doc.totalBytes)} · AES-256 encrypted
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRemoveSinglePinned(doc)}
                  className="min-w-11 min-h-11 rounded-lg border border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-700 flex items-center justify-center cursor-pointer shrink-0"
                  aria-label={`Remove offline copy of ${doc.title}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
