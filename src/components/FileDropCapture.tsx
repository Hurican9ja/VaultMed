import { useRef, useState, type DragEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  FileText,
  FileUp,
  Loader2,
  RotateCw,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { formatBytes } from '../lib/search';
import type { StagedUploadFile } from '../lib/types';

interface FileDropCaptureProps {
  files: StagedUploadFile[];
  processing: boolean;
  onAddFiles: (files: FileList | File[]) => void;
  onRemove: (id: string) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onRotate: (id: string) => void;
  compactHint?: string;
}

export function FileDropCapture({
  files,
  processing,
  onAddFiles,
  onRemove,
  onMove,
  onRotate,
  compactHint,
}: FileDropCaptureProps) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!dragging) setDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`space-y-3 rounded-2xl border-2 border-dashed p-3.5 transition-colors ${
        dragging
          ? 'border-teal-600 bg-teal-50'
          : files.length === 0
            ? 'border-slate-300 bg-slate-50/70'
            : 'border-transparent bg-transparent p-0'
      }`}
    >
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onAddFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={pickerRef}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp,image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onAddFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {files.length === 0 && (
        <div className="flex flex-col items-center text-center py-3 gap-1.5">
          <div className="w-11 h-11 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center">
            <UploadCloud className="w-6 h-6" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-slate-800">
            {dragging ? 'Drop files here' : 'Drop photos or PDFs here'}
          </p>
          <p className="text-xs text-slate-500">
            {compactHint ?? 'PDF or photo · on a computer you can also paste with Ctrl+V'}
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={processing}
          onClick={() => cameraRef.current?.click()}
          className="flex-1 min-w-[140px] min-h-12 px-4 rounded-xl bg-teal-700 text-white font-medium text-sm hover:bg-teal-800 disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Camera className="w-5 h-5" aria-hidden="true" /> Take Photo
        </button>

        <button
          type="button"
          disabled={processing}
          onClick={() => pickerRef.current?.click()}
          className="flex-1 min-w-[140px] min-h-12 px-4 rounded-xl border border-teal-200 bg-teal-50 text-teal-900 font-medium text-sm hover:bg-teal-100 disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <FileUp className="w-5 h-5" aria-hidden="true" /> Choose Files
        </button>
      </div>

      {processing && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 space-y-2"
        >
          <div className="flex items-center gap-2 text-xs font-medium text-teal-900">
            <Loader2 className="w-4 h-4 animate-spin text-teal-700 shrink-0" aria-hidden="true" />
            <span>Preparing photos for fast upload…</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-teal-200/70 vm-progress-indeterminate" />
        </div>
      )}

      {files.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
          {files.map((item, idx) => {
            const savings =
              item.compressed && item.originalSizeBytes > item.file.size
                ? `${formatBytes(item.originalSizeBytes)} → ${formatBytes(item.file.size)}`
                : formatBytes(item.existingDocFile ? item.existingDocFile.size_bytes : item.file.size);

            return (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col"
              >
                <div className="relative aspect-[4/3] bg-slate-100 flex items-center justify-center overflow-hidden">
                  {item.isImage && item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.originalFileName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-slate-500 p-2 text-center">
                      <FileText className="w-8 h-8 text-teal-700" aria-hidden="true" />
                      <span className="text-[11px] font-medium line-clamp-2">
                        {item.originalFileName}
                      </span>
                    </div>
                  )}
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-semibold tabular-nums">
                    P{idx + 1}
                  </span>
                </div>

                <div className="p-2 space-y-1.5">
                  <div className="text-[11px] text-slate-600 truncate" title={item.originalFileName}>
                    {item.originalFileName}
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">{savings}</div>
                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMove(idx, -1)}
                        className="min-w-10 min-h-10 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 disabled:opacity-30 cursor-pointer"
                        title="Move earlier"
                        aria-label="Move page earlier"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === files.length - 1}
                        onClick={() => onMove(idx, 1)}
                        className="min-w-10 min-h-10 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 disabled:opacity-30 cursor-pointer"
                        title="Move later"
                        aria-label="Move page later"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex gap-1">
                      {item.isImage && !item.existingDocFile && (
                        <button
                          type="button"
                          onClick={() => onRotate(item.id)}
                          className="min-w-10 min-h-10 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
                          title="Rotate"
                          aria-label="Rotate image 90 degrees"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemove(item.id)}
                        className="min-w-10 min-h-10 rounded-lg border border-rose-200 flex items-center justify-center text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Remove page"
                        aria-label="Remove page"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
