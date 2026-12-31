import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  CalendarClock,
  ExternalLink,
  FileText,
  Pill,
  Pin,
  Printer,
  Share2,
  Stethoscope,
  WifiOff,
} from 'lucide-react';
import { ShareModal } from '../components/ShareModal';
import { useToast } from '../components/ToastProvider';
import { LabFlagIcon } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { DOC_TYPE_SHORT, FOOD_NOTE_LABEL, MEDICINE_FORM_LABEL } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { getMedicalTermExplanation } from '../lib/medicalGlossary';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
import { getHomePins, PIN_CHANGE_EVENT } from '../lib/pins';
import { formatDocDate } from '../lib/search';
import { buildDoctorSummaryText } from '../lib/share';
import { getSignedFileUrl } from '../lib/storage';
import { supabase } from '../lib/supabase';
import { isMissingDeletedAtError } from '../lib/trash';
import { useAppBack } from '../lib/useAppBack';
import type { DocumentRecord, LabValue, MedicineRecord, SearchDocumentRow } from '../lib/types';

export function VisitModePage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const { user } = useAuth();
  const goBack = useAppBack(id ? `/members/${id}` : '/members');
  const { members, medicines, recentDocs, pinnedDocIds, isOffline } = useVaultCache();
  const member = members.find((m) => m.id === id) ?? null;

  const [docs, setDocs] = useState<SearchDocumentRow[]>(() =>
    recentDocs.filter((d) => d.member_id === id),
  );
  const [homePins, setHomePins] = useState(() => getHomePins(user?.id));
  const [shareTarget, setShareTarget] = useState<SearchDocumentRow | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setHomePins(getHomePins(user?.id));
    sync();
    window.addEventListener(PIN_CHANGE_EVENT, sync);
    return () => window.removeEventListener(PIN_CHANGE_EVENT, sync);
  }, [user?.id]);

  useEffect(() => {
    if (!id || isOffline) {
      setDocs(recentDocs.filter((d) => d.member_id === id));
      return;
    }
    let cancelled = false;
    supabase
      .from('documents')
      .select('*')
      .eq('member_id', id)
      .is('deleted_at', null)
      .order('doc_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .then(async (res) => {
        if (cancelled) return;
        let data = res.data;
        if (res.error && isMissingDeletedAtError(res.error)) {
          const fallback = await supabase
            .from('documents')
            .select('*')
            .eq('member_id', id)
            .order('doc_date', { ascending: false, nullsFirst: false })
            .order('created_at', { ascending: false });
          data = fallback.data;
        }
        if (cancelled || !data || !member) return;
        setDocs(
          (data as DocumentRecord[]).map((d) => ({
            ...d,
            member_name: member.full_name,
            member_aliases: member.aliases ?? [],
          })),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [id, member, isOffline, recentDocs]);

  const activeMeds = useMemo(
    () => medicines.filter((m) => m.member_id === id && m.active),
    [medicines, id],
  );

  const groupedMeds = useMemo(() => {
    const groups: Record<'morning' | 'afternoon' | 'night' | 'unscheduled', MedicineRecord[]> = {
      morning: [],
      afternoon: [],
      night: [],
      unscheduled: [],
    };
    for (const med of activeMeds) {
      if (!med.timing || med.timing.length === 0) {
        groups.unscheduled.push(med);
      } else {
        for (const t of med.timing) {
          groups[t].push(med);
        }
      }
    }
    return groups;
  }, [activeMeds]);

  const latestLabs = useMemo(() => {
    const seen = new Map<string, LabValue & { docId: string; date: string | null }>();
    for (const doc of docs) {
      for (const lv of doc.lab_values ?? []) {
        const key = lv.test.trim().toLowerCase();
        if (!seen.has(key)) {
          seen.set(key, { ...lv, docId: doc.id, date: doc.doc_date });
        }
      }
    }
    return Array.from(seen.values());
  }, [docs]);

  const pinnedReports = useMemo(
    () => docs.filter((d) => homePins.docIds.includes(d.id)),
    [docs, homePins.docIds],
  );

  const followUps = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return docs
      .filter((d) => Boolean(d.follow_up_date) && d.follow_up_date! >= today)
      .sort((a, b) => (a.follow_up_date ?? '').localeCompare(b.follow_up_date ?? ''));
  }, [docs]);

  const nextVisit = followUps[0] ?? null;

  const handleCopySummary = async () => {
    if (!member) return;
    const text = buildDoctorSummaryText(member, activeMeds, latestLabs, followUps);
    try {
      await navigator.clipboard.writeText(text);
      toast({ message: 'Copied doctor visit summary!', tone: 'success' });
    } catch {
      toast({ message: 'Could not copy automatically.', tone: 'error' });
    }
  };

  const handleOpenFile = async (doc: SearchDocumentRow) => {
    const first = doc.files?.[0];
    if (!first) return;
    setOpeningId(doc.id);
    try {
      const url = await getSignedFileUrl(first.path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast({
        message: toFriendlyErrorMessage(err, 'Open the report to view offline copy.'),
        tone: 'error',
      });
    } finally {
      setOpeningId(null);
    }
  };

  if (!member) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={goBack}
          className="min-h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Family member not found.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-3xl mx-auto pb-8">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <button
          type="button"
          onClick={goBack}
          className="min-h-11 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Exit Visit Mode
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="min-h-11 px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-4 h-4" /> Share Summary
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-11 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" /> Print
          </button>
        </div>
      </div>

      {/* High-Contrast Patient Header */}
      <section className="rounded-2xl border-2 border-teal-700 bg-white p-5 space-y-3">
        <div className="flex items-center gap-3.5">
          <div
            className={`w-14 h-14 rounded-2xl border text-lg font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(
              member.id,
            )}`}
            aria-hidden="true"
          >
            {getMemberInitials(member.full_name)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-teal-700">
              <Stethoscope className="w-3.5 h-3.5" aria-hidden="true" />
              Doctor Visit Mode
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 leading-tight">
              {member.full_name}
            </h1>
            {isOffline && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 mt-1">
                <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                Showing offline saved snapshot
              </span>
            )}
          </div>
        </div>

        {(member.conditions?.length ?? 0) > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {member.conditions.map((c) => (
              <span
                key={c}
                className="px-3 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-sm font-semibold"
              >
                {c}
              </span>
            ))}
          </div>
        )}

        {member.notes && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 font-medium">
            {member.notes}
          </div>
        )}

        {nextVisit && (
          <div className="flex items-center gap-2 text-sm text-slate-700 pt-1">
            <CalendarClock className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
            <span>
              Next visit scheduled:{' '}
              <strong className="tabular-nums">{formatDocDate(nextVisit.follow_up_date ?? null)}</strong>
              {nextVisit.doctor_name ? ` · ${nextVisit.doctor_name}` : ''}
            </span>
          </div>
        )}
      </section>

      {/* Active Medicines by Time of Day */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900 inline-flex items-center gap-2">
            <Pill className="w-5 h-5 text-teal-700" aria-hidden="true" />
            Active Medicines ({activeMeds.length})
          </h2>
          <Link to="/medicines" className="text-xs font-semibold text-teal-700 hover:underline print:hidden">
            Manage
          </Link>
        </div>

        {activeMeds.length === 0 ? (
          <p className="text-sm text-slate-500">No active medicines recorded yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                ['morning', 'Morning'],
                ['afternoon', 'Afternoon'],
                ['night', 'Night'],
                ['unscheduled', 'Timing not set'],
              ] as const
            ).map(([slot, label]) => {
              const list = groupedMeds[slot];
              if (list.length === 0) return null;
              return (
                <div key={slot} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-600">
                    {label} ({list.length})
                  </div>
                  <ul className="space-y-1.5">
                    {list.map((med) => (
                      <li key={med.id} className="text-sm text-slate-900">
                        <span className="font-semibold">{med.brand_name}</span>
                        {med.strength ? <span className="text-slate-600"> · {med.strength}</span> : null}
                        <div className="text-xs text-slate-500">
                          {MEDICINE_FORM_LABEL[med.form]}
                          {med.food_note && med.food_note !== 'none'
                            ? ` · ${FOOD_NOTE_LABEL[med.food_note]}`
                            : ''}
                          {med.generic_salt ? ` · ${med.generic_salt}` : ''}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Latest Lab Values */}
      {latestLabs.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-lg font-bold text-slate-900 inline-flex items-center gap-2">
            <Activity className="w-5 h-5 text-teal-700" aria-hidden="true" />
            Latest Lab Values ({latestLabs.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {latestLabs.slice(0, 12).map((lv, idx) => {
              const meaning = getMedicalTermExplanation(lv.test);
              return (
                <Link
                  key={`${lv.test}-${idx}`}
                  to={`/documents/${lv.docId}`}
                  className={`rounded-xl border p-3 flex flex-col gap-0.5 hover:shadow-xs transition-shadow ${
                    lv.flag === 'high'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : lv.flag === 'low'
                        ? 'bg-amber-50 border-amber-200 text-amber-950'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{lv.test}</span>
                    <span className="inline-flex items-center gap-1 text-sm font-bold tabular-nums">
                      <span>
                        {lv.value}
                        {lv.unit ? ` ${lv.unit}` : ''}
                      </span>
                      <LabFlagIcon flag={lv.flag} className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <div className="text-xs opacity-80 flex items-center justify-between gap-2">
                    <span className="truncate">{meaning ?? 'Original lab value'}</span>
                    <span className="shrink-0 tabular-nums">{formatDocDate(lv.date)}</span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Pinned & Recent Reports */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="text-lg font-bold text-slate-900 inline-flex items-center gap-2">
          <FileText className="w-5 h-5 text-teal-700" aria-hidden="true" />
          Key &amp; Recent Reports ({pinnedReports.length > 0 ? `${pinnedReports.length} pinned · ` : ''}
          {docs.length} total)
        </h2>

        {docs.length === 0 ? (
          <p className="text-sm text-slate-500">No reports uploaded for {member.full_name} yet.</p>
        ) : (
          <div className="space-y-2">
            {(pinnedReports.length > 0 ? [...pinnedReports, ...docs.filter((d) => !homePins.docIds.includes(d.id))] : docs)
              .slice(0, 8)
              .map((doc) => {
                const isPinnedHome = homePins.docIds.includes(doc.id);
                const isOfflineSaved = pinnedDocIds.has(doc.id);
                return (
                  <div
                    key={doc.id}
                    className="rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <Link to={`/documents/${doc.id}`} className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isPinnedHome && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase text-teal-700">
                            <Pin className="w-3 h-3" aria-hidden="true" /> Pinned
                          </span>
                        )}
                        <span className="text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md">
                          {DOC_TYPE_SHORT[doc.doc_type]}
                        </span>
                        <span className="text-xs text-slate-500 tabular-nums">
                          {formatDocDate(doc.doc_date)}
                        </span>
                        {isOfflineSaved && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-700">
                            <WifiOff className="w-3 h-3" aria-hidden="true" /> Offline
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {doc.clinic_name || doc.doctor_name || doc.test_tags[0] || doc.condition_tags[0] || 'Medical Record'}
                      </div>
                    </Link>
                    <div className="flex items-center gap-1.5 print:hidden">
                      {(doc.files?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          disabled={openingId === doc.id}
                          onClick={() => void handleOpenFile(doc)}
                          className="min-h-10 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> Open
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShareTarget(doc)}
                        className="min-h-10 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" aria-hidden="true" /> Share
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </section>

      <ShareModal
        open={Boolean(shareTarget)}
        docs={shareTarget ? [shareTarget] : []}
        memberNameById={new Map([[member.id, member.full_name]])}
        onClose={() => setShareTarget(null)}
      />
    </div>
  );
}
