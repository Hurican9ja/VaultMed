import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Calendar,
  CalendarClock,
  Check,
  ExternalLink,
  FileText,
  Globe,
  Lock,
  MapPin,
  MoreHorizontal,
  Pill,
  Pin,
  PinOff,
  Share2,
  Stethoscope,
  User,
  Users,
  WifiOff,
} from 'lucide-react';
import { useToast } from './ToastProvider';
import { Badge, LabValuePill } from './ui';
import { DOC_TYPE_SHORT } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { EASE_OUT, MOTION_DURATION } from '../lib/motion';
import { formatDocDate } from '../lib/search';
import { inferDocVisibility } from '../lib/spaces';
import { getSignedFileUrl } from '../lib/storage';
import type { DocType, DocVisibility, SearchDocumentRow } from '../lib/types';

const TYPE_ACCENT_BAR: Record<DocType, string> = {
  lab: 'border-l-blue-500',
  prescription: 'border-l-emerald-500',
  discharge: 'border-l-amber-500',
  scan: 'border-l-sky-500',
  bill: 'border-l-slate-400',
  photo: 'border-l-slate-400',
  other: 'border-l-slate-400',
};

export function DocumentCard({
  doc,
  highlightLatest = false,
  isOfflineSaved = false,
  isHomePinned = false,
  selectable = false,
  selected = false,
  onToggleSelect,
  onTogglePin,
  onShare,
  onChangeVisibility,
}: {
  doc: SearchDocumentRow;
  highlightLatest?: boolean;
  isOfflineSaved?: boolean;
  isHomePinned?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (docId: string) => void;
  onTogglePin?: (doc: SearchDocumentRow) => void;
  onShare?: (doc: SearchDocumentRow) => void;
  onChangeVisibility?: (doc: SearchDocumentRow, next: DocVisibility) => void;
}) {
  const toast = useToast();
  const [opening, setOpening] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const visibility = inferDocVisibility(doc);
  const firstFile = doc.files?.[0];
  const firstImage = doc.files?.find((f) => f.mime_type?.startsWith('image/'));
  const fileCount = doc.files?.length ?? 0;
  const labValues = doc.lab_values ?? [];
  const hasMoreMenu = Boolean(firstFile || onTogglePin);

  // Lazy-fetch tiny signed thumbnail preview for image reports when online
  useEffect(() => {
    if (!firstImage?.path) return;
    let active = true;
    void getSignedFileUrl(firstImage.path)
      .then((url) => {
        if (active) setThumbUrl(url);
      })
      .catch(() => {
        // Silent fallback: keep crisp icon layout if offline or expired
      });
    return () => {
      active = false;
    };
  }, [firstImage?.path]);

  // Close overflow menu on outside tap / Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const handleOpenOriginal = async () => {
    if (!firstFile) return;
    setOpening(true);
    setMenuOpen(false);
    try {
      const url = await getSignedFileUrl(firstFile.path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast({
        message: toFriendlyErrorMessage(
          err,
          'Could not open this file. Open the report to try offline mode.',
        ),
        tone: 'error',
      });
    } finally {
      setOpening(false);
    }
  };

  const headline =
    doc.clinic_name || doc.doctor_name || doc.test_tags[0] || doc.condition_tags[0] || 'Medical Record';

  return (
    <article
      className={`group relative rounded-2xl border border-l-4 ${TYPE_ACCENT_BAR[doc.doc_type]} bg-[var(--vm-surface)] p-4 shadow-[var(--vm-card-shadow)] transition-[border-color,box-shadow] duration-150 space-y-3 ${
        selected
          ? 'border-teal-700 ring-2 ring-teal-500/20'
          : highlightLatest
            ? 'border-teal-300 ring-1 ring-teal-500/20'
            : 'border-[var(--vm-border)] hover:border-[var(--vm-accent-border)]'
      }`}
    >
      <div className="flex items-start gap-3">
        {selectable && (
          <button
            type="button"
            onClick={() => onToggleSelect?.(doc.id)}
            aria-label={selected ? 'Deselect record' : 'Select record'}
            aria-pressed={selected}
            className="shrink-0 min-w-11 min-h-11 -ml-2 -mt-2 flex items-center justify-center rounded-xl cursor-pointer hover:bg-[var(--vm-subtle)] transition-colors"
          >
            <span
              className={`w-6 h-6 rounded-lg border flex items-center justify-center transition-colors ${
                selected
                  ? 'bg-[var(--vm-accent)] border-[var(--vm-accent)] text-[var(--vm-on-accent)]'
                  : 'bg-[var(--vm-surface)] border-[var(--vm-border-strong)]'
              }`}
            >
              {selected && <Check className="w-4 h-4" strokeWidth={2.75} aria-hidden="true" />}
            </span>
          </button>
        )}

        <Link
          to={`/documents/${doc.id}`}
          onClick={(e) => {
            if (selectable) {
              e.preventDefault();
              onToggleSelect?.(doc.id);
            }
          }}
          className="min-w-0 flex-1 space-y-1.5"
        >
          {/* Row 1: Primary Identity (Type · Person · Date · Status) */}
          <div className="flex flex-wrap items-center gap-2">
            {highlightLatest && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-xs font-semibold whitespace-nowrap shrink-0">
                Latest
              </span>
            )}
            <Badge tone="accent" className="font-semibold">
              {DOC_TYPE_SHORT[doc.doc_type]}
            </Badge>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--vm-text-secondary)] whitespace-nowrap">
              <User className="w-3.5 h-3.5 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
              {doc.member_name}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-[var(--vm-text-muted)] tabular-nums whitespace-nowrap">
              <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {formatDocDate(doc.doc_date)}
            </span>
            {visibility === 'private' && (
              <Badge tone="neutral">
                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                Private
              </Badge>
            )}
            {visibility === 'space' && (
              <Badge tone="accent">
                <Users className="w-3 h-3 shrink-0" aria-hidden="true" />
                Space
              </Badge>
            )}
            {onChangeVisibility && visibility === 'public' && (
              <Badge tone="success">
                <Globe className="w-3 h-3 shrink-0" aria-hidden="true" />
                Public
              </Badge>
            )}
            {isOfflineSaved && (
              <span
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--vm-emerald-fg)] whitespace-nowrap"
                title="Encrypted copy saved on this device"
              >
                <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Offline
              </span>
            )}
          </div>

          {/* Row 2: Headline */}
          <h3 className="font-semibold text-[var(--vm-text)] text-base leading-snug text-balance">
            {headline}
          </h3>

          {/* Row 3: Concise Meta */}
          {(doc.doctor_name || doc.location || fileCount > 0) && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--vm-text-muted)]">
              {doc.doctor_name && doc.clinic_name && (
                <span className="inline-flex items-center gap-1">
                  <Stethoscope className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {doc.doctor_name}
                </span>
              )}
              {doc.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {doc.location}
                </span>
              )}
              {fileCount > 0 && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {fileCount} {fileCount === 1 ? 'file' : 'files'}
                </span>
              )}
            </div>
          )}
        </Link>

        {/* Optional lazy image thumbnail for fast visual recognition */}
        {thumbUrl && !selectable && (
          <Link
            to={`/documents/${doc.id}`}
            tabIndex={-1}
            aria-hidden="true"
            className="hidden sm:block shrink-0 w-16 h-16 rounded-xl overflow-hidden border border-[var(--vm-border)] bg-[var(--vm-subtle)]"
          >
            <img
              src={thumbUrl}
              alt=""
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          </Link>
        )}
      </div>

      {/* Top 3 Lab Values (clean outline icons) */}
      {labValues.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {labValues.slice(0, 3).map((lv, idx) => (
            <LabValuePill
              key={`${lv.test}-${idx}`}
              test={lv.test}
              value={lv.value}
              unit={lv.unit}
              flag={lv.flag}
            />
          ))}
          {labValues.length > 3 && (
            <Badge tone="neutral" className="tabular-nums">
              +{labValues.length - 3} more
            </Badge>
          )}
        </div>
      )}

      {/* Brief 1-line summary (only when lab pills are sparse) */}
      {doc.ai_summary && labValues.length === 0 && (
        <p className="text-xs text-[var(--vm-text-muted)] leading-relaxed line-clamp-2">
          {doc.ai_summary}
        </p>
      )}

      {/* Compact single-row tags / follow-up */}
      {(doc.follow_up_date ||
        doc.condition_tags.length > 0 ||
        doc.medicine_tags.length > 0 ||
        doc.readability === 'metadata_only') && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {doc.follow_up_date && (
            <Badge tone="warning" className="tabular-nums">
              <CalendarClock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Follow-up {formatDocDate(doc.follow_up_date)}
            </Badge>
          )}
          {doc.condition_tags.slice(0, 3).map((c) => (
            <Badge key={`c-${c}`} tone="neutral">
              {c}
            </Badge>
          ))}
          {doc.medicine_tags.slice(0, 2).map((m, i) => (
            <span
              key={`m-${m.name}-${i}`}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border ${
                m.source === 'handwritten'
                  ? 'border-dashed border-[var(--vm-amber-border)] bg-[var(--vm-amber-bg)] text-[var(--vm-amber-fg)]'
                  : 'border-[var(--vm-border)] bg-[var(--vm-surface)] text-[var(--vm-text-secondary)]'
              }`}
            >
              <Pill className="w-3 h-3 shrink-0" aria-hidden="true" />
              {m.name}
            </span>
          ))}
          {doc.readability === 'metadata_only' && (
            <Badge tone="warning">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Hard to read
            </Badge>
          )}
        </div>
      )}

      {/* De-cluttered Card Footer: Open · Share · More menu */}
      {!selectable && (
        <div className="pt-2.5 border-t border-[var(--vm-border)] flex items-center justify-between gap-2">
          <Link
            to={`/documents/${doc.id}`}
            className="min-h-10 px-2.5 -ml-2.5 rounded-xl text-xs font-semibold text-[var(--vm-accent-fg)] hover:bg-[var(--vm-accent-soft)] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Open Report</span>
          </Link>

          <div className="flex items-center gap-1.5 shrink-0">
            {onChangeVisibility && (
              <select
                aria-label="Change who can see this report"
                value={visibility}
                onChange={(e) => onChangeVisibility(doc, e.target.value as DocVisibility)}
                className="min-h-10 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] px-2.5 text-xs font-medium cursor-pointer"
              >
                <option value="public">Public</option>
                <option value="space">Space</option>
                <option value="private">Private</option>
              </select>
            )}
            {onShare && (
              <button
                type="button"
                onClick={() => onShare(doc)}
                className="min-h-10 px-3 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Share</span>
              </button>
            )}
            {hasMoreMenu && (
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label="More actions"
                  className="min-h-10 min-w-10 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text-muted)] hover:text-[var(--vm-text)] inline-flex items-center justify-center cursor-pointer transition-colors"
                >
                  <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                </button>
                <AnimatePresence>
                  {menuOpen && (
                    <motion.div
                      role="menu"
                      initial={{ opacity: 0, y: 4, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.97 }}
                      transition={{ duration: MOTION_DURATION.fast, ease: EASE_OUT }}
                      className="absolute right-0 bottom-12 z-30 min-w-[172px] rounded-2xl border border-[var(--vm-border)] bg-[var(--vm-surface-elevated)] vm-float-shadow p-1.5 space-y-0.5"
                    >
                      {firstFile && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={opening}
                          onClick={() => void handleOpenOriginal()}
                          className="w-full min-h-10 px-3 rounded-xl hover:bg-[var(--vm-subtle)] text-[var(--vm-text)] text-xs font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <ExternalLink className="w-4 h-4 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
                          <span>{opening ? 'Opening…' : 'View Original File'}</span>
                        </button>
                      )}
                      {onTogglePin && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onTogglePin(doc);
                          }}
                          className="w-full min-h-10 px-3 rounded-xl hover:bg-[var(--vm-subtle)] text-[var(--vm-text)] text-xs font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                        >
                          {isHomePinned ? (
                            <PinOff className="w-4 h-4 text-[var(--vm-accent-text)] shrink-0" aria-hidden="true" />
                          ) : (
                            <Pin className="w-4 h-4 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
                          )}
                          <span>{isHomePinned ? 'Remove Hospital Pin' : 'Pin for Hospital'}</span>
                        </button>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
