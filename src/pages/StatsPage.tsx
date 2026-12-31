import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  BarChart3,
  CheckCircle2,
  Droplets,
  Eye,
  FileText,
  HeartPulse,
  Loader2,
  Minus,
  Moon,
  Pill,
  PlusCircle,
  Sparkles,
  Sun,
  Sunset,
  TrendingUp,
} from 'lucide-react';
import { LabFlagIcon } from '../components/ui';
import { useVaultCache } from '../context/VaultCacheContext';
import {
  AI_SETTINGS_CHANGE_EVENT,
  getAiSettings,
  isAiExtractorConfigured,
} from '../lib/aiSettings';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { EASE_OUT, FADE_SLIDE_UP, SPRING_SNAPPY, SPRING_TAB, STAGGER_ITEM, STAGGER_LIST } from '../lib/motion';
import { extractLabTrends, type LabTrendSeries } from '../lib/queryEngine';
import { formatDocDate } from '../lib/search';
import {
  compareTwoLabDocs,
  computeLabStatusSummary,
  computeMonthlyActivity,
  computeOrganCounts,
  matchTrendsForQuery,
  parseRefRange,
  type OrganBucket,
} from '../lib/stats';
import { askVaultAi } from '../lib/vaultQa';

const ORGAN_ICONS: Record<OrganBucket['id'], typeof Activity> = {
  sugar: Droplets,
  heart: HeartPulse,
  kidney: Activity,
  thyroid: TrendingUp,
  eyes: Eye,
  vitamins: Pill,
};

