import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  ChevronRight,
  FileText,
  FlaskConical,
  Minus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { LabFlagIcon } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
import { EASE_OUT, SPRING_SNAPPY, STAGGER_ITEM, STAGGER_LIST } from '../lib/motion';
import { fetchAccountProfiles, getProfileDisplayName } from '../lib/profiles';
import { extractLabTrends, type LabTrendSeries } from '../lib/queryEngine';
import { formatDocDate } from '../lib/search';
import { computeLabStatusSummary, parseRefRange } from '../lib/stats';

type TimeRange = 'all' | '1y' | '6m';
type TrendFilter = 'all' | 'check' | 'normal';

function buildSmoothSvgPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  let d = `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    const mx = (p0.x + p1.x) / 2;
    d += ` C ${mx.toFixed(1)} ${p0.y.toFixed(1)}, ${mx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function formatDelta(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const rounded = Math.round(val * 100) / 100;
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function MiniLabSparkline({ values, endpointColor }: { values: number[]; endpointColor: string }) {
  if (values.length < 2) return null;
  const w = 64;
  const h = 24;
  const pad = 4;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => ({
    x: pad + (i / (values.length - 1)) * (w - pad * 2),
    y: pad + (1 - (v - min) / span) * (h - pad * 2),
  }));
  const d = buildSmoothSvgPath(pts);
  const last = pts[pts.length - 1]!;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0 overflow-visible" aria-hidden="true">
      <path d={d} fill="none" stroke="var(--vm-accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last.x} cy={last.y} r="5" fill={endpointColor} opacity="0.22" />
      <circle cx={last.x} cy={last.y} r="2.8" fill={endpointColor} />
    </svg>
  );
}

