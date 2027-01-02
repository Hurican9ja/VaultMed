import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, ChevronRight, GitMerge, Loader2, Pencil, Pin, Plus, Stethoscope, Trash2, Upload, Users, X } from 'lucide-react';
import { useConfirm } from '../components/ConfirmDialog';
import { StringTagInput } from '../components/TagInput';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { DEFAULT_CONDITION_CHIPS } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
import { getHomePins, PIN_CHANGE_EVENT, togglePinnedMember } from '../lib/pins';
import { fetchAccountProfiles, getProfileDisplayName } from '../lib/profiles';
import { supabase } from '../lib/supabase';
import { isMissingDeletedAtError } from '../lib/trash';
import type { Member } from '../lib/types';
import { memberFormSchema } from '../lib/validation';

interface MemberFormState {
  full_name: string;
  aliases: string[];
  conditions: string[];
  notes: string;
}

const EMPTY_FORM: MemberFormState = {
  full_name: '',
  aliases: [],
  conditions: [],
  notes: '',
};

export function MembersPage() {
  const confirm = useConfirm();
  const toast = useToast();
  const { user, isAdmin } = useAuth();
  const {
    members,
    medicines,
    activeSpaceId,
    spacesSupported,
    loadingMembers,
    upsertMemberLocal,
    removeMemberLocal,
    refreshMembers,
    invalidateDocuments,
  } = useVaultCache();
  const formRef = useRef<HTMLFormElement>(null);
  const [docCounts, setDocCounts] = useState<Record<string, number>>({});
  const [creatorNames, setCreatorNames] = useState<Record<string, string>>({});
  const [mergeSource, setMergeSource] = useState<Member | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [merging, setMerging] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<MemberFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [homePins, setHomePins] = useState(() => getHomePins(user?.id));
  const loading = loadingMembers && members.length === 0;

  useEffect(() => {
    const sync = () => setHomePins(getHomePins(user?.id));
    sync();
    window.addEventListener(PIN_CHANGE_EVENT, sync);
    return () => window.removeEventListener(PIN_CHANGE_EVENT, sync);
  }, [user?.id]);

  const loadCounts = async () => {
    let docsRes = await supabase
      .from('documents')
      .select('member_id')
      .is('deleted_at', null);
    if (docsRes.error && isMissingDeletedAtError(docsRes.error)) {
      docsRes = await supabase.from('documents').select('member_id');
    }
    const counts: Record<string, number> = {};
    for (const row of docsRes.data ?? []) {
      const id = (row as { member_id: string }).member_id;
      counts[id] = (counts[id] ?? 0) + 1;
    }
    setDocCounts(counts);
  };

  useEffect(() => {
    void loadCounts();
    void fetchAccountProfiles()
      .then(({ profiles }) => {
        const map: Record<string, string> = {};
        for (const p of profiles) {
          if (p.user_id) map[p.user_id] = getProfileDisplayName(p);
        }
        setCreatorNames(map);
      })
      .catch(() => undefined);
  }, []);

  const mergeTargets = useMemo(
    () => (mergeSource ? members.filter((m) => m.id !== mergeSource.id) : []),
    [members, mergeSource],
  );

  const handleMerge = async () => {
    if (!mergeSource || !mergeTargetId) return;
    setMerging(true);
    try {
      const { data, error: mergeErr } = await supabase.rpc('merge_duplicate_members', {
        p_source_id: mergeSource.id,
        p_target_id: mergeTargetId,
      });
      if (mergeErr) throw mergeErr;
      const res = (data ?? {}) as { docs_moved?: number; meds_moved?: number };
      toast({
        message: `Merged ${mergeSource.full_name} (${res.docs_moved ?? 0} reports, ${res.meds_moved ?? 0} meds moved).`,
        tone: 'success',
      });
      removeMemberLocal(mergeSource.id);
      setMergeSource(null);
      setMergeTargetId('');
      await Promise.all([refreshMembers(), loadCounts(), invalidateDocuments()]);
    } catch (err) {
      toast({ message: toFriendlyErrorMessage(err, 'Could not merge profiles.'), tone: 'error' });
    } finally {
      setMerging(false);
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError(null);
    setShowForm(true);
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const openEdit = (member: Member) => {
    setEditingId(member.id);
    setForm({
      full_name: member.full_name,
      aliases: member.aliases ?? [],
      conditions: member.conditions ?? [],
      notes: member.notes ?? '',
    });
    setError(null);
    setShowForm(true);
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = memberFormSchema.safeParse({
      full_name: form.full_name,
      aliases: form.aliases,
      conditions: form.conditions,
      notes: form.notes.trim() || null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid profile details');
      return;
    }

    setSaving(true);
    const basePayload = {
      full_name: parsed.data.full_name,
      aliases: parsed.data.aliases,
      conditions: parsed.data.conditions,
      notes: parsed.data.notes ?? null,
    };
    const payload =
      !editingId && spacesSupported && activeSpaceId
        ? { ...basePayload, space_id: activeSpaceId }
        : basePayload;

    let res = editingId
      ? await supabase.from('members').update(basePayload).eq('id', editingId).select('*').single()
      : await supabase.from('members').insert(payload).select('*').single();

    if (res.error && res.error.message.toLowerCase().includes('space_id')) {
      res = editingId
        ? await supabase.from('members').update(basePayload).eq('id', editingId).select('*').single()
        : await supabase.from('members').insert(basePayload).select('*').single();
    }

    setSaving(false);
    if (res.error) {
      setError(toFriendlyErrorMessage(res.error, 'Could not save this person.'));
      return;
    }

    if (res.data) {
      upsertMemberLocal(res.data as Member);
    } else {
      await refreshMembers().catch(() => {});
    }

    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
    toast({
      message: editingId ? `Updated ${payload.full_name}.` : `Added ${payload.full_name}.`,
      tone: 'success',
    });
    await loadCounts();
  };

  const handleDelete = async (member: Member) => {
    const count = docCounts[member.id] ?? 0;
    if (count > 0) {
      setError(`Cannot delete ${member.full_name} because ${count} document(s) are linked.`);
      return;
    }
    const ok = await confirm({
      title: `Delete ${member.full_name}?`,
      message: 'This family profile will be removed.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;

    const { error: delError } = await supabase.from('members').delete().eq('id', member.id);
    if (delError) {
      setError(toFriendlyErrorMessage(delError, 'Could not remove this person.'));
      return;
    }
    removeMemberLocal(member.id);
    toast({ message: `Deleted ${member.full_name}.`, tone: 'info' });
    await loadCounts();
  };

  return (
    <div className="space-y-5">
      {/* Vibrant Family Hero */}
      <header className="rounded-3xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-5 sm:p-6 shadow-[var(--vm-card-shadow)] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-[var(--vm-surface)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] flex items-center justify-center shrink-0 shadow-xs">
            <Users className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--vm-text)] leading-tight">
              Family
            </h1>
            <p className="text-xs sm:text-sm text-[var(--vm-text-secondary)] mt-0.5">
              Patient Health Cards track whose report it is; Accounts show who uploaded it.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-xl border border-[var(--vm-accent-border)] bg-[var(--vm-surface)] p-1">
            <span className="min-h-9 px-3.5 rounded-lg bg-[var(--vm-accent-soft)] text-[var(--vm-accent-fg)] text-xs font-semibold inline-flex items-center whitespace-nowrap">
              Health Cards
            </span>
            <Link
              to="/profiles"
              className="min-h-9 px-3.5 rounded-lg text-xs font-medium text-[var(--vm-text-muted)] hover:text-[var(--vm-text)] inline-flex items-center whitespace-nowrap"
            >
              Accounts
            </Link>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="min-h-11 px-4 rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shadow-xs whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" /> Add Person
          </button>
        </div>
      </header>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {showForm && (
        <form
          ref={formRef}
          onSubmit={(e) => void handleSubmit(e)}
          className="bg-white rounded-2xl border border-teal-200 shadow-xs p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              {editingId ? 'Edit Person' : 'Add a Family Member'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-w-10 min-h-10 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-slate-800">Full Name *</span>
            <input
              type="text"
              required
              value={form.full_name}
              onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
              placeholder="e.g. Rohan Sharma"
              className="w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            />
          </label>

          <StringTagInput
            label="Other Names / Nicknames"
            placeholder="e.g. Papa, Dad, Baba"
            values={form.aliases}
            onChange={(aliases) => setForm((f) => ({ ...f, aliases }))}
            helperText="Searching any nickname will find all reports for this person."
          />

          <StringTagInput
            label="Health Conditions (optional)"
            placeholder="e.g. Sugar, BP, Eyes"
            values={form.conditions}
            suggestions={DEFAULT_CONDITION_CHIPS}
            onChange={(conditions) => setForm((f) => ({ ...f, conditions }))}
          />

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-slate-800">Important Info (optional)</span>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g. Blood group, allergies, regular hospital"
              className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            />
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-11 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {editingId ? 'Save Changes' : 'Add Person'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
        </div>
      ) : members.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-medium text-slate-700">No family members added yet.</p>
          <p className="text-xs text-slate-500">Tap &ldquo;Add Person&rdquo; to start.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {members.map((member) => {
            const count = docCounts[member.id] ?? 0;
            const medCount = medicines.filter((m) => m.member_id === member.id && m.active).length;
            return (
              <div
                key={member.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/members/${member.id}`} className="min-w-0 flex-1 group flex items-center gap-3">
                    <span
                      className={`w-10 h-10 rounded-full border text-xs font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(
                        member.id,
                      )}`}
                      aria-hidden="true"
                    >
                      {getMemberInitials(member.full_name)}
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-slate-900 text-base group-hover:text-teal-700 transition-colors inline-flex items-center gap-1.5 max-w-full">
                        <span className="truncate">{member.full_name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[12px] font-medium shrink-0 ${
                            member.linked_user_id && member.linked_user_id === user?.id
                              ? 'bg-[var(--vm-accent-soft)] text-[var(--vm-accent-text)]'
                              : 'bg-[var(--vm-subtle)] text-[var(--vm-text-muted)]'
                          }`}
                        >
                          {member.linked_user_id
                            ? member.linked_user_id === user?.id
                              ? 'You'
                              : 'Claimed'
                            : member.created_by && creatorNames[member.created_by]
                              ? `Managed by ${creatorNames[member.created_by]}`
                              : member.created_by === user?.id
                                ? 'Managed by you'
                                : 'Managed'}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-teal-700 shrink-0" aria-hidden="true" />
                      </h3>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {count} {count === 1 ? 'report' : 'reports'} · {medCount}{' '}
                        {medCount === 1 ? 'med' : 'meds'}
                      </p>
                    </div>
                  </Link>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const res = togglePinnedMember(user?.id, member.id);
                        setHomePins(res.pins);
                        toast({
                          message: res.pinned
                            ? `Pinned ${member.full_name} to Home.`
                            : `Unpinned ${member.full_name} from Home.`,
                          tone: 'info',
                        });
                      }}
                      aria-pressed={homePins.memberIds.includes(member.id)}
                      aria-label={
                        homePins.memberIds.includes(member.id)
                          ? `Unpin ${member.full_name} from Home`
                          : `Pin ${member.full_name} to Home`
                      }
                      title={
                        homePins.memberIds.includes(member.id)
                          ? 'Unpin from Home'
                          : 'Pin to Home'
                      }
                      className={`min-w-10 min-h-10 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                        homePins.memberIds.includes(member.id)
                          ? 'border-teal-300 bg-teal-50 text-teal-800'
                          : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                      }`}
                    >
                      <Pin className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(member)}
                      className="min-w-10 min-h-10 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-600 cursor-pointer"
                      aria-label={`Edit ${member.full_name}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={count > 0}
                      onClick={() => void handleDelete(member)}
                      className="min-w-10 min-h-10 rounded-lg border border-rose-200 hover:bg-rose-50 flex items-center justify-center text-rose-600 disabled:opacity-30 cursor-pointer"
                      title={count > 0 ? 'Remove saved reports first' : 'Delete person'}
                      aria-label={`Delete ${member.full_name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {member.aliases?.length > 0 && (
                  <p className="text-xs text-slate-600">
                    <span className="text-slate-400">Aliases:</span> {member.aliases.join(', ')}
                  </p>
                )}

                {member.conditions?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {member.conditions.map((c) => (
                      <span
                        key={c}
                        className="px-2.5 py-0.5 rounded-full bg-[var(--vm-subtle)] text-[var(--vm-text)] text-[12px] font-medium"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                )}

                {member.notes && <p className="text-xs text-slate-500">{member.notes}</p>}

                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <Link
                      to={`/stats/${member.id}`}
                      className="min-h-11 text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"
                    >
                      <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                      Lab Stats
                    </Link>
                    <Link
                      to={`/members/${member.id}/visit`}
                      className="min-h-11 text-xs font-medium text-slate-600 hover:text-teal-700 inline-flex items-center gap-1"
                    >
                      <Stethoscope className="w-3.5 h-3.5" aria-hidden="true" />
                      Show Doctor
                    </Link>
                    {isAdmin && members.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMergeSource(member);
                          setMergeTargetId(members.find((m) => m.id !== member.id)?.id ?? '');
                        }}
                        className="min-h-11 text-xs font-medium text-slate-600 hover:text-teal-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
                        Merge
                      </button>
                    )}
                  </div>
                  <Link
                    to={`/upload?member=${member.id}`}
                    className="min-h-11 px-3 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    Add Report
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mergeSource && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Merge duplicate profile"
        >
          <div className="bg-[var(--vm-surface)] border border-[var(--vm-border)] rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[var(--vm-text)]">Merge duplicate profile</h2>
                <p className="text-xs text-[var(--vm-text-muted)] mt-1">
                  All reports, labs, and medicines from <strong>{mergeSource.full_name}</strong> will move to the target profile. Nothing is deleted.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMergeSource(null)}
                className="min-w-9 min-h-9 rounded-lg hover:bg-[var(--vm-subtle)] flex items-center justify-center cursor-pointer"
                aria-label="Close merge dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[var(--vm-text-secondary)]">Move everything into</span>
              <select
                value={mergeTargetId}
                onChange={(e) => setMergeTargetId(e.target.value)}
                className="w-full min-h-11 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-canvas)] px-3 text-sm text-[var(--vm-text)]"
              >
                {mergeTargets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({docCounts[m.id] ?? 0} reports)
                  </option>
                ))}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMergeSource(null)}
                className="min-h-10 px-4 rounded-xl border border-[var(--vm-border)] text-xs font-semibold text-[var(--vm-text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={merging || !mergeTargetId}
                onClick={() => void handleMerge()}
                className="min-h-10 px-4 rounded-xl bg-[var(--vm-accent)] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {merging && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Merge Profiles
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
