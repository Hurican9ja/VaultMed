import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowUpRight,
  CalendarClock,
  CalendarPlus,
  FolderKanban,
  Moon,
  Pill,
  Pin,
  Stethoscope,
  Sun,
  Sunset,
  WifiOff,
} from 'lucide-react';
import { DOC_TYPE_VISUAL } from './VisualReportTile';
import { DOC_TYPES } from '../lib/constants';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
import { EASE_OUT, MOTION_DURATION } from '../lib/motion';
import { formatDocDate } from '../lib/search';
import type { DocType, MedicineRecord, Member, SearchDocumentRow } from '../lib/types';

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

export function HomeBentoHub({
  members,
  recentDocs,
  medicines,
  pinnedMemberIds,
  pinnedDocIds,
  nextVisitDoc,
  activeDocType,
  activeMemberId,
  onSelectDocType,
  onSelectMember,
  onAddCalendar,
}: {
  members: Member[];
  recentDocs: SearchDocumentRow[];
  medicines: MedicineRecord[];
  pinnedMemberIds: string[];
  pinnedDocIds: Set<string>;
  nextVisitDoc: SearchDocumentRow | null;
  activeDocType: DocType | null;
  activeMemberId: string | null;
  onSelectDocType: (type: DocType | null) => void;
  onSelectMember: (memberId: string | null) => void;
  onAddCalendar: (doc: SearchDocumentRow) => void;
}) {
  const activeDocs = recentDocs.filter((d) => !d.deleted_at);
  const latestDoc = activeDocs[0] ?? null;
  const activeMeds = medicines.filter((m) => m.active);
  const morningCount = activeMeds.filter((m) => m.timing?.includes('morning')).length;
  const afternoonCount = activeMeds.filter((m) => m.timing?.includes('afternoon')).length;
  const nightCount = activeMeds.filter((m) => m.timing?.includes('night')).length;

  const typeCounts = new Map<DocType, number>();
  for (const d of activeDocs) {
    typeCounts.set(d.doc_type, (typeCounts.get(d.doc_type) ?? 0) + 1);
  }
  const visibleCategories = DOC_TYPES.filter(
    (t) => (typeCounts.get(t.value) ?? 0) > 0 || ['lab', 'prescription', 'scan', 'bill'].includes(t.value),
  ).slice(0, 6);

  // Float pinned family members first so favorites always anchor the row
  const orderedMembers = [...members].sort((a, b) => {
    const aPin = pinnedMemberIds.includes(a.id) ? 0 : 1;
    const bPin = pinnedMemberIds.includes(b.id) ? 0 : 1;
    if (aPin !== bPin) return aPin - bPin;
    return a.full_name.localeCompare(b.full_name);
  });

  const visitBadge = nextVisitDoc?.follow_up_date ? monthDayBadge(nextVisitDoc.follow_up_date) : null;

  return (
    <div className="space-y-5">
      {/* Row 1: Vibrant Asymmetric Bento Grid (1 hero + 2-up mini tiles on mobile) */}
      <div className="grid grid-cols-2 md:grid-cols-12 gap-3 sm:gap-3.5">
        {/* Hero Tile: Upcoming Visit OR Latest Report Spotlight */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: MOTION_DURATION.base, ease: EASE_OUT }}
          className="col-span-2 md:col-span-6"
        >
          {nextVisitDoc && nextVisitDoc.follow_up_date && visitBadge ? (
            <div className="h-full rounded-3xl border border-[var(--vm-amber-border)] bg-[var(--vm-amber-bg)] p-5 flex flex-col justify-between gap-4 shadow-[var(--vm-card-shadow)]">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-14 h-14 rounded-2xl bg-[var(--vm-surface)] border border-[var(--vm-amber-border)] flex flex-col items-center justify-center shrink-0 shadow-xs">
                    <span className="text-xs font-bold leading-none text-[var(--vm-amber-fg)]">
                      {visitBadge.month}
                    </span>
                    <span className="text-xl font-bold leading-tight tabular-nums text-[var(--vm-text)]">
                      {visitBadge.day}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--vm-amber-fg)]">
                      <CalendarClock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {daysUntil(nextVisitDoc.follow_up_date)}
                    </span>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--vm-text)] truncate">
                      {nextVisitDoc.doctor_name || nextVisitDoc.clinic_name || 'Doctor Follow-up'}
                    </h2>
                    <p className="text-xs text-[var(--vm-text-secondary)] truncate">
                      For {nextVisitDoc.member_name}
                      {nextVisitDoc.doctor_name && nextVisitDoc.clinic_name
                        ? ` · ${nextVisitDoc.clinic_name}`
                        : ''}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to={`/documents/${nextVisitDoc.id}`}
                  className="min-h-10 px-3.5 rounded-xl bg-[var(--vm-surface)] border border-[var(--vm-amber-border)] hover:bg-[var(--vm-amber-bg-strong)] text-xs font-semibold text-[var(--vm-text)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  Open Report
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={() => onAddCalendar(nextVisitDoc)}
                  className="min-h-10 px-3.5 rounded-xl border border-[var(--vm-amber-border)] bg-transparent hover:bg-[var(--vm-surface)] text-xs font-semibold text-[var(--vm-amber-fg)] inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <CalendarPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Add to Calendar
                </button>
              </div>
            </div>
          ) : latestDoc ? (
            <Link
              to={`/documents/${latestDoc.id}`}
              className="group h-full rounded-3xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-5 flex flex-col justify-between gap-4 shadow-[var(--vm-card-shadow)] transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-[var(--vm-accent)]"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--vm-accent-fg)]">
                    Latest Update · {formatDocDate(latestDoc.doc_date)}
                  </span>
                  <ArrowUpRight
                    className="w-4 h-4 text-[var(--vm-accent-fg)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-[var(--vm-text)] leading-snug line-clamp-2">
                  {latestDoc.clinic_name ||
                    latestDoc.doctor_name ||
                    latestDoc.test_tags[0] ||
                    'Most Recent Medical Record'}
                </h2>
                <p className="text-xs sm:text-sm text-[var(--vm-text-secondary)] line-clamp-2">
                  {latestDoc.ai_summary ||
                    `Saved for ${latestDoc.member_name}${
                      latestDoc.doctor_name && latestDoc.clinic_name
                        ? ` · ${latestDoc.doctor_name}`
                        : ''
                    }`}
                </p>
              </div>
              {latestDoc.lab_values?.[0] && (
                <div className="inline-flex self-start items-center gap-2 rounded-xl bg-[var(--vm-surface)] border border-[var(--vm-accent-border)] px-3 py-1.5 text-xs font-semibold tabular-nums text-[var(--vm-text)]">
                  <span className="text-[var(--vm-text-muted)] font-medium">
                    {latestDoc.lab_values[0].test}
                  </span>
                  <span className="text-[var(--vm-accent-fg)]">
                    {latestDoc.lab_values[0].value}
                    {latestDoc.lab_values[0].unit ? ` ${latestDoc.lab_values[0].unit}` : ''}
                  </span>
                </div>
              )}
            </Link>
          ) : null}
        </motion.div>

        {/* Tile B: Active Medicines Snapshot */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: MOTION_DURATION.base, delay: 0.05, ease: EASE_OUT }}
          className="col-span-1 md:col-span-3"
        >
          <Link
            to="/medicines"
            className="group h-full rounded-3xl border border-[var(--vm-emerald-border)] bg-[var(--vm-emerald-bg)] p-4 sm:p-5 flex flex-col justify-between gap-2.5 sm:gap-3 shadow-[var(--vm-card-shadow)] transition-[border-color,transform] duration-200 hover:-translate-y-0.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="w-9 h-9 rounded-xl bg-[var(--vm-surface)] border border-[var(--vm-emerald-border)] flex items-center justify-center text-[var(--vm-emerald-fg)]">
                <Pill className="w-4 h-4" aria-hidden="true" />
              </div>
              <ArrowUpRight
                className="w-4 h-4 text-[var(--vm-emerald-fg)] opacity-75 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
            </div>
            <div>
              <div className="text-2xl font-bold text-[var(--vm-text)] tabular-nums leading-none">
                {activeMeds.length}
              </div>
              <div className="text-xs font-semibold text-[var(--vm-emerald-fg)] mt-1">
                Active {activeMeds.length === 1 ? 'Medicine' : 'Medicines'}
              </div>
            </div>
            {activeMeds.length > 0 ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--vm-surface)] border border-[var(--vm-emerald-border)] text-xs font-medium tabular-nums text-[var(--vm-text)]">
                  <Sun className="w-3 h-3 text-[var(--vm-amber-fg)]" aria-hidden="true" />
                  {morningCount}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--vm-surface)] border border-[var(--vm-emerald-border)] text-xs font-medium tabular-nums text-[var(--vm-text)]">
                  <Sunset className="w-3 h-3 text-[var(--vm-amber-fg)]" aria-hidden="true" />
                  {afternoonCount}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--vm-surface)] border border-[var(--vm-emerald-border)] text-xs font-medium tabular-nums text-[var(--vm-text)]">
                  <Moon className="w-3 h-3 text-[var(--vm-sky-fg)]" aria-hidden="true" />
                  {nightCount}
                </span>
              </div>
            ) : (
              <span className="text-xs text-[var(--vm-text-muted)]">Tap to add strips</span>
            )}
          </Link>
        </motion.div>

        {/* Tile C: Offline & Explorer Shortcut */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: MOTION_DURATION.base, delay: 0.1, ease: EASE_OUT }}
          className="col-span-1 md:col-span-3"
        >
          <div className="h-full rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] p-4 sm:p-5 flex flex-col justify-between gap-2.5 sm:gap-3 shadow-[var(--vm-card-shadow)]">
            <div className="flex items-center justify-between gap-2">
              <div className="w-9 h-9 rounded-xl bg-[var(--vm-subtle)] border border-[var(--vm-border)] flex items-center justify-center text-[var(--vm-text-secondary)]">
                <WifiOff className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="text-xs font-medium text-[var(--vm-text-muted)] tabular-nums">
                {activeDocs.length} total
              </span>
            </div>
            <div>
              <div className="text-2xl font-bold text-[var(--vm-text)] tabular-nums leading-none">
                {pinnedDocIds.size}
              </div>
              <div className="text-xs font-semibold text-[var(--vm-text-muted)] mt-1">
                Ready Offline
              </div>
            </div>
            <Link
              to="/files"
              className="min-h-9 px-3 rounded-xl bg-[var(--vm-subtle)] hover:bg-[var(--vm-subtle-hover)] text-xs font-semibold text-[var(--vm-text)] inline-flex items-center justify-between gap-1.5 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <FolderKanban className="w-3.5 h-3.5 text-[var(--vm-accent-text)]" aria-hidden="true" />
                Files View
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--vm-text-muted)]" aria-hidden="true" />
            </Link>
          </div>
        </motion.div>
      </div>

      {/* Row 2: Rich Family Cards Strip */}
      {orderedMembers.length > 0 && (
        <section className="space-y-2.5" aria-label="Family members">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--vm-text-muted)]">
              Family
            </h2>
            <Link
              to="/members"
              className="text-xs font-semibold text-[var(--vm-accent-text)] hover:underline whitespace-nowrap"
            >
              Manage →
            </Link>
          </div>
          <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1">
            {orderedMembers.map((m) => {
              const isPinned = pinnedMemberIds.includes(m.id);
              const isActive = activeMemberId === m.id;
              const medCount = activeMeds.filter((med) => med.member_id === m.id).length;
              const docCount = activeDocs.filter((d) => d.member_id === m.id).length;
              return (
                <div
                  key={m.id}
                  className={`shrink-0 w-56 rounded-2xl border p-3.5 flex flex-col justify-between gap-3 transition-[border-color,box-shadow,transform] duration-150 ${
                    isActive
                      ? 'bg-[var(--vm-accent-soft)] border-[var(--vm-accent)] ring-1 ring-teal-500/20'
                      : 'bg-[var(--vm-surface)] border-[var(--vm-border)] hover:border-[var(--vm-accent-border)] shadow-[var(--vm-card-shadow)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectMember(isActive ? null : m.id)}
                    className="flex items-center gap-3 text-left min-w-0 cursor-pointer"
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
                        {docCount} {docCount === 1 ? 'report' : 'reports'} · {medCount} meds
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <Link
                      to={`/members/${m.id}`}
                      className="flex-1 min-h-9 px-2.5 rounded-xl bg-[var(--vm-subtle)] hover:bg-[var(--vm-subtle-hover)] text-xs font-medium text-[var(--vm-text)] inline-flex items-center justify-center transition-colors whitespace-nowrap"
                    >
                      Card
                    </Link>
                    <Link
                      to={`/members/${m.id}/visit`}
                      className="flex-1 min-h-9 px-2.5 rounded-xl bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] hover:bg-[var(--vm-accent-soft-hover)] text-xs font-semibold text-[var(--vm-accent-fg)] inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
                    >
                      <Stethoscope className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Visit
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Row 3: Tinted Category Shelf (Browse in 1 Tap, Zero Typing) */}
      {activeDocs.length > 0 && (
        <section className="space-y-2.5" aria-label="Browse by category">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--vm-text-muted)]">
            Browse Categories
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
            {visibleCategories.map((cat) => {
              const vis = DOC_TYPE_VISUAL[cat.value];
              const Icon = vis.icon;
              const count = typeCounts.get(cat.value) ?? 0;
              const active = activeDocType === cat.value;
              return (
                <button
                  key={cat.value}
                  type="button"
                  onClick={() => onSelectDocType(active ? null : cat.value)}
                  className={`rounded-2xl border p-3 text-left flex flex-col gap-2 cursor-pointer transition-[border-color,transform,background-color] duration-150 hover:-translate-y-0.5 ${
                    active
                      ? `${vis.softBg} border-[var(--vm-accent)] ring-1 ring-teal-500/20`
                      : `bg-[var(--vm-surface)] border-[var(--vm-border)] hover:border-[var(--vm-border-strong)] shadow-[var(--vm-card-shadow)]`
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl border ${vis.border} ${vis.softBg} flex items-center justify-center ${vis.iconFg}`}
                  >
                    <Icon className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[var(--vm-text)] truncate">
                      {vis.label}
                    </div>
                    <div className="text-xs text-[var(--vm-text-muted)] tabular-nums">
                      {count} {count === 1 ? 'file' : 'files'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
