import { Link } from 'react-router-dom';
import { ArrowUpRight, X } from 'lucide-react';
import { COMMON_TEST_TAGS, DEFAULT_CONDITION_CHIPS, DOC_TYPES } from '../lib/constants';
import type { DocType, Member, SearchFilters } from '../lib/types';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

interface FilterBarProps {
  members: Member[];
  filters: SearchFilters;
  showAdvanced: boolean;
  onChange: (patch: Partial<SearchFilters>) => void;
  onReset: () => void;
}

export function FilterBar({
  members,
  filters,
  showAdvanced,
  onChange,
  onReset,
}: FilterBarProps) {
  const activeCount = [
    filters.memberId,
    filters.docType,
    filters.condition,
    filters.testTag,
    filters.dateFrom,
    filters.dateTo,
  ].filter(Boolean).length;

  return (
    <div className="space-y-2.5">
      {/* Calm Family Avatar Strip */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {members.length > 0 && (
          <button
            type="button"
            onClick={() => onChange({ memberId: null })}
            className={`shrink-0 min-h-10 px-3.5 rounded-full border text-xs font-medium cursor-pointer transition-colors ${
              !filters.memberId
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300'
            }`}
          >
            All
          </button>
        )}

        {members.map((m) => {
          const active = filters.memberId === m.id;
          return (
            <div
              key={m.id}
              className={`shrink-0 min-h-10 rounded-full border inline-flex items-center transition-colors ${
                active
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300'
              }`}
            >
              <button
                type="button"
                onClick={() => onChange({ memberId: active ? null : m.id })}
                className="min-h-10 pl-1.5 pr-2 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span
                  className={`w-6 h-6 rounded-full text-[10px] font-bold flex items-center justify-center ${
                    active ? '' : 'bg-teal-50 text-teal-800'
                  }`}
                  style={
                    active
                      ? {
                          backgroundColor: 'color-mix(in srgb, var(--vm-on-accent) 18%, transparent)',
                          color: 'var(--vm-on-accent)',
                        }
                      : undefined
                  }
                  aria-hidden="true"
                >
                  {getInitials(m.full_name)}
                </span>
                <span>{m.full_name}</span>
              </button>
              <Link
                to={`/members/${m.id}`}
                title={`Open ${m.full_name}'s Health Card`}
                aria-label={`Open ${m.full_name}'s Health Card`}
                className={`min-w-9 min-h-10 pr-2.5 pl-1.5 inline-flex items-center justify-center border-l transition-colors rounded-r-full ${
                  active ? 'hover:opacity-80' : 'border-slate-200 text-slate-500 hover:text-teal-700'
                }`}
                style={
                  active
                    ? {
                        borderColor: 'color-mix(in srgb, var(--vm-on-accent) 26%, transparent)',
                        color: 'var(--vm-on-accent)',
                      }
                    : undefined
                }
              >
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          );
        })}

        {activeCount > 0 && (
          <button
            type="button"
            onClick={onReset}
            className="shrink-0 min-h-10 px-3 rounded-full border border-slate-200 bg-white text-slate-600 text-xs font-medium inline-flex items-center gap-1 cursor-pointer hover:bg-slate-50"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" /> Clear
          </button>
        )}
      </div>

      {/* Collapsible Advanced Filters (includes Health Issue chips) */}
      {showAdvanced && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700">Health Issue</span>
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_CONDITION_CHIPS.map((cond) => {
                const active = filters.condition?.toLowerCase() === cond.toLowerCase();
                return (
                  <button
                    key={cond}
                    type="button"
                    onClick={() => onChange({ condition: active ? null : cond })}
                    className={`min-h-9 px-3 rounded-full border text-xs font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-slate-100 text-slate-700 border-transparent hover:border-slate-300'
                    }`}
                  >
                    {cond}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-700">
              <span>Type of Report</span>
              <select
                value={filters.docType ?? ''}
                onChange={(e) => onChange({ docType: (e.target.value || null) as DocType | null })}
                className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-normal"
              >
                <option value="">All types</option>
                {DOC_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-700">
              <span>Test Name</span>
              <input
                list="common-test-tags"
                value={filters.testTag ?? ''}
                onChange={(e) => onChange({ testTag: e.target.value.trim() || null })}
                placeholder="e.g. HbA1c, OCT"
                className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-normal"
              />
              <datalist id="common-test-tags">
                {COMMON_TEST_TAGS.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-700">
              <span>From</span>
              <input
                type="date"
                value={filters.dateFrom ?? ''}
                onChange={(e) => onChange({ dateFrom: e.target.value || null })}
                className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-normal"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-700">
              <span>To</span>
              <input
                type="date"
                value={filters.dateTo ?? ''}
                onChange={(e) => onChange({ dateTo: e.target.value || null })}
                className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-normal"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
