import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  Download,
  Link2,
  Loader2,
  MessageSquareText,
  Share2,
  X,
} from 'lucide-react';
import { useToast } from './ToastProvider';
import { SHEET_SLIDE_UP, TRANSITION_FAST } from '../lib/motion';
import {
  buildDocumentShareText,
  canNativeShareFiles,
  createExpiringShareLinks,
  downloadFilesToDevice,
  fetchDocumentFilesAsBlobs,
  type ExpiringShareLink,
} from '../lib/share';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { useModalHistory } from '../lib/useAppBack';
import { useFocusTrap } from '../lib/useFocusTrap';
import type { DocumentRecord } from '../lib/types';

interface ShareModalProps {
  open: boolean;
  docs: DocumentRecord[];
  memberNameById: Map<string, string>;
  onClose: () => void;
}

const TTL_OPTIONS = [
  { label: '1 hour', seconds: 3600 },
  { label: '24 hours', seconds: 86400 },
  { label: '7 days', seconds: 604800 },
];

export function ShareModal({ open, docs, memberNameById, onClose }: ShareModalProps) {
  const toast = useToast();
  const [ttl, setTtl] = useState(86400);
  const [busy, setBusy] = useState<'native' | 'link' | 'download' | 'text' | null>(null);
  const [links, setLinks] = useState<ExpiringShareLink[] | null>(null);
  const [copiedLinks, setCopiedLinks] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    setLinks(null);
    setCopiedLinks(false);
    setError(null);
    requestAnimationFrame(() => {
      closeBtnRef.current?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      requestAnimationFrame(() => {
        previousFocusRef.current?.focus();
        previousFocusRef.current = null;
      });
    };
  }, [open, onClose]);

  useModalHistory(open && docs.length > 0, onClose);
  useFocusTrap(open && docs.length > 0, dialogRef);

  const totalFiles = docs.reduce((acc, d) => acc + (d.files?.length ?? 0), 0);
  const canTryNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const isVisible = open && docs.length > 0;

  const handleNativeShare = async () => {
    setBusy('native');
    setError(null);
    try {
      const files = await fetchDocumentFilesAsBlobs(docs, memberNameById);
      const summary = buildDocumentShareText(docs, memberNameById);

      if (canNativeShareFiles(files)) {
        await navigator.share({
          title: docs.length === 1 ? 'Medical Record — VaultMed' : `${docs.length} Medical Records — VaultMed`,
          text: summary,
          files,
        });
        toast({ message: 'Shared successfully!', tone: 'success' });
        onClose();
        return;
      }

      // Fallback when OS/browser blocks sharing files directly
      setError('This phone or computer cannot attach files directly. Use "Copy Temporary Link" or "Download to Device" instead.');
    } catch (err) {
      // User dismissing the share sheet is not an error
      if (err instanceof Error && err.name === 'AbortError') return;
      setError(toFriendlyErrorMessage(err, 'Could not open share menu.'));
    } finally {
      setBusy(null);
    }
  };

  const handleGenerateLinks = async () => {
    setBusy('link');
    setError(null);
    setCopiedLinks(false);
    try {
      const created = await createExpiringShareLinks(docs, memberNameById, ttl);
      setLinks(created);
      const text = created.map((l) => `${l.label}\n${l.url}`).join('\n\n');
      await navigator.clipboard.writeText(text);
      setCopiedLinks(true);
      toast({
        message: `Copied ${created.length} temporary ${created.length === 1 ? 'link' : 'links'} to clipboard.`,
        tone: 'success',
      });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not create temporary links.'));
    } finally {
      setBusy(null);
    }
  };

  const handleCopySummary = async () => {
    setBusy('text');
    setError(null);
    try {
      const text = buildDocumentShareText(docs, memberNameById);
      await navigator.clipboard.writeText(text);
      toast({ message: 'Copied WhatsApp-ready summary.', tone: 'success' });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not copy summary.'));
    } finally {
      setBusy(null);
    }
  };

  const handleDownload = async () => {
    setBusy('download');
    setError(null);
    try {
      const result = await downloadFilesToDevice(docs, memberNameById);
      toast({
        message: result.zipped
          ? `Downloaded ${result.count} files as a ZIP.`
          : `Downloaded ${result.count} ${result.count === 1 ? 'file' : 'files'} to your device.`,
        tone: 'success',
      });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not download files.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          key="vm-share-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={TRANSITION_FAST}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/50 backdrop-blur-[3px]"
          onClick={onClose}
          role="presentation"
        >
          <motion.div
            ref={dialogRef}
            key="vm-share-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vm-share-title"
            {...SHEET_SLIDE_UP}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--vm-surface-elevated)] border border-[var(--vm-border)] vm-float-shadow p-5 space-y-4 pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              aria-hidden="true"
              className="mx-auto -mt-1 mb-1 h-1 w-10 rounded-full bg-[var(--vm-border-strong)] sm:hidden"
            />
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="vm-share-title" className="text-base font-semibold text-slate-900">
                  Share {docs.length === 1 ? 'Report' : `${docs.length} Reports`}
                </h2>
                <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {totalFiles} {totalFiles === 1 ? 'file' : 'files'} · stays private
                </p>
              </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            className="min-w-10 min-h-10 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
            aria-label="Close share dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1. Native App Share (WhatsApp / Email / AirDrop) */}
        {canTryNativeShare && totalFiles > 0 && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleNativeShare()}
            className="w-full min-h-12 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {busy === 'native' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Share2 className="w-4 h-4" aria-hidden="true" />
            )}
            Send via WhatsApp / Email / Apps
          </button>
        )}

        {/* 2. Expiring Temporary Link */}
        {totalFiles > 0 && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                Copy Temporary Link
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                {TTL_OPTIONS.map((opt) => (
                  <button
                    key={opt.seconds}
                    type="button"
                    onClick={() => {
                      setTtl(opt.seconds);
                      setLinks(null);
                      setCopiedLinks(false);
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                      ttl === opt.seconds ? 'bg-teal-700 text-white' : 'text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              This link stops working automatically after the time you pick, so your reports stay private.
            </p>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleGenerateLinks()}
              className="w-full min-h-11 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {busy === 'link' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : copiedLinks ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedLinks ? 'Link copied!' : 'Make & Copy Link'}
            </button>

            {links && links.length > 0 && (
              <div className="space-y-1.5 pt-1 max-h-28 overflow-y-auto">
                {links.map((item, idx) => (
                  <div key={idx} className="text-[11px] text-slate-600 truncate">
                    <span className="font-medium text-slate-800">{item.label}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3. Secondary Row: Copy Text Summary + Download to Device */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleCopySummary()}
            className="min-h-11 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {busy === 'text' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <MessageSquareText className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
            )}
            Copy Summary
          </button>

          <button
            type="button"
            disabled={busy !== null || totalFiles === 0}
            onClick={() => void handleDownload()}
            className="min-h-11 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy === 'download' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
            )}
            Download{totalFiles > 3 ? ' ZIP' : ''}
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </div>
        )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
