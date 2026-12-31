import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  FileText,
  Loader2,
  Pill,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/ToastProvider';
import { useVaultCache } from '../context/VaultCacheContext';
import { useAuth } from '../context/AuthContext';
import { DOC_TYPE_LABEL, MEDICINE_FORM_LABEL } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { useAppBack } from '../lib/useAppBack';
import { formatDocDate } from '../lib/search';
import {
  fetchAndPurgeExpiredTrash,
  getTrashDaysLeft,
  permanentlyDeleteDocument,
  permanentlyDeleteMedicine,
  restoreDocument,
  restoreMedicine,
} from '../lib/trash';
import type { DocumentRecord, MedicineRecord } from '../lib/types';

export function TrashPage() {
  const confirm = useConfirm();
  const toast = useToast();
  const { isAdmin } = useAuth();
  const goBack = useAppBack('/settings');
  const { members, refreshMedicines, refreshTrashCount, invalidateDocuments } = useVaultCache();

  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [meds, setMeds] = useState<MedicineRecord[]>([]);
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const memberNameById = new Map(members.map((m) => [m.id, m.full_name]));

  const loadTrash = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAndPurgeExpiredTrash();
      setSupported(res.supported);
      setDocs(res.documents);
      setMeds(res.medicines);
      await refreshTrashCount();
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not load deleted items.'));
    } finally {
      setLoading(false);
    }
  }, [refreshTrashCount]);

  useEffect(() => {
    void loadTrash();
  }, [loadTrash]);

  const handleRestoreDoc = async (doc: DocumentRecord) => {
    setBusyKey(`doc-restore-${doc.id}`);
    setError(null);
    try {
      await restoreDocument(doc.id);
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
      invalidateDocuments();
      toast({ message: 'Report restored!', tone: 'success' });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not restore report.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteDocForever = async (doc: DocumentRecord) => {
    const ok = await confirm({
      title: 'Delete this report forever?',
      message: 'This will permanently remove the report and its attached files. You cannot undo this.',
      confirmLabel: 'Delete Forever',
      destructive: true,
    });
    if (!ok) return;

    setBusyKey(`doc-del-${doc.id}`);
    setError(null);
    try {
      await permanentlyDeleteDocument(doc);
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
      await refreshTrashCount();
      toast({ message: 'Report deleted forever.', tone: 'info' });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not delete report.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestoreMed = async (med: MedicineRecord) => {
    setBusyKey(`med-restore-${med.id}`);
    setError(null);
    try {
      await restoreMedicine(med.id);
      setMeds((prev) => prev.filter((m) => m.id !== med.id));
      await Promise.allSettled([refreshMedicines(), refreshTrashCount()]);
      toast({ message: `${med.brand_name} restored!`, tone: 'success' });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not restore medicine.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteMedForever = async (med: MedicineRecord) => {
    const ok = await confirm({
      title: `Delete ${med.brand_name} forever?`,
      message: 'This medicine and its photo will be permanently removed. You cannot undo this.',
      confirmLabel: 'Delete Forever',
      destructive: true,
    });
    if (!ok) return;

    setBusyKey(`med-del-${med.id}`);
    setError(null);
    try {
      await permanentlyDeleteMedicine(med);
      setMeds((prev) => prev.filter((m) => m.id !== med.id));
      await refreshTrashCount();
      toast({ message: `${med.brand_name} deleted forever.`, tone: 'info' });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not delete medicine.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleEmptyTrash = async () => {
    const total = docs.length + meds.length;
    if (total === 0) return;
    const ok = await confirm({
      title: `Empty all ${total} deleted ${total === 1 ? 'item' : 'items'}?`,
      message: 'Everything in Recently Deleted will be permanently removed right now. You cannot undo this.',
      confirmLabel: 'Empty Trash',
      destructive: true,
    });
    if (!ok) return;

    setBusyKey('empty-all');
    setError(null);
    try {
      await Promise.all([
        ...docs.map((d) => permanentlyDeleteDocument(d)),
        ...meds.map((m) => permanentlyDeleteMedicine(m)),
      ]);
      setDocs([]);
      setMeds([]);
      await refreshTrashCount();
      toast({ message: 'Recently Deleted is now empty.', tone: 'info' });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not empty all items.'));
      await loadTrash();
    } finally {
      setBusyKey(null);
    }
  };

  const totalCount = docs.length + meds.length;

  return (
    <div className="space-y-5">
      <header className="rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] p-5 shadow-[var(--vm-card-shadow)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={goBack}
            className="w-11 h-11 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-subtle)] flex items-center justify-center text-[var(--vm-text-secondary)] hover:bg-[var(--vm-subtle-hover)] cursor-pointer shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--vm-text)] leading-tight">
              Recently Deleted
            </h1>
            <p className="text-xs sm:text-sm text-[var(--vm-text-muted)] mt-0.5 tabular-nums">
              {totalCount > 0
                ? `${totalCount} ${totalCount === 1 ? 'item' : 'items'} · safe to restore for 30 days`
                : 'Deleted reports and medicines stay safe here for 30 days.'}
            </p>
          </div>
        </div>

        {supported && totalCount > 0 && (
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={() => void handleEmptyTrash()}
            className="min-h-11 px-4 rounded-xl border border-[var(--vm-rose-border)] bg-[var(--vm-rose-bg)] hover:bg-[var(--vm-rose-bg-strong)] text-[var(--vm-rose-fg)] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {busyKey === 'empty-all' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            )}
            Empty Trash
          </button>
        )}
      </header>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
        </div>
      ) : !supported ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 space-y-2 text-sm text-amber-900">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>30-Day Recently Deleted is not turned on yet</span>
          </div>
          <p className="text-xs leading-relaxed">
            {isAdmin
              ? 'Turn this on once in Supabase to recover deleted reports and medicines for 30 days.'
              : 'Ask the family admin if you want 30-day deleted item recovery turned on.'}
          </p>
          {isAdmin && (
            <details className="text-xs pt-1">
              <summary className="cursor-pointer font-semibold">Admin setup info</summary>
              <p className="mt-1.5 leading-relaxed">
                Run{' '}
                <code className="px-1.5 py-0.5 rounded bg-white/80">
                  supabase/migrations/0004_admin_and_trash.sql
                </code>{' '}
                in your Supabase SQL Editor.
              </p>
            </details>
          )}
        </div>
      ) : totalCount === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-2">
          <Trash2 className="w-10 h-10 text-slate-400 mx-auto" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900">Nothing deleted</h2>
          <p className="text-xs text-slate-500">
            When you delete a report or medicine, it will stay safe here for 30 days.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {docs.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                Deleted Reports ({docs.length})
              </h2>
              <div className="space-y-2.5">
                {docs.map((doc) => {
                  const daysLeft = doc.deleted_at ? getTrashDaysLeft(doc.deleted_at) : 30;
                  const title =
                    doc.clinic_name ||
                    doc.doctor_name ||
                    doc.test_tags[0] ||
                    DOC_TYPE_LABEL[doc.doc_type];

                  return (
                    <article
                      key={doc.id}
                      className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-slate-900 text-sm truncate">{title}</div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {DOC_TYPE_LABEL[doc.doc_type]} ·{' '}
                          {memberNameById.get(doc.member_id) ?? 'Family'} ·{' '}
                          {formatDocDate(doc.doc_date)}
                        </div>
                        <div className="text-xs font-medium text-amber-800 tabular-nums">
                          {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left before permanent deletion
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleRestoreDoc(doc)}
                          className="min-h-11 px-3.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {busyKey === `doc-restore-${doc.id}` ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          Restore
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleDeleteDocForever(doc)}
                          className="min-h-11 px-3.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {busyKey === `doc-del-${doc.id}` ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          Delete Forever
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {meds.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <Pill className="w-3.5 h-3.5" aria-hidden="true" />
                Deleted Medicines ({meds.length})
              </h2>
              <div className="space-y-2.5">
                {meds.map((med) => {
                  const daysLeft = med.deleted_at ? getTrashDaysLeft(med.deleted_at) : 30;
                  return (
                    <article
                      key={med.id}
                      className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-slate-900 text-sm truncate">
                          {med.brand_name}
                          {med.strength ? (
                            <span className="font-normal text-slate-500"> · {med.strength}</span>
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-500">
                          {memberNameById.get(med.member_id) ?? 'Family'} ·{' '}
                          {MEDICINE_FORM_LABEL[med.form] ?? med.form}
                        </div>
                        <div className="text-xs font-medium text-amber-800 tabular-nums">
                          {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left before permanent deletion
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleRestoreMed(med)}
                          className="min-h-11 px-3.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {busyKey === `med-restore-${med.id}` ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          Restore
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleDeleteMedForever(med)}
                          className="min-h-11 px-3.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {busyKey === `med-del-${med.id}` ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          Delete Forever
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
