import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { FolderPlus, Loader2, Lock, Trash2, UserPlus, Users } from 'lucide-react';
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

export function SpacesManagerCard() {
  const { user, isAdmin, canCreateSpace } = useAuth();
  const { spaces, spacesSupported, activeSpaceId, setActiveSpaceId, refreshSpaces } =
    useVaultCache();
  const confirm = useConfirm();
  const toast = useToast();

  const [newSpaceName, setNewSpaceName] = useState('');
  const [creating, setCreating] = useState(false);
  const [directory, setDirectory] = useState<FamilyDirectoryEntry[]>([]);
  const [selectedSpaceId, setSelectedSpaceId] = useState<string | null>(null);
  const [spaceMembers, setSpaceMembers] = useState<SpaceMemberRecord[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'viewer' | 'editor'>('viewer');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ownedPrivateSpaces = spaces.filter(
    (s) =>
      !s.is_default &&
      (s.owner_id === user?.id ||
        s.owner_email.toLowerCase() === (user?.email ?? '').toLowerCase()),
  );

  useEffect(() => {
    if (!spacesSupported) return;
    void fetchFamilyDirectory().then(setDirectory);
  }, [spacesSupported]);

  useEffect(() => {
    if (!selectedSpaceId && ownedPrivateSpaces.length > 0) {
      setSelectedSpaceId(ownedPrivateSpaces[0]!.id);
    }
  }, [ownedPrivateSpaces, selectedSpaceId]);

  const loadMembersForSpace = useCallback(async (spaceId: string) => {
    setLoadingMembers(true);
    setError(null);
    try {
      const list = await fetchSpaceMembers(spaceId);
      setSpaceMembers(list);
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not load space members.'));
    } finally {
      setLoadingMembers(false);
    }
  }, []);

  useEffect(() => {
    if (selectedSpaceId) {
      void loadMembersForSpace(selectedSpaceId);
    } else {
      setSpaceMembers([]);
    }
  }, [selectedSpaceId, loadMembersForSpace]);

  if (!spacesSupported) {
    return (
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2 text-xs text-amber-900">
        <div className="font-semibold text-sm flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
          Private Family Spaces aren&apos;t turned on yet
        </div>
        <p className="leading-relaxed">
          {isAdmin
            ? 'Turn this on once in Supabase to let approved family members create their own private spaces and pick who can see each report.'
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
      await refreshSpaces();
      setActiveSpaceId(created.id);
      setSelectedSpaceId(created.id);
      setNewSpaceName('');
      toast({ message: `Created "${created.name}" private space!`, tone: 'success' });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not create private space.'));
    } finally {
      setCreating(false);
    }
  };

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSpaceId || !inviteEmail.trim() || !user?.id) return;
    setBusy(true);
    setError(null);
    try {
      await addSpaceMember({
        spaceId: selectedSpaceId,
        email: inviteEmail,
        role: inviteRole,
        addedBy: user.id,
      });
      setInviteEmail('');
      await loadMembersForSpace(selectedSpaceId);
      toast({ message: 'Shared space access updated!', tone: 'success' });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not share with this account.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMember = async (spaceId: string, email: string) => {
    setBusy(true);
    setError(null);
    try {
      await removeSpaceMember(spaceId, email);
      await loadMembersForSpace(spaceId);
      toast({ message: `Removed ${email} from this space.`, tone: 'info' });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not remove member.'));
    } finally {
      setBusy(false);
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

    setBusy(true);
    setError(null);
    try {
      await deleteSpace(space.id);
      if (selectedSpaceId === space.id) setSelectedSpaceId(null);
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
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Create Private Space */}
      {canCreateSpace ? (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <FolderPlus className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Create a Private Space</h2>
              <p className="text-xs text-slate-500">
                Only you and the accounts you choose can view reports inside it.
              </p>
            </div>
          </div>
          <form onSubmit={(e) => void handleCreate(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              required
              maxLength={80}
              value={newSpaceName}
              onChange={(e) => setNewSpaceName(e.target.value)}
              placeholder="e.g. Personal Records, Parents' Care"
              className="flex-1 min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
            />
            <button
              type="submit"
              disabled={creating}
              className="min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderPlus className="w-4 h-4" />}
              Create Space
            </button>
          </form>
        </section>
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600 leading-relaxed">
          Ask the family admin to turn on <strong>Can create own space</strong> for your account if
          you want your own private space.
        </section>
      )}

      {/* Spaces You Can Access */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Your Spaces ({spaces.length})</h2>
            <p className="text-xs text-slate-500">Tap any space to switch to it.</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {spaces.map((space) => {
            const active = space.id === activeSpaceId;
            return (
              <button
                key={space.id}
                type="button"
                onClick={() => {
                  setActiveSpaceId(space.id);
                  if (!space.is_default) setSelectedSpaceId(space.id);
                }}
                className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                  active
                    ? 'border-teal-700 bg-teal-50'
                    : 'border-slate-200 bg-white hover:border-teal-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 truncate inline-flex items-center gap-1.5">
                    {!space.is_default && <Lock className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />}
                    <span className="truncate">{space.name}</span>
                  </span>
                  {active && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-teal-700 text-white shrink-0">
                      Active
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {space.is_default ? 'Shared with all family' : `Owner: ${space.owner_email}`}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Manage Sharing for Owned Private Spaces */}
      {ownedPrivateSpaces.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Share a Private Space</h3>
              <p className="text-xs text-slate-500">
                Choose which family accounts can view or upload in this space.
              </p>
            </div>
            {ownedPrivateSpaces.length > 1 && (
              <select
                value={selectedSpaceId ?? ''}
                onChange={(e) => setSelectedSpaceId(e.target.value)}
                className="min-h-10 rounded-xl border border-slate-200 px-3 text-xs font-medium bg-white"
              >
                {ownedPrivateSpaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {selectedSpaceId && (
            <>
              <form
                onSubmit={(e) => void handleInvite(e)}
                className="grid grid-cols-1 sm:grid-cols-[1fr_120px_auto] gap-2"
              >
                <input
                  list="vaultmed-family-directory"
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Pick or type family email"
                  className="min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
                />
                <datalist id="vaultmed-family-directory">
                  {directory
                    .filter((d) => d.email.toLowerCase() !== (user?.email ?? '').toLowerCase())
                    .map((d) => (
                      <option key={d.email} value={d.email}>
                        {d.label ?? d.email}
                      </option>
                    ))}
                </datalist>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as 'viewer' | 'editor')}
                  className="min-h-11 rounded-xl border border-slate-200 px-2.5 text-sm bg-white"
                >
                  <option value="viewer">Can view</option>
                  <option value="editor">Can edit</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <UserPlus className="w-4 h-4" /> Share
                </button>
              </form>

              {loadingMembers ? (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading shared accounts…
                </div>
              ) : spaceMembers.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Currently <strong>only you</strong> can see this space.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                  {spaceMembers.map((m) => (
                    <div
                      key={m.email}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-white"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">{m.email}</div>
                        <div className="text-[11px] text-slate-500">
                          {m.role === 'editor' ? 'Can view & upload' : 'View only'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRemoveMember(selectedSpaceId, m.email)}
                        className="min-h-11 px-3 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-medium cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {(() => {
                const spaceObj = ownedPrivateSpaces.find((s) => s.id === selectedSpaceId);
                if (!spaceObj) return null;
                return (
                  <div className="pt-2 border-t border-slate-100 flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteSpace(spaceObj)}
                      className="min-h-10 px-3 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete &ldquo;{spaceObj.name}&rdquo;
                    </button>
                  </div>
                );
              })()}
            </>
          )}
        </section>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          {error}
        </div>
      )}
    </div>
  );
}
