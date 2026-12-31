import { useEffect, useMemo, useState } from 'react';
import {
  AI_SETTINGS_CHANGE_EVENT,
  getAiSettings,
  isAiExtractorConfigured,
} from '../lib/aiSettings';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import {
  extractLabTrends,
  runUnifiedSearch,
  type ParsedNaturalQuery,
} from '../lib/queryEngine';
import type { MedicineRecord, Member, SearchDocumentRow, SearchFilters } from '../lib/types';
import { askVaultAi, type VaultQaAnswer } from '../lib/vaultQa';

export const EMPTY_SEARCH_FILTERS: SearchFilters = {
  query: '',
  memberId: null,
  docType: null,
  condition: null,
  testTag: null,
  dateFrom: null,
  dateTo: null,
};

interface UseVaultSearchArgs {
  baseDocs: SearchDocumentRow[];
  members: Member[];
  medicines: MedicineRecord[];
  isOffline: boolean;
  docsVersion: number;
  scopedMemberId?: string | null;
}

export function useVaultSearch({
  baseDocs,
  members,
  medicines,
  isOffline,
  docsVersion,
  scopedMemberId = null,
}: UseVaultSearchArgs) {
  const [filters, setFilters] = useState<SearchFilters>(EMPTY_SEARCH_FILTERS);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [results, setResults] = useState<SearchDocumentRow[]>(baseDocs);
  const [matchedMeds, setMatchedMeds] = useState<MedicineRecord[]>([]);
  const [parsedQuery, setParsedQuery] = useState<ParsedNaturalQuery | null>(null);
  const [usedOffline, setUsedOffline] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    const timer = setTimeout(() => setDebouncedQuery(filters.query), 180);
    return () => clearTimeout(timer);
  }, [filters.query]);

  useEffect(() => {
    setAiAnswer(null);
    setAiError(null);
  }, [debouncedQuery, scopedMemberId]);

  const effectiveMemberId = scopedMemberId ?? filters.memberId;

  const hasActiveSearchOrFilter = Boolean(
    debouncedQuery.trim() ||
      filters.memberId ||
      filters.docType ||
      filters.condition ||
      filters.testTag ||
      filters.dateFrom ||
      filters.dateTo,
  );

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
    scopedMemberId ? null : filters.memberId,
    filters.docType,
    filters.condition,
    filters.testTag,
    filters.dateFrom,
    filters.dateTo,
  ].filter(Boolean).length;

  useEffect(() => {
    setError(null);
    if (!hasActiveSearchOrFilter) {
      setResults(
        scopedMemberId ? baseDocs.filter((d) => d.member_id === scopedMemberId) : baseDocs,
      );
      setMatchedMeds([]);
      setParsedQuery(null);
      setUsedOffline(isOffline);
      setLoading(false);
      return;
    }

    let cancelled = false;
    if (results.length === 0) setLoading(true);

    const searchMembers = scopedMemberId
      ? members.filter((m) => m.id === scopedMemberId)
      : members;
    const searchDocs = scopedMemberId
      ? baseDocs.filter((d) => d.member_id === scopedMemberId)
      : baseDocs;
    const searchMeds = scopedMemberId
      ? medicines.filter((m) => m.member_id === scopedMemberId)
      : medicines;

    runUnifiedSearch(
      { ...filters, query: debouncedQuery, memberId: effectiveMemberId },
      searchMembers,
      searchDocs,
      searchMeds,
      isOffline,
    )
      .then((res) => {
        if (cancelled) return;
        const docs = scopedMemberId
          ? res.documents.filter((d) => d.member_id === scopedMemberId)
          : res.documents;
        setResults(docs);
        setMatchedMeds(
          scopedMemberId
            ? res.medicines.filter((m) => m.member_id === scopedMemberId)
            : res.medicines,
        );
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
    effectiveMemberId,
    scopedMemberId,
    members,
    medicines,
    isOffline,
    docsVersion,
    baseDocs,
  ]);

  const trends = useMemo(() => extractLabTrends(results), [results]);

  const handleAskAi = async (customQuestion?: string) => {
    const question = (customQuestion ?? filters.query).trim();
    if (!question || askingAi) return null;
    setAskingAi(true);
    setAiError(null);
    setAiAnswer(null);

    try {
      const scopedDocs = scopedMemberId
        ? baseDocs.filter((d) => d.member_id === scopedMemberId)
        : baseDocs;
      const scopedMeds = scopedMemberId
        ? medicines.filter((m) => m.member_id === scopedMemberId)
        : medicines;
      const docsContext = results.length > 0 ? results : scopedDocs;
      const medsContext = matchedMeds.length > 0 ? matchedMeds : scopedMeds;
      const answer = await askVaultAi(question, {
        members: scopedMemberId ? members.filter((m) => m.id === scopedMemberId) : members,
        documents: docsContext,
        medicines: medsContext,
      });
      setAiAnswer(answer);
      return answer;
    } catch (err) {
      setAiError(toFriendlyErrorMessage(err, 'Could not answer right now.'));
      return null;
    } finally {
      setAskingAi(false);
    }
  };

  const resetFilters = () => setFilters(EMPTY_SEARCH_FILTERS);
  const clearAi = () => {
    setAiAnswer(null);
    setAiError(null);
  };

  return {
    filters,
    setFilters,
    resetFilters,
    showAdvanced,
    setShowAdvanced,
    hasFilters,
    activeFilterCount,
    results,
    matchedMeds,
    parsedQuery,
    trends,
    usedOffline,
    loading,
    error,
    askingAi,
    aiAnswer,
    aiError,
    aiReady,
    handleAskAi,
    clearAi,
  };
}
