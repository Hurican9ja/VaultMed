import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { fetchPendingAccessRequests } from '../lib/accessRequests';
import {
  listPinnedDocs,
  loadOfflineSnapshot,
  purgeLegacyPlaintextCache,
  saveOfflineSnapshot,
} from '../lib/offlineCache';
import { fetchAccessibleSpaces } from '../lib/spaces';
import { supabase } from '../lib/supabase';
import { isMissingDeletedAtError } from '../lib/trash';
import type {
  DocumentRecord,
  MedicineRecord,
  Member,
  SearchDocumentRow,
  SpaceRecord,
} from '../lib/types';
import { useAuth } from './AuthContext';

const ACTIVE_SPACE_KEY = 'vaultmed_active_space_v1';

interface VaultCacheContextValue {
  members: Member[];
  medicines: MedicineRecord[];
  recentDocs: SearchDocumentRow[];
  allMembers: Member[];
  allMedicines: MedicineRecord[];
  allRecentDocs: SearchDocumentRow[];
  spaces: SpaceRecord[];
  spacesSupported: boolean;
  activeSpaceId: string | null;
  activeSpace: SpaceRecord | null;
  setActiveSpaceId: (spaceId: string) => void;
  refreshSpaces: () => Promise<SpaceRecord[]>;
  pinnedDocIds: Set<string>;
  refreshPinnedIds: () => Promise<void>;
  loadingMembers: boolean;
  loadingMedicines: boolean;
  medicinesTableMissing: boolean;
  isOffline: boolean;
  lastSyncedAt: string | null;
  docsVersion: number;
  trashCount: number;
  trashSupported: boolean;
  pendingRequestCount: number;
  refreshAll: () => Promise<void>;
  refreshMembers: () => Promise<Member[]>;
  refreshMedicines: () => Promise<MedicineRecord[]>;
  refreshRecentDocs: (knownMembers?: Member[]) => Promise<SearchDocumentRow[]>;
  refreshTrashCount: () => Promise<void>;
  refreshPendingRequests: () => Promise<void>;
  upsertMemberLocal: (member: Member) => void;
  removeMemberLocal: (memberId: string) => void;
  upsertMedicineLocal: (medicine: MedicineRecord) => void;
  removeMedicineLocal: (medicineId: string) => void;
  invalidateDocuments: () => void;
}

const VaultCacheContext = createContext<VaultCacheContextValue | null>(null);

function attachMemberInfo(docs: DocumentRecord[], members: Member[]): SearchDocumentRow[] {
  const byId = new Map(members.map((m) => [m.id, m]));
  return docs.map((d) => {
    const member = byId.get(d.member_id);
    return {
      ...d,
      member_name: member?.full_name ?? 'Family',
      member_aliases: member?.aliases ?? [],
    };
  });
}

function readSavedSpaceId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_SPACE_KEY);
  } catch {
    return null;
  }
}

