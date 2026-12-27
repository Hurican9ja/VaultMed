import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { fetchPendingAccessRequests } from '../lib/accessRequests';
import { loadOfflineSnapshot, saveOfflineSnapshot } from '../lib/offlineCache';
import { supabase } from '../lib/supabase';
import { isMissingDeletedAtError } from '../lib/trash';
import type { DocumentRecord, MedicineRecord, Member, SearchDocumentRow } from '../lib/types';
import { useAuth } from './AuthContext';

interface VaultCacheContextValue {
  members: Member[];
  medicines: MedicineRecord[];
  recentDocs: SearchDocumentRow[];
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

export function VaultCacheProvider({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [medicines, setMedicines] = useState<MedicineRecord[]>([]);
  const [recentDocs, setRecentDocs] = useState<SearchDocumentRow[]>([]);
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

  const membersRef = useRef<Member[]>(members);
  const medicinesRef = useRef<MedicineRecord[]>(medicines);
  const recentDocsRef = useRef<SearchDocumentRow[]>(recentDocs);

  membersRef.current = members;
  medicinesRef.current = medicines;
  recentDocsRef.current = recentDocs;

  const persistSnapshot = useCallback(
    (m: Member[], med: MedicineRecord[], docs: SearchDocumentRow[]) => {
      const updatedAt = new Date().toISOString();
      setLastSyncedAt(updatedAt);
      void saveOfflineSnapshot({
        members: m,
        medicines: med,
        documents: docs.slice(0, 40),
        updatedAt,
      });
    },
    [],
  );

  const refreshMembers = useCallback(async (): Promise<Member[]> => {
    const { data, error } = await supabase
      .from('members')
      .select('*')
      .order('full_name', { ascending: true });
    if (error) throw error;
    const next = (data ?? []) as Member[];
    setMembers(next);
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
    setMedicines(next);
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
        .limit(40);

      if (res.error && isMissingDeletedAtError(res.error)) {
        setTrashSupported(false);
        res = await supabase
          .from('documents')
          .select('*')
          .order('doc_date', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false })
          .limit(40);
      } else if (!res.error) {
        setTrashSupported(true);
      }

      if (res.error) throw res.error;
      const rows = attachMemberInfo(
        (res.data ?? []) as DocumentRecord[],
        knownMembers ?? membersRef.current,
      );
      setRecentDocs(rows);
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
    const [mRes, medRes] = await Promise.allSettled([refreshMembers(), refreshMedicines()]);
    const loadedMembers = mRes.status === 'fulfilled' ? mRes.value : membersRef.current;
    if (medRes.status === 'rejected') {
      // handled gracefully via medicinesTableMissing or cached fallback
    }
    await Promise.allSettled([
      refreshRecentDocs(loadedMembers),
      refreshTrashCount(),
      refreshPendingRequests(),
    ]);
  }, [refreshMembers, refreshMedicines, refreshRecentDocs, refreshTrashCount, refreshPendingRequests]);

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
    loadOfflineSnapshot()
      .then((snap) => {
        if (!active || !snap) return;
        setMembers(snap.members ?? []);
        setMedicines(snap.medicines ?? []);
        setRecentDocs(snap.documents ?? []);
        setLastSyncedAt(snap.updatedAt);
        setLoadingMembers(false);
        setLoadingMedicines(false);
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
  }, [refreshAll]);

  const upsertMemberLocal = useCallback(
    (member: Member) => {
      setMembers((prev) => {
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
      setMembers((prev) => {
        const next = prev.filter((m) => m.id !== memberId);
        persistSnapshot(next, medicinesRef.current, recentDocsRef.current);
        return next;
      });
    },
    [persistSnapshot],
  );

  const upsertMedicineLocal = useCallback(
    (medicine: MedicineRecord) => {
      setMedicines((prev) => {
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
      setMedicines((prev) => {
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
    }
  }, [refreshRecentDocs, refreshTrashCount]);

  return (
    <VaultCacheContext.Provider
      value={{
        members,
        medicines,
        recentDocs,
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
