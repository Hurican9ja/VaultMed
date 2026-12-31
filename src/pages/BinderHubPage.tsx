import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Calendar,
  CalendarClock,
  CalendarPlus,
  Check,
  CheckSquare,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Moon,
  Pill,
  Pin,
  PinOff,
  Plus,
  Share2,
  Stethoscope,
  Sun,
  Sunset,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { AskAiResultCard } from '../components/AskAiResultCard';
import { LabTrendCard } from '../components/LabTrendCard';
import { LazyReportImage } from '../components/LazyReportImage';
import { ShareModal } from '../components/ShareModal';
import { useToast } from '../components/ToastProvider';
import { VaultSearchBar } from '../components/VaultSearchBar';
import { LabFlagIcon, SheetModal } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { useVaultSearch } from '../hooks/useVaultSearch';
import { downloadFollowUpIcs } from '../lib/calendar';
import { DOC_TYPE_SHORT, FOOD_NOTE_LABEL, MEDICINE_FORM_LABEL } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { getDocTitle, groupDocsIntoVisits } from '../lib/hubData';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
import { pinDocumentOffline, unpinDocumentOffline } from '../lib/offlineCache';
import { getHomePins, PIN_CHANGE_EVENT, togglePinnedDoc } from '../lib/pins';
import {
  FADE_SLIDE_UP,
  PREVIEW_SLIDE_IN,
  SPRING_SNAPPY,
  SPRING_TAB,
  STAGGER_ITEM,
  STAGGER_LIST,
} from '../lib/motion';
import { extractLabTrends } from '../lib/queryEngine';
import { formatDocDate } from '../lib/search';
import { downloadFilesToDevice } from '../lib/share';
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

