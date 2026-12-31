import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Loader2, Lock, Search, Users } from 'lucide-react';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import {
  fetchAccountProfiles,
  getProfileDisplayName,
  matchesProfileSearch,
  type AccountProfile,
} from '../lib/profiles';
import { useAppBack } from '../lib/useAppBack';

export function ProfilesDirectoryPage() {
  const { user, isAdmin } = useAuth();
  const goBack = useAppBack('/members');
  const [profiles, setProfiles] = useState<AccountProfile[]>([]);
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchAccountProfiles()
      .then((res) => {
        if (cancelled) return;
        setSupported(res.supported);
        setProfiles(res.profiles);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load family accounts.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(
    () => profiles.filter((p) => matchesProfileSearch(p, query)),
    [profiles, query],
  );

  return (
    <div className="space-y-5">
      <header className="rounded-3xl border border-[var(--vm-border)] bg-[var(--vm-surface)] p-5 shadow-[var(--vm-card-shadow)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={goBack}
            className="w-11 h-11 rounded-xl border border-[var(--vm-border)] bg-[var(--vm-subtle)] flex items-center justify-center text-[var(--vm-text-secondary)] hover:bg-[var(--vm-subtle-hover)] cursor-pointer shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--vm-text)] leading-tight">
              Family Accounts
            </h1>
            <p className="text-xs sm:text-sm text-[var(--vm-text-muted)]">
              Browse profiles and search reports uploaded by each family member.
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-xl border border-[var(--vm-border)] bg-[var(--vm-subtle)] p-1">
          <Link
            to="/members"
            className="min-h-9 px-3.5 rounded-lg text-xs font-medium text-[var(--vm-text-muted)] hover:text-[var(--vm-text)] inline-flex items-center whitespace-nowrap"
          >
            Health Cards
          </Link>
          <span className="min-h-9 px-3.5 rounded-lg bg-[var(--vm-surface)] text-[var(--vm-accent-fg)] text-xs font-semibold shadow-xs inline-flex items-center whitespace-nowrap">
            Accounts
          </span>
        </div>
      </header>

      {!supported ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 space-y-2 text-xs text-amber-900">
          <div className="font-semibold text-sm flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
            Account Profiles aren&apos;t turned on yet
          </div>
          <p className="leading-relaxed">
            {isAdmin
              ? 'Complete one quick step in Supabase to turn on profile pictures, bios, and profile upload search.'
              : 'Ask the family admin to finish turning on Account Profiles.'}
          </p>
          {isAdmin && (
            <details className="pt-1">
              <summary className="cursor-pointer font-semibold">Admin setup info</summary>
              <p className="mt-1.5">
                Run{' '}
                <code className="px-1.5 py-0.5 rounded bg-white/80">
                  supabase/migrations/0010_account_profiles.sql
                </code>{' '}
                once in your Supabase SQL Editor.
              </p>
            </details>
          )}
        </div>
      ) : (
        <>
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search accounts by name, relation, or email…"
              aria-label="Search family accounts"
              className="w-full min-h-11 rounded-2xl border border-slate-200 bg-white pl-10 pr-4 text-sm"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
              <Users className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-700">No matching accounts found.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filtered.map((profile) => {
                const displayName = getProfileDisplayName(profile);
                const isMe = profile.email.toLowerCase() === (user?.email ?? '').toLowerCase();
                const targetId = profile.user_id || encodeURIComponent(profile.email);
                const canOpen = Boolean(profile.user_id);

                const cardInner = (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        profile={profile}
                        seedId={profile.user_id || profile.email}
                        name={displayName}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {displayName}
                          </span>
                          {isMe && (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold">
                              You
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${
                              profile.role === 'admin'
                                ? 'bg-[var(--vm-accent-soft)] border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)]'
                                : 'bg-[var(--vm-subtle)] border-[var(--vm-border)] text-[var(--vm-text-secondary)]'
                            }`}
                          >
                            {profile.role === 'admin' ? 'Admin' : 'Family'}
                          </span>
                        </div>
                        {profile.bio && (
                          <div className="text-xs text-[var(--vm-text-secondary)] truncate mt-0.5">{profile.bio}</div>
                        )}
                        <div className="text-xs text-[var(--vm-text-muted)] truncate mt-0.5">
                          {profile.email}
                        </div>
                        {!profile.show_uploads_on_profile && !isMe && (
                          <div className="inline-flex items-center gap-1 text-xs font-medium text-[var(--vm-text-muted)] mt-1">
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" /> Uploads private
                          </div>
                        )}
                      </div>
                    </div>
                    {canOpen && (
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    )}
                  </div>
                );

                return canOpen ? (
                  <Link
                    key={profile.email}
                    to={`/profiles/${targetId}`}
                    className="bg-white rounded-2xl border border-slate-200 p-4 hover:border-teal-300 hover:shadow-xs transition-all block"
                  >
                    {cardInner}
                  </Link>
                ) : (
                  <div
                    key={profile.email}
                    className="bg-white rounded-2xl border border-dashed border-slate-200 p-4 opacity-75"
                  >
                    {cardInner}
                    <p className="text-[11px] text-slate-500 mt-2">
                      Hasn&apos;t signed in yet — profile activates on first login.
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
