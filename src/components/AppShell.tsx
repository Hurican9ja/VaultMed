import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  BookOpen,
  ChevronRight,
  Download,
  FolderKanban,
  HelpCircle,
  LayoutGrid,
  MessageCircle,
  Moon,
  Pill,
  Pin,
  Plus,
  SlidersHorizontal,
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
import { applyThemeWithCircularWipe, HAPTIC } from '../lib/perfTier';
import { getHomePins, PIN_CHANGE_EVENT } from '../lib/pins';
import { BlurredIconSwap } from './ui/MicroInteractions';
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

  const isFullBleedChat =
    location.pathname.startsWith('/chat') ||
    (location.pathname === '/' && frontendMode === 'chat');
  const isWideRoute =
    location.pathname.startsWith('/files') ||
    location.pathname.startsWith('/binder') ||
    (location.pathname === '/' && frontendMode === 'binder');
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
  const [navCollapsed, setNavCollapsed] = useState(false);
  const lastScrollYRef = useRef(0);
  const expandTimerRef = useRef<number | null>(null);
  const showContextualInstall = Boolean(installEvent && !installDismissed && recentDocs.length > 0);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - lastScrollYRef.current;
      lastScrollYRef.current = y;
      if (dy > 6 && y > 48) {
        setNavCollapsed(true);
        if (expandTimerRef.current) window.clearTimeout(expandTimerRef.current);
        expandTimerRef.current = window.setTimeout(() => setNavCollapsed(false), 560);
      } else if (dy < -6 || y < 24) {
        if (expandTimerRef.current) window.clearTimeout(expandTimerRef.current);
        setNavCollapsed(false);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (expandTimerRef.current) window.clearTimeout(expandTimerRef.current);
    };
  }, []);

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

  const toggleTheme = (e?: React.MouseEvent<HTMLButtonElement>) => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    HAPTIC.tick();
    applyThemeWithCircularWipe(e?.currentTarget ?? null, () => {
      setTheme(next);
      setThemeState(next);
    });
  };

  const toggleTextSize = () => {
    const next: TextSizeMode = textSize === 'large' ? 'standard' : 'large';
    HAPTIC.tick();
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
    { to: '/', label: 'Home', icon: LayoutGrid, end: true, badge: 0, pill: '' },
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

      {/* Desktop Sidebar (collapses to sleek WhatsApp-style icon rail on Chat) */}
      <aside
        className={`hidden md:flex md:flex-col md:fixed md:inset-y-0 bg-white border-r border-slate-200 print:hidden transition-[width] duration-200 ${
          isFullBleedChat ? 'md:w-[68px] items-center' : 'md:w-64'
        }`}
      >
        {isFullBleedChat ? (
          <>
            <div className="py-3.5 flex items-center justify-center border-b border-slate-100 w-full">
              <Link to="/" title="VaultMed">
                <img
                  src="/mark.svg"
                  alt="VaultMed"
                  className="vm-brand-mark w-9 h-9 rounded-xl shadow-xs shrink-0"
                />
              </Link>
            </div>
            <div className="py-3 flex-1 overflow-y-auto flex flex-col items-center gap-1.5 w-full px-2">
              <Link
                to="/upload"
                title="Add Report"
                aria-label="Add Report"
                className="w-11 h-11 rounded-xl bg-teal-700 hover:bg-teal-800 text-white flex items-center justify-center shadow-xs transition-colors mb-1"
              >
                <Plus className="w-5 h-5" strokeWidth={2.4} aria-hidden="true" />
              </Link>
              {desktopNavItems.map(({ to, label, icon: Icon, end, badge }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  title={label}
                  aria-label={label}
                  className={({ isActive }) =>
                    `relative w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${
                      isActive
                        ? 'bg-teal-50 text-teal-800 border border-teal-100'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon className="w-5 h-5" aria-hidden="true" />
                  {badge > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--vm-accent)] text-[var(--vm-on-accent)] text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {badge}
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
            <div className="py-3 border-t border-slate-100 flex flex-col items-center gap-2 w-full px-2">
              <button
                type="button"
                onClick={toggleTheme}
                title={theme === 'dark' ? 'Switch to light look' : 'Switch to dark look'}
                aria-label={theme === 'dark' ? 'Switch to light look' : 'Switch to dark look'}
                className="w-10 h-10 rounded-xl border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <BlurredIconSwap iconKey={theme}>
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                </BlurredIconSwap>
              </button>
              <NavLink
                to="/settings"
                title="Settings"
                aria-label="Settings"
                className={({ isActive }) =>
                  `relative w-10 h-10 rounded-xl border flex items-center justify-center transition-colors ${
                    isActive
                      ? 'border-teal-700 bg-teal-50 text-teal-900'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`
                }
              >
                <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                {pendingRequestCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[var(--vm-accent)]" />
                )}
              </NavLink>
              {user?.id && (
                <Link
                  to={`/profiles/${user.id}`}
                  title={myName}
                  className="p-0.5 rounded-full hover:bg-slate-100 transition-colors"
                >
                  <UserAvatar
                    profile={{ avatar_path: null, avatar_url: myGoogleAvatar }}
                    seedId={user.id}
                    name={myName}
                    size="xs"
                  />
                </Link>
              )}
            </div>
          </>
        ) : (
        <>
        <div className="px-5 py-4 flex items-center gap-2.5 border-b border-slate-100">
          <img
            src="/mark.svg"
            alt=""
            className="vm-brand-mark w-9 h-9 rounded-xl shadow-xs shrink-0"
            aria-hidden="true"
          />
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
                      <span className="relative z-10 px-1.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[12px] font-semibold">
                        {pill}
                      </span>
                    ) : badge > 0 ? (
                      <span className="relative z-10 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[12px] font-semibold tabular-nums">
                        {badge}
                      </span>
                    ) : null}
                  </>
                )}
              </NavLink>
            ))}
          </nav>

          {!isFullBleedChat && members.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              {pinnedSidebarMembers.length > 0 && (
                <div className="space-y-1">
                  <div className="px-3.5 pb-0.5 text-[12px] font-semibold uppercase tracking-wide text-slate-500 inline-flex items-center gap-1">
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
                        className={`w-7 h-7 rounded-full border text-[12px] font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(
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
                  <div className="px-3.5 pb-0.5 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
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
                        className={`w-7 h-7 rounded-full border text-[12px] font-bold flex items-center justify-center shrink-0 ${getMemberAvatarTone(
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
              <BlurredIconSwap iconKey={theme}>
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </BlurredIconSwap>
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
              <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Settings</span>
              {pendingRequestCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-teal-700 text-white text-[12px] font-bold tabular-nums leading-none">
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
                    <div className="text-[12px] text-slate-500 truncate">{user.email}</div>
                  )}
                </div>
              </Link>
            )}
            <p className="text-[12px] text-slate-500 leading-relaxed">
              For keeping records safe — always check the original report or ask your doctor.
            </p>
          </div>
        </div>
        </>
        )}
      </aside>

      {/* Main Content */}
      <main
        id="main-content"
        className={`flex-1 transition-[padding] duration-200 ${
          isFullBleedChat ? 'md:pl-[68px] pb-0' : 'md:pl-64 pb-24 md:pb-8'
        }`}
      >
        {/* Mobile Top Bar (Solid opaque surface) */}
        <div
          className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-2.5 border-b border-[var(--vm-border)] pt-safe print:hidden"
          style={{ backgroundColor: 'var(--vm-surface)' }}
        >
          <Link to="/" className="flex items-center gap-2">
            <img src="/mark.svg" alt="" className="vm-brand-mark w-7 h-7 rounded-lg shrink-0" aria-hidden="true" />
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
              <BlurredIconSwap iconKey={theme}>
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </BlurredIconSwap>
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
          className={
            isFullBleedChat
              ? 'w-full pb-20 md:pb-0'
              : `${
                  isWideRoute
                    ? 'max-w-[1440px]'
                    : location.pathname === '/'
                      ? 'max-w-5xl'
                      : 'max-w-4xl'
                } mx-auto px-4 sm:px-6 pt-4 pb-28 md:py-6`
          }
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

      {/* Unified Android-Base 5-Slot Single Floating Pill Nav (Home · Stats · Add · Family · Settings) */}
      <nav
        aria-label="Mobile navigation"
        className={`md:hidden fixed bottom-4 inset-x-0 z-30 pb-safe print:hidden flex items-center justify-center transition-[padding] duration-200 ${
          navCollapsed ? 'px-7' : 'px-4'
        }`}
      >
        <div
          className={`flex-1 max-w-md flex items-center p-1.5 rounded-full border border-[var(--vm-border)] transition-[height] duration-200 ${
            navCollapsed ? 'h-14' : 'h-16'
          }`}
          style={{
            backgroundColor: 'var(--vm-surface)',
            boxShadow: 'var(--vm-float-shadow)',
          }}
        >
          {[
            { to: '/', label: 'Home', icon: LayoutGrid, end: true, badge: 0 },
            { to: '/stats', label: 'Stats', icon: BarChart3, end: false, badge: 0 },
            { to: '/upload', label: 'Add', icon: Plus, end: false, badge: 0 },
            { to: '/members', label: 'Family', icon: Users, end: false, badge: 0 },
            { to: '/settings', label: 'Settings', icon: SlidersHorizontal, end: false, badge: pendingRequestCount },
          ].map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => HAPTIC.tick()}
              className={({ isActive }) =>
                `relative flex-1 h-full flex flex-col items-center justify-center gap-0.5 rounded-full text-[12px] font-medium transition-colors active:scale-[0.94] ${
                  isActive ? 'text-[var(--vm-accent-text)] font-bold' : 'text-[var(--vm-text-muted)]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="mobile-nav-pill"
                      transition={SPRING_TAB}
                      className="absolute inset-0 rounded-full bg-[var(--vm-accent-soft)]"
                      aria-hidden="true"
                    />
                  )}
                  <item.icon className={`relative z-10 ${navCollapsed ? 'w-[22px] h-[22px]' : 'w-5 h-5'}`} aria-hidden="true" />
                  {!navCollapsed && (
                    <span className="relative z-10 leading-none">{item.label}</span>
                  )}
                  {item.badge > 0 && (
                    <span
                      className="z-20 w-2 h-2 rounded-full bg-[var(--vm-accent)] ring-2 ring-[var(--vm-surface)] absolute top-1.5 right-3"
                      aria-label={`${item.badge} pending request`}
                    />
                  )}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