export function VaultCacheProvider({ children }: { children: ReactNode }) {
  const { isAdmin, user } = useAuth();
  const userId = user?.id ?? null;

  const [allMembers, setAllMembers] = useState<Member[]>([]);
  const [allMedicines, setAllMedicines] = useState<MedicineRecord[]>([]);
  const [allRecentDocs, setAllRecentDocs] = useState<SearchDocumentRow[]>([]);
  const [spaces, setSpaces] = useState<SpaceRecord[]>([]);
  const [spacesSupported, setSpacesSupported] = useState(true);
  const [activeSpaceIdState, setActiveSpaceIdState] = useState<string | null>(() =>
    readSavedSpaceId(),
  );
  const [pinnedDocIds, setPinnedDocIds] = useState<Set<string>>(() => new Set());

  const [loadingMembers, setLoadingMembers] = useState(true);
  const [loadingMedicines, setLoadingMedicines] = useState(true);
  const [medicinesTableMissing, setMedicinesTableMissing] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [docsVersion, setDocsVersion] = useState(0);
  const [trashCount, setTrashCount] = useState(0);
  const [trashSupported, setTrashSupported] = useState(true);
  const [pendingRequestCount, setPendingRequestCount] = useState(0);

  const membersRef = useRef<Member[]>(allMembers);
  const medicinesRef = useRef<MedicineRecord[]>(allMedicines);
  const recentDocsRef = useRef<SearchDocumentRow[]>(allRecentDocs);

  membersRef.current = allMembers;
  medicinesRef.current = allMedicines;
  recentDocsRef.current = allRecentDocs;

  const setActiveSpaceId = useCallback((spaceId: string) => {
    setActiveSpaceIdState(spaceId);
    try {
      localStorage.setItem(ACTIVE_SPACE_KEY, spaceId);
    } catch {
      // ignore storage errors
    }
  }, []);

  const activeSpace = useMemo(() => {
    if (!spacesSupported || spaces.length === 0) return null;
    return (
      spaces.find((s) => s.id === activeSpaceIdState) ??
      spaces.find((s) => s.is_default) ??
      spaces[0] ??
      null
    );
  }, [spaces, spacesSupported, activeSpaceIdState]);

  const activeSpaceId = activeSpace?.id ?? null;

  // Scope visible members, medicines, and recent docs strictly to active space when enabled
  const members = useMemo(() => {
    if (!spacesSupported || !activeSpace) return allMembers;
    return allMembers.filter((m) =>
      activeSpace.is_default ? !m.space_id || m.space_id === activeSpace.id : m.space_id === activeSpace.id,
    );
  }, [allMembers, spacesSupported, activeSpace]);

  const medicines = useMemo(() => {
    if (!spacesSupported || !activeSpace) return allMedicines;
    return allMedicines.filter((m) =>
      activeSpace.is_default ? !m.space_id || m.space_id === activeSpace.id : m.space_id === activeSpace.id,
    );
  }, [allMedicines, spacesSupported, activeSpace]);

  const recentDocs = useMemo(() => {
    if (!spacesSupported || !activeSpace) return allRecentDocs;
    return allRecentDocs.filter((d) =>
      activeSpace.is_default ? !d.space_id || d.space_id === activeSpace.id : d.space_id === activeSpace.id,
    );
  }, [allRecentDocs, spacesSupported, activeSpace]);

  const persistSnapshot = useCallback(
    (m: Member[], med: MedicineRecord[], docs: SearchDocumentRow[]) => {
      const updatedAt = new Date().toISOString();
      setLastSyncedAt(updatedAt);
      if (!userId) return;
      void saveOfflineSnapshot(userId, {
        members: m,
        medicines: med,
        documents: docs.slice(0, 60),
        updatedAt,
      });
    },
    [userId],
  );

  const refreshPinnedIds = useCallback(async () => {
    const pinned = await listPinnedDocs(userId);
    setPinnedDocIds(new Set(pinned.map((p) => p.docId)));
  }, [userId]);

  const refreshSpaces = useCallback(async (): Promise<SpaceRecord[]> => {
    try {
      const res = await fetchAccessibleSpaces();
      setSpacesSupported(res.supported);
      setSpaces(res.spaces);
      if (res.supported && res.spaces.length > 0) {
        setActiveSpaceIdState((current) => {
          const valid = res.spaces.some((s) => s.id === current);
          if (valid) return current;
          const fallback = res.spaces.find((s) => s.is_default)?.id ?? res.spaces[0]!.id;
          try {
            localStorage.setItem(ACTIVE_SPACE_KEY, fallback);
          } catch {
            // ignore
          }
          return fallback;
        });
      }
      return res.spaces;
    } catch {
      return [];
    }
  }, []);

  const refreshMembers = useCallback(async (): Promise<Member[]> => {
    const { data, error } = await supabase
      .from('members')
      .select('*')
      .order('full_name', { ascending: true });
    if (error) throw error;
    const next = (data ?? []) as Member[];
    setAllMembers(next);
    setLoadingMembers(false);
    persistSnapshot(next, medicinesRef.current, recentDocsRef.current);
    return next;
  }, [persistSnapshot]);

  const refreshMedicines = useCallback(async (): Promise<MedicineRecord[]> => {
    let res = await supabase
      .from('medicines')
      .select('*')
      .is('deleted_at', null)
      .order('updated_at', { ascending: false });

    if (res.error && isMissingDeletedAtError(res.error)) {
      setTrashSupported(false);
      res = await supabase
        .from('medicines')
        .select('*')
        .order('updated_at', { ascending: false });
    } else if (!res.error) {
      setTrashSupported(true);
    }

    if (res.error) {
      if (res.error.message.includes('medicines')) {
        setMedicinesTableMissing(true);
      }
      setLoadingMedicines(false);
      throw res.error;
    }
    setMedicinesTableMissing(false);
    const next = (res.data ?? []) as MedicineRecord[];
    setAllMedicines(next);
    setLoadingMedicines(false);
    persistSnapshot(membersRef.current, next, recentDocsRef.current);
    return next;
  }, [persistSnapshot]);

  const refreshRecentDocs = useCallback(
    async (knownMembers?: Member[]): Promise<SearchDocumentRow[]> => {
      let res = await supabase
        .from('documents')
        .select('*')
        .is('deleted_at', null)
        .order('doc_date', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(60);

      if (res.error && isMissingDeletedAtError(res.error)) {
        setTrashSupported(false);
        res = await supabase
          .from('documents')
          .select('*')
          .order('doc_date', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false })
          .limit(60);
      } else if (!res.error) {
        setTrashSupported(true);
      }

      if (res.error) throw res.error;
      const rows = attachMemberInfo(
        (res.data ?? []) as DocumentRecord[],
        knownMembers ?? membersRef.current,
      );
      setAllRecentDocs(rows);
      persistSnapshot(knownMembers ?? membersRef.current, medicinesRef.current, rows);
      return rows;
    },
    [persistSnapshot],
  );

  const refreshTrashCount = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const [docsRes, medsRes] = await Promise.all([
        supabase
          .from('documents')
          .select('id', { count: 'exact', head: true })
          .not('deleted_at', 'is', null),
        supabase
          .from('medicines')
          .select('id', { count: 'exact', head: true })
          .not('deleted_at', 'is', null),
      ]);
      if (docsRes.error && isMissingDeletedAtError(docsRes.error)) {
        setTrashSupported(false);
        setTrashCount(0);
        return;
      }
      setTrashSupported(true);
      const total =
        (docsRes.error ? 0 : docsRes.count ?? 0) + (medsRes.error ? 0 : medsRes.count ?? 0);
      setTrashCount(total);
    } catch {
      // ignore transient errors
    }
  }, []);

  const refreshPendingRequests = useCallback(async () => {
    if (!isAdmin || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      if (!isAdmin) setPendingRequestCount(0);
      return;
    }
    try {
      const res = await fetchPendingAccessRequests();
      setPendingRequestCount(res.supported ? res.requests.length : 0);
    } catch {
      // ignore transient errors
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) {
      void refreshPendingRequests();
    } else {
      setPendingRequestCount(0);
    }
  }, [isAdmin, refreshPendingRequests]);

  const refreshAll = useCallback(async () => {
    await refreshSpaces();
    const [mRes] = await Promise.allSettled([refreshMembers(), refreshMedicines()]);
    const loadedMembers = mRes.status === 'fulfilled' ? mRes.value : membersRef.current;
    await Promise.allSettled([
      refreshRecentDocs(loadedMembers),
      refreshTrashCount(),
      refreshPendingRequests(),
      refreshPinnedIds(),
    ]);
  }, [
    refreshSpaces,
    refreshMembers,
    refreshMedicines,
    refreshRecentDocs,
    refreshTrashCount,
    refreshPendingRequests,
    refreshPinnedIds,
  ]);

  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      void refreshAll();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshAll]);

  useEffect(() => {
    let active = true;
    void purgeLegacyPlaintextCache();

    if (!userId) {
      setLoadingMembers(false);
      setLoadingMedicines(false);
      return;
    }

    Promise.all([loadOfflineSnapshot(userId), listPinnedDocs(userId)])
      .then(([snap, pinned]) => {
        if (!active) return;
        setPinnedDocIds(new Set(pinned.map((p) => p.docId)));
        if (snap) {
          setAllMembers(snap.members ?? []);
          setAllMedicines(snap.medicines ?? []);
          setAllRecentDocs(snap.documents ?? []);
          setLastSyncedAt(snap.updatedAt);
          setLoadingMembers(false);
          setLoadingMedicines(false);
        }
      })
      .finally(() => {
        if (!active) return;
        if (navigator.onLine) {
          void refreshAll().finally(() => {
            if (active) {
              setLoadingMembers(false);
              setLoadingMedicines(false);
            }
          });
        } else {
          setLoadingMembers(false);
          setLoadingMedicines(false);
        }
      });

    return () => {
      active = false;
    };
  }, [userId, refreshAll]);

  const upsertMemberLocal = useCallback(
    (member: Member) => {
      setAllMembers((prev) => {
        const exists = prev.some((m) => m.id === member.id);
        const next = exists
          ? prev.map((m) => (m.id === member.id ? member : m))
          : [...prev, member];
        next.sort((a, b) => a.full_name.localeCompare(b.full_name));
        persistSnapshot(next, medicinesRef.current, recentDocsRef.current);
        return next;
      });
    },
    [persistSnapshot],
  );

  const removeMemberLocal = useCallback(
    (memberId: string) => {
      setAllMembers((prev) => {
        const next = prev.filter((m) => m.id !== memberId);
        persistSnapshot(next, medicinesRef.current, recentDocsRef.current);
        return next;
      });
    },
    [persistSnapshot],
  );

  const upsertMedicineLocal = useCallback(
    (medicine: MedicineRecord) => {
      setAllMedicines((prev) => {
        const exists = prev.some((m) => m.id === medicine.id);
        const next = exists
          ? prev.map((m) => (m.id === medicine.id ? medicine : m))
          : [medicine, ...prev];
        persistSnapshot(membersRef.current, next, recentDocsRef.current);
        return next;
      });
    },
    [persistSnapshot],
  );

  const removeMedicineLocal = useCallback(
    (medicineId: string) => {
      setAllMedicines((prev) => {
        const next = prev.filter((m) => m.id !== medicineId);
        persistSnapshot(membersRef.current, next, recentDocsRef.current);
        return next;
      });
    },
    [persistSnapshot],
  );

  const invalidateDocuments = useCallback(() => {
    setDocsVersion((v) => v + 1);
    if (navigator.onLine) {
      void refreshRecentDocs().catch(() => {});
      void refreshTrashCount();
      void refreshPinnedIds();
    }
  }, [refreshRecentDocs, refreshTrashCount, refreshPinnedIds]);

  return (
    <VaultCacheContext.Provider
      value={{
        members,
        medicines,
        recentDocs,
        allMembers,
        allMedicines,
        allRecentDocs,
        spaces,
        spacesSupported,
        activeSpaceId,
        activeSpace,
        setActiveSpaceId,
        refreshSpaces,
        pinnedDocIds,
        refreshPinnedIds,
        loadingMembers,
        loadingMedicines,
        medicinesTableMissing,
        isOffline,
        lastSyncedAt,
        docsVersion,
        trashCount,
        trashSupported,
        pendingRequestCount,
        refreshAll,
        refreshMembers,
        refreshMedicines,
        refreshRecentDocs,
        refreshTrashCount,
        refreshPendingRequests,
        upsertMemberLocal,
        removeMemberLocal,
        upsertMedicineLocal,
        removeMedicineLocal,
        invalidateDocuments,
      }}
    >
      {children}
    </VaultCacheContext.Provider>
  );
}

export function useVaultCache(): VaultCacheContextValue {
  const ctx = useContext(VaultCacheContext);
  if (!ctx) throw new Error('useVaultCache must be used within VaultCacheProvider');
  return ctx;
}
