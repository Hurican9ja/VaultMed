import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Camera,
  Check,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  HeartPulse,
  Pill,
  Pin,
  Receipt,
  ScanLine,
  WifiOff,
} from 'lucide-react';
import { DOC_TYPE_SHORT } from '../lib/constants';
import { formatDocDate } from '../lib/search';
import { getSignedFileUrl } from '../lib/storage';
import type { DocType, SearchDocumentRow } from '../lib/types';

export const DOC_TYPE_VISUAL: Record<
  DocType,
  {
    icon: typeof FlaskConical;
    softBg: string;
    iconFg: string;
    border: string;
    label: string;
  }
> = {
  lab: {
    icon: FlaskConical,
    softBg: 'bg-[var(--vm-sky-bg)]',
    iconFg: 'text-[var(--vm-sky-fg)]',
    border: 'border-[var(--vm-sky-border)]',
    label: 'Lab Tests',
  },
  prescription: {
    icon: Pill,
    softBg: 'bg-[var(--vm-emerald-bg)]',
    iconFg: 'text-[var(--vm-emerald-fg)]',
    border: 'border-[var(--vm-emerald-border)]',
    label: 'Prescriptions',
  },
  discharge: {
    icon: HeartPulse,
    softBg: 'bg-[var(--vm-amber-bg)]',
    iconFg: 'text-[var(--vm-amber-fg)]',
    border: 'border-[var(--vm-amber-border)]',
    label: 'Discharge',
  },
  scan: {
    icon: ScanLine,
    softBg: 'bg-[var(--vm-accent-soft)]',
    iconFg: 'text-[var(--vm-accent-fg)]',
    border: 'border-[var(--vm-accent-border)]',
    label: 'Scans',
  },
  bill: {
    icon: Receipt,
    softBg: 'bg-[var(--vm-subtle)]',
    iconFg: 'text-[var(--vm-text-secondary)]',
    border: 'border-[var(--vm-border-strong)]',
    label: 'Bills',
  },
  photo: {
    icon: Camera,
    softBg: 'bg-[var(--vm-rose-bg)]',
    iconFg: 'text-[var(--vm-rose-fg)]',
    border: 'border-[var(--vm-rose-border)]',
    label: 'Photos',
  },
  other: {
    icon: FileSpreadsheet,
    softBg: 'bg-[var(--vm-subtle)]',
    iconFg: 'text-[var(--vm-text-secondary)]',
    border: 'border-[var(--vm-border)]',
    label: 'Other',
  },
};

export function VisualReportTile({
  doc,
  isOfflineSaved = false,
  isHomePinned = false,
  selectable = false,
  selected = false,
  onToggleSelect,
}: {
  doc: SearchDocumentRow;
  isOfflineSaved?: boolean;
  isHomePinned?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (docId: string) => void;
}) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const firstImage = doc.files?.find((f) => f.mime_type?.startsWith('image/'));
  const visual = DOC_TYPE_VISUAL[doc.doc_type] ?? DOC_TYPE_VISUAL.other;
  const Icon = visual.icon;
  const topLab = doc.lab_values?.[0] ?? null;

  useEffect(() => {
    if (!firstImage?.path) return;
    let active = true;
    void getSignedFileUrl(firstImage.path)
      .then((url) => {
        if (active) setThumbUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [firstImage?.path]);

  const title =
    doc.clinic_name ||
    doc.doctor_name ||
    doc.test_tags[0] ||
    doc.condition_tags[0] ||
    'Medical Record';

  return (
    <Link
      to={`/documents/${doc.id}`}
      onClick={(e) => {
        if (selectable) {
          e.preventDefault();
          onToggleSelect?.(doc.id);
        }
      }}
      className={`group flex flex-col overflow-hidden rounded-2xl border bg-[var(--vm-surface)] shadow-[var(--vm-card-shadow)] transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 ${
        selected
          ? 'border-[var(--vm-accent)] ring-2 ring-teal-500/25'
          : 'border-[var(--vm-border)] hover:border-[var(--vm-accent-border)]'
      }`}
    >
      {/* Visual Poster / Real Photo Preview */}
      <div
        className={`relative aspect-[4/3] w-full overflow-hidden flex items-center justify-center ${visual.softBg}`}
      >
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 p-4 text-center">
            <div
              className={`w-12 h-12 rounded-2xl border ${visual.border} bg-[var(--vm-surface)] flex items-center justify-center shadow-xs`}
            >
              <Icon className={`w-6 h-6 ${visual.iconFg}`} strokeWidth={1.75} aria-hidden="true" />
            </div>
            {topLab ? (
              <div className="tabular-nums">
                <div className="text-xs font-medium text-[var(--vm-text-muted)]">{topLab.test}</div>
                <div className={`text-lg font-bold leading-tight ${visual.iconFg}`}>
                  {topLab.value}
                  {topLab.unit ? ` ${topLab.unit}` : ''}
                </div>
              </div>
            ) : (
              <span className="text-xs font-medium text-[var(--vm-text-muted)] inline-flex items-center gap-1">
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                {doc.files?.length ?? 0} {(doc.files?.length ?? 0) === 1 ? 'file' : 'files'}
              </span>
            )}
          </div>
        )}

        {/* Top Badges */}
        <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-1.5 pointer-events-none">
          <span className="px-2 py-0.5 rounded-lg bg-[var(--vm-surface)]/92 backdrop-blur-xs border border-[var(--vm-border)] text-[var(--vm-text)] text-xs font-semibold shadow-xs">
            {DOC_TYPE_SHORT[doc.doc_type]}
          </span>
          <div className="flex items-center gap-1">
            {selectable ? (
              <span
                className={`w-6 h-6 rounded-lg border flex items-center justify-center shadow-xs ${
                  selected
                    ? 'bg-[var(--vm-accent)] border-[var(--vm-accent)] text-[var(--vm-on-accent)]'
                    : 'bg-[var(--vm-surface)]/95 border-[var(--vm-border-strong)]'
                }`}
              >
                {selected && <Check className="w-3.5 h-3.5" strokeWidth={2.75} aria-hidden="true" />}
              </span>
            ) : (
              <>
                {isHomePinned && (
                  <span
                    className="w-7 h-7 rounded-full bg-[var(--vm-surface)]/92 border border-[var(--vm-border)] flex items-center justify-center text-[var(--vm-accent-text)] shadow-xs"
                    aria-label="Pinned"
                  >
                    <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                )}
                {isOfflineSaved && (
                  <span
                    className="w-7 h-7 rounded-full bg-[var(--vm-emerald-bg)] border border-[var(--vm-emerald-border)] flex items-center justify-center text-[var(--vm-emerald-fg)] shadow-xs"
                    aria-label="Saved offline"
                  >
                    <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Concise Caption */}
      <div className="p-3 space-y-1">
        <div className="text-sm font-semibold text-[var(--vm-text)] truncate leading-snug">
          {title}
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-[var(--vm-text-muted)]">
          <span className="truncate">{doc.member_name}</span>
          <span className="tabular-nums shrink-0">{formatDocDate(doc.doc_date)}</span>
        </div>
      </div>
    </Link>
  );
}
