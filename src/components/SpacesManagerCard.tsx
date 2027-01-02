import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Globe, Loader2, Lock, Search, Users, X } from 'lucide-react';
import { useToast } from './ToastProvider';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import {
  fetchAccountProfiles,
  getProfileDisplayName,
  matchesProfileSearch,
  type AccountProfile,
} from '../lib/profiles';
import { fetchMyUploadModeState, setMyUploadMode } from '../lib/spaces';
import { UserAvatar } from './UserAvatar';
import type { DocVisibility } from '../lib/types';

/**
 * Clean 3-Mode Privacy & Space Card:
 *  - Public (Default): everyone on VaultMed sees your uploads
 *  - Space (Admin permission required): only you + the members you pick
 *  - Private: only you (nobody else on VaultMed)
 */
export function SpacesManagerCard() {
  const { user, isAdmin, canCreateSpace } = useAuth();
  const { invalidateDocuments, refreshSpaces } = useVaultCache();
  const toast = useToast();

  const userId = user?.id ?? null;
  const currentEmail = (user?.email ?? '').toLowerCase();

  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [activeMode, setActiveMode] = useState<DocVisibility>('private');
  const [draftMode, setDraftMode] = useState<DocVisibility>('private');
  const [hasExistingPersonalSpace, setHasExistingPersonalSpace] = useState(false);
  const [spaceMembers, setSpaceMembers] = useState<string[]>([]);
  const [savedSpaceMembers, setSavedSpaceMembers] = useState<string[]>([]);
  const [uploadCount, setUploadCount] = useState(0);
  const [applyExisting, setApplyExisting] = useState(true);

  const [directory, setDirectory] = useState<AccountProfile[]>([]);
  const [memberQuery, setMemberQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const [modeState, dirRes] = await Promise.all([
        fetchMyUploadModeState(userId),
        fetchAccountProfiles(),
      ]);
      setSupported(modeState.supported);
      setActiveMode(modeState.mode);
      setDraftMode(modeState.mode);
      setHasExistingPersonalSpace(Boolean(modeState.personalSpaceId));
      setSpaceMembers(modeState.spaceMembers);
      setSavedSpaceMembers(modeState.spaceMembers);
      setUploadCount(modeState.uploadCount);
      setDirectory(dirRes.profiles);
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not load your privacy settings.'));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const otherPeople = useMemo(
    () => directory.filter((p) => p.email.toLowerCase() !== currentEmail),
    [directory, currentEmail],
  );

  const byEmail = useMemo(
    () => new Map(directory.map((p) => [p.email.toLowerCase(), p])),
    [directory],
  );

  const filteredPeople = useMemo(
    () => otherPeople.filter((p) => matchesProfileSearch(p, memberQuery)),
    [otherPeople, memberQuery],
  );

  const canUseSpaceMode = canCreateSpace || hasExistingPersonalSpace;

  const membersChanged = useMemo(() => {
    if (spaceMembers.length !== savedSpaceMembers.length) return true;
    const saved = new Set(savedSpaceMembers);
    return spaceMembers.some((e) => !saved.has(e));
  }, [spaceMembers, savedSpaceMembers]);

  const hasChanges = draftMode !== activeMode || (draftMode === 'space' && membersChanged);

  const toggleMember = (email: string) => {
    const clean = email.toLowerCase();
    setSpaceMembers((prev) =>
      prev.includes(clean) ? prev.filter((e) => e !== clean) : [...prev, clean],
    );
  };

  const handleSave = async () => {
    if (!userId) return;
    setSaving(true);
    setError(null);
    try {
      const modeChanged = draftMode !== activeMode;
      const res = await setMyUploadMode({
        mode: draftMode,
        spaceMembers: draftMode === 'space' ? spaceMembers : savedSpaceMembers,
        applyExisting: modeChanged ? applyExisting : false,
      });
      setActiveMode(res.mode);
      setSavedSpaceMembers(draftMode === 'space' ? [...spaceMembers] : savedSpaceMembers);
      setHasExistingPersonalSpace(Boolean(res.personal_space_id));
      await refreshSpaces();
      invalidateDocuments();

      const updatedMsg =
        res.updated_docs > 0
          ? ` Updated ${res.updated_docs} existing ${res.updated_docs === 1 ? 'report' : 'reports'}.`
          : '';
      toast({
        message:
          res.mode === 'public'
            ? `Uploads set to Public (everyone on VaultMed).${updatedMsg}`
            : res.mode === 'space'
              ? `Uploads set to Space (${res.member_count} ${res.member_count === 1 ? 'member' : 'members'}).${updatedMsg}`
              : `Uploads set to Private (Only me).${updatedMsg}`,
        tone: 'success',
      });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not save your privacy mode.'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
        Loading privacy settings…
      </div>
    );
  }

  if (!supported) {
    return (
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2 text-xs text-amber-900">
        <div className="font-semibold text-sm flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
          3-Mode Privacy &amp; Spaces aren&apos;t turned on yet
        </div>
        <p className="leading-relaxed">
          {isAdmin
            ? 'Run one quick SQL update in Supabase to enable Public / Space / Private modes.'
            : 'Ask the family admin to finish turning on Space privacy modes.'}
        </p>
        {isAdmin && (
          <details className="pt-1">
            <summary className="cursor-pointer font-semibold">Admin setup info</summary>
            <p className="mt-1.5 leading-relaxed">
              Run{' '}
              <code className="px-1.5 py-0.5 rounded bg-white/80">
                supabase/migrations/0011_three_mode_spaces.sql
              </code>{' '}
              once in your Supabase SQL Editor.
            </p>
          </details>
        )}
      </section>
    );
  }

  const modeOptions: Array<{
    id: DocVisibility;
    title: string;
    subtitle: string;
    icon: typeof Globe;
    locked?: boolean;
  }> = [
    {
      id: 'public',
      title: 'Public (Default)',
      subtitle: 'All reports you upload are visible to everyone on VaultMed.',
      icon: Globe,
    },
    {
      id: 'space',
      title: 'Space (Selected Members)',
      subtitle: canUseSpaceMode
        ? 'Your uploads are shared only with the members you pick below. You can still make individual reports Public from your Profile.'
        : 'Ask the family admin to turn on "Own space: ON" for your account in Members to unlock this mode.',
      icon: Users,
      locked: !canUseSpaceMode,
    },
    {
      id: 'private',
      title: 'Private (Only Me)',
      subtitle: 'All reports you upload stay hidden from everyone else — only you can open them.',
      icon: Lock,
    },
  ];

  return (
    <div className="space-y-4">
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-900">
            Default Visibility for Your Uploads
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Pick who can see reports you upload. You can override any single report later from{' '}
            <strong>Your Profile</strong>.
          </p>
        </div>

        {/* 3 Clear Radio Cards */}
        <div className="space-y-2.5" role="radiogroup" aria-label="Default upload visibility mode">
          {modeOptions.map(({ id, title, subtitle, icon: Icon, locked }) => {
            const selected = draftMode === id;
            const isCurrentActive = activeMode === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={locked}
                onClick={() => {
                  if (!locked) setDraftMode(id);
                }}
                className={`w-full text-left rounded-2xl border p-3.5 sm:p-4 flex items-start gap-3 transition-[background-color,border-color,transform] duration-[140ms] ${
                  locked
                    ? 'border-slate-200 bg-slate-50/70 opacity-65 cursor-not-allowed'
                    : selected
                      ? 'border-teal-700 bg-teal-50 ring-2 ring-teal-500/20 cursor-pointer'
                      : 'border-slate-200 bg-white hover:border-teal-300 cursor-pointer'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    selected
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{title}</span>
                    {isCurrentActive && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-semibold">
                        Active
                      </span>
                    )}
                    {locked && (
                      <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-semibold inline-flex items-center gap-1">
                        <Lock className="w-2.5 h-2.5" aria-hidden="true" /> Needs Admin
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{subtitle}</p>
                </div>
                <span
                  className={`mt-1 shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                    selected ? 'border-teal-700 bg-teal-700' : 'border-slate-300 bg-white'
                  }`}
                  aria-hidden="true"
                >
                  {selected && <span className="w-2 h-2 rounded-full bg-white" />}
                </span>
              </button>
            );
          })}
        </div>

        {/* Searchable Space Member Picker (shown whenever Space mode is selected) */}
        {draftMode === 'space' && canUseSpaceMode && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                Members in your Space ({spaceMembers.length})
              </span>
              {otherPeople.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setSpaceMembers(
                      spaceMembers.length === otherPeople.length
                        ? []
                        : otherPeople.map((p) => p.email.toLowerCase()),
                    )
                  }
                  className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  {spaceMembers.length === otherPeople.length ? 'Clear all' : 'Select all'}
                </button>
              )}
            </div>

            {spaceMembers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {spaceMembers.map((em) => {
                  const p = byEmail.get(em);
                  return (
                    <button
                      key={em}
                      type="button"
                      onClick={() => toggleMember(em)}
                      className="min-h-8 px-2.5 rounded-full bg-white border border-teal-200 text-teal-900 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span className="truncate max-w-[160px]">
                        {p ? getProfileDisplayName(p) : em}
                      </span>
                      <X className="w-3 h-3 shrink-0" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            )}

            {otherPeople.length > 0 && (
              <div className="relative">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={memberQuery}
                  onChange={(e) => setMemberQuery(e.target.value)}
                  placeholder="Search family by name or email…"
                  aria-label="Search family members for your space"
                  className="w-full min-h-10 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm"
                />
              </div>
            )}

            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
              {filteredPeople.length === 0 ? (
                <p className="text-xs text-slate-500 py-2 text-center">
                  No accounts match &ldquo;{memberQuery}&rdquo;.
                </p>
              ) : (
                filteredPeople.map((person) => {
                  const clean = person.email.toLowerCase();
                  const checked = spaceMembers.includes(clean);
                  const displayName = getProfileDisplayName(person);
                  return (
                    <button
                      key={clean}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => toggleMember(clean)}
                      className={`w-full min-h-12 px-3 py-2 rounded-xl border bg-white text-left flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                        checked ? 'border-teal-700 bg-teal-50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar
                          profile={person}
                          seedId={person.user_id || person.email}
                          name={displayName}
                          size="xs"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {displayName}
                          </div>
                          {displayName !== person.email && (
                            <div className="text-[11px] text-slate-500 break-all">
                              {person.email}
                            </div>
                          )}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 w-6 h-6 rounded-lg border flex items-center justify-center ${
                          checked
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'bg-white border-slate-300'
                        }`}
                        aria-hidden="true"
                      >
                        {checked && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Retroactive toggle when switching modes */}
        {draftMode !== activeMode && uploadCount > 0 && (
          <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 cursor-pointer">
            <input
              type="checkbox"
              checked={applyExisting}
              onChange={(e) => setApplyExisting(e.target.checked)}
              className="w-4 h-4 mt-0.5 accent-teal-700 shrink-0"
            />
            <div className="space-y-0.5 text-xs text-amber-900">
              <div className="font-semibold">
                Also move my {uploadCount} existing{' '}
                {uploadCount === 1 ? 'report' : 'reports'} to{' '}
                {draftMode === 'public'
                  ? 'Public'
                  : draftMode === 'space'
                    ? `Space (${spaceMembers.length})`
                    : 'Private'}
              </div>
              <p className="text-[11px] opacity-90">
                You can always flip individual reports back to Public or Private from Your Profile.
              </p>
            </div>
          </label>
        )}

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-slate-500">
            {uploadCount} {uploadCount === 1 ? 'report' : 'reports'} uploaded by you
          </span>
          <button
            type="button"
            disabled={saving || !hasChanges}
            onClick={() => void handleSave()}
            className="min-h-11 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {draftMode !== activeMode ? 'Save & Apply Mode' : 'Save Space Members'}
          </button>
        </div>
      </section>
    </div>
  );
}
