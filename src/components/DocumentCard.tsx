import { useState } from 'react';
import { Link } from 'react-router-dom';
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
  Pill,
  Pin,
  Share2,
  Stethoscope,
  User,
  Users,
  WifiOff,
} from 'lucide-react';
import { useToast } from './ToastProvider';
import { DOC_TYPE_SHORT } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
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
  const visibility = inferDocVisibility(doc);

  const firstFile = doc.files?.[0];
  const fileCount = doc.files?.length ?? 0;
  const labValues = doc.lab_values ?? [];

  const handleOpenOriginal = async () => {
    if (!firstFile) return;
    setOpening(true);
    try {
      const url = await getSignedFileUrl(firstFile.path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast({
        message: toFriendlyErrorMessage(err, 'Could not open this file. Open the report to try offline mode.'),
        tone: 'error',
      });
    } finally {
      setOpening(false);
    }
  };

  return (
    <article
      className={`group bg-white rounded-2xl border border-l-4 ${TYPE_ACCENT_BAR[doc.doc_type]} p-4 hover:border-teal-300 hover:shadow-sm transition-all space-y-2.5 ${
        selected
          ? 'border-teal-700 ring-2 ring-teal-500/20'
          : highlightLatest
            ? 'border-teal-300 ring-1 ring-teal-500/20'
            : 'border-slate-200'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        {selectable && (
          <button
            type="button"
            onClick={() => onToggleSelect?.(doc.id)}
            aria-label={selected ? 'Deselect record' : 'Select record'}
            aria-pressed={selected}
            className="shrink-0 min-w-11 min-h-11 -ml-2 -mt-2 flex items-center justify-center rounded-xl cursor-pointer hover:bg-slate-100/70 transition-colors"
          >
            <span
              className={`w-6 h-6 rounded-lg border flex items-center justify-center transition-colors ${
                selected
                  ? 'bg-teal-700 border-teal-700 text-white'
                  : 'bg-white border-slate-300'
              }`}
            >
              {selected && <Check className="w-4 h-4" strokeWidth={3} />}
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
          className="min-w-0 flex-1 space-y-1"
        >
          <div className="flex flex-wrap items-center gap-2">
            {highlightLatest && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-teal-700 text-white text-[10px] font-semibold uppercase tracking-wide">
                Most Recent
              </span>
            )}
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200 text-xs font-semibold">
              {DOC_TYPE_SHORT[doc.doc_type]}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
              <User className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              {doc.member_name}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-slate-500 tabular-nums">
              <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              {formatDocDate(doc.doc_date)}
            </span>
          </div>

          <h3 className="font-semibold text-slate-900 text-base leading-snug">
            {doc.clinic_name || doc.doctor_name || doc.test_tags[0] || doc.condition_tags[0] || 'Medical Record'}
          </h3>

          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
            {doc.doctor_name && (
              <span className="inline-flex items-center gap-1">
                <Stethoscope className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                {doc.doctor_name}
              </span>
            )}
            {doc.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                {doc.location}
              </span>
            )}
            {fileCount > 0 && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <FileText className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                {fileCount} {fileCount === 1 ? 'file' : 'files'}
              </span>
            )}
            {visibility === 'private' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-medium">
                <Lock className="w-3 h-3" aria-hidden="true" />
                Private
              </span>
            )}
            {visibility === 'space' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-medium">
                <Users className="w-3 h-3" aria-hidden="true" />
                Space
              </span>
            )}
            {onChangeVisibility && visibility === 'public' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-medium">
                <Globe className="w-3 h-3" aria-hidden="true" />
                Public
              </span>
            )}
            {isOfflineSaved && (
              <span
                className="inline-flex items-center gap-1 text-emerald-700 font-medium"
                title="Encrypted copy saved on this device"
              >
                <WifiOff className="w-3 h-3" aria-hidden="true" />
                Offline
              </span>
            )}
          </div>
        </Link>
      </div>

      {doc.ai_summary && (
        <p className="text-xs text-slate-600 leading-relaxed">{doc.ai_summary}</p>
      )}

      {labValues.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {labValues.slice(0, 4).map((lv, idx) => (
            <span
              key={`${lv.test}-${idx}`}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-medium tabular-nums ${
                lv.flag === 'high'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : lv.flag === 'low'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <span className="opacity-85">{lv.test}</span>
              <span className="font-semibold">
                {lv.value}
                {lv.unit ? ` ${lv.unit}` : ''}
              </span>
              {lv.flag === 'high' && <span className="text-[10px] font-semibold">High ↑</span>}
              {lv.flag === 'low' && <span className="text-[10px] font-semibold">Low ↓</span>}
              {lv.flag === 'normal' && <span className="text-[10px] font-semibold">Normal ✓</span>}
            </span>
          ))}
          {labValues.length > 4 && (
            <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] tabular-nums">
              +{labValues.length - 4} more
            </span>
          )}
        </div>
      )}

      {doc.note && (
        <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
          {doc.note}
        </p>
      )}

      {(doc.condition_tags.length > 0 ||
        doc.test_tags.length > 0 ||
        doc.medicine_tags.length > 0 ||
        doc.follow_up_date ||
        doc.readability !== 'full') && (
        <div className="flex flex-wrap gap-1.5">
          {doc.follow_up_date && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium tabular-nums">
              <CalendarClock className="w-3 h-3" aria-hidden="true" />
              Follow-up {formatDocDate(doc.follow_up_date)}
            </span>
          )}
          {doc.condition_tags.map((c) => (
            <span
              key={`c-${c}`}
              className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-medium"
            >
              {c}
            </span>
          ))}
          {doc.test_tags.map((t) => (
            <span
              key={`t-${t}`}
              className="px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-900 text-[11px] font-medium"
            >
              {t}
            </span>
          ))}
          {doc.medicine_tags.slice(0, 4).map((m, i) => (
            <span
              key={`m-${m.name}-${i}`}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                m.source === 'handwritten'
                  ? 'border border-dashed border-amber-500 bg-amber-50 text-amber-900'
                  : 'border border-slate-300 bg-white text-slate-700'
              }`}
            >
              <Pill className="w-3 h-3" aria-hidden="true" />
              {m.name}
            </span>
          ))}
          {doc.medicine_tags.length > 4 && (
            <span className="px-2 py-0.5 rounded-full text-[11px] text-slate-500 bg-slate-50 tabular-nums">
              +{doc.medicine_tags.length - 4} meds
            </span>
          )}
          {doc.readability === 'metadata_only' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px]">
              <AlertCircle className="w-3 h-3" aria-hidden="true" /> Hard to read
            </span>
          )}
        </div>
      )}

      {!selectable && (
        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <Link
            to={`/documents/${doc.id}`}
            className="min-h-10 px-2 -ml-2 rounded-lg text-xs font-semibold text-teal-700 hover:bg-teal-50 inline-flex items-center gap-1.5 transition-colors"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open Report</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {onChangeVisibility && (
              <select
                aria-label="Change who can see this report"
                value={visibility}
                onChange={(e) => onChangeVisibility(doc, e.target.value as DocVisibility)}
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium cursor-pointer"
              >
                <option value="public">Public</option>
                <option value="space">Space</option>
                <option value="private">Private</option>
              </select>
            )}
            {onTogglePin && (
              <button
                type="button"
                onClick={() => onTogglePin(doc)}
                aria-pressed={isHomePinned}
                aria-label={isHomePinned ? 'Unpin from Home' : 'Pin to Home'}
                title={isHomePinned ? 'Unpin from Home' : 'Pin to Home'}
                className={`min-h-10 min-w-10 px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                  isHomePinned
                    ? 'border-teal-300 bg-teal-50 text-teal-900'
                    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
                }`}
              >
                <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{isHomePinned ? 'Pinned' : 'Pin'}</span>
              </button>
            )}
            {firstFile && (
              <button
                type="button"
                disabled={opening}
                onClick={() => void handleOpenOriginal()}
                className="min-h-10 px-3 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{opening ? 'Opening…' : 'View File'}</span>
              </button>
            )}
            {onShare && (
              <button
                type="button"
                onClick={() => onShare(doc)}
                className="min-h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Share</span>
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
