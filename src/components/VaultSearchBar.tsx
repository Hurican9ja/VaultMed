import { AnimatePresence, motion } from 'motion/react';
import { Loader2, Search, SlidersHorizontal, Sparkles, WifiOff, X } from 'lucide-react';
import { FilterBar } from './FilterBar';
import { PANEL_EXPAND, SPRING_ICON_PRESS, SPRING_SNAPPY } from '../lib/motion';
import type { Member, SearchFilters } from '../lib/types';

interface VaultSearchBarProps {
  members: Member[];
  filters: SearchFilters;
  showAdvanced: boolean;
  activeFilterCount: number;
  placeholder?: string;
  aiReady: boolean;
  isOffline: boolean;
  askingAi: boolean;
  usedOffline?: boolean;
  loading?: boolean;
  error?: string | null;
  onChange: (patch: Partial<SearchFilters>) => void;
  onReset: () => void;
  onToggleAdvanced: () => void;
  onAskAi: () => void;
  hideMemberFilter?: boolean;
  compact?: boolean;
}

export function VaultSearchBar({
  members,
  filters,
  showAdvanced,
  activeFilterCount,
  placeholder = 'Search a name, test, or medicine…',
  aiReady,
  isOffline,
  askingAi,
  usedOffline = false,
  loading = false,
  error = null,
  onChange,
  onReset,
  onToggleAdvanced,
  onAskAi,
  compact = false,
}: VaultSearchBarProps) {
  const showAskAi = aiReady && filters.query.trim().length >= 3 && !isOffline;

  return (
    <div className="space-y-2">
      <div
        className={`flex items-center gap-1.5 rounded-2xl border border-[var(--vm-border-strong)] bg-[var(--vm-surface)] pl-3.5 pr-1.5 ${
          compact ? 'py-1' : 'py-1.5'
        } shadow-[var(--vm-card-shadow)] focus-within:border-[var(--vm-accent)] focus-within:ring-2 focus-within:ring-teal-600/20 transition-[border-color,box-shadow] duration-150`}
      >
        <Search className="w-4 h-4 sm:w-5 sm:h-5 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
        <input
          type="search"
          value={filters.query}
          onChange={(e) => onChange({ query: e.target.value })}
          placeholder={placeholder}
          aria-label="Search health records"
          className={`flex-1 min-w-0 ${
            compact ? 'min-h-9 text-sm' : 'min-h-10 text-sm sm:text-base'
          } !border-0 !shadow-none !bg-transparent px-1.5 focus:!outline-none focus:!ring-0`}
        />
        <AnimatePresence initial={false}>
          {filters.query && (
            <motion.button
              key="clear-btn"
              type="button"
              initial={{ opacity: 0, scale: 0.75 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.75 }}
              transition={SPRING_SNAPPY}
              whileTap={SPRING_ICON_PRESS.whileTap}
              onClick={() => onChange({ query: '' })}
              className="min-w-10 min-h-10 rounded-full hover:bg-[var(--vm-subtle)] flex items-center justify-center text-[var(--vm-text-muted)] cursor-pointer shrink-0"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </motion.button>
          )}
        </AnimatePresence>
        <motion.button
          type="button"
          whileTap={{ scale: 0.95 }}
          transition={SPRING_SNAPPY}
          onClick={onToggleAdvanced}
          aria-expanded={showAdvanced}
          className={`shrink-0 ${
            compact ? 'min-h-9 px-2.5' : 'min-h-10 px-3'
          } rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
            showAdvanced || activeFilterCount > 0
              ? 'bg-[var(--vm-accent-soft)] text-[var(--vm-accent-fg)] border-[var(--vm-accent-border)]'
              : 'bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] border-[var(--vm-border)] hover:bg-[var(--vm-subtle-hover)]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className={compact ? 'hidden sm:inline' : ''}>
            Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </span>
        </motion.button>
        <AnimatePresence initial={false}>
          {showAskAi && (
            <motion.button
              key="ask-ai-btn"
              type="button"
              initial={{ opacity: 0, scale: 0.85, x: 6 }}
              animate={{ opacity: 1, scale: 1, x: 0 }}
              exit={{ opacity: 0, scale: 0.85, x: 6 }}
              transition={SPRING_SNAPPY}
              whileTap={{ scale: 0.94 }}
              disabled={askingAi}
              onClick={onAskAi}
              className={`shrink-0 ${
                compact ? 'min-h-9 px-2.5' : 'min-h-10 px-3'
              } rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap shadow-xs`}
              title="Answer using only saved reports"
            >
              {askingAi ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>Ask AI</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence initial={false}>
        {showAdvanced && (
          <motion.div
            key="filter-bar-panel"
            initial={PANEL_EXPAND.initial}
            animate={PANEL_EXPAND.animate}
            exit={PANEL_EXPAND.exit}
            transition={PANEL_EXPAND.transition}
          >
            <FilterBar
              members={members}
              filters={filters}
              showAdvanced={showAdvanced}
              onChange={onChange}
              onReset={onReset}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {usedOffline && !loading && (
          <motion.div
            key="offline-pill"
            initial={PANEL_EXPAND.initial}
            animate={PANEL_EXPAND.animate}
            exit={PANEL_EXPAND.exit}
            transition={PANEL_EXPAND.transition}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--vm-amber-bg)] border border-[var(--vm-amber-border)] text-[var(--vm-amber-fg)] text-xs font-medium"
          >
            <WifiOff className="w-3.5 h-3.5" aria-hidden="true" /> Showing saved offline reports
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {error && (
          <motion.div
            key="search-err"
            initial={PANEL_EXPAND.initial}
            animate={PANEL_EXPAND.animate}
            exit={PANEL_EXPAND.exit}
            transition={PANEL_EXPAND.transition}
            className="rounded-xl border border-[var(--vm-rose-border)] bg-[var(--vm-rose-bg)] p-3 text-sm text-[var(--vm-rose-fg)]"
          >
            {error}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
