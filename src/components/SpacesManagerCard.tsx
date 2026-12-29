import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, FolderPlus, Loader2, Lock, Search, Trash2, Users, X } from 'lucide-react';
import { useConfirm } from './ConfirmDialog';
import { useToast } from './ToastProvider';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import {
  addSpaceMember,
  createPrivateSpace,
  deleteSpace,
  fetchFamilyDirectory,
  fetchSpaceMembers,
  removeSpaceMember,
} from '../lib/spaces';
import type { FamilyDirectoryEntry, SpaceMemberRecord, SpaceRecord } from '../lib/types';

function displayPersonName(entry: FamilyDirectoryEntry): string {
  const label = (entry.label ?? '').trim();
  if (label && label.toLowerCase() !== 'family') return label;
  return entry.email;
}

function hasCustomLabel(entry: FamilyDirectoryEntry): boolean {
  const label = (entry.label ?? '').trim();
  return Boolean(label && label.toLowerCase() !== 'family');
}

function matchesMemberSearch(entry: FamilyDirectoryEntry, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    entry.email.toLowerCase().includes(q) ||
    (entry.label ?? '').toLowerCase().includes(q)
  );
}

export function SpacesManagerCard() {
  const { user, isAdmin, canCreateSpace } = useAuth();
  const { spaces, spacesSupported, activeSpaceId, setActiveSpaceId, refreshSpaces } =
    useVaultCache();
  const confirm = useConfirm();
  const toast = useToast();

  const currentEmail = (user?.email ?? '').toLowerCase();

  const [directory, setDirectory] = useState<FamilyDirectoryEntry[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  // Create form state (1-step: Name + searchable member picker)
  const [newSpaceName, setNewSpaceName] = useState('');
  const [newSpaceShareEmails, setNewSpaceShareEmails] = useState<string[]>([]);
  const [createMemberQuery, setCreateMemberQuery] = useState('');
  const [creating, setCreating] = useState(false);

  // Per-space member management (always visible inline with search)
  const [membersBySpace, setMembersBySpace] = useState<Record<string, SpaceMemberRecord[]>>({});
  const [loadingSpaceIds, setLoadingSpaceIds] = useState<Record<string, boolean>>({});
  const [spaceMemberQueries, setSpaceMemberQueries] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const otherFamilyMembers = useMemo(
    () => directory.filter((d) => d.email.toLowerCase() !== currentEmail),
    [directory, currentEmail],
  );

  const directoryByEmail = useMemo(
    () => new Map(directory.map((d) => [d.email.toLowerCase(), d])),
    [directory],
  );

  const filteredCreateMembers = useMemo(
    () => otherFamilyMembers.filter((m) => matchesMemberSearch(m, createMemberQuery)),
    [otherFamilyMembers, createMemberQuery],
  );

  const ownedPrivateSpaces = useMemo(
    () =>
      spaces.filter(
        (s) =>
          !s.is_default &&
          (s.owner_id === user?.id || s.owner_email.toLowerCase() === currentEmail),
      ),
    [spaces, user?.id, currentEmail],
  );

  useEffect(() => {
    if (!spacesSupported) return;
    setLoadingDirectory(true);
    void fetchFamilyDirectory()
      .then(setDirectory)
      .finally(() => setLoadingDirectory(false));
  }, [spacesSupported]);

  const loadMembersForSpace = useCallback(async (spaceId: string) => {
    setLoadingSpaceIds((prev) => ({ ...prev, [spaceId]: true }));
    try {
      const list = await fetchSpaceMembers(spaceId);
      setMembersBySpace((prev) => ({ ...prev, [spaceId]: list }));
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not load who this space is shared with.'));
    } finally {
      setLoadingSpaceIds((prev) => ({ ...prev, [spaceId]: false }));
    }
  }, []);

  useEffect(() => {
    if (!spacesSupported) return;
    for (const s of ownedPrivateSpaces) {
      if (!membersBySpace[s.id] && !loadingSpaceIds[s.id]) {
        void loadMembersForSpace(s.id);
      }
    }
  }, [spacesSupported, ownedPrivateSpaces, membersBySpace, loadingSpaceIds, loadMembersForSpace]);

  if (!spacesSupported) {
    return (
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2 text-xs text-amber-900">
        <div className="font-semibold text-sm flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
          Private Family Spaces aren&apos;t turned on yet
        </div>
        <p className="leading-relaxed">
          {isAdmin
            ? 'Turn this on once in Supabase to let approved family members create their own private spaces and pick who can see their uploads.'
            : 'Ask the family admin if you need a private space for your own records.'}
        </p>
        {isAdmin && (
          <details className="pt-1">
            <summary className="cursor-pointer font-semibold">Admin setup info</summary>
            <p className="mt-1.5 leading-relaxed">
              Run{' '}
              <code className="px-1.5 py-0.5 rounded bg-white/80">
                supabase/migrations/0007_private_spaces.sql
              </code>{' '}
              once in your Supabase SQL Editor.
            </p>
          </details>
        )}
      </section>
    );
  }

  const toggleNewShareEmail = (email: string) => {
    const clean = email.toLowerCase();
    setNewSpaceShareEmails((prev) =>
      prev.includes(clean) ? prev.filter((e) => e !== clean) : [...prev, clean],
    );
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.id || !user.email || !newSpaceName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const created = await createPrivateSpace({
        name: newSpaceName,
        ownerId: user.id,
        ownerEmail: user.email,
      });

      if (newSpaceShareEmails.length > 0) {
        await Promise.all(
          newSpaceShareEmails.map((email) =>
            addSpaceMember({
              spaceId: created.id,
              email,
              role: 'viewer',
              addedBy: user.id,
            }),
          ),
        );
      }

      await refreshSpaces();
      await loadMembersForSpace(created.id);
      setActiveSpaceId(created.id);
      setNewSpaceName('');
      setCreateMemberQuery('');
      const sharedCount = newSpaceShareEmails.length;
      setNewSpaceShareEmails([]);
      toast({
        message:
          sharedCount > 0
            ? `Created "${created.name}" and shared with ${sharedCount} ${sharedCount === 1 ? 'person' : 'people'}!`
            : `Created private space "${created.name}" (only you can see it for now).`,
        tone: 'success',
      });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not create private space.'));
    } finally {
      setCreating(false);
    }
  };

  const handleToggleSpaceMember = async (
    space: SpaceRecord,
    email: string,
    currentlyShared: boolean,
  ) => {
    if (!user?.id) return;
    const clean = email.toLowerCase();
    const key = `${space.id}:${clean}`;
    setBusyKey(key);
    setError(null);
    try {
      if (currentlyShared) {
        await removeSpaceMember(space.id, clean);
        setMembersBySpace((prev) => ({
          ...prev,
          [space.id]: (prev[space.id] ?? []).filter((m) => m.email.toLowerCase() !== clean),
        }));
      } else {
        await addSpaceMember({
          spaceId: space.id,
          email: clean,
          role: 'viewer',
          addedBy: user.id,
        });
        await loadMembersForSpace(space.id);
      }
      toast({
        message: currentlyShared
          ? `Stopped sharing "${space.name}" with ${email}.`
          : `Shared "${space.name}" with ${email}!`,
        tone: 'success',
        replaceKey: 'space-share',
      });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not update sharing.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSetMemberRole = async (
    space: SpaceRecord,
    email: string,
    role: 'viewer' | 'editor',
  ) => {
    if (!user?.id) return;
    const clean = email.toLowerCase();
    setBusyKey(`${space.id}:${clean}`);
    setError(null);
    try {
      await addSpaceMember({ spaceId: space.id, email: clean, role, addedBy: user.id });
      setMembersBySpace((prev) => ({
        ...prev,
        [space.id]: (prev[space.id] ?? []).map((m) =>
          m.email.toLowerCase() === clean ? { ...m, role } : m,
        ),
      }));
      toast({
        message: role === 'editor' ? 'They can now view & upload here.' : 'Set to view only.',
        tone: 'info',
        replaceKey: 'space-role',
      });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not update permission.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteSpace = async (space: SpaceRecord) => {
    const ok = await confirm({
      title: `Delete "${space.name}"?`,
      message:
        'Move or remove all reports and profiles inside this space first. This cannot be undone.',
      confirmLabel: 'Delete Space',
      destructive: true,
    });
    if (!ok) return;

    setBusyKey(`del:${space.id}`);
    setError(null);
    try {
      await deleteSpace(space.id);
      setMembersBySpace((prev) => {
        const next = { ...prev };
        delete next[space.id];
        return next;
      });
      await refreshSpaces();
      toast({ message: `Deleted "${space.name}".`, tone: 'info' });
    } catch (err) {
      setError(
        toFriendlyErrorMessage(
          err,
          'Make sure this space is empty (no reports or people inside) before deleting it.',
        ),
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Create Private Space + Searchable Member Picker */}
      {canCreateSpace ? (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <FolderPlus className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Create a Private Space</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Documents you upload inside a private space are shared only with the members you
                pick below.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-slate-700">Space Name</span>
              <input
                type="text"
                required
                maxLength={80}
                value={newSpaceName}
                onChange={(e) => setNewSpaceName(e.target.value)}
                placeholder="e.g. My Private Records, Parents' Reports"
                className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
              />
            </label>

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Who can see documents uploaded here?
                </span>
                {otherFamilyMembers.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setNewSpaceShareEmails(
                        newSpaceShareEmails.length === otherFamilyMembers.length
                          ? []
                          : otherFamilyMembers.map((m) => m.email.toLowerCase()),
                      )
                    }
                    className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    {newSpaceShareEmails.length === otherFamilyMembers.length
                      ? 'Only me'
                      : 'Select all'}
                  </button>
                )}
              </div>

              {/* Selected Member Chips (always visible even while searching) */}
              {newSpaceShareEmails.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {newSpaceShareEmails.map((em) => {
                    const entry = directoryByEmail.get(em);
                    return (
                      <button
                        key={em}
                        type="button"
                        onClick={() => toggleNewShareEmail(em)}
                        className="min-h-8 px-2.5 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        title={`Remove ${em}`}
                      >
                        <span className="truncate max-w-[180px]">
                          {entry ? displayPersonName(entry) : em}
                        </span>
                        <X className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Search bar by name or email */}
              {otherFamilyMembers.length > 0 && (
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={createMemberQuery}
                    onChange={(e) => setCreateMemberQuery(e.target.value)}
                    placeholder="Search by name or email…"
                    aria-label="Search family members by name or email"
                    className="w-full min-h-10 rounded-xl border border-slate-200 pl-9 pr-3 text-sm"
                  />
                </div>
              )}

              {loadingDirectory ? (
                <div className="flex items-center gap-2 text-xs text-slate-500 py-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading family members…
                </div>
              ) : otherFamilyMembers.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No other family accounts added yet — only you will see this space.
                </p>
              ) : filteredCreateMembers.length === 0 ? (
                <p className="text-xs text-slate-500 py-2 text-center">
                  No accounts match &ldquo;{createMemberQuery}&rdquo;.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                  {filteredCreateMembers.map((person) => {
                    const clean = person.email.toLowerCase();
                    const checked = newSpaceShareEmails.includes(clean);
                    return (
                      <button
                        key={clean}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => toggleNewShareEmail(clean)}
                        className={`w-full min-h-12 px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                          checked
                            ? 'border-teal-700 bg-teal-50'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 break-all sm:break-normal">
                            {displayPersonName(person)}
                          </div>
                          {hasCustomLabel(person) && (
                            <div className="text-[11px] text-slate-500 break-all">
                              {person.email}
                            </div>
                          )}
                        </div>
                        <span
                          className={`shrink-0 w-6 h-6 rounded-lg border flex items-center justify-center transition-colors ${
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
                  })}
                </div>
              )}

              <p className="text-[11px] text-slate-500">
                {newSpaceShareEmails.length === 0
                  ? 'Currently set to: Only you can see uploads in this space.'
                  : `Currently set to: Shared with ${newSpaceShareEmails.length} ${newSpaceShareEmails.length === 1 ? 'person' : 'people'} (+ you).`}
              </p>
            </div>

            <button
              type="submit"
              disabled={creating || !newSpaceName.trim()}
              className="w-full min-h-12 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderPlus className="w-4 h-4" />}
              Create Private Space
            </button>
          </form>
        </section>
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600 leading-relaxed">
          Ask the family admin to turn on <strong>Own space: ON</strong> for your account in{' '}
          <strong>Members</strong> if you want your own private space to choose who sees your
          uploads.
        </section>
      )}

      {/* 2. Your Spaces — tap to switch + searchable inline sharing */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Your Spaces ({spaces.length})</h2>
            <p className="text-xs text-slate-500">
              Tap a space to switch to it. For your private spaces, pick who sees your uploads.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {spaces.map((space) => {
            const active = space.id === activeSpaceId;
            const isOwner =
              !space.is_default &&
              (space.owner_id === user?.id || space.owner_email.toLowerCase() === currentEmail);
            const sharedList = membersBySpace[space.id] ?? [];
            const loadingList = Boolean(loadingSpaceIds[space.id]);
            const sharedMap = new Map(sharedList.map((m) => [m.email.toLowerCase(), m]));
            const spaceQuery = spaceMemberQueries[space.id] ?? '';
            const visibleMembers = otherFamilyMembers.filter((m) =>
              matchesMemberSearch(m, spaceQuery),
            );

            return (
              <div
                key={space.id}
                className={`rounded-2xl border p-3.5 space-y-3 transition-colors ${
                  active ? 'border-teal-700 bg-teal-50/70' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveSpaceId(space.id)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
                        {!space.is_default && (
                          <Lock className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                        )}
                        <span>{space.name}</span>
                      </span>
                      {active ? (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-teal-700 text-white shrink-0">
                          Active
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full border border-slate-200 bg-white text-slate-600 shrink-0">
                          Tap to switch
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {space.is_default
                        ? 'Shared with all family members'
                        : isOwner
                          ? loadingList
                            ? 'Loading who can see this…'
                            : sharedList.length === 0
                              ? 'Shared with: Only you (Private)'
                              : `Shared with: ${sharedList.length} ${sharedList.length === 1 ? 'person' : 'people'} (+ you)`
                          : `Private space · Owner: ${space.owner_email}`}
                    </div>
                  </button>

                  {isOwner && (
                    <button
                      type="button"
                      disabled={busyKey === `del:${space.id}`}
                      onClick={() => void handleDeleteSpace(space)}
                      className="shrink-0 min-w-10 min-h-10 rounded-xl border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 flex items-center justify-center cursor-pointer disabled:opacity-50"
                      aria-label={`Delete ${space.name}`}
                      title={`Delete ${space.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {isOwner && otherFamilyMembers.length > 0 && (
                  <div className="pt-2.5 border-t border-slate-200/80 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-700">
                      Members who can see uploads in &ldquo;{space.name}&rdquo;:
                    </div>

                    {otherFamilyMembers.length > 3 && (
                      <div className="relative">
                        <Search
                          className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          value={spaceQuery}
                          onChange={(e) =>
                            setSpaceMemberQueries((prev) => ({
                              ...prev,
                              [space.id]: e.target.value,
                            }))
                          }
                          placeholder="Search by name or email…"
                          aria-label={`Search members for ${space.name}`}
                          className="w-full min-h-10 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs"
                        />
                      </div>
                    )}

                    <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                      {visibleMembers.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2 text-center">
                          No accounts match &ldquo;{spaceQuery}&rdquo;.
                        </p>
                      ) : (
                        visibleMembers.map((person) => {
                          const clean = person.email.toLowerCase();
                          const membership = sharedMap.get(clean);
                          const isShared = Boolean(membership);
                          const rowBusy = busyKey === `${space.id}:${clean}`;

                          return (
                            <div
                              key={clean}
                              className={`rounded-xl border p-2.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                                isShared ? 'border-teal-300' : 'border-slate-200'
                              }`}
                            >
                              <button
                                type="button"
                                disabled={rowBusy || loadingList}
                                aria-pressed={isShared}
                                onClick={() => void handleToggleSpaceMember(space, clean, isShared)}
                                className="flex items-center gap-2.5 text-left min-w-0 flex-1 min-h-10 cursor-pointer disabled:opacity-60"
                              >
                                <span
                                  className={`shrink-0 w-6 h-6 rounded-lg border flex items-center justify-center transition-colors ${
                                    isShared
                                      ? 'bg-teal-700 border-teal-700 text-white'
                                      : 'bg-white border-slate-300'
                                  }`}
                                  aria-hidden="true"
                                >
                                  {rowBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : isShared ? (
                                    <Check className="w-3.5 h-3.5" strokeWidth={3} />
                                  ) : null}
                                </span>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 break-all sm:break-normal">
                                    {displayPersonName(person)}
                                  </div>
                                  {hasCustomLabel(person) && (
                                    <div className="text-[11px] text-slate-500 break-all">
                                      {person.email}
                                    </div>
                                  )}
                                </div>
                              </button>

                              {isShared && membership && (
                                <select
                                  aria-label={`Permission for ${displayPersonName(person)}`}
                                  disabled={rowBusy}
                                  value={membership.role === 'editor' ? 'editor' : 'viewer'}
                                  onChange={(e) =>
                                    void handleSetMemberRole(
                                      space,
                                      clean,
                                      e.target.value as 'viewer' | 'editor',
                                    )
                                  }
                                  className="min-h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium self-end sm:self-center shrink-0"
                                >
                                  <option value="viewer">Can view</option>
                                  <option value="editor">Can view &amp; upload</option>
                                </select>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          {error}
        </div>
      )}
    </div>
  );
}
