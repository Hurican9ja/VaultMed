import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarClock,
  CalendarPlus,
  CheckSquare,
  Download,
  FileText,
  Loader2,
  Pill,
  Pin,
  Plus,
  PlusCircle,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { DocumentCard } from '../components/DocumentCard';
import { FilterBar } from '../components/FilterBar';
import { LabTrendCard } from '../components/LabTrendCard';
import { ShareModal } from '../components/ShareModal';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import {
  AI_SETTINGS_CHANGE_EVENT,
  getAiSettings,
  isAiExtractorConfigured,
} from '../lib/aiSettings';
import { downloadFollowUpIcs } from '../lib/calendar';
import { DOC_TYPE_SHORT, MEDICINE_FORM_LABEL } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
import { pinDocumentOffline, unpinDocumentOffline } from '../lib/offlineCache';
import { getHomePins, PIN_CHANGE_EVENT, togglePinnedDoc } from '../lib/pins';
import {
  FADE_SLIDE_UP,
  PANEL_EXPAND,
  SPRING_SNAPPY,
  SPRING_TAB,
  STAGGER_ITEM,
  STAGGER_LIST,
} from '../lib/motion';
import {
  extractLabTrends,
  runUnifiedSearch,
  type ParsedNaturalQuery,
} from '../lib/queryEngine';
import { formatDocDate, groupDocumentsByMonth } from '../lib/search';
import { downloadFilesToDevice } from '../lib/share';
import { askVaultAi, type VaultQaAnswer } from '../lib/vaultQa';
import type { DocType, MedicineRecord, SearchDocumentRow, SearchFilters } from '../lib/types';

const EMPTY_FILTERS: SearchFilters = {
  query: '',
  memberId: null,
  docType: null,
  condition: null,
  testTag: null,
  dateFrom: null,
  dateTo: null,
};

const QUICK_CATEGORY_PILLS: ReadonlyArray<{ value: DocType | null; label: string }> = [
  { value: null, label: 'All' },
  { value: 'lab', label: 'Labs' },
  { value: 'prescription', label: 'Rx' },
  { value: 'scan', label: 'Scans' },
  { value: 'discharge', label: 'Discharge' },
  { value: 'bill', label: 'Bills' },
];

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getFirstName(fullName: unknown): string {
  if (typeof fullName === 'string' && fullName.trim()) {
    return fullName.trim().split(/\s+/)[0]!;
  }
  return '';
}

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

function monthDayBadge(isoDate: string): { month: string; day: string } {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1));
  return {
    month: dt.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase(),
    day: String(dt.getUTCDate()),
  };
}

