import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Camera,
  Clock,
  ExternalLink,
  FileUp,
  Loader2,
  Moon,
  Pencil,
  Pill,
  Plus,
  Search,
  Share2,
  Sparkles,
  Sun,
  Sunset,
  Trash2,
  X,
} from 'lucide-react';
import { useConfirm } from '../components/ConfirmDialog';
import { MemberChipPicker } from '../components/MemberChipPicker';
import { useToast } from '../components/ToastProvider';
import { SegmentedControl } from '../components/ui';
import { useVaultCache } from '../context/VaultCacheContext';
import {
  DEFAULT_CONDITION_CHIPS,
  FOOD_NOTES,
  FOOD_NOTE_LABEL,
  MAX_FILE_SIZE_BYTES,
  MEDICINE_FORMS,
  MEDICINE_FORM_LABEL,
  MEDICINE_TIMINGS,
  STORAGE_BUCKET,
} from '../lib/constants';
import {
  extractMedicineStrip,
  getAiSettings,
  isAiExtractorConfigured,
} from '../lib/aiExtractor';
import { AI_SETTINGS_CHANGE_EVENT } from '../lib/aiSettings';
import { compressImageIfNeeded } from '../lib/imageCompress';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import {
  generateUuid,
  getSignedFileUrl,
  inferCanonicalMimeType,
  removeStorageFiles,
} from '../lib/storage';
import { supabase } from '../lib/supabase';
import { isMissingDeletedAtError, restoreMedicine, softDeleteMedicine } from '../lib/trash';
import type {
  DocumentRecord,
  FoodNote,
  MedicineForm,
  MedicineRecord,
  MedicineTiming,
} from '../lib/types';
import { medicineFormSchema } from '../lib/validation';

interface MedicineFormState {
  member_id: string | null;
  brand_name: string;
  generic_salt: string;
  strength: string;
  form: MedicineForm;
  condition_tag: string;
  timing: MedicineTiming[];
  food_note: FoodNote;
  active: boolean;
  source_doc_id: string;
  notes: string;
}

const EMPTY_FORM: MedicineFormState = {
  member_id: null,
  brand_name: '',
  generic_salt: '',
  strength: '',
  form: 'tablet',
  condition_tag: '',
  timing: [],
  food_note: 'none',
  active: true,
  source_doc_id: '',
  notes: '',
};

function makeShortId(): string {
  return Math.random().toString(36).slice(2, 8);
}

