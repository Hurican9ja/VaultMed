import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  BookOpen,
  ChevronRight,
  Download,
  FolderKanban,
  HelpCircle,
  Home,
  MessageCircle,
  Moon,
  Pill,
  Pin,
  Plus,
  Settings,
  Sun,
  Trash2,
  UserCircle2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { OfflineQueueBanner } from './OfflineQueueBanner';
import { ProfileNamePrompt } from './ProfileNamePrompt';
import { UserAvatar } from './UserAvatar';
import { SheetModal } from './ui';
import { checkServerAiStatus } from '../lib/aiSettings';
import {
  FRONTEND_MODE_CHANGE_EVENT,
  getSavedFrontendMode,
  type FrontendMode,
} from '../lib/frontendMode';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
import { PAGE_TRANSITION, SPRING_TAB } from '../lib/motion';
import { getHomePins, PIN_CHANGE_EVENT } from '../lib/pins';
import {
  getSavedTextSize,
  getSavedTheme,
  setTextSize,
  setTheme,
  THEME_CHANGE_EVENT,
  type TextSizeMode,
  type ThemeMode,
} from '../lib/theme';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const [frontendMode, setFrontendMode] = useState<FrontendMode>(() => getSavedFrontendMode());

  useEffect(() => {
    const sync = () => setFrontendMode(getSavedFrontendMode());
    window.addEventListener(FRONTEND_MODE_CHANGE_EVENT, sync);
    return () => window.removeEventListener(FRONTEND_MODE_CHANGE_EVENT, sync);
  }, []);

  const isWideRoute =
    location.pathname.startsWith('/files') ||
    location.pathname.startsWith('/chat') ||
    location.pathname.startsWith('/binder') ||
    (location.pathname === '/' && (frontendMode === 'chat' || frontendMode === 'binder'));
  const {
    isOffline,
    members,
    recentDocs,
    trashCount,
    trashSupported,
    pendingRequestCount,
  } = useVaultCache();
  const [theme, setThemeState] = useState<ThemeMode>(() => getSavedTheme());
  const [textSize, setTextSizeState] = useState<TextSizeMode>(() => getSavedTextSize());
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(false);
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [homePins, setHomePins] = useState(() => getHomePins(user?.id));
  const showContextualInstall = Boolean(installEvent && !installDismissed && recentDocs.length > 0);

  useEffect(() => {
    const syncPins = () => setHomePins(getHomePins(user?.id));
    syncPins();
    window.addEventListener(PIN_CHANGE_EVENT, syncPins);
    return () => window.removeEventListener(PIN_CHANGE_EVENT, syncPins);
  }, [user?.id]);

  useEffect(() => {
    const syncTheme = () => setThemeState(getSavedTheme());
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener(THEME_CHANGE_EVENT, syncTheme);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    void checkServerAiStatus();
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, syncTheme);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const myName =
    typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim()
      : user?.email ?? 'Account';
  const myGoogleAvatar =
    typeof user?.user_metadata?.avatar_url === 'string'
      ? user.user_metadata.avatar_url
      : typeof user?.user_metadata?.picture === 'string'
        ? user.user_metadata.picture
        : null;

  const toggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    setThemeState(next);
  };

  const toggleTextSize = () => {
    const next: TextSizeMode = textSize === 'large' ? 'standard' : 'large';
    setTextSize(next);
    setTextSizeState(next);
  };

  const handleInstall = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
  };

  const pinnedSidebarMembers = homePins.memberIds
    .map((id) => members.find((m) => m.id === id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));
  const otherSidebarMembers = members.filter((m) => !homePins.memberIds.includes(m.id));

  const desktopNavItems = [
    { to: '/', label: 'Home', icon: Home, end: true, badge: 0, pill: '' },
    { to: '/stats', label: 'Stats', icon: BarChart3, end: false, badge: 0, pill: '' },
    { to: '/medicines', label: 'Medicines', icon: Pill, end: false, badge: 0, pill: '' },
    { to: '/members', label: 'Family', icon: Users, end: false, badge: 0, pill: '' },
    {
      to: '/trash',
      label: 'Recently Deleted',
      icon: Trash2,
      end: false,
      badge: trashSupported ? trashCount : 0,
      pill: '',
    },
    { to: '/help', label: 'Help & Guide', icon: HelpCircle, end: false, badge: 0, pill: '' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-xl focus:bg-teal-700 focus:text-white focus:text-sm focus:font-semibold"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-white border-r border-slate-200 print:hidden">
        <div className="px-5 py-4 flex items-center gap-2.5 border-b border-slate-100">
          <svg
            className="w-9 h-9 rounded-xl shadow-xs shrink-0"
            viewBox="0 0 32 32"
            aria-hidden="true"
          >
            <rect width="32" height="32" rx="8.3" fill="#158A9C" />
            <path
              fill="#FFFFFF"
              d="M8.5 8.5C7.12 8.5 6 9.62 6 11V21.5C6 23.16 7.34 24.5 9 24.5H23C24.66 24.5 26 23.16 26 21.5V13.5C26 11.84 24.66 10.5 23 10.5H15.5C14.88 10.5 14.31 10.2 13.96 9.7L13.54 9.1C13.19 8.72 12.69 8.5 12.16 8.5H8.5Z"
            />
            <path
              fill="#F06B60"
              d="M16 21.7C15.72 21.7 15.46 21.59 15.27 21.4C12.75 19 11.1 17.3 11.1 15.35C11.1 13.86 12.24 12.7 13.68 12.7C14.58 12.7 15.42 13.14 16 13.86C16.58 13.14 17.42 12.7 18.32 12.7C19.76 12.7 20.9 13.86 20.9 15.35C20.9 17.3 19.25 19 16.73 21.4C16.54 21.59 16.28 21.7 16 21.7Z"
            />
          </svg>
          <div className="min-w-0">
            <div className="font-bold text-slate-900 leading-tight">VaultMed</div>
            <div className="text-xs text-slate-500">Family Health</div>
          </div>
        </div>

        <div className="p-3 space-y-4 flex-1 overflow-y-auto">
          <Link
            to="/upload"
            className="w-full min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
            <span>Add Report</span>
          </Link>

          <nav className="space-y-1" aria-label="Main navigation">
            {desktopNavItems.map(({ to, label, icon: Icon, end, badge, pill }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `relative flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors min-h-11 ${
                    isActive
                      ? 'text-teal-800'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="desktop-nav-pill"
                        transition={SPRING_TAB}
                        className="absolute inset-0 rounded-xl bg-teal-50 border border-teal-100 -z-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-3 min-w-0">
                      <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{label}</span>
                    </span>
                    {pill ? (
                      <span className="relative z-10 px-1.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[10px] font-semibold">
                        {pill}
                      </span>
                    ) : badge > 0 ? (
                      <span className="relative z-10 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold tabular-nums">
                        {badge}
                      </span>
                    ) : null}
                  </>
                )}
              </NavLink>
            ))}
          </nav>

          {members.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              {pinnedSidebarMembers.length > 0 && (
                <div className="space-y-1">
                  <div className="px-3.5 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 inline-flex items-center gap-1">
                    <Pin className="w-3 h-3 text-teal-700" aria-hidden="true" />
                    Pinned
                  </div>
                  {pinnedSidebarMembers.map((member) => (
                    <NavLink
                      key={member.id}
                      to={`/members/${member.id}`}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors min-h-10 ${
                          isActive
                            ? 'bg-teal-50 text-teal-800'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`
                      }
                    >
                      <span
                        className={`w-7 h-7 rounded-full border text-[11px] font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(
                          member.id,
                        )}`}
                        aria-hidden="true"
                      >
                        {getMemberInitials(member.full_name)}
                      </span>
                      <span className="truncate">{member.full_name}</span>
                    </NavLink>
                  ))}
                </div>
              )}
              {otherSidebarMembers.length > 0 && (
                <div className="space-y-1">
                  <div className="px-3.5 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    {pinnedSidebarMembers.length > 0 ? 'All Family' : 'Family'}
                  </div>
                  {otherSidebarMembers.map((member) => (
                    <NavLink
                      key={member.id}
                      to={`/members/${member.id}`}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors min-h-10 ${
                          isActive
                            ? 'bg-teal-50 text-teal-800'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`
                      }
                    >
                      <span
                        className={`w-7 h-7 rounded-full border text-[11px] font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(
                          member.id,
                        )}`}
                        aria-hidden="true"
                      >
                        {getMemberInitials(member.full_name)}
                      </span>
                      <span className="truncate">{member.full_name}</span>
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {showContextualInstall && (
          <div className="mx-3 mb-2 rounded-xl border border-teal-200 bg-teal-50 p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-semibold text-teal-900">Install VaultMed</span>
              <button
                type="button"
                onClick={() => setInstallDismissed(true)}
                className="text-teal-700 opacity-70 hover:opacity-100 cursor-pointer"
                aria-label="Hide install prompt"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleInstall()}
              className="w-full min-h-9 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Install App
            </button>
          </div>
        )}

        <div className="p-3 border-t border-slate-100 space-y-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTextSize}
              aria-pressed={textSize === 'large'}
              title={textSize === 'large' ? 'Switch to normal text size' : 'Switch to larger text'}
              aria-label={textSize === 'large' ? 'Switch to normal text size' : 'Switch to larger text'}
              className={`min-h-10 px-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center cursor-pointer transition-colors ${
                textSize === 'large'
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {textSize === 'large' ? 'A+' : 'A'}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-10 w-10 rounded-xl border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              title={theme === 'dark' ? 'Switch to light look' : 'Switch to dark look'}
              aria-label={theme === 'dark' ? 'Switch to light look' : 'Switch to dark look'}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            <NavLink
              to="/settings"
              className={({ isActive }) =>
                `flex-1 min-h-10 px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors relative ${
                  isActive
                    ? 'border-teal-700 bg-teal-50 text-teal-900'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                }`
              }
            >
              <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Settings</span>
              {pendingRequestCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-teal-700 text-white text-[10px] font-bold tabular-nums leading-none">
                  {pendingRequestCount}
                </span>
              )}
            </NavLink>
          </div>

          <div className="px-1 space-y-1.5">
            {user?.id && (
              <Link
                to={`/profiles/${user.id}`}
                className="flex items-center gap-2.5 p-1.5 -mx-1 rounded-xl hover:bg-slate-100 transition-colors"
                title="Open your profile"
              >
                <UserAvatar
                  profile={{ avatar_path: null, avatar_url: myGoogleAvatar }}
                  seedId={user.id}
                  name={myName}
                  size="xs"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900 truncate">{myName}</div>
                  {myName !== user.email && (
                    <div className="text-[10px] text-slate-500 truncate">{user.email}</div>
                  )}
                </div>
              </Link>
            )}
            <p className="text-[11px] text-slate-500 leading-relaxed">
              For keeping records safe — always check the original report or ask your doctor.
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main id="main-content" className="flex-1 md:pl-64 pb-24 md:pb-8">
        {/* Mobile Top Bar (Solid opaque surface) */}
        <div
          className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-2.5 border-b border-[var(--vm-border)] pt-safe print:hidden"
          style={{ backgroundColor: 'var(--vm-surface)' }}
        >
          <Link to="/" className="flex items-center gap-2">
            <svg className="w-7 h-7 rounded-lg shrink-0" viewBox="0 0 32 32" aria-hidden="true">
              <rect width="32" height="32" rx="8.3" fill="#158A9C" />
              <path
                fill="#FFFFFF"
                d="M8.5 8.5C7.12 8.5 6 9.62 6 11V21.5C6 23.16 7.34 24.5 9 24.5H23C24.66 24.5 26 23.16 26 21.5V13.5C26 11.84 24.66 10.5 23 10.5H15.5C14.88 10.5 14.31 10.2 13.96 9.7L13.54 9.1C13.19 8.72 12.69 8.5 12.16 8.5H8.5Z"
              />
              <path
                fill="#F06B60"
                d="M16 21.7C15.72 21.7 15.46 21.59 15.27 21.4C12.75 19 11.1 17.3 11.1 15.35C11.1 13.86 12.24 12.7 13.68 12.7C14.58 12.7 15.42 13.14 16 13.86C16.58 13.14 17.42 12.7 18.32 12.7C19.76 12.7 20.9 13.86 20.9 15.35C20.9 17.3 19.25 19 16.73 21.4C16.54 21.59 16.28 21.7 16 21.7Z"
              />
            </svg>
            <span className="font-bold text-sm text-slate-900">VaultMed</span>
          </Link>
          <div className="flex items-center gap-1.5">
            <Link
              to="/stats"
              className={`min-w-11 min-h-11 rounded-xl border flex items-center justify-center transition-colors ${
                location.pathname.startsWith('/stats')
                  ? 'border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] text-[var(--vm-accent-text)]'
                  : 'border-slate-200 text-slate-600'
              }`}
              title="Health Stats & Trends"
              aria-label="Health Stats and Trends"
            >
              <BarChart3 className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              className="min-w-11 min-h-11 rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
              title={theme === 'dark' ? 'Switch to light look' : 'Switch to dark look'}
              aria-label={theme === 'dark' ? 'Switch to light look' : 'Switch to dark look'}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setAccountSheetOpen(true)}
              aria-label="Open account and quick menu"
              title="Account and quick menu"
              className="min-w-11 min-h-11 flex items-center justify-center rounded-full cursor-pointer"
            >
              <UserAvatar
                profile={{ avatar_path: null, avatar_url: myGoogleAvatar }}
                seedId={user?.id ?? 'account'}
                name={myName}
                size="xs"
              />
            </button>
          </div>
        </div>

        {/* Mobile Quick Account Sheet (Animated spring sheet with focus trap & back gesture) */}
        <SheetModal
          open={accountSheetOpen}
          onClose={() => setAccountSheetOpen(false)}
          ariaLabel="Account and quick actions"
          variant="sheet"
          className="md:hidden space-y-3"
        >
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--vm-border)]">
            <div className="flex items-center gap-3 min-w-0">
              <UserAvatar
                profile={{ avatar_path: null, avatar_url: myGoogleAvatar }}
                seedId={user?.id ?? 'account'}
                name={myName}
                size="sm"
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--vm-text)] truncate">{myName}</div>
                {user?.email && myName !== user.email && (
                  <div className="text-xs text-[var(--vm-text-muted)] truncate">{user.email}</div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAccountSheetOpen(false)}
              aria-label="Close menu"
              className="min-w-11 min-h-11 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-center text-[var(--vm-text-muted)] cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-1">
            {user?.id && (
              <Link
                to={`/profiles/${user.id}`}
                onClick={() => setAccountSheetOpen(false)}
                className="min-h-12 px-3 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-between text-sm font-medium text-[var(--vm-text)] transition-colors"
              >
                <span className="flex items-center gap-3">
                  <UserCircle2 className="w-5 h-5 text-[var(--vm-accent-text)] shrink-0" aria-hidden="true" />
                  Your Profile &amp; Uploads
                </span>
                <ChevronRight className="w-4 h-4 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
              </Link>
            )}
            <Link
              to="/stats"
              onClick={() => setAccountSheetOpen(false)}
              className="min-h-12 px-3 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-between text-sm font-medium text-[var(--vm-text)] transition-colors"
            >
              <span className="flex items-center gap-3">
                <BarChart3 className="w-5 h-5 text-[var(--vm-accent-text)] shrink-0" aria-hidden="true" />
                Health Stats &amp; Trends
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
            </Link>
            <Link
              to="/chat"
              onClick={() => setAccountSheetOpen(false)}
              className="min-h-12 px-3 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-between text-sm font-medium text-[var(--vm-text)] transition-colors"
            >
              <span className="flex items-center gap-3">
                <MessageCircle className="w-5 h-5 text-[var(--vm-accent-text)] shrink-0" aria-hidden="true" />
                Family Chat
                <span className="px-2 py-0.5 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold">
                  Preview
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
            </Link>
            <Link
              to="/binder"
              onClick={() => setAccountSheetOpen(false)}
              className="min-h-12 px-3 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-between text-sm font-medium text-[var(--vm-text)] transition-colors"
            >
              <span className="flex items-center gap-3">
                <BookOpen className="w-5 h-5 text-[var(--vm-accent-text)] shrink-0" aria-hidden="true" />
                Medical Binders
                <span className="px-2 py-0.5 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold">
                  Preview
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
            </Link>
            <Link
              to="/files"
              onClick={() => setAccountSheetOpen(false)}
              className="min-h-12 px-3 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-between text-sm font-medium text-[var(--vm-text)] transition-colors"
            >
              <span className="flex items-center gap-3">
                <FolderKanban className="w-5 h-5 text-[var(--vm-accent-text)] shrink-0" aria-hidden="true" />
                Files Explorer
                <span className="px-2 py-0.5 rounded-full bg-[var(--vm-accent-soft)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] text-xs font-semibold">
                  Beta
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
            </Link>
            <Link
              to="/profiles"
              onClick={() => setAccountSheetOpen(false)}
              className="min-h-12 px-3 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-between text-sm font-medium text-[var(--vm-text)] transition-colors"
            >
              <span className="flex items-center gap-3">
                <Users className="w-5 h-5 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
                All Family Accounts
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => toggleTextSize()}
              aria-pressed={textSize === 'large'}
              className="w-full min-h-12 px-3 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-between text-sm font-medium text-[var(--vm-text)] cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-3">
                <span className="w-5 text-center font-bold text-[var(--vm-text-secondary)]">
                  {textSize === 'large' ? 'A+' : 'A'}
                </span>
                Text Size
              </span>
              <span className="text-xs font-semibold text-[var(--vm-accent-text)]">
                {textSize === 'large' ? 'Large' : 'Normal'}
              </span>
            </button>
            <Link
              to="/help"
              onClick={() => setAccountSheetOpen(false)}
              className="min-h-12 px-3 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-between text-sm font-medium text-[var(--vm-text)] transition-colors"
            >
              <span className="flex items-center gap-3">
                <HelpCircle className="w-5 h-5 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
                Help &amp; Simple Guide
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
            </Link>
            {trashSupported && (
              <Link
                to="/trash"
                onClick={() => setAccountSheetOpen(false)}
                className="min-h-12 px-3 rounded-xl hover:bg-[var(--vm-subtle)] flex items-center justify-between text-sm font-medium text-[var(--vm-text)] transition-colors"
              >
                <span className="flex items-center gap-3">
                  <Trash2 className="w-5 h-5 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
                  Recently Deleted
                </span>
                {trashCount > 0 ? (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--vm-subtle)] text-[var(--vm-text-secondary)] text-xs font-semibold tabular-nums">
                    {trashCount}
                  </span>
                ) : (
                  <ChevronRight className="w-4 h-4 text-[var(--vm-text-muted)] shrink-0" aria-hidden="true" />
                )}
              </Link>
            )}
            {showContextualInstall && (
              <button
                type="button"
                onClick={() => {
                  setAccountSheetOpen(false);
                  void handleInstall();
                }}
                className="w-full min-h-12 px-3 rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] flex items-center justify-center gap-2 text-sm font-semibold cursor-pointer mt-1 transition-colors"
              >
                <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                Install VaultMed App
              </button>
            )}
          </div>
        </SheetModal>

        {/* Offline Status Banner */}
        {isOffline && (
          <div className="print:hidden bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center justify-center gap-2 text-xs font-medium text-amber-900">
            <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Offline — showing encrypted records saved on this device.</span>
          </div>
        )}

        {/* Encrypted Offline Upload Queue Banner */}
        <OfflineQueueBanner />

        {/* Friendly one-time display name prompt for accounts without a name */}
        <ProfileNamePrompt />

        <div
          className={`${
            isWideRoute
              ? 'max-w-[1440px]'
              : location.pathname === '/'
                ? 'max-w-5xl'
                : 'max-w-4xl'
          } mx-auto px-4 sm:px-6 py-4 sm:py-6`}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${location.pathname}-${frontendMode}`}
              initial={PAGE_TRANSITION.initial}
              animate={PAGE_TRANSITION.animate}
              exit={PAGE_TRANSITION.exit}
              transition={PAGE_TRANSITION.transition}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* Mobile Bottom Nav with Elevated Center Add Report Button (Solid opaque surface) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 border-t border-[var(--vm-border)] z-30 pb-safe shadow-[0_-4px_20px_rgba(0,0,0,0.08)] print:hidden"
        style={{ backgroundColor: 'var(--vm-surface)' }}
      >
        <div className="grid grid-cols-5 items-end gap-1 px-1.5 pt-1.5">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              `relative min-h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition-colors ${
                isActive ? 'text-teal-700' : 'text-slate-500'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span
                    layoutId="mobile-nav-pill"
                    transition={SPRING_TAB}
                    className="absolute inset-0 rounded-xl bg-teal-50/70"
                    aria-hidden="true"
                  />
                )}
                <Home className="relative z-10 w-5 h-5" aria-hidden="true" />
                <span className="relative z-10">Home</span>
              </>
            )}
          </NavLink>

          <NavLink
            to="/medicines"
            className={({ isActive }) =>
              `relative min-h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition-colors ${
                isActive ? 'text-teal-700' : 'text-slate-500'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span
                    layoutId="mobile-nav-pill"
                    transition={SPRING_TAB}
                    className="absolute inset-0 rounded-xl bg-teal-50/70"
                    aria-hidden="true"
                  />
                )}
                <Pill className="relative z-10 w-5 h-5" aria-hidden="true" />
                <span className="relative z-10">Meds</span>
              </>
            )}
          </NavLink>

          <div className="flex flex-col items-center justify-end pb-0.5">
            <motion.div whileTap={{ scale: 0.9 }} transition={SPRING_TAB}>
              <NavLink
                to="/upload"
                aria-label="Add Report"
                className="w-13 h-13 -mt-5 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white shadow-md flex items-center justify-center transition-colors border-2 border-[var(--vm-surface)]"
              >
                <Plus className="w-6 h-6" strokeWidth={2.5} aria-hidden="true" />
              </NavLink>
            </motion.div>
            <span className="text-[10px] font-medium text-slate-600 mt-0.5">Add</span>
          </div>

          <NavLink
            to="/members"
            className={({ isActive }) =>
              `relative min-h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition-colors ${
                isActive ? 'text-teal-700' : 'text-slate-500'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span
                    layoutId="mobile-nav-pill"
                    transition={SPRING_TAB}
                    className="absolute inset-0 rounded-xl bg-teal-50/70"
                    aria-hidden="true"
                  />
                )}
                <Users className="relative z-10 w-5 h-5" aria-hidden="true" />
                <span className="relative z-10">Family</span>
              </>
            )}
          </NavLink>

          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `relative min-h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition-colors ${
                isActive ? 'text-teal-700' : 'text-slate-500'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span
                    layoutId="mobile-nav-pill"
                    transition={SPRING_TAB}
                    className="absolute inset-0 rounded-xl bg-teal-50/70"
                    aria-hidden="true"
                  />
                )}
                <Settings className="relative z-10 w-5 h-5" aria-hidden="true" />
                <span className="relative z-10">Settings</span>
                {pendingRequestCount > 0 && (
                  <span
                    className="z-20 w-2.5 h-2.5 rounded-full bg-teal-700 ring-2 ring-[var(--vm-surface)] absolute top-1.5 right-3"
                    aria-label={`${pendingRequestCount} pending access request`}
                  />
                )}
              </>
            )}
          </NavLink>
        </div>
      </nav>
    </div>
  );
}
