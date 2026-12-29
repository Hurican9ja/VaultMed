import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, UserCircle2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { updateMyDisplayName } from '../lib/spaces';
import { supabase } from '../lib/supabase';
import { useModalHistory } from '../lib/useAppBack';
import { useFocusTrap } from '../lib/useFocusTrap';
import { useToast } from './ToastProvider';

const DISMISS_KEY_PREFIX = 'vaultmed_name_prompt_dismissed_v1:';

/**
 * Friendly one-time prompt asking a newly signed-in family member to confirm
 * their full name so sharing pickers and the Members list stay easy to read
 * instead of showing raw email addresses. Never blocks the user (can skip anytime).
 */
export function ProfileNamePrompt() {
  const { user, allowlistStatus } = useAuth();
  const toast = useToast();
  const userId = user?.id ?? null;
  const email = (user?.email ?? '').toLowerCase();

  const googleName =
    typeof user?.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name.trim()
      : typeof user?.user_metadata?.name === 'string'
        ? user.user_metadata.name.trim()
        : '';

  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [name, setName] = useState(googleName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId || !email || allowlistStatus !== 'allowed') return;
    try {
      if (localStorage.getItem(`${DISMISS_KEY_PREFIX}${userId}`) === '1') return;
    } catch {
      return;
    }

    let cancelled = false;
    supabase
      .from('allowed_emails')
      .select('label')
      .eq('email', email)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const label = String((data as { label?: string | null } | null)?.label ?? '').trim();
        const needsName = !label || label.toLowerCase() === 'family';
        if (needsName) {
          setName(googleName);
          setOpen(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [userId, email, allowlistStatus, googleName]);

  const dismiss = () => {
    try {
      localStorage.setItem(`${DISMISS_KEY_PREFIX}${userId ?? ''}`, '1');
    } catch {
      // ignore
    }
    setOpen(false);
  };

  useModalHistory(open && Boolean(userId), dismiss);
  useFocusTrap(open && Boolean(userId), dialogRef);

  if (!open || !userId) return null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await updateMyDisplayName(name);
      try {
        localStorage.setItem(`${DISMISS_KEY_PREFIX}${userId}`, '1');
      } catch {
        // ignore
      }
      setOpen(false);
      toast({ message: `Welcome, ${saved}!`, tone: 'success' });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not save your name right now.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs"
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="vm-name-prompt-title"
        className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <UserCircle2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="vm-name-prompt-title" className="text-base font-semibold text-slate-900">
                Add your full name
              </h2>
              <p className="text-xs text-slate-500">
                Helps family spot you easily instead of {email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="min-w-10 min-h-10 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
            aria-label="Skip for now"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-700">Your full name</span>
            <input
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rohan Sharma"
              autoFocus
              className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
            />
          </label>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={dismiss}
              className="min-h-11 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
            >
              Skip for now
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="min-h-11 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save Name
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
