import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Globe,
  Layers,
  Loader2,
  Lock,
  Mic,
  MicOff,
  RotateCcw,
  Save,
  Share2,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { FileDropCapture } from '../components/FileDropCapture';
import { MemberChipPicker } from '../components/MemberChipPicker';
import { MedicineTagInput, StringTagInput } from '../components/TagInput';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { enqueueOfflineUpload, isNetworkUploadFailure } from '../lib/offlineUploadQueue';
import {
  extractDocumentMetadata,
  getAiSettings,
  isAiExtractorConfigured,
} from '../lib/aiExtractor';
import { AI_SETTINGS_CHANGE_EVENT } from '../lib/aiSettings';
import {
  COMMON_TEST_TAGS,
  DEFAULT_CONDITION_CHIPS,
  DOC_TYPES,
  DOC_TYPE_SHORT,
  MAX_FILE_SIZE_BYTES,
  READABILITY_OPTIONS,
} from '../lib/constants';
import { compressImageIfNeeded, rotateImageFile90 } from '../lib/imageCompress';
import { matchMemberFromName } from '../lib/memberMatch';
import { formatDocDate } from '../lib/search';
import {
  fetchMyUploadModeState,
  inferDocVisibility,
  type MyUploadModeState,
} from '../lib/spaces';
import { consumeSharedPayload } from '../lib/shareTarget';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { useAppBack } from '../lib/useAppBack';
import {
  computeFileSha256,
  generateUuid,
  getSignedFileUrl,
  inferCanonicalMimeType,
  removeStorageFiles,
  uploadStagedFiles,
} from '../lib/storage';
import { supabase } from '../lib/supabase';
import type {
  DocFile,
  DocType,
  DocumentRecord,
  DocVisibility,
  LabValue,
  MedicineTag,
  Member,
  Readability,
  StagedUploadFile,
} from '../lib/types';
import { documentFormSchema } from '../lib/validation';
import { isVoiceNoteSupported, startVoiceNote } from '../lib/voiceNote';

function makeLocalId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

interface BatchDraft {
  id: string;
  file: StagedUploadFile;
  hash: string | null;
  memberId: string | null;
  docType: DocType;
  docDate: string;
  patientNameRaw: string;
  doctorName: string;
  clinicName: string;
  location: string;
  conditionTags: string[];
  testTags: string[];
  medicineTags: MedicineTag[];
  readability: Readability;
  labValues: LabValue[];
  followUpDate: string;
  aiSummary: string;
  status: 'pending' | 'extracting' | 'ready' | 'saving' | 'saved' | 'error';
  error?: string;
}

function isMissingColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code ?? '');
  const msg = String(rec.message ?? '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('lab_values') ||
    msg.includes('follow_up_date') ||
    msg.includes('ai_summary') ||
    msg.includes('file_hashes') ||
    msg.includes('space_id') ||
    msg.includes('shared_with_emails') ||
    msg.includes('visibility')
  );
}

async function saveDocumentWithFallback(
  docId: string,
  isEdit: boolean,
  basePayload: Record<string, unknown>,
  enrichmentPayload: Record<string, unknown>,
): Promise<void> {
  const fullPayload = { ...basePayload, ...enrichmentPayload };
  const attempt = isEdit
    ? await supabase.from('documents').update(fullPayload).eq('id', docId)
    : await supabase.from('documents').insert({ id: docId, ...fullPayload });

  if (!attempt.error) return;

  if (isMissingColumnError(attempt.error)) {
    // Gracefully save Phase 1 columns before migration 0003 is run
    const retry = isEdit
      ? await supabase.from('documents').update(basePayload).eq('id', docId)
      : await supabase.from('documents').insert({ id: docId, ...basePayload });
    if (retry.error) throw retry.error;
    return;
  }

  throw attempt.error;
}

const UPLOAD_DRAFT_KEY = 'vaultmed_upload_draft_v1';

interface SavedUploadDraft {
  memberId: string | null;
  docType: DocType;
  docDate: string;
  patientNameRaw: string;
  doctorName: string;
  clinicName: string;
  location: string;
  conditionTags: string[];
  testTags: string[];
  note: string;
  followUpDate: string;
  savedAt: string;
}

