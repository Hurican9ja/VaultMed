import { useEffect, useState } from 'react';
import { TransformComponent, TransformWrapper } from 'react-zoom-pan-pinch';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { getOfflineFileBlobUrl } from '../lib/offlineCache';
import { formatBytes } from '../lib/search';
import { getSignedFileUrl } from '../lib/storage';
import { useModalHistory } from '../lib/useAppBack';
import type { DocFile } from '../lib/types';

export function DocumentViewer({ files }: { files: DocFile[] }) {
  const { user } = useAuth();
  const [activeIndex, setActiveIndex] = useState(0);
  const [viewUrl, setViewUrl] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeFile = files[activeIndex];
  const isPdf = activeFile?.mime_type === 'application/pdf';

  useEffect(() => {
    setActiveIndex((prev) => (prev >= files.length ? 0 : prev));
  }, [files.length]);

  // Essential viewer keys: Escape exits fullscreen, Left/Right flip multi-page docs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && fullscreen) {
        setFullscreen(false);
      } else if (files.length > 1 && e.key === 'ArrowRight') {
        setActiveIndex((i) => Math.min(files.length - 1, i + 1));
      } else if (files.length > 1 && e.key === 'ArrowLeft') {
        setActiveIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen, files.length]);

  useModalHistory(fullscreen, () => setFullscreen(false));

  useEffect(() => {
    if (!activeFile) {
      setViewUrl(null);
      return;
    }

    let cancelled = false;
    let createdBlobUrl: string | null = null;
    setLoading(true);
    setError(null);

    const resolveUrl = async () => {
      // 1. Prefer local encrypted offline copy for instant zero-latency / hospital access
      const offlineUrl = await getOfflineFileBlobUrl(activeFile.path, user?.id);
      if (offlineUrl) {
        createdBlobUrl = offlineUrl;
        return offlineUrl;
      }
      // 2. Fall back to short-lived signed URL
      return getSignedFileUrl(activeFile.path);
    };

    resolveUrl()
      .then((url) => {
        if (cancelled) {
          if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
          return;
        }
        setViewUrl(url);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(toFriendlyErrorMessage(err, 'Could not open this file.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    // Prefetch next page's signed URL for instant page flipping
    const nextFile = files[activeIndex + 1];
    if (nextFile && navigator.onLine) {
      void getSignedFileUrl(nextFile.path).catch(() => {});
    }

    return () => {
      cancelled = true;
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
    };
  }, [activeFile, activeIndex, files, user?.id]);

  const handleDownload = async () => {
    if (!activeFile) return;
    setDownloading(true);
    try {
      const offlineUrl = await getOfflineFileBlobUrl(activeFile.path, user?.id);
      const url = offlineUrl ?? (await getSignedFileUrl(activeFile.path, activeFile.original_name));
      const a = document.createElement('a');
      a.href = url;
      a.download = activeFile.original_name;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (offlineUrl) setTimeout(() => URL.revokeObjectURL(offlineUrl), 4000);
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not download this file.'));
    } finally {
      setDownloading(false);
    }
  };

  if (files.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center text-sm text-slate-500">
        No original files attached to this record.
      </div>
    );
  }

  return (
    <div
      className={`bg-white border border-slate-200 overflow-hidden ${
        fullscreen ? 'fixed inset-0 z-50 rounded-none flex flex-col' : 'rounded-2xl'
      }`}
    >
      {/* Toolbar */}
      <div className="px-3 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
        <div className="flex items-center gap-2 min-w-0">
          {files.length > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={activeIndex === 0}
                onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                className="min-w-10 min-h-10 rounded-lg border border-slate-200 bg-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-medium text-slate-700 px-1 tabular-nums">
                {activeIndex + 1} / {files.length}
              </span>
              <button
                type="button"
                disabled={activeIndex >= files.length - 1}
                onClick={() => setActiveIndex((i) => Math.min(files.length - 1, i + 1))}
                className="min-w-10 min-h-10 rounded-lg border border-slate-200 bg-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
          <div className="text-xs text-slate-600 truncate">
            {activeFile?.original_name}{' '}
            {activeFile ? (
              <span className="text-slate-400 tabular-nums">({formatBytes(activeFile.size_bytes)})</span>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {viewUrl && (
            <a
              href={viewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-11 px-3 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> Open
            </a>
          )}
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownload()}
            className="min-h-11 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {downloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">Download</span>
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            className="min-h-11 min-w-11 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 inline-flex items-center justify-center cursor-pointer"
            aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen viewer'}
            title={fullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
          >
            {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Viewer Surface */}
      <div
        className={`relative bg-slate-900/5 flex items-center justify-center ${
          fullscreen ? 'flex-1 overflow-auto' : 'min-h-[340px] sm:min-h-[480px]'
        }`}
      >
        {loading && (
          <div className="flex flex-col items-center gap-2 text-slate-600">
            <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
            <span className="text-xs">Loading file…</span>
          </div>
        )}

        {error && !loading && (
          <div className="p-6 text-center text-sm text-rose-700">{error}</div>
        )}

        {!loading && !error && viewUrl && activeFile && (
          isPdf ? (
            <div className="w-full h-full flex flex-col">
              <object
                data={viewUrl}
                type="application/pdf"
                className={`w-full bg-white ${fullscreen ? 'flex-1 min-h-[80vh]' : 'h-[520px] sm:h-[640px]'}`}
              >
                <div className="p-8 text-center space-y-3">
                  <FileText className="w-10 h-10 text-teal-700 mx-auto" />
                  <p className="text-sm text-slate-700">
                    Your browser couldn&apos;t display this PDF inline.
                  </p>
                  <a
                    href={viewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 px-4 items-center gap-2 rounded-xl bg-teal-700 text-white text-sm font-medium"
                  >
                    <ExternalLink className="w-4 h-4" /> Open PDF
                  </a>
                </div>
              </object>
              <p className="text-[11px] text-slate-500 text-center py-2 px-3 bg-slate-50 border-t border-slate-200">
                On iOS Safari / Android, tap <strong>Open</strong> above for full multi-page PDF scrolling.
              </p>
            </div>
          ) : (
            <TransformWrapper
              initialScale={1}
              minScale={0.5}
              maxScale={5}
              centerOnInit
              doubleClick={{ mode: 'toggle' }}
            >
              {({ zoomIn, zoomOut, resetTransform }) => (
                <div className="w-full h-full relative">
                  <div className="absolute bottom-3 right-3 z-10 flex items-center gap-1 bg-white/95 backdrop-blur rounded-xl border border-slate-200 p-1 shadow-sm">
                    <button
                      type="button"
                      onClick={() => zoomOut()}
                      className="min-w-11 min-h-11 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
                      aria-label="Zoom out"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => zoomIn()}
                      className="min-w-11 min-h-11 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
                      aria-label="Zoom in"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => resetTransform()}
                      className="min-w-11 min-h-11 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
                      aria-label="Reset zoom"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  </div>
                  <TransformComponent
                    wrapperStyle={{
                      width: '100%',
                      minHeight: fullscreen ? '82vh' : '360px',
                      maxHeight: fullscreen ? '90vh' : '72vh',
                    }}
                    contentStyle={{ width: '100%', display: 'flex', justifyContent: 'center' }}
                  >
                    <img
                      src={viewUrl}
                      alt={activeFile.original_name}
                      className={`max-w-full object-contain select-none ${
                        fullscreen ? 'max-h-[88vh]' : 'max-h-[70vh]'
                      }`}
                    />
                  </TransformComponent>
                </div>
              )}
            </TransformWrapper>
          )
        )}
      </div>

      {/* Multi-page Strip */}
      {files.length > 1 && (
        <div className="px-3 py-2 border-t border-slate-200 flex gap-2 overflow-x-auto no-scrollbar bg-white">
          {files.map((f, idx) => (
            <button
              key={f.path}
              type="button"
              onClick={() => setActiveIndex(idx)}
              className={`shrink-0 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors tabular-nums ${
                idx === activeIndex
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              Page {idx + 1} · {f.mime_type === 'application/pdf' ? 'PDF' : 'Image'}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