function daysUntil(isoDate: string): string {
  const today = new Date();
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  const diff = Math.round((target - start) / 86_400_000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return `In ${diff} days`;
}

export function BinderHubPage() {
  const toast = useToast();
  const { user, isAdmin } = useAuth();
  const {
    members,
    medicines,
    recentDocs,
    pinnedDocIds,
    isOffline,
    docsVersion,
    pendingRequestCount,
    refreshPinnedIds,
  } = useVaultCache();

  const [homePins, setHomePins] = useState(() => getHomePins(user?.id));
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<BinderTab>('visits');
  const [limit, setLimit] = useState(PAGE_LIMIT);
  const [previewDoc, setPreviewDoc] = useState<SearchDocumentRow | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Bulk select & share
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const [shareDocs, setShareDocs] = useState<SearchDocumentRow[]>([]);
  const [shareOpen, setShareOpen] = useState(false);

  const activeDocs = useMemo(() => recentDocs.filter((d) => !d.deleted_at), [recentDocs]);

  const search = useVaultSearch({
    baseDocs: activeDocs,
    members,
    medicines,
    isOffline,
    docsVersion,
    scopedMemberId: selectedMemberId,
  });

  useEffect(() => {
    const sync = () => setHomePins(getHomePins(user?.id));
    sync();
    window.addEventListener(PIN_CHANGE_EVENT, sync);
    return () => window.removeEventListener(PIN_CHANGE_EVENT, sync);
  }, [user?.id]);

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

  const memberNameById = useMemo(
    () => new Map(members.map((m) => [m.id, m.full_name])),
    [members],
  );
  const hospitalPinIds = useMemo(
    () => new Set<string>([...homePins.docIds, ...Array.from(pinnedDocIds)]),
    [homePins.docIds, pinnedDocIds],
  );
  const hospitalPinnedDocs = useMemo(
    () => activeDocs.filter((d) => hospitalPinIds.has(d.id)),
    [activeDocs, hospitalPinIds],
  );

  const selectedMember = selectedMemberId
    ? members.find((m) => m.id === selectedMemberId) ?? null
    : null;

  const nextVisitDoc = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const in30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const pool = selectedMember
      ? activeDocs.filter((d) => d.member_id === selectedMember.id)
      : activeDocs;
    return (
      pool
        .filter(
          (d) =>
            Boolean(d.follow_up_date) &&
            d.follow_up_date! >= today &&
            d.follow_up_date! <= in30Days,
        )
        .sort((a, b) => (a.follow_up_date ?? '').localeCompare(b.follow_up_date ?? ''))[0] ?? null
    );
  }, [activeDocs, selectedMember]);

  const binderDocs = useMemo(() => {
    if (search.hasFilters) return search.results;
    return selectedMember ? activeDocs.filter((d) => d.member_id === selectedMember.id) : [];
  }, [search.hasFilters, search.results, selectedMember, activeDocs]);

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

  const selectedDocs = useMemo(
    () => search.results.filter((d) => selectedIds.includes(d.id)),
    [search.results, selectedIds],
  );

  const toggleSelect = (docId: string) => {
    setSelectedIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId],
    );
  };

  const handleBulkDownload = async () => {
    if (selectedDocs.length === 0) return;
    setBulkDownloading(true);
    try {
      const res = await downloadFilesToDevice(selectedDocs, memberNameById);
      toast({
        message: res.zipped
          ? `Downloaded ${res.count} files as ZIP.`
          : `Downloaded ${res.count} ${res.count === 1 ? 'file' : 'files'}.`,
        tone: 'success',
      });
    } catch (err) {
      toast({ message: toFriendlyErrorMessage(err, 'Could not download files.'), tone: 'error' });
    } finally {
      setBulkDownloading(false);
    }
  };

  const handleAddCalendar = (doc: SearchDocumentRow) => {
    if (!doc.follow_up_date) return;
    downloadFollowUpIcs({
      title: `Follow-up: ${doc.member_name}${doc.doctor_name ? ` — ${doc.doctor_name}` : ''}`,
      date: doc.follow_up_date,
      location: doc.clinic_name || doc.location || undefined,
      description:
        doc.note || doc.ai_summary || `VaultMed follow-up reminder for ${doc.member_name}.`,
      uid: `vaultmed-followup-${doc.id}@vaultmed.app`,
    });
    toast({ message: 'Calendar reminder downloaded.', tone: 'success' });
  };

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

  const handleDocRowClick = (doc: SearchDocumentRow) => {
    if (selectMode) {
      toggleSelect(doc.id);
      return;
    }
    setPreviewDoc(doc);
  };

  const renderMatchingMeds = () => {
    if (search.matchedMeds.length === 0) return null;
    return (
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--vm-text)] inline-flex items-center gap-1.5">
            <Pill className="w-4 h-4 text-[var(--vm-accent-text)]" aria-hidden="true" />
            Matching Medicines ({search.matchedMeds.length})
          </h2>
          <Link to="/medicines" className="text-xs font-semibold text-[var(--vm-accent-text)] hover:underline">
            Open Meds
          </Link>
        </div>
        <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
          {search.matchedMeds.slice(0, 8).map((med) => (
            <Link
              key={med.id}
              to="/medicines"
              className="shrink-0 min-w-[190px] rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] p-3.5 hover:border-[var(--vm-accent-border)] transition-colors"
            >
              <div className="text-xs font-semibold text-[var(--vm-text)] truncate">{med.brand_name}</div>
              <div className="text-xs text-[var(--vm-text-muted)] truncate mt-0.5">
                {memberNameById.get(med.member_id) ?? 'Family'} · {MEDICINE_FORM_LABEL[med.form] ?? med.form}
              </div>
            </Link>
          ))}
        </div>
      </section>
    );
  };

  const renderDocList = (list: SearchDocumentRow[], showMember = false) => {
    if (list.length === 0) {
      return (
        <div className="rounded-2xl border border-dashed border-[var(--vm-border-strong)] bg-[var(--vm-surface)] p-8 text-center text-xs text-[var(--vm-text-muted)]">
          No reports match this view yet.
        </div>
      );
    }
    const shown = list.slice(0, limit);
    return (
      <div className="space-y-2.5">
        {shown.map((doc) => {
          const isSelected = previewDoc?.id === doc.id;
          const isChecked = selectedIds.includes(doc.id);
          const firstImage = doc.files?.find((f) => f.mime_type?.startsWith('image/'));
          const isPinned = hospitalPinIds.has(doc.id);
          return (
            <button
              key={doc.id}
              type="button"
              onClick={() => handleDocRowClick(doc)}
              className={`w-full text-left rounded-2xl border p-3.5 flex items-center gap-3 cursor-pointer transition-colors ${
                isChecked || isSelected
                  ? 'border-[var(--vm-accent)] bg-[var(--vm-accent-soft)]'
                  : 'border-[var(--vm-border)] bg-[var(--vm-surface)] hover:border-[var(--vm-accent-border)]'
              }`}
            >
              {selectMode && (
                <span
                  className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${
                    isChecked
                      ? 'bg-[var(--vm-accent)] border-[var(--vm-accent)] text-[var(--vm-on-accent)]'
                      : 'border-[var(--vm-border-strong)] bg-[var(--vm-surface)]'
                  }`}
                >
                  {isChecked && <Check className="w-3.5 h-3.5" />}
                </span>
              )}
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
                  {showMember ? `${doc.member_name} · ` : ''}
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

  const renderBulkBar = () => (
    <AnimatePresence initial={false}>
      {selectMode && (
        <motion.div
          key="binder-bulk-bar"
          initial={{ opacity: 0, y: 28, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.98 }}
          transition={SPRING_SNAPPY}
          className="fixed bottom-20 md:bottom-6 inset-x-4 md:left-72 md:right-8 z-30 rounded-2xl border border-[var(--vm-border-strong)] bg-[var(--vm-surface)] shadow-lg px-4 py-3 flex flex-wrap items-center justify-between gap-2"
        >
        <span className="text-xs sm:text-sm font-semibold text-[var(--vm-text)] tabular-nums">
          {selectedIds.length} selected
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={selectedDocs.length === 0}
            onClick={() => {
              setShareDocs(selectedDocs);
              setShareOpen(true);
            }}
            className="min-h-10 px-3 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Share2 className="w-3.5 h-3.5" /> Share
          </button>
          <button
            type="button"
            disabled={selectedDocs.length === 0 || bulkDownloading}
            onClick={() => void handleBulkDownload()}
            className="min-h-10 px-3 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-subtle)] text-[var(--vm-text)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {bulkDownloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            Download
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectMode(false);
              setSelectedIds([]);
            }}
            className="min-h-10 px-3 rounded-xl text-xs font-semibold text-[var(--vm-text-muted)] hover:text-[var(--vm-text)] cursor-pointer"
          >
            Cancel
          </button>
        </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (!selectedMember) {
    return (
      <div className={`space-y-5 ${selectMode ? 'pb-24 md:pb-16' : ''}`}>
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[var(--vm-text)]">Medical Binders</h1>
            <p className="text-xs sm:text-sm text-[var(--vm-text-muted)]">
              Search all records, ask AI, or pick a family binder to browse visits &amp; labs.
            </p>
          </div>
          <Link
            to="/members"
            className="min-h-11 px-4 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Add Binder
          </Link>
        </header>

        {isAdmin && pendingRequestCount > 0 && (
          <Link
            to="/settings?section=family"
            className="flex items-center justify-between gap-2.5 rounded-2xl border border-teal-300 bg-teal-50 px-4 py-3 text-xs sm:text-sm text-teal-900 hover:bg-teal-100 transition-colors"
          >
            <span className="inline-flex items-center gap-2 font-semibold min-w-0">
              <Users className="w-4 h-4 shrink-0 text-teal-700" aria-hidden="true" />
              <span className="truncate">
                {pendingRequestCount} family {pendingRequestCount === 1 ? 'member' : 'members'} waiting for access
              </span>
            </span>
            <span className="shrink-0 font-semibold text-teal-700 whitespace-nowrap">Review →</span>
          </Link>
        )}

        <VaultSearchBar
          members={members}
          filters={search.filters}
          showAdvanced={search.showAdvanced}
          activeFilterCount={search.activeFilterCount}
          aiReady={search.aiReady}
          isOffline={isOffline}
          askingAi={search.askingAi}
          usedOffline={search.usedOffline}
          loading={search.loading}
          error={search.error}
          onChange={(patch) => search.setFilters((prev) => ({ ...prev, ...patch }))}
          onReset={search.resetFilters}
          onToggleAdvanced={() => search.setShowAdvanced((s) => !s)}
          onAskAi={() => void search.handleAskAi()}
        />

        <AskAiResultCard
          asking={search.askingAi}
          answer={search.aiAnswer}
          error={search.aiError}
          onClose={search.clearAi}
        />

        {search.hasFilters ? (
          <div
            className={`grid grid-cols-1 ${
              previewDoc ? 'xl:grid-cols-[1fr_360px]' : ''
            } gap-4 items-start`}
          >
            <div className="space-y-4">
              {renderMatchingMeds()}
              {search.trends.length > 0 && <LabTrendCard trends={search.trends} />}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--vm-text)]">
                  Matching Reports ({search.results.length})
                </h2>
                <div className="flex items-center gap-2">
                  {search.results.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectMode((s) => !s);
                        setSelectedIds([]);
                      }}
                      className="min-h-9 px-3 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] text-xs font-semibold text-[var(--vm-text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      {selectMode ? 'Cancel' : 'Select'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={search.resetFilters}
                    className="min-h-9 px-3 rounded-xl border border-[var(--vm-border)] text-xs font-medium text-[var(--vm-text-muted)] cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
              {search.loading ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[var(--vm-text-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin" /> Searching binders…
                </div>
              ) : (
                renderDocList(search.results, true)
              )}
            </div>

            {previewDoc && (
              <aside className="hidden xl:block rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-4 sticky top-4 max-h-[calc(100vh-3rem)] overflow-y-auto">
                {renderPreviewContent(previewDoc)}
              </aside>
            )}
          </div>
        ) : (
          <>
            {nextVisitDoc && nextVisitDoc.follow_up_date && (
              <section className="rounded-3xl border border-[var(--vm-amber-border)] bg-[var(--vm-amber-bg)] p-4 flex flex-wrap items-center justify-between gap-3">
                <Link to={`/documents/${nextVisitDoc.id}`} className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-xs font-semibold text-[var(--vm-amber-fg)] inline-flex items-center gap-1">
                    <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                    Upcoming Visit · {daysUntil(nextVisitDoc.follow_up_date)} ({formatDocDate(nextVisitDoc.follow_up_date)})
                  </div>
                  <div className="text-sm font-bold text-[var(--vm-text)] truncate">
                    {nextVisitDoc.member_name}
                    {nextVisitDoc.doctor_name ? ` — ${nextVisitDoc.doctor_name}` : ''}
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => handleAddCalendar(nextVisitDoc)}
                  className="min-h-10 px-3.5 rounded-xl border border-[var(--vm-amber-border)] bg-[var(--vm-surface)] text-xs font-semibold text-[var(--vm-text)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <CalendarPlus className="w-4 h-4 text-[var(--vm-amber-fg)]" aria-hidden="true" />
                  Add to Calendar
                </button>
              </section>
            )}

            {hospitalPinnedDocs.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--vm-text)]">
                  <Pin className="w-4 h-4 text-[var(--vm-accent-text)]" aria-hidden="true" />
                  <span>Pinned for Hospital</span>
                </div>
                <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1">
                  {hospitalPinnedDocs.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => setPreviewDoc(doc)}
                      className="shrink-0 w-60 text-left rounded-2xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-3.5 space-y-1.5 cursor-pointer hover:border-[var(--vm-accent)] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded-lg bg-[var(--vm-surface)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold">
                          {DOC_TYPE_SHORT[doc.doc_type]}
                        </span>
                        {pinnedDocIds.has(doc.id) && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--vm-emerald-fg)]">
                            <WifiOff className="w-3.5 h-3.5" aria-hidden="true" /> Offline
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-semibold text-[var(--vm-text)] truncate">
                        {getDocTitle(doc)}
                      </div>
                      <div className="text-xs text-[var(--vm-text-secondary)] truncate tabular-nums">
                        {doc.member_name} · {formatDocDate(doc.doc_date)}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {members.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-[var(--vm-border-strong)] bg-[var(--vm-surface)] p-8 text-center space-y-2">
                <p className="text-sm font-semibold text-[var(--vm-text)]">No family binders yet</p>
                <p className="text-xs text-[var(--vm-text-muted)]">Add your first family member to start.</p>
              </div>
            ) : (
              <motion.div
                variants={STAGGER_LIST}
                initial="hidden"
                animate="show"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
              >
                {members.map((m) => {
                  const mDocs = activeDocs.filter((d) => d.member_id === m.id);
                  const mMeds = medicines.filter((med) => med.member_id === m.id && med.active);
                  const vCount = groupDocsIntoVisits(mDocs).length;
                  return (
                    <motion.button
                      key={m.id}
                      type="button"
                      variants={STAGGER_ITEM}
                      whileHover={{ y: -3 }}
                      whileTap={{ scale: 0.98 }}
                      transition={SPRING_SNAPPY}
                      onClick={() => {
                        setSelectedMemberId(m.id);
                        setActiveTab('visits');
                        setLimit(PAGE_LIMIT);
                        setPreviewDoc(null);
                        setSelectMode(false);
                        setSelectedIds([]);
                        search.resetFilters();
                      }}
                      className="text-left group cursor-pointer"
                    >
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
                    </motion.button>
                  );
                })}
              </motion.div>
            )}
          </>
        )}

        <SheetModal
          open={Boolean(previewDoc)}
          onClose={() => setPreviewDoc(null)}
          ariaLabel="Report preview"
          variant="sheet"
          className="xl:hidden max-h-[85vh] overflow-y-auto"
        >
          {previewDoc && renderPreviewContent(previewDoc)}
        </SheetModal>

        {renderBulkBar()}

        <ShareModal
          open={shareOpen}
          docs={shareDocs}
          memberNameById={memberNameById}
          onClose={() => setShareOpen(false)}
        />
      </div>
    );
  }

  return (
    <div className={`space-y-4 ${selectMode ? 'pb-24 md:pb-16' : ''}`}>
      <header className="rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] overflow-hidden">
        <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setSelectedMemberId(null);
                setPreviewDoc(null);
                setSelectMode(false);
                setSelectedIds([]);
                search.resetFilters();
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

          <div className="flex items-center gap-2">
            {binderDocs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectMode((s) => !s);
                  setSelectedIds([]);
                }}
                className={`min-h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  selectMode
                    ? 'border-[var(--vm-accent)] bg-[var(--vm-accent-soft)] text-[var(--vm-accent-fg)]'
                    : 'border-[var(--vm-border)] bg-[var(--vm-surface)] text-[var(--vm-text-secondary)]'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>{selectMode ? 'Cancel' : 'Select'}</span>
              </button>
            )}
            <Link
              to={`/upload?member=${selectedMember.id}`}
              className="min-h-10 px-3.5 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Add to Binder
            </Link>
          </div>
        </div>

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
                className={`relative shrink-0 min-h-11 px-3.5 text-xs sm:text-sm font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  active
                    ? 'text-[var(--vm-accent-fg)] bg-[var(--vm-surface)]'
                    : 'text-[var(--vm-text-muted)] hover:text-[var(--vm-text)]'
                }`}
              >
                {t.label}
                {active && (
                  <motion.span
                    layoutId="binder-divider-underline"
                    transition={SPRING_TAB}
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--vm-accent)]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </header>

      <VaultSearchBar
        members={members}
        filters={search.filters}
        showAdvanced={search.showAdvanced}
        activeFilterCount={search.activeFilterCount}
        placeholder={`Search or ask AI in ${selectedMember.full_name}'s binder…`}
        aiReady={search.aiReady}
        isOffline={isOffline}
        askingAi={search.askingAi}
        usedOffline={search.usedOffline}
        loading={search.loading}
        error={search.error}
        onChange={(patch) => search.setFilters((prev) => ({ ...prev, ...patch }))}
        onReset={search.resetFilters}
        onToggleAdvanced={() => search.setShowAdvanced((s) => !s)}
        onAskAi={() => void search.handleAskAi()}
      />

      <AskAiResultCard
        asking={search.askingAi}
        answer={search.aiAnswer}
        error={search.aiError}
        onClose={search.clearAi}
      />

      <div
        className={`grid grid-cols-1 ${
          previewDoc ? 'xl:grid-cols-[1fr_360px]' : ''
        } gap-4 items-start`}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeTab}-${search.hasFilters ? 'f' : 'a'}`}
            initial={FADE_SLIDE_UP.initial}
            animate={FADE_SLIDE_UP.animate}
            exit={FADE_SLIDE_UP.exit}
            transition={FADE_SLIDE_UP.transition}
            className="space-y-4"
          >
          {search.hasFilters && renderMatchingMeds()}
          {search.hasFilters && search.trends.length > 0 && activeTab !== 'labs' && (
            <LabTrendCard trends={search.trends} />
          )}

          {activeTab === 'visits' && (
            <div className="space-y-3">
              {!search.hasFilters && nextVisitDoc && nextVisitDoc.follow_up_date && (
                <section className="rounded-2xl border border-[var(--vm-amber-border)] bg-[var(--vm-amber-bg)] p-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[var(--vm-amber-fg)] inline-flex items-center gap-1.5">
                    <CalendarClock className="w-4 h-4" />
                    Next follow-up: {formatDocDate(nextVisitDoc.follow_up_date)} ({daysUntil(nextVisitDoc.follow_up_date)})
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddCalendar(nextVisitDoc)}
                    className="min-h-9 px-3 rounded-xl border border-[var(--vm-amber-border)] bg-[var(--vm-surface)] text-xs font-semibold text-[var(--vm-text)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CalendarPlus className="w-3.5 h-3.5 text-[var(--vm-amber-fg)]" /> Add to Calendar
                  </button>
                </section>
              )}
              {visits.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--vm-border-strong)] bg-[var(--vm-surface)] p-8 text-center text-xs text-[var(--vm-text-muted)]">
                  {search.hasFilters ? 'No visits match your search or filter.' : 'No visits recorded yet.'}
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
                      {visit.docs.map((doc) => {
                        const isChecked = selectedIds.includes(doc.id);
                        return (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() => handleDocRowClick(doc)}
                            className={`w-full text-left rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                              isChecked || previewDoc?.id === doc.id
                                ? 'border-[var(--vm-accent)] bg-[var(--vm-accent-soft)]'
                                : 'border-[var(--vm-border)] hover:bg-[var(--vm-subtle)]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {selectMode && (
                                <span
                                  className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                    isChecked
                                      ? 'bg-[var(--vm-accent)] border-[var(--vm-accent)] text-[var(--vm-on-accent)]'
                                      : 'border-[var(--vm-border-strong)] bg-[var(--vm-surface)]'
                                  }`}
                                >
                                  {isChecked && <Check className="w-3 h-3" />}
                                </span>
                              )}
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
                        );
                      })}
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
          </motion.div>
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {previewDoc && (
            <motion.aside
              key={`preview-${previewDoc.id}`}
              initial={PREVIEW_SLIDE_IN.initial}
              animate={PREVIEW_SLIDE_IN.animate}
              exit={PREVIEW_SLIDE_IN.exit}
              transition={PREVIEW_SLIDE_IN.transition}
              className="hidden xl:block rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-4 sticky top-4 max-h-[calc(100vh-3rem)] overflow-y-auto"
            >
              {renderPreviewContent(previewDoc)}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      <SheetModal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        ariaLabel="Report preview"
        variant="sheet"
        className="xl:hidden max-h-[85vh] overflow-y-auto"
      >
        {previewDoc && renderPreviewContent(previewDoc)}
      </SheetModal>

      {renderBulkBar()}

      <ShareModal
        open={shareOpen}
        docs={shareDocs}
        memberNameById={memberNameById}
        onClose={() => setShareOpen(false)}
      />
    </div>
  );
}