export function VaultHomePage() {
  const toast = useToast();
  const { user, isAdmin } = useAuth();
  const {
    members,
    medicines: cachedMedicines,
    recentDocs,
    pinnedDocIds,
    isOffline,
    docsVersion,
    pendingRequestCount,
    refreshPinnedIds,
  } = useVaultCache();

  const [homePins, setHomePins] = useState(() => getHomePins(user?.id));

  useEffect(() => {
    const sync = () => setHomePins(getHomePins(user?.id));
    sync();
    window.addEventListener(PIN_CHANGE_EVENT, sync);
    return () => window.removeEventListener(PIN_CHANGE_EVENT, sync);
  }, [user?.id]);

  // Multi-select & Share state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [shareDocs, setShareDocs] = useState<SearchDocumentRow[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [bulkDownloading, setBulkDownloading] = useState(false);

  const [filters, setFilters] = useState<SearchFilters>(EMPTY_FILTERS);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [results, setResults] = useState<SearchDocumentRow[]>(recentDocs);
  const [matchedMeds, setMatchedMeds] = useState<MedicineRecord[]>([]);
  const [parsedQuery, setParsedQuery] = useState<ParsedNaturalQuery | null>(null);
  const [usedOffline, setUsedOffline] = useState(false);
  const [loading, setLoading] = useState(recentDocs.length === 0);
  const [error, setError] = useState<string | null>(null);

  // Grounded Ask VaultMed AI
  const [askingAi, setAskingAi] = useState(false);
  const [aiAnswer, setAiAnswer] = useState<VaultQaAnswer | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiReady, setAiReady] = useState<boolean>(() => isAiExtractorConfigured(getAiSettings()));

  useEffect(() => {
    const sync = () => setAiReady(isAiExtractorConfigured(getAiSettings()));
    window.addEventListener(AI_SETTINGS_CHANGE_EVENT, sync);
    return () => window.removeEventListener(AI_SETTINGS_CHANGE_EVENT, sync);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(filters.query);
    }, 180);
    return () => clearTimeout(timer);
  }, [filters.query]);

  useEffect(() => {
    setAiAnswer(null);
    setAiError(null);
  }, [debouncedQuery]);

  const hasActiveSearchOrFilter = Boolean(
    debouncedQuery.trim() ||
      filters.memberId ||
      filters.docType ||
      filters.condition ||
      filters.testTag ||
      filters.dateFrom ||
      filters.dateTo,
  );

  useEffect(() => {
    setError(null);
    if (!hasActiveSearchOrFilter) {
      setResults(recentDocs);
      setMatchedMeds([]);
      setParsedQuery(null);
      setUsedOffline(isOffline);
      setLoading(false);
      return;
    }

    let cancelled = false;
    if (results.length === 0) setLoading(true);

    runUnifiedSearch(
      { ...filters, query: debouncedQuery },
      members,
      recentDocs,
      cachedMedicines,
      isOffline,
    )
      .then((res) => {
        if (cancelled) return;
        setResults(res.documents);
        setMatchedMeds(res.medicines);
        setParsedQuery(res.parsed);
        setUsedOffline(res.usedOfflineFallback);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(toFriendlyErrorMessage(err, 'Could not search right now. Please try again.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    hasActiveSearchOrFilter,
    debouncedQuery,
    filters.memberId,
    filters.docType,
    filters.condition,
    filters.testTag,
    filters.dateFrom,
    filters.dateTo,
    members,
    cachedMedicines,
    isOffline,
    docsVersion,
    recentDocs,
  ]);

  const trends = useMemo(() => extractLabTrends(results), [results]);
  const monthGroups = useMemo(() => groupDocumentsByMonth(results), [results]);
  const memberNameById = useMemo(
    () => new Map(members.map((m) => [m.id, m.full_name])),
    [members],
  );

  // Unified hospital pins: any report pinned on Home OR saved offline
  const hospitalPinnedDocs = useMemo(() => {
    const ids = new Set<string>([...homePins.docIds, ...Array.from(pinnedDocIds)]);
    return recentDocs.filter((d) => !d.deleted_at && ids.has(d.id));
  }, [homePins.docIds, pinnedDocIds, recentDocs]);

  const orderedMembers = useMemo(() => {
    return [...members].sort((a, b) => {
      const aPin = homePins.memberIds.includes(a.id) ? 0 : 1;
      const bPin = homePins.memberIds.includes(b.id) ? 0 : 1;
      if (aPin !== bPin) return aPin - bPin;
      return a.full_name.localeCompare(b.full_name);
    });
  }, [members, homePins.memberIds]);

  const handleTogglePinForHospital = async (doc: SearchDocumentRow) => {
    const isCurrentlyPinned = homePins.docIds.includes(doc.id) || pinnedDocIds.has(doc.id);
    if (isCurrentlyPinned) {
      if (homePins.docIds.includes(doc.id)) {
        const res = togglePinnedDoc(user?.id, doc.id);
        setHomePins(res.pins);
      }
      if (pinnedDocIds.has(doc.id)) {
        await unpinDocumentOffline(doc.id, user?.id).catch(() => {});
        void refreshPinnedIds();
      }
      toast({ message: 'Removed from Hospital Pins.', tone: 'info' });
      return;
    }

    if (!homePins.docIds.includes(doc.id)) {
      const res = togglePinnedDoc(user?.id, doc.id);
      setHomePins(res.pins);
    }
    if (!isOffline && (doc.files?.length ?? 0) > 0 && !pinnedDocIds.has(doc.id)) {
      try {
        await pinDocumentOffline(doc, user?.id);
        void refreshPinnedIds();
        toast({ message: 'Pinned & saved offline for hospital visits!', tone: 'success' });
        return;
      } catch {
        // Still pinned to Home even if offline copy fails
      }
    }
    toast({ message: 'Pinned for hospital visits.', tone: 'success' });
  };

  const nextVisitDoc = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const in30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return (
      recentDocs
        .filter(
          (d) =>
            !d.deleted_at &&
            Boolean(d.follow_up_date) &&
            d.follow_up_date! >= today &&
            d.follow_up_date! <= in30Days,
        )
        .sort((a, b) => (a.follow_up_date ?? '').localeCompare(b.follow_up_date ?? ''))[0] ?? null
    );
  }, [recentDocs]);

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

  const hasFilters = Boolean(
    filters.query.trim() ||
      filters.memberId ||
      filters.docType ||
      filters.condition ||
      filters.testTag ||
      filters.dateFrom ||
      filters.dateTo,
  );
  const activeFilterCount = [
    filters.memberId,
    filters.docType,
    filters.condition,
    filters.testTag,
    filters.dateFrom,
    filters.dateTo,
  ].filter(Boolean).length;

  const handleAskAi = async () => {
    const question = filters.query.trim();
    if (!question || askingAi) return;
    setAskingAi(true);
    setAiError(null);
    setAiAnswer(null);

    try {
      const docsContext = results.length > 0 ? results : recentDocs;
      const medsContext = matchedMeds.length > 0 ? matchedMeds : cachedMedicines;
      const answer = await askVaultAi(question, {
        members,
        documents: docsContext,
        medicines: medsContext,
      });
      setAiAnswer(answer);
    } catch (err) {
      setAiError(toFriendlyErrorMessage(err, 'Could not answer right now.'));
    } finally {
      setAskingAi(false);
    }
  };

  const toggleSelect = (docId: string) => {
    setSelectedIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId],
    );
  };

  const selectedDocs = useMemo(
    () => results.filter((d) => selectedIds.includes(d.id)),
    [results, selectedIds],
  );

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

  const firstName = getFirstName(user?.user_metadata?.full_name);
  const greeting = firstName ? `${getGreeting()}, ${firstName}` : getGreeting();
  const activeDocsCount = recentDocs.filter((d) => !d.deleted_at).length;
  const activeMeds = useMemo(() => cachedMedicines.filter((m) => m.active), [cachedMedicines]);
  const visitBadge = nextVisitDoc?.follow_up_date ? monthDayBadge(nextVisitDoc.follow_up_date) : null;

  return (
    <div className={`space-y-6 ${selectMode ? 'pb-24 md:pb-16' : ''}`}>
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--vm-text)] leading-tight text-balance">
            {greeting}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--vm-text-muted)]">
            {activeDocsCount > 0
              ? 'Search, open a family member, or pick a recent report below.'
              : 'Keep every family report and medicine in one simple place.'}
          </p>
        </div>
        <Link
          to="/upload"
          className="hidden sm:inline-flex min-h-11 px-4 rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] text-sm font-semibold items-center gap-2 shadow-xs transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
          Add Report
        </Link>
      </header>

      {/* Pending Access Request Banner (Admin only) */}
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

      {/* ZONE 1: One Simple Search Bar (solid opaque sticky on desktop; scrolls cleanly under header on phones) */}
      <div className="md:sticky md:top-0 z-20 md:py-2 bg-[var(--vm-canvas)] space-y-2">
        <div className="flex items-center gap-1.5 rounded-2xl border border-[var(--vm-border-strong)] bg-[var(--vm-surface)] pl-4 pr-1.5 py-1.5 shadow-[var(--vm-card-shadow)] focus-within:border-[var(--vm-accent)] focus-within:ring-2 focus-within:ring-teal-600/20 transition-[border-color,box-shadow] duration-150">
          <Search className="w-5 h-5 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
          <input
            type="search"
            value={filters.query}
            onChange={(e) => setFilters((prev) => ({ ...prev, query: e.target.value }))}
            placeholder="Search a name, test, or medicine…"
            aria-label="Search health records"
            className="flex-1 min-w-0 min-h-10 !border-0 !shadow-none !bg-transparent px-1.5 text-sm sm:text-base focus:!outline-none focus:!ring-0"
          />
          {filters.query && (
            <button
              type="button"
              onClick={() => setFilters((prev) => ({ ...prev, query: '' }))}
              className="min-w-11 min-h-11 rounded-full hover:bg-[var(--vm-subtle)] flex items-center justify-center text-[var(--vm-text-muted)] cursor-pointer shrink-0"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAdvanced((s) => !s)}
            aria-expanded={showAdvanced}
            className={`shrink-0 min-h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              showAdvanced || activeFilterCount > 0
                ? 'bg-[var(--vm-accent-soft)] text-[var(--vm-accent-fg)] border-[var(--vm-accent-border)]'
                : 'bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] border-[var(--vm-border)] hover:bg-[var(--vm-subtle-hover)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
          </button>
          {aiReady && filters.query.trim().length >= 3 && !isOffline && (
            <button
              type="button"
              disabled={askingAi}
              onClick={() => void handleAskAi()}
              className="shrink-0 min-h-10 px-3 rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              title="Answer using only saved reports"
            >
              {askingAi ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>Ask AI</span>
            </button>
          )}
        </div>

        <AnimatePresence initial={false}>
          {showAdvanced && (
            <motion.div
              key="home-filter-panel"
              initial={PANEL_EXPAND.initial}
              animate={PANEL_EXPAND.animate}
              exit={PANEL_EXPAND.exit}
              transition={PANEL_EXPAND.transition}
            >
              <FilterBar
                members={members}
                filters={filters}
                showAdvanced={showAdvanced}
                onChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
                onReset={() => setFilters(EMPTY_FILTERS)}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Upcoming Visit Card (only shown when a follow-up is scheduled soon) */}
      {!hasFilters && nextVisitDoc && nextVisitDoc.follow_up_date && visitBadge && (
        <section className="rounded-3xl border border-[var(--vm-amber-border)] bg-[var(--vm-amber-bg)] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-[var(--vm-card-shadow)]">
          <Link to={`/documents/${nextVisitDoc.id}`} className="flex items-center gap-3.5 min-w-0 flex-1">
            <div className="w-12 h-12 rounded-2xl bg-[var(--vm-surface)] border border-[var(--vm-amber-border)] flex flex-col items-center justify-center shrink-0">
              <span className="text-xs font-bold leading-none text-[var(--vm-amber-fg)]">
                {visitBadge.month}
              </span>
              <span className="text-lg font-bold leading-tight tabular-nums text-[var(--vm-text)]">
                {visitBadge.day}
              </span>
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--vm-amber-fg)] inline-flex items-center gap-1">
                <CalendarClock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Upcoming Visit · {daysUntil(nextVisitDoc.follow_up_date)}
              </div>
              <div className="text-sm sm:text-base font-bold text-[var(--vm-text)] truncate">
                {nextVisitDoc.member_name}
                {nextVisitDoc.doctor_name ? ` — ${nextVisitDoc.doctor_name}` : ''}
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => handleAddCalendar(nextVisitDoc)}
            className="min-h-10 px-3.5 rounded-xl border border-[var(--vm-amber-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-amber-bg-strong)] text-xs font-semibold text-[var(--vm-text)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <CalendarPlus className="w-4 h-4 text-[var(--vm-amber-fg)] shrink-0" aria-hidden="true" />
            Add to Calendar
          </button>
        </section>
      )}

      {/* ZONE 2: Your Family (1 tap opens their unified page) */}
      {!hasFilters && orderedMembers.length > 0 && (
        <section className="space-y-2.5" aria-label="Your Family">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--vm-text)]">Your Family</h2>
            <Link
              to="/members"
              className="text-xs font-semibold text-[var(--vm-accent-text)] hover:underline whitespace-nowrap"
            >
              See all →
            </Link>
          </div>
          <motion.div
            variants={STAGGER_LIST}
            initial="hidden"
            animate="show"
            className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1"
          >
            {orderedMembers.map((m) => {
              const medCount = activeMeds.filter((med) => med.member_id === m.id).length;
              const isPinned = homePins.memberIds.includes(m.id);
              return (
                <motion.div key={m.id} variants={STAGGER_ITEM} whileTap={{ scale: 0.97 }} className="shrink-0">
                  <Link
                    to={`/members/${m.id}`}
                    className="w-48 sm:w-52 rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] hover:border-[var(--vm-accent-border)] shadow-[var(--vm-card-shadow)] p-3.5 flex items-center gap-3 vm-lift"
                  >
                    <span
                      className={`relative w-11 h-11 rounded-2xl border text-sm font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(
                        m.id,
                      )}`}
                      aria-hidden="true"
                    >
                      {getMemberInitials(m.full_name)}
                      {isPinned && (
                        <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[var(--vm-surface)] border border-[var(--vm-border)] flex items-center justify-center text-[var(--vm-accent-text)] shadow-xs">
                          <Pin className="w-2.5 h-2.5" aria-hidden="true" />
                        </span>
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-[var(--vm-text)] truncate">
                        {m.full_name}
                      </div>
                      <div className="text-xs text-[var(--vm-text-muted)] tabular-nums truncate">
                        {medCount} active {medCount === 1 ? 'med' : 'meds'}
                      </div>
                    </div>
                  </Link>
                </motion.div>
              );
            })}
          </motion.div>
        </section>
      )}

      {/* Pinned for Hospital (only visible when user has pinned something) */}
      {!hasFilters && hospitalPinnedDocs.length > 0 && (
        <section className="space-y-2.5" aria-label="Pinned for Hospital">
          <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--vm-text)]">
            <Pin className="w-4 h-4 text-[var(--vm-accent-text)]" aria-hidden="true" />
            <span>Pinned for Hospital</span>
          </div>
          <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1">
            {hospitalPinnedDocs.map((doc) => {
              const savedOffline = pinnedDocIds.has(doc.id);
              return (
                <Link
                  key={doc.id}
                  to={`/documents/${doc.id}`}
                  className="shrink-0 w-60 rounded-2xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-3.5 flex flex-col justify-between gap-2 hover:border-[var(--vm-accent)] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-lg bg-[var(--vm-surface)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold">
                      {DOC_TYPE_SHORT[doc.doc_type]}
                    </span>
                    {savedOffline && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--vm-emerald-fg)]">
                        <WifiOff className="w-3.5 h-3.5" aria-hidden="true" /> Offline
                      </span>
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[var(--vm-text)] truncate">
                      {doc.clinic_name || doc.doctor_name || doc.test_tags[0] || 'Medical Record'}
                    </div>
                    <div className="text-xs text-[var(--vm-text-secondary)] truncate tabular-nums">
                      {doc.member_name} · {formatDocDate(doc.doc_date)}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Grounded Ask VaultMed AI Answer Card */}
      {(aiAnswer || aiError || askingAi) && (
        <section className="rounded-2xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--vm-accent-fg)]">
              <Sparkles className="w-4 h-4 text-[var(--vm-accent-text)]" aria-hidden="true" />
              Answer from Your Saved Reports
            </div>
            <button
              type="button"
              onClick={() => {
                setAiAnswer(null);
                setAiError(null);
              }}
              className="min-w-10 min-h-10 rounded-lg hover:bg-black/5 flex items-center justify-center text-[var(--vm-accent-fg)] cursor-pointer"
              aria-label="Close AI answer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {askingAi && (
            <div className="flex items-center gap-2 text-xs text-[var(--vm-accent-fg)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              Checking saved reports…
            </div>
          )}
          {aiError && <p className="text-xs text-[var(--vm-rose-fg)]">{aiError}</p>}
          {aiAnswer && (
            <>
              <p className="text-sm text-[var(--vm-text)] leading-relaxed">{aiAnswer.answer}</p>
              {aiAnswer.citations.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {aiAnswer.citations.map((cit) => (
                    <Link
                      key={`${cit.type}-${cit.id}`}
                      to={cit.type === 'document' ? `/documents/${cit.id}` : '/medicines'}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--vm-surface)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-medium hover:border-[var(--vm-accent)]"
                    >
                      {cit.type === 'document' ? (
                        <FileText className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <Pill className="w-3 h-3" aria-hidden="true" />
                      )}
                      {cit.label}
                    </Link>
                  ))}
                </div>
              )}
              <p className="text-xs text-[var(--vm-text-muted)]">
                Always double-check against the original report.
              </p>
            </>
          )}
        </section>
      )}

      {/* Matching Medicines (only when searching) */}
      {matchedMeds.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--vm-text)] inline-flex items-center gap-1.5">
              <Pill className="w-4 h-4 text-[var(--vm-accent-text)]" aria-hidden="true" />
              Medicines ({matchedMeds.length})
            </h2>
            <Link to="/medicines" className="text-xs font-semibold text-[var(--vm-accent-text)] hover:underline">
              Open Meds
            </Link>
          </div>
          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {matchedMeds.slice(0, 8).map((med) => (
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
      )}

      {/* Lab Trend Sparkline Card (when searching/filtering a numeric lab) */}
      {trends.length > 0 && hasFilters && <LabTrendCard trends={trends} />}

      {usedOffline && !loading && (
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--vm-amber-bg)] border border-[var(--vm-amber-border)] text-[var(--vm-amber-fg)] text-xs font-medium">
          <WifiOff className="w-3.5 h-3.5" aria-hidden="true" /> Showing saved offline reports
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[var(--vm-rose-border)] bg-[var(--vm-rose-bg)] p-3 text-sm text-[var(--vm-rose-fg)]">
          {error}
        </div>
      )}

      {/* ZONE 3: Recent Reports (simple 1-tap category pills) */}
      <section className="space-y-3" aria-label="Reports">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="text-sm font-bold text-[var(--vm-text)]">
            {hasFilters ? `Matching Reports (${results.length})` : 'Recent Reports'}
          </h2>
          {results.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectMode((s) => !s);
                setSelectedIds([]);
              }}
              className={`min-h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                selectMode
                  ? 'border-[var(--vm-accent)] bg-[var(--vm-accent-soft)] text-[var(--vm-accent-fg)]'
                  : 'border-[var(--vm-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)]'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{selectMode ? 'Cancel' : 'Select'}</span>
            </button>
          )}
        </div>

        {/* Simple 1-Tap Category Pills with Sliding Active Pill */}
        {(activeDocsCount > 0 || filters.docType) && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {QUICK_CATEGORY_PILLS.map((pill) => {
              const active = filters.docType === pill.value;
              return (
                <button
                  key={pill.label}
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, docType: pill.value }))}
                  className={`relative shrink-0 min-h-10 px-4 rounded-full border text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    active
                      ? 'text-[var(--vm-on-accent)] border-transparent'
                      : 'bg-[var(--vm-surface)] text-[var(--vm-text-secondary)] border-[var(--vm-border)] hover:border-[var(--vm-accent-border)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="home-cat-pill"
                      transition={SPRING_TAB}
                      className="absolute inset-0 rounded-full bg-[var(--vm-accent)] -z-0"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{pill.label}</span>
                </button>
              );
            })}
            {hasFilters && (
              <button
                type="button"
                onClick={() => setFilters(EMPTY_FILTERS)}
                className="shrink-0 min-h-10 px-3 rounded-full border border-[var(--vm-border)] text-xs font-medium text-[var(--vm-text-muted)] hover:text-[var(--vm-text)] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" /> Clear
              </button>
            )}
          </div>
        )}

        {/* Screen-reader live result count */}
        {!loading && (
          <div className="sr-only" aria-live="polite">
            Showing {results.length} {results.length === 1 ? 'report' : 'reports'}
          </div>
        )}

        {loading ? (
          <div className="space-y-3" aria-label="Loading records">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="bg-[var(--vm-surface)] rounded-2xl border border-[var(--vm-border)] p-4 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <div className="h-5 w-14 rounded-lg vm-shimmer" />
                  <div className="h-4 w-24 rounded vm-shimmer" />
                </div>
                <div className="h-5 w-2/3 rounded vm-shimmer" />
              </div>
            ))}
          </div>
        ) : results.length > 0 ? (
          <div className="space-y-6">
            {monthGroups.map((group, groupIdx) => (
              <div key={group.key} className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--vm-text-muted)] whitespace-nowrap">
                    {group.label}
                  </h3>
                  <div className="h-px flex-1 bg-[var(--vm-border)]" />
                </div>
                <div className="space-y-3">
                  {group.docs.map((doc, idx) => (
                    <DocumentCard
                      key={doc.id}
                      doc={doc}
                      highlightLatest={Boolean(parsedQuery?.wantsLatest && groupIdx === 0 && idx === 0)}
                      isOfflineSaved={pinnedDocIds.has(doc.id)}
                      isHomePinned={homePins.docIds.includes(doc.id) || pinnedDocIds.has(doc.id)}
                      selectable={selectMode}
                      selected={selectedIds.includes(doc.id)}
                      onToggleSelect={toggleSelect}
                      onTogglePin={(target) => void handleTogglePinForHospital(target)}
                      onShare={(target) => {
                        setShareDocs([target]);
                        setShareOpen(true);
                      }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : members.length === 0 ? (
          <div className="bg-[var(--vm-surface)] rounded-3xl border border-[var(--vm-border)] p-6 sm:p-8 text-center space-y-4 shadow-[var(--vm-card-shadow)]">
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-[var(--vm-text)] text-balance">
                Start with 1 simple step
              </h2>
              <p className="text-sm text-[var(--vm-text-muted)] max-w-sm mx-auto">
                Add your first family member (like Mom or Papa), then add their reports.
              </p>
            </div>
            <Link
              to="/members"
              className="inline-flex min-h-11 px-5 items-center gap-2 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-sm font-semibold hover:bg-[var(--vm-accent-hover)]"
            >
              <Users className="w-4 h-4" /> Add Family Member
            </Link>
          </div>
        ) : (
          <div className="bg-[var(--vm-surface)] rounded-3xl border border-dashed border-[var(--vm-border-strong)] p-8 text-center space-y-3">
            <Stethoscope className="w-10 h-10 text-[var(--vm-text-muted)] opacity-50 mx-auto" />
            <h2 className="text-base font-semibold text-[var(--vm-text)]">
              {hasFilters ? 'No matching reports' : 'No reports saved yet'}
            </h2>
            <p className="text-sm text-[var(--vm-text-muted)] max-w-sm mx-auto">
              {hasFilters
                ? 'Try a simpler word like "sugar" or tap Clear.'
                : 'Tap Add Report to take a photo or choose a PDF.'}
            </p>
            {hasFilters ? (
              <button
                type="button"
                onClick={() => setFilters(EMPTY_FILTERS)}
                className="inline-flex min-h-11 px-4 items-center rounded-xl border border-[var(--vm-border)] text-sm font-medium text-[var(--vm-text-secondary)] hover:bg-[var(--vm-subtle)] cursor-pointer"
              >
                Clear search
              </button>
            ) : (
              <Link
                to="/upload"
                className="inline-flex min-h-11 px-4 items-center gap-2 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-sm font-semibold hover:bg-[var(--vm-accent-hover)]"
              >
                <PlusCircle className="w-4 h-4" /> Add Report
              </Link>
            )}
          </div>
        )}
      </section>

      {/* Multi-Select Floating Action Bar */}
      <AnimatePresence initial={false}>
        {selectMode && results.length > 0 && (
          <motion.div
            key="home-bulk-bar"
            initial={FADE_SLIDE_UP.initial}
            animate={FADE_SLIDE_UP.animate}
            exit={FADE_SLIDE_UP.exit}
            transition={SPRING_SNAPPY}
            className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md rounded-2xl vm-floating-chrome border border-[var(--vm-border)] vm-float-shadow px-4 py-3 flex items-center justify-between gap-2"
          >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-[var(--vm-text)] tabular-nums shrink-0">
              {selectedDocs.length} selected
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedIds(
                  selectedDocs.length === results.length ? [] : results.map((d) => d.id),
                );
              }}
              className="text-xs font-semibold text-[var(--vm-accent-text)] hover:underline cursor-pointer shrink-0"
            >
              {selectedDocs.length === results.length ? 'Clear' : 'Select All'}
            </button>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={bulkDownloading || selectedDocs.length === 0}
              onClick={() => void handleBulkDownload()}
              className="min-h-10 px-3 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
              disabled={selectedDocs.length === 0}
              onClick={() => {
                setShareDocs(selectedDocs);
                setShareOpen(true);
              }}
              className="min-h-10 px-3.5 rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share
            </button>
          </div>
          </motion.div>
        )}
      </AnimatePresence>

      <ShareModal
        open={shareOpen}
        docs={shareDocs}
        memberNameById={memberNameById}
        onClose={() => setShareOpen(false)}
      />
    </div>
  );
}
