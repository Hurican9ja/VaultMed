import { Link } from 'react-router-dom';
import { TrendingUp } from 'lucide-react';
import type { LabTrendSeries } from '../lib/queryEngine';
import { formatDocDate } from '../lib/search';

function MiniSparkline({ values }: { values: number[] }) {
  const width = 120;
  const height = 34;
  const pad = 4;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;

  const points = values.map((v, i) => {
    const x = pad + (i / Math.max(1, values.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return { x, y };
  });

  const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <path d={pathD} fill="none" stroke="var(--vm-accent)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      {points.map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={i === points.length - 1 ? 3.5 : 2.3}
          fill={i === points.length - 1 ? 'var(--vm-accent)' : 'var(--vm-accent-border)'}
        />
      ))}
    </svg>
  );
}

export function LabTrendCard({ trends }: { trends: LabTrendSeries[] }) {
  if (trends.length === 0) return null;

  return (
    <section className="space-y-2.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 uppercase tracking-wide">
        <TrendingUp className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
        Test Results Over Time
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {trends.map((series) => {
          const latest = series.points[series.points.length - 1]!;
          const previous = series.points[series.points.length - 2];
          const delta = previous ? latest.valueNum - previous.valueNum : null;

          return (
            <div
              key={series.testKey}
              className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-slate-500">{series.testLabel}</div>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-xl font-bold text-slate-900 tabular-nums">
                      {latest.valueRaw}
                    </span>
                    {series.unit && (
                      <span className="text-xs text-slate-500">{series.unit}</span>
                    )}
                    {delta !== null && delta !== 0 && (
                      <span
                        className={`text-[11px] font-medium tabular-nums ${
                          latest.flag === 'high' ? 'text-rose-700' : 'text-slate-500'
                        }`}
                      >
                        ({delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)})
                      </span>
                    )}
                  </div>
                </div>
                <MiniSparkline values={series.points.map((p) => p.valueNum)} />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {series.points.slice(-4).map((p) => (
                  <Link
                    key={`${p.docId}-${p.date}`}
                    to={`/documents/${p.docId}`}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] tabular-nums transition-colors ${
                      p.flag === 'high'
                        ? 'bg-rose-50 border-rose-200 text-rose-800 hover:border-rose-300'
                        : p.flag === 'low'
                          ? 'bg-amber-50 border-amber-200 text-amber-900 hover:border-amber-300'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-teal-300'
                    }`}
                    title={`Open report from ${formatDocDate(p.date)}`}
                  >
                    <span className="font-semibold">{p.valueRaw}</span>
                    <span className="opacity-70">{formatDocDate(p.date)}</span>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