function readUploadDraft(): SavedUploadDraft | null {
  try {
    const raw = localStorage.getItem(UPLOAD_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedUploadDraft;
    if (!parsed || typeof parsed !== 'object') return null;
    const hasContent = Boolean(
      parsed.docDate ||
        parsed.doctorName ||
        parsed.clinicName ||
        parsed.note ||
        parsed.patientNameRaw ||
        parsed.location ||
        parsed.followUpDate ||
        parsed.conditionTags?.length ||
        parsed.testTags?.length,
    );
    return hasContent ? parsed : null;
  } catch {
    return null;
  }
}

function clearUploadDraft(): void {
  try {
    localStorage.removeItem(UPLOAD_DRAFT_KEY);
  } catch {
    // ignore
  }
}

export function UploadPage() {
  const { id: editDocId } = useParams<{ id: string }>();
  const isEdit = Boolean(editDocId);
  const navigate = useNavigate();
  const goBack = useAppBack(isEdit && editDocId ? `/documents/${editDocId}` : '/');
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const { user, canCreateSpace } = useAuth();
  const {
    members: cachedMembers,
    recentDocs,
    spaces,
    spacesSupported,
    isOffline,
    upsertMemberLocal,
    invalidateDocuments,
  } = useVaultCache();

  const defaultSpaceId = spaces.find((s) => s.is_default)?.id ?? null;

  // 3-Mode Privacy & Space state (Public / Space / Private)
  const [uploadVisibility, setUploadVisibility] = useState<DocVisibility>('public');
  const [mySpaceState, setMySpaceState] = useState<MyUploadModeState | null>(null);
  const visibilityTouchedRef = useRef(false);

  useEffect(() => {
    if (!user?.id || !spacesSupported) return;
    let cancelled = false;
    void fetchMyUploadModeState(user.id).then((state) => {
      if (cancelled) return;
      setMySpaceState(state);
      if (!isEdit && !visibilityTouchedRef.current) {
        setUploadVisibility(state.mode);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, spacesSupported, isEdit]);

  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [members, setMembers] = useState<Member[]>(cachedMembers);
  const [loadingInit, setLoadingInit] = useState(isEdit);
  const [shareBanner, setShareBanner] = useState<string | null>(null);

  const [memberId, setMemberId] = useState<string | null>(null);
  const [docType, setDocType] = useState<DocType>('lab');
  const [docDate, setDocDate] = useState('');
  const [patientNameRaw, setPatientNameRaw] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [clinicName, setClinicName] = useState('');
  const [location, setLocation] = useState('');
  const [conditionTags, setConditionTags] = useState<string[]>([]);
  const [testTags, setTestTags] = useState<string[]>([]);
  const [medicineTags, setMedicineTags] = useState<MedicineTag[]>([]);
  const [readability, setReadability] = useState<Readability>('full');
  const [note, setNote] = useState('');
  const [labValues, setLabValues] = useState<LabValue[]>([]);
  const [followUpDate, setFollowUpDate] = useState('');
  const [aiSummary, setAiSummary] = useState('');
  const [fileHashes, setFileHashes] = useState<string[]>([]);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  const [files, setFiles] = useState<StagedUploadFile[]>([]);
  const [removedExistingPaths, setRemovedExistingPaths] = useState<string[]>([]);
  const [processingFiles, setProcessingFiles] = useState(false);
  const [saving, setSaving] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quickName, setQuickName] = useState('');
  const [creatingMember, setCreatingMember] = useState(false);

  // Batch Import queue
  const [batchDrafts, setBatchDrafts] = useState<BatchDraft[]>([]);
  const [batchPreparing, setBatchPreparing] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [batchSaveProgress, setBatchSaveProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [batchSaving, setBatchSaving] = useState(false);
  const batchPickerRef = useRef<HTMLInputElement>(null);

  const [aiReady, setAiReady] = useState<boolean>(() => isAiExtractorConfigured(getAiSettings()));
  const [showCustomize, setShowCustomize] = useState(!aiReady || isEdit);

  useEffect(() => {
    const sync = () => setAiReady(isAiExtractorConfigured(getAiSettings()));
    window.addEventListener(AI_SETTINGS_CHANGE_EVENT, sync);
    return () => window.removeEventListener(AI_SETTINGS_CHANGE_EVENT, sync);
  }, []);

  const [listening, setListening] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<SavedUploadDraft | null>(() =>
    isEdit ? null : readUploadDraft(),
  );
  const stopVoiceRef = useRef<(() => void) | null>(null);
  const blobUrlsRef = useRef<string[]>([]);
  const errorRef = useRef<HTMLDivElement>(null);

  // Auto-save metadata draft on new single-visit uploads so accidental back-swipe never loses work
  useEffect(() => {
    if (isEdit || mode !== 'single' || pendingDraft) return;
    const hasContent = Boolean(
      docDate ||
        doctorName ||
        clinicName ||
        note ||
        patientNameRaw ||
        location ||
        followUpDate ||
        conditionTags.length ||
        testTags.length,
    );
    if (!hasContent) return;
    const timer = window.setTimeout(() => {
      try {
        const draft: SavedUploadDraft = {
          memberId,
          docType,
          docDate,
          patientNameRaw,
          doctorName,
          clinicName,
          location,
          conditionTags,
          testTags,
          note,
          followUpDate,
          savedAt: new Date().toISOString(),
        };
        localStorage.setItem(UPLOAD_DRAFT_KEY, JSON.stringify(draft));
      } catch {
        // ignore storage quota errors
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    isEdit,
    mode,
    pendingDraft,
    memberId,
    docType,
    docDate,
    patientNameRaw,
    doctorName,
    clinicName,
    location,
    conditionTags,
    testTags,
    note,
    followUpDate,
  ]);

  useEffect(() => {
    setMembers(cachedMembers);
    if (isEdit || memberId) return;
    const requestedMember = searchParams.get('member');
    if (requestedMember && cachedMembers.some((m) => m.id === requestedMember)) {
      setMemberId(requestedMember);
    } else if (cachedMembers.length === 1) {
      setMemberId(cachedMembers[0]!.id);
    }
  }, [cachedMembers, isEdit, memberId, searchParams]);

  const showSubmitError = (msg: string) => {
    setError(msg);
    requestAnimationFrame(() => {
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  useEffect(() => {
    return () => {
      stopVoiceRef.current?.();
      for (const url of blobUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  const checkDuplicateHashes = (hashes: string[]) => {
    if (hashes.length === 0 || isEdit) return;
    const match = recentDocs.find((doc) =>
      (doc.file_hashes ?? []).some((h) => hashes.includes(h)),
    );
    if (match) {
      setDuplicateWarning(
        `Possible duplicate: a similar file was already saved for ${match.member_name} (${formatDocDate(match.doc_date)}).`,
      );
    }
  };

  const prepareStagedFile = async (rawFile: File): Promise<StagedUploadFile | null> => {
    if (rawFile.size > MAX_FILE_SIZE_BYTES) {
      setError(`Skipped "${rawFile.name}" — exceeds 15 MB limit.`);
      return null;
    }
    const detectedMime = inferCanonicalMimeType(rawFile);
    const isImage = detectedMime.startsWith('image/');
    const compressed = isImage
      ? await compressImageIfNeeded(rawFile)
      : { file: rawFile, width: 0, height: 0, compressed: false };

    let previewUrl = '';
    if (isImage) {
      previewUrl = URL.createObjectURL(compressed.file);
      blobUrlsRef.current.push(previewUrl);
    }

    return {
      id: makeLocalId(),
      file: compressed.file,
      originalFileName: rawFile.name,
      originalSizeBytes: rawFile.size,
      mimeType: inferCanonicalMimeType(compressed.file, detectedMime),
      previewUrl,
      isImage,
      width: compressed.width || undefined,
      height: compressed.height || undefined,
      compressed: compressed.compressed,
    };
  };

  const runAiExtraction = async (targetFiles: File[]) => {
    if (targetFiles.length === 0) return;
    setError(null);
    setAiNotice(null);
    setExtracting(true);
    try {
      const extracted = await extractDocumentMetadata(targetFiles);
      if (extracted.doc_type) setDocType(extracted.doc_type);
      if (extracted.doc_date) setDocDate(extracted.doc_date);
      if (extracted.patient_name_raw && !patientNameRaw) {
        setPatientNameRaw(extracted.patient_name_raw);
      }
      if (extracted.patient_name_raw && !memberId && members.length > 0) {
        const matched = matchMemberFromName(extracted.patient_name_raw, members);
        if (matched) setMemberId(matched.id);
      }
      if (extracted.doctor_name && !doctorName) setDoctorName(extracted.doctor_name);
      if (extracted.clinic_name && !clinicName) setClinicName(extracted.clinic_name);
      if (extracted.location && !location) setLocation(extracted.location);
      if (extracted.condition_tags?.length) {
        setConditionTags((prev) => Array.from(new Set([...prev, ...extracted.condition_tags!])));
      }
      if (extracted.test_tags?.length) {
        setTestTags((prev) => Array.from(new Set([...prev, ...extracted.test_tags!])));
      }
      if (extracted.medicine_tags?.length) {
        setMedicineTags((prev) => {
          const seen = new Set(prev.map((m) => `${m.name.toLowerCase()}::${m.source}`));
          const additions = extracted.medicine_tags!.filter(
            (m) => !seen.has(`${m.name.toLowerCase()}::${m.source}`),
          );
          return [...prev, ...additions];
        });
      }
      if (extracted.readability) setReadability(extracted.readability);
      if (extracted.lab_values?.length) setLabValues(extracted.lab_values);
      if (extracted.follow_up_date) setFollowUpDate(extracted.follow_up_date);
      if (extracted.ai_summary) setAiSummary(extracted.ai_summary);

      setAiNotice('Filled in automatically — check the summary below and tap × on anything wrong.');
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not read the report automatically. You can fill it in yourself.'));
    } finally {
      setExtracting(false);
    }
  };

  const stageIncomingFiles = async (incoming: FileList | File[]) => {
    setError(null);
    setProcessingFiles(true);
    const list = Array.from(incoming);
    const added: StagedUploadFile[] = [];
    const newHashes: string[] = [];

    try {
      for (const rawFile of list) {
        const staged = await prepareStagedFile(rawFile);
        if (!staged) continue;
        added.push(staged);
        const h = await computeFileSha256(rawFile);
        if (h) newHashes.push(h);
      }

      if (added.length > 0) {
        setFiles((prev) => [...prev, ...added]);
        if (newHashes.length > 0) {
          setFileHashes((prev) => Array.from(new Set([...prev, ...newHashes])));
          checkDuplicateHashes(newHashes);
        }
        if (aiReady && !isEdit && !extracting) {
          void runAiExtraction(added.map((a) => a.file));
        }
      }
    } finally {
      setProcessingFiles(false);
    }
  };

  const runBatchAiForDrafts = async (targets: BatchDraft[]) => {
    if (targets.length === 0) return;

    // Throttled AI extraction (concurrency = 2 to respect free-tier RPM)
    let cursor = 0;
    const worker = async () => {
      while (cursor < targets.length) {
        const current = targets[cursor++]!;
        setBatchDrafts((prev) =>
          prev.map((d) =>
            d.id === current.id ? { ...d, status: 'extracting', error: undefined } : d,
          ),
        );
        try {
          const ex = await extractDocumentMetadata([current.file.file]);
          const matchedMember = ex.patient_name_raw
            ? matchMemberFromName(ex.patient_name_raw, members)
            : null;
          setBatchDrafts((prev) =>
            prev.map((d) =>
              d.id === current.id
                ? {
                    ...d,
                    memberId: matchedMember?.id ?? d.memberId,
                    docType: ex.doc_type ?? d.docType,
                    docDate: ex.doc_date ?? d.docDate,
                    patientNameRaw: ex.patient_name_raw ?? '',
                    doctorName: ex.doctor_name ?? '',
                    clinicName: ex.clinic_name ?? '',
                    location: ex.location ?? '',
                    conditionTags: ex.condition_tags ?? [],
                    testTags: ex.test_tags ?? [],
                    medicineTags: ex.medicine_tags ?? [],
                    readability: ex.readability ?? 'full',
                    labValues: ex.lab_values ?? [],
                    followUpDate: ex.follow_up_date ?? '',
                    aiSummary: ex.ai_summary ?? '',
                    status: 'ready',
                    error: undefined,
                  }
                : d,
            ),
          );
        } catch (err) {
          setBatchDrafts((prev) =>
            prev.map((d) =>
              d.id === current.id
                ? {
                    ...d,
                    status: 'ready',
                    error: toFriendlyErrorMessage(
                      err,
                      'Could not auto-fill this report. Tap Retry AI or fill it in yourself.',
                    ),
                  }
                : d,
            ),
          );
        }
      }
    };

    await Promise.all([worker(), worker()]);
  };

  const stageBatchFiles = async (incoming: FileList | File[]) => {
    setError(null);
    const list = Array.from(incoming).slice(0, 15);
    if (list.length === 0) return;

    const drafts: BatchDraft[] = [];
    setBatchPreparing({ current: 1, total: list.length, fileName: list[0]!.name });

    try {
      for (let i = 0; i < list.length; i++) {
        const rawFile = list[i]!;
        setBatchPreparing({ current: i + 1, total: list.length, fileName: rawFile.name });
        const staged = await prepareStagedFile(rawFile);
        if (!staged) continue;
        const hash = await computeFileSha256(rawFile);
        const draft: BatchDraft = {
          id: staged.id,
          file: staged,
          hash,
          memberId: members.length === 1 ? members[0]!.id : null,
          docType: 'lab',
          docDate: '',
          patientNameRaw: '',
          doctorName: '',
          clinicName: '',
          location: '',
          conditionTags: [],
          testTags: [],
          medicineTags: [],
          readability: 'full',
          labValues: [],
          followUpDate: '',
          aiSummary: '',
          status: aiReady ? 'pending' : 'ready',
        };
        drafts.push(draft);
        // Append each card immediately as it finishes compressing so screen never feels frozen
        setBatchDrafts((prev) => [...prev, draft]);
      }
    } finally {
      setBatchPreparing(null);
    }

    if (drafts.length === 0 || !aiReady) return;
    await runBatchAiForDrafts(drafts);
  };

  // Clipboard paste (Ctrl+V / Cmd+V) for quick WhatsApp Web screenshot uploads
  const pasteHandlerRef = useRef<(e: ClipboardEvent) => void>(() => {});
  pasteHandlerRef.current = (e: ClipboardEvent) => {
    const items = e.clipboardData?.files;
    if (!items || items.length === 0) return;
    const accepted = Array.from(items).filter(
      (f) => f.type.startsWith('image/') || f.type === 'application/pdf',
    );
    if (accepted.length === 0) return;
    e.preventDefault();
    if (mode === 'batch') {
      void stageBatchFiles(accepted);
    } else {
      void stageIncomingFiles(accepted);
    }
    toast({
      message: `Pasted ${accepted.length} ${accepted.length === 1 ? 'file' : 'files'} from clipboard.`,
      tone: 'info',
    });
  };

  useEffect(() => {
    if (isEdit) return;
    const listener = (e: ClipboardEvent) => pasteHandlerRef.current(e);
    window.addEventListener('paste', listener);
    return () => window.removeEventListener('paste', listener);
  }, [isEdit]);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      if (!editDocId) {
        if (searchParams.get('from') === 'share') {
          const payload = await consumeSharedPayload();
          setSearchParams({}, { replace: true });
          if (payload && payload.files.length > 0) {
            setShareBanner(
              `Imported ${payload.files.length} shared ${payload.files.length === 1 ? 'file' : 'files'} from your device.`,
            );
            if (payload.text) setNote(payload.text.slice(0, 300));
            await stageIncomingFiles(payload.files);
          }
        }
        if (!cancelled) setLoadingInit(false);
        return;
      }

      setLoadingInit(true);
      const { data: docData, error: docError } = await supabase
        .from('documents')
        .select('*')
        .eq('id', editDocId)
        .single();

      if (cancelled) return;
      if (docError || !docData) {
        setError(toFriendlyErrorMessage(docError, 'Report not found'));
        setLoadingInit(false);
        return;
      }

      const doc = docData as DocumentRecord;
      setMemberId(doc.member_id);
      setDocType(doc.doc_type);
      setDocDate(doc.doc_date ?? '');
      setPatientNameRaw(doc.patient_name_raw ?? '');
      setDoctorName(doc.doctor_name ?? '');
      setClinicName(doc.clinic_name ?? '');
      setLocation(doc.location ?? '');
      setConditionTags(doc.condition_tags ?? []);
      setTestTags(doc.test_tags ?? []);
      setMedicineTags(doc.medicine_tags ?? []);
      setReadability(doc.readability);
      setNote(doc.note ?? '');
      setLabValues(doc.lab_values ?? []);
      setFollowUpDate(doc.follow_up_date ?? '');
      setAiSummary(doc.ai_summary ?? '');
      setFileHashes(doc.file_hashes ?? []);
      setUploadVisibility(inferDocVisibility(doc));
      visibilityTouchedRef.current = true;

      const existingItems: StagedUploadFile[] = [];
      for (const f of (doc.files ?? []) as DocFile[]) {
        let previewUrl = '';
        const isImage = f.mime_type.startsWith('image/');
        if (isImage) {
          try {
            previewUrl = await getSignedFileUrl(f.path);
          } catch {
            previewUrl = '';
          }
        }
        existingItems.push({
          id: `existing-${f.path}`,
          file: new File([], f.original_name, { type: f.mime_type }),
          originalFileName: f.original_name,
          originalSizeBytes: f.size_bytes,
          mimeType: f.mime_type,
          previewUrl,
          isImage,
          width: f.width,
          height: f.height,
          compressed: false,
          existingDocFile: f,
        });
      }
      if (!cancelled) {
        setFiles(existingItems);
        setLoadingInit(false);
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, [editDocId]);

  const handleRemoveFile = (id: string) => {
    setFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.existingDocFile) {
        setRemovedExistingPaths((old) => [...old, target.existingDocFile!.path]);
      } else if (target?.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((f) => f.id !== id);
    });
  };

  const handleMoveFile = (index: number, direction: -1 | 1) => {
    setFiles((prev) => {
      const next = [...prev];
      const targetIdx = index + direction;
      if (targetIdx < 0 || targetIdx >= next.length) return prev;
      const temp = next[index]!;
      next[index] = next[targetIdx]!;
      next[targetIdx] = temp;
      return next;
    });
  };

  const handleRotateFile = async (id: string) => {
    const target = files.find((f) => f.id === id);
    if (!target || !target.isImage || target.existingDocFile) return;
    setProcessingFiles(true);
    try {
      const rotated = await rotateImageFile90(target.file);
      const nextUrl = URL.createObjectURL(rotated.file);
      blobUrlsRef.current.push(nextUrl);
      if (target.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      setFiles((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                file: rotated.file,
                mimeType: rotated.file.type,
                previewUrl: nextUrl,
                width: rotated.width,
                height: rotated.height,
                compressed: true,
              }
            : item,
        ),
      );
    } finally {
      setProcessingFiles(false);
    }
  };

  const handleQuickCreateMember = async () => {
    const clean = quickName.trim();
    if (!clean) {
      showSubmitError('Enter a name to create a family profile.');
      return;
    }
    setError(null);
    setCreatingMember(true);
    try {
      const { data, error: insertError } = await supabase
        .from('members')
        .insert({ full_name: clean, aliases: [], conditions: [] })
        .select('*')
        .single();
      if (insertError) throw insertError;
      if (data) {
        const created = data as Member;
        upsertMemberLocal(created);
        setMembers((prev) => [...prev, created]);
        setMemberId(created.id);
        setQuickName('');
        toast({ message: `Created profile for ${created.full_name}`, tone: 'success' });
      }
    } catch (err) {
      showSubmitError(toFriendlyErrorMessage(err, 'Could not add this person.'));
    } finally {
      setCreatingMember(false);
    }
  };

  const toggleVoice = () => {
    if (listening) {
      stopVoiceRef.current?.();
      setListening(false);
      return;
    }
    setError(null);
    const stop = startVoiceNote(
      (transcript) => {
        setNote((prev) => (prev ? `${prev} ${transcript}` : transcript).slice(0, 400));
      },
      (message) => setError(message),
      () => setListening(false),
    );
    if (stop) {
      stopVoiceRef.current = stop;
      setListening(true);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (files.length === 0) {
      showSubmitError('Attach at least one PDF or photo of the original document.');
      return;
    }
    if (members.length === 0) {
      showSubmitError('Create a family profile in Section 2 first before saving.');
      return;
    }
    if (!memberId) {
      showSubmitError('Please select a family member.');
      return;
    }

    const parsed = documentFormSchema.safeParse({
      member_id: memberId,
      doc_type: docType,
      doc_date: docDate || null,
      patient_name_raw: patientNameRaw.trim() || null,
      doctor_name: doctorName.trim() || null,
      clinic_name: clinicName.trim() || null,
      location: location.trim() || null,
      condition_tags: conditionTags,
      test_tags: testTags,
      medicine_tags: medicineTags,
      readability,
      note: note.trim() || null,
      lab_values: labValues,
      follow_up_date: followUpDate || null,
      ai_summary: aiSummary.trim() || null,
    });

    if (!parsed.success) {
      showSubmitError(parsed.error.issues[0]?.message ?? 'Please check the form fields.');
      return;
    }

    setSaving(true);
    let uploadedPaths: string[] = [];

    const queueForOfflineSync = async () => {
      if (!user?.id) {
        throw new Error('Sign in first to save reports offline.');
      }
      setUploadProgress('Saving encrypted on this device…');
      await enqueueOfflineUpload(
        user.id,
        {
          member_id: parsed.data.member_id,
          doc_type: parsed.data.doc_type,
          doc_date: parsed.data.doc_date ?? null,
          patient_name_raw: parsed.data.patient_name_raw ?? null,
          doctor_name: parsed.data.doctor_name ?? null,
          clinic_name: parsed.data.clinic_name ?? null,
          location: parsed.data.location ?? null,
          condition_tags: parsed.data.condition_tags,
          test_tags: parsed.data.test_tags,
          medicine_tags: parsed.data.medicine_tags,
          readability: parsed.data.readability,
          note: parsed.data.note ?? null,
          lab_values: parsed.data.lab_values ?? [],
          follow_up_date: parsed.data.follow_up_date ?? null,
          ai_summary: parsed.data.ai_summary ?? null,
          file_hashes: fileHashes,
          ...(spacesSupported
            ? {
                visibility: uploadVisibility,
                ...(uploadVisibility === 'space' && mySpaceState?.personalSpaceId
                  ? { space_id: mySpaceState.personalSpaceId }
                  : uploadVisibility === 'public' && defaultSpaceId
                    ? { space_id: defaultSpaceId }
                    : {}),
                shared_with_emails: uploadVisibility === 'private' ? [] : null,
              }
            : {}),
        },
        files,
      );
      clearUploadDraft();
      toast({
        message: 'No internet — saved encrypted on this device! Will upload automatically when online.',
        tone: 'info',
        durationMs: 5000,
      });
      navigate('/', { replace: true });
    };

    try {
      // Offline-first: never fail a new report photo taken in a hospital basement
      if (!isEdit && isOffline && user?.id) {
        await queueForOfflineSync();
        return;
      }

      const docId = editDocId || generateUuid();
      setUploadProgress(`Uploading ${files.length} ${files.length === 1 ? 'file' : 'files'}…`);
      const { docFiles, newlyUploadedPaths } = await uploadStagedFiles(
        parsed.data.member_id,
        docId,
        files,
        (completed, total) => setUploadProgress(`Uploading file ${completed} of ${total}…`),
      );
      uploadedPaths = newlyUploadedPaths;

      setUploadProgress('Saving record…');
      const basePayload = {
        member_id: parsed.data.member_id,
        doc_type: parsed.data.doc_type,
        doc_date: parsed.data.doc_date ?? null,
        patient_name_raw: parsed.data.patient_name_raw ?? null,
        doctor_name: parsed.data.doctor_name ?? null,
        clinic_name: parsed.data.clinic_name ?? null,
        location: parsed.data.location ?? null,
        condition_tags: parsed.data.condition_tags,
        test_tags: parsed.data.test_tags,
        medicine_tags: parsed.data.medicine_tags,
        readability: parsed.data.readability,
        note: parsed.data.note ?? null,
        files: docFiles,
      };
      const enrichmentPayload = {
        lab_values: parsed.data.lab_values ?? [],
        follow_up_date: parsed.data.follow_up_date ?? null,
        ai_summary: parsed.data.ai_summary ?? null,
        file_hashes: fileHashes,
        ...(spacesSupported
          ? {
              visibility: uploadVisibility,
              ...(uploadVisibility === 'space' && mySpaceState?.personalSpaceId
                ? { space_id: mySpaceState.personalSpaceId }
                : uploadVisibility === 'public' && defaultSpaceId
                  ? { space_id: defaultSpaceId }
                  : {}),
              shared_with_emails: uploadVisibility === 'private' ? [] : null,
            }
          : {}),
      };

      try {
        await saveDocumentWithFallback(docId, isEdit, basePayload, enrichmentPayload);
      } catch (dbErr) {
        await removeStorageFiles(uploadedPaths);
        throw dbErr;
      }

      if (isEdit && removedExistingPaths.length > 0) {
        await removeStorageFiles(removedExistingPaths);
      }

      clearUploadDraft();
      invalidateDocuments();
      toast({ message: isEdit ? 'Changes saved.' : 'Saved to VaultMed!', tone: 'success' });
      navigate(`/documents/${docId}`, { replace: true });
    } catch (err) {
      if (!isEdit && isNetworkUploadFailure(err) && user?.id) {
        try {
          await queueForOfflineSync();
          return;
        } catch (queueErr) {
          console.error('Offline queue failed:', queueErr);
        }
      }
      console.error('Upload save failed:', err);
      showSubmitError(toFriendlyErrorMessage(err, 'Could not save this report.'));
      setSaving(false);
      setUploadProgress(null);
    }
  };

  const handleSaveBatch = async () => {
    const unsaved = batchDrafts.filter((d) => d.status !== 'saved');
    if (unsaved.length === 0) return;

    const missingMember = unsaved.find((d) => !d.memberId);
    if (missingMember) {
      showSubmitError('Select a family member for every file in the batch before saving.');
      return;
    }

    setError(null);
    setBatchSaving(true);
    setBatchSaveProgress({ current: 1, total: unsaved.length, fileName: unsaved[0]!.file.originalFileName });
    let savedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < unsaved.length; i++) {
      const draft = unsaved[i]!;
      setBatchSaveProgress({
        current: i + 1,
        total: unsaved.length,
        fileName: draft.file.originalFileName,
      });
      setBatchDrafts((prev) =>
        prev.map((d) => (d.id === draft.id ? { ...d, status: 'saving', error: undefined } : d)),
      );
      try {
        const docId = generateUuid();
        const { docFiles, newlyUploadedPaths } = await uploadStagedFiles(
          draft.memberId!,
          docId,
          [draft.file],
        );
        const basePayload = {
          member_id: draft.memberId!,
          doc_type: draft.docType,
          doc_date: draft.docDate || null,
          patient_name_raw: draft.patientNameRaw || null,
          doctor_name: draft.doctorName || null,
          clinic_name: draft.clinicName || null,
          location: draft.location || null,
          condition_tags: draft.conditionTags,
          test_tags: draft.testTags,
          medicine_tags: draft.medicineTags,
          readability: draft.readability,
          note: null,
          files: docFiles,
        };
        const enrichmentPayload = {
          lab_values: draft.labValues,
          follow_up_date: draft.followUpDate || null,
          ai_summary: draft.aiSummary || null,
          file_hashes: draft.hash ? [draft.hash] : [],
          ...(spacesSupported
            ? {
                visibility: uploadVisibility,
                ...(uploadVisibility === 'space' && mySpaceState?.personalSpaceId
                  ? { space_id: mySpaceState.personalSpaceId }
                  : uploadVisibility === 'public' && defaultSpaceId
                    ? { space_id: defaultSpaceId }
                    : {}),
                shared_with_emails: uploadVisibility === 'private' ? [] : null,
              }
            : {}),
        };
        try {
          await saveDocumentWithFallback(docId, false, basePayload, enrichmentPayload);
        } catch (dbErr) {
          await removeStorageFiles(newlyUploadedPaths);
          throw dbErr;
        }
        savedCount += 1;
        setBatchDrafts((prev) =>
          prev.map((d) => (d.id === draft.id ? { ...d, status: 'saved' } : d)),
        );
      } catch (err) {
        failedCount += 1;
        setBatchDrafts((prev) =>
          prev.map((d) =>
            d.id === draft.id
              ? { ...d, status: 'error', error: toFriendlyErrorMessage(err, 'Could not save this file.') }
              : d,
          ),
        );
      }
    }

    setBatchSaving(false);
    setBatchSaveProgress(null);
    invalidateDocuments();
    if (savedCount > 0) {
      toast({
        message: `Saved ${savedCount} ${savedCount === 1 ? 'record' : 'records'} to VaultMed!`,
        tone: 'success',
      });
    }
    if (savedCount === unsaved.length && failedCount === 0) {
      navigate('/');
    }
  };

  if (loadingInit) {
    return (
      <div className="py-12 flex justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
      </div>
    );
  }

  const hasExtractedSummary = Boolean(
    aiSummary ||
      docDate ||
      doctorName ||
      clinicName ||
      conditionTags.length > 0 ||
      testTags.length > 0 ||
      medicineTags.length > 0 ||
      labValues.length > 0 ||
      followUpDate,
  );

  return (
    <div className="space-y-5 pb-20 md:pb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={goBack}
            className="w-10 h-10 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              {isEdit ? 'Edit Report' : 'Add a Report'}
            </h1>
            <p className="text-xs text-slate-500">
              {aiReady
                ? 'Take a photo or choose a PDF — we fill in the details for you.'
                : 'Take a photo or choose a PDF to keep it safe.'}
            </p>
          </div>
        </div>

        {!isEdit && (
          <div className="flex flex-col items-start sm:items-end gap-1.5">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setMode('single')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  mode === 'single' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                One Report
              </button>
              <button
                type="button"
                onClick={() => setMode('batch')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  mode === 'batch' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Layers className="w-3.5 h-3.5" aria-hidden="true" /> Many Files
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              {mode === 'single'
                ? 'Save pages from one doctor visit together (e.g. a 3-page prescription).'
                : 'Save each file as its own separate report (e.g. 5 different test PDFs).'}
            </p>
          </div>
        )}
      </div>

      {shareBanner && (
        <div className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900 font-medium">
          <Share2 className="w-4 h-4 shrink-0 text-teal-700" aria-hidden="true" />
          <span>{shareBanner}</span>
        </div>
      )}

      {!isEdit && mode === 'single' && pendingDraft && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 flex flex-wrap items-center justify-between gap-2.5 text-xs text-amber-900">
          <span>
            You have an unsaved draft from earlier
            {pendingDraft.clinicName || pendingDraft.doctorName
              ? ` (${pendingDraft.clinicName || pendingDraft.doctorName})`
              : ''}
            .
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (pendingDraft.memberId) setMemberId(pendingDraft.memberId);
                setDocType(pendingDraft.docType);
                setDocDate(pendingDraft.docDate);
                setPatientNameRaw(pendingDraft.patientNameRaw);
                setDoctorName(pendingDraft.doctorName);
                setClinicName(pendingDraft.clinicName);
                setLocation(pendingDraft.location);
                setConditionTags(pendingDraft.conditionTags ?? []);
                setTestTags(pendingDraft.testTags ?? []);
                setNote(pendingDraft.note);
                setFollowUpDate(pendingDraft.followUpDate);
                setPendingDraft(null);
                toast({ message: 'Draft details restored — just re-attach your file.', tone: 'info' });
              }}
              className="min-h-10 px-3 rounded-lg bg-white border border-amber-200 text-amber-900 font-semibold cursor-pointer hover:bg-amber-100"
            >
              Restore Draft
            </button>
            <button
              type="button"
              onClick={() => {
                clearUploadDraft();
                setPendingDraft(null);
              }}
              className="min-h-10 px-2.5 rounded-lg text-amber-900 hover:bg-amber-100 font-medium cursor-pointer"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {!isEdit && mode === 'single' && (
        <div className="flex items-center gap-2 text-[11px] font-medium text-slate-500">
          <span
            className={`px-2.5 py-1 rounded-full border ${
              files.length > 0
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-teal-50 border-teal-200 text-teal-800'
            }`}
          >
            1. Files{files.length > 0 ? ` (${files.length})` : ''}
          </span>
          <span className="text-slate-400" aria-hidden="true">/</span>
          <span
            className={`px-2.5 py-1 rounded-full border ${
              memberId
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-slate-100 border-slate-200 text-slate-600'
            }`}
          >
            2. Who &amp; Details
          </span>
          <span className="text-slate-400" aria-hidden="true">/</span>
          <span className="px-2.5 py-1 rounded-full border bg-slate-100 border-slate-200 text-slate-600">
            3. Save
          </span>
        </div>
      )}

      {mode === 'batch' && !isEdit ? (
        /* ---------- BATCH IMPORT MODE ---------- */
        <div className="space-y-4">
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-center">
            <input
              ref={batchPickerRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp,image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void stageBatchFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <div className="w-12 h-12 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
              <Layers className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                Add Many Separate Reports
              </h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Pick up to 15 different PDFs or photos at once. Each file will be saved as its own report after you check it.
              </p>
            </div>
            <button
              type="button"
              disabled={batchSaving || batchPreparing !== null}
              onClick={() => batchPickerRef.current?.click()}
              className="min-h-11 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {batchPreparing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Preparing…
                </>
              ) : (
                <>
                  <FileText className="w-4 h-4" /> Choose Files
                </>
              )}
            </button>
          </section>

          {/* Animated Batch Preparation Progress Banner */}
          {batchPreparing && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-2xl border border-teal-200 bg-teal-50 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-teal-900">
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Loader2 className="w-4 h-4 animate-spin text-teal-700 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    Preparing file {batchPreparing.current} of {batchPreparing.total}…
                  </span>
                </span>
                <span className="tabular-nums shrink-0 text-teal-700">
                  {Math.round((batchPreparing.current / batchPreparing.total) * 100)}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-teal-200/70 overflow-hidden">
                <div
                  className="h-full rounded-full bg-teal-700 transition-all duration-300"
                  style={{
                    width: `${Math.max(6, (batchPreparing.current / batchPreparing.total) * 100)}%`,
                  }}
                />
              </div>
              <p className="text-[11px] text-slate-600 truncate">
                Optimizing {batchPreparing.fileName} so it uploads fast…
              </p>
            </div>
          )}

          {/* Animated Batch AI Extraction / Saving Progress Banner */}
          {batchDrafts.length > 0 && !batchPreparing && (() => {
            const total = batchDrafts.length;
            const pendingOrExtracting = batchDrafts.filter(
              (d) => d.status === 'pending' || d.status === 'extracting',
            ).length;
            const savedCount = batchDrafts.filter((d) => d.status === 'saved').length;
            const aiFailedDrafts = batchDrafts.filter(
              (d) => d.status === 'ready' && Boolean(d.error),
            );
            const aiDoneCount = total - pendingOrExtracting;

            if (batchSaveProgress) {
              const pct = Math.round((batchSaveProgress.current / batchSaveProgress.total) * 100);
              return (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-2xl border border-teal-200 bg-teal-50 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-teal-900">
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Loader2 className="w-4 h-4 animate-spin text-teal-700 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        Uploading &amp; saving {batchSaveProgress.current} of {batchSaveProgress.total}…
                      </span>
                    </span>
                    <span className="tabular-nums shrink-0 text-teal-700">{pct}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-teal-200/70 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-teal-700 transition-all duration-300"
                      style={{ width: `${Math.max(6, pct)}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-600 truncate">{batchSaveProgress.fileName}</p>
                </div>
              );
            }

            if (pendingOrExtracting > 0) {
              const pct = Math.round((aiDoneCount / total) * 100);
              return (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-2xl border border-teal-200 bg-teal-50 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-teal-900">
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Sparkles className="w-4 h-4 text-teal-700 animate-pulse shrink-0" aria-hidden="true" />
                      <span>
                        Reading reports with AI ({aiDoneCount} of {total} done)…
                      </span>
                    </span>
                    <span className="tabular-nums shrink-0 text-teal-700">{pct}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-teal-200/70 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-teal-700 transition-all duration-300"
                      style={{ width: `${Math.max(8, pct)}%` }}
                    />
                  </div>
                </div>
              );
            }

            if (aiReady && aiFailedDrafts.length > 0 && savedCount < total) {
              return (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-start gap-2 min-w-0 text-xs text-amber-900">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
                    <span>
                      Auto-fill couldn&apos;t read{' '}
                      <strong>
                        {aiFailedDrafts.length} of {total}
                      </strong>{' '}
                      {aiFailedDrafts.length === 1 ? 'report' : 'reports'}. Check the reason on each card or fill them in yourself.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void runBatchAiForDrafts(aiFailedDrafts)}
                    className="min-h-10 px-3 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-amber-100 cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Retry Failed ({aiFailedDrafts.length})
                  </button>
                </div>
              );
            }

            return null;
          })()}

          {batchDrafts.length > 0 && (
            <div className="space-y-3">
              {batchDrafts.map((draft) => (
                <div
                  key={draft.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shrink-0 flex items-center justify-center">
                        {draft.file.isImage && draft.file.previewUrl ? (
                          <img
                            src={draft.file.previewUrl}
                            alt={draft.file.originalFileName}
                            className={`w-full h-full object-cover transition-opacity ${
                              draft.status === 'extracting' || draft.status === 'saving'
                                ? 'opacity-65'
                                : 'opacity-100'
                            }`}
                          />
                        ) : (
                          <FileText className="w-6 h-6 text-teal-700" aria-hidden="true" />
                        )}
                        {(draft.status === 'extracting' || draft.status === 'saving') && (
                          <div className="vm-shimmer-overlay flex items-center justify-center bg-slate-950/35">
                            <Loader2 className="w-5 h-5 animate-spin text-white" aria-hidden="true" />
                          </div>
                        )}
                        {draft.status === 'saved' && (
                          <div className="absolute inset-0 bg-emerald-600/75 flex items-center justify-center">
                            <CheckCircle2 className="w-6 h-6 text-white" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {draft.clinicName || draft.doctorName || draft.file.originalFileName}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span className="px-1.5 py-0.5 rounded-md bg-teal-50 text-teal-800 font-medium">
                            {DOC_TYPE_SHORT[draft.docType]}
                          </span>
                          <span className="tabular-nums">{draft.docDate || 'No date'}</span>
                        </div>
                        {draft.status === 'pending' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium">
                            Waiting in queue…
                          </span>
                        )}
                        {draft.status === 'extracting' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold">
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> Reading with AI…
                          </span>
                        )}
                        {draft.status === 'saving' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold">
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> Uploading…
                          </span>
                        )}
                        {draft.status === 'saved' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> Saved
                          </span>
                        )}
                      </div>
                    </div>
                    {draft.status !== 'saved' && draft.status !== 'saving' && (
                      <button
                        type="button"
                        onClick={() =>
                          setBatchDrafts((prev) => prev.filter((d) => d.id !== draft.id))
                        }
                        className="min-w-10 min-h-10 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 flex items-center justify-center shrink-0 cursor-pointer"
                        aria-label="Remove from batch"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {draft.aiSummary && (
                    <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5">
                      {draft.aiSummary}
                    </p>
                  )}

                  {draft.status !== 'saved' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={draft.memberId ?? ''}
                        onChange={(e) =>
                          setBatchDrafts((prev) =>
                            prev.map((d) =>
                              d.id === draft.id ? { ...d, memberId: e.target.value || null } : d,
                            ),
                          )
                        }
                        className="min-h-10 rounded-xl border border-slate-200 bg-white px-2.5 text-xs"
                      >
                        <option value="">Choose member *</option>
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.full_name}
                          </option>
                        ))}
                      </select>

                      <select
                        value={draft.docType}
                        onChange={(e) =>
                          setBatchDrafts((prev) =>
                            prev.map((d) =>
                              d.id === draft.id ? { ...d, docType: e.target.value as DocType } : d,
                            ),
                          )
                        }
                        className="min-h-10 rounded-xl border border-slate-200 bg-white px-2.5 text-xs"
                      >
                        {DOC_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>

                      <input
                        type="date"
                        value={draft.docDate}
                        onChange={(e) =>
                          setBatchDrafts((prev) =>
                            prev.map((d) =>
                              d.id === draft.id ? { ...d, docDate: e.target.value } : d,
                            ),
                          )
                        }
                        className="min-h-10 rounded-xl border border-slate-200 bg-white px-2.5 text-xs"
                      />
                    </div>
                  )}

                  {draft.error && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800">
                      <span className="min-w-0 flex-1 leading-relaxed">{draft.error}</span>
                      {aiReady && draft.status === 'ready' && (
                        <button
                          type="button"
                          onClick={() => void runBatchAiForDrafts([draft])}
                          className="shrink-0 min-h-9 px-2.5 rounded-lg bg-white border border-rose-200 text-rose-800 font-semibold inline-flex items-center gap-1 hover:bg-rose-100 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          Retry AI
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {error && (
                <div
                  ref={errorRef}
                  className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
                >
                  {error}
                </div>
              )}

              {/* Sticky Mobile Save All Bar */}
              <div className="sticky bottom-[70px] md:static z-20 -mx-4 px-4 py-2.5 md:mx-0 md:px-0 md:py-0 bg-slate-50/95 md:bg-transparent backdrop-blur md:backdrop-blur-none border-t border-slate-200 md:border-0 flex items-center justify-end gap-3">
                {batchSaveProgress && (
                  <span className="text-xs font-medium text-teal-700 tabular-nums">
                    Saving {batchSaveProgress.current}/{batchSaveProgress.total}…
                  </span>
                )}
                <button
                  type="button"
                  disabled={
                    batchSaving ||
                    batchPreparing !== null ||
                    batchDrafts.filter((d) => d.status !== 'saved').length === 0 ||
                    batchDrafts.some((d) => d.status === 'extracting' || d.status === 'pending')
                  }
                  onClick={() => void handleSaveBatch()}
                  className="w-full sm:w-auto min-h-12 px-6 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shadow-sm"
                >
                  {batchSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {batchSaveProgress
                    ? `Saving ${batchSaveProgress.current} of ${batchSaveProgress.total}…`
                    : `Save All (${batchDrafts.filter((d) => d.status !== 'saved').length})`}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ---------- SINGLE VISIT MODE (Drop -> Glance -> Save) ---------- */
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {/* Step 1: Capture Zone */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">1. Add Photos or PDF *</h2>
              {aiReady && files.some((f) => !f.existingDocFile) && (
                <button
                  type="button"
                  disabled={extracting || processingFiles}
                  onClick={() => {
                    const localFiles = files.filter((f) => !f.existingDocFile).map((f) => f.file);
                    void runAiExtraction(localFiles);
                  }}
                  className="min-h-10 px-3 rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {extracting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-teal-700" />
                  )}
                  {extracting ? 'Reading…' : 'Read Again'}
                </button>
              )}
            </div>

            <FileDropCapture
              files={files}
              processing={processingFiles}
              onAddFiles={(incoming) => void stageIncomingFiles(incoming)}
              onRemove={handleRemoveFile}
              onMove={handleMoveFile}
              onRotate={(id) => void handleRotateFile(id)}
            />

            {duplicateWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
                <span>{duplicateWarning}</span>
              </div>
            )}

            {extracting && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 space-y-2"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-teal-900">
                  <Sparkles className="w-4 h-4 text-teal-700 shrink-0 animate-pulse" aria-hidden="true" />
                  <span>Reading your report with AI…</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-teal-200/70 vm-progress-indeterminate" />
              </div>
            )}

            {aiNotice && !extracting && (
              <div className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-900">
                {aiNotice}
              </div>
            )}
          </section>

          {/* Step 2: Member + Compact AI Glance Card */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="space-y-2">
              <span className="block text-sm font-semibold text-slate-900">2. Who is this for? *</span>
              {members.length === 0 ? (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={quickName}
                    onChange={(e) => setQuickName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleQuickCreateMember();
                      }
                    }}
                    placeholder="Enter family member name (e.g. Rohan)"
                    className="flex-1 min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
                  />
                  <button
                    type="button"
                    disabled={creatingMember}
                    onClick={() => void handleQuickCreateMember()}
                    className="min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {creatingMember && <Loader2 className="w-4 h-4 animate-spin" />}
                    Create Profile
                  </button>
                </div>
              ) : (
                <MemberChipPicker
                  members={members}
                  selectedId={memberId}
                  onSelect={(id) => setMemberId(id)}
                />
              )}
            </div>

            {/* Compact Extracted Review Card */}
            {hasExtractedSummary && !showCustomize && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
                    {DOC_TYPE_SHORT[docType]}
                  </span>
                  {docDate && (
                    <span className="inline-flex items-center gap-1 text-slate-700 tabular-nums">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      {formatDocDate(docDate)}
                    </span>
                  )}
                  {(clinicName || doctorName) && (
                    <span className="text-slate-700 font-medium truncate">
                      {[clinicName, doctorName].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </div>

                {aiSummary && <p className="text-xs text-slate-600 leading-relaxed">{aiSummary}</p>}

                {followUpDate && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium tabular-nums">
                    Follow-up: {formatDocDate(followUpDate)}
                    <button
                      type="button"
                      onClick={() => setFollowUpDate('')}
                      className="cursor-pointer opacity-70 hover:opacity-100"
                      aria-label="Remove follow-up date"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {labValues.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {labValues.map((lv, idx) => (
                      <span
                        key={`${lv.test}-${idx}`}
                        className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full border text-[11px] font-medium tabular-nums ${
                          lv.flag === 'high'
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : lv.flag === 'low'
                              ? 'bg-amber-50 border-amber-200 text-amber-900'
                              : 'bg-white border-slate-200 text-slate-800'
                        }`}
                      >
                        {lv.test}: {lv.value} {lv.unit ?? ''}
                        <button
                          type="button"
                          onClick={() => setLabValues((prev) => prev.filter((_, i) => i !== idx))}
                          className="w-4 h-4 rounded-full hover:bg-black/10 inline-flex items-center justify-center cursor-pointer"
                          aria-label={`Remove ${lv.test}`}
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {(conditionTags.length > 0 || testTags.length > 0 || medicineTags.length > 0) && (
                  <div className="flex flex-wrap gap-1.5">
                    {conditionTags.map((tag) => (
                      <span
                        key={`c-${tag}`}
                        className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 text-[11px]"
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() => setConditionTags((p) => p.filter((x) => x !== tag))}
                          className="cursor-pointer"
                          aria-label={`Remove ${tag}`}
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                    {testTags.map((tag) => (
                      <span
                        key={`t-${tag}`}
                        className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-900 text-[11px]"
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() => setTestTags((p) => p.filter((x) => x !== tag))}
                          className="cursor-pointer"
                          aria-label={`Remove ${tag}`}
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                    {medicineTags.map((m, i) => (
                      <span
                        key={`m-${m.name}-${i}`}
                        className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full text-[11px] ${
                          m.source === 'handwritten'
                            ? 'border border-dashed border-amber-500 bg-amber-50 text-amber-900'
                            : 'border border-slate-300 bg-white text-slate-800'
                        }`}
                      >
                        {m.name}
                        <button
                          type="button"
                          onClick={() => setMedicineTags((p) => p.filter((_, idx) => idx !== i))}
                          className="cursor-pointer"
                          aria-label={`Remove ${m.name}`}
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Who can see this? (3-Mode Privacy: Public / Space / Private) */}
            {spacesSupported && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Who can see this report?
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">
                    Defaults to {mySpaceState?.mode === 'private' ? 'Private' : mySpaceState?.mode === 'space' ? 'Space' : 'Public'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      visibilityTouchedRef.current = true;
                      setUploadVisibility('public');
                    }}
                    className={`min-h-11 px-3.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      uploadVisibility === 'public'
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                    Public
                  </button>
                  {(canCreateSpace || Boolean(mySpaceState?.personalSpaceId)) && (
                    <button
                      type="button"
                      onClick={() => {
                        visibilityTouchedRef.current = true;
                        setUploadVisibility('space');
                      }}
                      className={`min-h-11 px-3.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        uploadVisibility === 'space'
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      {mySpaceState && mySpaceState.spaceMembers.length > 0
                        ? `Space (${mySpaceState.spaceMembers.length})`
                        : 'Space'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      visibilityTouchedRef.current = true;
                      setUploadVisibility('private');
                    }}
                    className={`min-h-11 px-3.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      uploadVisibility === 'private'
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    Private
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  {uploadVisibility === 'public' &&
                    'Visible to everyone on VaultMed. Change your default in Settings → Spaces & Family.'}
                  {uploadVisibility === 'space' &&
                    (mySpaceState && mySpaceState.spaceMembers.length > 0
                      ? `Visible only to you and the ${mySpaceState.spaceMembers.length} ${mySpaceState.spaceMembers.length === 1 ? 'person' : 'people'} in your Space.`
                      : 'Visible only to you until you choose members in Settings → Spaces & Family.')}
                  {uploadVisibility === 'private' &&
                    'Visible only to you. Nobody else on VaultMed can see this report.'}
                </p>
              </div>
            )}

            {/* Quick 1-Line Note + Voice always handy */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="doc-note" className="text-xs font-medium text-slate-700">
                  Add a Short Note (optional)
                </label>
                {isVoiceNoteSupported() && (
                  <button
                    type="button"
                    onClick={toggleVoice}
                    className={`min-h-11 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                      listening
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    {listening ? 'Stop' : 'Speak'}
                  </button>
                )}
              </div>
              <input
                id="doc-note"
                type="text"
                maxLength={400}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Right eye checkup, come back in 3 months"
                className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowCustomize((s) => !s)}
              className="w-full min-h-11 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {showCustomize ? (
                <>
                  <ChevronUp className="w-4 h-4" /> Hide Details
                </>
              ) : (
                <>
                  <ChevronDown className="w-4 h-4" /> Show More Details
                </>
              )}
            </button>
          </section>

          {/* Step 3: Expandable Full Details & Tag Catalog */}
          {showCustomize && (
            <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-5">
              <div className="space-y-2">
                <span className="block text-sm font-medium text-slate-800">Type of Report *</span>
                <div className="flex flex-wrap gap-2">
                  {DOC_TYPES.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => setDocType(t.value)}
                      className={`min-h-11 px-3.5 rounded-full border text-xs sm:text-sm font-medium cursor-pointer transition-colors ${
                        docType === t.value
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-slate-800">Date on Report</span>
                    <button
                      type="button"
                      onClick={() => setDocDate(new Date().toISOString().slice(0, 10))}
                      className="text-xs text-teal-700 font-medium cursor-pointer hover:underline"
                    >
                      Today
                    </button>
                  </div>
                  <input
                    type="date"
                    value={docDate}
                    onChange={(e) => setDocDate(e.target.value)}
                    className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-slate-800">Next Visit Date (optional)</span>
                  <input
                    type="date"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-slate-800">Doctor&apos;s Name</span>
                  <input
                    type="text"
                    value={doctorName}
                    onChange={(e) => setDoctorName(e.target.value)}
                    placeholder="e.g. Dr. A. Verma"
                    className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-slate-800">Hospital / Clinic / Lab</span>
                  <input
                    type="text"
                    value={clinicName}
                    onChange={(e) => setClinicName(e.target.value)}
                    placeholder="e.g. Apollo Diagnostics"
                    className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-slate-800">Name Printed on Report (optional)</span>
                  <input
                    type="text"
                    value={patientNameRaw}
                    onChange={(e) => setPatientNameRaw(e.target.value)}
                    placeholder="If spelled differently on the paper"
                    className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-slate-800">City (optional)</span>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Mumbai"
                    className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
                  />
                </label>
              </div>

              <StringTagInput
                label="Health Issue"
                placeholder="e.g. Sugar, BP, Eyes"
                values={conditionTags}
                suggestions={DEFAULT_CONDITION_CHIPS}
                onChange={setConditionTags}
              />

              <StringTagInput
                label="Tests Done"
                placeholder="e.g. HbA1c, OCT, Creatinine"
                values={testTags}
                suggestions={COMMON_TEST_TAGS}
                onChange={setTestTags}
              />

              <MedicineTagInput values={medicineTags} onChange={setMedicineTags} />

              <div className="space-y-2">
                <span className="block text-sm font-medium text-slate-800">How clear is the writing?</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {READABILITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setReadability(opt.value)}
                      className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                        readability === opt.value
                          ? 'border-teal-700 bg-teal-50 text-teal-950'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{opt.description}</div>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}

          {error && (
            <div
              ref={errorRef}
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              {error}
            </div>
          )}

          {/* Sticky Mobile Save Bar */}
          {saving && uploadProgress && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 space-y-2"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-teal-900">
                <Loader2 className="w-4 h-4 animate-spin text-teal-700 shrink-0" aria-hidden="true" />
                <span>{uploadProgress}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-teal-200/70 vm-progress-indeterminate" />
            </div>
          )}

          <div className="sticky bottom-[70px] md:static z-20 -mx-4 px-4 py-2.5 md:mx-0 md:px-0 md:py-0 bg-slate-50/95 md:bg-transparent backdrop-blur md:backdrop-blur-none border-t border-slate-200 md:border-0 flex items-center justify-end gap-3">
            {uploadProgress && (
              <span className="text-xs text-teal-700 font-medium">{uploadProgress}</span>
            )}
            <button
              type="submit"
              disabled={saving || processingFiles}
              className="w-full sm:w-auto min-h-12 px-6 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shadow-sm"
            >
              {saving || processingFiles ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {processingFiles
                ? 'Preparing photos…'
                : saving
                  ? 'Saving…'
                  : isEdit
                    ? 'Save Changes'
                    : 'Save Report'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
