import { Link } from 'react-router-dom';
import { FileText, Loader2, Pill, Sparkles, X } from 'lucide-react';
import type { VaultQaAnswer } from '../lib/vaultQa';

interface AskAiResultCardProps {
  asking: boolean;
  answer: VaultQaAnswer | null;
  error: string | null;
  onClose: () => void;
}

export function AskAiResultCard({ asking, answer, error, onClose }: AskAiResultCardProps) {
  if (!asking && !answer && !error) return null;

  return (
    <section className="rounded-2xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--vm-accent-fg)]">
          <Sparkles className="w-4 h-4 text-[var(--vm-accent-text)]" aria-hidden="true" />
          Answer from Your Saved Reports
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-w-10 min-h-10 rounded-lg hover:bg-black/5 flex items-center justify-center text-[var(--vm-accent-fg)] cursor-pointer"
          aria-label="Close AI answer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      {asking && (
        <div className="flex items-center gap-2 text-xs text-[var(--vm-accent-fg)]">
          <Loader2 className="w-4 h-4 animate-spin" />
          Checking saved reports…
        </div>
      )}
      {error && <p className="text-xs text-[var(--vm-rose-fg)]">{error}</p>}
      {answer && (
        <>
          <p className="text-sm text-[var(--vm-text)] leading-relaxed">{answer.answer}</p>
          {answer.citations.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {answer.citations.map((cit) => (
                <Link
                  key={`${cit.type}-${cit.id}`}
                  to={cit.type === 'document' ? `/documents/${cit.id}` : '/medicines'}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--vm-surface)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-medium hover:border-[var(--vm-accent)]"
                >
                  {cit.type === 'document' ? (
                    <FileText className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <Pill className="w-3 h-3" aria-hidden="true" />
                  )}
                  {cit.label}
                </Link>
              ))}
            </div>
          )}
          <p className="text-xs text-[var(--vm-text-muted)]">
            Always double-check against the original report.
          </p>
        </>
      )}
    </section>
  );
}
