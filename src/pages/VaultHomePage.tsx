import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  CheckSquare,
  Download,
  FileText,
  Loader2,
  Lock,
  Pill,
  PlusCircle,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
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
import { DOC_TYPE_SHORT, MEDICINE_FORM_LABEL } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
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

export function VaultHomePage() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const {
    members,
    medicines: cachedMedicines,
    recentDocs,
    pinnedDocIds,
    spaces,
    activeSpaceId,
    activeSpace,
    spacesSupported,
    isOffline,
    docsVersion,
    pendingRequestCount,
  } = useVaultCache();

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

  // Clear stale AI answer whenever the user edits the search query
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
    // Skip redundant Supabase RPC on initial unfiltered Home load — VaultCacheContext already fetched recentDocs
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
        const scopedDocs =
          spacesSupported && activeSpace
            ? res.documents.filter(
                (d) =>
                  d.space_id === activeSpace.id ||
                  (activeSpace.is_default && !d.space_id),
              )
            : res.documents;
        const scopedMeds =
          spacesSupported && activeSpace
            ? res.medicines.filter(
                (m) =>
                  m.space_id === activeSpace.id ||
                  (activeSpace.is_default && !m.space_id),
              )
            : res.medicines;
        setResults(scopedDocs);
        setMatchedMeds(scopedMeds);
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
    activeSpaceId,
    activeSpace,
    spacesSupported,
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
      // Include broader recent context for indirect questions if filtered results are sparse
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

  return (
    <div className={`space-y-4 ${selectMode ? 'pb-24 md:pb-16' : ''}`}>
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Family Health Records</h1>
            {spacesSupported && spaces.length > 1 && activeSpace && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold">
                {!activeSpace.is_default && <Lock className="w-3 h-3" aria-hidden="true" />}
                {activeSpace.name}
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-500">
            Find any report, prescription, or medicine in seconds.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {visibleResults.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectMode((s) => !s);
                setSelectedIds([]);
              }}
              className={`min-h-11 px-3.5 rounded-xl border text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                selectMode
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              <CheckSquare className="w-4 h-4" aria-hidden="true" />
              <span>{selectMode ? 'Cancel' : 'Select'}</span>
            </button>
          )}
        </div>
      </div>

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
          <span className="shrink-0 font-semibold text-teal-700">Review &amp; Approve →</span>
        </Link>
      )}

      {/* Upcoming Visit Glance Banner */}
      {!hasFilters && nextVisitDoc && (
        <Link
          to={`/documents/${nextVisitDoc.id}`}
          className="flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-900 hover:bg-amber-100 transition-colors"
        >
          <CalendarClock className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span className="font-semibold tabular-nums shrink-0">
            Next visit: {formatDocDate(nextVisitDoc.follow_up_date ?? null)}
          </span>
          <span className="truncate text-slate-700">
            · {nextVisitDoc.member_name}
            {nextVisitDoc.doctor_name || nextVisitDoc.clinic_name
              ? ` · ${nextVisitDoc.doctor_name || nextVisitDoc.clinic_name}`
              : ''}
          </span>
        </Link>
      )}

      {/* Sticky Unified Search Bar + Family Strip */}
      <div className="sticky top-0 z-20 -mx-4 px-4 sm:mx-0 sm:px-0 py-2 bg-slate-50/95 backdrop-blur space-y-2.5">
        <div className="flex items-center gap-1.5 rounded-2xl border border-slate-300 bg-white pl-3.5 pr-1.5 py-1.5 shadow-xs focus-within:border-teal-700 focus-within:ring-2 focus-within:ring-teal-600/20">
          <Search className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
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
              className="min-w-11 min-h-11 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAdvanced((s) => !s)}
            aria-expanded={showAdvanced}
            className={`shrink-0 min-h-10 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              showAdvanced || activeFilterCount > 0
                ? 'bg-teal-50 text-teal-900 border-teal-300'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
          </button>
          {aiReady && filters.query.trim().length >= 3 && !isOffline && (
            <button
              type="button"
              disabled={askingAi}
              onClick={() => void handleAskAi()}
              className="shrink-0 min-h-10 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              title="Answer using only matching records with clickable citations"
            >
              {askingAi ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Ask AI</span>
            </button>
          )}
        </div>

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

        {!showAdvanced &&
          (filters.docType || filters.condition || filters.testTag || filters.dateFrom || filters.dateTo) && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {filters.docType && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, docType: null }))}
                  className="shrink-0 min-h-10 px-3 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  {DOC_TYPE_SHORT[filters.docType]}
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {filters.condition && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, condition: null }))}
                  className="shrink-0 min-h-10 px-3 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  {filters.condition}
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {filters.testTag && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, testTag: null }))}
                  className="shrink-0 min-h-10 px-3 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  Test: {filters.testTag}
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {(filters.dateFrom || filters.dateTo) && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, dateFrom: null, dateTo: null }))}
                  className="shrink-0 min-h-10 px-3 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-xs font-medium inline-flex items-center gap-1 cursor-pointer tabular-nums"
                >
                  {filters.dateFrom || 'Any'} → {filters.dateTo || 'Now'}
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

        {(isOffline || pinnedDocIds.size > 0) && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setOfflineOnly((v) => !v)}
              aria-pressed={offlineOnly}
              className={`shrink-0 min-h-11 px-3.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                offlineOnly
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
              Saved on this device ({pinnedDocIds.size})
            </button>
          </div>
        )}

        {!hasFilters && !loading && results.length === 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[11px] text-slate-400 shrink-0 mr-1">Try:</span>
            {QUICK_PROMPTS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, query: chip.query }))}
                className="shrink-0 px-2.5 py-1 rounded-full bg-white border border-slate-200 hover:border-teal-300 text-[11px] font-medium text-slate-600 cursor-pointer"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Screen-reader live result count */}
      {!loading && (
        <div className="sr-only" aria-live="polite">
          Showing {visibleResults.length} {visibleResults.length === 1 ? 'report' : 'reports'}
        </div>
      )}

      {/* Offline / Intent Info Row */}
      {(usedOffline || (parsedQuery && (parsedQuery.inferredMemberName || parsedQuery.displayTokens.length > 0))) &&
        !loading && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {usedOffline && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 font-medium">
                <WifiOff className="w-3 h-3" /> Searching saved offline reports
              </span>
            )}
            {parsedQuery?.inferredMemberName && !filters.memberId && (
              <span className="px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-900 font-medium">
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
                    className="inline-block mr-1 px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700 font-medium"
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
        <section className="rounded-2xl border border-teal-200 bg-teal-50 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-900">
              <Sparkles className="w-4 h-4 text-teal-700" aria-hidden="true" />
              Answer from Your Saved Reports
            </div>
            <button
              type="button"
              onClick={() => {
                setAiAnswer(null);
                setAiError(null);
              }}
              className="min-w-10 min-h-10 rounded-lg hover:bg-black/5 flex items-center justify-center text-teal-800 cursor-pointer"
              aria-label="Close AI answer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {askingAi && (
            <div className="flex items-center gap-2 text-xs text-teal-900">
              <Loader2 className="w-4 h-4 animate-spin" />
              Checking matching records and medicines…
            </div>
          )}

          {aiError && <p className="text-xs text-rose-800">{aiError}</p>}

          {aiAnswer && (
            <>
              <p className="text-sm text-slate-900 leading-relaxed">{aiAnswer.answer}</p>
              {aiAnswer.citations.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {aiAnswer.citations.map((cit) => (
                    <Link
                      key={`${cit.type}-${cit.id}`}
                      to={cit.type === 'document' ? `/documents/${cit.id}` : '/medicines'}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-teal-200 text-teal-900 text-[11px] font-medium hover:border-teal-400"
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
              <p className="text-[11px] text-slate-500">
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
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 uppercase tracking-wide">
              <Pill className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              Matching Medicines ({matchedMeds.length})
            </div>
            <Link to="/medicines" className="text-xs font-medium text-teal-700 hover:underline">
              Open Meds
            </Link>
          </div>
          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {matchedMeds.slice(0, 8).map((med) => (
              <Link
                key={med.id}
                to="/medicines"
                className={`shrink-0 min-w-[185px] max-w-[240px] rounded-xl border p-3 bg-white hover:border-teal-300 transition-colors ${
                  med.active ? 'border-slate-200' : 'border-dashed border-slate-300 opacity-75'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-slate-900 truncate">
                    {med.brand_name}
                  </span>
                  {!med.active && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                      Past
                    </span>
                  )}
                </div>
                {med.generic_salt && (
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">{med.generic_salt}</p>
                )}
                <div className="flex flex-wrap items-center gap-1 mt-1.5 text-[10px] text-slate-600">
                  <span>{memberNameById.get(med.member_id) ?? 'Family'}</span>
                  <span>·</span>
                  <span>{MEDICINE_FORM_LABEL[med.form] ?? med.form}</span>
                  {med.timing.length > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-teal-700 font-medium capitalize">
                        {med.timing.join('/')}
                      </span>
                    </>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Lab Trend Sparkline Card */}
      {trends.length > 0 && <LabTrendCard trends={trends} />}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Results */}
      {loading ? (
        <div className="space-y-3" aria-label="Loading records">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 animate-pulse"
            >
              <div className="flex items-center gap-2">
                <div className="h-5 w-12 rounded-md bg-slate-200/70" />
                <div className="h-4 w-28 rounded bg-slate-200/70" />
                <div className="h-4 w-20 rounded bg-slate-200/70" />
              </div>
              <div className="h-5 w-2/3 rounded bg-slate-200/70" />
              <div className="flex gap-2">
                <div className="h-5 w-16 rounded-full bg-slate-100" />
                <div className="h-5 w-20 rounded-full bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : visibleResults.length > 0 ? (
        <div className="space-y-6">
          {monthGroups.map((group, groupIdx) => (
            <section key={group.key} className="space-y-2.5">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {group.label}
                </h2>
                <div className="h-px flex-1 bg-slate-200" />
              </div>
              <div className="space-y-3">
                {group.docs.map((doc, idx) => (
                  <DocumentCard
                    key={doc.id}
                    doc={doc}
                    highlightLatest={Boolean(parsedQuery?.wantsLatest && groupIdx === 0 && idx === 0)}
                    isOfflineSaved={pinnedDocIds.has(doc.id)}
                    selectable={selectMode}
                    selected={selectedIds.includes(doc.id)}
                    onToggleSelect={toggleSelect}
                    onShare={(target) => {
                      setShareDocs([target]);
                      setShareOpen(true);
                    }}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : matchedMeds.length > 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 text-xs text-slate-600 flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-teal-700 shrink-0" />
          <span>No matching reports found, but matching medicines are shown above.</span>
        </div>
      ) : members.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-3">
          <Users className="w-10 h-10 text-teal-700 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">Add your first family member</h2>
          <p className="text-sm text-slate-500 max-w-sm mx-auto">
            Add nicknames like &ldquo;Papa&rdquo; or &ldquo;Mom&rdquo; so finding their reports is easy.
          </p>
          <Link
            to="/members"
            className="inline-flex min-h-11 px-4 items-center gap-2 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800"
          >
            <Users className="w-4 h-4" /> Go to Family
          </Link>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-3">
          <Search className="w-10 h-10 text-slate-300 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">
            {offlineOnly
              ? 'No matching reports saved on this device'
              : hasFilters
                ? 'No matching reports'
                : 'No reports saved yet'}
          </h2>
          <p className="text-sm text-slate-500 max-w-sm mx-auto">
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
              className="inline-flex min-h-11 px-4 items-center rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Clear search &amp; filters
            </button>
          ) : (
            <Link
              to="/upload"
              className="inline-flex min-h-11 px-4 items-center gap-2 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800"
            >
              <PlusCircle className="w-4 h-4" /> Add first report
            </Link>
          )}
        </div>
      )}

      {/* Multi-Select Floating Action Bar */}
      {selectMode && visibleResults.length > 0 && (
        <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-slate-900 tabular-nums shrink-0">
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
              className="text-xs font-medium text-teal-700 hover:underline cursor-pointer shrink-0"
            >
              {selectedDocs.length === visibleResults.length ? 'Clear' : 'Select All'}
            </button>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={bulkDownloading || selectedDocs.length === 0}
              onClick={() => void handleBulkDownload()}
              className="min-h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
              className="min-h-10 px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
