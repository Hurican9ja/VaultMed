import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import {
  Download,
  HelpCircle,
  Home,
  Lock,
  Moon,
  Pill,
  Plus,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useVaultCache } from '../context/VaultCacheContext';
import { OfflineQueueBanner } from './OfflineQueueBanner';
import { ProfileNamePrompt } from './ProfileNamePrompt';
import { UserAvatar } from './UserAvatar';
import { checkServerAiStatus } from '../lib/aiSettings';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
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
  const { user, canCreateSpace } = useAuth();
  const {
    isOffline,
    members,
    recentDocs,
    spaces,
    spacesSupported,
    activeSpaceId,
    setActiveSpaceId,
    trashCount,
    trashSupported,
    pendingRequestCount,
  } = useVaultCache();
  const showSpaceSwitcher = spacesSupported && (spaces.length > 1 || (canCreateSpace && spaces.length > 0));
  const [theme, setThemeState] = useState<ThemeMode>(() => getSavedTheme());
  const [textSize, setTextSizeState] = useState<TextSizeMode>(() => getSavedTextSize());
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(false);
  const showContextualInstall = Boolean(installEvent && !installDismissed && recentDocs.length > 0);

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

  const desktopNavItems = [
    { to: '/', label: 'Home', icon: Home, end: true, badge: 0 },
    { to: '/medicines', label: 'Medicines', icon: Pill, end: false, badge: 0 },
    { to: '/members', label: 'Family', icon: Users, end: false, badge: 0 },
    {
      to: '/trash',
      label: 'Recently Deleted',
      icon: Trash2,
      end: false,
      badge: trashSupported ? trashCount : 0,
    },
    { to: '/help', label: 'Help & Guide', icon: HelpCircle, end: false, badge: 0 },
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
          <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shadow-xs shrink-0">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </div>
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

          {showSpaceSwitcher && (
            <div className="space-y-1">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Space
                </span>
                {canCreateSpace && (
                  <Link
                    to="/settings?section=family"
                    className="text-[10px] font-semibold text-teal-700 hover:underline"
                  >
                    Manage
                  </Link>
                )}
              </div>
              <select
                aria-label="Switch space"
                value={activeSpaceId ?? ''}
                onChange={(e) => setActiveSpaceId(e.target.value)}
                className="w-full min-h-10 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-800"
              >
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.is_default ? s.name : `${s.name} (Private)`}
                  </option>
                ))}
              </select>
            </div>
          )}

          <nav className="space-y-1" aria-label="Main navigation">
            {desktopNavItems.map(({ to, label, icon: Icon, end, badge }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors min-h-11 ${
                    isActive
                      ? 'bg-teal-50 text-teal-800'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </span>
                {badge > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold tabular-nums">
                    {badge}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>

          {members.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-1">
              <div className="px-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Family
              </div>
              {members.map((member) => (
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
            <Link
              to="/help"
              className="min-w-10 min-h-10 rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100"
              title="Help & Simple Guide"
              aria-label="Help and Simple Guide"
            >
              <HelpCircle className="w-4 h-4" aria-hidden="true" />
            </Link>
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
        {/* Mobile Top Bar */}
        <div className="md:hidden flex items-center justify-between px-4 py-2.5 bg-white border-b border-slate-200 pt-safe print:hidden">
          <Link to="/" className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-teal-700 text-white flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </div>
            <span className="font-bold text-sm text-slate-900">VaultMed</span>
          </Link>
          <div className="flex items-center gap-1.5">
            {showContextualInstall && (
              <button
                type="button"
                onClick={() => void handleInstall()}
                className="min-h-10 px-2.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Install
              </button>
            )}
            <Link
              to="/help"
              className="min-w-10 min-h-10 rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100"
              title="Help & Simple Guide"
              aria-label="Help and Simple Guide"
            >
              <HelpCircle className="w-4 h-4" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={toggleTextSize}
              aria-pressed={textSize === 'large'}
              title={textSize === 'large' ? 'Switch to normal text size' : 'Switch to larger text'}
              aria-label={textSize === 'large' ? 'Switch to normal text size' : 'Switch to larger text'}
              className={`min-w-10 min-h-10 px-2 rounded-xl border text-xs font-bold flex items-center justify-center cursor-pointer ${
                textSize === 'large'
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-200 text-slate-700'
              }`}
            >
              {textSize === 'large' ? 'A+' : 'A'}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="min-w-10 min-h-10 rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
              title={theme === 'dark' ? 'Switch to light look' : 'Switch to dark look'}
              aria-label={theme === 'dark' ? 'Switch to light look' : 'Switch to dark look'}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            {user?.id && (
              <Link
                to={`/profiles/${user.id}`}
                aria-label="Open your profile"
                title="Your profile"
                className="min-w-10 min-h-10 flex items-center justify-center rounded-full"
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
        </div>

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

        {/* Mobile Space Switcher (only shown when user has multiple spaces) */}
        {showSpaceSwitcher && spaces.length > 1 && (
          <div className="md:hidden print:hidden px-4 pt-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
            {spaces.map((s) => {
              const active = s.id === activeSpaceId;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveSpaceId(s.id)}
                  className={`shrink-0 min-h-9 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {!s.is_default && <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  <span>{s.name}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 sm:py-6">{children}</div>
      </main>

      {/* Mobile Bottom Nav with Elevated Center Add Report Button */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t border-slate-200 z-30 pb-safe shadow-[0_-4px_16px_rgba(0,0,0,0.05)] print:hidden"
      >
        <div className="grid grid-cols-5 items-end gap-1 px-1.5 pt-1.5">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              `min-h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition-colors ${
                isActive ? 'text-teal-700 bg-teal-50/70' : 'text-slate-500'
              }`
            }
          >
            <Home className="w-5 h-5" aria-hidden="true" />
            <span>Home</span>
          </NavLink>

          <NavLink
            to="/medicines"
            className={({ isActive }) =>
              `min-h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition-colors ${
                isActive ? 'text-teal-700 bg-teal-50/70' : 'text-slate-500'
              }`
            }
          >
            <Pill className="w-5 h-5" aria-hidden="true" />
            <span>Meds</span>
          </NavLink>

          <div className="flex flex-col items-center justify-end pb-0.5">
            <NavLink
              to="/upload"
              aria-label="Add Report"
              className="w-13 h-13 -mt-5 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white shadow-md flex items-center justify-center transition-colors border-2 border-[var(--vm-surface)]"
            >
              <Plus className="w-6 h-6" strokeWidth={2.5} aria-hidden="true" />
            </NavLink>
            <span className="text-[10px] font-medium text-slate-600 mt-0.5">Add</span>
          </div>

          <NavLink
            to="/members"
            className={({ isActive }) =>
              `min-h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition-colors ${
                isActive ? 'text-teal-700 bg-teal-50/70' : 'text-slate-500'
              }`
            }
          >
            <Users className="w-5 h-5" aria-hidden="true" />
            <span>Family</span>
          </NavLink>

          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `relative min-h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition-colors ${
                isActive ? 'text-teal-700 bg-teal-50/70' : 'text-slate-500'
              }`
            }
          >
            <Settings className="w-5 h-5" aria-hidden="true" />
            <span>Settings</span>
            {pendingRequestCount > 0 && (
              <span
                className="w-2.5 h-2.5 rounded-full bg-teal-700 ring-2 ring-[var(--vm-surface)] absolute top-1.5 right-3"
                aria-label={`${pendingRequestCount} pending access request`}
              />
            )}
          </NavLink>
        </div>
      </nav>
    </div>
  );
}
