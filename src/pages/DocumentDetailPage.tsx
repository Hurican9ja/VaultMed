import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  Calendar,
  CalendarPlus,
  Download,
  Globe,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  Pill,
  Pin,
  PinOff,
  Share2,
  Stethoscope,
  Trash2,
  User,
  Users,
  WifiOff,
} from 'lucide-react';
import { useConfirm } from '../components/ConfirmDialog';
import { DocumentViewer } from '../components/DocumentViewer';
import { ShareModal } from '../components/ShareModal';
import { useToast } from '../components/ToastProvider';
import { Badge, LabFlagIcon } from '../components/ui';
import { DOC_TYPE_VISUAL } from '../components/VisualReportTile';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { downloadFollowUpIcs } from '../lib/calendar';
import { DOC_TYPE_LABEL, READABILITY_OPTIONS } from '../lib/constants';
import { getMedicalTermExplanation } from '../lib/medicalGlossary';
import {
  getHomePins,
  isDocPinnedOnHome,
  PIN_CHANGE_EVENT,
  togglePinnedDoc,
} from '../lib/pins';
import {
  isDocumentPinned,
  pinDocumentOffline,
  unpinDocumentOffline,
} from '../lib/offlineCache';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { formatDocDate } from '../lib/search';
import { downloadFilesToDevice } from '../lib/share';
import { inferDocVisibility } from '../lib/spaces';
import { removeStorageFiles } from '../lib/storage';
import { supabase } from '../lib/supabase';
import { restoreDocument, softDeleteDocument } from '../lib/trash';
import { useAppBack } from '../lib/useAppBack';
import type { DocumentRecord, Member } from '../lib/types';

