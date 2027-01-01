import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  Info,
  LayoutGrid,
  List,
  Lock,
  PanelLeft,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Share2,
  Stethoscope,
  Trash2,
  Upload,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { DocumentCard } from '../components/DocumentCard';
import { ShareModal } from '../components/ShareModal';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { DOC_TYPE_SHORT } from '../lib/constants';
import {
  buildSeedExplorerState,
  canMoveFolderTo,
  createFolderInState,
  deleteFolderInState,
  FOLDER_COLORS,
  getDescendantFolderIds,
  getDocDisplayTitle,
  getDocTotalBytes,
  getFolderBreadcrumbs,
  getFolderColorMeta,
  loadExplorerPreviewState,
  moveDocsInState,
  moveFolderInState,
  recolorFolderInState,
  renameDocInState,
  renameFolderInState,
  saveExplorerPreviewState,
  type ExplorerFolder,
  type ExplorerPreviewState,
  type FolderColorKey,
} from '../lib/explorerPreview';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { getMedicalTermExplanation } from '../lib/medicalGlossary';
import { pinDocumentOffline, unpinDocumentOffline } from '../lib/offlineCache';
import { getHomePins, PIN_CHANGE_EVENT, togglePinnedDoc } from '../lib/pins';
import { formatBytes, formatDocDate, groupDocumentsByMonth } from '../lib/search';
import { downloadFilesToDevice } from '../lib/share';
import { inferDocVisibility } from '../lib/spaces';
import { getSignedFileUrl } from '../lib/storage';
import { useFocusTrap } from '../lib/useFocusTrap';
import type { SearchDocumentRow } from '../lib/types';

type VirtualScope = 'root' | 'all' | 'pinned' | 'offline' | 'unfiled';
type ViewMode = 'details' | 'grid' | 'timeline';
type SortKey = 'date' | 'name' | 'size' | 'type';

interface LocationEntry {
  scope: VirtualScope;
  folderId: string | null;
}

type Selection =
  | { kind: 'doc'; id: string }
  | { kind: 'folder'; id: string }
  | null;

interface DragPayload {
  kind: 'doc' | 'folder';
  id: string;
}