function SmoothLabTrendCard({ series }: { series: LabTrendSeries }) {
  const points = series.points;
  const [selectedIdx, setSelectedIdx] = useState(Math.max(0, points.length - 1));

  useEffect(() => {
    setSelectedIdx(Math.max(0, points.length - 1));
  }, [series.testKey, points.length]);

  const safeIdx = Math.min(selectedIdx, Math.max(0, points.length - 1));
  const activePoint = points[safeIdx]!;
  const latestRef = [...points].reverse().find((p) => p.refRange)?.refRange ?? null;
  const parsedRef = parseRefRange(latestRef);

  const values = points.map((p) => p.valueNum);
  if (parsedRef?.low !== null && parsedRef?.low !== undefined) values.push(parsedRef.low);
  if (parsedRef?.high !== null && parsedRef?.high !== undefined) values.push(parsedRef.high);

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const padVal = Math.max((rawMax - rawMin) * 0.18, 0.5);
  const minVal = rawMin - padVal;
  const maxVal = rawMax + padVal;
  const span = maxVal - minVal || 1;

  const width = 360;
  const height = 136;
  const px = 42;
  const pe = 18;
  const py = 18;
  const innerW = width - px - pe;
  const innerH = height - py * 2;

  const toX = (i: number) =>
    points.length === 1 ? px + innerW / 2 : px + (i / (points.length - 1)) * innerW;
  const toY = (v: number) => py + (1 - (v - minVal) / span) * innerH;

  const screenPts = points.map((p, i) => ({ x: toX(i), y: toY(p.valueNum) }));
  const linePath = buildSmoothSvgPath(screenPts);
  const areaPath =
    screenPts.length > 1
      ? `${linePath} L ${screenPts[screenPts.length - 1]!.x.toFixed(1)} ${(height - py).toFixed(1)} L ${screenPts[0]!.x.toFixed(1)} ${(height - py).toFixed(1)} Z`
      : '';

  const bandY1 = parsedRef?.high !== null && parsedRef?.high !== undefined ? toY(parsedRef.high) : py;
  const bandY2 = parsedRef?.low !== null && parsedRef?.low !== undefined ? toY(parsedRef.low) : height - py;
  const bandTop = Math.max(py, Math.min(bandY1, bandY2));
  const bandBottom = Math.min(height - py, Math.max(bandY1, bandY2));
  const bandHeight = Math.max(0, bandBottom - bandTop);

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const delta = Number((last.valueNum - first.valueNum).toFixed(2));

  const gradId = `lab-area-${series.testKey.replace(/[^a-z0-9]/gi, '')}`;

  return (
    <motion.div
      variants={STAGGER_ITEM}
      className="rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-4 sm:p-5 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[var(--vm-text)] truncate">
            {series.testLabel}
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold text-[var(--vm-text)] tabular-nums leading-none">
              {activePoint.valueRaw}
            </span>
            {series.unit && (
              <span className="text-xs font-medium text-[var(--vm-text-muted)]">
                {series.unit}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <LabFlagIcon flag={activePoint.flag} />
          {points.length > 1 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--vm-subtle)] text-xs font-semibold text-[var(--vm-text-secondary)] tabular-nums">
              {delta > 0 ? (
                <ArrowUp className="w-3 h-3 text-[var(--vm-rose-fg)]" aria-hidden="true" />
              ) : delta < 0 ? (
                <ArrowDown className="w-3 h-3 text-[var(--vm-emerald-fg)]" aria-hidden="true" />
              ) : (
                <Minus className="w-3 h-3" aria-hidden="true" />
              )}
              {formatDelta(delta)} overall
            </span>
          )}
        </div>
      </div>

      <div className="rounded-xl bg-[var(--vm-canvas)] border border-[var(--vm-border)] px-2 py-2.5">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label={`${series.testLabel} trend chart from ${formatDocDate(first.date)} to ${formatDocDate(last.date)}`}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--vm-accent)" stopOpacity="0.24" />
              <stop offset="100%" stopColor="var(--vm-accent)" stopOpacity="0" />
            </linearGradient>
          </defs>

          {parsedRef && bandHeight > 4 && (
            <>
              <rect
                x={px - 6}
                y={bandTop}
                width={innerW + 12}
                height={bandHeight}
                rx={8}
                fill="var(--vm-emerald-bg)"
                opacity="0.85"
              />
              <line
                x1={px - 6}
                x2={px + innerW + 6}
                y1={bandTop}
                y2={bandTop}
                stroke="var(--vm-emerald-fg)"
                strokeOpacity="0.28"
                strokeDasharray="4 4"
              />
              <line
                x1={px - 6}
                x2={px + innerW + 6}
                y1={bandBottom}
                y2={bandBottom}
                stroke="var(--vm-emerald-fg)"
                strokeOpacity="0.28"
                strokeDasharray="4 4"
              />
              {parsedRef.high !== null && (
                <text x={px - 10} y={bandTop + 4} textAnchor="end" fontSize="11" fill="var(--vm-text-muted)" className="tabular-nums">
                  {parsedRef.high}
                </text>
              )}
              {parsedRef.low !== null && bandHeight > 18 && (
                <text x={px - 10} y={bandBottom + 4} textAnchor="end" fontSize="11" fill="var(--vm-text-muted)" className="tabular-nums">
                  {parsedRef.low}
                </text>
              )}
            </>
          )}

          {points.length === 1 && (
            <line
              x1={px}
              x2={px + innerW}
              y1={screenPts[0]!.y}
              y2={screenPts[0]!.y}
              stroke="var(--vm-border)"
              strokeDasharray="4 4"
            />
          )}

          {areaPath && (
            <motion.path
              d={areaPath}
              fill={`url(#${gradId})`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.45, ease: EASE_OUT }}
            />
          )}

          {points.length > 1 && (
            <motion.path
              d={linePath}
              fill="none"
              stroke="var(--vm-accent)"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.72, ease: EASE_OUT }}
            />
          )}

          {points.map((pt, i) => {
            const { x: cx, y: cy } = screenPts[i]!;
            const isActive = i === safeIdx;
            const fill =
              pt.flag === 'high'
                ? 'var(--vm-rose-fg)'
                : pt.flag === 'low'
                  ? 'var(--vm-amber-fg)'
                  : 'var(--vm-emerald-fg)';
            return (
              <g
                key={`${pt.docId}-${i}`}
                onClick={() => setSelectedIdx(i)}
                onMouseEnter={() => setSelectedIdx(i)}
                className="cursor-pointer"
              >
                <circle cx={cx} cy={cy} r="15" fill="transparent" />
                {isActive && (
                  <motion.circle
                    cx={cx}
                    cy={cy}
                    r="11"
                    fill={fill}
                    opacity="0.22"
                    initial={{ scale: 0.6 }}
                    animate={{ scale: 1 }}
                    transition={SPRING_SNAPPY}
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isActive ? 5.6 : 4}
                  fill={isActive ? fill : 'var(--vm-accent)'}
                  stroke="var(--vm-surface)"
                  strokeWidth="2.2"
                />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Oldest -> Latest range & clickable source */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--vm-text-muted)]">
        <span className="tabular-nums">
          {points.length > 1
            ? `${first.valueRaw} (${formatDocDate(first.date)}) → ${last.valueRaw} (${formatDocDate(last.date)})`
            : `${formatDocDate(activePoint.date)}${latestRef ? ` · Normal ${latestRef}` : ''}`}
        </span>
        <Link
          to={`/documents/${activePoint.docId}`}
          className="font-semibold text-[var(--vm-accent-text)] hover:underline inline-flex items-center gap-1"
        >
          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
          Open report
        </Link>
      </div>
    </motion.div>
  );
}

function LabDonut({
  normal,
  low,
  high,
  total,
}: {
  normal: number;
  low: number;
  high: number;
  total: number;
}) {
  const size = 112;
  const stroke = 11;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const denom = Math.max(1, normal + low + high);
  const segs = [
    { count: normal, color: 'var(--vm-emerald-fg)' },
    { count: low, color: 'var(--vm-amber-fg)' },
    { count: high, color: 'var(--vm-rose-fg)' },
  ];
  let offset = 0;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--vm-subtle)" strokeWidth={stroke} />
        {segs.map((seg, i) => {
          if (seg.count <= 0) return null;
          const len = (seg.count / denom) * c;
          const dashOffset = -offset;
          offset += len;
          return (
            <motion.circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${Math.max(2, len - 3)} ${c}`}
              strokeDashoffset={dashOffset}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.45, delay: i * 0.08 }}
            />
          );
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl font-bold text-[var(--vm-text)] tabular-nums leading-none">{total}</span>
        <span className="text-xs text-[var(--vm-text-muted)] mt-0.5">{total === 1 ? 'test' : 'tests'}</span>
      </div>
    </div>
  );
}

export function StatsPage() {
  const { memberId } = useParams<{ memberId?: string }>();
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const { members, recentDocs, loadingMembers } = useVaultCache();

  const [searchQuery, setSearchQuery] = useState('');
  const [range, setRange] = useState<TimeRange>('all');
  const [trendFilter, setTrendFilter] = useState<TrendFilter>('all');
  const [creatorNames, setCreatorNames] = useState<Record<string, string>>({});

  useEffect(() => {
    void fetchAccountProfiles()
      .then(({ profiles }) => {
        const map: Record<string, string> = {};
        for (const p of profiles) {
          if (p.user_id) map[p.user_id] = getProfileDisplayName(p);
        }
        setCreatorNames(map);
      })
      .catch(() => undefined);
  }, []);

  const activeDocs = useMemo(() => recentDocs.filter((d) => !d.deleted_at), [recentDocs]);

  // Show only profiles the signed-in user has a real stake in (admins see all)
  const visibleProfiles = useMemo(() => {
    if (isAdmin) return members;
    const docsMemberIds = new Set(activeDocs.map((d) => d.member_id));
    return members.filter(
      (m) =>
        (m.linked_user_id && m.linked_user_id === user?.id) ||
        (m.created_by && m.created_by === user?.id) ||
        docsMemberIds.has(m.id),
    );
  }, [members, activeDocs, isAdmin, user?.id]);

  // Compute lab summary per profile for the picker
  const profileRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleProfiles
      .map((member) => {
        const memberDocs = activeDocs.filter((d) => d.member_id === member.id);
        const labDocs = memberDocs.filter((d) => (d.lab_values?.length ?? 0) > 0);
        const summary = computeLabStatusSummary(labDocs);
        const latestLabDate = labDocs
          .map((d) => d.doc_date ?? d.created_at.slice(0, 10))
          .sort()
          .pop() ?? null;
        const badge =
          member.linked_user_id && member.linked_user_id === user?.id
            ? 'You'
            : member.linked_user_id
              ? 'Claimed'
              : member.created_by && creatorNames[member.created_by]
                ? `Managed by ${creatorNames[member.created_by]}`
                : member.created_by === user?.id
                  ? 'Managed by you'
                  : 'Managed';
        return {
          member,
          badge,
          testCount: summary.total,
          flaggedCount: summary.high + summary.low,
          latestLabDate,
        };
      })
      .filter((row) => {
        if (!q) return true;
        return (
          row.member.full_name.toLowerCase().includes(q) ||
          row.badge.toLowerCase().includes(q) ||
          (row.member.conditions ?? []).some((c) => c.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => b.testCount - a.testCount || a.member.full_name.localeCompare(b.member.full_name));
  }, [visibleProfiles, activeDocs, searchQuery, user?.id, creatorNames]);

  const selectedMember = useMemo(
    () => (memberId ? members.find((m) => m.id === memberId) ?? null : null),
    [members, memberId],
  );

  // Scoped lab docs for selected profile
  const scopedLabDocs = useMemo(() => {
    if (!selectedMember) return [];
    const cutoff =
      range === 'all'
        ? null
        : new Date(Date.now() - (range === '1y' ? 365 : 183) * 86400_000).toISOString().slice(0, 10);
    return activeDocs.filter((d) => {
      if (d.member_id !== selectedMember.id) return false;
      if ((d.lab_values?.length ?? 0) === 0) return false;
      const dt = d.doc_date ?? d.created_at.slice(0, 10);
      return !cutoff || dt >= cutoff;
    });
  }, [activeDocs, selectedMember, range]);

  const summary = useMemo(() => computeLabStatusSummary(scopedLabDocs), [scopedLabDocs]);
  const trends = useMemo(() => extractLabTrends(scopedLabDocs), [scopedLabDocs]);

  const flaggedCount = summary.high + summary.low;
  const knownCount = summary.normal + flaggedCount;
  const inRangePct = knownCount > 0 ? Math.round((summary.normal / knownCount) * 100) : null;

  const changedSeries = useMemo(() => trends.filter((t) => t.points.length >= 2), [trends]);

  const filteredTrends = useMemo(() => {
    if (trendFilter === 'all') return trends;
    return trends.filter((t) => {
      const latestFlag = t.points[t.points.length - 1]?.flag;
      return trendFilter === 'check' ? latestFlag === 'high' || latestFlag === 'low' : latestFlag === 'normal';
    });
  }, [trends, trendFilter]);

  // ── Step 1: Searchable Profile Picker (ALWAYS shown at /stats) ──────────────
  if (!memberId) {
    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--vm-text)] tracking-tight">
            Lab Stats
          </h1>
          <p className="text-sm text-[var(--vm-text-muted)]">
            Choose a profile to view their blood tests, lab values, and changes over time.
          </p>
        </div>

        <label className="relative block">
          <Search
            className="w-4 h-4 text-[var(--vm-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search profiles by name or condition…"
            className="w-full min-h-12 pl-10 pr-10 rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] text-sm text-[var(--vm-text)] placeholder:text-[var(--vm-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--vm-accent)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear profile search"
              className="w-8 h-8 rounded-full hover:bg-[var(--vm-subtle)] flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-4 h-4 text-[var(--vm-text-muted)]" />
            </button>
          )}
        </label>

        {loadingMembers && members.length === 0 ? (
          <div className="py-12 text-center text-sm text-[var(--vm-text-muted)]">Loading profiles…</div>
        ) : profileRows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--vm-border)] bg-[var(--vm-surface)] p-8 text-center space-y-2">
            <FlaskConical className="w-9 h-9 text-[var(--vm-text-muted)] mx-auto opacity-60" />
            <p className="text-sm font-semibold text-[var(--vm-text)]">
              {searchQuery ? 'No matching profiles found' : 'No profiles available yet'}
            </p>
            <p className="text-xs text-[var(--vm-text-muted)]">
              {searchQuery
                ? 'Try a different name or clear the search bar.'
                : 'Add a profile in Family to start tracking lab reports.'}
            </p>
          </div>
        ) : (
          <motion.div variants={STAGGER_LIST} initial="hidden" animate="show" className="space-y-2.5">
            {profileRows.map(({ member, badge, testCount, flaggedCount: flags, latestLabDate }) => (
              <motion.button
                key={member.id}
                type="button"
                variants={STAGGER_ITEM}
                onClick={() => navigate(`/stats/${member.id}`)}
                className="w-full text-left rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] hover:border-[var(--vm-accent-border)] shadow-[var(--vm-card-shadow)] p-4 flex items-center gap-3.5 transition-colors cursor-pointer group"
              >
                <span
                  className={`w-12 h-12 rounded-full border text-sm font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(member.id)}`}
                >
                  {getMemberInitials(member.full_name)}
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold text-[var(--vm-text)] truncate group-hover:text-[var(--vm-accent-text)] transition-colors">
                      {member.full_name}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium shrink-0 ${
                        badge === 'You'
                          ? 'bg-[var(--vm-accent-soft)] text-[var(--vm-accent-text)]'
                          : 'bg-[var(--vm-subtle)] text-[var(--vm-text-muted)]'
                      }`}
                    >
                      {badge}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--vm-text-muted)] tabular-nums">
                    <span>
                      {testCount === 0
                        ? 'No lab readings yet'
                        : `${testCount} ${testCount === 1 ? 'test' : 'tests'} tracked`}
                    </span>
                    {latestLabDate && <span>· Latest {formatDocDate(latestLabDate)}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {flags > 0 && (
                    <span className="px-2.5 py-1 rounded-full bg-[var(--vm-rose-bg)] text-[var(--vm-rose-fg)] text-xs font-semibold tabular-nums">
                      {flags} to check
                    </span>
                  )}
                  <ChevronRight className="w-5 h-5 text-[var(--vm-text-muted)] group-hover:text-[var(--vm-accent)] transition-colors" />
                </div>
              </motion.button>
            ))}
          </motion.div>
        )}
      </div>
    );
  }

  // ── Step 2: Individual Profile Lab Stats Screen (/stats/:memberId) ───────────
  if (!selectedMember) {
    return (
      <div className="max-w-3xl mx-auto py-12 text-center space-y-3">
        <p className="text-sm font-semibold text-[var(--vm-text)]">Profile not found or not accessible.</p>
        <button
          type="button"
          onClick={() => navigate('/stats')}
          className="min-h-10 px-4 rounded-xl bg-[var(--vm-accent)] text-white text-xs font-semibold cursor-pointer"
        >
          Back to Profiles
        </button>
      </div>
    );
  }

  const totalReadings = trends.reduce((sum, s) => sum + s.points.length, 0);

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Back"
            className="min-w-10 min-h-10 rounded-full border border-[var(--vm-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[var(--vm-text)]" />
          </button>
          <span
            className={`w-11 h-11 rounded-full border text-sm font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(selectedMember.id)}`}
          >
            {getMemberInitials(selectedMember.full_name)}
          </span>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--vm-text)] truncate">
              {selectedMember.full_name}
            </h1>
            <p className="text-xs text-[var(--vm-text-muted)] tabular-nums">
              {trends.length} lab {trends.length === 1 ? 'test' : 'tests'} · {totalReadings}{' '}
              {totalReadings === 1 ? 'reading' : 'readings'}
            </p>
          </div>
        </div>
        <Link
          to="/stats"
          className="min-h-10 px-3 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-xs font-semibold text-[var(--vm-text-secondary)] inline-flex items-center shrink-0"
        >
          All profiles
        </Link>
      </div>

      {/* Timeframe selector */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[var(--vm-subtle)] border border-[var(--vm-border)]">
        {(
          [
            { id: 'all', label: 'All time' },
            { id: '1y', label: '1 Year' },
            { id: '6m', label: '6 Months' },
          ] as Array<{ id: TimeRange; label: string }>
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setRange(opt.id)}
            className={`min-h-10 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              range === opt.id
                ? 'bg-[var(--vm-surface)] text-[var(--vm-accent-text)] shadow-xs'
                : 'text-[var(--vm-text-muted)] hover:text-[var(--vm-text)]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {trends.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--vm-border)] bg-[var(--vm-surface)] p-10 text-center space-y-3">
          <BarChart3 className="w-10 h-10 text-[var(--vm-text-muted)] mx-auto opacity-60" />
          <p className="text-base font-semibold text-[var(--vm-text)]">No lab values in this period</p>
          <p className="text-sm text-[var(--vm-text-muted)] max-w-md mx-auto">
            {range === 'all'
              ? `Scan or upload a blood test or lab report for ${selectedMember.full_name} to track how results change over time.`
              : `Try switching to "All time" or upload a newer lab report for ${selectedMember.full_name}.`}
          </p>
          <Link
            to={`/upload?member=${selectedMember.id}`}
            className="min-h-11 px-5 rounded-xl bg-[var(--vm-accent)] text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <Upload className="w-4 h-4" />
            Add Lab Report
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Lab Overview Donut + Proportion Bars */}
          <div className="rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-5 flex flex-col sm:flex-row items-center gap-6">
            <LabDonut
              normal={summary.normal}
              low={summary.low}
              high={summary.high}
              total={summary.total}
            />
            <div className="flex-1 w-full space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--vm-text)]">Lab Overview</h2>
                {inRangePct !== null && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--vm-emerald-bg)] text-[var(--vm-emerald-fg)] text-xs font-bold tabular-nums">
                    {inRangePct}% in range
                  </span>
                )}
              </div>
              {[
                { label: 'In range', count: summary.normal, color: 'var(--vm-emerald-fg)' },
                { label: 'Low', count: summary.low, color: 'var(--vm-amber-fg)' },
                { label: 'High', count: summary.high, color: 'var(--vm-rose-fg)' },
              ].map((row) => {
                const pct = knownCount > 0 ? Math.round((row.count / knownCount) * 100) : 0;
                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-2 text-[var(--vm-text-secondary)]">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: row.color }} />
                        {row.label}
                      </span>
                      <span className="font-semibold text-[var(--vm-text)] tabular-nums">
                        {row.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--vm-subtle)] overflow-hidden">
                      <motion.div
                        className="h-full rounded-full"
                        style={{ backgroundColor: row.color }}
                        initial={{ width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{ duration: 0.5, ease: EASE_OUT }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Changes Over Time (Oldest -> Latest) */}
          {changedSeries.length > 0 && (
            <div className="rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--vm-text)]">Changes Over Time</h2>
                <span className="text-xs text-[var(--vm-text-muted)]">Oldest → latest</span>
              </div>
              <div className="divide-y divide-[var(--vm-border)]">
                {changedSeries.map((series) => {
                  const first = series.points[0]!;
                  const last = series.points[series.points.length - 1]!;
                  const delta = Number((last.valueNum - first.valueNum).toFixed(2));
                  const dotColor =
                    last.flag === 'high'
                      ? 'var(--vm-rose-fg)'
                      : last.flag === 'low'
                        ? 'var(--vm-amber-fg)'
                        : 'var(--vm-emerald-fg)';
                  return (
                    <Link
                      key={series.testKey}
                      to={`/documents/${last.docId}`}
                      className="py-3 flex items-center justify-between gap-3 hover:bg-[var(--vm-subtle)]/60 -mx-2 px-2 rounded-xl transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-[var(--vm-text)] truncate">
                          {series.testLabel}
                        </div>
                        <div className="text-xs text-[var(--vm-text-muted)] tabular-nums">
                          {first.valueRaw} → {last.valueRaw}
                          {series.unit ? ` ${series.unit}` : ''} · {formatDocDate(first.date)} to{' '}
                          {formatDocDate(last.date)}
                        </div>
                      </div>
                      <MiniLabSparkline
                        values={series.points.map((p) => p.valueNum)}
                        endpointColor={dotColor}
                      />
                      <span
                        className="px-2.5 py-1 rounded-full text-xs font-bold tabular-nums shrink-0"
                        style={{
                          backgroundColor:
                            last.flag === 'high'
                              ? 'var(--vm-rose-bg)'
                              : last.flag === 'low'
                                ? 'var(--vm-amber-bg)'
                                : 'var(--vm-emerald-bg)',
                          color: dotColor,
                        }}
                      >
                        {formatDelta(delta)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}

          {/* Filterable Trend Cards */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--vm-text-muted)]">
                All Lab Tests ({filteredTrends.length})
              </h2>
              {flaggedCount > 0 && summary.normal > 0 && (
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'check', label: 'To check' },
                      { id: 'normal', label: 'In range' },
                    ] as Array<{ id: TrendFilter; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTrendFilter(f.id)}
                      className={`min-h-8 px-3 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                        trendFilter === f.id
                          ? 'border-[var(--vm-accent)] bg-[var(--vm-accent)] text-white'
                          : 'border-[var(--vm-border)] bg-[var(--vm-surface)] text-[var(--vm-text-secondary)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <motion.div
              variants={STAGGER_LIST}
              initial="hidden"
              animate="show"
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              {filteredTrends.map((series) => (
                <SmoothLabTrendCard key={series.testKey} series={series} />
              ))}
            </motion.div>
          </div>
        </div>
      )}
    </div>
  );
}