function AnimatedTrendChart({ series }: { series: LabTrendSeries }) {
  const [selectedIdx, setSelectedIdx] = useState(series.points.length - 1);

  useEffect(() => {
    setSelectedIdx(series.points.length - 1);
  }, [series.testKey, series.points.length]);

  const points = series.points;
  const activePoint = points[Math.min(selectedIdx, points.length - 1)]!;
  const latestRef = [...points].reverse().find((p) => p.refRange)?.refRange ?? null;
  const parsedRef = parseRefRange(latestRef);

  const values = points.map((p) => p.valueNum);
  if (parsedRef?.low !== null && parsedRef?.low !== undefined) values.push(parsedRef.low);
  if (parsedRef?.high !== null && parsedRef?.high !== undefined) values.push(parsedRef.high);

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const pad = Math.max((rawMax - rawMin) * 0.18, 0.5);
  const minVal = rawMin - pad;
  const maxVal = rawMax + pad;
  const span = maxVal - minVal || 1;

  const width = 320;
  const height = 112;
  const px = 20;
  const py = 14;
  const innerW = width - px * 2;
  const innerH = height - py * 2;

  const toX = (i: number) =>
    points.length === 1 ? width / 2 : px + (i / (points.length - 1)) * innerW;
  const toY = (v: number) => py + (1 - (v - minVal) / span) * innerH;

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.valueNum).toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 1
      ? `${linePath} L ${toX(points.length - 1).toFixed(1)} ${(height - py).toFixed(1)} L ${toX(0).toFixed(1)} ${(height - py).toFixed(1)} Z`
      : '';

  const bandY1 =
    parsedRef?.high !== null && parsedRef?.high !== undefined ? toY(parsedRef.high) : py;
  const bandY2 =
    parsedRef?.low !== null && parsedRef?.low !== undefined ? toY(parsedRef.low) : height - py;
  const bandTop = Math.max(py, Math.min(bandY1, bandY2));
  const bandHeight = Math.max(0, Math.min(height - py, Math.max(bandY1, bandY2)) - bandTop);

  const firstVal = points[0]?.valueNum ?? 0;
  const lastVal = points[points.length - 1]?.valueNum ?? 0;
  const delta = Number((lastVal - firstVal).toFixed(2));

  return (
    <motion.div
      variants={STAGGER_ITEM}
      className="rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[var(--vm-text-muted)] truncate">
            {series.testLabel}
          </div>
          <div className="flex items-baseline gap-2 mt-0.5">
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
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--vm-subtle)] text-xs font-semibold text-[var(--vm-text-secondary)] tabular-nums">
            {delta > 0 ? (
              <ArrowUp className="w-3 h-3 text-[var(--vm-rose-fg)]" aria-hidden="true" />
            ) : delta < 0 ? (
              <ArrowDown className="w-3 h-3 text-[var(--vm-emerald-fg)]" aria-hidden="true" />
            ) : (
              <Minus className="w-3 h-3" aria-hidden="true" />
            )}
            {delta > 0 ? `+${delta}` : `${delta}`}
          </span>
          <LabFlagIcon flag={activePoint.flag} />
        </div>
      </div>

      {/* Animated SVG Chart with Soft Normal Range Band */}
      <div className="rounded-xl bg-[var(--vm-canvas)] border border-[var(--vm-border)] p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label={`${series.testLabel} trend chart`}
        >
          {parsedRef && bandHeight > 4 && (
            <>
              <rect
                x={px - 6}
                y={bandTop}
                width={innerW + 12}
                height={bandHeight}
                rx={6}
                fill="var(--vm-emerald-bg)"
                opacity="0.9"
              />
              <text
                x={px}
                y={Math.min(height - py - 3, bandTop + bandHeight - 4)}
                fontSize="12"
                fill="var(--vm-emerald-fg)"
                opacity="0.85"
              >
                Normal {latestRef}
              </text>
            </>
          )}

          {areaPath && (
            <motion.path
              d={areaPath}
              fill="var(--vm-accent-soft)"
              opacity="0.65"
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.65 }}
              transition={{ duration: 0.5, ease: EASE_OUT }}
            />
          )}

          {points.length > 1 && (
            <motion.path
              d={linePath}
              fill="none"
              stroke="var(--vm-accent)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.8, ease: EASE_OUT }}
            />
          )}

          {points.map((pt, i) => {
            const cx = toX(i);
            const cy = toY(pt.valueNum);
            const isActive = i === selectedIdx;
            const fill =
              pt.flag === 'high'
                ? 'var(--vm-rose-fg)'
                : pt.flag === 'low'
                  ? 'var(--vm-amber-fg)'
                  : 'var(--vm-accent)';
            return (
              <g
                key={`${pt.docId}-${i}`}
                onClick={() => setSelectedIdx(i)}
                onMouseEnter={() => setSelectedIdx(i)}
                className="cursor-pointer"
              >
                <circle cx={cx} cy={cy} r="14" fill="transparent" />
                {isActive && (
                  <motion.circle
                    cx={cx}
                    cy={cy}
                    r="10"
                    fill={fill}
                    opacity="0.2"
                    initial={{ scale: 0.6 }}
                    animate={{ scale: 1 }}
                    transition={SPRING_SNAPPY}
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isActive ? 5.5 : 4}
                  fill={fill}
                  stroke="var(--vm-surface)"
                  strokeWidth="2"
                />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Point Details + Source Link */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--vm-text-muted)]">
        <span className="tabular-nums">
          {formatDocDate(activePoint.date)}
          {points.length > 1 ? ` · Point ${selectedIdx + 1}/${points.length}` : ''}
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

export function StatsPage() {
  const { members, medicines, recentDocs, isOffline } = useVaultCache();
  const [selectedMemberId, setSelectedMemberId] = useState<string>('all');

  // Side-by-side comparison state
  const [compareOldId, setCompareOldId] = useState<string>('');
  const [compareNewId, setCompareNewId] = useState<string>('');

  // Grounded AI visual creator
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiCharts, setAiCharts] = useState<LabTrendSeries[] | null>(null);
  const [aiReady, setAiReady] = useState<boolean>(() => isAiExtractorConfigured(getAiSettings()));

  useEffect(() => {
    const sync = () => setAiReady(isAiExtractorConfigured(getAiSettings()));
    window.addEventListener(AI_SETTINGS_CHANGE_EVENT, sync);
    return () => window.removeEventListener(AI_SETTINGS_CHANGE_EVENT, sync);
  }, []);

  const activeDocs = useMemo(() => recentDocs.filter((d) => !d.deleted_at), [recentDocs]);

  const scopedDocs = useMemo(
    () =>
      selectedMemberId === 'all'
        ? activeDocs
        : activeDocs.filter((d) => d.member_id === selectedMemberId),
    [activeDocs, selectedMemberId],
  );

  const scopedMeds = useMemo(
    () =>
      (selectedMemberId === 'all'
        ? medicines
        : medicines.filter((m) => m.member_id === selectedMemberId)
      ).filter((m) => m.active),
    [medicines, selectedMemberId],
  );

  const statusSummary = useMemo(() => computeLabStatusSummary(scopedDocs), [scopedDocs]);
  const trends = useMemo(() => extractLabTrends(scopedDocs), [scopedDocs]);
  const monthly = useMemo(() => computeMonthlyActivity(scopedDocs, 10), [scopedDocs]);
  const maxMonthCount = useMemo(() => Math.max(1, ...monthly.map((m) => m.count)), [monthly]);
  const organs = useMemo(() => computeOrganCounts(scopedDocs, scopedMeds), [scopedDocs, scopedMeds]);

  const labDocsWithValues = useMemo(
    () =>
      scopedDocs
        .filter((d) => (d.lab_values?.length ?? 0) > 0)
        .sort((a, b) => (b.doc_date ?? b.created_at).localeCompare(a.doc_date ?? a.created_at)),
    [scopedDocs],
  );

  useEffect(() => {
    if (labDocsWithValues.length >= 2) {
      setCompareNewId(labDocsWithValues[0]!.id);
      setCompareOldId(labDocsWithValues[1]!.id);
    } else {
      setCompareNewId('');
      setCompareOldId('');
    }
  }, [selectedMemberId, labDocsWithValues.length]);

  const diffRows = useMemo(() => {
    const older = labDocsWithValues.find((d) => d.id === compareOldId);
    const newer = labDocsWithValues.find((d) => d.id === compareNewId);
    if (!older || !newer || older.id === newer.id) return [];
    return compareTwoLabDocs(older, newer);
  }, [labDocsWithValues, compareOldId, compareNewId]);

  const inRangePct =
    statusSummary.total > 0
      ? Math.round((statusSummary.normal / statusSummary.total) * 100)
      : null;

  const medSlots = useMemo(
    () => [
      { id: 'morning', label: 'Morning', icon: Sun, count: scopedMeds.filter((m) => m.timing.includes('morning')).length },
      { id: 'afternoon', label: 'Afternoon', icon: Sunset, count: scopedMeds.filter((m) => m.timing.includes('afternoon')).length },
      { id: 'night', label: 'Night', icon: Moon, count: scopedMeds.filter((m) => m.timing.includes('night')).length },
    ],
    [scopedMeds],
  );
  const maxSlot = Math.max(1, ...medSlots.map((s) => s.count));

  const handleGenerateAiVisual = async (e: FormEvent) => {
    e.preventDefault();
    const q = aiPrompt.trim();
    if (!q || aiBusy) return;
    setAiBusy(true);
    setAiError(null);
    setAiText(null);
    const matched = matchTrendsForQuery(q, scopedDocs);
    setAiCharts(matched);

    try {
      if (!isOffline && aiReady) {
        const res = await askVaultAi(
          `Briefly summarize what the saved lab trends show for: "${q}". Keep it plain, friendly, and 1-2 sentences.`,
          {
            members:
              selectedMemberId === 'all'
                ? members
                : members.filter((m) => m.id === selectedMemberId),
            documents: scopedDocs.slice(0, 40),
            medicines: scopedMeds,
          },
        );
        setAiText(res.answer);
      } else {
        setAiText(
          matched.length > 0
            ? `Showing ${matched.length} saved lab ${matched.length === 1 ? 'trend' : 'trends'} matching your request (calculated directly from your uploaded reports).`
            : 'No numeric lab trends matched that topic yet.',
        );
      }
    } catch (err) {
      setAiError(toFriendlyErrorMessage(err, 'Could not add AI summary, showing your real charts below.'));
    } finally {
      setAiBusy(false);
    }
  };

  // Animated Donut Geometry
  const r = 42;
  const circ = 2 * Math.PI * r;
  const total = Math.max(1, statusSummary.total);
  const normalArc = (statusSummary.normal / total) * circ;
  const highArc = (statusSummary.high / total) * circ;
  const lowArc = (statusSummary.low / total) * circ;

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--vm-text)] inline-flex items-center gap-2">
            <BarChart3 className="w-7 h-7 text-[var(--vm-accent-text)]" aria-hidden="true" />
            Health Stats
          </h1>
          <p className="text-xs sm:text-sm text-[var(--vm-text-muted)]">
            Visual trends, normal-range graphs, and report comparisons pulled straight from your saved files.
          </p>
        </div>
        <Link
          to="/upload"
          className="min-h-10 px-4 rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <PlusCircle className="w-4 h-4" aria-hidden="true" /> Add Report
        </Link>
      </header>

      {/* Member Filter Strip with Sliding Pill */}
      {members.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {[{ id: 'all', full_name: 'All Family' }, ...members].map((m) => {
            const active = selectedMemberId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setSelectedMemberId(m.id);
                  setAiCharts(null);
                  setAiText(null);
                }}
                className={`relative shrink-0 min-h-10 px-4 rounded-full border text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  active
                    ? 'text-[var(--vm-on-accent)] border-transparent'
                    : 'bg-[var(--vm-surface)] text-[var(--vm-text-secondary)] border-[var(--vm-border)] hover:border-[var(--vm-accent-border)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="stats-member-pill"
                    transition={SPRING_TAB}
                    className="absolute inset-0 rounded-full bg-[var(--vm-accent)] -z-0"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{m.full_name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Grounded "Ask AI to Visualize" Box */}
      <section className="rounded-3xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--vm-accent-fg)]">
          <Sparkles className="w-4 h-4 text-[var(--vm-accent-text)]" aria-hidden="true" />
          <span>Ask AI to Build a Visual</span>
        </div>
        <form onSubmit={(e) => void handleGenerateAiVisual(e)} className="flex flex-wrap sm:flex-nowrap gap-2">
          <input
            type="text"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder='Try "sugar trends", "kidney tests", or "vitamins"…'
            aria-label="Ask AI to visualize saved health stats"
            className="flex-1 min-w-[200px] min-h-11 rounded-xl border border-[var(--vm-accent-border)] bg-[var(--vm-surface)] px-3.5 text-sm"
          />
          <motion.button
            type="submit"
            whileTap={{ scale: 0.96 }}
            disabled={aiBusy || !aiPrompt.trim()}
            className="min-h-11 px-4 rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {aiBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Create Chart
          </motion.button>
        </form>
        <p className="text-xs text-[var(--vm-text-muted)]">
          Every chart is rendered directly from real numbers in your uploaded reports — zero invented data.
        </p>

        <AnimatePresence initial={false}>
          {(aiText || aiError || aiCharts) && (
            <motion.div
              key="ai-visual-output"
              initial={FADE_SLIDE_UP.initial}
              animate={FADE_SLIDE_UP.animate}
              exit={FADE_SLIDE_UP.exit}
              className="space-y-3 pt-2"
            >
              {aiText && (
                <p className="text-sm text-[var(--vm-text)] leading-relaxed bg-[var(--vm-surface)] border border-[var(--vm-accent-border)] rounded-2xl p-3.5">
                  {aiText}
                </p>
              )}
              {aiError && <p className="text-xs text-[var(--vm-rose-fg)]">{aiError}</p>}
              {aiCharts && aiCharts.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {aiCharts.slice(0, 4).map((series) => (
                    <AnimatedTrendChart key={`ai-${series.testKey}`} series={series} />
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Top 4 KPI Summary Cards */}
      <motion.section
        variants={STAGGER_LIST}
        initial="hidden"
        animate="show"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        {[
          { label: 'Saved Reports', value: String(scopedDocs.length), note: 'Total files tracked' },
          { label: 'Tracked Tests', value: String(statusSummary.total), note: `${trends.length} trend lines` },
          {
            label: 'In Normal Range',
            value: inRangePct !== null ? `${inRangePct}%` : '—',
            note: statusSummary.total > 0 ? `${statusSummary.normal} of ${statusSummary.total} tests` : 'Add lab reports',
          },
          { label: 'Active Medicines', value: String(scopedMeds.length), note: 'Daily routine' },
        ].map((kpi) => (
          <motion.div
            key={kpi.label}
            variants={STAGGER_ITEM}
            className="rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-4 space-y-1"
          >
            <div className="text-xs font-medium text-[var(--vm-text-muted)]">{kpi.label}</div>
            <div className="text-2xl sm:text-3xl font-bold text-[var(--vm-text)] tabular-nums leading-tight">
              {kpi.value}
            </div>
            <div className="text-xs text-[var(--vm-text-muted)] tabular-nums">{kpi.note}</div>
          </motion.div>
        ))}
      </motion.section>

      {/* Empty State if no docs at all */}
      {scopedDocs.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[var(--vm-border-strong)] bg-[var(--vm-surface)] p-8 text-center space-y-3">
          <BarChart3 className="w-10 h-10 mx-auto text-[var(--vm-text-muted)] opacity-50" />
          <h2 className="text-base font-bold text-[var(--vm-text)]">No stats yet for this view</h2>
          <p className="text-xs sm:text-sm text-[var(--vm-text-muted)] max-w-md mx-auto">
            Upload a lab report or prescription and VaultMed will automatically build trend graphs, range bands, and comparisons here.
          </p>
        </div>
      ) : (
        <>
          {/* Row: Donut Snapshot + Monthly Activity Bars */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Animated Lab Status Donut */}
            <section className="lg:col-span-5 rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold text-[var(--vm-text)]">Latest Lab Snapshot</h2>
                <p className="text-xs text-[var(--vm-text-muted)]">
                  Most recent result for each tracked test
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-6">
                <div className="relative w-32 h-32 shrink-0">
                  <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90" role="img" aria-label="Lab status breakdown">
                    <circle cx="55" cy="55" r={r} fill="none" stroke="var(--vm-subtle)" strokeWidth="14" />
                    {statusSummary.normal > 0 && (
                      <motion.circle
                        cx="55"
                        cy="55"
                        r={r}
                        fill="none"
                        stroke="var(--vm-emerald-fg)"
                        strokeWidth="14"
                        strokeLinecap="round"
                        strokeDasharray={`${normalArc} ${circ}`}
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.75, ease: EASE_OUT }}
                      />
                    )}
                    {statusSummary.high > 0 && (
                      <motion.circle
                        cx="55"
                        cy="55"
                        r={r}
                        fill="none"
                        stroke="var(--vm-rose-fg)"
                        strokeWidth="14"
                        strokeDasharray={`${highArc} ${circ}`}
                        strokeDashoffset={-normalArc}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.5, delay: 0.25 }}
                      />
                    )}
                    {statusSummary.low > 0 && (
                      <motion.circle
                        cx="55"
                        cy="55"
                        r={r}
                        fill="none"
                        stroke="var(--vm-amber-fg)"
                        strokeWidth="14"
                        strokeDasharray={`${lowArc} ${circ}`}
                        strokeDashoffset={-(normalArc + highArc)}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.5, delay: 0.35 }}
                      />
                    )}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-xl font-bold text-[var(--vm-text)] tabular-nums leading-none">
                      {statusSummary.total}
                    </span>
                    <span className="text-xs text-[var(--vm-text-muted)]">tests</span>
                  </div>
                </div>

                <ul className="space-y-2 text-xs">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[var(--vm-emerald-fg)] shrink-0" />
                    <span className="text-[var(--vm-text)] font-semibold">Normal</span>
                    <span className="text-[var(--vm-text-muted)] tabular-nums">{statusSummary.normal}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <ArrowUp className="w-4 h-4 text-[var(--vm-rose-fg)] shrink-0" />
                    <span className="text-[var(--vm-text)] font-semibold">High</span>
                    <span className="text-[var(--vm-text-muted)] tabular-nums">{statusSummary.high}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <ArrowDown className="w-4 h-4 text-[var(--vm-amber-fg)] shrink-0" />
                    <span className="text-[var(--vm-text)] font-semibold">Low</span>
                    <span className="text-[var(--vm-text-muted)] tabular-nums">{statusSummary.low}</span>
                  </li>
                </ul>
              </div>
            </section>

            {/* Animated Monthly Activity Bar Chart */}
            <section className="lg:col-span-7 rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold text-[var(--vm-text)]">Reports &amp; Visits Over Time</h2>
                <p className="text-xs text-[var(--vm-text-muted)]">
                  Activity across recent months
                </p>
              </div>
              {monthly.length === 0 ? (
                <p className="text-xs text-[var(--vm-text-muted)] py-8 text-center">No dated reports yet.</p>
              ) : (
                <div className="flex items-end gap-2 sm:gap-3 h-40 pt-4 px-1">
                  {monthly.map((m, idx) => {
                    const pct = Math.max(10, Math.round((m.count / maxMonthCount) * 100));
                    return (
                      <div key={m.key} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end min-w-0">
                        <span className="text-xs font-semibold text-[var(--vm-text-secondary)] tabular-nums">
                          {m.count}
                        </span>
                        <motion.div
                          initial={{ scaleY: 0 }}
                          animate={{ scaleY: 1 }}
                          transition={{ duration: 0.45, delay: idx * 0.04, ease: EASE_OUT }}
                          style={{ height: `${pct}%`, transformOrigin: 'bottom' }}
                          className="w-full max-w-10 rounded-t-xl bg-[var(--vm-accent)]/85 hover:bg-[var(--vm-accent)] transition-colors"
                          title={`${m.label}: ${m.count} (${m.labs} labs, ${m.rx} Rx)`}
                        />
                        <span className="text-xs text-[var(--vm-text-muted)] truncate">{m.label}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Biomarker Trend Graphs with Normal Range Band */}
          {trends.length > 0 && (
            <section className="space-y-3">
              <div>
                <h2 className="text-base font-bold text-[var(--vm-text)]">
                  Biomarker Trends ({trends.length})
                </h2>
                <p className="text-xs text-[var(--vm-text-muted)]">
                  Tap or hover any dot to inspect that reading and jump straight to the original report.
                </p>
              </div>
              <motion.div
                variants={STAGGER_LIST}
                initial="hidden"
                animate="show"
                className="grid grid-cols-1 md:grid-cols-2 gap-4"
              >
                {trends.map((series) => (
                  <AnimatedTrendChart key={series.testKey} series={series} />
                ))}
              </motion.div>
            </section>
          )}

          {/* Side-by-Side Lab Comparison */}
          {labDocsWithValues.length >= 2 && (
            <section className="rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[var(--vm-text)] inline-flex items-center gap-2">
                    <ArrowLeftRight className="w-4 h-4 text-[var(--vm-accent-text)]" />
                    Compare Any 2 Lab Reports
                  </h2>
                  <p className="text-xs text-[var(--vm-text-muted)]">
                    Spot what improved, stayed steady, or shifted between visits.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs font-medium text-[var(--vm-text-muted)]">
                  <span>Earlier Report</span>
                  <select
                    value={compareOldId}
                    onChange={(e) => setCompareOldId(e.target.value)}
                    className="w-full min-h-10 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-canvas)] px-3 text-sm text-[var(--vm-text)]"
                  >
                    {labDocsWithValues.map((d) => (
                      <option key={d.id} value={d.id}>
                        {formatDocDate(d.doc_date)} · {d.member_name} ({d.clinic_name || 'Lab'})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-medium text-[var(--vm-text-muted)]">
                  <span>Newer Report</span>
                  <select
                    value={compareNewId}
                    onChange={(e) => setCompareNewId(e.target.value)}
                    className="w-full min-h-10 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-canvas)] px-3 text-sm text-[var(--vm-text)]"
                  >
                    {labDocsWithValues.map((d) => (
                      <option key={d.id} value={d.id}>
                        {formatDocDate(d.doc_date)} · {d.member_name} ({d.clinic_name || 'Lab'})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {diffRows.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm min-w-[420px]">
                    <thead>
                      <tr className="border-b border-[var(--vm-border)] text-left text-xs text-[var(--vm-text-muted)]">
                        <th className="py-2 pr-3 font-semibold">Test</th>
                        <th className="py-2 px-2 font-semibold">Earlier</th>
                        <th className="py-2 px-2 font-semibold">Newer</th>
                        <th className="py-2 pl-2 font-semibold text-right">Change</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--vm-border)]">
                      {diffRows.slice(0, 14).map((row) => (
                        <tr key={row.key}>
                          <td className="py-2.5 pr-3 font-medium text-[var(--vm-text)]">{row.label}</td>
                          <td className="py-2.5 px-2 tabular-nums text-[var(--vm-text-muted)]">
                            {row.prevValue ?? '—'}
                          </td>
                          <td className="py-2.5 px-2 tabular-nums font-semibold text-[var(--vm-text)]">
                            {row.nextValue ?? '—'} {row.nextValue && row.unit ? row.unit : ''}
                          </td>
                          <td className="py-2.5 pl-2 text-right tabular-nums">
                            {row.direction === 'up' ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-[var(--vm-rose-fg)]">
                                <ArrowUp className="w-3.5 h-3.5" /> +{row.delta}
                              </span>
                            ) : row.direction === 'down' ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-[var(--vm-emerald-fg)]">
                                <ArrowDown className="w-3.5 h-3.5" /> {row.delta}
                              </span>
                            ) : row.direction === 'new' ? (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--vm-accent-soft)] text-[var(--vm-accent-fg)] text-xs font-semibold">
                                New
                              </span>
                            ) : (
                              <span className="text-[var(--vm-text-muted)]">Steady</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Bottom Row: Body Systems Quick Map + Daily Med Routine */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="lg:col-span-7 rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-5 space-y-3">
              <div>
                <h2 className="text-base font-bold text-[var(--vm-text)]">Body System Overview</h2>
                <p className="text-xs text-[var(--vm-text-muted)]">
                  See how reports and active medicines spread across health areas.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {organs.map((org) => {
                  const Icon = ORGAN_ICONS[org.id];
                  return (
                    <div
                      key={org.id}
                      className="rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-canvas)] p-3.5 space-y-1.5"
                    >
                      <Icon className="w-4 h-4 text-[var(--vm-accent-text)]" aria-hidden="true" />
                      <div className="text-xs font-bold text-[var(--vm-text)]">{org.label}</div>
                      <div className="text-xs text-[var(--vm-text-muted)] tabular-nums">
                        {org.docCount} docs · {org.medCount} meds
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="lg:col-span-5 rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-[var(--vm-text)]">Daily Medicine Load</h2>
                  <p className="text-xs text-[var(--vm-text-muted)]">Active doses by time of day</p>
                </div>
                <Link to="/medicines" className="text-xs font-semibold text-[var(--vm-accent-text)] hover:underline">
                  Manage
                </Link>
              </div>
              <div className="space-y-3">
                {medSlots.map((slot, i) => {
                  const Icon = slot.icon;
                  const pct = Math.round((slot.count / maxSlot) * 100);
                  return (
                    <div key={slot.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--vm-text)]">
                          <Icon className="w-3.5 h-3.5 text-[var(--vm-accent-text)]" />
                          {slot.label}
                        </span>
                        <span className="tabular-nums text-[var(--vm-text-muted)]">
                          {slot.count} {slot.count === 1 ? 'dose' : 'doses'}
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[var(--vm-subtle)] overflow-hidden">
                        <motion.div
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{ duration: 0.5, delay: i * 0.08, ease: EASE_OUT }}
                          style={{ width: `${slot.count > 0 ? Math.max(12, pct) : 0}%`, transformOrigin: 'left' }}
                          className="h-full rounded-full bg-[var(--vm-accent)]"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
