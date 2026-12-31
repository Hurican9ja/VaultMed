import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  CalendarClock,
  CalendarPlus,
  Loader2,
  Pill,
  Pin,
  PinOff,
  Plus,
  Printer,
  Share2,
  Stethoscope,
  User,
} from 'lucide-react';
import { DocumentCard } from '../components/DocumentCard';
import { ShareModal } from '../components/ShareModal';
import { useToast } from '../components/ToastProvider';
import { LabFlagIcon } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { downloadFollowUpIcs } from '../lib/calendar';
import { getMedicalTermExplanation } from '../lib/medicalGlossary';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
import {
  getHomePins,
  isMemberPinnedOnHome,
  PIN_CHANGE_EVENT,
  togglePinnedMember,
} from '../lib/pins';
import { useAppBack } from '../lib/useAppBack';
import { FOOD_NOTE_LABEL, MEDICINE_FORM_LABEL } from '../lib/constants';
import { formatDocDate } from '../lib/search';
import { buildDoctorSummaryText } from '../lib/share';
import { supabase } from '../lib/supabase';
import { isMissingDeletedAtError } from '../lib/trash';
import type { DocumentRecord, LabValue, MedicineRecord, SearchDocumentRow } from '../lib/types';

export function MemberDetailPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const { user } = useAuth();
  const goBack = useAppBack('/members');
  const { members, medicines, recentDocs, pinnedDocIds, isOffline } = useVaultCache();
  const member = members.find((m) => m.id === id) ?? null;
  const [homePinned, setHomePinned] = useState<boolean>(() =>
    id ? isMemberPinnedOnHome(getHomePins(user?.id), id) : false,
  );

  useEffect(() => {
    if (!id) return;
    const sync = () => setHomePinned(isMemberPinnedOnHome(getHomePins(user?.id), id));
    sync();
    window.addEventListener(PIN_CHANGE_EVENT, sync);
    return () => window.removeEventListener(PIN_CHANGE_EVENT, sync);
  }, [id, user?.id]);

  const [docs, setDocs] = useState<SearchDocumentRow[]>(() =>
    recentDocs.filter((d) => d.member_id === id),
  );
  const [loading, setLoading] = useState(true);
  const [shareTarget, setShareTarget] = useState<SearchDocumentRow | null>(null);

  useEffect(() => {
    if (!id) return;
    if (isOffline) {
      setDocs(recentDocs.filter((d) => d.member_id === id));
      setLoading(false);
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
        if (cancelled) return;
        if (data && member) {
          setDocs(
            (data as DocumentRecord[]).map((d) => ({
              ...d,
              member_name: member.full_name,
              member_aliases: member.aliases ?? [],
            })),
          );
        }
        setLoading(false);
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

  const followUps = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return docs
      .filter((d) => Boolean(d.follow_up_date) && d.follow_up_date! >= today)
      .sort((a, b) => (a.follow_up_date ?? '').localeCompare(b.follow_up_date ?? ''));
  }, [docs]);

  if (!member) {
    return (
      <div className="space-y-4">
        <Link to="/members" className="inline-flex items-center gap-1.5 text-sm text-teal-700 font-medium">
          <ArrowLeft className="w-4 h-4" /> Back to Family Profiles
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Family member profile not found.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Vibrant Health Card Hero */}
      <header className="rounded-3xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-5 sm:p-6 shadow-[var(--vm-card-shadow)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <button
              type="button"
              onClick={goBack}
              className="print:hidden shrink-0 w-11 h-11 rounded-xl border border-[var(--vm-accent-border)] bg-[var(--vm-surface)] flex items-center justify-center text-[var(--vm-text-secondary)] hover:bg-[var(--vm-subtle)] cursor-pointer"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-3.5 min-w-0">
              <span
                className={`w-14 h-14 rounded-2xl border text-lg font-bold flex items-center justify-center shrink-0 shadow-xs ${getMemberAvatarTone(
                  member.id,
                )}`}
                aria-hidden="true"
              >
                {getMemberInitials(member.full_name)}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[var(--vm-accent-fg)]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-[var(--vm-accent-fg)] uppercase tracking-wide">
                    Health Card
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-bold text-[var(--vm-text)] truncate">
                  {member.full_name}
                </h1>
                {member.aliases?.length > 0 && (
                  <p className="text-xs text-[var(--vm-text-secondary)] truncate">
                    Also known as: {member.aliases.join(', ')}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums">
            <span className="px-3 py-1.5 rounded-xl bg-[var(--vm-surface)] border border-[var(--vm-accent-border)] text-[var(--vm-text)]">
              {docs.length} {docs.length === 1 ? 'report' : 'reports'}
            </span>
            <span className="px-3 py-1.5 rounded-xl bg-[var(--vm-surface)] border border-[var(--vm-accent-border)] text-[var(--vm-text)]">
              {activeMeds.length} active {activeMeds.length === 1 ? 'med' : 'meds'}
            </span>
          </div>
        </div>

        <div className="print:hidden flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const res = togglePinnedMember(user?.id, member.id);
              setHomePinned(res.pinned);
              toast({
                message: res.pinned
                  ? `Pinned ${member.full_name} to Home.`
                  : `Unpinned ${member.full_name} from Home.`,
                tone: 'info',
              });
            }}
            aria-pressed={homePinned}
            className={`min-h-11 px-3.5 rounded-xl border text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              homePinned
                ? 'border-[var(--vm-accent)] bg-[var(--vm-surface)] text-[var(--vm-accent-fg)]'
                : 'border-[var(--vm-accent-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)]'
            }`}
          >
            {homePinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
            <span>{homePinned ? 'Pinned' : 'Pin'}</span>
          </button>
          <Link
            to={`/members/${member.id}/visit`}
            className="min-h-11 px-3.5 rounded-xl border border-[var(--vm-accent-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text)] text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Stethoscope className="w-4 h-4 text-[var(--vm-accent-text)]" aria-hidden="true" />
            <span>Show Doctor</span>
          </Link>
          <Link
            to={`/upload?member=${member.id}`}
            className="min-h-11 px-3.5 rounded-xl border border-[var(--vm-accent-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-accent-fg)] text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add Report</span>
          </Link>
          <button
            type="button"
            onClick={() => {
              const summary = buildDoctorSummaryText(member, activeMeds, latestLabs, followUps);
              if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
                navigator
                  .share({ title: `${member.full_name} — Health Summary`, text: summary })
                  .catch(() => {});
              } else {
                void navigator.clipboard
                  .writeText(summary)
                  .then(() =>
                    toast({ message: 'Copied WhatsApp-ready doctor summary!', tone: 'success' }),
                  )
                  .catch(() => toast({ message: 'Could not copy summary.', tone: 'error' }));
              }
            }}
            className="min-h-10 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-4 h-4" aria-hidden="true" /> Share Summary
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Print</span>
          </button>
        </div>
      </header>

      {/* Emergency / Key Conditions & Notes */}
      {(member.conditions?.length > 0 || member.notes) && (
        <section className="bg-[var(--vm-rose-bg)] rounded-2xl border border-[var(--vm-rose-border)] p-4 sm:p-5 space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wide text-[var(--vm-rose-fg)]">
            Emergency &amp; Key Info
          </div>
          {member.conditions?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {member.conditions.map((c) => (
                <span
                  key={c}
                  className="px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-xs font-medium"
                >
                  {c}
                </span>
              ))}
            </div>
          )}
          {member.notes && <p className="text-sm text-slate-800 font-medium leading-relaxed">{member.notes}</p>}
        </section>
      )}

      {/* Active Medicines Schedule (Doctor-visit ready!) */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Pill className="w-4 h-4 text-teal-700" aria-hidden="true" />
            Medicines Taking Now ({activeMeds.length})
          </h2>
          <Link to="/medicines" className="print:hidden text-xs font-medium text-teal-700 hover:underline">
            Edit Medicines
          </Link>
        </div>

        {activeMeds.length === 0 ? (
          <p className="text-xs text-slate-500">No active medicines recorded yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(['morning', 'afternoon', 'night'] as const).map((slot) => (
              <div key={slot} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  {slot}
                </div>
                {groupedMeds[slot].length === 0 ? (
                  <p className="text-[11px] text-slate-400">None</p>
                ) : (
                  <ul className="space-y-1.5">
                    {groupedMeds[slot].map((med) => (
                      <li key={med.id} className="text-xs">
                        <div className="font-semibold text-slate-900">
                          {med.brand_name}{' '}
                          {med.strength && <span className="font-normal text-slate-500">{med.strength}</span>}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {MEDICINE_FORM_LABEL[med.form] ?? med.form}
                          {med.food_note !== 'none' ? ` · ${FOOD_NOTE_LABEL[med.food_note]}` : ''}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}

        {groupedMeds.unscheduled.length > 0 && (
          <div className="pt-1 text-xs text-slate-600">
            <span className="font-medium">No timing set:</span>{' '}
            {groupedMeds.unscheduled.map((m) => m.brand_name).join(', ')}
          </div>
        )}
      </section>

      {/* Latest Lab Values */}
      {latestLabs.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Activity className="w-4 h-4 text-teal-700" aria-hidden="true" />
            Latest Test Results
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {latestLabs.map((lv) => {
              const glossary = getMedicalTermExplanation(lv.test);
              return (
                <Link
                  key={lv.test}
                  to={`/documents/${lv.docId}`}
                  title={glossary ?? undefined}
                  className={`rounded-xl border p-3 transition-colors hover:border-teal-300 ${
                    lv.flag === 'high'
                      ? 'bg-rose-50 border-rose-200'
                      : lv.flag === 'low'
                        ? 'bg-amber-50 border-amber-200'
                        : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="text-[11px] font-medium text-slate-700 truncate">{lv.test}</div>
                  {glossary && (
                    <div className="text-[10px] text-slate-500 truncate mt-0.5">{glossary}</div>
                  )}
                  <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {lv.value} {lv.unit && <span className="text-xs font-normal text-slate-500">{lv.unit}</span>}
                  </div>
                  <div className="flex items-center justify-between gap-1 mt-1">
                    <span className="text-xs text-slate-500 tabular-nums">
                      {formatDocDate(lv.date)}
                    </span>
                    {lv.flag && (
                      <span
                        className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
                          lv.flag === 'high'
                            ? 'text-rose-800'
                            : lv.flag === 'low'
                              ? 'text-amber-900'
                              : 'text-emerald-800'
                        }`}
                      >
                        <LabFlagIcon flag={lv.flag} />
                        <span>
                          {lv.flag === 'high' ? 'High' : lv.flag === 'low' ? 'Low' : 'Normal'}
                        </span>
                      </span>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Upcoming Follow-ups */}
      {followUps.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-amber-600" aria-hidden="true" />
            Upcoming Visits
          </h2>
          <div className="space-y-2">
            {followUps.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs"
              >
                <div>
                  <div className="font-semibold text-amber-900 tabular-nums">
                    {formatDocDate(d.follow_up_date ?? null)}
                  </div>
                  <div className="text-slate-700">
                    {[d.doctor_name, d.clinic_name].filter(Boolean).join(' · ') || 'Follow-up visit'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadFollowUpIcs({
                      title: `${member.full_name} — ${d.doctor_name || d.clinic_name || 'Medical Follow-up'}`,
                      date: d.follow_up_date!,
                      description: d.ai_summary || d.note || 'VaultMed follow-up reminder',
                      location: [d.clinic_name, d.location].filter(Boolean).join(', '),
                    })
                  }
                  className="print:hidden min-h-10 px-3 rounded-lg bg-white border border-amber-200 text-amber-900 font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-amber-100"
                >
                  <CalendarPlus className="w-3.5 h-3.5" /> Add to Calendar
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Chronological Timeline */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">
          All Reports ({docs.length})
        </h2>
        {loading ? (
          <div className="py-8 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
          </div>
        ) : docs.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            No documents uploaded for {member.full_name} yet.
          </div>
        ) : (
          <div className="space-y-3">
            {docs.map((doc) => (
              <DocumentCard
                key={doc.id}
                doc={doc}
                isOfflineSaved={pinnedDocIds.has(doc.id)}
                onShare={(target) => setShareTarget(target)}
              />
            ))}
          </div>
        )}
      </section>

      <ShareModal
        open={Boolean(shareTarget)}
        docs={shareTarget ? [shareTarget] : []}
        memberNameById={new Map(members.map((m) => [m.id, m.full_name]))}
        onClose={() => setShareTarget(null)}
      />
    </div>
  );
}