export function MedicinesPage() {
  const confirm = useConfirm();
  const toast = useToast();
  const {
    members,
    medicines,
    activeSpaceId,
    spacesSupported,
    loadingMedicines,
    medicinesTableMissing,
    trashSupported,
    refreshMedicines,
    refreshTrashCount,
    upsertMedicineLocal,
    removeMedicineLocal,
  } = useVaultCache();

  const [prescriptions, setPrescriptions] = useState<
    Array<Pick<DocumentRecord, 'id' | 'member_id' | 'doc_date' | 'doctor_name' | 'clinic_name'>>
  >([]);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});

  const [tab, setTab] = useState<'active' | 'past'>('active');
  const [viewMode, setViewMode] = useState<'list' | 'routine'>('list');
  const [filterMemberId, setFilterMemberId] = useState<string | null>(null);
  const [medQuery, setMedQuery] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<MedicineRecord | null>(null);
  const [form, setForm] = useState<MedicineFormState>(EMPTY_FORM);
  const [stagedPhoto, setStagedPhoto] = useState<File | null>(null);
  const [stagedPreviewUrl, setStagedPreviewUrl] = useState<string | null>(null);
  const [existingPhotoPath, setExistingPhotoPath] = useState<string | null>(null);

  const [extracting, setExtracting] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cameraRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const [aiReady, setAiReady] = useState<boolean>(() => isAiExtractorConfigured(getAiSettings()));
  const loading = loadingMedicines && medicines.length === 0;

  useEffect(() => {
    const sync = () => setAiReady(isAiExtractorConfigured(getAiSettings()));
    window.addEventListener(AI_SETTINGS_CHANGE_EVENT, sync);
    return () => window.removeEventListener(AI_SETTINGS_CHANGE_EVENT, sync);
  }, []);

  useEffect(() => {
    if (medicinesTableMissing) {
      setError('Medicines tracking is not turned on yet. Ask the family admin to finish setup.');
    }
  }, [medicinesTableMissing]);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('documents')
      .select('id,member_id,doc_date,doctor_name,clinic_name')
      .is('deleted_at', null)
      .in('doc_type', ['prescription', 'discharge'])
      .order('doc_date', { ascending: false, nullsFirst: false })
      .limit(100)
      .then(async (res) => {
        if (cancelled) return;
        let data = res.data;
        if (res.error && isMissingDeletedAtError(res.error)) {
          const fallback = await supabase
            .from('documents')
            .select('id,member_id,doc_date,doctor_name,clinic_name')
            .in('doc_type', ['prescription', 'discharge'])
            .order('doc_date', { ascending: false, nullsFirst: false })
            .limit(100);
          data = fallback.data;
        }
        if (data && !cancelled) {
          setPrescriptions(
            data as Array<
              Pick<DocumentRecord, 'id' | 'member_id' | 'doc_date' | 'doctor_name' | 'clinic_name'>
            >,
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const withPhotos = medicines.filter((m) => Boolean(m.strip_photo_path) && !photoUrls[m.id]);
    if (withPhotos.length === 0) return;

    Promise.all(
      withPhotos.map(async (m) => {
        try {
          const url = await getSignedFileUrl(m.strip_photo_path!);
          return [m.id, url] as const;
        } catch {
          return null;
        }
      }),
    ).then((pairs) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const pair of pairs) {
        if (pair) next[pair[0]] = pair[1];
      }
      if (Object.keys(next).length > 0) {
        setPhotoUrls((prev) => ({ ...prev, ...next }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [medicines]);

  useEffect(() => {
    return () => {
      if (stagedPreviewUrl) URL.revokeObjectURL(stagedPreviewUrl);
    };
  }, [stagedPreviewUrl]);

  const resetPhotoState = () => {
    if (stagedPreviewUrl) URL.revokeObjectURL(stagedPreviewUrl);
    setStagedPhoto(null);
    setStagedPreviewUrl(null);
    setExistingPhotoPath(null);
  };

  const openCreate = () => {
    resetPhotoState();
    setEditing(null);
    setAiNotice(null);
    setError(null);
    setForm({
      ...EMPTY_FORM,
      member_id: filterMemberId ?? (members.length === 1 ? members[0]!.id : null),
    });
    setShowForm(true);
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const openEdit = (med: MedicineRecord) => {
    resetPhotoState();
    setEditing(med);
    setAiNotice(null);
    setError(null);
    setExistingPhotoPath(med.strip_photo_path);
    setForm({
      member_id: med.member_id,
      brand_name: med.brand_name,
      generic_salt: med.generic_salt ?? '',
      strength: med.strength ?? '',
      form: med.form,
      condition_tag: med.condition_tag ?? '',
      timing: med.timing ?? [],
      food_note: med.food_note ?? 'none',
      active: med.active,
      source_doc_id: med.source_doc_id ?? '',
      notes: med.notes ?? '',
    });
    setShowForm(true);
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const runStripExtract = async (photo: File) => {
    setError(null);
    setAiNotice(null);
    setExtracting(true);
    try {
      const extracted = await extractMedicineStrip(photo);
      setForm((prev) => ({
        ...prev,
        brand_name: extracted.brand_name ?? prev.brand_name,
        generic_salt: extracted.generic_salt ?? prev.generic_salt,
        strength: extracted.strength ?? prev.strength,
        form: extracted.form ?? prev.form,
      }));
      setAiNotice(
        'Filled in from the photo. Please check the pack and pick the times yourself.',
      );
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not read the photo. You can type the details below.'));
    } finally {
      setExtracting(false);
    }
  };

  const handlePhotoPick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setAiNotice(null);
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setError('This photo is too big (max 15 MB).');
      return;
    }
    const compressed = await compressImageIfNeeded(file);
    if (stagedPreviewUrl) URL.revokeObjectURL(stagedPreviewUrl);
    setStagedPhoto(compressed.file);
    setStagedPreviewUrl(URL.createObjectURL(compressed.file));
    if (aiReady) {
      void runStripExtract(compressed.file);
    }
  };

  const handleExtractStrip = async () => {
    if (!stagedPhoto) {
      setError('Take or choose a clear photo of the medicine pack first.');
      return;
    }
    await runStripExtract(stagedPhoto);
  };

  const toggleTiming = (value: MedicineTiming) => {
    setForm((prev) => {
      const exists = prev.timing.includes(value);
      return {
        ...prev,
        timing: exists ? prev.timing.filter((t) => t !== value) : [...prev.timing, value],
      };
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = medicineFormSchema.safeParse({
      member_id: form.member_id ?? '',
      brand_name: form.brand_name,
      generic_salt: form.generic_salt.trim() || null,
      strength: form.strength.trim() || null,
      form: form.form,
      condition_tag: form.condition_tag.trim() || null,
      timing: form.timing,
      food_note: form.food_note,
      active: form.active,
      source_doc_id: form.source_doc_id || null,
      notes: form.notes.trim() || null,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check medicine details.');
      return;
    }

    setSaving(true);
    let newPhotoPath: string | null = null;
    let stripPhotoPath: string | null = existingPhotoPath;

    try {
      const medId = editing?.id ?? generateUuid();
      if (stagedPhoto) {
        const contentType = inferCanonicalMimeType(stagedPhoto, 'image/webp');
        const ext = contentType === 'image/webp' ? 'webp' : contentType === 'image/png' ? 'png' : 'jpg';
        const uploadPath = `${parsed.data.member_id}/medicines/${medId}_${makeShortId()}.${ext}`;
        const { error: upError } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(uploadPath, stagedPhoto, {
            contentType,
            upsert: false,
          });
        if (upError) throw upError;
        newPhotoPath = uploadPath;
        stripPhotoPath = uploadPath;
      }

      const basePayload = {
        ...parsed.data,
        strip_photo_path: stripPhotoPath,
      };
      const withSpacePayload =
        !editing && spacesSupported && activeSpaceId
          ? { ...basePayload, space_id: activeSpaceId }
          : basePayload;
      const withSizePayload = stagedPhoto
        ? { ...withSpacePayload, strip_photo_size_bytes: stagedPhoto.size }
        : withSpacePayload;

      let res = editing
        ? await supabase.from('medicines').update(withSizePayload).eq('id', medId).select('*').single()
        : await supabase.from('medicines').insert({ id: medId, ...withSizePayload }).select('*').single();

      if (
        res.error &&
        (String(res.error.code ?? '') === '42703' ||
          String(res.error.code ?? '') === 'PGRST204' ||
          res.error.message.toLowerCase().includes('strip_photo_size_bytes') ||
          res.error.message.toLowerCase().includes('space_id'))
      ) {
        // Fallback before migration 0003 is applied
        res = editing
          ? await supabase.from('medicines').update(basePayload).eq('id', medId).select('*').single()
          : await supabase.from('medicines').insert({ id: medId, ...basePayload }).select('*').single();
      }

      if (res.error) {
        if (newPhotoPath) await removeStorageFiles([newPhotoPath]);
        throw res.error;
      }

      if (editing?.strip_photo_path && newPhotoPath && editing.strip_photo_path !== newPhotoPath) {
        await removeStorageFiles([editing.strip_photo_path]);
      } else if (editing?.strip_photo_path && !stripPhotoPath) {
        await removeStorageFiles([editing.strip_photo_path]);
      }

      if (res.data) {
        upsertMedicineLocal(res.data as MedicineRecord);
      } else {
        await refreshMedicines().catch(() => {});
      }

      setShowForm(false);
      setEditing(null);
      resetPhotoState();
      toast({
        message: editing ? `Updated ${parsed.data.brand_name}.` : `Saved ${parsed.data.brand_name}.`,
        tone: 'success',
      });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not save medicine.'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (med: MedicineRecord) => {
    const nextActive = !med.active;
    upsertMedicineLocal({ ...med, active: nextActive });
    const { error: updError } = await supabase
      .from('medicines')
      .update({ active: nextActive })
      .eq('id', med.id);
    if (updError) {
      upsertMedicineLocal(med);
      setError(toFriendlyErrorMessage(updError, 'Could not update status.'));
      return;
    }
    toast({
      message: nextActive
        ? `Moved ${med.brand_name} back to Taking Now.`
        : `Moved ${med.brand_name} to Stopped.`,
      tone: 'success',
      actionLabel: 'Undo',
      onAction: () => {
        upsertMedicineLocal(med);
        void supabase.from('medicines').update({ active: med.active }).eq('id', med.id);
      },
    });
  };

  const handleDelete = async (med: MedicineRecord) => {
    if (trashSupported) {
      removeMedicineLocal(med.id);
      try {
        await softDeleteMedicine(med.id);
        void refreshTrashCount();
        toast({
          message: `Moved ${med.brand_name} to Recently Deleted.`,
          tone: 'info',
          actionLabel: 'Undo',
          onAction: () => {
            upsertMedicineLocal(med);
            void restoreMedicine(med.id).then(() => refreshTrashCount());
          },
        });
      } catch (err) {
        upsertMedicineLocal(med);
        setError(toFriendlyErrorMessage(err, 'Could not delete medicine.'));
      }
      return;
    }

    const ok = await confirm({
      title: `Delete ${med.brand_name}?`,
      message: 'This medicine and its photo will be removed permanently.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;

    const { error: delError } = await supabase.from('medicines').delete().eq('id', med.id);
    if (delError) {
      setError(toFriendlyErrorMessage(delError, 'Could not delete medicine.'));
      return;
    }
    if (med.strip_photo_path) {
      await removeStorageFiles([med.strip_photo_path]);
    }
    removeMedicineLocal(med.id);
    toast({ message: `Deleted ${med.brand_name}.`, tone: 'info' });
  };

  const memberNameById = new Map(members.map((m) => [m.id, m.full_name]));
  const timingRank: Record<MedicineTiming, number> = { morning: 0, afternoon: 1, night: 2 };
  const normalizedQuery = medQuery.trim().toLowerCase();
  const filteredMeds = medicines.filter((m) => {
    if (tab === 'active' ? !m.active : m.active) return false;
    if (filterMemberId && m.member_id !== filterMemberId) return false;
    if (normalizedQuery) {
      const hay = [
        m.brand_name,
        m.generic_salt,
        m.strength,
        m.condition_tag,
        m.notes,
        memberNameById.get(m.member_id),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(normalizedQuery)) return false;
    }
    return true;
  });

  const handleShareMedList = () => {
    const activeList = medicines.filter(
      (m) => m.active && (!filterMemberId || m.member_id === filterMemberId),
    );
    if (activeList.length === 0) return;
    const scopeName = filterMemberId ? memberNameById.get(filterMemberId) ?? 'Family' : 'Family';
    const lines = [`*Current Medicines — ${scopeName}*`, ''];
    for (const m of activeList) {
      const orderedTimes = [...m.timing].sort((a, b) => timingRank[a] - timingRank[b]);
      const parts = [
        `${m.brand_name}${m.strength ? ` ${m.strength}` : ''}`,
        MEDICINE_FORM_LABEL[m.form] ?? m.form,
        orderedTimes.length ? orderedTimes.join('/') : '',
        m.food_note !== 'none' ? FOOD_NOTE_LABEL[m.food_note] : '',
      ].filter(Boolean);
      const who = !filterMemberId ? ` (${memberNameById.get(m.member_id) ?? 'Family'})` : '';
      lines.push(`- ${parts.join(' · ')}${who}`);
    }
    lines.push('', '— Shared from VaultMed');
    const text = lines.join('\n');
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      navigator.share({ title: `Medicines — ${scopeName}`, text }).catch(() => {});
    } else {
      void navigator.clipboard
        .writeText(text)
        .then(() => toast({ message: 'Copied medicine list — ready to paste!', tone: 'success' }))
        .catch(() => toast({ message: 'Could not copy list.', tone: 'error' }));
    }
  };

  const memberPrescriptions = prescriptions.filter(
    (p) => !form.member_id || p.member_id === form.member_id,
  );

  const activeCount = medicines.filter(
    (m) => m.active && (!filterMemberId || m.member_id === filterMemberId),
  ).length;
  const pastCount = medicines.filter(
    (m) => !m.active && (!filterMemberId || m.member_id === filterMemberId),
  ).length;

  const morningCount = medicines.filter(
    (m) => m.active && (!filterMemberId || m.member_id === filterMemberId) && m.timing?.includes('morning'),
  ).length;
  const afternoonCount = medicines.filter(
    (m) => m.active && (!filterMemberId || m.member_id === filterMemberId) && m.timing?.includes('afternoon'),
  ).length;
  const nightCount = medicines.filter(
    (m) => m.active && (!filterMemberId || m.member_id === filterMemberId) && m.timing?.includes('night'),
  ).length;

  return (
    <div className="space-y-5">
      {/* Vibrant Emerald Medicines Hero */}
      <header className="rounded-3xl border border-[var(--vm-emerald-border)] bg-[var(--vm-emerald-bg)] p-5 sm:p-6 shadow-[var(--vm-card-shadow)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[var(--vm-surface)] border border-[var(--vm-emerald-border)] text-[var(--vm-emerald-fg)] flex items-center justify-center shrink-0 shadow-xs">
              <Pill className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold text-[var(--vm-text)] leading-tight">
                Medicines
              </h1>
              <p className="text-xs sm:text-sm text-[var(--vm-text-secondary)] mt-0.5 tabular-nums">
                {activeCount} taking now · {pastCount} stopped · you set timings yourself
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {activeCount > 0 && (
              <button
                type="button"
                onClick={handleShareMedList}
                className="min-h-11 px-3.5 rounded-xl border border-[var(--vm-emerald-border)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-[var(--vm-text)] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                title="Share active medicines list"
              >
                <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Share List</span>
              </button>
            )}
            <button
              type="button"
              onClick={openCreate}
              className="min-h-11 px-4 rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shadow-xs whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" /> Add Medicine
            </button>
          </div>
        </div>

        {activeCount > 0 && (
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setTab('active');
                setViewMode('routine');
              }}
              className="rounded-2xl border border-[var(--vm-emerald-border)] bg-[var(--vm-surface)] p-3 text-left flex items-center gap-2.5 cursor-pointer hover:border-[var(--vm-accent-border)] transition-colors"
            >
              <Sun className="w-4 h-4 text-[var(--vm-amber-fg)] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-base font-bold text-[var(--vm-text)] tabular-nums leading-none">
                  {morningCount}
                </div>
                <div className="text-xs text-[var(--vm-text-muted)] mt-0.5 truncate">Morning</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('active');
                setViewMode('routine');
              }}
              className="rounded-2xl border border-[var(--vm-emerald-border)] bg-[var(--vm-surface)] p-3 text-left flex items-center gap-2.5 cursor-pointer hover:border-[var(--vm-accent-border)] transition-colors"
            >
              <Sunset className="w-4 h-4 text-[var(--vm-amber-fg)] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-base font-bold text-[var(--vm-text)] tabular-nums leading-none">
                  {afternoonCount}
                </div>
                <div className="text-xs text-[var(--vm-text-muted)] mt-0.5 truncate">Afternoon</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('active');
                setViewMode('routine');
              }}
              className="rounded-2xl border border-[var(--vm-emerald-border)] bg-[var(--vm-surface)] p-3 text-left flex items-center gap-2.5 cursor-pointer hover:border-[var(--vm-accent-border)] transition-colors"
            >
              <Moon className="w-4 h-4 text-[var(--vm-sky-fg)] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-base font-bold text-[var(--vm-text)] tabular-nums leading-none">
                  {nightCount}
                </div>
                <div className="text-xs text-[var(--vm-text-muted)] mt-0.5 truncate">Night</div>
              </div>
            </button>
          </div>
        )}
      </header>

      {/* Member Filter & Taking Now / Stopped Tabs */}
      <div className="space-y-3">
        {members.length > 0 && (
          <MemberChipPicker
            members={members}
            selectedId={filterMemberId}
            onSelect={setFilterMemberId}
            includeAll
            size="sm"
          />
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedControl
            layoutId="meds-status-tab"
            ariaLabel="Medicine status"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'active', label: 'Taking Now', count: activeCount },
              { value: 'past', label: 'Stopped', count: pastCount },
            ]}
          />
          {tab === 'active' && activeCount > 0 && (
            <SegmentedControl
              layoutId="meds-view-mode"
              ariaLabel="Medicine view mode"
              size="sm"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: 'list', label: 'Full List' },
                { value: 'routine', label: 'Daily Routine' },
              ]}
            />
          )}
          {medicines.length >= 3 && (
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={medQuery}
                onChange={(e) => setMedQuery(e.target.value)}
                placeholder="Search medicine or salt…"
                aria-label="Search medicines"
                className="w-full min-h-10 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm"
              />
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Add / Edit Medicine Form */}
      {showForm && (
        <form
          ref={formRef}
          onSubmit={(e) => void handleSubmit(e)}
          className="bg-white rounded-2xl border border-teal-200 shadow-xs p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              {editing ? 'Edit Medicine' : 'Add a Medicine'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetPhotoState();
              }}
              className="min-w-10 min-h-10 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Medicine Photo Capture + AI Extract */}
          <div className="space-y-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3">
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                void handlePhotoPick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <input
              ref={pickerRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                void handlePhotoPick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                className="min-h-11 px-3.5 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-teal-800"
              >
                <Camera className="w-4 h-4" /> Take Photo
              </button>
              <button
                type="button"
                onClick={() => pickerRef.current?.click()}
                className="min-h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50"
              >
                <FileUp className="w-4 h-4" /> Choose Photo
              </button>

              {stagedPhoto && aiReady && (
                <button
                  type="button"
                  disabled={extracting}
                  onClick={() => void handleExtractStrip()}
                  className="min-h-11 px-3.5 rounded-xl border border-teal-300 bg-teal-50 text-teal-900 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-teal-100 disabled:opacity-60"
                >
                  {extracting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-teal-700" />
                  )}
                  Read from Photo
                </button>
              )}
            </div>

            {stagedPhoto && !aiReady && (
              <p className="text-[11px] text-slate-500">
                Want VaultMed to fill this in from the photo? Turn on AI in{' '}
                <Link to="/settings" className="text-teal-700 underline">
                  Settings
                </Link>
                , or type it below.
              </p>
            )}

            {(stagedPreviewUrl || (editing && existingPhotoPath && photoUrls[editing.id])) && (
              <div className="flex items-center gap-3">
                <img
                  src={stagedPreviewUrl ?? (editing ? photoUrls[editing.id] : '')}
                  alt="Medicine pack preview"
                  className="w-24 h-18 object-cover rounded-lg border border-slate-200 bg-white"
                />
                <button
                  type="button"
                  onClick={resetPhotoState}
                  className="text-xs text-rose-600 hover:underline cursor-pointer"
                >
                  Remove photo
                </button>
              </div>
            )}

            {aiNotice && (
              <div className="rounded-lg bg-teal-50 border border-teal-200 px-2.5 py-1.5 text-xs text-teal-900">
                {aiNotice}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-slate-800">Who takes this? *</span>
            {members.length === 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                <span>Add a family member first so you can save medicines.</span>
                <Link
                  to="/members"
                  className="px-3 py-1.5 rounded-lg bg-white border border-amber-200 font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Go to Family
                </Link>
              </div>
            ) : (
              <MemberChipPicker
                members={members}
                selectedId={form.member_id}
                onSelect={(id) => setForm((f) => ({ ...f, member_id: id }))}
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-slate-800">Medicine Name *</span>
              <input
                type="text"
                required
                value={form.brand_name}
                onChange={(e) => setForm((f) => ({ ...f, brand_name: e.target.value }))}
                placeholder="e.g. Glycomet-GP 1"
                className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-slate-800">Ingredients (optional)</span>
              <input
                type="text"
                value={form.generic_salt}
                onChange={(e) => setForm((f) => ({ ...f, generic_salt: e.target.value }))}
                placeholder="e.g. Glimepiride + Metformin"
                className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-slate-800">Dose / Power (optional)</span>
              <input
                type="text"
                value={form.strength}
                onChange={(e) => setForm((f) => ({ ...f, strength: e.target.value }))}
                placeholder="e.g. 500 mg"
                className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-slate-800">Type</span>
              <select
                value={form.form}
                onChange={(e) => setForm((f) => ({ ...f, form: e.target.value as MedicineForm }))}
                className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
              >
                {MEDICINE_FORMS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Timing pills — ALWAYS manual */}
          <div className="space-y-2">
            <span className="block text-sm font-medium text-slate-800">
              When do you take it?{' '}
              <span className="text-xs font-normal text-slate-500">Tap the times below</span>
            </span>
            <div className="flex flex-wrap gap-2">
              {MEDICINE_TIMINGS.map((t) => {
                const active = form.timing.includes(t.value);
                return (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => toggleTiming(t.value)}
                    className={`min-h-11 px-4 rounded-full border text-sm font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-slate-800">Before or after food?</span>
              <select
                value={form.food_note}
                onChange={(e) => setForm((f) => ({ ...f, food_note: e.target.value as FoodNote }))}
                className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
              >
                {FOOD_NOTES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-slate-800">What is it for? (optional)</span>
              <input
                list="medicine-condition-chips"
                value={form.condition_tag}
                onChange={(e) => setForm((f) => ({ ...f, condition_tag: e.target.value }))}
                placeholder="e.g. Sugar, BP, Eyes"
                className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
              />
              <datalist id="medicine-condition-chips">
                {DEFAULT_CONDITION_CHIPS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
          </div>

          {memberPrescriptions.length > 0 && (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-slate-800">
                Link to a Prescription (optional)
              </span>
              <select
                value={form.source_doc_id}
                onChange={(e) => setForm((f) => ({ ...f, source_doc_id: e.target.value }))}
                className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="">None</option>
                {memberPrescriptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {[p.doc_date || 'No date', p.doctor_name || p.clinic_name || 'Prescription']
                      .filter(Boolean)
                      .join(' · ')}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-slate-800">Extra Note (optional)</span>
            <input
              type="text"
              maxLength={400}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g. Left eye only, keep in fridge"
              className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer min-h-11">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
                className="w-4 h-4 accent-teal-700"
              />
              Still taking this medicine
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetPhotoState();
                }}
                className="min-h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || members.length === 0}
                className="min-h-11 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                {editing ? 'Save Changes' : 'Save Medicine'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* List */}
      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
        </div>
      ) : filteredMeds.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2.5">
          <Pill className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-medium text-slate-700">
            {normalizedQuery
              ? `No ${tab === 'active' ? 'current' : 'stopped'} medicines match "${medQuery.trim()}".`
              : `No ${tab === 'active' ? 'current' : 'stopped'} medicines added yet.`}
          </p>
          {normalizedQuery ? (
            <button
              type="button"
              onClick={() => setMedQuery('')}
              className="min-h-10 px-4 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Clear search
            </button>
          ) : (
            <p className="text-xs text-slate-500">
              Tap &ldquo;Add Medicine&rdquo; to take a photo or type it in.
            </p>
          )}
        </div>
      ) : tab === 'active' && viewMode === 'routine' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(
            [
              ['morning', 'Morning', Sun],
              ['afternoon', 'Afternoon', Sunset],
              ['night', 'Night', Moon],
              ['unscheduled', 'Timing not set', Clock],
            ] as const
          ).map(([slot, label, SlotIcon]) => {
            const slotMeds = filteredMeds.filter((m) =>
              slot === 'unscheduled'
                ? !m.timing || m.timing.length === 0
                : (m.timing ?? []).includes(slot),
            );
            if (slotMeds.length === 0) return null;
            return (
              <section
                key={slot}
                className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <h2 className="text-sm font-bold text-slate-900 inline-flex items-center gap-2">
                    <SlotIcon className="w-4 h-4 text-[var(--vm-accent-text)] shrink-0" aria-hidden="true" />
                    <span>{label}</span>
                  </h2>
                  <span className="text-xs font-semibold text-teal-700 bg-teal-50 border border-teal-200 rounded-full px-2.5 py-0.5 tabular-nums">
                    {slotMeds.length}
                  </span>
                </div>
                <ul className="divide-y divide-slate-100">
                  {slotMeds.map((med) => (
                    <li key={`${slot}-${med.id}`} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900">
                          {med.brand_name}
                          {med.strength ? <span className="font-normal text-slate-600"> · {med.strength}</span> : null}
                        </div>
                        <div className="text-xs text-slate-500">
                          {!filterMemberId ? `${memberNameById.get(med.member_id) ?? 'Family'} · ` : ''}
                          {MEDICINE_FORM_LABEL[med.form]}
                          {med.food_note && med.food_note !== 'none'
                            ? ` · ${FOOD_NOTE_LABEL[med.food_note]}`
                            : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openEdit(med)}
                        className="min-h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer shrink-0"
                      >
                        Edit
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredMeds.map((med) => (
            <article
              key={med.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  {photoUrls[med.id] ? (
                    <a
                      href={photoUrls[med.id]}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 w-16 h-16 rounded-xl overflow-hidden border border-slate-200 bg-slate-50"
                      title="Open strip photo"
                    >
                      <img
                        src={photoUrls[med.id]}
                        alt={med.brand_name}
                        className="w-full h-full object-cover"
                      />
                    </a>
                  ) : (
                    <div className="shrink-0 w-12 h-12 rounded-2xl bg-[var(--vm-emerald-bg)] border border-[var(--vm-emerald-border)] text-[var(--vm-emerald-fg)] flex items-center justify-center">
                      <Pill className="w-5 h-5" />
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="font-semibold text-[var(--vm-text)] text-base leading-tight">
                        {med.brand_name}
                      </h3>
                      {med.strength && (
                        <span className="text-xs font-medium text-[var(--vm-text-secondary)]">{med.strength}</span>
                      )}
                    </div>
                    {med.generic_salt && (
                      <p className="text-xs text-[var(--vm-text-secondary)] mt-0.5">{med.generic_salt}</p>
                    )}
                    <p className="text-xs text-[var(--vm-text-muted)] mt-1">
                      {memberNameById.get(med.member_id) ?? 'Family'} ·{' '}
                      {MEDICINE_FORM_LABEL[med.form] ?? med.form}
                    </p>
                  </div>
                </div>

                <div className="flex gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(med)}
                    className="min-w-10 min-h-10 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-600 cursor-pointer"
                    aria-label={`Edit ${med.brand_name}`}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(med)}
                    className="min-w-10 min-h-10 rounded-lg border border-rose-200 hover:bg-rose-50 flex items-center justify-center text-rose-600 cursor-pointer"
                    aria-label={`Delete ${med.brand_name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {med.condition_tag && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] text-xs font-medium">
                    {med.condition_tag}
                  </span>
                )}
                {[...med.timing]
                  .sort((a, b) => timingRank[a] - timingRank[b])
                  .map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[var(--vm-emerald-bg)] border border-[var(--vm-emerald-border)] text-[var(--vm-emerald-fg)] text-xs font-medium capitalize"
                    >
                      {t === 'morning' ? (
                        <Sun className="w-3 h-3" aria-hidden="true" />
                      ) : t === 'afternoon' ? (
                        <Sunset className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <Moon className="w-3 h-3" aria-hidden="true" />
                      )}
                      {t}
                    </span>
                  ))}
                {med.food_note !== 'none' && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-[var(--vm-amber-bg)] border border-[var(--vm-amber-border)] text-[var(--vm-amber-fg)] text-xs font-medium">
                    {FOOD_NOTE_LABEL[med.food_note]}
                  </span>
                )}
              </div>

              {med.notes && <p className="text-xs text-slate-600">{med.notes}</p>}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => void handleToggleActive(med)}
                  className={`min-h-10 text-xs font-medium px-3 py-1.5 rounded-lg border cursor-pointer ${
                    med.active
                      ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      : 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
                  }`}
                >
                  {med.active ? 'Mark as Stopped' : 'Taking Again'}
                </button>

                {med.source_doc_id && (
                  <Link
                    to={`/documents/${med.source_doc_id}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline min-h-10"
                  >
                    View Prescription <ExternalLink className="w-3 h-3" />
                  </Link>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
