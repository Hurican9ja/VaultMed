import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Clock,
  ExternalLink,
  FileText,
  Moon,
  Pin,
  PinOff,
  Plus,
  Share2,
  Stethoscope,
  Sun,
  Sunset,
  WifiOff,
  X,
} from 'lucide-react';
import { LabTrendCard } from '../components/LabTrendCard';
import { LazyReportImage } from '../components/LazyReportImage';
import { ShareModal } from '../components/ShareModal';
import { useToast } from '../components/ToastProvider';
import { LabFlagIcon, SheetModal } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { DOC_TYPE_SHORT, FOOD_NOTE_LABEL, MEDICINE_FORM_LABEL } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { getDocTitle, groupDocsIntoVisits } from '../lib/hubData';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
import { pinDocumentOffline, unpinDocumentOffline } from '../lib/offlineCache';
import { getHomePins, PIN_CHANGE_EVENT, togglePinnedDoc } from '../lib/pins';
import { extractLabTrends } from '../lib/queryEngine';
import { formatDocDate } from '../lib/search';
import { getSignedFileUrl } from '../lib/storage';
import type { SearchDocumentRow } from '../lib/types';

type BinderTab = 'visits' | 'labs' | 'prescription' | 'scan' | 'bill' | 'meds' | 'doctor';

const BINDER_TABS: ReadonlyArray<{ id: BinderTab; label: string }> = [
  { id: 'visits', label: 'Visits' },
  { id: 'labs', label: 'Labs' },
  { id: 'prescription', label: 'Rx' },
  { id: 'scan', label: 'Scans' },
  { id: 'bill', label: 'Bills' },
  { id: 'meds', label: 'Meds' },
  { id: 'doctor', label: 'Show Doctor' },
];

const PAGE_LIMIT = 30;

