import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  FileJson,
  HardDrive,
  Loader2,
  LogOut,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { AppearanceSection } from '../components/AppearanceSection';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import {
  approveAccessRequest,
  declineAccessRequest,
  fetchPendingAccessRequests,
} from '../lib/accessRequests';
import { getAiSettings, saveAiSettings } from '../lib/aiSettings';
import { exportFullZipBackup, exportJsonBackup, type BackupProgress } from '../lib/backup';
import { DEFAULT_GEMINI_MODEL, FREE_STORAGE_LIMIT_BYTES } from '../lib/constants';
import { toFriendlyErrorMessage } from '../lib/friendlyErrors';
import { clearOfflineCache, listPinnedDocs, type PinnedDocMeta } from '../lib/offlineCache';
import {
  disableAdminPushNotifications,
  enableAdminPushNotifications,
  getExistingPushSubscription,
  getPushPermission,
  getPushSupportState,
  sendTestAdminPush,
} from '../lib/pushNotifications';
import { formatBytes } from '../lib/search';
import { supabase } from '../lib/supabase';
import { isMissingDeletedAtError } from '../lib/trash';
import type { AccessRequestRow, AiSettings, AllowedEmailEntry, DocFile } from '../lib/types';

interface UsageStats {
  members: number;
  documents: number;
  files: number;
  bytes: number;
}

