import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  CalendarClock,
  CalendarPlus,
  Camera,
  Check,
  BarChart3,
  CheckSquare,
  Download,
  FileText,
  Globe,
  Loader2,
  Lock,
  Paperclip,
  Pill,
  Pin,
  PinOff,
  Search,
  Send,
  Share2,
  Sparkles,
  Stethoscope,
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
import {
  AI_SETTINGS_CHANGE_EVENT,
  getAiSettings,
  isAiExtractorConfigured,
} from '../lib/aiSettings';
import { downloadFollowUpIcs } from '../lib/calendar';
import { DOC_TYPE_SHORT, FOOD_NOTE_LABEL, MEDICINE_FORM_LABEL } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { formatDateDivider, getDocTitle } from '../lib/hubData';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
import { pinDocumentOffline, unpinDocumentOffline } from '../lib/offlineCache';
import { getHomePins, PIN_CHANGE_EVENT, togglePinnedDoc } from '../lib/pins';
import {
  BUBBLE_IN,
  PANEL_EXPAND,
  SPRING_ICON_PRESS,
  SPRING_SNAPPY,
  SPRING_TAB,
} from '../lib/motion';
import { formatDocDate } from '../lib/search';
import { downloadFilesToDevice } from '../lib/share';
import { inferDocVisibility } from '../lib/spaces';
import { askVaultAi, type VaultCitation } from '../lib/vaultQa';
import type { DocType, SearchDocumentRow } from '../lib/types';

type ThreadId = 'hospital' | 'all' | string; // 'hospital' | 'all' | member.id

interface ChatReply {
  id: string;
  question: string;
  answer: string;
  citations: VaultCitation[];
  time: string;
}

const PAGE_SIZE = 25;

