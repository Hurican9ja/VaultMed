import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BellOff,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileJson,
  HardDrive,
  HelpCircle,
  Home,
  LayoutGrid,
  Loader2,
  LogOut,
  Lock,
  MessageCircle,
  Palette,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { AppearanceSection } from '../components/AppearanceSection';
import { useConfirm } from '../components/ConfirmDialog';
import { SecurityOfflineCard } from '../components/SecurityOfflineCard';
import { SpacesManagerCard } from '../components/SpacesManagerCard';
import { useToast } from '../components/ToastProvider';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import {
  approveAccessRequest,
  declineAccessRequest,
  fetchPendingAccessRequests,
} from '../lib/accessRequests';
import {
  AI_SETTINGS_CHANGE_EVENT,
  checkServerAiStatus,
  getAiSettings,
  getServerAiConfigured,
  saveAiSettings,
} from '../lib/aiSettings';
import {
  AI_USAGE_CHANGE_EVENT,
  getAiUsageSnapshot,
  type AiUsageSnapshot,
} from '../lib/aiUsage';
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
import { getSavedFont } from '../lib/fonts';
import {
  FRONTEND_MODE_CHANGE_EVENT,
  getSavedFrontendMode,
  setFrontendMode,
  type FrontendMode,
} from '../lib/frontendMode';
import { FADE_SLIDE_UP, SPRING_TAB } from '../lib/motion';
import { isMissingSpacesError, setAccountCanCreateSpace, updateMyDisplayName } from '../lib/spaces';
import { supabase } from '../lib/supabase';
import { getSavedTextSize, getSavedThemePreset, THEME_CHANGE_EVENT } from '../lib/theme';
import { isMissingDeletedAtError } from '../lib/trash';
import type { AccessRequestRow, AiSettings, AllowedEmailEntry, DocFile } from '../lib/types';

type SettingsSectionId = 'appearance' | 'frontend' | 'family' | 'security' | 'ai' | 'storage' | 'tips';
type FamilyTabId = 'members' | 'spaces' | 'alerts';

const VALID_SECTIONS: readonly SettingsSectionId[] = [
  'appearance',
  'frontend',
  'family',
  'security',
  'ai',
  'storage',
  'tips',
];

function isSettingsSection(value: string | null): value is SettingsSectionId {
  return value !== null && (VALID_SECTIONS as readonly string[]).includes(value);
}

interface UsageStats {
  members: number;
  documents: number;
  files: number;
  bytes: number;
}