export function SettingsPage() {
  const { user, session, isAdmin, adminSchemaReady, signOut } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const {
    medicines,
    recentDocs,
    members,
    lastSyncedAt,
    trashCount,
    trashSupported,
    refreshPendingRequests,
  } = useVaultCache();

  const [stats, setStats] = useState<UsageStats | null>(null);
  const [pinnedDocs, setPinnedDocs] = useState<PinnedDocMeta[]>([]);
  const [aiSettings, setAiSettings] = useState<AiSettings>(() => getAiSettings());
  const [aiSavedMsg, setAiSavedMsg] = useState<string | null>(null);
  const [exporting, setExporting] = useState<'json' | 'zip' | null>(null);
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Admin family access manager state
  const [allowedEmails, setAllowedEmails] = useState<AllowedEmailEntry[]>([]);
  const [pendingRequests, setPendingRequests] = useState<AccessRequestRow[]>([]);
  const [requestsSupported, setRequestsSupported] = useState(true);
  const [actingRequestEmail, setActingRequestEmail] = useState<string | null>(null);
  const [loadingAccess, setLoadingAccess] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [addingEmail, setAddingEmail] = useState(false);

  // Admin Web Push notification state (access requests only)
  const pushSupport = getPushSupportState();
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getPushPermission(),
  );
  const [pushBusy, setPushBusy] = useState(false);
  const [pushTesting, setPushTesting] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin || pushSupport !== 'supported') return;
    let active = true;
    void getExistingPushSubscription().then((sub) => {
      if (!active) return;
      setPushEnabled(Boolean(sub));
      setPushPermission(getPushPermission());
    });
    return () => {
      active = false;
    };
  }, [isAdmin, pushSupport]);

  const handleTogglePushAlerts = async () => {
    if (!user?.id || !user.email) return;
    setPushBusy(true);
    setPushError(null);
    try {
      if (pushEnabled) {
        await disableAdminPushNotifications();
        setPushEnabled(false);
        toast({ message: 'Access request alerts turned off on this device.', tone: 'info' });
      } else {
        await enableAdminPushNotifications({ userId: user.id, email: user.email });
        setPushEnabled(true);
        setPushPermission(getPushPermission());
        toast({ message: 'Alerts turned on for this device!', tone: 'success' });
      }
    } catch (err) {
      setPushPermission(getPushPermission());
      setPushError(
        toFriendlyErrorMessage(err, 'Could not update notifications on this device.'),
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    if (!session?.access_token) return;
    setPushTesting(true);
    setPushError(null);
    try {
      const res = await sendTestAdminPush(session.access_token);
      if (res.pushSentCount > 0) {
        toast({ message: 'Test alert sent! Check your notifications.', tone: 'success' });
      } else {
        setPushError('No active alert device found. Turn alerts off and back on, then try again.');
      }
    } catch (err) {
      setPushError(toFriendlyErrorMessage(err, 'Could not send test alert right now.'));
    } finally {
      setPushTesting(false);
    }
  };

  const loadAllowedEmails = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingAccess(true);
    setAccessError(null);
    const [allowedRes, reqRes] = await Promise.all([
      supabase
        .from('allowed_emails')
        .select('email, label, role, created_at')
        .order('role', { ascending: true })
        .order('created_at', { ascending: true }),
      fetchPendingAccessRequests().catch(() => ({ requests: [], supported: true })),
    ]);

    if (allowedRes.error) {
      setAccessError(toFriendlyErrorMessage(allowedRes.error, 'Could not load family list.'));
    } else {
      setAllowedEmails((allowedRes.data ?? []) as AllowedEmailEntry[]);
    }
    setRequestsSupported(reqRes.supported);
    setPendingRequests(reqRes.requests);
    setLoadingAccess(false);
  }, [isAdmin]);

  const handleApproveRequest = async (req: AccessRequestRow) => {
    setActingRequestEmail(req.email);
    setAccessError(null);
    try {
      await approveAccessRequest(req);
      setPendingRequests((prev) => prev.filter((r) => r.email !== req.email));
      await Promise.allSettled([loadAllowedEmails(), refreshPendingRequests()]);
      toast({
        message: `${req.requester_name || req.email} approved! They can open VaultMed now.`,
        tone: 'success',
      });
    } catch (err) {
      setAccessError(toFriendlyErrorMessage(err, 'Could not approve this request.'));
    } finally {
      setActingRequestEmail(null);
    }
  };

  const handleDeclineRequest = async (req: AccessRequestRow) => {
    const ok = await confirm({
      title: `Decline ${req.requester_name || req.email}?`,
      message: 'They will not be given access to family records.',
      confirmLabel: 'Decline',
      destructive: true,
    });
    if (!ok) return;

    setActingRequestEmail(req.email);
    setAccessError(null);
    try {
      await declineAccessRequest(req.email);
      setPendingRequests((prev) => prev.filter((r) => r.email !== req.email));
      await refreshPendingRequests();
      toast({ message: `Declined ${req.email}.`, tone: 'info' });
    } catch (err) {
      setAccessError(toFriendlyErrorMessage(err, 'Could not decline this request.'));
    } finally {
      setActingRequestEmail(null);
    }
  };

  useEffect(() => {
    void loadAllowedEmails();
  }, [loadAllowedEmails]);

  useEffect(() => {
    void listPinnedDocs().then(setPinnedDocs);

    Promise.all([
      supabase.from('members').select('id', { count: 'exact', head: true }),
      supabase.from('documents').select('files').is('deleted_at', null),
    ]).then(async ([memRes, docsRes]) => {
      let resolvedDocs = docsRes;
      if (docsRes.error && isMissingDeletedAtError(docsRes.error)) {
        resolvedDocs = await supabase.from('documents').select('files');
      }
      const docRows = (resolvedDocs.data ?? []) as Array<{ files: DocFile[] }>;
      let files = 0;
      let bytes = 0;
      for (const row of docRows) {
        for (const f of row.files ?? []) {
          files += 1;
          bytes += f.size_bytes ?? 0;
        }
      }
      for (const med of medicines) {
        if (med.strip_photo_path) {
          files += 1;
          bytes += med.strip_photo_size_bytes ?? 0;
        }
      }
      setStats({
        members: memRes.count ?? members.length,
        documents: docRows.length,
        files,
        bytes,
      });
    });
  }, [medicines, members.length]);

  const handleAddFamilyEmail = async (e: FormEvent) => {
    e.preventDefault();
    const cleanEmail = newEmail.trim().toLowerCase();
    const cleanLabel = newLabel.trim() || null;
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAccessError('Please enter a valid email address.');
      return;
    }

    setAddingEmail(true);
    setAccessError(null);
    const { data, error: insErr } = await supabase
      .from('allowed_emails')
      .insert({ email: cleanEmail, label: cleanLabel, role: 'member' })
      .select('email, label, role, created_at')
      .single();

    setAddingEmail(false);
    if (insErr) {
      setAccessError(toFriendlyErrorMessage(insErr, 'Could not add this email.'));
      return;
    }
    if (data) {
      setAllowedEmails((prev) => [...prev, data as AllowedEmailEntry]);
    } else {
      await loadAllowedEmails();
    }
    setNewEmail('');
    setNewLabel('');
    toast({ message: `${cleanEmail} can now sign in to VaultMed!`, tone: 'success' });
  };

  const handleRemoveFamilyEmail = async (entry: AllowedEmailEntry) => {
    const ok = await confirm({
      title: `Remove ${entry.email}'s access?`,
      message: 'They will no longer be able to sign in or view family records.',
      confirmLabel: 'Remove Access',
      destructive: true,
    });
    if (!ok) return;

    setAccessError(null);
    const { error: delErr } = await supabase
      .from('allowed_emails')
      .delete()
      .eq('email', entry.email);

    if (delErr) {
      setAccessError(toFriendlyErrorMessage(delErr, 'Could not remove access.'));
      return;
    }
    setAllowedEmails((prev) => prev.filter((item) => item.email !== entry.email));
    toast({ message: `Removed access for ${entry.email}.`, tone: 'info' });
  };

  const handleCopyAppLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      toast({ message: 'App link copied — paste it in WhatsApp!', tone: 'success' });
    } catch {
      toast({ message: 'Could not copy link.', tone: 'error' });
    }
  };

  const handleClearOffline = async () => {
    const ok = await confirm({
      title: 'Clear saved offline copies?',
      message:
        'Reports saved on this phone for offline use will be cleared. Your online reports stay completely safe.',
      confirmLabel: 'Clear Copies',
      destructive: true,
    });
    if (!ok) return;
    await clearOfflineCache();
    setPinnedDocs([]);
    toast({ message: 'Offline copies cleared.', tone: 'info' });
  };

  const handleJsonExport = async () => {
    setError(null);
    setStatusMessage(null);
    setExporting('json');
    try {
      const filename = await exportJsonBackup();
      setStatusMessage(`Saved list file: ${filename}.`);
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not save list file'));
    } finally {
      setExporting(null);
    }
  };

  const handleZipExport = async () => {
    setError(null);
    setStatusMessage(null);
    setExporting('zip');
    setProgress(null);
    try {
      const result = await exportFullZipBackup((p) => setProgress(p));
      const failedNote =
        result.failedFiles.length > 0
          ? ` (${result.failedFiles.length} file(s) could not be saved — check failed_files.txt)`
          : '';
      setStatusMessage(`Saved full backup ${result.filename} with ${result.downloadedFiles} files.${failedNote}`);
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not save full backup'));
    } finally {
      setExporting(null);
      setProgress(null);
    }
  };

  const usagePercent = stats ? Math.min(100, (stats.bytes / FREE_STORAGE_LIMIT_BYTES) * 100) : 0;
  const adminCount = allowedEmails.filter((e) => e.role === 'admin').length;
  const showAdminSetupHint = !adminSchemaReady;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Settings</h1>
        <p className="text-xs sm:text-sm text-slate-500">
          Text size, light/dark look, family access, and backups.
        </p>
      </div>

      {/* Account Card */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Signed in as</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                  isAdmin
                    ? 'bg-teal-50 border-teal-200 text-teal-800'
                    : 'bg-slate-100 border-slate-200 text-slate-700'
                }`}
              >
                {isAdmin ? 'Admin' : 'Family'}
              </span>
            </div>
            <div className="text-sm font-semibold text-slate-900 truncate">{user?.email}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="min-h-11 px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" /> Sign Out
        </button>
      </section>

      {/* Text Size, 43 Themes & Google Fonts Browser */}
      <AppearanceSection />

      {/* Setup notice before migration 0004 is applied */}
      {showAdminSetupHint && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-1.5 text-xs text-amber-900">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Turn on Admin Controls &amp; 30-Day Recently Deleted</span>
          </div>
          <p className="leading-relaxed">
            Run{' '}
            <code className="px-1.5 py-0.5 rounded bg-white/80">
              supabase/migrations/0004_admin_and_trash.sql
            </code>{' '}
            once in your Supabase SQL Editor to turn on adding/removing family members right here
            and 30-day Recently Deleted recovery.
          </p>
        </section>
      )}

      {/* Admin-Only Family Access Manager */}
      {isAdmin && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-teal-700" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Who Can Use VaultMed</h2>
                <p className="text-xs text-slate-500">
                  Add or remove family members who can sign in.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyAppLink()}
              className="min-h-10 px-3 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" /> Copy App Link
            </button>
          </div>

          {!requestsSupported && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 leading-relaxed">
              Run{' '}
              <code className="px-1 py-0.5 rounded bg-white/80">
                supabase/migrations/0005_access_requests.sql
              </code>{' '}
              in Supabase SQL Editor to turn on 1-tap <strong>Request Access</strong> approvals.
            </div>
          )}

          {pendingRequests.length > 0 && (
            <div className="space-y-2 rounded-xl border border-teal-300 bg-teal-50 p-3.5">
              <div className="text-xs font-semibold text-teal-900">
                Waiting for Approval ({pendingRequests.length})
              </div>
              <div className="space-y-2">
                {pendingRequests.map((req) => (
                  <div
                    key={req.email}
                    className="rounded-xl bg-white border border-teal-200 p-3 flex flex-wrap items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {req.requester_name || req.email}
                      </div>
                      {req.requester_name && (
                        <div className="text-xs text-slate-500 truncate">{req.email}</div>
                      )}
                      {req.note && (
                        <div className="text-xs text-slate-600 mt-0.5 italic">&ldquo;{req.note}&rdquo;</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={actingRequestEmail !== null}
                        onClick={() => void handleApproveRequest(req)}
                        className="min-h-10 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        {actingRequestEmail === req.email ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={actingRequestEmail !== null}
                        onClick={() => void handleDeclineRequest(req)}
                        className="min-h-10 px-3 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <form
            onSubmit={(e) => void handleAddFamilyEmail(e)}
            className="grid grid-cols-1 sm:grid-cols-[1fr_160px_auto] gap-2"
          >
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="family.member@gmail.com"
              className="min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
            />
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Name (e.g. Mom)"
              className="min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
            />
            <button
              type="submit"
              disabled={addingEmail}
              className="min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {addingEmail ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserPlus className="w-4 h-4" aria-hidden="true" />
              )}
              Add Person
            </button>
          </form>

          {accessError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {accessError}
            </div>
          )}

          {loadingAccess ? (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading family list…
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
              {allowedEmails.map((entry) => {
                const isSelf = entry.email.toLowerCase() === (user?.email ?? '').toLowerCase();
                const isLastAdmin = entry.role === 'admin' && adminCount <= 1;
                const disableRemove = isSelf || isLastAdmin;

                return (
                  <div
                    key={entry.email}
                    className="flex items-center justify-between gap-3 px-3.5 py-3 bg-white"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {entry.label || entry.email}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            entry.role === 'admin'
                              ? 'bg-teal-50 border-teal-200 text-teal-800'
                              : 'bg-slate-100 border-slate-200 text-slate-600'
                          }`}
                        >
                          {entry.role === 'admin' ? 'Admin' : 'Family'}
                        </span>
                      </div>
                      {entry.label && (
                        <div className="text-xs text-slate-500 truncate">{entry.email}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={disableRemove}
                      onClick={() => void handleRemoveFamilyEmail(entry)}
                      className="min-h-10 px-3 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed shrink-0"
                      title={
                        isSelf
                          ? 'You cannot remove yourself'
                          : isLastAdmin
                            ? 'Keep at least one admin'
                            : `Remove ${entry.email}`
                      }
                    >
                      Remove
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Admin-Only PWA Push Notifications (Access Requests Only) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                  {pushEnabled ? (
                    <Bell className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <BellOff className="w-4 h-4" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Access Request Alerts (This Device)
                    </h3>
                    {pushSupport === 'supported' && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          pushEnabled
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : pushPermission === 'denied'
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : 'bg-slate-100 border-slate-200 text-slate-600'
                        }`}
                      >
                        {pushEnabled
                          ? 'Alerts On'
                          : pushPermission === 'denied'
                            ? 'Blocked in browser'
                            : 'Alerts Off'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Get an instant phone or computer alert whenever a family member taps Request
                    Access.
                  </p>
                </div>
              </div>
            </div>

            {pushSupport === 'unconfigured' && (
              <p className="text-xs text-slate-500 leading-relaxed">
                Add free Web Push keys in your hosting Environment Variables (Vercel or Netlify) to
                turn on instant alerts.
              </p>
            )}

            {pushSupport === 'ios-needs-install' && (
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 leading-relaxed">
                On iPhone or iPad, tap <strong>Share → Add to Home Screen</strong> first, then open
                VaultMed from your Home Screen to turn on alerts.
              </p>
            )}

            {pushSupport === 'unsupported' && (
              <p className="text-xs text-slate-500 leading-relaxed">
                This browser does not support push alerts.
              </p>
            )}

            {pushSupport === 'supported' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void handleTogglePushAlerts()}
                  className={`min-h-11 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                    pushEnabled
                      ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      : 'bg-teal-700 text-white hover:bg-teal-800'
                  }`}
                >
                  {pushBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : pushEnabled ? (
                    <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {pushEnabled ? 'Turn Off' : 'Turn On Alerts'}
                </button>
                {pushEnabled && (
                  <button
                    type="button"
                    disabled={pushTesting}
                    onClick={() => void handleSendTestPush()}
                    className="min-h-11 px-4 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {pushTesting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    Send Test Alert
                  </button>
                )}
              </div>
            )}

            {pushError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                {pushError}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Recently Deleted Link Card */}
      <Link
        to="/trash"
        className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex items-center justify-between gap-3 hover:border-teal-300 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
            <Trash2 className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900">Recently Deleted</div>
            <div className="text-xs text-slate-500 tabular-nums">
              {trashSupported
                ? `${trashCount} deleted ${trashCount === 1 ? 'item' : 'items'} · kept for 30 days`
                : 'Recover deleted reports within 30 days'}
            </div>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
      </Link>

      {/* Storage Usage */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <HardDrive className="w-5 h-5 text-teal-700" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">Space Used (Free 1 GB)</h2>
        </div>

        {stats ? (
          <>
            <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  usagePercent > 85 ? 'bg-amber-500' : 'bg-teal-600'
                }`}
                style={{ width: `${Math.max(usagePercent, stats.bytes > 0 ? 1 : 0)}%` }}
              />
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-600 tabular-nums">
              <span>
                <strong>{formatBytes(stats.bytes)}</strong> used of 1.00 GB ({usagePercent.toFixed(1)}%)
              </span>
              <span>
                {stats.members} people · {stats.documents} reports · {stats.files} files
              </span>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" /> Checking space used…
          </div>
        )}
      </section>

      {/* Auto-Fill with AI */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-teal-700" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">Auto-Fill with AI (Optional)</h2>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          When turned on, VaultMed reads uploaded reports and medicine photos to fill in the boxes
          for you. You can always type everything yourself instead.
        </p>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setAiSettings((s) => ({ ...s, provider: 'manual' }))}
            className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              aiSettings.provider === 'manual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Type Myself
          </button>
          <button
            type="button"
            onClick={() => setAiSettings((s) => ({ ...s, provider: 'gemini' }))}
            className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              aiSettings.provider === 'gemini' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
            }`}
          >
            Use Google Gemini AI
          </button>
        </div>

        {aiSettings.provider === 'gemini' && (
          <div className="space-y-3 pt-1">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-700">Gemini API Key</span>
              <input
                type="password"
                value={aiSettings.geminiApiKey}
                onChange={(e) => setAiSettings((s) => ({ ...s, geminiApiKey: e.target.value }))}
                placeholder="AIza..."
                autoComplete="off"
                className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-700">AI Model</span>
              <input
                type="text"
                value={aiSettings.geminiModel}
                onChange={(e) => setAiSettings((s) => ({ ...s, geminiModel: e.target.value }))}
                placeholder={DEFAULT_GEMINI_MODEL}
                className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm"
              />
            </label>
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 leading-relaxed">
              <strong>Privacy note:</strong> Google&apos;s free Gemini plan may review uploaded
              images to improve their AI. Hide private ID numbers if you prefer, or use Type Myself.
            </div>
          </div>
        )}

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              saveAiSettings(aiSettings);
              setAiSavedMsg('Saved on this device.');
              setTimeout(() => setAiSavedMsg(null), 3000);
            }}
            className="min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium cursor-pointer"
          >
            Save AI Choice
          </button>
          {aiSavedMsg && <span className="text-xs text-emerald-700 font-medium">{aiSavedMsg}</span>}
        </div>
      </section>

      {/* Save a Backup */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Download className="w-5 h-5 text-teal-700" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">Save a Backup</h2>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          Download a copy of all your family&apos;s reports and photos to your phone or computer
          anytime.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleJsonExport()}
            className="min-h-12 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {exporting === 'json' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileJson className="w-4 h-4 text-teal-700" aria-hidden="true" />
            )}
            Download List Only
          </button>

          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleZipExport()}
            className="min-h-12 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {exporting === 'zip' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileArchive className="w-4 h-4" aria-hidden="true" />
            )}
            Download Everything (ZIP)
          </button>
        </div>

        {progress && (
          <div className="rounded-xl bg-teal-50 border border-teal-200 p-3 text-xs text-teal-900 space-y-1">
            {progress.phase === 'metadata' && 'Preparing list…'}
            {progress.phase === 'files' &&
              `Downloading file ${progress.completed + 1} of ${progress.total}: ${progress.currentFile ?? ''}`}
            {progress.phase === 'zipping' && 'Packing everything into a ZIP file…'}
          </div>
        )}

        {statusMessage && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900">
            {statusMessage}
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
            {error}
          </div>
        )}
      </section>

      {/* Saved for Offline Use */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Wifi className="w-5 h-5 text-teal-700" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">Saved for Offline Use</h2>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          VaultMed keeps your family list, medicines, and latest{' '}
          <span className="tabular-nums">{recentDocs.length}</span> reports ready even without
          internet. Open any report and tap <strong>Save Offline</strong> to keep the PDF or photo on
          this phone.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span className="tabular-nums">
            {pinnedDocs.length} saved offline (
            {formatBytes(pinnedDocs.reduce((acc, p) => acc + p.totalBytes, 0))})
            {lastSyncedAt
              ? ` · Updated ${new Date(lastSyncedAt).toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : ''}
          </span>
          <button
            type="button"
            onClick={() => void handleClearOffline()}
            className="min-h-10 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Clear Offline Copies
          </button>
        </div>
      </section>

      {/* Phone Tips */}
      <section className="bg-slate-100/70 rounded-2xl border border-slate-200 p-4 text-xs text-slate-600 space-y-2 leading-relaxed">
        <p>
          <strong>Android:</strong> Add VaultMed to your home screen. After that, you can share a
          report PDF from WhatsApp straight to VaultMed.
        </p>
        <p>
          <strong>iPhone / iPad:</strong> Open VaultMed in Safari and tap{' '}
          <strong>Share → Add to Home Screen</strong> to use it like a normal app.
        </p>
        <details className="pt-1">
          <summary className="cursor-pointer font-medium text-slate-700">Technical Info</summary>
          <p className="mt-1.5 text-[11px] text-slate-500">
            Free Supabase databases pause after 7 days of no activity. The automatic workflow in{' '}
            <code>.github/workflows/keep-supabase-awake.yml</code> keeps it active.
          </p>
        </details>
      </section>
    </div>
  );
}