export function ChatHubPage() {
  const navigate = useNavigate();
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
  const [listQuery, setListQuery] = useState('');
  const [activeThread, setActiveThread] = useState<ThreadId | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [chatFilterType, setChatFilterType] = useState<DocType | null>(null);
  const [showThreadSearch, setShowThreadSearch] = useState(false);

  // Multi-select & bulk share/download
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDownloading, setBulkDownloading] = useState(false);

  // AI settings reactivity
  const [aiReady, setAiReady] = useState<boolean>(() => isAiExtractorConfigured(getAiSettings()));
  useEffect(() => {
    const sync = () => setAiReady(isAiExtractorConfigured(getAiSettings()));
    window.addEventListener(AI_SETTINGS_CHANGE_EVENT, sync);
    return () => window.removeEventListener(AI_SETTINGS_CHANGE_EVENT, sync);
  }, []);

  // Contact Info Sheet (just like tapping a contact name in WhatsApp!)
  const [infoOpen, setInfoOpen] = useState(false);

  // Inline Q&A messages inside the current chat thread
  const [inputText, setInputText] = useState('');
  const [asking, setAsking] = useState(false);
  const [repliesByThread, setRepliesByThread] = useState<Record<string, ChatReply[]>>({});

  // Share modal
  const [shareDocs, setShareDocs] = useState<SearchDocumentRow[]>([]);
  const [shareOpen, setShareOpen] = useState(false);

  const threadEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sync = () => setHomePins(getHomePins(user?.id));
    sync();
    window.addEventListener(PIN_CHANGE_EVENT, sync);
    return () => window.removeEventListener(PIN_CHANGE_EVENT, sync);
  }, [user?.id]);

  // Default to first family chat on desktop wide screen
  useEffect(() => {
    if (activeThread !== null) return;
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setActiveThread(members[0]?.id ?? 'all');
    }
  }, [members, activeThread]);

  const activeDocs = useMemo(() => recentDocs.filter((d) => !d.deleted_at), [recentDocs]);
  const memberNameById = useMemo(
    () => new Map(members.map((m) => [m.id, m.full_name])),
    [members],
  );

  const hospitalPinIds = useMemo(
    () => new Set<string>([...homePins.docIds, ...Array.from(pinnedDocIds)]),
    [homePins.docIds, pinnedDocIds],
  );

  const activeMember = useMemo(
    () =>
      activeThread && activeThread !== 'hospital' && activeThread !== 'all'
        ? members.find((m) => m.id === activeThread) ?? null
        : null,
    [activeThread, members],
  );

  // Base pool for unified search inside the active chat thread
  const threadBaseDocs = useMemo(() => {
    if (activeThread === 'hospital') {
      return activeDocs.filter((d) => hospitalPinIds.has(d.id));
    }
    return activeDocs;
  }, [activeThread, activeDocs, hospitalPinIds]);

  const search = useVaultSearch({
    baseDocs: threadBaseDocs,
    members,
    medicines,
    isOffline,
    docsVersion,
    scopedMemberId: activeMember?.id ?? null,
  });

  const nextVisitDoc = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const in30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const pool = activeMember
      ? activeDocs.filter((d) => d.member_id === activeMember.id)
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
  }, [activeDocs, activeMember]);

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

  // Build chat list rows
  const chatList = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    const hospitalDocs = activeDocs.filter((d) => hospitalPinIds.has(d.id));
    const rows: Array<{
      id: ThreadId;
      title: string;
      subtitle: string;
      dateLabel: string;
      count: number;
      isSpecial?: 'hospital' | 'all';
    }> = [];

    if (hospitalDocs.length > 0 && (!q || 'hospital pins offline'.includes(q))) {
      const latest = hospitalDocs[0]!;
      rows.push({
        id: 'hospital',
        title: 'Hospital Pins',
        subtitle: getDocTitle(latest),
        dateLabel: formatDocDate(latest.doc_date),
        count: hospitalDocs.length,
        isSpecial: 'hospital',
      });
    }

    if (!q || 'all family'.includes(q)) {
      const latest = activeDocs[0];
      rows.push({
        id: 'all',
        title: 'All Family',
        subtitle: latest ? `${latest.member_name}: ${getDocTitle(latest)}` : 'No reports yet',
        dateLabel: latest ? formatDocDate(latest.doc_date) : '',
        count: activeDocs.length,
        isSpecial: 'all',
      });
    }

    for (const m of members) {
      if (q && !m.full_name.toLowerCase().includes(q) && !(m.aliases ?? []).some((a) => a.toLowerCase().includes(q))) {
        continue;
      }
      const mDocs = activeDocs.filter((d) => d.member_id === m.id);
      const latest = mDocs[0];
      rows.push({
        id: m.id,
        title: m.full_name,
        subtitle: latest
          ? `${DOC_TYPE_SHORT[latest.doc_type]} · ${getDocTitle(latest)}`
          : 'Tap to add first report',
        dateLabel: latest ? formatDocDate(latest.doc_date) : '',
        count: mDocs.length,
      });
    }

    return rows;
  }, [activeDocs, members, hospitalPinIds, listQuery]);

  // Thread documents (chronological oldest → newest like WhatsApp, capped at PAGE_SIZE)
  const allThreadDocs = useMemo(() => {
    if (!activeThread) return [];
    let list = search.hasFilters ? search.results : activeDocs;
    if (activeThread === 'hospital') {
      list = list.filter((d) => hospitalPinIds.has(d.id));
    } else if (activeThread !== 'all') {
      list = list.filter((d) => d.member_id === activeThread);
    }
    if (chatFilterType) {
      list = list.filter((d) => d.doc_type === chatFilterType);
    }
    return list; // newest first
  }, [activeThread, activeDocs, hospitalPinIds, chatFilterType, search.hasFilters, search.results]);

  const selectedDocs = useMemo(
    () => allThreadDocs.filter((d) => selectedIds.includes(d.id)),
    [allThreadDocs, selectedIds],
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

  const displayedThreadDocs = useMemo(
    () => allThreadDocs.slice(0, visibleLimit).reverse(), // display oldest-at-top like WhatsApp
    [allThreadDocs, visibleLimit],
  );
  const hasOlder = allThreadDocs.length > visibleLimit;

  // Group displayed docs by date divider
  const threadDateGroups = useMemo(() => {
    const out: Array<{ divider: string; docs: SearchDocumentRow[] }> = [];
    for (const doc of displayedThreadDocs) {
      const div = formatDateDivider(doc.doc_date);
      const last = out[out.length - 1];
      if (!last || last.divider !== div) {
        out.push({ divider: div, docs: [doc] });
      } else {
        last.docs.push(doc);
      }
    }
    return out;
  }, [displayedThreadDocs]);

  const memberMeds = useMemo(
    () =>
      activeMember
        ? medicines.filter((m) => m.member_id === activeMember.id && m.active)
        : medicines.filter((m) => m.active),
    [activeMember, medicines],
  );

  const threadReplies = activeThread ? repliesByThread[activeThread] ?? [] : [];

  const handleOpenThread = (id: ThreadId) => {
    setActiveThread(id);
    setVisibleLimit(PAGE_SIZE);
    setChatFilterType(null);
    setInfoOpen(false);
    setSelectMode(false);
    setSelectedIds([]);
    search.resetFilters();
    search.clearAi();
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
      } catch {
        // still pinned to Home
      }
    }
    toast({ message: 'Pinned for hospital visits.', tone: 'success' });
  };

  const handleSendQuestion = async (e: FormEvent) => {
    e.preventDefault();
    const q = inputText.trim();
    if (!q || !activeThread || asking) return;
    setInputText('');
    setAsking(true);

    const timeLabel = new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });

    try {
      // Try grounded AI when online & configured; otherwise give fast local match reply
      if (!isOffline && aiReady) {
        const res = await askVaultAi(q, {
          members: activeMember ? [activeMember] : members,
          documents: allThreadDocs.slice(0, 40),
          medicines: memberMeds,
        });
        setRepliesByThread((prev) => ({
          ...prev,
          [activeThread]: [
            ...(prev[activeThread] ?? []),
            { id: `${Date.now()}`, question: q, answer: res.answer, citations: res.citations, time: timeLabel },
          ],
        }));
      } else {
        const lower = q.toLowerCase();
        const matches = allThreadDocs
          .filter((d) =>
            [
              getDocTitle(d),
              DOC_TYPE_SHORT[d.doc_type],
              d.doctor_name,
              d.note,
              d.ai_summary,
              ...d.condition_tags,
              ...d.test_tags,
              ...(d.lab_values ?? []).map((lv) => `${lv.test} ${lv.value}`),
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase()
              .includes(lower),
          )
          .slice(0, 5);
        setRepliesByThread((prev) => ({
          ...prev,
          [activeThread]: [
            ...(prev[activeThread] ?? []),
            {
              id: `${Date.now()}`,
              question: q,
              answer:
                matches.length > 0
                  ? `Found ${matches.length} matching ${matches.length === 1 ? 'report' : 'reports'} in this chat:`
                  : 'No matching reports found in this chat. Try a simpler word like "sugar", "eye", or "lab".',
              citations: matches.map((m) => ({
                type: 'document' as const,
                id: m.id,
                label: `${formatDocDate(m.doc_date)} · ${getDocTitle(m)}`,
              })),
              time: timeLabel,
            },
          ],
        }));
      }
      requestAnimationFrame(() => threadEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
    } catch (err) {
      toast({ message: toFriendlyErrorMessage(err, 'Could not answer right now.'), tone: 'error' });
    } finally {
      setAsking(false);
    }
  };

  const uploadUrl = activeMember ? `/upload?member=${activeMember.id}` : '/upload';
  const threadTitle =
    activeThread === 'hospital'
      ? 'Hospital Pins'
      : activeThread === 'all'
        ? 'All Family'
        : activeMember?.full_name ?? 'Select a chat';

  return (
    <div className="w-full h-[calc(100dvh-3.75rem)] md:h-[100dvh] bg-[var(--vm-surface)] overflow-hidden">
      <div className="grid grid-cols-1 lg:grid-cols-[316px_1fr] h-full overflow-hidden">
        {/* LEFT: Family Chat List (WhatsApp Home) */}
        <aside
          className={`flex flex-col border-r border-[var(--vm-border)] bg-[var(--vm-surface)] h-full min-h-0 ${
            activeThread ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {isAdmin && pendingRequestCount > 0 && (
            <Link
              to="/settings?section=family"
              className="m-3 mb-0 flex items-center justify-between gap-2 rounded-xl border border-teal-300 bg-teal-50 px-3 py-2 text-xs text-teal-900 hover:bg-teal-100 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold min-w-0">
                <Users className="w-3.5 h-3.5 shrink-0 text-teal-700" aria-hidden="true" />
                <span className="truncate">
                  {pendingRequestCount} waiting for access
                </span>
              </span>
              <span className="shrink-0 font-semibold text-teal-700 whitespace-nowrap">Review →</span>
            </Link>
          )}
          <div className="p-4 border-b border-[var(--vm-border)] space-y-3 bg-[var(--vm-surface)]">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-xl font-bold text-[var(--vm-text)]">Family Chats</h1>
              <Link
                to="/members"
                className="min-h-9 px-2.5 rounded-xl bg-[var(--vm-subtle)] hover:bg-[var(--vm-subtle-hover)] text-xs font-semibold text-[var(--vm-text-secondary)] inline-flex items-center"
              >
                + Person
              </Link>
            </div>
            <div className="relative">
              <Search
                className="w-4 h-4 text-[var(--vm-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={listQuery}
                onChange={(e) => setListQuery(e.target.value)}
                placeholder="Search family…"
                aria-label="Search family chats"
                className="w-full min-h-10 rounded-full border border-[var(--vm-border)] bg-[var(--vm-subtle)] pl-9 pr-3 text-sm"
              />
            </div>
          </div>

          <div className="px-2 py-1.5 flex-1 overflow-y-auto space-y-1">
            {chatList.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--vm-text-muted)]">
                No family chats match your search.
              </div>
            ) : (
              chatList.map((row) => {
                const selected = activeThread === row.id;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => handleOpenThread(row.id)}
                    className={`relative w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-left cursor-pointer transition-colors ${
                      selected ? '' : 'hover:bg-[var(--vm-subtle)]'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="chat-active-row"
                        transition={SPRING_TAB}
                        className="absolute inset-0 rounded-xl bg-[var(--vm-subtle)] border border-[var(--vm-border)] -z-0"
                        aria-hidden="true"
                      />
                    )}
                    {row.isSpecial === 'hospital' ? (
                      <div className="relative z-10 w-12 h-12 rounded-full bg-[var(--vm-emerald-bg)] border border-[var(--vm-emerald-border)] text-[var(--vm-emerald-fg)] flex items-center justify-center shrink-0">
                        <Pin className="w-5 h-5" aria-hidden="true" />
                      </div>
                    ) : row.isSpecial === 'all' ? (
                      <div className="relative z-10 w-12 h-12 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5" aria-hidden="true" />
                      </div>
                    ) : (
                      <div
                        className={`relative z-10 w-12 h-12 rounded-full border text-sm font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(
                          row.id,
                        )}`}
                        aria-hidden="true"
                      >
                        {getMemberInitials(row.title)}
                      </div>
                    )}
                    <div className="relative z-10 min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--vm-text)] truncate">
                          {row.title}
                        </span>
                        {row.dateLabel && (
                          <span className="text-xs text-[var(--vm-text-muted)] tabular-nums shrink-0">
                            {row.dateLabel}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className="text-xs text-[var(--vm-text-muted)] truncate">
                          {row.subtitle}
                        </span>
                        {row.count > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] text-xs font-semibold tabular-nums shrink-0">
                            {row.count}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* RIGHT: Active WhatsApp-Style Thread */}
        <section
          className={`flex flex-col vm-chat-canvas h-full min-h-0 overflow-hidden ${
            activeThread ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {activeThread ? (
            <>
              {/* Solid Opaque Chat Top Bar (Tap name for Contact Info!) */}
              <div
                className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-b border-[var(--vm-border)] shrink-0"
                style={{ backgroundColor: 'var(--vm-surface)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setActiveThread(null)}
                    aria-label="Back to chats"
                    className="lg:hidden min-w-10 min-h-10 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-center text-[var(--vm-text-secondary)] cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setInfoOpen(true)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer rounded-xl py-1 px-1 hover:bg-[var(--vm-subtle)] transition-colors"
                  >
                    {activeThread === 'hospital' ? (
                      <div className="w-10 h-10 rounded-full bg-[var(--vm-emerald-bg)] border border-[var(--vm-emerald-border)] text-[var(--vm-emerald-fg)] flex items-center justify-center shrink-0">
                        <Pin className="w-4 h-4" />
                      </div>
                    ) : activeThread === 'all' ? (
                      <div className="w-10 h-10 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" />
                      </div>
                    ) : (
                      <div
                        className={`w-10 h-10 rounded-full border text-xs font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(
                          activeThread,
                        )}`}
                      >
                        {getMemberInitials(threadTitle)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[var(--vm-text)] truncate">
                        {threadTitle}
                      </div>
                      <div className="text-xs text-[var(--vm-text-muted)] truncate tabular-nums">
                        {allThreadDocs.length} {allThreadDocs.length === 1 ? 'report' : 'reports'} ·{' '}
                        {memberMeds.length} active {memberMeds.length === 1 ? 'med' : 'meds'} · tap for summary
                      </div>
                    </div>
                  </button>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowThreadSearch((s) => !s)}
                    aria-label="Search, filter & ask AI"
                    title="Search, filter & ask AI"
                    className={`min-w-10 min-h-10 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                      showThreadSearch || search.hasFilters
                        ? 'border-[var(--vm-accent)] bg-[var(--vm-accent-soft)] text-[var(--vm-accent-fg)]'
                        : 'border-[var(--vm-border)] bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] hover:bg-[var(--vm-subtle-hover)]'
                    }`}
                  >
                    <Search className="w-4 h-4" aria-hidden="true" />
                  </button>
                  {allThreadDocs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectMode((s) => !s);
                        setSelectedIds([]);
                      }}
                      aria-label={selectMode ? 'Cancel selection' : 'Select reports'}
                      title={selectMode ? 'Cancel selection' : 'Select reports'}
                      className={`min-w-10 min-h-10 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                        selectMode
                          ? 'border-[var(--vm-accent)] bg-[var(--vm-accent-soft)] text-[var(--vm-accent-fg)]'
                          : 'border-[var(--vm-border)] bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] hover:bg-[var(--vm-subtle-hover)]'
                      }`}
                    >
                      <CheckSquare className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  {activeMember && (
                    <Link
                      to={`/stats/${activeMember.id}`}
                      aria-label={`Lab stats for ${activeMember.full_name}`}
                      title={`Lab stats for ${activeMember.full_name}`}
                      className="min-w-10 min-h-10 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] hover:bg-[var(--vm-subtle-hover)] flex items-center justify-center shrink-0 transition-colors"
                    >
                      <BarChart3 className="w-4 h-4" aria-hidden="true" />
                    </Link>
                  )}
                  {activeMember && (
                    <Link
                      to={`/members/${activeMember.id}/visit`}
                      className="min-h-10 px-3 rounded-xl bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                    >
                      <Stethoscope className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">Show Doctor</span>
                    </Link>
                  )}
                </div>
              </div>

              {/* Search, Filter & Ask AI Drawer inside active Chat */}
              <AnimatePresence initial={false}>
                {(showThreadSearch || search.hasFilters || search.aiAnswer || search.aiError || search.askingAi) && (
                  <motion.div
                    key="chat-search-drawer"
                    initial={PANEL_EXPAND.initial}
                    animate={PANEL_EXPAND.animate}
                    exit={PANEL_EXPAND.exit}
                    transition={PANEL_EXPAND.transition}
                    className="px-3 sm:px-4 py-2.5 border-b border-[var(--vm-border)] bg-[var(--vm-surface)] space-y-2.5 shrink-0"
                  >
                  <VaultSearchBar
                    members={members}
                    filters={search.filters}
                    showAdvanced={search.showAdvanced}
                    activeFilterCount={search.activeFilterCount}
                    placeholder={`Search or ask AI in ${threadTitle}…`}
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
                    compact
                  />
                  <AskAiResultCard
                    asking={search.askingAi}
                    answer={search.aiAnswer}
                    error={search.aiError}
                    onClose={search.clearAi}
                  />
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Upcoming Visit Strip */}
              {!search.hasFilters && nextVisitDoc && nextVisitDoc.follow_up_date && (
                <div className="px-3 sm:px-4 py-2 border-b border-[var(--vm-amber-border)] bg-[var(--vm-amber-bg)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                  <span className="font-semibold text-[var(--vm-amber-fg)] inline-flex items-center gap-1.5 min-w-0 truncate">
                    <CalendarClock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      Follow-up: {nextVisitDoc.member_name} · {formatDocDate(nextVisitDoc.follow_up_date)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddCalendar(nextVisitDoc)}
                    className="min-h-8 px-2.5 rounded-lg border border-[var(--vm-amber-border)] bg-[var(--vm-surface)] text-xs font-semibold text-[var(--vm-text)] inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <CalendarPlus className="w-3.5 h-3.5 text-[var(--vm-amber-fg)]" /> Calendar
                  </button>
                </div>
              )}

              {/* 1-Tap Category Filter Strip (parity with Default Home & WhatsApp PC filter pills) */}
              {allThreadDocs.length > 0 && !search.hasFilters && (
                <div className="px-3 sm:px-4 py-2 border-b border-[var(--vm-border)] bg-[var(--vm-surface)]/95 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
                  {([null, 'lab', 'prescription', 'discharge', 'scan', 'bill', 'other'] as Array<DocType | null>).map(
                    (typeKey) => {
                      const active = chatFilterType === typeKey;
                      const label = typeKey ? DOC_TYPE_SHORT[typeKey] : 'All';
                      const count = typeKey
                        ? allThreadDocs.filter((d) => d.doc_type === typeKey).length
                        : allThreadDocs.length;
                      if (typeKey && count === 0) return null;
                      return (
                        <button
                          key={typeKey ?? 'all'}
                          type="button"
                          onClick={() => setChatFilterType(active && typeKey !== null ? null : typeKey)}
                          className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer border transition-colors tabular-nums ${
                            active
                              ? 'bg-[var(--vm-accent-soft)] border-[var(--vm-accent)] text-[var(--vm-accent-fg)]'
                              : 'bg-[var(--vm-subtle)] border-[var(--vm-border)] text-[var(--vm-text-secondary)] hover:text-[var(--vm-text)]'
                          }`}
                        >
                          {label} {count}
                        </button>
                      );
                    },
                  )}
                </div>
              )}

              {/* Active Media Type Chip if filtered via Contact Info */}
              {chatFilterType && (
                <div className="px-4 py-2 border-b border-[var(--vm-border)] bg-[var(--vm-surface)] flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--vm-accent-fg)]">
                    Showing only: {DOC_TYPE_SHORT[chatFilterType]}
                  </span>
                  <button
                    type="button"
                    onClick={() => setChatFilterType(null)}
                    className="text-[var(--vm-text-muted)] hover:text-[var(--vm-text)] font-medium cursor-pointer"
                  >
                    Show all
                  </button>
                </div>
              )}

              {/* Message Thread Scroll Area (true full-width WhatsApp PC canvas rhythm) */}
              <div className="flex-1 overflow-y-auto px-3 sm:px-6 lg:px-10 py-4">
                <div className="w-full space-y-2">
                {search.hasFilters && search.matchedMeds.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                    {search.matchedMeds.slice(0, 8).map((med) => (
                      <Link
                        key={med.id}
                        to="/medicines"
                        className="shrink-0 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] px-3 py-2 text-xs inline-flex items-center gap-1.5"
                      >
                        <Pill className="w-3.5 h-3.5 text-[var(--vm-accent-text)]" />
                        <span className="font-semibold text-[var(--vm-text)]">{med.brand_name}</span>
                      </Link>
                    ))}
                  </div>
                )}

                {search.hasFilters && search.trends.length > 0 && (
                  <LabTrendCard trends={search.trends} />
                )}

                {hasOlder && (
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
                      className="min-h-10 px-4 rounded-full bg-[var(--vm-surface)] border border-[var(--vm-border)] text-xs font-semibold text-[var(--vm-text-secondary)] hover:bg-[var(--vm-subtle)] cursor-pointer shadow-xs"
                    >
                      Show older reports ({allThreadDocs.length - visibleLimit} more)
                    </button>
                  </div>
                )}

                {threadDateGroups.length === 0 && threadReplies.length === 0 && (
                  <div className="py-12 text-center space-y-2 text-xs text-[var(--vm-text-muted)]">
                    <FileText className="w-9 h-9 mx-auto opacity-40" aria-hidden="true" />
                    <p className="font-medium text-[var(--vm-text)]">No reports in this chat yet</p>
                    <p>Tap the camera or clip button below to add the first report.</p>
                  </div>
                )}

                {threadDateGroups.map((group) => (
                  <div key={group.divider} className="space-y-2">
                    <div className="flex justify-center pt-2 pb-1">
                      <span className="px-3 py-1 rounded-lg bg-[var(--vm-surface)]/95 border border-[var(--vm-border)] text-[11px] font-semibold text-[var(--vm-text-muted)] tabular-nums shadow-xs">
                        {group.divider}
                      </span>
                    </div>

                    {group.docs.map((doc) => {
                      const firstImage = doc.files?.find((f) => f.mime_type?.startsWith('image/'));
                      const isPinned = hospitalPinIds.has(doc.id);
                      const isOfflineSaved = pinnedDocIds.has(doc.id);
                      const isChecked = selectedIds.includes(doc.id);
                      const vis = inferDocVisibility(doc);
                      const topLab = doc.lab_values?.[0];
                      const cleanSummary = doc.ai_summary
                        ?.replace(/\s*No medical advice\.?/gi, '')
                        .trim();
                      const visTitle =
                        vis === 'private'
                          ? 'Only Me'
                          : vis === 'space'
                            ? 'My Circle'
                            : 'Everyone';

                      return (
                        <div key={doc.id} className="flex justify-start">
                          <article
                            onClick={selectMode ? () => toggleSelect(doc.id) : undefined}
                            className={`group w-full max-w-[368px] rounded-[18px] rounded-tl-[5px] border overflow-hidden transition-colors shadow-sm ${
                              selectMode ? 'cursor-pointer' : ''
                            } ${
                              isChecked
                                ? 'border-[var(--vm-accent)] bg-[var(--vm-accent-soft)]'
                                : 'border-[var(--vm-border)] bg-[var(--vm-surface)] hover:border-[var(--vm-border-strong)]'
                            }`}
                          >
                            {selectMode && (
                              <div className="px-3 pt-2.5 flex items-center gap-2 text-xs font-semibold text-[var(--vm-accent-fg)]">
                                <span
                                  className={`w-4 h-4 rounded border flex items-center justify-center ${
                                    isChecked
                                      ? 'bg-[var(--vm-accent)] border-[var(--vm-accent)] text-[var(--vm-on-accent)]'
                                      : 'border-[var(--vm-border-strong)] bg-[var(--vm-surface)]'
                                  }`}
                                >
                                  {isChecked && <Check className="w-3 h-3" />}
                                </span>
                                <span>{isChecked ? 'Selected' : 'Tap to select'}</span>
                              </div>
                            )}

                            {/* WhatsApp-style full-bleed inner media preview OR compact doc strip */}
                            {firstImage ? (
                              <div className="relative p-1.5 pb-0">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/documents/${doc.id}`)}
                                  className="block w-full h-44 rounded-[13px] bg-[var(--vm-subtle)] overflow-hidden cursor-pointer relative"
                                  aria-label={`Open ${getDocTitle(doc)}`}
                                >
                                  <LazyReportImage
                                    path={firstImage.path}
                                    alt={getDocTitle(doc)}
                                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                                    fallback={
                                      <div className="w-full h-full flex items-center justify-center text-[var(--vm-text-muted)]">
                                        <FileText className="w-7 h-7 opacity-40" aria-hidden="true" />
                                      </div>
                                    }
                                  />
                                  <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/50 to-transparent" />
                                </button>
                                <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
                                  <span className="px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-sm text-white text-[11px] font-semibold tracking-tight">
                                    {DOC_TYPE_SHORT[doc.doc_type]}
                                  </span>
                                  <span
                                    className="w-6 h-6 rounded-full bg-black/50 backdrop-blur-sm text-white flex items-center justify-center"
                                    title={visTitle}
                                  >
                                    {vis === 'private' ? (
                                      <Lock className="w-3 h-3" aria-hidden="true" />
                                    ) : vis === 'space' ? (
                                      <Users className="w-3 h-3" aria-hidden="true" />
                                    ) : (
                                      <Globe className="w-3 h-3" aria-hidden="true" />
                                    )}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="mx-2.5 mt-2.5 px-3 py-2 rounded-xl bg-[var(--vm-subtle)] flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--vm-accent-fg)]">
                                  <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                                  {DOC_TYPE_SHORT[doc.doc_type]}
                                </span>
                                <span className="text-[var(--vm-text-muted)]" title={visTitle}>
                                  {vis === 'private' ? (
                                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                                  ) : vis === 'space' ? (
                                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                                  ) : (
                                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                                  )}
                                </span>
                              </div>
                            )}

                            {/* Calm Editorial Caption Body */}
                            <div className="px-3 pt-2.5 pb-2 space-y-1.5">
                              <Link to={`/documents/${doc.id}`} className="block space-y-1">
                                {(activeThread === 'all' || isOfflineSaved) && (
                                  <div className="flex items-center gap-2 text-[11px]">
                                    {activeThread === 'all' && (
                                      <span className="font-semibold text-[var(--vm-accent-text)]">
                                        {doc.member_name}
                                      </span>
                                    )}
                                    {isOfflineSaved && (
                                      <span className="inline-flex items-center gap-1 font-medium text-[var(--vm-emerald-fg)]">
                                        <WifiOff className="w-3 h-3" aria-hidden="true" /> Offline
                                      </span>
                                    )}
                                  </div>
                                )}
                                <div className="text-[14px] font-semibold text-[var(--vm-text)] leading-snug line-clamp-1">
                                  {getDocTitle(doc)}
                                </div>
                                {cleanSummary && (
                                  <p className="text-[12.5px] text-[var(--vm-text-secondary)] leading-relaxed line-clamp-2">
                                    {cleanSummary}
                                  </p>
                                )}
                                {topLab && (
                                  <div className="inline-flex items-center gap-1.5 mt-0.5 px-2.5 py-0.5 rounded-full bg-[var(--vm-subtle)] text-[11px] font-semibold tabular-nums text-[var(--vm-text)]">
                                    <span>{topLab.test}:</span>
                                    <span>
                                      {topLab.value}
                                      {topLab.unit ? ` ${topLab.unit}` : ''}
                                    </span>
                                    <LabFlagIcon flag={topLab.flag} />
                                  </div>
                                )}
                              </Link>

                              {/* Quiet WhatsApp-style footer */}
                              <div className="flex items-center justify-between gap-2 pt-1.5">
                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => void handleTogglePin(doc)}
                                    className={`h-7 px-2 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                      isPinned
                                        ? 'bg-[var(--vm-emerald-bg)] text-[var(--vm-emerald-fg)]'
                                        : 'text-[var(--vm-text-muted)] hover:bg-[var(--vm-subtle)] hover:text-[var(--vm-text)]'
                                    }`}
                                  >
                                    {isPinned ? (
                                      <PinOff className="w-3 h-3" aria-hidden="true" />
                                    ) : (
                                      <Pin className="w-3 h-3" aria-hidden="true" />
                                    )}
                                    <span>{isPinned ? 'Pinned' : 'Pin'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setShareDocs([doc]);
                                      setShareOpen(true);
                                    }}
                                    className="h-7 px-2 rounded-full text-[11px] font-semibold text-[var(--vm-text-muted)] hover:bg-[var(--vm-subtle)] hover:text-[var(--vm-text)] inline-flex items-center gap-1 cursor-pointer transition-colors"
                                  >
                                    <Share2 className="w-3 h-3" aria-hidden="true" />
                                    <span>Share</span>
                                  </button>
                                </div>
                                <span className="text-[11px] text-[var(--vm-text-muted)] tabular-nums">
                                  {doc.doc_date ? formatDocDate(doc.doc_date) : ''}
                                </span>
                              </div>
                            </div>
                          </article>
                        </div>
                      );
                    })}
                  </div>
                ))}

                {/* Inline Q&A Replies */}
                {threadReplies.map((rep) => (
                  <motion.div
                    key={rep.id}
                    initial={BUBBLE_IN.initial}
                    animate={BUBBLE_IN.animate}
                    transition={BUBBLE_IN.transition}
                    className="space-y-2"
                  >
                    <div className="flex justify-end">
                      <div className="max-w-[82%] rounded-2xl rounded-tr-md bg-[var(--vm-accent)] text-[var(--vm-on-accent)] px-3.5 py-2.5 text-sm shadow-xs">
                        {rep.question}
                      </div>
                    </div>
                    <div className="max-w-2xl rounded-2xl rounded-tl-md border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-3.5 space-y-2">
                      <div className="text-xs font-semibold text-[var(--vm-accent-fg)] inline-flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        VaultMed Answer
                      </div>
                      <p className="text-sm text-[var(--vm-text)] leading-relaxed">{rep.answer}</p>
                      {rep.citations.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {rep.citations.map((c) => (
                            <Link
                              key={`${c.type}-${c.id}`}
                              to={c.type === 'document' ? `/documents/${c.id}` : '/medicines'}
                              className="px-2.5 py-1 rounded-full bg-[var(--vm-surface)] border border-[var(--vm-accent-border)] text-xs font-semibold text-[var(--vm-accent-fg)]"
                            >
                              {c.label}
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  </motion.div>
                ))}

                <div ref={threadEndRef} />
                </div>
              </div>

              {/* Solid Opaque Bulk Action Bar OR WhatsApp-Style Input Bar */}
              {selectMode ? (
                <div
                  className="p-3 border-t border-[var(--vm-border)] flex flex-wrap items-center justify-between gap-2 shrink-0"
                  style={{ backgroundColor: 'var(--vm-surface)' }}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--vm-text)] tabular-nums">
                      {selectedIds.length} selected
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds(
                          selectedIds.length === displayedThreadDocs.length
                            ? []
                            : displayedThreadDocs.map((d) => d.id),
                        )
                      }
                      className="min-h-8 px-2.5 rounded-lg border border-[var(--vm-border)] bg-[var(--vm-subtle)] text-xs font-semibold text-[var(--vm-accent-fg)] cursor-pointer"
                    >
                      {selectedIds.length === displayedThreadDocs.length && displayedThreadDocs.length > 0
                        ? 'Clear'
                        : 'Select all'}
                    </button>
                  </div>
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
                      className="min-h-10 px-2.5 text-xs font-semibold text-[var(--vm-text-muted)] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
              <form
                onSubmit={(e) => void handleSendQuestion(e)}
                className="px-3 sm:px-4 pb-3 pt-1.5 shrink-0"
              >
                <div className="w-full flex items-center gap-1.5 rounded-full border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-sm px-2 py-1.5">
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={`Ask in ${threadTitle}…`}
                  aria-label="Ask about reports in this chat"
                  className="flex-1 min-w-0 min-h-10 bg-transparent px-3 text-sm text-[var(--vm-text)] placeholder:text-[var(--vm-text-muted)] focus:outline-none"
                />
                {inputText.trim() ? (
                  <motion.button
                    type="submit"
                    whileTap={SPRING_ICON_PRESS.whileTap}
                    transition={SPRING_SNAPPY}
                    disabled={asking}
                    aria-label="Send question"
                    className="w-11 h-11 rounded-full bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {asking ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Send className="w-5 h-5" aria-hidden="true" />
                    )}
                  </motion.button>
                ) : (
                  <>
                    <Link
                      to={uploadUrl}
                      aria-label="Attach PDF or file"
                      title="Attach PDF or file"
                      className="w-11 h-11 rounded-full bg-[var(--vm-subtle)] hover:bg-[var(--vm-subtle-hover)] text-[var(--vm-text-secondary)] flex items-center justify-center shrink-0"
                    >
                      <Paperclip className="w-5 h-5" aria-hidden="true" />
                    </Link>
                    <Link
                      to={uploadUrl}
                      aria-label="Add photo report"
                      title="Add photo report"
                      className="w-11 h-11 rounded-full bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] flex items-center justify-center shrink-0"
                    >
                      <Camera className="w-5 h-5" aria-hidden="true" />
                    </Link>
                  </>
                )}
                </div>
              </form>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center p-8 text-center text-sm text-[var(--vm-text-muted)]">
              Pick a family member on the left to view their reports.
            </div>
          )}
        </section>
      </div>

      {/* Contact Info Sheet (WhatsApp-style Meds / Media / Show Doctor) */}
      <SheetModal
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        ariaLabel={`${threadTitle} details`}
        variant="sheet"
        className="space-y-4 max-h-[82vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--vm-border)]">
          <h2 className="text-base font-bold text-[var(--vm-text)]">{threadTitle}</h2>
          <button
            type="button"
            onClick={() => setInfoOpen(false)}
            aria-label="Close"
            className="w-10 h-10 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-center text-[var(--vm-text-muted)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Media Filter Chips (like WhatsApp Media, Links & Docs) */}
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--vm-text-muted)]">
            Filter this chat
          </div>
          <div className="flex flex-wrap gap-2">
            {(['lab', 'prescription', 'scan', 'discharge', 'bill'] as DocType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setChatFilterType(t);
                  setInfoOpen(false);
                }}
                className={`min-h-10 px-3.5 rounded-full border text-xs font-semibold cursor-pointer ${
                  chatFilterType === t
                    ? 'bg-[var(--vm-accent)] text-[var(--vm-on-accent)] border-[var(--vm-accent)]'
                    : 'bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] border-[var(--vm-border)]'
                }`}
              >
                {DOC_TYPE_SHORT[t]}
              </button>
            ))}
          </div>
        </div>

        {/* Active Medicines */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--vm-text-muted)]">
              Active Medicines ({memberMeds.length})
            </span>
            <Link to="/medicines" className="text-xs font-semibold text-[var(--vm-accent-text)]">
              Manage
            </Link>
          </div>
          {memberMeds.length === 0 ? (
            <p className="text-xs text-[var(--vm-text-muted)]">No active medicines recorded.</p>
          ) : (
            <ul className="space-y-1.5">
              {memberMeds.slice(0, 8).map((med) => (
                <li
                  key={med.id}
                  className="rounded-xl border border-[var(--vm-border)] bg-[var(--vm-subtle)] px-3 py-2 text-xs"
                >
                  <div className="font-semibold text-[var(--vm-text)]">
                    {med.brand_name} {med.strength ?? ''}
                  </div>
                  <div className="text-[var(--vm-text-muted)]">
                    {MEDICINE_FORM_LABEL[med.form]}
                    {med.food_note !== 'none' ? ` · ${FOOD_NOTE_LABEL[med.food_note]}` : ''}
                    {med.timing.length > 0 ? ` · ${med.timing.join('/')}` : ''}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {activeMember && (
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Link
              to={`/members/${activeMember.id}`}
              onClick={() => setInfoOpen(false)}
              className="min-h-11 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] text-sm font-semibold text-[var(--vm-text)] inline-flex items-center justify-center"
            >
              Health Card
            </Link>
            <Link
              to={`/members/${activeMember.id}/visit`}
              onClick={() => setInfoOpen(false)}
              className="min-h-11 rounded-xl bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-sm font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Stethoscope className="w-4 h-4" /> Show Doctor
            </Link>
          </div>
        )}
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