export function SettingsPage() {
  const { user, session, isAdmin, adminSchemaReady, signOut } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const confirm = useConfirm();
  const toast = useToast();
  const {
    medicines,
    recentDocs,
    members,
    lastSyncedAt,
    trashCount,
    trashSupported,
    spaces,
    spacesSupported,
    refreshPendingRequests,
    refreshPinnedIds,
  } = useVaultCache();

  const rawSection = searchParams.get('section');
  const requestedSection = isSettingsSection(rawSection) ? rawSection : null;
  const mobileSection = requestedSection;
  const desktopSection: SettingsSectionId = mobileSection ?? 'appearance';
  const [familyTab, setFamilyTab] = useState<FamilyTabId>(() => (isAdmin ? 'members' : 'spaces'));
  const [togglingSpaceEmail, setTogglingSpaceEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin && (familyTab === 'members' || familyTab === 'alerts')) {
      setFamilyTab('spaces');
    }
  }, [isAdmin, familyTab]);

  const openSection = (section: SettingsSectionId | null) => {
    if (!section) {
      setSearchParams({});
    } else {
      setSearchParams({ section });
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const [themeLabel, setThemeLabel] = useState<string>(() => getSavedThemePreset().name);
  const [fontLabel, setFontLabel] = useState<string>(() => getSavedFont());
  const [textSizeLabel, setTextSizeLabel] = useState<string>(() =>
    getSavedTextSize() === 'large' ? 'Large text' : 'Normal text',
  );
  const [frontendMode, setFrontendModeState] = useState<FrontendMode>(() => getSavedFrontendMode());

  useEffect(() => {
    const syncFrontend = () => setFrontendModeState(getSavedFrontendMode());
    window.addEventListener(FRONTEND_MODE_CHANGE_EVENT, syncFrontend);
    return () => window.removeEventListener(FRONTEND_MODE_CHANGE_EVENT, syncFrontend);
  }, []);

  const chooseFrontendMode = (mode: FrontendMode, label: string) => {
    setFrontendMode(mode);
    setFrontendModeState(mode);
    toast({ message: `Home switched to ${label} on this device.`, tone: 'success' });
  };

  useEffect(() => {
    const syncAppearance = () => {
      setThemeLabel(getSavedThemePreset().name);
      setFontLabel(getSavedFont());
      setTextSizeLabel(getSavedTextSize() === 'large' ? 'Large text' : 'Normal text');
    };
    window.addEventListener(THEME_CHANGE_EVENT, syncAppearance);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, syncAppearance);
  }, []);

  const [stats, setStats] = useState<UsageStats | null>(null);
  const [pinnedDocs, setPinnedDocs] = useState<PinnedDocMeta[]>([]);
  const [aiSettings, setAiSettings] = useState<AiSettings>(() => getAiSettings());
  const [serverAiReady, setServerAiReady] = useState<boolean>(() => getServerAiConfigured());
  const [aiUsage, setAiUsage] = useState<AiUsageSnapshot>(() => getAiUsageSnapshot());
  const [aiSavedMsg, setAiSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    void checkServerAiStatus().then(setServerAiReady);
    const syncAi = () => setServerAiReady(getServerAiConfigured());
    const syncUsage = () => setAiUsage(getAiUsageSnapshot());
    window.addEventListener(AI_SETTINGS_CHANGE_EVENT, syncAi);
    window.addEventListener(AI_USAGE_CHANGE_EVENT, syncUsage);
    return () => {
      window.removeEventListener(AI_SETTINGS_CHANGE_EVENT, syncAi);
      window.removeEventListener(AI_USAGE_CHANGE_EVENT, syncUsage);
    };
  }, []);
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

  // Account display name editor state
  const myDisplayName =
    typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim()
      : '';
  const [editingMyName, setEditingMyName] = useState(false);
  const [myNameDraft, setMyNameDraft] = useState(myDisplayName);
  const [savingMyName, setSavingMyName] = useState(false);
  const [settingsQuery, setSettingsQuery] = useState('');

  const handleSaveMyName = async (e: FormEvent) => {
    e.preventDefault();
    if (!myNameDraft.trim()) return;
    setSavingMyName(true);
    try {
      const saved = await updateMyDisplayName(myNameDraft);
      setMyNameDraft(saved);
      setEditingMyName(false);
      await loadAllowedEmails();
      toast({ message: `Saved your name as "${saved}".`, tone: 'success' });
    } catch (err) {
      toast({
        message: toFriendlyErrorMessage(err, 'Could not save your name.'),
        tone: 'error',
      });
    } finally {
      setSavingMyName(false);
    }
  };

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
    const [allowedPrimary, reqRes] = await Promise.all([
      supabase
        .from('allowed_emails')
        .select('email, label, role, can_create_space, created_at')
        .order('role', { ascending: true })
        .order('created_at', { ascending: true }),
      fetchPendingAccessRequests().catch(() => ({ requests: [], supported: true })),
    ]);

    let allowedRes: { data: unknown[] | null; error: unknown } = allowedPrimary;
    if (allowedPrimary.error && isMissingSpacesError(allowedPrimary.error)) {
      allowedRes = await supabase
        .from('allowed_emails')
        .select('email, label, role, created_at')
        .order('role', { ascending: true })
        .order('created_at', { ascending: true });
    }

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
    void listPinnedDocs(user?.id).then(setPinnedDocs);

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
  }, [medicines, members.length, user?.id]);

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

  const handleToggleCanCreateSpace = async (entry: AllowedEmailEntry) => {
    const next = !entry.can_create_space;
    setTogglingSpaceEmail(entry.email);
    setAccessError(null);
    try {
      await setAccountCanCreateSpace(entry.email, next);
      setAllowedEmails((prev) =>
        prev.map((item) =>
          item.email === entry.email ? { ...item, can_create_space: next } : item,
        ),
      );
      toast({
        message: next
          ? `${entry.label || entry.email} can now create private spaces.`
          : `Turned off private space creation for ${entry.label || entry.email}.`,
        tone: 'success',
      });
    } catch (err) {
      setAccessError(
        toFriendlyErrorMessage(
          err,
          'Could not update space permission. Run migration 0007_private_spaces.sql first.',
        ),
      );
    } finally {
      setTogglingSpaceEmail(null);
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
    await clearOfflineCache(user?.id);
    await refreshPinnedIds();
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

  const navItems: Array<{
    id: SettingsSectionId;
    title: string;
    subtitle: string;
    icon: typeof Palette;
    iconTone: string;
    badge?: number;
    keywords: string;
  }> = [
    {
      id: 'appearance',
      title: 'Appearance',
      subtitle: `${themeLabel} · ${fontLabel} · ${textSizeLabel}`,
      icon: Palette,
      iconTone: 'bg-[var(--vm-accent-soft)] border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)]',
      keywords: 'theme dark light color palette font google typography text size large reading accessibility',
    },
    {
      id: 'frontend',
      title: 'Frontend',
      subtitle:
        frontendMode === 'chat'
          ? 'Active: Chat'
          : frontendMode === 'binder'
            ? 'Active: Binder'
            : 'Active: Default',
      icon: LayoutGrid,
      iconTone: 'bg-[var(--vm-sky-bg)] border-[var(--vm-sky-border)] text-[var(--vm-sky-fg)]',
      keywords: 'frontend layout view mode default chat whatsapp binder timeline preview switch ui interface',
    },
    {
      id: 'family',
      title: 'Spaces & Family',
      subtitle: isAdmin
        ? `${allowedEmails.length > 0 ? `${allowedEmails.length} allowed` : 'Manage access'} · ${
            spacesSupported ? `${spaces.length} ${spaces.length === 1 ? 'space' : 'spaces'}` : 'Private spaces'
          }`
        : spacesSupported
          ? `${spaces.length} ${spaces.length === 1 ? 'space' : 'spaces'} you can access`
          : 'Private family spaces',
      icon: Users,
      iconTone: 'bg-[var(--vm-emerald-bg)] border-[var(--vm-emerald-border)] text-[var(--vm-emerald-fg)]',
      badge: isAdmin ? pendingRequests.length : 0,
      keywords: 'members invite email allowlist admin access request push notification alert space private public visibility',
    },
    {
      id: 'security',
      title: 'Security & Lock',
      subtitle: `AES-256 offline · ${pinnedDocs.length} saved`,
      icon: Lock,
      iconTone: 'bg-[var(--vm-rose-bg)] border-[var(--vm-rose-border)] text-[var(--vm-rose-fg)]',
      keywords: 'pin app lock passcode password offline encrypted cache wipe security',
    },
    {
      id: 'ai',
      title: 'Auto-Fill with AI',
      subtitle:
        aiSettings.provider === 'gemini'
          ? serverAiReady || aiSettings.geminiApiKey.trim().length > 10
            ? `Gemini ON · ~${aiUsage.remainingEstimate} left today`
            : 'Gemini ON · add key on server'
          : 'Type Myself (manual)',
      icon: Sparkles,
      iconTone: 'bg-[var(--vm-amber-bg)] border-[var(--vm-amber-border)] text-[var(--vm-amber-fg)]',
      keywords: 'ai gemini api key quota auto fill extract manual',
    },
    {
      id: 'storage',
      title: 'Storage & Backups',
      subtitle: stats
        ? `${formatBytes(stats.bytes)} of 1.00 GB · ${trashCount} deleted`
        : 'Space used, backups & trash',
      icon: HardDrive,
      iconTone: 'bg-[var(--vm-sky-bg)] border-[var(--vm-sky-border)] text-[var(--vm-sky-fg)]',
      keywords: 'storage backup export zip json trash recently deleted restore clear cache quota',
    },
    {
      id: 'tips',
      title: 'Help & Phone Tips',
      subtitle: 'Install app, guides & troubleshooting',
      icon: HelpCircle,
      iconTone: 'bg-[var(--vm-subtle)] border-[var(--vm-border-strong)] text-[var(--vm-text-secondary)]',
      keywords: 'help guide install pwa android ios iphone ipad share whatsapp',
    },
  ];

  const normalizedSettingsQuery = settingsQuery.trim().toLowerCase();
  const filteredNavItems = normalizedSettingsQuery
    ? navItems.filter(
        (item) =>
          item.title.toLowerCase().includes(normalizedSettingsQuery) ||
          item.subtitle.toLowerCase().includes(normalizedSettingsQuery) ||
          item.keywords.includes(normalizedSettingsQuery),
      )
    : navItems;

  const activeNavMeta = navItems.find((item) => item.id === desktopSection) ?? navItems[0]!;

  const renderSection = (section: SettingsSectionId) => {
    if (section === 'appearance') {
      return <AppearanceSection />;
    }

    if (section === 'frontend') {
      const options: Array<{
        id: FrontendMode;
        number: string;
        title: string;
        bestFor: string;
        description: string;
        points: string[];
        previewTo: string;
        icon: typeof Home;
        iconTone: string;
      }> = [
        {
          id: 'default',
          number: '1',
          title: 'Default',
          bestFor: 'Balanced everyday overview on phone & PC',
          description:
            'The calm 3-zone Home screen with search, family cards, upcoming visits, hospital pins, and recent reports with category pills.',
          points: [
            'Full search, filters, Ask AI, lab trends & matching meds',
            'Upcoming follow-up banner with Add to Calendar',
            'Bulk Select to share or download multiple reports',
          ],
          previewTo: '/',
          icon: Home,
          iconTone:
            'bg-[var(--vm-accent-soft)] border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)]',
        },
        {
          id: 'chat',
          number: '2',
          title: 'Chat',
          bestFor: 'Older family members & quick phone checks',
          description:
            'Works just like WhatsApp. Each family member has their own chat thread with date-grouped report bubbles and an inline question bar.',
          points: [
            'Hospital Pins, All Family & member chats with Contact Info',
            'Full search, filters, Ask AI, lab trends & matching meds',
            'Bulk Select to share or download directly from a thread',
          ],
          previewTo: '/chat',
          icon: MessageCircle,
          iconTone:
            'bg-[var(--vm-emerald-bg)] border-[var(--vm-emerald-border)] text-[var(--vm-emerald-fg)]',
        },
        {
          id: 'binder',
          number: '3',
          title: 'Binder',
          bestFor: 'Doctor visits, lab tracking & computer screens',
          description:
            'Organized like a hospital folder with tabbed dividers. Reports from the same doctor visit are automatically grouped on one timeline.',
          points: [
            'Full search, filters, Ask AI, lab trends & matching meds',
            'Flat tabs: Visits · Labs · Rx · Scans · Bills · Meds · Show Doctor',
            'Side-by-side live PDF/photo preview pane + bulk Select',
          ],
          previewTo: '/binder',
          icon: BookOpen,
          iconTone:
            'bg-[var(--vm-sky-bg)] border-[var(--vm-sky-border)] text-[var(--vm-sky-fg)]',
        },
      ];

      return (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[var(--vm-surface)] border border-[var(--vm-border)] p-4 sm:p-5 space-y-1">
            <h2 className="text-base font-semibold text-[var(--vm-text)]">Choose Your Frontend</h2>
            <p className="text-xs sm:text-sm text-[var(--vm-text-muted)] leading-relaxed">
              All 3 frontends include the exact same features — search, filters, Ask AI, lab trends,
              upcoming visits, Hospital Pins, and bulk share/download — saved per device so each
              family member can pick what feels easiest.
            </p>
          </div>

          <div className="space-y-3">
            {options.map((opt) => {
              const Icon = opt.icon;
              const isActive = frontendMode === opt.id;
              return (
                <div
                  key={opt.id}
                  className={`rounded-2xl bg-[var(--vm-surface)] border p-5 flex flex-col gap-4 transition-colors ${
                    isActive
                      ? 'border-[var(--vm-accent)] ring-1 ring-[var(--vm-accent)]/30'
                      : 'border-[var(--vm-border)] hover:border-[var(--vm-border-strong)]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <div
                        className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${opt.iconTone}`}
                      >
                        <Icon className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-[var(--vm-text)]">
                            {opt.number}. {opt.title}
                          </h3>
                          {isActive ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-[var(--vm-emerald-bg)] border border-[var(--vm-emerald-border)] text-[var(--vm-emerald-fg)] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap">
                              <Check className="w-3 h-3" aria-hidden="true" /> Active
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--vm-subtle)] border border-[var(--vm-border)] text-[var(--vm-text-muted)] text-xs font-semibold whitespace-nowrap">
                              Option {opt.number}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-[var(--vm-accent-text)]">
                          {opt.bestFor}
                        </p>
                        <p className="text-xs sm:text-[13px] text-[var(--vm-text-secondary)] leading-relaxed">
                          {opt.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 sm:pt-0.5">
                      <button
                        type="button"
                        disabled={isActive}
                        onClick={() => chooseFrontendMode(opt.id, opt.title)}
                        className={`min-h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[var(--vm-subtle)] border border-[var(--vm-border)] text-[var(--vm-text-secondary)] cursor-default'
                            : 'bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)]'
                        }`}
                      >
                        {isActive ? 'Using as Home' : `Use ${opt.title}`}
                      </button>
                      <Link
                        to={opt.previewTo}
                        className="min-h-10 px-3.5 rounded-xl border border-[var(--vm-border-strong)] bg-[var(--vm-surface)] hover:bg-[var(--vm-subtle)] text-xs font-semibold text-[var(--vm-text)] inline-flex items-center justify-center whitespace-nowrap shrink-0"
                      >
                        Open
                      </Link>
                    </div>
                  </div>

                  <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-3 gap-x-4 gap-y-1.5 pt-3 border-t border-[var(--vm-border)] text-xs text-[var(--vm-text-secondary)]">
                    {opt.points.map((pt) => (
                      <li key={pt} className="flex items-start gap-2">
                        <Check
                          className="w-3.5 h-3.5 text-[var(--vm-accent-text)] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          <div className="rounded-2xl bg-[var(--vm-subtle)] border border-[var(--vm-border)] px-4 py-3 text-xs text-[var(--vm-text-muted)]">
            Switching frontends only changes how this device displays VaultMed — your records,
            permissions, and other family members&apos; phones are unaffected.
          </div>
        </div>
      );
    }

    if (section === 'security') {
      return (
        <SecurityOfflineCard
          userId={user?.id ?? null}
          pinnedDocs={pinnedDocs}
          onPinnedChanged={() => {
            void refreshPinnedIds();
            void listPinnedDocs(user?.id).then(setPinnedDocs);
          }}
          onClearAllOffline={() => void handleClearOffline()}
        />
      );
    }

    if (section === 'family') {
      const activeFamilyTab: FamilyTabId = isAdmin ? familyTab : 'spaces';
      return (
        <div className="space-y-4">
          {isAdmin && (
            <div
              role="tablist"
              aria-label="Spaces and family tabs"
              className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
            >
              {(
                [
                  {
                    id: 'members',
                    label:
                      pendingRequests.length > 0
                        ? `Members (${pendingRequests.length})`
                        : 'Members',
                  },
                  {
                    id: 'spaces',
                    label: spacesSupported ? `Private Spaces (${spaces.length})` : 'Private Spaces',
                  },
                  {
                    id: 'alerts',
                    label: pushEnabled ? 'Phone Alerts (On)' : 'Phone Alerts',
                  },
                ] as const
              ).map((tab) => {
                const active = activeFamilyTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFamilyTab(tab.id)}
                    className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'bg-white text-teal-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}

          {activeFamilyTab === 'spaces' && <SpacesManagerCard />}

          {activeFamilyTab === 'members' && isAdmin && showAdminSetupHint && (
            <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Finish Admin &amp; Trash setup</span>
              </div>
              <p className="leading-relaxed">
                Complete one quick step in Supabase to turn on in-app family controls and 30-day
                Recently Deleted recovery.
              </p>
              <details>
                <summary className="cursor-pointer font-semibold">Admin setup info</summary>
                <p className="mt-1.5 leading-relaxed">
                  Run{' '}
                  <code className="px-1.5 py-0.5 rounded bg-white/80">
                    supabase/migrations/0004_admin_and_trash.sql
                  </code>{' '}
                  once in your Supabase SQL Editor.
                </p>
              </details>
            </section>
          )}

          {/* Admin-Only Family Access Manager */}
          {activeFamilyTab === 'members' && isAdmin && (
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" aria-hidden="true" />
                </div>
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
              <details className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 leading-relaxed">
                <summary className="cursor-pointer font-semibold">
                  Turn on 1-tap Request Access approvals
                </summary>
                <p className="mt-1.5">
                  Run{' '}
                  <code className="px-1 py-0.5 rounded bg-white/80">
                    supabase/migrations/0005_access_requests.sql
                  </code>{' '}
                  in Supabase SQL Editor.
                </p>
              </details>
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
                          <div className="text-xs text-slate-600 mt-0.5 italic">
                            &ldquo;{req.note}&rdquo;
                          </div>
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
              className="grid grid-cols-1 sm:grid-cols-[1fr_140px_auto] gap-2"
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
                  const hasCustomLabel = Boolean(
                    entry.label && entry.label.trim().toLowerCase() !== 'family',
                  );

                  return (
                    <div
                      key={entry.email}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-3 bg-white"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-slate-900 break-all sm:break-normal">
                            {hasCustomLabel ? entry.label : entry.email}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
                              entry.role === 'admin'
                                ? 'bg-teal-50 border-teal-200 text-teal-800'
                                : 'bg-slate-100 border-slate-200 text-slate-600'
                            }`}
                          >
                            {entry.role === 'admin' ? 'Admin' : 'Family'}
                          </span>
                        </div>
                        {hasCustomLabel && (
                          <div className="text-xs text-slate-500 break-all mt-0.5">{entry.email}</div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0 sm:justify-end">
                        {entry.role !== 'admin' && spacesSupported && (
                          <button
                            type="button"
                            disabled={togglingSpaceEmail === entry.email}
                            onClick={() => void handleToggleCanCreateSpace(entry)}
                            aria-pressed={Boolean(entry.can_create_space)}
                            className={`min-h-10 px-3 rounded-xl border text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
                              entry.can_create_space
                                ? 'border-teal-300 bg-teal-50 text-teal-900'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                            title="Allow this person to create their own private space"
                          >
                            {togglingSpaceEmail === entry.email
                              ? 'Saving…'
                              : entry.can_create_space
                                ? 'Own space: ON'
                                : 'Own space: OFF'}
                          </button>
                        )}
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
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          )}

          {/* Admin-Only PWA Push Notifications Card */}
          {activeFamilyTab === 'alerts' && isAdmin && (
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                {pushEnabled ? (
                  <Bell className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <BellOff className="w-4 h-4" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Access Request Alerts (This Device)
                  </h2>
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
          </section>
          )}
        </div>
      );
    }

    if (section === 'ai') {
      const hasPersonalKey = aiSettings.geminiApiKey.trim().length > 10;
      const usagePct = Math.min(100, (aiUsage.usedToday / Math.max(1, aiUsage.dailyLimit)) * 100);
      return (
        <div className="space-y-4">
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Auto-Fill with AI</h2>
                <p className="text-xs text-slate-500">
                  On by default using Google Gemini. Switch to Type Myself anytime.
                </p>
              </div>
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setAiSettings((s) => ({ ...s, provider: 'gemini' }))}
                className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  aiSettings.provider === 'gemini' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                Use Google Gemini AI
              </button>
              <button
                type="button"
                onClick={() => setAiSettings((s) => ({ ...s, provider: 'manual' }))}
                className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  aiSettings.provider === 'manual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Type Myself
              </button>
            </div>

            {aiSettings.provider === 'gemini' && (
              <div className="space-y-3.5 pt-1">
                {/* Active key source status */}
                {serverAiReady && !hasPersonalKey ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
                    <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      <strong>Family AI key is active</strong> — protected safely on the server. No
                      setup needed on your phone.
                    </span>
                  </div>
                ) : hasPersonalKey ? (
                  <div className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-900 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Using a <strong>personal key saved on this device</strong>.
                    </span>
                    {serverAiReady && (
                      <button
                        type="button"
                        onClick={() => {
                          const cleared = { ...aiSettings, geminiApiKey: '' };
                          setAiSettings(cleared);
                          saveAiSettings(cleared);
                          toast({ message: 'Switched to protected family server key!', tone: 'success' });
                        }}
                        className="min-h-9 px-3 rounded-lg bg-white border border-teal-300 text-teal-900 font-semibold cursor-pointer hover:bg-teal-100"
                      >
                        Use Family Key Instead
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
                    Add <strong>GEMINI_API_KEY</strong> in Vercel Environment Variables to turn on
                    automatic AI for your whole family (or paste a personal key below).
                  </div>
                )}

                <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-700 py-0.5">
                    Advanced: Model &amp; personal key override
                  </summary>
                  <div className="space-y-3 pt-3">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-medium text-slate-700">
                        Personal Gemini API Key (optional)
                      </span>
                      <input
                        type="password"
                        value={aiSettings.geminiApiKey}
                        onChange={(e) => setAiSettings((s) => ({ ...s, geminiApiKey: e.target.value }))}
                        placeholder={serverAiReady ? 'Leave blank to use family server key' : 'AIza...'}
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
                  </div>
                </details>

                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 leading-relaxed">
                  <strong>Privacy note:</strong> Google&apos;s free Gemini plan may review uploaded
                  images to improve their AI. Hide private ID numbers if you prefer, or use Type
                  Myself.
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  saveAiSettings(aiSettings);
                  setAiSavedMsg('Saved on this device.');
                  toast({ message: 'AI settings saved on this device.', tone: 'success' });
                  setTimeout(() => setAiSavedMsg(null), 3000);
                }}
                className="min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
              >
                Save AI Choice
              </button>
              {aiSavedMsg && <span className="text-xs text-emerald-700 font-medium">{aiSavedMsg}</span>}
            </div>
          </section>

          {/* Free-Tier AI Quota Card */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Free-Tier Quota (Today)
              </h3>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                Estimated · this device
              </span>
            </div>

            {aiUsage.hitRateLimitToday && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Google&apos;s rate limit was reached today. Wait a little or check your live quota in
                AI Studio.
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">Used today</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                  {aiUsage.usedToday}
                  <span className="text-xs font-medium text-slate-500"> / {aiUsage.dailyLimit}</span>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">Estimated left</div>
                <div className="text-lg font-bold text-emerald-700 tabular-nums mt-0.5">
                  ~{aiUsage.remainingEstimate}
                </div>
              </div>
            </div>

            <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  usagePct >= 85 ? 'bg-amber-500' : 'bg-teal-600'
                }`}
                style={{ width: `${Math.max(usagePct, aiUsage.usedToday > 0 ? 2 : 0)}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span className="tabular-nums">
                Free tier: ~{aiUsage.dailyLimit}/day · ~10/min ({aiUsage.totalAllTime} total on this
                device)
              </span>
              <a
                href="https://aistudio.google.com/rate-limit"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
              >
                Live quota in AI Studio
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Google doesn&apos;t send exact remaining quota back on API calls, so counts above track
              reads made from this device and reset at midnight.
            </p>
          </section>
        </div>
      );
    }

    if (section === 'storage') {
      return (
        <div className="space-y-4">
          {/* Storage Usage */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <HardDrive className="w-4 h-4" aria-hidden="true" />
              </div>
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
                    <strong>{formatBytes(stats.bytes)}</strong> used of 1.00 GB (
                    {usagePercent.toFixed(1)}%)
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

          {/* Recently Deleted Link Card */}
          <Link
            to="/trash"
            className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex items-center justify-between gap-3 hover:border-teal-300 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" aria-hidden="true" />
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

          {/* Save a Backup */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Save a Backup</h2>
                <p className="text-xs text-slate-500">
                  Download a copy of all reports and photos anytime.
                </p>
              </div>
            </div>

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
              <div className="rounded-xl bg-teal-50 border border-teal-200 p-3 text-xs text-teal-900 space-y-2">
                <div>
                  {progress.phase === 'metadata' && 'Preparing list…'}
                  {progress.phase === 'files' &&
                    `Downloading file ${progress.completed + 1} of ${progress.total}: ${progress.currentFile ?? ''}`}
                  {progress.phase === 'zipping' && 'Packing everything into a ZIP file…'}
                </div>
                <div className="h-1.5 w-full rounded-full bg-teal-200/70 vm-progress-indeterminate" />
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
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <Wifi className="w-4 h-4" aria-hidden="true" />
              </div>
              <h2 className="text-sm font-semibold text-slate-900">Saved for Offline Use</h2>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              VaultMed keeps your family list, medicines, and latest{' '}
              <span className="tabular-nums">{recentDocs.length}</span> reports ready even without
              internet. Open any report and tap <strong>Save Offline</strong> to keep the PDF or
              photo on this phone.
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
        </div>
      );
    }

    // Help & Phone Tips
    return (
      <div className="space-y-4">
        <Link
          to="/help"
          className="bg-white rounded-2xl border border-teal-200 p-4 sm:p-5 flex items-center justify-between gap-3 hover:bg-teal-50 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <HelpCircle className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900">Open Help &amp; Simple Guide</div>
              <div className="text-xs text-slate-500">
                Step-by-step instructions for family members.
              </div>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-teal-700 shrink-0" aria-hidden="true" />
        </Link>

        <Link
          to="/files"
          className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex items-center justify-between gap-3 hover:border-teal-300 transition-colors"
        >
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900">
              Try File Explorer View <span className="text-xs font-medium text-teal-700">(Beta)</span>
            </div>
            <div className="text-xs text-slate-500">
              Experimental folder view saved only on this device.
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
        </Link>

        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 text-xs text-slate-600 space-y-3 leading-relaxed">
          <h2 className="text-sm font-semibold text-slate-900">Install as a Phone App</h2>
          <p>
            <strong>Android:</strong> Tap <strong>Install</strong> at the top of Home (or browser
            menu → Add to Home screen). After that, you can share report PDFs from WhatsApp straight
            to VaultMed.
          </p>
          <p>
            <strong>iPhone / iPad:</strong> Open VaultMed in Safari and tap{' '}
            <strong>Share → Add to Home Screen</strong> to use it like a normal app and turn on
            alerts.
          </p>
          <details className="pt-2 border-t border-slate-100">
            <summary className="cursor-pointer font-medium text-slate-700">Technical Info</summary>
            <p className="mt-1.5 text-[11px] text-slate-500">
              Free Supabase databases pause after 7 days of no activity. The automatic workflow in{' '}
              <code>.github/workflows/keep-supabase-awake.yml</code> keeps it active.
            </p>
          </details>
        </section>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      {mobileSection ? (
        <div className="space-y-3 lg:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => openSection(null)}
              className="w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
              aria-label="Back to Settings"
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-slate-900 truncate">{activeNavMeta.title}</h1>
              <p className="text-xs text-slate-500 truncate">{activeNavMeta.subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = desktopSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openSection(item.id)}
                  className={`shrink-0 min-h-9 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{item.title}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className={mobileSection ? 'hidden lg:block' : 'block'}>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Settings</h1>
        <p className="text-xs sm:text-sm text-slate-500">
          Pick a section below to customize VaultMed.
        </p>
      </div>

      {/* Responsive Hub (Mobile: compact drill-in list | Desktop: 2-column split) */}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 items-start">
        {/* Left Navigation Column (Hidden on mobile when viewing a sub-section) */}
        <div className={`space-y-3 ${mobileSection ? 'hidden lg:block' : 'block'}`}>
          {/* Compact Account Card */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-3 min-w-0">
              <UserAvatar
                profile={{
                  avatar_path: null,
                  avatar_url:
                    typeof user?.user_metadata?.avatar_url === 'string'
                      ? user.user_metadata.avatar_url
                      : typeof user?.user_metadata?.picture === 'string'
                        ? user.user_metadata.picture
                        : null,
                }}
                seedId={user?.id ?? 'account'}
                name={myDisplayName || user?.email || 'Account'}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-500">Signed in</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${
                      isAdmin
                        ? 'bg-[var(--vm-accent-soft)] border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)]'
                        : 'bg-[var(--vm-subtle)] border-[var(--vm-border)] text-[var(--vm-text-secondary)]'
                    }`}
                  >
                    {isAdmin ? 'Admin' : 'Family'}
                  </span>
                </div>
                <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                  {myDisplayName || user?.email}
                </div>
                {myDisplayName && (
                  <div className="text-xs text-slate-500 truncate">{user?.email}</div>
                )}
              </div>
            </div>
            {editingMyName ? (
              <form onSubmit={(e) => void handleSaveMyName(e)} className="space-y-2">
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={myNameDraft}
                  onChange={(e) => setMyNameDraft(e.target.value)}
                  placeholder="Your full name"
                  aria-label="Your full name"
                  className="w-full min-h-10 rounded-xl border border-slate-200 px-3 text-xs"
                />
                <div className="flex gap-1.5">
                  <button
                    type="submit"
                    disabled={savingMyName || !myNameDraft.trim()}
                    className="flex-1 min-h-9 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {savingMyName ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingMyName(false)}
                    className="min-h-9 px-3 rounded-xl border border-slate-200 text-slate-600 text-xs font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMyNameDraft(myDisplayName);
                  setEditingMyName(true);
                }}
                className="w-full min-h-10 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
              >
                {myDisplayName ? 'Edit Your Name' : 'Add Your Full Name'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void signOut()}
              className="w-full min-h-10 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" /> Sign Out
            </button>
          </section>

          {/* Pending Requests Shortcut (Admin, mobile hub) */}
          {isAdmin && pendingRequests.length > 0 && (
            <button
              type="button"
              onClick={() => openSection('family')}
              className="w-full text-left rounded-2xl border border-teal-300 bg-teal-50 px-4 py-3 flex items-center justify-between gap-2 text-xs text-teal-900 hover:bg-teal-100 cursor-pointer lg:hidden"
            >
              <span className="font-semibold">
                {pendingRequests.length}{' '}
                {pendingRequests.length === 1 ? 'person is' : 'people are'} waiting for approval
              </span>
              <span className="font-semibold text-teal-700 shrink-0">Review →</span>
            </button>
          )}

          {/* Settings Search */}
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={settingsQuery}
              onChange={(e) => setSettingsQuery(e.target.value)}
              placeholder="Search settings…"
              aria-label="Search settings"
              className="w-full min-h-11 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs sm:text-sm"
            />
          </div>

          {/* Category Menu */}
          <nav
            aria-label="Settings sections"
            className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100"
          >
            {filteredNavItems.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500">
                No settings match &ldquo;{settingsQuery.trim()}&rdquo;.
              </div>
            ) : (
              filteredNavItems.map((item) => {
                const Icon = item.icon;
                const activeDesktop = desktopSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openSection(item.id)}
                    className="relative w-full text-left px-4 py-3.5 flex items-center justify-between gap-3 cursor-pointer transition-colors min-h-14 hover:bg-slate-50"
                  >
                    {activeDesktop && (
                      <motion.span
                        layoutId="settings-desktop-pill"
                        transition={SPRING_TAB}
                        className="hidden lg:block absolute inset-0 bg-[var(--vm-accent-soft)] border-l-[3px] border-l-[var(--vm-accent)] pointer-events-none"
                        aria-hidden="true"
                      />
                    )}
                    <div className="relative z-10 flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${item.iconTone}`}
                      >
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-sm font-semibold truncate ${
                              activeDesktop
                                ? 'text-[var(--vm-accent-fg)]'
                                : 'text-[var(--vm-text)]'
                            }`}
                          >
                            {item.title}
                          </span>
                          {item.badge !== undefined && item.badge > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-xs font-bold tabular-nums leading-none">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        <div
                          className={`text-xs truncate mt-0.5 ${
                            activeDesktop
                              ? 'text-[var(--vm-text-secondary)]'
                              : 'text-[var(--vm-text-muted)]'
                          }`}
                        >
                          {item.subtitle}
                        </div>
                      </div>
                    </div>
                    <ChevronRight
                      className={`relative z-10 w-4 h-4 shrink-0 ${
                        activeDesktop ? 'text-[var(--vm-accent-text)]' : 'text-[var(--vm-text-muted)]'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                );
              })
            )}
          </nav>
        </div>

        {/* Right Detail Panel */}
        <div className={mobileSection ? 'block' : 'hidden lg:block'}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={desktopSection}
              initial={FADE_SLIDE_UP.initial}
              animate={FADE_SLIDE_UP.animate}
              exit={FADE_SLIDE_UP.exit}
              transition={FADE_SLIDE_UP.transition}
            >
              {renderSection(desktopSection)}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
