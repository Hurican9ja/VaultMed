import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  CheckSquare,
  Download,
  FileText,
  LayoutGrid,
  List,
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
import { HomeBentoHub } from '../components/HomeBentoHub';
import { LabTrendCard } from '../components/LabTrendCard';
import { ShareModal } from '../components/ShareModal';
import { useToast } from '../components/ToastProvider';
import { SegmentedControl } from '../components/ui';
import { VisualReportTile } from '../components/VisualReportTile';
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
import { pinDocumentOffline } from '../lib/offlineCache';
import { getHomePins, PIN_CHANGE_EVENT, togglePinnedDoc } from '../lib/pins';
import {
  extractLabTrends,
  runUnifiedSearch,
  type ParsedNaturalQuery,
} from '../lib/queryEngine';
import { formatDocDate, groupDocumentsByMonth } from '../lib/search';
import { downloadFilesToDevice } from '../lib/share';
import { askVaultAi, type VaultQaAnswer } from '../lib/vaultQa';
import type { MedicineRecord, SearchDocumentRow, SearchFilters } from '../lib/types';

const EMPTY_FILTERS: SearchFilters = {
  query: '',
  memberId: null,
  docType: null,
  condition: null,
  testTag: null,
  dateFrom: null,
  dateTo: null,
};

const QUICK_PROMPTS = [
  { label: 'Latest Reports', query: 'latest lab' },
  { label: 'Sugar', query: 'sugar' },
  { label: 'Eyes', query: 'eye drops' },
  { label: 'Next Visits', query: 'follow-up' },
];