export function DocumentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();
  const { user } = useAuth();
  const goBack = useAppBack('/');
  const {
    members,
    recentDocs,
    trashSupported,
    invalidateDocuments,
    refreshPinnedIds,
    isOffline,
  } = useVaultCache();

  const [doc, setDoc] = useState<DocumentRecord | null>(
    () => recentDocs.find((d) => d.id === id) ?? null,
  );
  const [member, setMember] = useState<Member | null>(() => {
    const initialDoc = recentDocs.find((d) => d.id === id);
    return initialDoc ? members.find((m) => m.id === initialDoc.member_id) ?? null : null;
  });
  const [loading, setLoading] = useState(!doc);
  const [deleting, setDeleting] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [homePinned, setHomePinned] = useState<boolean>(() =>
    id ? isDocPinnedOnHome(getHomePins(user?.id), id) : false,
  );
  const [downloading, setDownloading] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    const syncHomePin = () => setHomePinned(isDocPinnedOnHome(getHomePins(user?.id), id));
    syncHomePin();
    window.addEventListener(PIN_CHANGE_EVENT, syncHomePin);
    return () => window.removeEventListener(PIN_CHANGE_EVENT, syncHomePin);
  }, [id, user?.id]);

  useEffect(() => {
    if (!id) return;
    void isDocumentPinned(id, user?.id).then(setPinned);

    if (isOffline) {
      const cached = recentDocs.find((d) => d.id === id) ?? null;
      setDoc(cached);
      if (cached) setMember(members.find((m) => m.id === cached.member_id) ?? null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    supabase
      .from('documents')
      .select('*')
      .eq('id', id)
      .single()
      .then(async ({ data, error: docError }) => {
        if (cancelled) return;
        if (docError || !data) {
          setError(toFriendlyErrorMessage(docError, 'Report not found.'));
          setLoading(false);
          return;
        }
        const record = data as DocumentRecord;
        setDoc(record);

        const cachedMember = members.find((m) => m.id === record.member_id);
        if (cachedMember) {
          setMember(cachedMember);
          setLoading(false);
          return;
        }

        const { data: memData } = await supabase
          .from('members')
          .select('*')
          .eq('id', record.member_id)
          .single();
        if (!cancelled) {
          setMember((memData as Member | null) ?? null);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id, isOffline]);

  const handleDownloadToDevice = async () => {
    if (!doc || (doc.files?.length ?? 0) === 0) return;
    setDownloading(true);
    try {
      const map = new Map(members.map((m) => [m.id, m.full_name]));
      const result = await downloadFilesToDevice([doc], map);
      toast({
        message: result.zipped
          ? `Downloaded ${result.count} files as ZIP.`
          : `Downloaded ${result.count} ${result.count === 1 ? 'file' : 'files'} to your device.`,
        tone: 'success',
      });
    } catch (err) {
      toast({ message: toFriendlyErrorMessage(err, 'Could not download files.'), tone: 'error' });
    } finally {
      setDownloading(false);
    }
  };

  const handleTogglePin = async () => {
    if (!doc) return;
    setPinBusy(true);
    try {
      if (pinned) {
        await unpinDocumentOffline(doc.id, user?.id);
        setPinned(false);
        void refreshPinnedIds();
        toast({ message: 'Removed encrypted offline copy.', tone: 'info' });
      } else {
        await pinDocumentOffline(doc, user?.id);
        setPinned(true);
        void refreshPinnedIds();
        toast({ message: 'Saved encrypted offline for hospital visits!', tone: 'success' });
      }
    } catch (err) {
      toast({ message: toFriendlyErrorMessage(err, 'Could not save offline copy.'), tone: 'error' });
    } finally {
      setPinBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!doc) return;

    if (trashSupported) {
      const ok = await confirm({
        title: 'Move this report to Recently Deleted?',
        message: 'You can restore it anytime within 30 days.',
        confirmLabel: 'Move to Trash',
        destructive: true,
      });
      if (!ok) return;

      setDeleting(true);
      setError(null);
      try {
        await softDeleteDocument(doc.id);
        invalidateDocuments();
        const deletedId = doc.id;
        toast({
          message: 'Moved to Recently Deleted.',
          tone: 'info',
          actionLabel: 'Undo',
          onAction: () => {
            void restoreDocument(deletedId).then(() => invalidateDocuments());
          },
        });
        navigate('/', { replace: true });
      } catch (err) {
        setError(toFriendlyErrorMessage(err, 'Could not move report to Recently Deleted.'));
        setDeleting(false);
      }
      return;
    }

    const ok = await confirm({
      title: 'Delete this report permanently?',
      message: 'This will remove the report and all attached files. You cannot undo this.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;

    setDeleting(true);
    setError(null);
    const paths = (doc.files ?? []).map((f) => f.path);

    const { error: dbError } = await supabase.from('documents').delete().eq('id', doc.id);
    if (dbError) {
      setError(toFriendlyErrorMessage(dbError, 'Could not delete report.'));
      setDeleting(false);
      return;
    }

    await Promise.all([removeStorageFiles(paths), unpinDocumentOffline(doc.id, user?.id)]);
    invalidateDocuments();
    toast({ message: 'Report deleted.', tone: 'info' });
    navigate('/', { replace: true });
  };

  if (loading) {
    return (
      <div className="py-12 flex justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="space-y-4">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-teal-700 font-medium">
          <ArrowLeft className="w-4 h-4" /> Back to Home
        </Link>
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error || 'Document not found.'}
        </div>
      </div>
    );
  }

  const readabilityInfo = READABILITY_OPTIONS.find((r) => r.value === doc.readability);
  const labValues = doc.lab_values ?? [];
  const docVisual = DOC_TYPE_VISUAL[doc.doc_type] ?? DOC_TYPE_VISUAL.other;
  const DocTypeIcon = docVisual.icon;

  return (
    <div className="space-y-5">
      {/* Category-Tinted Hero Header */}
      <header
        className={`rounded-3xl border ${docVisual.border} ${docVisual.softBg} p-5 shadow-[var(--vm-card-shadow)] space-y-4`}
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <button
            type="button"
            onClick={goBack}
            className="shrink-0 w-11 h-11 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] flex items-center justify-center text-[var(--vm-text-secondary)] hover:bg-[var(--vm-subtle)] cursor-pointer"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div
            className={`hidden sm:flex shrink-0 w-12 h-12 rounded-2xl border ${docVisual.border} bg-[var(--vm-surface)] ${docVisual.iconFg} items-center justify-center shadow-xs`}
            aria-hidden="true"
          >
            <DocTypeIcon className="w-6 h-6" strokeWidth={1.85} />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`px-2.5 py-0.5 rounded-lg bg-[var(--vm-surface)] border ${docVisual.border} ${docVisual.iconFg} text-xs font-semibold`}>
                {DOC_TYPE_LABEL[doc.doc_type]}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--vm-text-secondary)] tabular-nums">
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                {formatDocDate(doc.doc_date)}
              </span>
              {(() => {
                const vis = inferDocVisibility(doc);
                const isOwner = Boolean(user?.id && doc.created_by === user.id);
                const label = vis === 'private' ? 'Private' : vis === 'space' ? 'Space' : 'Public';
                const Icon = vis === 'private' ? Lock : vis === 'space' ? Users : Globe;
                const cls =
                  vis === 'private'
                    ? 'bg-[var(--vm-surface)] border-[var(--vm-border)] text-[var(--vm-text-secondary)]'
                    : vis === 'space'
                      ? 'bg-[var(--vm-surface)] border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)]'
                      : 'bg-[var(--vm-surface)] border-[var(--vm-emerald-border)] text-[var(--vm-emerald-fg)]';
                return isOwner ? (
                  <Link
                    to={`/profiles/${user!.id}`}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-xs font-semibold hover:opacity-85 ${cls}`}
                    title="Manage visibility from Your Profile"
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    {label}
                  </Link>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-xs font-semibold ${cls}`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    {label}
                  </span>
                );
              })()}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--vm-text)] leading-tight text-balance">
              {doc.clinic_name || doc.doctor_name || DOC_TYPE_LABEL[doc.doc_type]}
            </h1>
            {member && (
              <p className="text-xs sm:text-sm text-[var(--vm-text-secondary)]">
                For <Link to={`/members/${member.id}`} className="font-semibold hover:underline">{member.full_name}</Link>
                {doc.doctor_name && doc.clinic_name ? ` · ${doc.doctor_name}` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="min-h-11 px-3 sm:px-4 rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
          >
            <Share2 className="w-4 h-4" aria-hidden="true" />
            <span>Share</span>
          </button>
          <button
            type="button"
            disabled={downloading || (doc.files?.length ?? 0) === 0}
            onClick={() => void handleDownloadToDevice()}
            className="min-h-11 px-3 sm:px-3.5 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text)] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            title="Download files directly to your device"
          >
            {downloading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" aria-hidden="true" />
            )}
            <span>Download</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const res = togglePinnedDoc(user?.id, doc.id);
              setHomePinned(res.pinned);
              toast({
                message: res.pinned ? 'Pinned to Home!' : 'Unpinned from Home.',
                tone: 'info',
              });
            }}
            aria-pressed={homePinned}
            className={`min-h-11 px-3 sm:px-3.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              homePinned
                ? 'border-[var(--vm-accent)] bg-[var(--vm-surface)] text-[var(--vm-accent-fg)]'
                : 'border-[var(--vm-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)]'
            }`}
            title="Pin this important report to the top of Home"
          >
            {homePinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
            <span>{homePinned ? 'Pinned' : 'Pin'}</span>
          </button>
          <button
            type="button"
            disabled={pinBusy || (doc.files?.length ?? 0) === 0}
            onClick={() => void handleTogglePin()}
            className={`min-h-11 px-3 sm:px-3.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap ${
              pinned
                ? 'border-[var(--vm-emerald-border)] bg-[var(--vm-surface)] text-[var(--vm-emerald-fg)]'
                : 'border-[var(--vm-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)]'
            }`}
            title="Save a copy on this phone so you can open it without internet"
          >
            {pinBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <WifiOff className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{pinned ? 'Saved Offline' : 'Offline'}</span>
          </button>
          <Link
            to={`/documents/${doc.id}/edit`}
            className="min-h-11 px-3 sm:px-3.5 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Pencil className="w-4 h-4" />
            <span>Edit</span>
          </Link>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleDelete()}
            className="min-h-11 px-3 sm:px-3.5 rounded-xl border border-[var(--vm-rose-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-rose-bg)] text-[var(--vm-rose-fg)] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            <span>Delete</span>
          </button>
        </div>
      </header>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Primary Original Document Viewer */}
      <DocumentViewer files={doc.files ?? []} />

      {/* Structured Lab Values (if extracted from printed report) */}
      {labValues.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Activity className="w-4 h-4 text-teal-700" aria-hidden="true" />
              Test Results
            </h2>
            <span className="text-[11px] text-slate-500">
              Always check the original report above
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                  <th className="py-2 pr-3 font-medium">Test</th>
                  <th className="py-2 pr-3 font-medium">Result</th>
                  <th className="py-2 pr-3 font-medium">Normal Range</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {labValues.map((lv, idx) => {
                  const glossary = getMedicalTermExplanation(lv.test);
                  return (
                    <tr key={`${lv.test}-${idx}`} className="border-b border-slate-100 last:border-0">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900">{lv.test}</div>
                        {glossary && (
                          <div className="text-[11px] text-slate-500 leading-snug mt-0.5">
                            {glossary}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900 tabular-nums align-top">
                        {lv.value}{' '}
                        {lv.unit && <span className="font-normal text-slate-500">{lv.unit}</span>}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-500 tabular-nums align-top">
                        {lv.ref_range || '—'}
                      </td>
                      <td className="py-2.5 align-top">
                        {lv.flag ? (
                          <Badge
                            tone={
                              lv.flag === 'high'
                                ? 'danger'
                                : lv.flag === 'low'
                                  ? 'warning'
                                  : 'success'
                            }
                          >
                            <LabFlagIcon flag={lv.flag} />
                            <span>
                              {lv.flag === 'high' ? 'High' : lv.flag === 'low' ? 'Low' : 'Normal'}
                            </span>
                          </Badge>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Report Details Summary */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <h2 className="text-sm font-semibold text-slate-900">Report Details</h2>
          <span className="text-[11px] text-slate-500">Original file above is always best</span>
        </div>

        {doc.ai_summary && (
          <p className="text-sm text-slate-700 leading-relaxed bg-teal-50 border border-teal-200 rounded-xl p-3">
            {doc.ai_summary}
          </p>
        )}

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="flex items-start gap-2">
            <User className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <dt className="text-xs text-slate-500">Who</dt>
              <dd className="font-medium text-slate-900">
                {member ? (
                  <Link to={`/members/${member.id}`} className="text-teal-700 hover:underline">
                    {member.full_name}
                  </Link>
                ) : (
                  'Unknown'
                )}
                {doc.patient_name_raw && (
                  <span className="text-xs font-normal text-slate-500">
                    {' '}
                    (on paper: {doc.patient_name_raw})
                  </span>
                )}
              </dd>
            </div>
          </div>

          {doc.doctor_name && (
            <div className="flex items-start gap-2">
              <Stethoscope className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <dt className="text-xs text-slate-500">Doctor</dt>
                <dd className="font-medium text-slate-900">{doc.doctor_name}</dd>
              </div>
            </div>
          )}

          {(doc.clinic_name || doc.location) && (
            <div className="flex items-start gap-2">
              <MapPin className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <dt className="text-xs text-slate-500">Clinic / Location</dt>
                <dd className="font-medium text-slate-900">
                  {[doc.clinic_name, doc.location].filter(Boolean).join(', ')}
                </dd>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <dt className="text-xs text-slate-500">Writing Quality</dt>
              <dd className="font-medium text-slate-900">{readabilityInfo?.label ?? doc.readability}</dd>
            </div>
          </div>
        </dl>

        {doc.follow_up_date && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs">
            <span className="font-semibold text-amber-900 tabular-nums">
              Next Visit: {formatDocDate(doc.follow_up_date)}
            </span>
            <button
              type="button"
              onClick={() =>
                downloadFollowUpIcs({
                  title: `${member?.full_name ?? 'Family'} — ${doc.doctor_name || doc.clinic_name || 'Medical Follow-up'}`,
                  date: doc.follow_up_date!,
                  description: doc.ai_summary || doc.note || 'VaultMed follow-up reminder',
                  location: [doc.clinic_name, doc.location].filter(Boolean).join(', '),
                })
              }
              className="min-h-10 px-3 rounded-lg bg-white border border-amber-200 text-amber-900 font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-amber-100"
            >
              <CalendarPlus className="w-3.5 h-3.5" /> Add Reminder
            </button>
          </div>
        )}

        {doc.note && (
          <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 text-sm text-slate-700">
            <div className="text-[11px] font-medium text-slate-500 mb-0.5">Note</div>
            {doc.note}
          </div>
        )}

        {doc.condition_tags.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Conditions</div>
            <div className="flex flex-wrap gap-1.5">
              {doc.condition_tags.map((c) => (
                <span
                  key={c}
                  className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-800 text-xs font-medium"
                >
                  {c}
                </span>
              ))}
            </div>
          </div>
        )}

        {doc.test_tags.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Tests</div>
            <div className="flex flex-wrap gap-1.5">
              {doc.test_tags.map((t) => (
                <span
                  key={t}
                  className="px-2.5 py-1 rounded-full bg-sky-50 border border-sky-200 text-sky-900 text-xs font-medium"
                >
                  {t}
                </span>
              ))}
            </div>
          </div>
        )}

        {doc.medicine_tags.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-500">
              Medicines listed (names only — verify dosage on original)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {doc.medicine_tags.map((m, idx) => (
                <span
                  key={`${m.name}-${idx}`}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium ${
                    m.source === 'handwritten'
                      ? 'border border-dashed border-amber-500 bg-amber-50 text-amber-900'
                      : 'border border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  <Pill className="w-3.5 h-3.5" aria-hidden="true" />
                  {m.name}
                  <span className="text-[10px] opacity-65">
                    ({m.source === 'handwritten' ? 'handwritten' : 'printed'})
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      <ShareModal
        open={shareOpen}
        docs={[doc]}
        memberNameById={new Map(members.map((m) => [m.id, m.full_name]))}
        onClose={() => setShareOpen(false)}
      />
    </div>
  );
}
