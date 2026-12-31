import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckSquare,
  FileText,
  Globe,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Search,
  Share2,
  Users,
  X,
} from 'lucide-react';
import { DocumentCard } from '../components/DocumentCard';
import { ShareModal } from '../components/ShareModal';
import { useToast } from '../components/ToastProvider';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { DOC_TYPE_SHORT, MAX_FILE_SIZE_BYTES } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import {
  fetchAccountProfiles,
  fetchProfileDocuments,
  getProfileDisplayName,
  uploadMyAvatar,
  upsertMyAccountProfile,
  type AccountProfile,
} from '../lib/profiles';
import { groupDocumentsByMonth } from '../lib/search';
import { inferDocVisibility, setDocumentsVisibility } from '../lib/spaces';
import { useAppBack } from '../lib/useAppBack';
import type { DocType, DocVisibility, SearchDocumentRow } from '../lib/types';

const TYPE_FILTERS: Array<{ value: DocType | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'lab', label: 'Lab' },
  { value: 'prescription', label: 'Rx' },
  { value: 'scan', label: 'Scan' },
  { value: 'discharge', label: 'Discharge' },
  { value: 'bill', label: 'Bill' },
];

export function ProfilePage() {
  const { userId: paramUserId } = useParams<{ userId: string }>();
  const { user, isAdmin, canCreateSpace } = useAuth();
  const { members, pinnedDocIds, invalidateDocuments } = useVaultCache();
  const toast = useToast();
  const goBack = useAppBack('/profiles');
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const targetUserId = paramUserId === 'me' ? user?.id ?? '' : paramUserId ?? '';
  const isMe = Boolean(user?.id && targetUserId === user.id);

  const [supported, setSupported] = useState(true);
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [docs, setDocs] = useState<SearchDocumentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Edit profile state (own profile only)
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftBio, setDraftBio] = useState('');
  const [draftShowUploads, setDraftShowUploads] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Scoped search & filter inside this profile's uploads
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<DocType | 'all'>('all');
  const [visFilter, setVisFilter] = useState<DocVisibility | 'all'>('all');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [shareTarget, setShareTarget] = useState<SearchDocumentRow | null>(null);

  const memberNameById = useMemo(
    () => new Map(members.map((m) => [m.id, m.full_name])),
    [members],
  );
  const memberAliasesById = useMemo(
    () => new Map(members.map((m) => [m.id, m.aliases ?? []])),
    [members],
  );

  const loadData = useCallback(async () => {
    if (!targetUserId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [dirRes, docRows] = await Promise.all([
        fetchAccountProfiles(),
        fetchProfileDocuments(targetUserId),
      ]);
      setSupported(dirRes.supported);
      const found = dirRes.profiles.find((p) => p.user_id === targetUserId) ?? null;
      setProfile(found);
      if (found) {
        setDraftName(found.display_name || '');
        setDraftBio(found.bio ?? '');
        setDraftShowUploads(found.show_uploads_on_profile);
      }

      const hydrated: SearchDocumentRow[] = docRows.map((d) => ({
        ...d,
        member_name: memberNameById.get(d.member_id) ?? 'Family',
        member_aliases: memberAliasesById.get(d.member_id) ?? [],
      }));
      setDocs(hydrated);
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not load this profile.'));
    } finally {
      setLoading(false);
    }
  }, [targetUserId, memberNameById, memberAliasesById]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredDocs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs.filter((d) => {
      if (typeFilter !== 'all' && d.doc_type !== typeFilter) return false;
      if (visFilter !== 'all' && inferDocVisibility(d) !== visFilter) return false;
      if (!q) return true;
      const hay = [
        d.member_name,
        ...(d.member_aliases ?? []),
        DOC_TYPE_SHORT[d.doc_type],
        d.doc_date,
        d.doctor_name,
        d.clinic_name,
        d.location,
        d.note,
        d.ai_summary,
        ...d.condition_tags,
        ...d.test_tags,
        ...d.medicine_tags.map((m) => m.name),
        ...(d.lab_values ?? []).map((lv) => `${lv.test} ${lv.value}`),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [docs, query, typeFilter, visFilter]);

  const canUseSpaceMode = canCreateSpace || Boolean(profile?.personal_space_id);

  const handleChangeVisibility = async (docIds: string[], next: DocVisibility) => {
    if (docIds.length === 0) return;
    setBulkBusy(true);
    try {
      const updated = await setDocumentsVisibility(docIds, next);
      setDocs((prev) =>
        prev.map((d) => (docIds.includes(d.id) ? { ...d, visibility: next } : d)),
      );
      setSelectedIds([]);
      setSelectMode(false);
      invalidateDocuments();
      toast({
        message: `Moved ${updated || docIds.length} ${(updated || docIds.length) === 1 ? 'report' : 'reports'} to ${
          next === 'public' ? 'Public' : next === 'space' ? 'Space' : 'Private'
        }!`,
        tone: 'success',
      });
    } catch (err) {
      toast({
        message: toFriendlyErrorMessage(err, 'Could not update visibility.'),
        tone: 'error',
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const monthGroups = useMemo(() => groupDocumentsByMonth(filteredDocs), [filteredDocs]);

  const handleAvatarPick = async (file: File | undefined) => {
    if (!file || !user?.id || !user.email || !profile) return;
    if (file.size > MAX_FILE_SIZE_BYTES) {
      toast({ message: 'Please pick a photo smaller than 15 MB.', tone: 'error' });
      return;
    }
    setUploadingAvatar(true);
    try {
      const avatarPath = await uploadMyAvatar(user.id, file);
      await upsertMyAccountProfile({
        userId: user.id,
        email: user.email,
        displayName: draftName || getProfileDisplayName(profile),
        bio: profile.bio,
        avatarPath,
        showUploadsOnProfile: profile.show_uploads_on_profile,
      });
      setProfile((prev) => (prev ? { ...prev, avatar_path: avatarPath } : prev));
      toast({ message: 'Profile photo updated!', tone: 'success' });
    } catch (err) {
      toast({ message: toFriendlyErrorMessage(err, 'Could not upload photo.'), tone: 'error' });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.id || !user.email || !draftName.trim()) return;
    setSavingProfile(true);
    setError(null);
    try {
      await upsertMyAccountProfile({
        userId: user.id,
        email: user.email,
        displayName: draftName,
        bio: draftBio || null,
        showUploadsOnProfile: draftShowUploads,
      });
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              display_name: draftName.trim(),
              bio: draftBio.trim() || null,
              show_uploads_on_profile: draftShowUploads,
            }
          : prev,
      );
      setEditing(false);
      toast({ message: 'Profile saved!', tone: 'success' });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not save profile.'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCopyProfileLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast({ message: 'Profile link copied!', tone: 'success' });
    } catch {
      toast({ message: 'Could not copy link.', tone: 'error' });
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
      </div>
    );
  }

  if (!supported) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={goBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 space-y-2 text-xs text-amber-900">
          <div className="font-semibold text-sm flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
            Account Profiles aren&apos;t turned on yet
          </div>
          <p className="leading-relaxed">
            {isAdmin
              ? 'Run one quick SQL migration in Supabase to turn on Account Profiles, avatars, and profile upload search.'
              : 'Ask the family admin to finish turning on Account Profiles.'}
          </p>
          {isAdmin && (
            <details>
              <summary className="cursor-pointer font-semibold">Admin setup info</summary>
              <p className="mt-1.5">
                Run{' '}
                <code className="px-1.5 py-0.5 rounded bg-white/80">
                  supabase/migrations/0010_account_profiles.sql
                </code>{' '}
                in your Supabase SQL Editor.
              </p>
            </details>
          )}
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={goBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Accounts
        </button>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Account profile not found.
        </div>
      </div>
    );
  }

  const displayName = getProfileDisplayName(profile);
  const hidesFromOthers = !profile.show_uploads_on_profile && !isMe;

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={goBack}
          className="w-10 h-10 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
          aria-label="Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => void handleCopyProfileLink()}
          className="min-h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Share2 className="w-3.5 h-3.5" aria-hidden="true" /> Copy Link
        </button>
      </div>

      {/* Profile Header Card */}
      <section className="rounded-3xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-5 sm:p-6 shadow-[var(--vm-card-shadow)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="relative w-fit shrink-0">
            <UserAvatar
              profile={profile}
              seedId={profile.user_id || profile.email}
              name={displayName}
              size="xl"
            />
            {isMe && (
              <>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handleAvatarPick(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarInputRef.current?.click()}
                  className="absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-teal-700 hover:bg-teal-800 text-white border-2 border-[var(--vm-surface)] flex items-center justify-center cursor-pointer shadow-xs disabled:opacity-60"
                  aria-label="Change profile picture"
                  title="Change profile picture"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 break-words">
                {displayName}
              </h1>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  profile.role === 'admin'
                    ? 'bg-teal-50 border-teal-200 text-teal-800'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                {profile.role === 'admin' ? 'Admin' : 'Family'}
              </span>
            </div>
            {profile.bio && <p className="text-sm text-slate-600">{profile.bio}</p>}
            <p className="text-xs text-slate-500 break-all">{profile.email}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isMe && (
              <>
                <button
                  type="button"
                  onClick={() => setEditing((v) => !v)}
                  className="min-h-11 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {editing ? <X className="w-4 h-4" /> : <Pencil className="w-4 h-4" />}
                  {editing ? 'Cancel' : 'Edit Profile'}
                </button>
                <Link
                  to="/upload"
                  className="min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" /> Add Report
                </Link>
              </>
            )}
          </div>
        </div>

        {/* Own Profile Privacy Summary */}
        {isMe && !editing && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span>
              {profile.show_uploads_on_profile
                ? 'Family Vault uploads appear on your profile for family to search. Private Space & Only me reports always stay hidden.'
                : 'Your profile uploads are hidden from other family members (except inside shared private spaces).'}
            </span>
            <Link
              to="/settings?section=family"
              className="font-semibold text-teal-700 hover:underline shrink-0"
            >
              Manage Spaces
            </Link>
          </div>
        )}

        {/* Inline Edit Profile Form */}
        {isMe && editing && (
          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            className="pt-4 border-t border-slate-100 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">Full Name</span>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Relation / Short Bio (optional)
                </span>
                <input
                  type="text"
                  maxLength={200}
                  value={draftBio}
                  onChange={(e) => setDraftBio(e.target.value)}
                  placeholder="e.g. Papa · Bhubaneswar"
                  className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
                />
              </label>
            </div>

            <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draftShowUploads}
                onChange={(e) => setDraftShowUploads(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-teal-700 shrink-0"
              />
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-900">
                  Show my Family Vault uploads on my profile
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Let other family members browse and search reports you upload to the main Family
                  Vault. Reports inside Private Spaces or marked <strong>Only me</strong> are
                  always kept private.
                </p>
              </div>
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="min-h-11 px-4 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProfile || !draftName.trim()}
                className="min-h-11 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {savingProfile ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                Save Profile
              </button>
            </div>
          </form>
        )}
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Uploaded Documents & Scoped Search */}
      {hidesFromOthers && docs.length === 0 ? (
        <section className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
          <Lock className="w-9 h-9 text-slate-400 mx-auto" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">
            {displayName} keeps their profile uploads private
          </h2>
          <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
            You&apos;ll only see reports they explicitly share with you or inside a shared Private
            Space.
          </p>
        </section>
      ) : (
        <section className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-teal-700" aria-hidden="true" />
              Uploaded by {isMe ? 'You' : displayName} ({filteredDocs.length})
            </h2>
            {isMe && docs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectMode((v) => !v);
                  setSelectedIds([]);
                }}
                className={`min-h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  selectMode
                    ? 'border-teal-700 bg-teal-50 text-teal-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
                {selectMode ? 'Cancel' : 'Select'}
              </button>
            )}
          </div>

          {isMe && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {(
                [
                  { id: 'all', label: 'All modes' },
                  { id: 'public', label: 'Public' },
                  { id: 'space', label: 'Space' },
                  { id: 'private', label: 'Private' },
                ] as const
              ).map((m) => {
                const active = visFilter === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setVisFilter(m.id)}
                    className={`shrink-0 min-h-9 px-3 rounded-full border text-xs font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="space-y-2.5">
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search reports uploaded by ${isMe ? 'you' : displayName}…`}
                aria-label="Search uploaded reports on this profile"
                className="w-full min-h-11 rounded-2xl border border-slate-200 bg-white pl-10 pr-4 text-sm"
              />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {TYPE_FILTERS.map((f) => {
                const active = typeFilter === f.value;
                return (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => setTypeFilter(f.value)}
                    className={`shrink-0 min-h-9 px-3 rounded-full border text-xs font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredDocs.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">
                {query || typeFilter !== 'all'
                  ? 'No matching reports on this profile.'
                  : isMe
                    ? 'You have not uploaded any reports yet.'
                    : `No shared reports uploaded by ${displayName} yet.`}
              </p>
              {(query || typeFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setTypeFilter('all');
                  }}
                  className="min-h-10 px-4 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {monthGroups.map((group) => (
                <div key={group.key} className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {group.label}
                    </h3>
                    <div className="h-px flex-1 bg-slate-200" />
                  </div>
                  <div className="space-y-3">
                    {group.docs.map((doc) => (
                      <DocumentCard
                        key={doc.id}
                        doc={doc}
                        isOfflineSaved={pinnedDocIds.has(doc.id)}
                        selectable={isMe && selectMode}
                        selected={selectedIds.includes(doc.id)}
                        onToggleSelect={(id) =>
                          setSelectedIds((prev) =>
                            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                          )
                        }
                        onShare={(target) => setShareTarget(target)}
                        onChangeVisibility={
                          isMe && !selectMode
                            ? (target, next) => void handleChangeVisibility([target.id], next)
                            : undefined
                        }
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Bulk Visibility Action Bar (Your Profile) */}
      {isMe && selectMode && filteredDocs.length > 0 && (
        <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-900 tabular-nums">
              {selectedIds.length} selected
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedIds.length === filteredDocs.length ? [] : filteredDocs.map((d) => d.id),
                )
              }
              className="font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              {selectedIds.length === filteredDocs.length ? 'Clear' : 'All'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={bulkBusy || selectedIds.length === 0}
              onClick={() => void handleChangeVisibility(selectedIds, 'public')}
              className="min-h-10 px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Globe className="w-3.5 h-3.5" aria-hidden="true" /> Public
            </button>
            {canUseSpaceMode && (
              <button
                type="button"
                disabled={bulkBusy || selectedIds.length === 0}
                onClick={() => void handleChangeVisibility(selectedIds, 'space')}
                className="min-h-10 px-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" /> Space
              </button>
            )}
            <button
              type="button"
              disabled={bulkBusy || selectedIds.length === 0}
              onClick={() => void handleChangeVisibility(selectedIds, 'private')}
              className="min-h-10 px-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" /> Private
            </button>
          </div>
        </div>
      )}

      <ShareModal
        open={Boolean(shareTarget)}
        docs={shareTarget ? [shareTarget] : []}
        memberNameById={memberNameById}
        onClose={() => setShareTarget(null)}
      />
    </div>
  );
}