const HOME_FEED_VIEW_KEY = 'vaultmed_home_feed_view_v1';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getFirstName(fullName: unknown, email: unknown): string {
  if (typeof fullName === 'string' && fullName.trim()) {
    return fullName.trim().split(/\s+/)[0]!;
  }
  if (typeof email === 'string' && email.includes('@')) {
    return '';
  }
  return '';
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
  const [savingOfflinePinId, setSavingOfflinePinId] = useState<string | null>(null);
  const [feedView, setFeedView] = useState<'cards' | 'gallery'>(() => {
    try {
      return localStorage.getItem(HOME_FEED_VIEW_KEY) === 'gallery' ? 'gallery' : 'cards';
    } catch {
      return 'cards';
    }
  });

  const changeFeedView = (next: 'cards' | 'gallery') => {
    setFeedView(next);
    try {
      localStorage.setItem(HOME_FEED_VIEW_KEY, next);
    } catch {
      // ignore storage quota errors
    }
  };

  useEffect(() => {
    const sync = () => setHomePins(getHomePins(user?.id));
    sync();
    window.addEventListener(PIN_CHANGE_EVENT, sync);
    return () => window.removeEventListener(PIN_CHANGE_EVENT, sync);
  }, [user?.id]);

  const [offlineOnly, setOfflineOnly] = useState(false);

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

  const visibleResults = useMemo(() => {
    if (!offlineOnly) return results;
    return results.filter((d) => pinnedDocIds.has(d.id));
  }, [results, offlineOnly, pinnedDocIds]);

  const trends = useMemo(() => extractLabTrends(visibleResults), [visibleResults]);
  const monthGroups = useMemo(() => groupDocumentsByMonth(visibleResults), [visibleResults]);
  const memberNameById = useMemo(
    () => new Map(members.map((m) => [m.id, m.full_name])),
    [members],
  );

  const pinnedHomeDocs = useMemo(
    () =>
      homePins.docIds
        .map((id) => recentDocs.find((d) => d.id === id && !d.deleted_at))
        .filter((d): d is SearchDocumentRow => Boolean(d)),
    [homePins.docIds, recentDocs],
  );

  const matchingPeople = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q || q.length < 2) return [];
    return members
      .filter((m) => {
        const inName = m.full_name.toLowerCase().includes(q);
        const inAlias = (m.aliases ?? []).some((a) => a.toLowerCase().includes(q));
        const inCond = (m.conditions ?? []).some((c) => c.toLowerCase().includes(q));
        return inName || inAlias || inCond;
      })
      .slice(0, 4);
  }, [debouncedQuery, members]);

  const handleToggleHomePin = (doc: SearchDocumentRow) => {
    const res = togglePinnedDoc(user?.id, doc.id);
    setHomePins(res.pins);
    if (res.pinned && !pinnedDocIds.has(doc.id) && !isOffline && (doc.files?.length ?? 0) > 0) {
      toast({
        message: 'Pinned to Home!',
        tone: 'success',
        actionLabel: 'Save Offline',
        onAction: () => {
          void pinDocumentOffline(doc, user?.id)
            .then(() => {
              void refreshPinnedIds();
              toast({ message: 'Also saved encrypted offline.', tone: 'success' });
            })
            .catch(() => {});
        },
      });
    } else {
      toast({
        message: res.pinned ? 'Pinned to Home.' : 'Unpinned from Home.',
        tone: 'info',
      });
    }
  };

  const handleSavePinOffline = async (doc: SearchDocumentRow) => {
    if (!user?.id || isOffline) return;
    setSavingOfflinePinId(doc.id);
    try {
      await pinDocumentOffline(doc, user.id);
      void refreshPinnedIds();
      toast({ message: 'Saved encrypted offline!', tone: 'success' });
    } catch (err) {
      toast({ message: toFriendlyErrorMessage(err, 'Could not save offline copy.'), tone: 'error' });
    } finally {
      setSavingOfflinePinId(null);
    }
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
    () => visibleResults.filter((d) => selectedIds.includes(d.id)),
    [visibleResults, selectedIds],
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

  const firstName = getFirstName(user?.user_metadata?.full_name, user?.email);
  const greeting = firstName ? `${getGreeting()}, ${firstName}` : getGreeting();
  const activeDocsCount = recentDocs.filter((d) => !d.deleted_at).length;
  const activeMedsCount = cachedMedicines.filter((m) => m.active).length;

  const showBento = !hasFilters && !offlineOnly && members.length > 0 && activeDocsCount > 0;

  return (
    <div className={`space-y-6 ${selectMode ? 'pb-24 md:pb-16' : ''}`}>
      {/* Warm Personal Hero Header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--vm-text)] leading-tight text-balance">
            {greeting}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--vm-text-muted)] tabular-nums">
            {activeDocsCount > 0
              ? `${activeDocsCount} ${activeDocsCount === 1 ? 'record' : 'records'} · ${members.length} ${
                  members.length === 1 ? 'person' : 'people'
                }${activeMedsCount > 0 ? ` · ${activeMedsCount} active ${activeMedsCount === 1 ? 'med' : 'meds'}` : ''}`
              : 'Your private family health hub — ready whenever you need it.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            to="/upload"
            className="hidden sm:inline-flex min-h-11 px-4 rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] text-sm font-semibold items-center gap-2 shadow-xs transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
            Add Report
          </Link>
        </div>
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

      {/* Floating Pill Search Bar (Always Easy to Reach) */}
      <div className="sticky top-[61px] md:top-0 z-20 -mx-4 px-4 sm:mx-0 sm:px-0 py-2 vm-floating-canvas space-y-2.5">
        <div className="flex items-center gap-1.5 rounded-2xl border border-[var(--vm-border-strong)] bg-[var(--vm-surface)] pl-4 pr-1.5 py-1.5 shadow-[var(--vm-card-shadow)] focus-within:border-[var(--vm-accent)] focus-within:ring-2 focus-within:ring-teal-600/20 transition-[border-color,box-shadow] duration-150">
          <Search className="w-5 h-5 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
          <input
            type="search"
            value={filters.query}
            onChange={(e) => setFilters((prev) => ({ ...prev, query: e.target.value }))}
            placeholder="Search a name, test, doctor, or medicine…"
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
              title="Answer using only matching records with clickable citations"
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

        {(showAdvanced || hasActiveSearchOrFilter) && (
          <FilterBar
            members={members}
            filters={filters}
            showAdvanced={showAdvanced}
            onChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
            onReset={() => {
              setFilters(EMPTY_FILTERS);
              setOfflineOnly(false);
            }}
          />
        )}

        {!showAdvanced &&
          (filters.docType || filters.condition || filters.testTag || filters.dateFrom || filters.dateTo) && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {filters.docType && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, docType: null }))}
                  className="shrink-0 min-h-9 px-3 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  {DOC_TYPE_SHORT[filters.docType]}
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {filters.condition && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, condition: null }))}
                  className="shrink-0 min-h-9 px-3 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  {filters.condition}
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {filters.testTag && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, testTag: null }))}
                  className="shrink-0 min-h-9 px-3 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  Test: {filters.testTag}
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {(filters.dateFrom || filters.dateTo) && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, dateFrom: null, dateTo: null }))}
                  className="shrink-0 min-h-9 px-3 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer tabular-nums whitespace-nowrap"
                >
                  {filters.dateFrom || 'Any'} → {filters.dateTo || 'Now'}
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

        {!hasFilters && !loading && results.length === 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-xs text-[var(--vm-text-muted)] shrink-0 mr-1">Try:</span>
            {QUICK_PROMPTS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, query: chip.query }))}
                className="shrink-0 min-h-9 px-3 rounded-full bg-[var(--vm-surface)] border border-[var(--vm-border)] hover:border-[var(--vm-accent-border)] text-xs font-medium text-[var(--vm-text-secondary)] cursor-pointer whitespace-nowrap"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Vibrant Bento Health Hub (Overview + Family Cards + Category Shelf) */}
      {showBento && (
        <HomeBentoHub
          members={members}
          recentDocs={recentDocs}
          medicines={cachedMedicines}
          pinnedMemberIds={homePins.memberIds}
          pinnedDocIds={pinnedDocIds}
          nextVisitDoc={nextVisitDoc}
          activeDocType={filters.docType}
          activeMemberId={filters.memberId}
          onSelectDocType={(docType) => setFilters((prev) => ({ ...prev, docType }))}
          onSelectMember={(memberId) => setFilters((prev) => ({ ...prev, memberId }))}
          onAddCalendar={handleAddCalendar}
        />
      )}

      {/* Pinned Reports Spotlight Shelf */}
      {!hasFilters && !offlineOnly && pinnedHomeDocs.length > 0 && (
        <section className="space-y-2.5" aria-label="Pinned Reports">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--vm-text-muted)]">
            <Pin className="w-3.5 h-3.5 text-[var(--vm-accent-text)]" aria-hidden="true" />
            <span>Pinned Reports</span>
          </div>
          <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1">
            {pinnedHomeDocs.map((doc) => {
              const offlineSaved = pinnedDocIds.has(doc.id);
              return (
                <div
                  key={doc.id}
                  className="shrink-0 w-64 rounded-2xl border border-[var(--vm-accent-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <Link to={`/documents/${doc.id}`} className="space-y-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded-lg bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold whitespace-nowrap">
                        {DOC_TYPE_SHORT[doc.doc_type]}
                      </span>
                      <span className="text-xs text-[var(--vm-text-muted)] tabular-nums whitespace-nowrap">
                        {formatDocDate(doc.doc_date)}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-[var(--vm-text)] truncate">
                      {doc.clinic_name || doc.doctor_name || doc.test_tags[0] || doc.condition_tags[0] || 'Medical Record'}
                    </div>
                    <div className="text-xs text-[var(--vm-text-muted)] truncate">{doc.member_name}</div>
                  </Link>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--vm-border)]">
                    {offlineSaved ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--vm-emerald-fg)] whitespace-nowrap">
                        <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> Offline ready
                      </span>
                    ) : !isOffline && (doc.files?.length ?? 0) > 0 ? (
                      <button
                        type="button"
                        disabled={savingOfflinePinId === doc.id}
                        onClick={() => void handleSavePinOffline(doc)}
                        className="text-xs font-semibold text-[var(--vm-accent-text)] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {savingOfflinePinId === doc.id ? 'Saving…' : 'Keep offline'}
                      </button>
                    ) : (
                      <span className="text-xs text-[var(--vm-text-muted)]">Pinned</span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleHomePin(doc)}
                      aria-label="Unpin report from Home"
                      className="text-xs font-medium text-[var(--vm-text-muted)] hover:text-[var(--vm-text)] cursor-pointer whitespace-nowrap"
                    >
                      Unpin
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Screen-reader live result count */}
      {!loading && (
        <div className="sr-only" aria-live="polite">
          Showing {visibleResults.length} {visibleResults.length === 1 ? 'report' : 'reports'}
        </div>
      )}

      {/* Offline / Intent Info Row */}
      {(usedOffline || (parsedQuery && (parsedQuery.inferredMemberName || parsedQuery.displayTokens.length > 0))) &&
        !loading && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--vm-text-muted)]">
            {usedOffline && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--vm-amber-bg)] border border-[var(--vm-amber-border)] text-[var(--vm-amber-fg)] font-medium">
                <WifiOff className="w-3.5 h-3.5" /> Searching saved offline reports
              </span>
            )}
            {parsedQuery?.inferredMemberName && !filters.memberId && (
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] font-medium">
                For: {parsedQuery.inferredMemberName}
              </span>
            )}
            {parsedQuery && parsedQuery.displayTokens.length > 0 && (
              <span>
                Showing <span className="tabular-nums font-medium">{visibleResults.length}</span>{' '}
                {visibleResults.length === 1 ? 'report' : 'reports'} for:{' '}
                {parsedQuery.displayTokens.map((t) => (
                  <span
                    key={t}
                    className="inline-block mr-1 px-1.5 py-0.5 rounded bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] font-medium"
                  >
                    {t}
                  </span>
                ))}
              </span>
            )}
          </div>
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
              Checking matching records and medicines…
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

      {/* Matching Active Medicines Strip */}
      {matchedMeds.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--vm-text-muted)] uppercase tracking-wide">
              <Pill className="w-3.5 h-3.5 text-[var(--vm-accent-text)]" aria-hidden="true" />
              Matching Medicines ({matchedMeds.length})
            </div>
            <Link to="/medicines" className="text-xs font-semibold text-[var(--vm-accent-text)] hover:underline">
              Open Meds
            </Link>
          </div>
          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {matchedMeds.slice(0, 8).map((med) => (
              <Link
                key={med.id}
                to="/medicines"
                className={`shrink-0 min-w-[190px] max-w-[240px] rounded-2xl border p-3.5 bg-[var(--vm-surface)] hover:border-[var(--vm-accent-border)] transition-colors ${
                  med.active ? 'border-[var(--vm-border)]' : 'border-dashed border-[var(--vm-border-strong)] opacity-75'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-[var(--vm-text)] truncate">
                    {med.brand_name}
                  </span>
                  {!med.active && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-[var(--vm-subtle)] text-[var(--vm-text-muted)]">
                      Past
                    </span>
                  )}
                </div>
                {med.generic_salt && (
                  <p className="text-xs text-[var(--vm-text-muted)] truncate mt-0.5">{med.generic_salt}</p>
                )}
                <div className="flex flex-wrap items-center gap-1 mt-1.5 text-xs text-[var(--vm-text-secondary)]">
                  <span>{memberNameById.get(med.member_id) ?? 'Family'}</span>
                  <span>·</span>
                  <span>{MEDICINE_FORM_LABEL[med.form] ?? med.form}</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Matching Family Health Cards above search results */}
      {matchingPeople.length > 0 && !loading && (
        <section className="space-y-2" aria-label="Matching family members">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--vm-text-muted)]">
            Matching People
          </div>
          <div className="flex flex-wrap gap-2">
            {matchingPeople.map((m) => (
              <div
                key={m.id}
                className="inline-flex items-center gap-2 rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] px-3 py-2"
              >
                <span
                  className={`w-7 h-7 rounded-full border text-xs font-bold flex items-center justify-center ${getMemberAvatarTone(
                    m.id,
                  )}`}
                  aria-hidden="true"
                >
                  {getMemberInitials(m.full_name)}
                </span>
                <Link
                  to={`/members/${m.id}`}
                  className="text-sm font-semibold text-[var(--vm-text)] hover:text-[var(--vm-accent-text)]"
                >
                  {m.full_name}
                </Link>
                <Link
                  to={`/members/${m.id}/visit`}
                  className="min-h-8 px-2.5 rounded-lg bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Stethoscope className="w-3 h-3" aria-hidden="true" />
                  Visit Mode
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Lab Trend Sparkline Card */}
      {trends.length > 0 && <LabTrendCard trends={trends} />}

      {error && (
        <div className="rounded-xl border border-[var(--vm-rose-border)] bg-[var(--vm-rose-bg)] p-3 text-sm text-[var(--vm-rose-fg)]">
          {error}
        </div>
      )}

      {/* Feed Toolbar: Title · Offline pill · Cards|Gallery Switcher · Select */}
      {(visibleResults.length > 0 || offlineOnly || pinnedDocIds.size > 0) && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-[var(--vm-text)]">
              {hasFilters ? 'Matching Reports' : 'Recent Records'}
            </h2>
            <span className="text-xs font-medium text-[var(--vm-text-muted)] tabular-nums">
              {visibleResults.length}
            </span>
            {(isOffline || pinnedDocIds.size > 0) && (
              <button
                type="button"
                onClick={() => setOfflineOnly((v) => !v)}
                aria-pressed={offlineOnly}
                className={`min-h-9 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  offlineOnly
                    ? 'bg-[var(--vm-accent)] text-[var(--vm-on-accent)] border-[var(--vm-accent)]'
                    : 'bg-[var(--vm-surface)] text-[var(--vm-text-secondary)] border-[var(--vm-border)] hover:border-[var(--vm-accent-border)]'
                }`}
              >
                <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Offline ({pinnedDocIds.size})
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {visibleResults.length > 0 && (
              <SegmentedControl
                layoutId="home-feed-view"
                ariaLabel="Report layout"
                size="sm"
                value={feedView}
                onChange={changeFeedView}
                options={[
                  { value: 'cards', label: 'Cards', icon: <List className="w-3.5 h-3.5" aria-hidden="true" /> },
                  { value: 'gallery', label: 'Gallery', icon: <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" /> },
                ]}
              />
            )}
            {visibleResults.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectMode((s) => !s);
                  setSelectedIds([]);
                }}
                className={`min-h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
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
        </div>
      )}

      {/* Results */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-label="Loading records">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="bg-[var(--vm-surface)] rounded-2xl border border-[var(--vm-border)] p-4 space-y-3 animate-pulse"
            >
              <div className="flex items-center gap-2">
                <div className="h-5 w-14 rounded-lg bg-[var(--vm-subtle)]" />
                <div className="h-4 w-24 rounded bg-[var(--vm-subtle)]" />
              </div>
              <div className="h-5 w-3/4 rounded bg-[var(--vm-subtle)]" />
              <div className="h-4 w-1/2 rounded bg-[var(--vm-subtle)]" />
            </div>
          ))}
        </div>
      ) : visibleResults.length > 0 ? (
        <div className="space-y-6">
          {monthGroups.map((group, groupIdx) => (
            <section key={group.key} className="space-y-3">
              <div className="flex items-center gap-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--vm-text-muted)] whitespace-nowrap">
                  {group.label}
                </h3>
                <div className="h-px flex-1 bg-[var(--vm-border)]" />
              </div>

              {feedView === 'gallery' ? (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3.5">
                  {group.docs.map((doc) => (
                    <VisualReportTile
                      key={doc.id}
                      doc={doc}
                      isOfflineSaved={pinnedDocIds.has(doc.id)}
                      isHomePinned={homePins.docIds.includes(doc.id)}
                      selectable={selectMode}
                      selected={selectedIds.includes(doc.id)}
                      onToggleSelect={toggleSelect}
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  {group.docs.map((doc, idx) => (
                    <DocumentCard
                      key={doc.id}
                      doc={doc}
                      highlightLatest={Boolean(parsedQuery?.wantsLatest && groupIdx === 0 && idx === 0)}
                      isOfflineSaved={pinnedDocIds.has(doc.id)}
                      isHomePinned={homePins.docIds.includes(doc.id)}
                      selectable={selectMode}
                      selected={selectedIds.includes(doc.id)}
                      onToggleSelect={toggleSelect}
                      onTogglePin={handleToggleHomePin}
                      onShare={(target) => {
                        setShareDocs([target]);
                        setShareOpen(true);
                      }}
                    />
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      ) : matchedMeds.length > 0 ? (
        <div className="bg-[var(--vm-surface)] rounded-2xl border border-[var(--vm-border)] p-4 text-xs text-[var(--vm-text-muted)] flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-[var(--vm-accent-text)] shrink-0" />
          <span>No matching reports found, but matching medicines are shown above.</span>
        </div>
      ) : members.length === 0 ? (
        <div className="bg-[var(--vm-surface)] rounded-3xl border border-[var(--vm-border)] p-6 sm:p-8 space-y-5 shadow-[var(--vm-card-shadow)]">
          <div className="text-center space-y-1.5">
            <h2 className="text-lg font-bold text-[var(--vm-text)] text-balance">Start in 3 simple steps</h2>
            <p className="text-sm text-[var(--vm-text-muted)] max-w-md mx-auto">
              Keep every family report, prescription, and medicine organized in one private place.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Link
              to="/members"
              className="rounded-2xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-4 space-y-1.5 hover:border-[var(--vm-accent)] transition-colors"
            >
              <div className="text-xs font-bold text-[var(--vm-accent-fg)]">Step 1</div>
              <div className="text-sm font-semibold text-[var(--vm-text)]">Add a person</div>
              <p className="text-xs text-[var(--vm-text-secondary)]">Add names and nicknames like Papa or Mom.</p>
            </Link>
            <Link
              to="/upload"
              className="rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-subtle)] p-4 space-y-1.5 hover:border-[var(--vm-accent-border)] transition-colors"
            >
              <div className="text-xs font-bold text-[var(--vm-text-muted)]">Step 2</div>
              <div className="text-sm font-semibold text-[var(--vm-text)]">Add a report</div>
              <p className="text-xs text-[var(--vm-text-muted)]">Snap a photo or upload a PDF.</p>
            </Link>
            <div className="rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-subtle)] p-4 space-y-1.5">
              <div className="text-xs font-bold text-[var(--vm-text-muted)]">Step 3</div>
              <div className="text-sm font-semibold text-[var(--vm-text)]">Pin what matters</div>
              <p className="text-xs text-[var(--vm-text-muted)]">Pin key reports and family cards to Home.</p>
            </div>
          </div>
          <div className="text-center">
            <Link
              to="/members"
              className="inline-flex min-h-11 px-5 items-center gap-2 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-sm font-semibold hover:bg-[var(--vm-accent-hover)]"
            >
              <Users className="w-4 h-4" /> Add First Family Member
            </Link>
          </div>
        </div>
      ) : (
        <div className="bg-[var(--vm-surface)] rounded-3xl border border-dashed border-[var(--vm-border-strong)] p-8 text-center space-y-3">
          <Search className="w-10 h-10 text-[var(--vm-text-muted)] opacity-50 mx-auto" />
          <h2 className="text-base font-semibold text-[var(--vm-text)]">
            {offlineOnly
              ? 'No matching reports saved on this device'
              : hasFilters
                ? 'No matching reports'
                : 'No reports saved yet'}
          </h2>
          <p className="text-sm text-[var(--vm-text-muted)] max-w-sm mx-auto">
            {offlineOnly
              ? 'Open any report while online and tap Save Offline to keep an encrypted copy here.'
              : hasFilters
                ? 'Try removing a filter or searching a simpler word like "sugar" or "eyes".'
                : 'Tap Add Report to take a photo or upload a PDF of any lab test or prescription.'}
          </p>
          {hasFilters || offlineOnly ? (
            <button
              type="button"
              onClick={() => {
                setFilters(EMPTY_FILTERS);
                setOfflineOnly(false);
              }}
              className="inline-flex min-h-11 px-4 items-center rounded-xl border border-[var(--vm-border)] text-sm font-medium text-[var(--vm-text-secondary)] hover:bg-[var(--vm-subtle)] cursor-pointer"
            >
              Clear search &amp; filters
            </button>
          ) : (
            <Link
              to="/upload"
              className="inline-flex min-h-11 px-4 items-center gap-2 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-sm font-semibold hover:bg-[var(--vm-accent-hover)]"
            >
              <PlusCircle className="w-4 h-4" /> Add first report
            </Link>
          )}
        </div>
      )}

      {/* Multi-Select Floating Action Bar */}
      {selectMode && visibleResults.length > 0 && (
        <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md rounded-2xl vm-floating-chrome border border-[var(--vm-border)] vm-float-shadow px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-[var(--vm-text)] tabular-nums shrink-0">
              {selectedDocs.length} selected
            </span>
            <button
              type="button"
              onClick={() => {
                if (selectedDocs.length === visibleResults.length) {
                  setSelectedIds([]);
                } else {
                  setSelectedIds(visibleResults.map((d) => d.id));
                }
              }}
              className="text-xs font-semibold text-[var(--vm-accent-text)] hover:underline cursor-pointer shrink-0"
            >
              {selectedDocs.length === visibleResults.length ? 'Clear' : 'Select All'}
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
        </div>
      )}

      <ShareModal
        open={shareOpen}
        docs={shareDocs}
        memberNameById={memberNameById}
        onClose={() => setShareOpen(false)}
      />
    </div>
  );
}