export function BinderHubPage() {
  const toast = useToast();
  const { user } = useAuth();
  const {
    members,
    medicines,
    recentDocs,
    pinnedDocIds,
    isOffline,
    refreshPinnedIds,
  } = useVaultCache();

  const [homePins, setHomePins] = useState(() => getHomePins(user?.id));
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<BinderTab>('visits');
  const [limit, setLimit] = useState(PAGE_LIMIT);
  const [previewDoc, setPreviewDoc] = useState<SearchDocumentRow | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [shareDocs, setShareDocs] = useState<SearchDocumentRow[]>([]);
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    const sync = () => setHomePins(getHomePins(user?.id));
    sync();
    window.addEventListener(PIN_CHANGE_EVENT, sync);
    return () => window.removeEventListener(PIN_CHANGE_EVENT, sync);
  }, [user?.id]);

  // Load real signed preview URL only for the single selected doc
  useEffect(() => {
    const first = previewDoc?.files?.[0];
    if (!first?.path || isOffline) {
      setPreviewUrl(null);
      return;
    }
    let active = true;
    void getSignedFileUrl(first.path)
      .then((url) => {
        if (active) setPreviewUrl(url);
      })
      .catch(() => {
        if (active) setPreviewUrl(null);
      });
    return () => {
      active = false;
    };
  }, [previewDoc?.id, previewDoc?.files, isOffline]);

  const activeDocs = useMemo(() => recentDocs.filter((d) => !d.deleted_at), [recentDocs]);
  const memberNameById = useMemo(
    () => new Map(members.map((m) => [m.id, m.full_name])),
    [members],
  );
  const hospitalPinIds = useMemo(
    () => new Set<string>([...homePins.docIds, ...Array.from(pinnedDocIds)]),
    [homePins.docIds, pinnedDocIds],
  );

  const selectedMember = selectedMemberId
    ? members.find((m) => m.id === selectedMemberId) ?? null
    : null;

  const binderDocs = useMemo(
    () => (selectedMember ? activeDocs.filter((d) => d.member_id === selectedMember.id) : []),
    [selectedMember, activeDocs],
  );

  const binderMeds = useMemo(
    () =>
      selectedMember
        ? medicines.filter((m) => m.member_id === selectedMember.id && m.active)
        : [],
    [selectedMember, medicines],
  );

  const visits = useMemo(() => groupDocsIntoVisits(binderDocs), [binderDocs]);
  const labDocs = useMemo(() => binderDocs.filter((d) => d.doc_type === 'lab'), [binderDocs]);
  const rxDocs = useMemo(() => binderDocs.filter((d) => d.doc_type === 'prescription'), [binderDocs]);
  const scanDocs = useMemo(() => binderDocs.filter((d) => d.doc_type === 'scan'), [binderDocs]);
  const billDocs = useMemo(() => binderDocs.filter((d) => d.doc_type === 'bill'), [binderDocs]);
  const labTrends = useMemo(() => extractLabTrends(labDocs), [labDocs]);

  const handleTogglePin = async (doc: SearchDocumentRow) => {
    const pinnedNow = hospitalPinIds.has(doc.id);
    if (pinnedNow) {
      if (homePins.docIds.includes(doc.id)) {
        setHomePins(togglePinnedDoc(user?.id, doc.id).pins);
      }
      if (pinnedDocIds.has(doc.id)) {
        await unpinDocumentOffline(doc.id, user?.id).catch(() => {});
        void refreshPinnedIds();
      }
      toast({ message: 'Removed from Hospital Pins.', tone: 'info' });
      return;
    }
    if (!homePins.docIds.includes(doc.id)) {
      setHomePins(togglePinnedDoc(user?.id, doc.id).pins);
    }
    if (!isOffline && (doc.files?.length ?? 0) > 0 && !pinnedDocIds.has(doc.id)) {
      try {
        await pinDocumentOffline(doc, user?.id);
        void refreshPinnedIds();
        toast({ message: 'Pinned & saved offline!', tone: 'success' });
        return;
      } catch (err) {
        toast({ message: toFriendlyErrorMessage(err, 'Could not save offline copy.'), tone: 'error' });
        return;
      }
    }
    toast({ message: 'Pinned for hospital visits.', tone: 'success' });
  };

  const renderDocList = (list: SearchDocumentRow[]) => {
    if (list.length === 0) {
      return (
        <div className="rounded-2xl border border-dashed border-[var(--vm-border-strong)] bg-[var(--vm-surface)] p-8 text-center text-xs text-[var(--vm-text-muted)]">
          No reports in this divider tab yet.
        </div>
      );
    }
    const shown = list.slice(0, limit);
    return (
      <div className="space-y-2.5">
        {shown.map((doc) => {
          const isSelected = previewDoc?.id === doc.id;
          const firstImage = doc.files?.find((f) => f.mime_type?.startsWith('image/'));
          const isPinned = hospitalPinIds.has(doc.id);
          return (
            <button
              key={doc.id}
              type="button"
              onClick={() => setPreviewDoc(doc)}
              className={`w-full text-left rounded-2xl border p-3.5 flex items-center gap-3 cursor-pointer transition-colors ${
                isSelected
                  ? 'border-[var(--vm-accent)] bg-[var(--vm-accent-soft)]'
                  : 'border-[var(--vm-border)] bg-[var(--vm-surface)] hover:border-[var(--vm-accent-border)]'
              }`}
            >
              {firstImage ? (
                <LazyReportImage
                  path={firstImage.path}
                  className="w-12 h-12 rounded-xl overflow-hidden border border-[var(--vm-border)] shrink-0 bg-[var(--vm-subtle)]"
                  fallback={
                    <div className="w-full h-full flex items-center justify-center text-[var(--vm-text-muted)]">
                      <FileText className="w-5 h-5" />
                    </div>
                  }
                />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-[var(--vm-subtle)] border border-[var(--vm-border)] flex items-center justify-center text-[var(--vm-accent-text)] shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[var(--vm-text)] truncate">
                    {getDocTitle(doc)}
                  </span>
                  {isPinned && <Pin className="w-3.5 h-3.5 text-[var(--vm-emerald-fg)] shrink-0" />}
                </div>
                <div className="text-xs text-[var(--vm-text-muted)] tabular-nums truncate mt-0.5">
                  {DOC_TYPE_SHORT[doc.doc_type]} · {formatDocDate(doc.doc_date)}
                  {doc.doctor_name && doc.clinic_name ? ` · ${doc.doctor_name}` : ''}
                </div>
              </div>
              {pinnedDocIds.has(doc.id) && (
                <WifiOff className="w-4 h-4 text-[var(--vm-emerald-fg)] shrink-0" aria-label="Offline" />
              )}
            </button>
          );
        })}
        {list.length > limit && (
          <div className="text-center pt-1">
            <button
              type="button"
              onClick={() => setLimit((n) => n + PAGE_LIMIT)}
              className="min-h-10 px-4 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] text-xs font-semibold text-[var(--vm-text-secondary)] cursor-pointer"
            >
              Show older ({list.length - limit} more)
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderPreviewContent = (doc: SearchDocumentRow) => {
    const firstFile = doc.files?.[0];
    const isPdf = firstFile?.mime_type === 'application/pdf';
    const isPinned = hospitalPinIds.has(doc.id);
    return (
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="text-xs font-semibold text-[var(--vm-accent-fg)]">
              {DOC_TYPE_SHORT[doc.doc_type]} · {formatDocDate(doc.doc_date)}
            </span>
            <h3 className="text-base font-bold text-[var(--vm-text)] leading-snug mt-0.5">
              {getDocTitle(doc)}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setPreviewDoc(null)}
            aria-label="Close preview"
            className="w-9 h-9 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-center text-[var(--vm-text-muted)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Inline Live File Preview */}
        {previewUrl && firstFile ? (
          isPdf ? (
            <iframe
              src={previewUrl}
              title={getDocTitle(doc)}
              className="w-full h-64 rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-subtle)]"
            />
          ) : (
            <img
              src={previewUrl}
              alt={getDocTitle(doc)}
              className="w-full max-h-72 object-contain rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-subtle)]"
            />
          )
        ) : (
          <div className="rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-subtle)] p-6 text-center text-xs text-[var(--vm-text-muted)]">
            {isOffline ? 'Open report to view offline encrypted copy.' : 'No preview file attached.'}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Link
            to={`/documents/${doc.id}`}
            className="min-h-10 px-3 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open Full
          </Link>
          <button
            type="button"
            onClick={() => {
              setShareDocs([doc]);
              setShareOpen(true);
            }}
            className="min-h-10 px-3 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] text-[var(--vm-text)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" /> Share
          </button>
          <button
            type="button"
            onClick={() => void handleTogglePin(doc)}
            className={`col-span-2 min-h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              isPinned
                ? 'border-[var(--vm-emerald-border)] bg-[var(--vm-emerald-bg)] text-[var(--vm-emerald-fg)]'
                : 'border-[var(--vm-border)] bg-[var(--vm-surface)] text-[var(--vm-text-secondary)]'
            }`}
          >
            {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
            {isPinned ? 'Pinned (Offline Ready)' : 'Pin for Hospital'}
          </button>
        </div>

        {doc.ai_summary && (
          <p className="text-xs text-[var(--vm-text-secondary)] leading-relaxed">{doc.ai_summary}</p>
        )}

        {(doc.lab_values?.length ?? 0) > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--vm-text-muted)]">
              Lab Values
            </div>
            {doc.lab_values!.slice(0, 6).map((lv, i) => (
              <div
                key={`${lv.test}-${i}`}
                className="flex items-center justify-between text-xs rounded-xl bg-[var(--vm-subtle)] px-3 py-2 tabular-nums"
              >
                <span className="font-medium text-[var(--vm-text)]">{lv.test}</span>
                <span className="font-bold text-[var(--vm-text)] inline-flex items-center gap-1">
                  {lv.value} {lv.unit ?? ''}
                  <LabFlagIcon flag={lv.flag} />
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  // VIEW 1: BINDER SHELF
  if (!selectedMember) {
    return (
      <div className="space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[var(--vm-text)]">Medical Binders</h1>
            <p className="text-xs sm:text-sm text-[var(--vm-text-muted)]">
              Pick a family binder to browse visits, labs, prescriptions, and medicines.
            </p>
          </div>
          <Link
            to="/members"
            className="min-h-11 px-4 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Add Binder
          </Link>
        </header>

        {members.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[var(--vm-border-strong)] bg-[var(--vm-surface)] p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-[var(--vm-text)]">No family binders yet</p>
            <p className="text-xs text-[var(--vm-text-muted)]">Add your first family member to start.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {members.map((m) => {
              const mDocs = activeDocs.filter((d) => d.member_id === m.id);
              const mMeds = medicines.filter((med) => med.member_id === m.id && med.active);
              const vCount = groupDocsIntoVisits(mDocs).length;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedMemberId(m.id);
                    setActiveTab('visits');
                    setLimit(PAGE_LIMIT);
                    setPreviewDoc(null);
                  }}
                  className="text-left group cursor-pointer"
                >
                  {/* Physical binder tab edge */}
                  <div className="h-3 w-24 ml-4 rounded-t-xl border border-b-0 border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)]" />
                  <div className="rounded-3xl rounded-tl-lg border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-5 space-y-4 group-hover:border-[var(--vm-accent)] transition-colors">
                    <div className="flex items-center gap-3.5">
                      <span
                        className={`w-12 h-12 rounded-2xl border text-base font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(
                          m.id,
                        )}`}
                      >
                        {getMemberInitials(m.full_name)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-base font-bold text-[var(--vm-text)] truncate">
                          {m.full_name}
                        </div>
                        <div className="text-xs text-[var(--vm-text-muted)] tabular-nums">
                          {vCount} {vCount === 1 ? 'visit' : 'visits'} · {mDocs.length} files · {mMeds.length} meds
                        </div>
                      </div>
                    </div>
                    {(m.conditions?.length ?? 0) > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {m.conditions.slice(0, 3).map((c) => (
                          <span
                            key={c}
                            className="px-2.5 py-0.5 rounded-lg bg-[var(--vm-subtle)] text-xs font-medium text-[var(--vm-text-secondary)]"
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // VIEW 2: INSIDE A BINDER (Flat divider tabs + Live PC Preview Pane!)
  return (
    <div className="space-y-4">
      <header className="rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] overflow-hidden">
        <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setSelectedMemberId(null);
                setPreviewDoc(null);
              }}
              aria-label="Back to binders"
              className="w-10 h-10 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-subtle)] flex items-center justify-center text-[var(--vm-text-secondary)] cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <span
              className={`w-11 h-11 rounded-2xl border text-sm font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(
                selectedMember.id,
              )}`}
            >
              {getMemberInitials(selectedMember.full_name)}
            </span>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-[var(--vm-text)] truncate">
                {selectedMember.full_name}&apos;s Binder
              </h1>
              <p className="text-xs text-[var(--vm-text-muted)] tabular-nums">
                {visits.length} visits · {binderDocs.length} files · {binderMeds.length} active meds
              </p>
            </div>
          </div>

          <Link
            to={`/upload?member=${selectedMember.id}`}
            className="min-h-10 px-3.5 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Add to Binder
          </Link>
        </div>

        {/* Physical-Style Flat Divider Tabs */}
        <div className="flex items-center gap-1 px-3 sm:px-5 border-t border-[var(--vm-border)] overflow-x-auto no-scrollbar bg-[var(--vm-subtle)]">
          {BINDER_TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setLimit(PAGE_LIMIT);
                }}
                className={`shrink-0 min-h-11 px-3.5 text-xs sm:text-sm font-semibold border-b-2 cursor-pointer transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[var(--vm-accent)] text-[var(--vm-accent-fg)] bg-[var(--vm-surface)]'
                    : 'border-transparent text-[var(--vm-text-muted)] hover:text-[var(--vm-text)]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </header>

      <div
        className={`grid grid-cols-1 ${
          previewDoc ? 'xl:grid-cols-[1fr_360px]' : ''
        } gap-4 items-start`}
      >
        <div className="space-y-4">
          {activeTab === 'visits' && (
            <div className="space-y-3">
              {visits.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--vm-border-strong)] bg-[var(--vm-surface)] p-8 text-center text-xs text-[var(--vm-text-muted)]">
                  No visits recorded yet.
                </div>
              ) : (
                visits.slice(0, limit).map((visit) => (
                  <section
                    key={visit.key}
                    className="rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2 pb-2 border-b border-[var(--vm-border)]">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--vm-accent-fg)] inline-flex items-center gap-1 tabular-nums">
                          <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                          {visit.dateLabel}
                        </div>
                        <h2 className="text-sm sm:text-base font-bold text-[var(--vm-text)] truncate">
                          {visit.headline}
                        </h2>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--vm-subtle)] text-xs font-semibold text-[var(--vm-text-secondary)] tabular-nums shrink-0">
                        {visit.docs.length} {visit.docs.length === 1 ? 'file' : 'files'}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {visit.docs.map((doc) => (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          className={`w-full text-left rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            previewDoc?.id === doc.id
                              ? 'border-[var(--vm-accent)] bg-[var(--vm-accent-soft)]'
                              : 'border-[var(--vm-border)] hover:bg-[var(--vm-subtle)]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded-lg bg-[var(--vm-subtle)] text-xs font-semibold text-[var(--vm-text-secondary)] shrink-0">
                              {DOC_TYPE_SHORT[doc.doc_type]}
                            </span>
                            <span className="text-xs sm:text-sm font-medium text-[var(--vm-text)] truncate">
                              {doc.ai_summary || doc.test_tags[0] || getDocTitle(doc)}
                            </span>
                          </div>
                          {hospitalPinIds.has(doc.id) && (
                            <Pin className="w-3.5 h-3.5 text-[var(--vm-emerald-fg)] shrink-0" />
                          )}
                        </button>
                      ))}
                    </div>
                  </section>
                ))
              )}
            </div>
          )}

          {activeTab === 'labs' && (
            <div className="space-y-4">
              {labTrends.length > 0 && <LabTrendCard trends={labTrends} />}
              {renderDocList(labDocs)}
            </div>
          )}

          {activeTab === 'prescription' && renderDocList(rxDocs)}
          {activeTab === 'scan' && renderDocList(scanDocs)}
          {activeTab === 'bill' && renderDocList(billDocs)}

          {activeTab === 'meds' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  ['morning', 'Morning', Sun],
                  ['afternoon', 'Afternoon', Sunset],
                  ['night', 'Night', Moon],
                  ['none', 'Timing not set', Clock],
                ] as const
              ).map(([slot, label, SlotIcon]) => {
                const list = binderMeds.filter((m) =>
                  slot === 'none' ? m.timing.length === 0 : m.timing.includes(slot),
                );
                if (list.length === 0) return null;
                return (
                  <section
                    key={slot}
                    className="rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] p-4 space-y-2.5"
                  >
                    <h2 className="text-sm font-bold text-[var(--vm-text)] inline-flex items-center gap-2">
                      <SlotIcon className="w-4 h-4 text-[var(--vm-accent-text)]" />
                      {label} ({list.length})
                    </h2>
                    <ul className="space-y-2">
                      {list.map((med) => (
                        <li key={med.id} className="text-xs rounded-xl bg-[var(--vm-subtle)] p-2.5">
                          <div className="font-semibold text-[var(--vm-text)]">
                            {med.brand_name} {med.strength ?? ''}
                          </div>
                          <div className="text-[var(--vm-text-muted)]">
                            {MEDICINE_FORM_LABEL[med.form]}
                            {med.food_note !== 'none' ? ` · ${FOOD_NOTE_LABEL[med.food_note]}` : ''}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
              {binderMeds.length === 0 && (
                <div className="sm:col-span-2 rounded-2xl border border-dashed border-[var(--vm-border-strong)] bg-[var(--vm-surface)] p-8 text-center text-xs text-[var(--vm-text-muted)]">
                  No active medicines recorded for {selectedMember.full_name}.
                </div>
              )}
            </div>
          )}

          {activeTab === 'doctor' && (
            <section className="rounded-3xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[var(--vm-text)] inline-flex items-center gap-2">
                    <Stethoscope className="w-5 h-5 text-[var(--vm-accent-text)]" />
                    Doctor Summary
                  </h2>
                  <p className="text-xs text-[var(--vm-text-secondary)]">
                    Clean high-contrast sheet ready for clinic visits.
                  </p>
                </div>
                <Link
                  to={`/members/${selectedMember.id}/visit`}
                  className="min-h-10 px-4 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  Open Fullscreen
                </Link>
              </div>
              {selectedMember.notes && (
                <div className="rounded-2xl bg-[var(--vm-surface)] border border-[var(--vm-amber-border)] p-3 text-sm text-[var(--vm-text)]">
                  {selectedMember.notes}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-2xl bg-[var(--vm-surface)] border border-[var(--vm-border)] p-3">
                  <div className="text-xs text-[var(--vm-text-muted)]">Active Meds</div>
                  <div className="text-xl font-bold text-[var(--vm-text)] tabular-nums">
                    {binderMeds.length}
                  </div>
                </div>
                <div className="rounded-2xl bg-[var(--vm-surface)] border border-[var(--vm-border)] p-3">
                  <div className="text-xs text-[var(--vm-text-muted)]">Hospital Pins</div>
                  <div className="text-xl font-bold text-[var(--vm-text)] tabular-nums">
                    {binderDocs.filter((d) => hospitalPinIds.has(d.id)).length}
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>

        {/* Desktop Right Live Preview Pane */}
        {previewDoc && (
          <aside className="hidden xl:block rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-4 sticky top-4 max-h-[calc(100vh-3rem)] overflow-y-auto">
            {renderPreviewContent(previewDoc)}
          </aside>
        )}
      </div>

      {/* Phone/Tablet Slide-Up Preview Sheet */}
      <SheetModal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        ariaLabel="Report preview"
        variant="sheet"
        className="xl:hidden max-h-[85vh] overflow-y-auto"
      >
        {previewDoc && renderPreviewContent(previewDoc)}
      </SheetModal>

      <ShareModal
        open={shareOpen}
        docs={shareDocs}
        memberNameById={memberNameById}
        onClose={() => setShareOpen(false)}
      />
    </div>
  );
}