export function FilesExplorerPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const {
    members,
    recentDocs,
    pinnedDocIds,
    isOffline,
    refreshPinnedIds,
  } = useVaultCache();

  const [state, setState] = useState<ExplorerPreviewState>(() =>
    loadExplorerPreviewState(user?.id, members, recentDocs),
  );
  const seededRef = useRef(false);

  // Sync initial seed once VaultCache finishes loading real members/docs
  useEffect(() => {
    if (!user?.id) return;
    if (seededRef.current) return;
    if (members.length === 0 && recentDocs.length === 0) return;
    seededRef.current = true;
    setState(loadExplorerPreviewState(user.id, members, recentDocs));
  }, [user?.id, members, recentDocs]);

  const updateState = (updater: (prev: ExplorerPreviewState) => ExplorerPreviewState) => {
    setState((prev) => {
      const next = updater(prev);
      saveExplorerPreviewState(user?.id, next);
      return next;
    });
  };

  // Navigation history (real Explorer Back / Forward / Up)
  const [history, setHistory] = useState<LocationEntry[]>([{ scope: 'root', folderId: null }]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const current = history[historyIdx] ?? { scope: 'root', folderId: null };

  const navigateTo = (next: LocationEntry) => {
    setSelection(null);
    setCheckedDocIds([]);
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIdx + 1);
      const last = sliced[sliced.length - 1];
      if (last && last.scope === next.scope && last.folderId === next.folderId) {
        return sliced;
      }
      return [...sliced, next];
    });
    setHistoryIdx((idx) => {
      const last = history[idx];
      if (last && last.scope === next.scope && last.folderId === next.folderId) return idx;
      return idx + 1;
    });
    setMobileSidebarOpen(false);
  };

  const canGoBack = historyIdx > 0;
  const canGoForward = historyIdx < history.length - 1;
  const goBackHistory = () => {
    if (!canGoBack) return;
    setHistoryIdx((i) => i - 1);
    setSelection(null);
    setCheckedDocIds([]);
  };
  const goForwardHistory = () => {
    if (!canGoForward) return;
    setHistoryIdx((i) => i + 1);
    setSelection(null);
    setCheckedDocIds([]);
  };

  const currentFolder = current.folderId
    ? state.folders.find((f) => f.id === current.folderId) ?? null
    : null;

  const breadcrumbs = useMemo(
    () => (current.folderId ? getFolderBreadcrumbs(state.folders, current.folderId) : []),
    [state.folders, current.folderId],
  );

  const goUp = () => {
    if (!currentFolder) return;
    if (currentFolder.parentId) {
      navigateTo({ scope: 'root', folderId: currentFolder.parentId });
    } else {
      navigateTo({ scope: 'root', folderId: null });
    }
  };

  // UI state
  const [viewMode, setViewMode] = useState<ViewMode>('details');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortAsc, setSortAsc] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(state.folders.filter((f) => f.parentId === null).map((f) => f.id)),
  );
  const [selection, setSelection] = useState<Selection>(null);
  const [checkedDocIds, setCheckedDocIds] = useState<string[]>([]);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dragPayload, setDragPayload] = useState<DragPayload | null>(null);
  const [homePins, setHomePins] = useState(() => getHomePins(user?.id));
  const [noticeOpen, setNoticeOpen] = useState(true);

  // Modals & Sharing
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderColor, setNewFolderColor] = useState<FolderColorKey>('accent');
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTargetFolderId, setMoveTargetFolderId] = useState<string | null>(null);
  const [moveSubject, setMoveSubject] = useState<{ docIds: string[]; folderId?: string } | null>(null);
  const [shareDocs, setShareDocs] = useState<SearchDocumentRow[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);

  const newFolderRef = useRef<HTMLDivElement>(null);
  const moveModalRef = useRef<HTMLDivElement>(null);
  useFocusTrap(newFolderOpen, newFolderRef);
  useFocusTrap(moveOpen, moveModalRef);

  useEffect(() => {
    const syncPins = () => setHomePins(getHomePins(user?.id));
    syncPins();
    window.addEventListener(PIN_CHANGE_EVENT, syncPins);
    return () => window.removeEventListener(PIN_CHANGE_EVENT, syncPins);
  }, [user?.id]);

  // Escape closes modals
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (newFolderOpen) setNewFolderOpen(false);
        else if (moveOpen) setMoveOpen(false);
        else if (mobileSidebarOpen) setMobileSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newFolderOpen, moveOpen, mobileSidebarOpen]);

  const activeDocs = useMemo(() => recentDocs.filter((d) => !d.deleted_at), [recentDocs]);
  const memberNameById = useMemo(
    () => new Map(members.map((m) => [m.id, m.full_name])),
    [members],
  );
  const folderIdSet = useMemo(() => new Set(state.folders.map((f) => f.id)), [state.folders]);

  const getDocFolderId = (docId: string): string | null => {
    const mapped = state.docFolderMap[docId];
    return mapped && folderIdSet.has(mapped) ? mapped : null;
  };

  // Recursive count of docs inside a folder subtree
  const docCountByFolder = useMemo(() => {
    const direct = new Map<string, number>();
    for (const d of activeDocs) {
      const fId = state.docFolderMap[d.id];
      if (fId && folderIdSet.has(fId)) {
        direct.set(fId, (direct.get(fId) ?? 0) + 1);
      }
    }
    const totals = new Map<string, number>();
    for (const f of state.folders) {
      const desc = getDescendantFolderIds(state.folders, f.id);
      let sum = 0;
      for (const id of desc) sum += direct.get(id) ?? 0;
      totals.set(f.id, sum);
    }
    return totals;
  }, [activeDocs, state.folders, state.docFolderMap, folderIdSet]);

  const unfiledCount = useMemo(
    () => activeDocs.filter((d) => getDocFolderId(d.id) === null).length,
    [activeDocs, state.docFolderMap, folderIdSet],
  );
  const pinnedHomeCount = useMemo(
    () => activeDocs.filter((d) => homePins.docIds.includes(d.id)).length,
    [activeDocs, homePins.docIds],
  );
  const offlineCount = useMemo(
    () => activeDocs.filter((d) => pinnedDocIds.has(d.id)).length,
    [activeDocs, pinnedDocIds],
  );

  // Filter items visible in the current location
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesQueryDoc = (doc: SearchDocumentRow, q: string) => {
    if (!q) return true;
    const title = getDocDisplayTitle(doc, state.docTitles).toLowerCase();
    return (
      title.includes(q) ||
      doc.member_name.toLowerCase().includes(q) ||
      (doc.doctor_name ?? '').toLowerCase().includes(q) ||
      (doc.clinic_name ?? '').toLowerCase().includes(q) ||
      (doc.note ?? '').toLowerCase().includes(q) ||
      DOC_TYPE_SHORT[doc.doc_type].toLowerCase().includes(q) ||
      doc.condition_tags.some((t) => t.toLowerCase().includes(q)) ||
      doc.test_tags.some((t) => t.toLowerCase().includes(q)) ||
      doc.medicine_tags.some((m) => m.name.toLowerCase().includes(q))
    );
  };

  const visibleFolders = useMemo(() => {
    if (current.scope !== 'root') return [];
    const base = state.folders.filter((f) => f.parentId === current.folderId);
    const filtered = normalizedQuery
      ? base.filter((f) => f.name.toLowerCase().includes(normalizedQuery))
      : base;
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
  }, [state.folders, current.scope, current.folderId, normalizedQuery]);

  const scopedDocsRaw = useMemo(() => {
    if (current.scope === 'all') return activeDocs;
    if (current.scope === 'pinned') return activeDocs.filter((d) => homePins.docIds.includes(d.id));
    if (current.scope === 'offline') return activeDocs.filter((d) => pinnedDocIds.has(d.id));
    if (current.scope === 'unfiled') return activeDocs.filter((d) => getDocFolderId(d.id) === null);
    return activeDocs.filter((d) => getDocFolderId(d.id) === current.folderId);
  }, [activeDocs, current.scope, current.folderId, state.docFolderMap, folderIdSet, homePins.docIds, pinnedDocIds]);

  const visibleDocs = useMemo(() => {
    const filtered = normalizedQuery
      ? scopedDocsRaw.filter((d) => matchesQueryDoc(d, normalizedQuery))
      : scopedDocsRaw;
    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'date') {
        cmp = (a.doc_date ?? a.created_at).localeCompare(b.doc_date ?? b.created_at);
      } else if (sortKey === 'name') {
        cmp = getDocDisplayTitle(a, state.docTitles).localeCompare(
          getDocDisplayTitle(b, state.docTitles),
        );
      } else if (sortKey === 'size') {
        cmp = getDocTotalBytes(a) - getDocTotalBytes(b);
      } else {
        cmp = a.doc_type.localeCompare(b.doc_type);
      }
      return sortAsc ? cmp : -cmp;
    });
    return sorted;
  }, [scopedDocsRaw, normalizedQuery, sortKey, sortAsc, state.docTitles]);

  const globalFallbackCount = useMemo(() => {
    if (!normalizedQuery || current.scope === 'all' || visibleDocs.length > 0) return 0;
    return activeDocs.filter((d) => matchesQueryDoc(d, normalizedQuery)).length;
  }, [normalizedQuery, current.scope, visibleDocs.length, activeDocs, state.docTitles]);

  const monthGroups = useMemo(() => groupDocumentsByMonth(visibleDocs), [visibleDocs]);

  const selectedDoc =
    selection?.kind === 'doc' ? activeDocs.find((d) => d.id === selection.id) ?? null : null;
  const selectedFolder =
    selection?.kind === 'folder'
      ? state.folders.find((f) => f.id === selection.id) ?? null
      : null;

  const selectedFolderDocs = useMemo(() => {
    if (!selectedFolder) return [];
    const desc = getDescendantFolderIds(state.folders, selectedFolder.id);
    return activeDocs.filter((d) => {
      const fId = state.docFolderMap[d.id];
      return Boolean(fId && desc.has(fId));
    });
  }, [selectedFolder, state.folders, activeDocs, state.docFolderMap]);

  const currentFolderTitle = useMemo(() => {
    if (current.scope === 'all') return 'All Files';
    if (current.scope === 'pinned') return 'Starred / Pinned';
    if (current.scope === 'offline') return 'Offline on Device';
    if (current.scope === 'unfiled') return 'Unfiled';
    return currentFolder?.name ?? 'My Files';
  }, [current.scope, currentFolder]);

  // Handlers
  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((a) => !a);
    } else {
      setSortKey(key);
      setSortAsc(key === 'name' || key === 'type');
    }
  };

  const handleCreateFolder = (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = createFolderInState(state, {
        name: newFolderName,
        parentId: current.scope === 'root' ? current.folderId : null,
        color: newFolderColor,
        memberId: currentFolder?.memberId ?? null,
      });
      updateState(() => res.state);
      if (current.folderId) {
        setExpandedIds((prev) => new Set([...prev, current.folderId!]));
      }
      setNewFolderName('');
      setNewFolderColor('accent');
      setNewFolderOpen(false);
      toast({ message: `Created folder "${res.folder.name}".`, tone: 'success' });
    } catch (err) {
      toast({ message: toFriendlyErrorMessage(err, 'Could not create folder.'), tone: 'error' });
    }
  };

  const handleDeleteFolder = (folder: ExplorerFolder) => {
    updateState((prev) => deleteFolderInState(prev, folder.id));
    if (selection?.kind === 'folder' && selection.id === folder.id) {
      setSelection(null);
    }
    if (current.folderId === folder.id) {
      navigateTo({ scope: 'root', folderId: folder.parentId });
    }
    toast({
      message: `Removed folder "${folder.name}". Reports moved safely up.`,
      tone: 'info',
    });
  };

  const handleResetPreview = () => {
    const fresh = buildSeedExplorerState(members, activeDocs);
    updateState(() => fresh);
    setExpandedIds(new Set(fresh.folders.filter((f) => f.parentId === null).map((f) => f.id)));
    navigateTo({ scope: 'root', folderId: null });
    toast({ message: 'Preview folders reset.', tone: 'info' });
  };

  const openMoveModal = (subject: { docIds: string[]; folderId?: string }) => {
    setMoveSubject(subject);
    setMoveTargetFolderId(current.scope === 'root' ? current.folderId : null);
    setMoveOpen(true);
  };

  const handleConfirmMove = () => {
    if (!moveSubject) return;
    if (moveSubject.folderId) {
      if (!canMoveFolderTo(state.folders, moveSubject.folderId, moveTargetFolderId)) {
        toast({ message: 'Cannot move a folder inside itself or past max depth.', tone: 'error' });
        return;
      }
      updateState((prev) => moveFolderInState(prev, moveSubject.folderId!, moveTargetFolderId));
      toast({ message: 'Folder moved.', tone: 'success' });
    } else if (moveSubject.docIds.length > 0) {
      updateState((prev) => moveDocsInState(prev, moveSubject.docIds, moveTargetFolderId));
      setCheckedDocIds([]);
      const targetName = moveTargetFolderId
        ? state.folders.find((f) => f.id === moveTargetFolderId)?.name ?? 'folder'
        : 'My Files';
      toast({
        message: `Moved ${moveSubject.docIds.length} ${
          moveSubject.docIds.length === 1 ? 'report' : 'reports'
        } to ${targetName}.`,
        tone: 'success',
      });
    }
    setMoveOpen(false);
    setMoveSubject(null);
  };

  // Drag-and-drop helpers
  const startDrag = (e: DragEvent, payload: DragPayload) => {
    setDragPayload(payload);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-vaultmed-item', JSON.stringify(payload));
  };

  const handleDropOnFolder = (e: DragEvent, targetFolderId: string | null) => {
    e.preventDefault();
    setDragOverId(null);
    let payload: DragPayload | null = dragPayload;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData('application/x-vaultmed-item');
        if (raw) payload = JSON.parse(raw) as DragPayload;
      } catch {
        payload = null;
      }
    }
    setDragPayload(null);
    if (!payload) return;

    if (payload.kind === 'doc') {
      const ids = checkedDocIds.includes(payload.id) ? checkedDocIds : [payload.id];
      updateState((prev) => moveDocsInState(prev, ids, targetFolderId));
      setCheckedDocIds([]);
      const label = targetFolderId
        ? state.folders.find((f) => f.id === targetFolderId)?.name ?? 'folder'
        : 'My Files';
      toast({
        message: `Moved ${ids.length} ${ids.length === 1 ? 'report' : 'reports'} to ${label}.`,
        tone: 'success',
      });
    } else if (payload.kind === 'folder') {
      if (!canMoveFolderTo(state.folders, payload.id, targetFolderId)) {
        toast({ message: 'Cannot move a folder into itself.', tone: 'error' });
        return;
      }
      updateState((prev) => moveFolderInState(prev, payload.id, targetFolderId));
      toast({ message: 'Folder moved.', tone: 'success' });
    }
  };

  const handleToggleOfflineDoc = async (doc: SearchDocumentRow) => {
    if (!user?.id) return;
    setPinBusy(true);
    try {
      if (pinnedDocIds.has(doc.id)) {
        await unpinDocumentOffline(doc.id, user.id);
        void refreshPinnedIds();
        toast({ message: 'Removed offline copy.', tone: 'info' });
      } else {
        await pinDocumentOffline(doc, user.id);
        void refreshPinnedIds();
        toast({ message: 'Saved encrypted offline!', tone: 'success' });
      }
    } catch (err) {
      toast({ message: toFriendlyErrorMessage(err, 'Could not update offline copy.'), tone: 'error' });
    } finally {
      setPinBusy(false);
    }
  };

  const handleDownloadDocs = async (docs: SearchDocumentRow[]) => {
    if (docs.length === 0) return;
    setZipBusy(true);
    try {
      const res = await downloadFilesToDevice(docs, memberNameById);
      toast({
        message: res.zipped
          ? `Downloaded ${res.count} files as ZIP.`
          : `Downloaded ${res.count} ${res.count === 1 ? 'file' : 'files'}.`,
        tone: 'success',
      });
    } catch (err) {
      toast({ message: toFriendlyErrorMessage(err, 'Could not download files.'), tone: 'error' });
    } finally {
      setZipBusy(false);
    }
  };

  const handleOpenOriginal = async (doc: SearchDocumentRow) => {
    const first = doc.files?.[0];
    if (!first) return;
    try {
      const url = await getSignedFileUrl(first.path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast({ message: toFriendlyErrorMessage(err, 'Could not open file.'), tone: 'error' });
    }
  };

  const toggleCheckedDoc = (id: string) => {
    setCheckedDocIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Recursive Tree Renderer
  const renderTreeNodes = (parentId: string | null, depth: number) => {
    const children = state.folders
      .filter((f) => f.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name));
    return children.map((folder) => {
      const hasChildren = state.folders.some((f) => f.parentId === folder.id);
      const isExpanded = expandedIds.has(folder.id);
      const isActive = current.scope === 'root' && current.folderId === folder.id;
      const isDrop = dragOverId === folder.id;
      const count = docCountByFolder.get(folder.id) ?? 0;
      const color = getFolderColorMeta(folder.color);

      return (
        <div key={folder.id}>
          <div
            draggable
            onDragStart={(e) => startDrag(e, { kind: 'folder', id: folder.id })}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverId(folder.id);
            }}
            onDragLeave={() => setDragOverId((cur) => (cur === folder.id ? null : cur))}
            onDrop={(e) => handleDropOnFolder(e, folder.id)}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            className={`group flex items-center gap-1 pr-2 min-h-9 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
              isDrop
                ? 'bg-teal-100 ring-2 ring-teal-500 text-teal-900'
                : isActive
                  ? 'bg-teal-50 text-teal-900 font-semibold'
                  : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(folder.id);
              }}
              aria-label={isExpanded ? 'Collapse folder' : 'Expand folder'}
              className={`w-5 h-5 flex items-center justify-center rounded text-slate-400 hover:text-slate-700 shrink-0 ${
                hasChildren ? 'visible' : 'invisible'
              }`}
            >
              {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => navigateTo({ scope: 'root', folderId: folder.id })}
              className="flex-1 min-w-0 flex items-center gap-2 py-1.5 text-left cursor-pointer"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${color.dotClass}`} aria-hidden="true" />
              <span className="truncate">{folder.name}</span>
            </button>
            <span className="text-[11px] text-slate-400 tabular-nums shrink-0">{count}</span>
          </div>
          {hasChildren && isExpanded && renderTreeNodes(folder.id, depth + 1)}
        </div>
      );
    });
  };

  const renderSidebarContent = () => (
    <div className="space-y-4">
      <div className="space-y-1">
        {(
          [
            { scope: 'root', label: 'My Files', icon: HardDrive, count: activeDocs.length, dropId: '__root__' },
            { scope: 'all', label: 'All Files', icon: FileText, count: activeDocs.length, dropId: null },
            { scope: 'pinned', label: 'Starred / Pinned', icon: Pin, count: pinnedHomeCount, dropId: null },
            { scope: 'offline', label: 'Offline on Device', icon: WifiOff, count: offlineCount, dropId: null },
            { scope: 'unfiled', label: 'Unfiled', icon: FolderOpen, count: unfiledCount, dropId: '__unfiled__' },
          ] as const
        ).map(({ scope, label, icon: Icon, count, dropId }) => {
          const active = current.scope === scope && (scope !== 'root' || current.folderId === null);
          const isDrop = dropId && dragOverId === dropId;
          return (
            <button
              key={scope}
              type="button"
              onDragOver={
                dropId
                  ? (e) => {
                      e.preventDefault();
                      setDragOverId(dropId);
                    }
                  : undefined
              }
              onDragLeave={
                dropId ? () => setDragOverId((cur) => (cur === dropId ? null : cur)) : undefined
              }
              onDrop={dropId ? (e) => handleDropOnFolder(e, null) : undefined}
              onClick={() => navigateTo({ scope, folderId: null })}
              className={`w-full min-h-9 px-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                isDrop
                  ? 'bg-teal-100 ring-2 ring-teal-500 text-teal-900'
                  : active
                    ? 'bg-teal-50 text-teal-900 font-semibold'
                    : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </span>
              <span className="text-[11px] text-slate-400 tabular-nums shrink-0">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="pt-3 border-t border-slate-100 space-y-1.5">
        <div className="px-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Folders
          </span>
          <button
            type="button"
            onClick={() => setNewFolderOpen(true)}
            className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
            New
          </button>
        </div>
        <div className="space-y-0.5">{renderTreeNodes(null, 0)}</div>
      </div>

      <div className="pt-3 border-t border-slate-100 space-y-1.5 px-1">
        <Link
          to="/trash"
          className="w-full min-h-9 px-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 flex items-center gap-2"
        >
          <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Trash</span>
        </Link>
        <button
          type="button"
          onClick={handleResetPreview}
          className="w-full min-h-9 px-2 rounded-xl text-xs font-medium text-slate-500 hover:bg-slate-100 flex items-center gap-2 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Reset Preview</span>
        </button>
      </div>
    </div>
  );

  const renderInspectorContent = () => {
    if (selectedDoc) {
      const title = getDocDisplayTitle(selectedDoc, state.docTitles);
      const vis = inferDocVisibility(selectedDoc);
      const isHomePinned = homePins.docIds.includes(selectedDoc.id);
      const isOfflineSaved = pinnedDocIds.has(selectedDoc.id);
      const totalBytes = getDocTotalBytes(selectedDoc);
      const labValues = selectedDoc.lab_values ?? [];
      const currentAssignedFolder = getDocFolderId(selectedDoc.id);

      return (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[10px] font-semibold">
                  {DOC_TYPE_SHORT[selectedDoc.doc_type]}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-600">
                  {vis === 'private' ? (
                    <Lock className="w-3 h-3" />
                  ) : vis === 'space' ? (
                    <Users className="w-3 h-3" />
                  ) : (
                    <Globe className="w-3 h-3" />
                  )}
                  {vis === 'private' ? 'Private' : vis === 'space' ? 'Space' : 'Public'}
                </span>
              </div>
              <h3 className="text-sm font-bold text-slate-900 break-words">{title}</h3>
            </div>
            <button
              type="button"
              onClick={() => setSelection(null)}
              aria-label="Close inspector"
              className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Link
              to={`/documents/${selectedDoc.id}`}
              className="min-h-10 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              Open
            </Link>
            <button
              type="button"
              onClick={() => {
                setShareDocs([selectedDoc]);
                setShareOpen(true);
              }}
              className="min-h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              Share
            </button>
            <button
              type="button"
              onClick={() => {
                const res = togglePinnedDoc(user?.id, selectedDoc.id);
                setHomePins(res.pins);
                toast({
                  message: res.pinned ? 'Pinned to Home.' : 'Unpinned from Home.',
                  tone: 'info',
                });
              }}
              className={`min-h-10 px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                isHomePinned
                  ? 'border-teal-300 bg-teal-50 text-teal-900'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              {isHomePinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
              {isHomePinned ? 'Unpin' : 'Pin'}
            </button>
            <button
              type="button"
              disabled={pinBusy || (selectedDoc.files?.length ?? 0) === 0}
              onClick={() => void handleToggleOfflineDoc(selectedDoc)}
              className={`min-h-10 px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                isOfflineSaved
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" />
              {isOfflineSaved ? 'Offline' : 'Save Offline'}
            </button>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-slate-100">
            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Display Title (Preview)</span>
              <input
                type="text"
                value={state.docTitles[selectedDoc.id] ?? ''}
                placeholder={title}
                onChange={(e) =>
                  updateState((prev) => renameDocInState(prev, selectedDoc.id, e.target.value))
                }
                className="w-full min-h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-normal text-slate-900"
              />
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Folder Location</span>
              <select
                value={currentAssignedFolder ?? ''}
                onChange={(e) => {
                  const dest = e.target.value || null;
                  updateState((prev) => moveDocsInState(prev, [selectedDoc.id], dest));
                  toast({ message: 'Moved report.', tone: 'success' });
                }}
                className="w-full min-h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-normal text-slate-900"
              >
                <option value="">My Files (Unfiled)</option>
                {state.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {getFolderBreadcrumbs(state.folders, f.id)
                      .map((p) => p.name)
                      .join(' › ')}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <dl className="space-y-2 text-xs pt-3 border-t border-slate-100">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Person</dt>
              <dd className="font-medium text-slate-900 text-right">{selectedDoc.member_name}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Date</dt>
              <dd className="font-medium text-slate-900 tabular-nums">
                {formatDocDate(selectedDoc.doc_date)}
              </dd>
            </div>
            {selectedDoc.doctor_name && (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Doctor</dt>
                <dd className="font-medium text-slate-900 text-right">{selectedDoc.doctor_name}</dd>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Files &amp; Size</dt>
              <dd className="font-medium text-slate-900 tabular-nums">
                {selectedDoc.files?.length ?? 0} · {formatBytes(totalBytes)}
              </dd>
            </div>
          </dl>

          {selectedDoc.ai_summary && (
            <div className="pt-3 border-t border-slate-100 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Summary
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">{selectedDoc.ai_summary}</p>
            </div>
          )}

          {labValues.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Key Lab Values
              </div>
              <div className="space-y-1">
                {labValues.slice(0, 6).map((lv, idx) => (
                  <div
                    key={`${lv.test}-${idx}`}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">{lv.test}</span>
                      <span className="font-bold tabular-nums text-slate-900">
                        {lv.value} {lv.unit ?? ''}
                        {lv.flag === 'high' ? ' ↑' : lv.flag === 'low' ? ' ↓' : ''}
                      </span>
                    </div>
                    {getMedicalTermExplanation(lv.test) && (
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        {getMedicalTermExplanation(lv.test)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    if (selectedFolder) {
      const count = docCountByFolder.get(selectedFolder.id) ?? 0;
      const totalBytes = selectedFolderDocs.reduce((s, d) => s + getDocTotalBytes(d), 0);
      const color = getFolderColorMeta(selectedFolder.color);

      return (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${color.iconBgClass}`}>
                <Folder className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">{selectedFolder.name}</h3>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {count} {count === 1 ? 'report' : 'reports'} · {formatBytes(totalBytes)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelection(null)}
              aria-label="Close inspector"
              className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => navigateTo({ scope: 'root', folderId: selectedFolder.id })}
              className="min-h-10 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
            >
              Open Folder
            </button>
            <button
              type="button"
              onClick={() => openMoveModal({ docIds: [], folderId: selectedFolder.id })}
              className="min-h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5" /> Move
            </button>
            {selectedFolderDocs.length > 0 && (
              <button
                type="button"
                disabled={zipBusy}
                onClick={() => void handleDownloadDocs(selectedFolderDocs)}
                className="col-span-2 min-h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {zipBusy ? 'Preparing…' : 'Download Folder as ZIP'}
              </button>
            )}
          </div>

          {selectedFolder.memberId && (
            <div className="pt-3 border-t border-slate-100 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Linked Family Member
              </div>
              <div className="flex gap-2">
                <Link
                  to={`/members/${selectedFolder.memberId}`}
                  className="flex-1 min-h-9 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800 inline-flex items-center justify-center"
                >
                  Health Card
                </Link>
                <Link
                  to={`/members/${selectedFolder.memberId}/visit`}
                  className="flex-1 min-h-9 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs font-semibold text-teal-900 inline-flex items-center justify-center gap-1"
                >
                  <Stethoscope className="w-3.5 h-3.5" /> Visit Mode
                </Link>
              </div>
            </div>
          )}

          <div className="space-y-2.5 pt-3 border-t border-slate-100">
            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Folder Name</span>
              <input
                type="text"
                value={selectedFolder.name}
                onChange={(e) =>
                  updateState((prev) =>
                    renameFolderInState(prev, selectedFolder.id, e.target.value),
                  )
                }
                className="w-full min-h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-normal text-slate-900"
              />
            </label>

            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">Folder Color</span>
              <div className="flex flex-wrap gap-1.5">
                {FOLDER_COLORS.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    aria-label={`Color ${c.label}`}
                    onClick={() =>
                      updateState((prev) =>
                        recolorFolderInState(prev, selectedFolder.id, c.key),
                      )
                    }
                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer border-2 ${
                      selectedFolder.color === c.key ? 'border-slate-900 scale-105' : 'border-transparent'
                    }`}
                  >
                    <span className={`w-5 h-5 rounded-full ${c.dotClass}`} />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleDeleteFolder(selectedFolder)}
            className="w-full min-h-10 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove Folder (Keep Reports)
          </button>
        </div>
      );
    }

    return (
      <div className="py-10 text-center space-y-2 text-xs text-slate-500">
        <Info className="w-7 h-7 text-slate-300 mx-auto" aria-hidden="true" />
        <p className="font-medium text-slate-700">Inspector</p>
        <p>Click any file or folder once to inspect details, rename, move, or preview here.</p>
      </div>
    );
  };

  const uploadHref = currentFolder?.memberId
    ? `/upload?member=${currentFolder.memberId}`
    : '/upload';

  return (
    <div className="space-y-3 -mx-1 sm:mx-0">
      {/* Preview Mode Banner */}
      {noticeOpen && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs text-teal-900">
          <div className="space-y-0.5">
            <span className="font-semibold">File Explorer Preview</span>
            <p className="text-[11px] opacity-90">
              Try creating, nesting, renaming, and dragging folders with your real reports. Folder changes stay only on this device — your real VaultMed database is untouched.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNoticeOpen(false)}
            aria-label="Hide notice"
            className="text-teal-700 hover:opacity-70 cursor-pointer shrink-0 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Command Bar & Address Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-2.5 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Mobile sidebar toggle */}
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open folders sidebar"
            className="lg:hidden min-w-10 min-h-10 rounded-xl border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-700 cursor-pointer"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          {/* Back / Forward / Up */}
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              disabled={!canGoBack}
              onClick={goBackHistory}
              aria-label="Back"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-700 hover:bg-white disabled:opacity-35 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!canGoForward}
              onClick={goForwardHistory}
              aria-label="Forward"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-700 hover:bg-white disabled:opacity-35 cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!currentFolder}
              onClick={goUp}
              aria-label="Up one folder"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-700 hover:bg-white disabled:opacity-35 cursor-pointer"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </div>

          {/* Clickable Address Bar / Breadcrumbs (drop target!) */}
          <nav
            aria-label="Folder path"
            className="flex-1 min-w-[160px] min-h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center gap-1 overflow-x-auto no-scrollbar text-xs font-medium"
          >
            <button
              type="button"
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverId('__crumb_root__');
              }}
              onDragLeave={() => setDragOverId((c) => (c === '__crumb_root__' ? null : c))}
              onDrop={(e) => handleDropOnFolder(e, null)}
              onClick={() => navigateTo({ scope: 'root', folderId: null })}
              className={`shrink-0 px-1.5 py-1 rounded-md cursor-pointer ${
                dragOverId === '__crumb_root__'
                  ? 'bg-teal-100 text-teal-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {current.scope === 'root' ? 'My Files' : currentFolderTitle}
            </button>
            {breadcrumbs.map((crumb) => (
              <span key={crumb.id} className="inline-flex items-center gap-1 shrink-0">
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                <button
                  type="button"
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverId(`crumb_${crumb.id}`);
                  }}
                  onDragLeave={() => setDragOverId((c) => (c === `crumb_${crumb.id}` ? null : c))}
                  onDrop={(e) => handleDropOnFolder(e, crumb.id)}
                  onClick={() => navigateTo({ scope: 'root', folderId: crumb.id })}
                  className={`px-1.5 py-1 rounded-md cursor-pointer ${
                    dragOverId === `crumb_${crumb.id}`
                      ? 'bg-teal-100 text-teal-900'
                      : crumb.id === current.folderId
                        ? 'text-slate-900 font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {crumb.name}
                </button>
              </span>
            ))}
          </nav>

          {/* Actions */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setNewFolderOpen(true)}
              className="min-h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FolderPlus className="w-4 h-4 text-teal-700" aria-hidden="true" />
              <span className="hidden sm:inline">New Folder</span>
            </button>
            <Link
              to={uploadHref}
              className="min-h-10 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Upload</span>
            </Link>
          </div>
        </div>

        {/* Search + View Switcher + Inspector Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search in ${currentFolderTitle}…`}
              aria-label={`Search in ${currentFolderTitle}`}
              className="w-full min-h-9 rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs"
            />
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
            {(
              [
                ['details', 'Details', List],
                ['grid', 'Grid', LayoutGrid],
                ['timeline', 'Timeline', FileText],
              ] as const
            ).map(([mode, label, Icon]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                title={`${label} view`}
                aria-label={`${label} view`}
                className={`min-h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                  viewMode === mode
                    ? 'bg-white text-teal-800 shadow-xs font-semibold'
                    : 'text-slate-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setInspectorOpen((o) => !o)}
            aria-pressed={inspectorOpen}
            title="Toggle Inspector pane"
            className={`min-h-9 px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
              inspectorOpen
                ? 'border-teal-300 bg-teal-50 text-teal-900'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            <Info className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Inspector</span>
          </button>
        </div>
      </div>

      {/* Main 3-Column Explorer Body */}
      <div
        className={`grid grid-cols-1 lg:grid-cols-[220px_1fr] ${
          inspectorOpen ? 'xl:grid-cols-[220px_1fr_280px]' : ''
        } gap-3 items-start`}
      >
        {/* Left Tree Pane (Desktop) */}
        <aside className="hidden lg:block rounded-2xl border border-slate-200 bg-white p-2.5 sticky top-4 max-h-[calc(100vh-3rem)] overflow-y-auto">
          {renderSidebarContent()}
        </aside>

        {/* Center Main Pane */}
        <section className="rounded-2xl border border-slate-200 bg-white min-h-[420px] overflow-hidden">
          {/* Folder Header Context Strip */}
          {currentFolder?.memberId && (
            <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800">
                {memberNameById.get(currentFolder.memberId) ?? currentFolder.name}
              </span>
              <div className="flex items-center gap-2">
                <Link
                  to={`/members/${currentFolder.memberId}`}
                  className="font-medium text-slate-600 hover:text-teal-700"
                >
                  Health Card
                </Link>
                <Link
                  to={`/members/${currentFolder.memberId}/visit`}
                  className="px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 font-semibold inline-flex items-center gap-1"
                >
                  <Stethoscope className="w-3 h-3" aria-hidden="true" />
                  Visit Mode
                </Link>
              </div>
            </div>
          )}

          {/* Global fallback suggestion when scoped search returns 0 */}
          {globalFallbackCount > 0 && (
            <div className="m-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
              <span>
                No matches in <strong>{currentFolderTitle}</strong> —{' '}
                <strong>{globalFallbackCount}</strong>{' '}
                {globalFallbackCount === 1 ? 'match' : 'matches'} found elsewhere.
              </span>
              <button
                type="button"
                onClick={() => navigateTo({ scope: 'all', folderId: null })}
                className="font-semibold text-teal-800 hover:underline cursor-pointer"
              >
                Show All Matches →
              </button>
            </div>
          )}

          {/* VIEW 1: DETAILS TABLE */}
          {viewMode === 'details' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="w-9 px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label="Select all visible reports"
                        checked={
                          visibleDocs.length > 0 && checkedDocIds.length === visibleDocs.length
                        }
                        onChange={() =>
                          setCheckedDocIds(
                            checkedDocIds.length === visibleDocs.length
                              ? []
                              : visibleDocs.map((d) => d.id),
                          )
                        }
                        className="accent-teal-700"
                      />
                    </th>
                    <th className="px-2 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSort('name')}
                        className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                      >
                        Name {sortKey === 'name' ? (sortAsc ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="hidden sm:table-cell px-2 py-2.5">Person</th>
                    <th className="hidden md:table-cell px-2 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSort('type')}
                        className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                      >
                        Type {sortKey === 'type' ? (sortAsc ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="px-2 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSort('date')}
                        className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                      >
                        Date {sortKey === 'date' ? (sortAsc ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="hidden sm:table-cell px-2 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('size')}
                        className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                      >
                        Size {sortKey === 'size' ? (sortAsc ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="w-10 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleFolders.map((folder) => {
                    const color = getFolderColorMeta(folder.color);
                    const count = docCountByFolder.get(folder.id) ?? 0;
                    const isSelected = selection?.kind === 'folder' && selection.id === folder.id;
                    const isDrop = dragOverId === `row_${folder.id}`;

                    return (
                      <tr
                        key={folder.id}
                        draggable
                        onDragStart={(e) => startDrag(e, { kind: 'folder', id: folder.id })}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverId(`row_${folder.id}`);
                        }}
                        onDragLeave={() =>
                          setDragOverId((c) => (c === `row_${folder.id}` ? null : c))
                        }
                        onDrop={(e) => handleDropOnFolder(e, folder.id)}
                        onClick={() => {
                          setSelection({ kind: 'folder', id: folder.id });
                          setInspectorOpen(true);
                        }}
                        onDoubleClick={() =>
                          navigateTo({ scope: 'root', folderId: folder.id })
                        }
                        className={`cursor-pointer transition-colors ${
                          isDrop
                            ? 'bg-teal-100'
                            : isSelected
                              ? 'bg-teal-50'
                              : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-3 py-2.5" />
                        <td className="px-2 py-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${color.iconBgClass}`}
                            >
                              <Folder className="w-4 h-4" aria-hidden="true" />
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigateTo({ scope: 'root', folderId: folder.id });
                              }}
                              className="font-semibold text-slate-900 hover:text-teal-700 truncate text-left cursor-pointer"
                            >
                              {folder.name}
                            </button>
                          </div>
                        </td>
                        <td className="hidden sm:table-cell px-2 py-2.5 text-slate-400">—</td>
                        <td className="hidden md:table-cell px-2 py-2.5 text-slate-500">Folder</td>
                        <td className="px-2 py-2.5 text-slate-500 tabular-nums">
                          {count} {count === 1 ? 'item' : 'items'}
                        </td>
                        <td className="hidden sm:table-cell px-2 py-2.5 text-right text-slate-400">—</td>
                        <td className="px-2 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelection({ kind: 'folder', id: folder.id });
                              setInspectorOpen(true);
                            }}
                            aria-label="Inspect folder"
                            className="w-7 h-7 rounded-lg hover:bg-slate-200/70 inline-flex items-center justify-center text-slate-500 cursor-pointer"
                          >
                            <Info className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {visibleDocs.map((doc) => {
                    const title = getDocDisplayTitle(doc, state.docTitles);
                    const isSelected = selection?.kind === 'doc' && selection.id === doc.id;
                    const checked = checkedDocIds.includes(doc.id);
                    const vis = inferDocVisibility(doc);
                    const size = getDocTotalBytes(doc);

                    return (
                      <tr
                        key={doc.id}
                        draggable
                        onDragStart={(e) => startDrag(e, { kind: 'doc', id: doc.id })}
                        onClick={() => {
                          setSelection({ kind: 'doc', id: doc.id });
                          setInspectorOpen(true);
                        }}
                        onDoubleClick={() => navigate(`/documents/${doc.id}`)}
                        className={`cursor-pointer transition-colors ${
                          isSelected || checked ? 'bg-[var(--vm-accent-soft)]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td
                          className="px-3 py-2.5"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCheckedDoc(doc.id);
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {}}
                            aria-label={`Select ${title}`}
                            className="accent-teal-700"
                          />
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="flex items-center gap-2.5 min-w-0 max-w-[260px] sm:max-w-[340px]">
                            <FileText className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-slate-900 truncate flex items-center gap-1.5">
                                <span className="truncate">{title}</span>
                                {homePins.docIds.includes(doc.id) && (
                                  <Pin className="w-3 h-3 text-teal-700 shrink-0" aria-label="Pinned" />
                                )}
                                {pinnedDocIds.has(doc.id) && (
                                  <WifiOff className="w-3 h-3 text-emerald-700 shrink-0" aria-label="Offline" />
                                )}
                                {vis === 'private' && (
                                  <Lock className="w-3 h-3 text-slate-500 shrink-0" aria-label="Private" />
                                )}
                                {vis === 'space' && (
                                  <Users className="w-3 h-3 text-teal-700 shrink-0" aria-label="Space" />
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 sm:hidden truncate">
                                {doc.member_name} · {DOC_TYPE_SHORT[doc.doc_type]}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="hidden sm:table-cell px-2 py-2.5 text-slate-600 truncate max-w-[140px]">
                          {doc.member_name}
                        </td>
                        <td className="hidden md:table-cell px-2 py-2.5">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-semibold">
                            {DOC_TYPE_SHORT[doc.doc_type]}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-slate-600 tabular-nums whitespace-nowrap">
                          {formatDocDate(doc.doc_date)}
                        </td>
                        <td className="hidden sm:table-cell px-2 py-2.5 text-right text-slate-500 tabular-nums whitespace-nowrap">
                          {formatBytes(size)}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleOpenOriginal(doc);
                            }}
                            title="View file"
                            aria-label={`View ${title}`}
                            className="w-7 h-7 rounded-lg hover:bg-slate-200/70 inline-flex items-center justify-center text-slate-500 cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {visibleFolders.length === 0 && visibleDocs.length === 0 && (
                <div className="p-10 text-center space-y-2 text-xs text-slate-500">
                  <FolderOpen className="w-9 h-9 text-slate-300 mx-auto" aria-hidden="true" />
                  <p className="font-medium text-slate-700">This folder is empty</p>
                  <p>Drag reports here from another folder, or tap Upload to add a new record.</p>
                </div>
              )}
            </div>
          )}

          {/* VIEW 2: GRID */}
          {viewMode === 'grid' && (
            <div className="p-4 space-y-5">
              {visibleFolders.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Folders ({visibleFolders.length})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {visibleFolders.map((folder) => {
                      const color = getFolderColorMeta(folder.color);
                      const count = docCountByFolder.get(folder.id) ?? 0;
                      const isDrop = dragOverId === `grid_${folder.id}`;
                      const isSelected = selection?.kind === 'folder' && selection.id === folder.id;
                      return (
                        <button
                          key={folder.id}
                          type="button"
                          draggable
                          onDragStart={(e) => startDrag(e, { kind: 'folder', id: folder.id })}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragOverId(`grid_${folder.id}`);
                          }}
                          onDragLeave={() =>
                            setDragOverId((c) => (c === `grid_${folder.id}` ? null : c))
                          }
                          onDrop={(e) => handleDropOnFolder(e, folder.id)}
                          onClick={() => {
                            setSelection({ kind: 'folder', id: folder.id });
                            setInspectorOpen(true);
                          }}
                          onDoubleClick={() =>
                            navigateTo({ scope: 'root', folderId: folder.id })
                          }
                          className={`text-left group cursor-pointer transition-transform hover:-translate-y-0.5 ${
                            isDrop ? 'ring-2 ring-teal-500 rounded-2xl' : ''
                          }`}
                        >
                          {/* Subtle Explorer Folder Tab */}
                          <div className={`h-2.5 w-16 ml-2.5 rounded-t-lg border border-b-0 ${color.tabClass}`} />
                          <div
                            className={`rounded-2xl rounded-tl-md border p-3.5 space-y-2.5 bg-white ${
                              isSelected ? 'border-teal-600 ring-2 ring-teal-500/20' : 'border-slate-200 hover:border-teal-300'
                            }`}
                          >
                            <div className={`w-9 h-9 rounded-xl border flex items-center justify-center ${color.iconBgClass}`}>
                              <Folder className="w-5 h-5" aria-hidden="true" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 truncate">
                                {folder.name}
                              </div>
                              <div className="text-[11px] text-slate-500 tabular-nums">
                                {count} {count === 1 ? 'report' : 'reports'}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {visibleDocs.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Files ({visibleDocs.length})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {visibleDocs.map((doc) => {
                      const title = getDocDisplayTitle(doc, state.docTitles);
                      const isSelected = selection?.kind === 'doc' && selection.id === doc.id;
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          draggable
                          onDragStart={(e) => startDrag(e, { kind: 'doc', id: doc.id })}
                          onClick={() => {
                            setSelection({ kind: 'doc', id: doc.id });
                            setInspectorOpen(true);
                          }}
                          onDoubleClick={() => navigate(`/documents/${doc.id}`)}
                          className={`text-left rounded-2xl border p-3.5 space-y-2 cursor-pointer transition-colors bg-white ${
                            isSelected
                              ? 'border-teal-600 ring-2 ring-teal-500/20'
                              : 'border-slate-200 hover:border-teal-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[10px] font-semibold">
                              {DOC_TYPE_SHORT[doc.doc_type]}
                            </span>
                            <span className="text-[10px] text-slate-400 tabular-nums">
                              {formatBytes(getDocTotalBytes(doc))}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-slate-900 line-clamp-2 min-h-[2rem]">
                            {title}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate tabular-nums">
                            {doc.member_name} · {formatDocDate(doc.doc_date)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {visibleFolders.length === 0 && visibleDocs.length === 0 && (
                <div className="p-10 text-center space-y-2 text-xs text-slate-500">
                  <FolderOpen className="w-9 h-9 text-slate-300 mx-auto" aria-hidden="true" />
                  <p className="font-medium text-slate-700">This folder is empty</p>
                </div>
              )}
            </div>
          )}

          {/* VIEW 3: TIMELINE */}
          {viewMode === 'timeline' && (
            <div className="p-4 space-y-5">
              {monthGroups.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No reports in this folder yet.
                </div>
              ) : (
                monthGroups.map((group) => (
                  <div key={group.key} className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {group.label}
                      </h3>
                      <div className="h-px flex-1 bg-slate-200" />
                    </div>
                    <div className="space-y-2.5">
                      {group.docs.map((doc) => (
                        <DocumentCard
                          key={doc.id}
                          doc={doc}
                          isOfflineSaved={pinnedDocIds.has(doc.id)}
                          isHomePinned={homePins.docIds.includes(doc.id)}
                          onTogglePin={(d) => {
                            const res = togglePinnedDoc(user?.id, d.id);
                            setHomePins(res.pins);
                          }}
                          onShare={(d) => {
                            setShareDocs([d]);
                            setShareOpen(true);
                          }}
                        />
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>

        {/* Right Inspector Pane (Wide Desktop) */}
        {inspectorOpen && (
          <aside className="hidden xl:block rounded-2xl border border-slate-200 bg-white p-4 sticky top-4 max-h-[calc(100vh-3rem)] overflow-y-auto">
            {renderInspectorContent()}
          </aside>
        )}
      </div>

      {/* Multi-select Bar */}
      {checkedDocIds.length > 0 && (
        <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-900 tabular-nums">
              {checkedDocIds.length} selected
            </span>
            <button
              type="button"
              onClick={() => setCheckedDocIds([])}
              className="text-teal-700 font-medium hover:underline cursor-pointer"
            >
              Clear
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openMoveModal({ docIds: checkedDocIds })}
              className="min-h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5" /> Move
            </button>
            <button
              type="button"
              disabled={zipBusy}
              onClick={() =>
                void handleDownloadDocs(activeDocs.filter((d) => checkedDocIds.includes(d.id)))
              }
              className="min-h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" /> ZIP
            </button>
            <button
              type="button"
              onClick={() => {
                setShareDocs(activeDocs.filter((d) => checkedDocIds.includes(d.id)));
                setShareOpen(true);
              }}
              className="min-h-9 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" /> Share
            </button>
          </div>
        </div>
      )}

      {/* Mobile Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex bg-black/40"
          onClick={() => setMobileSidebarOpen(false)}
        >
          <div
            className="w-72 max-w-[85vw] bg-white h-full p-4 overflow-y-auto space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">Folders</span>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                aria-label="Close folders menu"
                className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Mobile/Tablet Inspector Sheet */}
      {inspectorOpen && (selectedDoc || selectedFolder) && (
        <div
          className="xl:hidden fixed inset-0 z-40 flex items-end justify-center bg-black/35 p-3"
          onClick={() => setSelection(null)}
        >
          <div
            className="w-full max-w-md max-h-[82vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-2xl p-4 pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            {renderInspectorContent()}
          </div>
        </div>
      )}

      {/* New Folder Modal */}
      {newFolderOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setNewFolderOpen(false)}
        >
          <div
            ref={newFolderRef}
            role="dialog"
            aria-modal="true"
            aria-label="Create new folder"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">New Folder</h2>
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateFolder} className="space-y-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Name (inside {current.scope === 'root' ? currentFolderTitle : 'My Files'})
                </span>
                <input
                  type="text"
                  required
                  autoFocus
                  maxLength={60}
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="e.g. Cataract Surgery 2026"
                  className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
                />
              </label>
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Color</span>
                <div className="flex flex-wrap gap-2">
                  {FOLDER_COLORS.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setNewFolderColor(c.key)}
                      aria-label={c.label}
                      className={`w-8 h-8 rounded-full flex items-center justify-center border-2 cursor-pointer ${
                        newFolderColor === c.key ? 'border-slate-900' : 'border-transparent'
                      }`}
                    >
                      <span className={`w-5 h-5 rounded-full ${c.dotClass}`} />
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNewFolderOpen(false)}
                  className="min-h-10 px-4 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-10 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Create Folder
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Move To Folder Modal */}
      {moveOpen && moveSubject && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setMoveOpen(false)}
        >
          <div
            ref={moveModalRef}
            role="dialog"
            aria-modal="true"
            aria-label="Move to folder"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Move to Folder</h2>
              <button
                type="button"
                onClick={() => setMoveOpen(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto space-y-1 border border-slate-200 rounded-xl p-2">
              <button
                type="button"
                onClick={() => setMoveTargetFolderId(null)}
                className={`w-full min-h-9 px-3 rounded-lg text-xs font-medium flex items-center justify-between cursor-pointer ${
                  moveTargetFolderId === null
                    ? 'bg-teal-50 text-teal-900 font-semibold'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <HardDrive className="w-3.5 h-3.5" /> My Files (Root / Unfiled)
                </span>
                {moveTargetFolderId === null && <Check className="w-3.5 h-3.5 text-teal-700" />}
              </button>
              {state.folders.map((f) => {
                const blocked =
                  moveSubject.folderId &&
                  !canMoveFolderTo(state.folders, moveSubject.folderId, f.id);
                const selected = moveTargetFolderId === f.id;
                const pathLabel = getFolderBreadcrumbs(state.folders, f.id)
                  .map((p) => p.name)
                  .join(' › ');
                return (
                  <button
                    key={f.id}
                    type="button"
                    disabled={Boolean(blocked)}
                    onClick={() => setMoveTargetFolderId(f.id)}
                    className={`w-full min-h-9 px-3 rounded-lg text-xs font-medium flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-35 ${
                      selected
                        ? 'bg-teal-50 text-teal-900 font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{pathLabel}</span>
                    {selected && <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />}
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoveOpen(false)}
                className="min-h-10 px-4 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmMove}
                className="min-h-10 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
              >
                Move Here
              </button>
            </div>
          </div>
        </div>
      )}

      {isOffline && (
        <p className="text-[11px] text-amber-800 text-center">
          Offline — showing encrypted records saved on this device.
        </p>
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
